import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { ToolListChangedNotificationSchema } from '@modelcontextprotocol/sdk/types.js';

const { CONTROL_MAX_LARGE_FRAME_BYTES, CONTROL_TOOL_OPERATIONS, ControlFrameDecoder, encodeControlMessage } =
	await import('../dist/index.js');

const DRAW = {
	name: 'diagrams__draw',
	description: 'Draw a diagram',
	inputSchema: { type: 'object', properties: { shape: { type: 'string' } } },
};

/** A stand-in for the server's control socket. `respond` returns a result, or
 * `undefined` to leave the request held. */
async function withAdapter(respond, run) {
	const root = await mkdtemp(join(tmpdir(), 'terminay-stdio-windows-'));
	const socketPath = join(root, 'control.sock');
	const requests = [];
	const held = [];
	const heldWaiters = [];
	/** Resolves once a request is being held unanswered. */
	const nextHeld = () =>
		held.length > 0 ? Promise.resolve() : new Promise((resolve) => heldWaiters.push(resolve));
	const control = createServer((socket) => {
		const decoder = new ControlFrameDecoder(CONTROL_MAX_LARGE_FRAME_BYTES);
		socket.on('error', () => {});
		socket.on('data', (chunk) => {
			for (const request of decoder.push(chunk)) {
				assert.equal(request.token, 'test-token');
				requests.push(request);
				const reply = respond(request);
				if (reply === undefined) {
					held.push((result) => socket.write(encodeControlMessage({ id: request.id, ok: true, result })));
					for (const resolve of heldWaiters.splice(0)) resolve();
					continue;
				}
				socket.write(encodeControlMessage({ id: request.id, ...reply }));
			}
		});
	});
	await new Promise((resolve) => control.listen(socketPath, resolve));
	const transport = new StdioClientTransport({
		command: process.execPath,
		args: [fileURLToPath(new URL('../dist/mcpEntry.js', import.meta.url))],
		env: { ...process.env, TERMINAY_CONTROL_SOCKET: socketPath, TERMINAY_CONTROL_TOKEN: 'test-token' },
		stderr: 'pipe',
	});
	const client = new Client({ name: 'stdio-app-windows-test', version: '1.0.0' });
	try {
		await client.connect(transport);
		await run({ client, requests, held, nextHeld });
	} finally {
		await client.close().catch(() => {});
		await new Promise((resolve) => control.close(resolve));
	}
}

const ok = (result, extra = {}) => ({ ok: true, result, ...extra });
const text = (result) => result.content.map((item) => item.text);

test("Terminay's own tools come first and in a fixed order, followed by connected tools", async () => {
	await withAdapter(
		(request) => (request.op === 'list_connected_tools' ? ok({ tools: [DRAW] }) : ok({})),
		async ({ client }) => {
			const { tools } = await client.listTools();
			const names = tools.map((tool) => tool.name);
			assert.deepEqual(names.slice(0, CONTROL_TOOL_OPERATIONS.length), [...CONTROL_TOOL_OPERATIONS]);
			assert.deepEqual(names.slice(CONTROL_TOOL_OPERATIONS.length), ['diagrams__draw']);
			const draw = tools.at(-1);
			assert.equal(draw.description, 'Draw a diagram');
			assert.deepEqual(draw.inputSchema, DRAW.inputSchema);
			// The internal operations that carry connected tools are never tools.
			assert.equal(names.includes('list_connected_tools'), false);
			assert.equal(names.includes('call_connected_tool'), false);
		},
	);
});

test('show_window tells the agent how to build a window and hear back from it', async () => {
	await withAdapter(
		(request) => (request.op === 'list_connected_tools' ? ok({ tools: [] }) : ok({})),
		async ({ client }) => {
			const { tools } = await client.listTools();
			const show = tools.find((tool) => tool.name === 'show_window');
			assert.match(show.description, /https/);
			assert.match(show.description, /window\.terminay\.sendMessage/);
			assert.match(show.description, /html_file/);
			assert.match(show.description, /sendMessage\("text", \{ files \}\)/);
			assert.match(show.description, /Attached: <path>/);
			assert.match(show.description, /window\.terminay\.data/);
			// The document comes inline or from a file, so neither is required by the schema.
			assert.deepEqual(show.inputSchema.required, ['title']);
			assert.ok(tools.some((tool) => tool.name === 'close_window'));
			assert.ok(tools.find((tool) => tool.name === 'list_windows').annotations.readOnlyHint);
		},
	);
});

