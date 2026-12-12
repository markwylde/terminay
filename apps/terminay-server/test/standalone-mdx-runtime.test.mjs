import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import {
	MdxRuntimeClient,
	TerminayClient,
	TerminayClientFacade,
	WebSocketByteTransport,
} from '@terminay/client-core';
import { WebSocket } from 'ws';
import {
	standaloneStartArgs,
	startStandaloneServer,
} from './fixtures/standalone-server.mjs';
import { withoutServerDesktop } from './fixtures/without-server-desktop.mjs';

// Issue #1023: the standalone server authenticates a paired client as `admin`
// with no project claim, and the MDX runtime refused every such client, so a
// preview never compiled. This drives mdx.* over a real standalone connection.

const files = {
	'docs/page.mdx': '# Hello from MDX\n',
	'node_modules/react/package.json': '{"main":"index.js"}',
	'node_modules/react/index.js':
		'export default { createElement(type, props) { return { type, props } } }',
	'node_modules/react/jsx-runtime.js':
		'export const Fragment = Symbol.for("fragment"); export const jsx = (type, props) => ({ type, props }); export const jsxs = jsx;',
	'node_modules/react-dom/client.js':
		'export function createRoot() { return { render() {} } }',
};

const forbidden = (error) =>
	error?.code === 'forbidden' || error?.cause?.code === 'forbidden';

// @covers mdx-browser-runtime: Server-side ownership and remote clients
test('the standalone server compiles, streams and disposes an MDX runtime for its paired client', {
	timeout: 90000,
}, async (t) => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-mdx-runtime-'));
	let client;
	let stop;
	try {
		const projectRoot = join(root, 'project');
		for (const [path, content] of Object.entries(files)) {
			await mkdir(dirname(join(projectRoot, path)), { recursive: true });
			await writeFile(join(projectRoot, path), content);
		}
		await withoutServerDesktop(join(root, 'data'));
		const started = await startStandaloneServer(t, {
			root,
			args: standaloneStartArgs({
				serverId: 'mdx-runtime-test',
				root,
				projectRoot,
			}),
		});
		stop = started.stop;
		const token = new URLSearchParams(
			new URL(started.ready.pairing.pairingUrl).hash.slice(1),
		).get('pairingToken');
		assert.ok(token);
		client = new TerminayClient({
			transport: new WebSocketByteTransport({
				origin: started.ready.protocolEndpoint,
				authToken: token,
				WebSocket,
			}),
			clientId: 'mdx-runtime-test',
			reconnect: false,
		});
		await client.connect();
		const mdx = new MdxRuntimeClient(new TerminayClientFacade(client));

		const compiled = await mdx.compile('default', 'docs/page.mdx');
		assert.equal(compiled.entryResourceId, 'entry');
		assert.match(new TextDecoder().decode(compiled.code), /Hello from MDX/);

		const range = await mdx.resource(
			'default',
			compiled.runtimeId,
			'entry',
			0,
			compiled.code.byteLength,
		);
		assert.deepEqual([...range.bytes], [...compiled.code]);

		await mdx.dispose('default', compiled.runtimeId);
		await assert.rejects(
			mdx.resource('default', compiled.runtimeId, 'entry', 0, 1),
			forbidden,
			'a disposed runtime is gone',
		);
		await assert.rejects(
			mdx.compile('not-a-project', 'docs/page.mdx'),
			forbidden,
			'a project the server does not host is refused',
		);
	} finally {
		await client?.close?.();
		await stop?.();
		await rm(root, { recursive: true, force: true });
	}
});
