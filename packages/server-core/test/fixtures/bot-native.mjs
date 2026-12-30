// Deterministic native Claude control stream for host lifecycle tests.

import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { MessageChannel } from 'node:worker_threads';

if (process.env.FAKE_IGNORE_EOF === '1') {
	const { port1 } = new MessageChannel();
	port1.on('message', () => {});
}
const send = (value) => process.stdout.write(`${JSON.stringify(value)}\n`);
/** What `post-mdx` shows under its reply: styles, state, a link and a try at the network. */
const MESSAGE_MDX = `import { useEffect, useState } from 'react'

export const Counter = () => {
  const [n, setN] = useState(0)
  return <button id="count" onClick={() => setN(n + 1)}>Pressed {n}</button>
}
export const Reach = () => {
  const [said, say] = useState('trying')
  useEffect(() => { fetch('https://example.com/').then(() => say('online'), () => say('offline')) }, [])
  return <p className="t-meta" id="reach">Network: {said}</p>
}

<style>
  @keyframes drift { to { background-position: 200% 0 } }
  h1 { font-size: 44px; background: linear-gradient(90deg, #ff4d8d, #7c5cff, #21c7ff, #ff4d8d) 0 0 / 200%; background-clip: text; color: transparent; animation: drift 6s linear infinite }
  .card { border-radius: 16px; padding: 20px; color: white; background: linear-gradient(135deg, #2b1055, #7597de) }
</style>

# Hello, world

<div className="card">

This card has **its own** CSS, and a [link](https://example.com/pulls/1353).

</div>

- Plain Markdown
- in the appearance's colours

<Counter />

<Reach />`;
/** `threadId`: answer in the thread the briefing names, as a real agent is told to.
 * `attachment`: a file name to attach from the fixture's attachment directory. */