/** A control server answer for the window tools that takes staged parts as the real one does. */
function windowServer() {
	let uploads = 0;
	const parts = new Map();
	const respond = (request) => {
		if (request.op === 'stage_window_content') {
			const upload = request.params.upload ?? `upl_${++uploads}`;
			parts.set(upload, [...(parts.get(upload) ?? []), request.params.text]);
			return ok({ upload, length: parts.get(upload).join('').length });
		}
		return request.op === 'show_window' ? ok({ window: 'win_1', title: request.params.title, state: 'open' }) : ok({ tools: [] });
	};
	return { respond, parts };
}

// @covers mcp-server: App window tools take content of any size
test('show_window carries a document inline and returns the handle; a blank title never leaves the adapter', async () => {
	const server = windowServer();
	await withAdapter(server.respond, async ({ client, requests }) => {
		const html = `<h1>Hello</h1>${'x'.repeat(200 * 1024)}`;
		const shown = await client.callTool({ name: 'show_window', arguments: { title: 'Hello', html } });
		assert.equal(shown.isError, undefined);
		assert.match(text(shown)[0], /^show_window ok\n/);
		assert.match(text(shown)[0], /"window":"win_1"/);
		const sent = requests.find((request) => request.op === 'show_window');
		assert.equal(sent.params.html.length, html.length);
		assert.equal(requests.some((request) => request.op === 'stage_window_content'), false);
		const before = requests.length;
		const blank = await client.callTool({ name: 'show_window', arguments: { title: '   ', html: '<p>x</p>' } });
		assert.equal(blank.isError, true);
		assert.equal(requests.length, before);
	});
});

// @covers mcp-server: show_window sends large content to the server in parts
test('show_window sends a large document and data in parts, never splitting a character, and names them', async () => {
	const server = windowServer();
	await withAdapter(server.respond, async ({ client, requests }) => {
		const part = 256 * 1024;
		// A character outside the BMP straddles the first part's end.
		const html = `${'a'.repeat(part - 1)}😀${'é'.repeat(part)}<p>end</p>`;
		const data = { rows: 'd'.repeat(300 * 1024) };
		const shown = await client.callTool({ name: 'show_window', arguments: { title: 'Large', html, data } });
		assert.equal(shown.isError, undefined, text(shown).join('\n'));
		const staged = requests.filter((request) => request.op === 'stage_window_content');
		assert.ok(staged.length >= 4);
		for (const request of staged) {
			assert.ok(request.params.text.length <= part);
			assert.ok(request.params.text.isWellFormed());
		}
		const sent = requests.find((request) => request.op === 'show_window');
		assert.equal('html' in sent.params, false);
		assert.equal('data' in sent.params, false);
		assert.equal(server.parts.get(sent.params.html_upload).join(''), html);
		assert.deepEqual(JSON.parse(server.parts.get(sent.params.data_upload).join('')), data);
		// The parts were all sent before the window was asked for.
		assert.equal(requests.at(-1).op, 'show_window');
	});
});

// @covers mcp-server: show_window loads a document of any size from a file and carries data
test('show_window reads html_file in the adapter and sends the document, never the path', async () => {
	await withAdapter(
		(request) =>
			request.op === 'show_window' ? ok({ window: 'win_1', title: request.params.title, state: 'open' }) : ok({ tools: [] }),
		async ({ client, requests }) => {
			const root = await mkdtemp(join(tmpdir(), 'terminay-window-document-'));
			const file = join(root, 'questionnaire.html');
			const html = '<!doctype html><h1>Questions</h1><script>document.title = window.terminay.data.questions.length</script>';
			await writeFile(file, html);
			const data = { questions: ['Ship it?', 'Twice?'] };
			const shown = await client.callTool({ name: 'show_window', arguments: { title: 'Questions', html_file: file, data } });
			assert.equal(shown.isError, undefined);
			assert.match(text(shown)[0], /"window":"win_1"/);
			// The document is shown to the user; it is not handed back to the agent.
			assert.ok(!text(shown).join('\n').includes('Questions</h1>'));
			const sent = requests.find((request) => request.op === 'show_window');
			assert.equal(sent.params.html, html);
			assert.deepEqual(sent.params.data, data);
			assert.equal('html_file' in sent.params, false);
			assert.ok(!JSON.stringify(sent).includes(root));
		},
	);
});

