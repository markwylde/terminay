import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

/** Replacements that must land inside a pipe read. Unprotected code ends
 * within the first few. */
const LANDINGS = 60;
/** Samples to take before giving up on landing them. */
const SAMPLES = 2_000;
/** Evaluations kept waiting, so one is usually due when a read begins. */
const EVALUATIONS_IN_FLIGHT = 8;

const sourcePath = (path) =>
	JSON.stringify(fileURLToPath(new URL(`../${path}`, import.meta.url)));

/**
 * The real foreground observer and the real host query, watching a process
 * that keeps its terminal busy. `land` is what the inspector evaluates: V8 runs
 * it wherever the main thread enters a function, so it acts only when that is
 * Node's read callback, before the callback has looked at its stream.
 */
const OBSERVED_PROCESS = `
import { spawn } from 'node:child_process';
import { createForegroundObserver } from ${sourcePath('packages/server-core/src/terminalService/nodePty.ts')};
import { resolveTerminalForegroundProcess } from ${sourcePath('electron/processCwd.ts')};

const busy = spawn('sleep', ['120'], { stdio: 'ignore' });
process.on('exit', () => busy.kill());
const observer = createForegroundObserver(
	{ pid: busy.pid, process: 'sleep' },
	'bash',
	{ intervalMs: 60_000, setInterval: () => 0, clearInterval: () => {} },
	resolveTerminalForegroundProcess,
);
const seen = [];
observer.subscribe((event) => seen.push(event));
let landings = 0;
globalThis.land = () => {
	if (landings >= ${LANDINGS}) return;
	if (!new Error().stack.includes('onStreamRead')) return;
	landings += 1;
	observer.observeFresh().catch(() => {});
};
for (let taken = 0; landings < ${LANDINGS} && taken < ${SAMPLES}; taken += 1) {
	await observer.poll();
	await new Promise((resolve) => setImmediate(resolve));
}
await observer.observeFresh();
process.stdout.write(JSON.stringify({ landings, last: seen.at(-1) }), () =>
	process.exit(0),
);
`;

// @covers terminal-workspace: Abandoned host queries
test(
	'replacing a foreground observation while its pipe is being read leaves the process running',
	{ skip: process.platform === 'win32' },
	async (t) => {
		const directory = await mkdtemp(join(tmpdir(), 'terminay-host-query-'));
		t.after(() => rm(directory, { recursive: true, force: true }));
		const entry = join(directory, 'observed.mjs');
		await build({
			bundle: true,
			format: 'esm',
			outfile: entry,
			platform: 'node',
			stdin: {
				contents: OBSERVED_PROCESS,
				loader: 'ts',
				resolveDir: process.cwd(),
			},
			target: 'node24',
		});

		const child = spawn(process.execPath, ['--inspect=127.0.0.1:0', entry], {
			stdio: ['ignore', 'pipe', 'pipe'],
		});
		t.after(() => child.kill('SIGKILL'));
		let stdout = '';
		let stderr = '';
		let socket;
		child.stdout.on('data', (chunk) => {
			stdout += chunk;
		});
		child.stderr.on('data', (chunk) => {
			stderr += chunk;
			const url = /ws:\/\/\S+(?=\s)/u.exec(stderr)?.[0];
			if (url !== undefined) socket ??= evaluateRepeatedly(url);
		});
		const ended = await new Promise((resolve) => {
			const timer = setTimeout(() => resolve('timed out'), 60_000);
			child.once('close', (code) => {
				clearTimeout(timer);
				resolve(code);
			});
			// An attached inspector holds a finished process open.
			child.stderr.on('data', () => {
				if (stderr.includes('Waiting for the debugger')) socket?.close();
			});
		});
		socket?.close();

		assert.equal(ended, 0, stderr);
		const { landings, last } = JSON.parse(stdout);
		assert.equal(
			landings,
			LANDINGS,
			'evaluations did not land inside onStreamRead, so nothing was tested',
		);
		assert.equal(last.processName, 'sleep');
		assert.equal(last.observation, 'available');
	},
);

function evaluateRepeatedly(url) {
	const socket = new WebSocket(url);
	let id = 0;
	const evaluate = () => {
		if (socket.readyState !== WebSocket.OPEN) return;
		id += 1;
		socket.send(
			JSON.stringify({
				id,
				method: 'Runtime.evaluate',
				params: { expression: 'globalThis.land?.()' },
			}),
		);
	};
	socket.addEventListener('open', () => {
		for (let index = 0; index < EVALUATIONS_IN_FLIGHT; index += 1) evaluate();
	});
	socket.addEventListener('message', evaluate);
	socket.addEventListener('error', () => {});
	return socket;
}