async function postReply(
	needsHuman = false,
	threadId = undefined,
	attachment = undefined,
	silent = false,
	/** Another bot's channel: a mention is answered in the host's thread. */
	botId = undefined,
	banner = false,
	workflow = false,
	mdx = false,
	history = false,
	echoKey = false,
	terminalLinks = undefined,
) {
	if (
		!process.env.TERMINAY_RUNTIME_SOCKET ||
		process.env.FAKE_MCP_DISCONNECTED === '1'
	)
		return;
	const env = process.env;
	await new Promise((resolve, reject) => {
		const socket = connect(env.TERMINAY_RUNTIME_SOCKET);
		const requests = [
			{
				method: 'initialize',
				params: {
					protocolVersion: '2025-03-26',
					clientInfo: { name: 'fixture', version: '1' },
					capabilities: {},
				},
			},
			{ method: 'tools/list' },
			needsHuman
				? {
						method: 'tools/call',
						params: { name: 'triggers_list', arguments: {} },
					}
				: {
						method: 'tools/call',
						params: {
							name: 'chat_post',
							arguments: {
								text: botId
									? 'Answer from the mentioned bot'
									: echoKey
										? `key: ${process.env.ANTHROPIC_AUTH_TOKEN}`
										: 'secret',
								key: 'fixture-reply',
								...(mdx ? { mdx: MESSAGE_MDX } : {}),
								...(threadId ? { threadId } : {}),
								...(botId ? { botId } : {}),
								...(attachment
									? {
											attachments: [
												{
													path: `/tmp/fixture-attachments/${attachment}`,
													name: attachment,
												},
											],
										}
									: {}),
							},
						},
					},
		];
		if (terminalLinks) {
			const [main, reply] = terminalLinks;
			const post = (text, key, root) => ({
				method: 'tools/call',
				params: {
					name: 'chat_post',
					arguments: { text, key, ...(root ? { threadId: root } : {}) },
				},
			});
			// These are the real tags copied from the scoped listing. The stale
			// example keeps the same handle and changes only the instance.
			const stale = reply.replace(/@\d+"/, '@0"');
			requests.splice(2, 1,
				post(`The web build is in this terminal.\n\n${main}`, 'terminal-root'),
				(root) => post(
					`Open the API build here.\n\n${reply}\n\nThe earlier terminal was closed.\n\n${stale}`,
					'terminal-reply', root.messageId,
				),
			);
		}
		// Populate a second page of durable history through the real chat tool.
		if (history)
			requests.splice(
				2,
				0,
				...Array.from({ length: 26 }, (_, index) => ({
					method: 'tools/call',
					params: {
						name: 'chat_post',
						arguments: {
							text: `Archived update ${index + 1}`,
							key: `fixture-history-${index + 1}`,
						},
					},
				})),
			);
		// A trigger execution that needs a human reports it with its trigger's revision.
		if (needsHuman)
			requests.push((listed) => ({
				method: 'tools/call',
				params: {
					name: 'outcome_report',
					arguments: {
						disposition: 'needs-human',
						reason: 'The support portal refused the login.',
						action: 'Add the support portal password to the bot’s secrets',
						revision: listed.items[0].revision,
						key: 'fixture-needs-human',
					},
				},
			}));
		// `set-banner`: show the page the test left in the attachment
		// directory as the bot's banner, at whatever revision it is now.
		if (banner)
			requests.splice(
				2,
				0,
				{
					method: 'tools/call',
					params: { name: 'banner_get', arguments: {} },
				},
				(read) => ({
					method: 'tools/call',
					params: {
						name: 'banner_set',
						arguments: {
							path: '/tmp/fixture-attachments/banner.html',
							summary:
								'<b>2 issues</b> in flight · <span data-tone="good">#879 ready</span>',
							data: { next: '07:42' },
							actions: [
								{ id: 'solve', label: 'Solve', message: 'Solve issue #{issue}' },
							],
							revision: read.revision,
							key: `fixture-banner-${read.revision}`,
						},
					},
				}),
			);
		// `show-workflow`: make a workflow of its own and show it in the reply.
		if (workflow)
			requests.splice(
				2,
				1,
				{
					method: 'tools/call',
					params: {
						name: 'workflows_create',
						arguments: {
							title: 'Ship the hover fix',
							steps: [
								{ title: 'Reproduce it' },
								{ title: 'Fix it' },
								{ title: 'Check it' },
							],
							key: 'fixture-workflow',
						},
					},
				},
				(made) => ({
					method: 'tools/call',
					params: {
						name: 'chat_post',
						arguments: {
							text: `secret\n\n${made.tag}\n\nThat is all.`,
							key: 'fixture-reply',
							...(threadId ? { threadId } : {}),
						},
					},
				}),
			);
		// Connects and loads its tools, as every agent does, but posts nothing.
		if (silent) requests.splice(2);
		let previous = null;
		let index = 0,
			buffer = '';
		const next = () =>
			socket.write(
				`${JSON.stringify({
					token: env.TERMINAY_RUNTIME_TOKEN,
					message: {
						jsonrpc: '2.0',
						id: index + 1,
						...(typeof requests[index] === 'function'
							? requests[index](previous)
							: requests[index]),
					},
				})}\n`,
			);
		socket.on('error', reject);
		socket.on('connect', next);
		socket.on('data', (chunk) => {
			buffer += chunk;
			let at = buffer.indexOf('\n');
			while (at >= 0) {
				const result = JSON.parse(buffer.slice(0, at));
				buffer = buffer.slice(at + 1);
				const text = result.result?.content?.[0]?.text;
				try {
					previous = text ? JSON.parse(text) : null;
				} catch {
					previous = null;
				}
				if (result.error) {
					socket.destroy();
					reject(Error(result.error.message));
					return;
				}
				if (++index === requests.length) {
					socket.end();
					resolve();
				} else next();
				at = buffer.indexOf('\n');
			}
		});
	});
}
/**
 * Terminay MCP calls through the bot's own relay (ADR-0134): a project, a
 * terminal in it, the same keystrokes twice (one folded row) and a refused
 * close. Each later request may read the previous result.
 */
/** What the Terminay MCP calls saw, for a test to explain a failure. */
function traceActions(line) {
	if (process.env.TERMINAY_FAKE_BOT_ROOT)
		appendFileSync(
			`${process.env.TERMINAY_FAKE_BOT_ROOT}/terminay-actions.log`,
			`${line}\n`,
		);
}
async function terminayActions() {
	const env = process.env;
	traceActions(`socket=${env.TERMINAY_MCP_SOCKET ?? 'unset'}`);
	if (!env.TERMINAY_MCP_SOCKET) return;
	const call = (name, args) => ({
		method: 'tools/call',
		params: { name, arguments: args },
	});
	const steps = [
		{
			method: 'initialize',
			params: {
				protocolVersion: '2025-03-26',
				clientInfo: { name: 'fixture', version: '1' },
				capabilities: {},
			},
		},
		() => call('create_project', { root: '~', name: 'fixture-api' }),
		(state) => call('open_terminal', { project: state.project, name: 'build' }),
		(state) =>
			call('write_terminal', { terminal: state.terminal, text: 'echo ready' }),
		(state) =>
			call('write_terminal', { terminal: state.terminal, text: 'echo ready' }),
		() => call('close_terminal', { terminal: 'missing-terminal' }),
	];
	const state = {};
	await new Promise((resolve, reject) => {
		const socket = connect(env.TERMINAY_MCP_SOCKET);
		let index = 0,
			buffer = '';
		const next = () => {
			const step = steps[index];
			socket.write(
				`${JSON.stringify({
					token: env.TERMINAY_MCP_TOKEN,
					message: {
						jsonrpc: '2.0',
						id: index + 1,
						...(typeof step === 'function' ? step(state) : step),
					},
				})}\n`,
			);
		};
		socket.on('error', reject);
		socket.on('connect', next);
		socket.on('data', (chunk) => {
			buffer += chunk;
			let at = buffer.indexOf('\n');
			while (at >= 0) {
				const reply = JSON.parse(buffer.slice(0, at));
				buffer = buffer.slice(at + 1);
				traceActions(JSON.stringify(reply).slice(0, 600));
				// A long result may be cut short of valid JSON, so read the
				// handles by pattern.
				const text = reply.result?.content?.[0]?.text ?? '';
				const project = /"project":"([^"]+)"/.exec(text)?.[1];
				const terminal = /"terminal":"([^"]+)"/.exec(text)?.[1];
				if (project) state.project = project;
				if (terminal) state.terminal = terminal;
				if (++index === steps.length) {
					socket.end();
					resolve();
				} else next();
				at = buffer.indexOf('\n');
			}
		});
	});
}
async function terminalChatReferences(projects) {
	const socket = connect(process.env.TERMINAY_MCP_SOCKET);
	const lines = createInterface({ input: socket, crlfDelay: Infinity });
	const replies = lines[Symbol.asyncIterator]();
	const call = async (id, method, params) => {
		socket.write(`${JSON.stringify({
			token: process.env.TERMINAY_MCP_TOKEN,
			message: { jsonrpc: '2.0', id, method, params },
		})}\n`);
		for (;;) {
			const line = await replies.next();
			if (line.done) throw Error('Terminay listing closed before it replied');
			const response = JSON.parse(line.value);
			if (response.id === id) return response;
		}
	};
	try {
		await call(1, 'initialize', {
			protocolVersion: '2025-03-26',
			clientInfo: { name: 'fixture', version: '1' },
			capabilities: {},
		});
		const listed = await call(2, 'tools/call', { name: 'list_terminals', arguments: {} });
		const text = listed.result?.content?.[0]?.text;
		if (!text?.startsWith('list_terminals ok\n'))
			throw Error(text ?? listed.error?.message ?? 'The terminal listing failed');
		const { terminals } = JSON.parse(text.slice('list_terminals ok\n'.length));
		traceActions(`terminal links: ${terminals.map((row) => `${row.terminal}=${row.chat_reference ?? 'missing'}`).join(', ')}`);
		return projects.map((project) => {
			const tag = terminals.find((row) => row.project_title === project && row.name === 'Build')?.chat_reference;
			if (!tag) throw Error('Terminal listing did not include a chat reference');
			return tag;
		});
	} catch (error) {
		traceActions(`terminal links: ${error?.message ?? error}`);
		throw error;
	} finally {
		lines.close();
		socket.destroy();
	}
}
let ignoreCancel = false;
/** The task of an execution that ended its first turn without posting. */
let silentTask;
/** Set while the fixture is held open by background work. */
let held;
/** An agent left waiting on a Monitor, with a command still running. */
async function holdOnBackgroundWork(prompt) {
	await postReply();
	held = {
		stillWaiting: prompt.includes('still-waiting'),
		ignoreStop: prompt.includes('ignore-stop'),
		cancelStopsBackground: prompt.includes('cancel-stops-background'),
		child: undefined,
	};
	const child = spawn(
		process.execPath,
		[
			'-e',
			"const {MessageChannel}=require('node:worker_threads');const {port1}=new MessageChannel();port1.on('message',()=>{});",
		],
		{ stdio: 'ignore' },
	);
	held.child = child;
	child.unref();
	if (process.env.FAKE_CHILD_PID_FILE)
		writeFileSync(process.env.FAKE_CHILD_PID_FILE, String(child.pid));
	if (prompt.includes('ignore-eof')) {
		const { port1 } = new MessageChannel();
		port1.on('message', () => {});
	}
	send({ type: 'system', subtype: 'init' });
	send({
		type: 'system',
		subtype: 'background_tasks_changed',
		tasks: [
			{
				task_id: 'monitor-1',
				task_type: 'local_bash',
				description: process.env.FAKE_HOLD_DESCRIPTION ?? 'Watch the CI build',
			},
		],
	});
	result();
}
function answerDoneCheck(prompt) {
	send({ type: 'system', subtype: 'init' });
	const line = prompt
		.split('\n')
		.find((candidate) => candidate.startsWith('TERMINAY-DONE '));
	send({
		type: 'result',
		subtype: 'success',
		is_error: false,
		result: held.stillWaiting ? 'Still waiting for the build.' : line,
	});
}
/** Streams `text` as Claude does, a few characters per delta. */
const streamText = (text) => {
	for (let at = 0; at < text.length; at += 4)
		send({
			type: 'stream_event',
			event: {
				type: 'content_block_delta',
				delta: { type: 'text_delta', text: text.slice(at, at + 4) },
			},
		});
};
const result = () =>
	send({ type: 'result', subtype: 'success', is_error: false });