// @covers mcp-server: show_window loads a document of any size from a file and carries data
test('show_window refuses a document it cannot read as one, before anything reaches the server', async () => {
	await withAdapter(
		(request) => (request.op === 'show_window' ? ok({ window: 'win_1', title: 'x', state: 'open' }) : ok({ tools: [] })),
		async ({ client, requests }) => {
			const root = await mkdtemp(join(tmpdir(), 'terminay-window-document-'));
			const secret = join(root, 'secret.html');
			await writeFile(secret, 'TOP-SECRET-CONTENTS');
			const binary = join(root, 'binary.html');
			await writeFile(binary, Buffer.from([0x3c, 0x70, 0x3e, 0xff, 0xfe, 0xc3]));
			const empty = join(root, 'empty.html');
			await writeFile(empty, '');
			const directory = join(root, 'directory');
			await mkdir(directory);
			// A pipe nobody writes to: reading it would wait for ever.
			const pipe = join(root, 'pipe.html');
			execFileSync('mkfifo', [pipe]);
			const show = (args) => client.callTool({ name: 'show_window', arguments: { title: 'x', ...args } });
			const cases = [
				[{ html: '<p>x</p>', html_file: secret }, /^bad_request: give exactly one/],
				[{}, /^bad_request: give exactly one/],
				[{ html_file: 'relative/page.html' }, /^bad_request: html_file must be an absolute path/],
				[{ html_file: join(root, 'missing.html') }, /^not_found: html_file does not exist/],
				[{ html_file: directory }, /^bad_request: html_file must be a regular file/],
				[{ html_file: '/dev/null' }, /^bad_request: html_file must be a regular file/],
				[{ html_file: pipe }, /^bad_request: html_file must be a regular file/],
				[{ html_file: binary }, /^bad_request: html_file must be UTF-8 text/],
				[{ html_file: empty }, /^bad_request: html_file is empty/],
			];
			for (const [args, expected] of cases) {
				const refused = await show(args);
				assert.equal(refused.isError, true, JSON.stringify(args));
				assert.match(text(refused)[0], expected);
				assert.ok(!text(refused).join('\n').includes('TOP-SECRET-CONTENTS'));
			}
			assert.equal(requests.filter((request) => request.op === 'show_window').length, 0);
		},
	);
});

test('model context from a window is appended to the next tool result as its own block', async () => {
	await withAdapter(
		(request) =>
			request.op === 'list_windows'
				? ok({ windows: [] }, { modelContext: 'Context from the open window "Picker":\nselection: blue' })
				: ok({ tools: [] }),
		async ({ client }) => {
			const result = await client.callTool({ name: 'list_windows', arguments: {} });
			assert.deepEqual(text(result), ['list_windows ok\n{"windows":[]}', 'Context from the open window "Picker":\nselection: blue']);
		},
	);
});

test("a connected tool is forwarded with its arguments and its result is returned as the server's own", async () => {
	await withAdapter(
		(request) => {
			if (request.op === 'list_connected_tools') return ok({ tools: [DRAW] });
			if (request.op === 'call_connected_tool')
				return ok(
					{ content: [{ type: 'text', text: 'drawn' }], structuredContent: { shapes: 1 } },
					{ modelContext: 'note for the model' },
				);
			return ok({});
		},
		async ({ client, requests }) => {
			const result = await client.callTool({ name: 'diagrams__draw', arguments: { shape: 'circle' } });
			assert.deepEqual(result.content, [
				{ type: 'text', text: 'drawn' },
				{ type: 'text', text: 'note for the model' },
			]);
			assert.deepEqual(result.structuredContent, { shapes: 1 });
			const sent = requests.find((request) => request.op === 'call_connected_tool');
			assert.deepEqual(sent.params, { name: 'diagrams__draw', arguments: { shape: 'circle' } });
		},
	);
});

test('a refused connected tool reports the control error to the agent', async () => {
	await withAdapter(
		(request) =>
			request.op === 'call_connected_tool'
				? { ok: false, error: { code: 'permission_denied', message: 'Connected server tools is set to Never allow.' } }
				: ok({ tools: [DRAW] }),
		async ({ client }) => {
			const result = await client.callTool({ name: 'diagrams__draw', arguments: {} });
			assert.equal(result.isError, true);
			assert.match(text(result)[0], /^permission_denied: /);
		},
	);
});

test("when connected servers cannot be listed, Terminay's own tools are still offered", async () => {
	await withAdapter(
		(request) =>
			request.op === 'list_connected_tools'
				? { ok: false, error: { code: 'unsupported_op', message: 'control operation list_connected_tools is unavailable' } }
				: ok({}),
		async ({ client }) => {
			const { tools } = await client.listTools();
			assert.deepEqual(tools.map((tool) => tool.name), [...CONTROL_TOOL_OPERATIONS]);
		},
	);
});

test('malformed connected tool entries are dropped rather than offered', async () => {
	await withAdapter(
		(request) =>
			request.op === 'list_connected_tools'
				? ok({ tools: [DRAW, { name: 'no separator', inputSchema: {} }, { name: 'diagrams__nope' }, 'junk', { name: 'show_window', inputSchema: {} }] })
				: ok({}),
		async ({ client }) => {
			const { tools } = await client.listTools();
			assert.deepEqual(tools.map((tool) => tool.name).slice(CONTROL_TOOL_OPERATIONS.length), ['diagrams__draw']);
		},
	);
});

test('the agent is told when the set of connected tools changes, through one held request per change', async () => {
	let tools = [];
	let revision = 'rev-1';
	await withAdapter(
		(request) => {
			if (request.op !== 'list_connected_tools') return ok({});
			// A held watch: answer only once the revision differs.
			if (request.params.after === revision) return undefined;
			return ok({ tools, revision });
		},
		async ({ client, requests, held, nextHeld }) => {
			let notified = 0;
			let notify;
			const changed = new Promise((resolve) => { notify = resolve; });
			client.setNotificationHandler(ToolListChangedNotificationSchema, () => {
				notified += 1;
				notify();
			});
			await nextHeld();
			assert.equal(held.length, 1);
			assert.equal(notified, 0);
			assert.equal(requests.filter((request) => request.params.after === 'rev-1').length, 1);
			tools = [DRAW];
			revision = 'rev-2';
			held.shift()({ tools, revision });
			await changed;
			assert.equal(notified, 1);
			assert.deepEqual((await client.listTools()).tools.at(-1).name, 'diagrams__draw');
			// It re-arms with the new revision and does not spin.
			await nextHeld();
			assert.equal(held.length, 1);
			assert.equal(requests.filter((request) => request.params.after === 'rev-2').length, 1);
			assert.equal(notified, 1);
		},
	);
});

const WORKSPACE_WINDOW_TOOLS = [
	'list_workspace_windows',
	'open_workspace_window',
	'rename_workspace_window',
	'close_workspace_window',
];
const APP_WINDOW_TOOLS = new Set(['show_window', 'close_window', 'list_windows']);

/** Terminay's own tools, each with its description, from the real stdio adapter. */
async function withDescriptions(run) {
	await withAdapter(
		(request) => (request.op === 'list_connected_tools' ? ok({ tools: [] }) : ok({})),
		async ({ client }) => {
			const { tools } = await client.listTools();
			const describe = (name) => {
				const tool = tools.find((candidate) => candidate.name === name);
				assert.ok(tool, `${name} is listed`);
				return tool.description ?? '';
			};
			await run({ tools, describe });
		},
	);
}

// @covers mcp-server: show_window offers the Terminay window
test('show_window offers a Terminay window for files, images and previews', async () => {
	await withDescriptions(async ({ describe }) => {
		const show = describe('show_window');
		assert.match(show, /^Show the user a Terminay window\b/);
		assert.match(show, /asks to see something in a Terminay window/);
		assert.match(show, /show the user a file, an image or a preview/);
		assert.match(show, /data: URI/);
		assert.match(show, /html_file takes only an HTML document/);
		assert.match(show, /opens from a terminal/);
		for (const name of ['close_window', 'list_windows']) {
			assert.match(describe(name), /Terminay windows that show_window or an MCP App opens/, name);
		}
	});
});