/**
 * A remember prompt (ADR-0152). The new message picks the answer:
 * `remember: <answer>` answers that text (`\\n` for a line break),
 * `remember-wait` never answers, `remember-flood` streams past 16 KiB,
 * `remember-tool` asks to use a tool, `remember-fail` fails,
 * `remember-credential` answers a line holding its credential; anything
 * else answers NONE.
 */
function answerRemember(prompt) {
	const start = prompt.indexOf('<new-message>\n') + '<new-message>\n'.length;
	const message = prompt.slice(
		start,
		prompt.indexOf('\n</new-message>', start),
	);
	send({ type: 'system', subtype: 'init' });
	if (message.includes('remember-wait')) return;
	if (message.includes('remember-flood')) {
		for (let n = 0; n < 20; n++)
			send({
				type: 'stream_event',
				event: {
					type: 'content_block_delta',
					delta: { type: 'text_delta', text: 'x'.repeat(1024) },
				},
			});
		return;
	}
	if (message.includes('remember-tool')) {
		send({
			type: 'control_request',
			request_id: 'remember-tool',
			request: { subtype: 'can_use_tool', tool_name: 'Bash', input: {} },
		});
		return;
	}
	if (message.includes('remember-fail')) {
		send({ type: 'result', subtype: 'error_during_execution', is_error: true });
		return;
	}
	if (message.includes('remember-credential')) {
		// The agent's own credential, which the server must redact.
		send({
			type: 'result',
			subtype: 'success',
			is_error: false,
			result: `- When deploying: sign in with ${process.env.FAKE_KEY}.`,
		});
		return;
	}
	const asked = /remember: (.*)$/m.exec(message)?.[1];
	const answer = asked === undefined ? 'NONE' : asked.replaceAll('\\n', '\n');
	send({ type: 'result', subtype: 'success', is_error: false, result: answer });
}
const lines = createInterface({ input: process.stdin });
lines.on('line', async (line) => {
	const e = JSON.parse(line);
	if (e.type === 'control_request') {
		if (e.request.subtype === 'initialize')
			send({
				type: 'control_response',
				response: { subtype: 'success', request_id: e.request_id },
			});
		else if (
			e.request.subtype === 'interrupt' &&
			process.env.FAKE_IGNORE_CANCEL !== '1' &&
			!ignoreCancel
		) {
			if (held?.cancelStopsBackground) {
				held.child?.kill();
				send({ type: 'system', subtype: 'background_tasks_changed', tasks: [] });
			}
			result();
		} else if (e.request.subtype === 'stop_task' && !held?.ignoreStop)
			send({ type: 'system', subtype: 'background_tasks_changed', tasks: [] });
	} else if (e.type === 'control_response') result();
	else if (e.type === 'user') {
		if (process.env.FAKE_RECORD_INPUT)
			appendFileSync(process.env.FAKE_RECORD_INPUT, `${line}\n`);
		let prompt = Array.isArray(e.message.content)
			? e.message.content
					.filter((block) => block.type === 'text')
					.map((block) => block.text)
					.join('\n')
			: e.message.content;
		const briefing = prompt
			.split('\n')
			.find((line) => line.startsWith('{"executionId":'));
		const context = briefing ? JSON.parse(briefing) : undefined;
		// The task's own words: the chat message, or the server prompt after the
		// briefing. Terminay's fixed briefing text must not pick a behaviour.
		if (context)
			prompt =
				context.triggerMessage?.text ??
				(prompt.slice(prompt.indexOf(briefing) + briefing.length).trim() ||
					prompt);
		// A mentioned bot's task is fixed text, so the thread it reads chooses.
		const cue = context?.mention
			? /guest-(?:hold|silent)/.exec(JSON.stringify(context.mention))?.[0]
			: undefined;
		if (cue) prompt = cue;
		if (prompt.startsWith("You keep a bot's list of standing rules.")) {
			answerRemember(prompt);
			return;
		}
		ignoreCancel = prompt.includes('ignore-cancel');
		// Terminay's one follow-up for a chat session that posted nothing:
		// `silent-reply` answers it with a post, `silent` stays silent.
		if (prompt.startsWith('Just checking:')) {
			send({ type: 'system', subtype: 'init' });
			if (silentTask?.includes('silent-tail'))
				streamText('Still nothing to post.');
			if (silentTask?.includes('silent-reply')) await postReply();
			result();
			return;
		}
		if (prompt.includes('silent-tail')) {
			// Answers in its own output only, streamed, so the end of its text
			// is still held back for redaction when the turn ends.
			silentTask = prompt;
			send({ type: 'system', subtype: 'init' });
			streamText('Nothing for me here, and that is the end.');
			result();
			return;
		}
		if (prompt.includes('silent')) {
			// Ends its turn with no chat post, as an agent that answered only in
			// its own output does.
			silentTask = prompt;
			send({ type: 'system', subtype: 'init' });
			await postReply(false, undefined, undefined, true);
			result();
			return;
		}
		if (prompt.startsWith('Terminay check')) {
			answerDoneCheck(prompt);
			return;
		}
		if (prompt.includes('hold-background')) {
			// Only the task's own words: a briefing may quote another execution's.
			await holdOnBackgroundWork(prompt.trim().split('\n').at(-1));
			return;
		}
		if (prompt === 'closed-approval-stream') {
			send({
				type: 'assistant',
				message: {
					content: [
						{
							type: 'tool_use',
							id: 'report',
							name: 'mcp__terminay_bot__outcome_report',
							input: { reason: 'fixture secret' },
						},
					],
				},
			});
			send({
				type: 'user',
				tool_result_meta: [
					{ id: 'report', non_execution_kind: 'permission-rule' },
				],
				message: {
					content: [
						{
							type: 'tool_result',
							tool_use_id: 'report',
							content:
								'Tool permission request failed: AbortError: Stream closed',
							is_error: true,
						},
					],
				},
			});
			result();
			return;
		}
		if (prompt.includes('eagain')) {
			// What Node prints when the container has no processes left.
			process.stderr.write(
				'node[12855]: pthread_create: Resource temporarily unavailable\n' +
					'Error: spawn /usr/local/bin/codex EAGAIN\n',
				() => process.exit(1),
			);
			return;
		}
		if (prompt.includes('background-stopped')) {
			// Claude Code's report when its print-mode ceiling ends a monitor.
			process.stderr.write(
				'Background tasks still running 10m after the last turn (monitor "CI"); stopping them. Set CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0 to wait indefinitely.\n',
				() => result(),
			);
			return;
		}
		if (prompt.includes('permission')) {
			send({
				type: 'control_request',
				request_id: 'permission',
				request: { subtype: 'can_use_tool', tool_name: 'Shell', input: {} },
			});
			return;
		}
		for (const part of ['sec', 'ret'])
			send({
				type: 'stream_event',
				event: {
					type: 'content_block_delta',
					delta: { type: 'text_delta', text: part },
				},
			});
		send({
			type: 'assistant',
			message: {
				content: [{ type: 'tool_use', id: 'tool', name: 'Task', input: {} }],
			},
		});
		send({ type: 'system', subtype: 'task_progress', description: 'Working' });
		process.stderr.write('runner: secret\n');
		if (prompt.includes('leave-child')) {
			const child = spawn(
				process.execPath,
				[
					'-e',
					"const {MessageChannel}=require('node:worker_threads');const {port1}=new MessageChannel();port1.on('message',()=>{});",
				],
				{ stdio: 'ignore' },
			);
			child.unref();
			send({
				type: 'assistant',
				message: {
					content: [
						{
							type: 'tool_use',
							id: 'child',
							name: 'child',
							input: { pid: child.pid },
						},
					],
				},
			});
		}
		if (prompt.includes('hold')) return;
		// Answers only once the test writes `release` in the fake root, so a
		// reply can be made to land while the user is elsewhere.
		if (prompt.includes('wait-release') && process.env.TERMINAY_FAKE_BOT_ROOT)
			while (!existsSync(`${process.env.TERMINAY_FAKE_BOT_ROOT}/release`))
				await new Promise((resolve) => setTimeout(resolve, 100));
		if (prompt.includes('terminay-actions'))
			await terminayActions().catch((error) =>
				traceActions(`error=${error?.message ?? error}`),
			);
		const terminalProjects = /Show the ([\w.-]+) and ([\w.-]+) terminals\./.exec(prompt)?.slice(1);
		await postReply(
			prompt.includes('fixture-portal-refused'),
			context?.mention?.rootId ?? context?.thread?.rootId,
			/post-file:([\w.-]+)/.exec(prompt)?.[1],
			false,
			context?.mention?.host?.id,
			prompt.includes('set-banner'),
			prompt.includes('show-workflow'),
			prompt.includes('post-mdx'),
			prompt.endsWith('fixture-history'),
			prompt.includes('echo-key'),
			terminalProjects ? await terminalChatReferences(terminalProjects) : undefined,
		);
		result();
	}
});
lines.on('close', () => {
	if (process.env.FAKE_IGNORE_EOF !== '1') process.exit(0);
});