// @covers mcp-server: Terminay's other tools point to show_window
test("Terminay's other tools point to show_window and keep the phrase for it", async () => {
	await withDescriptions(async ({ tools, describe }) => {
		const openFile = describe('open_file');
		assert.match(openFile, /viewer tab/);
		assert.match(openFile, /floating preview/);
		assert.match(openFile, /show_window/);
		for (const name of WORKSPACE_WINDOW_TOOLS) {
			assert.match(describe(name), /group of projects/, name);
			assert.match(describe(name), /not a Terminay window/, name);
			assert.match(describe(name), /show_window/, name);
		}
		assert.match(openFile, /show_window, which opens from a terminal/);
		for (const name of WORKSPACE_WINDOW_TOOLS) {
			assert.match(describe(name), /use show_window from a terminal/, name);
		}
		assert.match(describe('create_project'), /the workspace window named by window/);
		for (const name of [
			'open_terminal',
			'focus_terminal',
			'split_terminal',
			'get_layout',
			'focus_tab',
			'move_tab',
			'resize_pane',
			'arrange_tabs',
			'focus_project',
			'focus_home',
			'select_folder',
			'open_file',
			'open_desktop',
			'close_tab',
		]) {
			assert.match(describe(name), /the Terminay view you are talking from/, name);
		}
		// Only the app window tools use the user's phrase for what they open.
		for (const tool of tools) {
			if (APP_WINDOW_TOOLS.has(tool.name)) continue;
			assert.doesNotMatch(
				(tool.description ?? '').replace(/not a Terminay window/giu, ''),
				/Terminay windows?\b/iu,
				tool.name,
			);
		}
	});
});

// @covers mcp-desktop-control: Server desktop screenshot tool
// @covers mcp-desktop-control: Server desktop act tool
test('a desktop tool returns its screenshot as image content, and a stopped batch as an error', async () => {
	const png = Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
	await withAdapter(
		(request) => {
			if (request.op === 'list_connected_tools') return ok({ tools: [] });
			if (request.op === 'desktop_screenshot')
				return ok({ text: 'Screen 4x2.', image: { data: png, mimeType: 'image/png' } }, { modelContext: 'Context from the open window' });
			if (request.op === 'desktop_act')
				return ok({ text: 'Stopped after 1 of 2 actions: gone.', image: { data: png, mimeType: 'image/png' }, failed: true });
			return ok({ text: 'No app windows are open.' });
		},
		async ({ client, requests }) => {
			const shot = await client.callTool({ name: 'desktop_screenshot', arguments: {} });
			assert.equal(shot.isError, undefined);
			assert.deepEqual(shot.content.slice(0, 2), [
				{ type: 'text', text: 'Screen 4x2.' },
				{ type: 'image', data: png, mimeType: 'image/png' },
			]);
			// What a window left for the model rides along, as on any other result.
			assert.equal(shot.content.length, 3);
			assert.match(shot.content[2].text, /Context from the open window/u);
			// The base64 is not repeated as text.
			assert.equal(JSON.stringify(shot.content[0]).includes(png), false);
			const act = await client.callTool({
				name: 'desktop_act',
				arguments: { actions: [{ type: 'click', x: 1, y: 2 }, { type: 'key', keys: 'Return' }] },
			});
			assert.equal(act.isError, true);
			assert.equal(act.content[0].text, 'Stopped after 1 of 2 actions: gone.');
			assert.equal(act.content[1].type, 'image');
			assert.deepEqual(requests.find((request) => request.op === 'desktop_act').params, {
				actions: [{ type: 'click', x: 1, y: 2 }, { type: 'key', keys: 'Return' }],
			});
			const windows = await client.callTool({ name: 'desktop_windows', arguments: {} });
			assert.deepEqual(windows.content, [{ type: 'text', text: 'No app windows are open.' }]);
			// Neither a file path nor a launch reaches the server.
			const launch = await client.callTool({ name: 'desktop_act', arguments: { actions: [{ type: 'launch', app: 'terminal' }] } });
			assert.equal(launch.isError, true);
			// An argument the tool does not take reaches the server, which refuses it.
			await client.callTool({ name: 'desktop_screenshot', arguments: { savePath: '/tmp/x.png' } });
			assert.deepEqual(requests.findLast((request) => request.op === 'desktop_screenshot').params, { savePath: '/tmp/x.png' });
			const tools = (await client.listTools()).tools;
			const screenshot = tools.find((tool) => tool.name === 'desktop_screenshot');
			assert.equal(screenshot.annotations.readOnlyHint, true);
			assert.equal('savePath' in screenshot.inputSchema.properties, false);
			assert.match(tools.find((tool) => tool.name === 'open_desktop').description, /desktop_screenshot/u);
		},
	);
});
