import assert from 'node:assert/strict';
import test from 'node:test';
import {
	commandPasteInput,
	commandSubmissionInput,
	SUBMIT_INPUT,
	TERMINAL_KEYS,
	terminalInputKey,
	TYPE_CHUNK_CHARS,
	TYPE_DELAY_MS,
	SUBMIT_DELAY_MS,
	typedChunks,
	writeSeparatedInput,
	TerminalPresentationCheckpointAuthority,
	TerminalService,
} from '../dist/index.js';

function createPtyFactory() {
	const processes = [];
	return {
		processes,
		spawn(options) {
			const dataListeners = new Set();
			const process = {
				pid: 7000 + processes.length,
				options,
				write() {},
				resize() {},
				kill() {},
				onData(listener) {
					dataListeners.add(listener);
					return () => dataListeners.delete(listener);
				},
				onExit() {
					return () => {};
				},
				emitData(value) {
					const bytes = new TextEncoder().encode(value);
					for (const listener of dataListeners) listener(bytes);
				},
			};
			processes.push(process);
			return process;
		},
	};
}

test('command submission adds bracketed-paste markers only when enabled', () => {
	assert.equal(
		commandSubmissionInput('X=1 env', true),
		'\u001b[200~X=1 env\u001b[201~\r',
	);
	assert.equal(commandSubmissionInput('X=1 env', false), 'X=1 env\r');
	assert.equal(
		commandSubmissionInput('one\ntwo\r\nthree', false),
		'one\rtwo\rthree\r',
	);
	assert.equal(
		commandSubmissionInput('one\ntwo', true),
		'\u001b[200~one\ntwo\u001b[201~\r',
	);
});

test("terminal service reports the program's bracketed paste mode", async () => {
	const pty = createPtyFactory();
	const service = new TerminalService({
		serverId: 'server-paste',
		ptyFactory: pty,
		presentationCheckpoints: new TerminalPresentationCheckpointAuthority(),
	});
	await service.createSession({
		projectId: 'project-paste',
		sessionId: 'session-paste',
		cols: 80,
		rows: 24,
	});
	const [process] = pty.processes;

	assert.equal(await service.bracketedPasteMode('session-paste'), false);
	process.emitData('\u001b[?2004h$ ');
	assert.equal(await service.bracketedPasteMode('session-paste'), true);
	process.emitData('\u001b[?2004l');
	assert.equal(await service.bracketedPasteMode('session-paste'), false);
	await service.stop?.();
});

test('terminal service reports bracketed paste off without a presentation emulator', async () => {
	const pty = createPtyFactory();
	const service = new TerminalService({
		serverId: 'server-plain',
		ptyFactory: pty,
	});
	await service.createSession({
		projectId: 'project-plain',
		sessionId: 'session-plain',
		cols: 80,
		rows: 24,
	});
	pty.processes[0].emitData('\u001b[?2004h');
	assert.equal(await service.bracketedPasteMode('session-plain'), false);
	await service.stop?.();
});

test('a paste and the keys after it are separate writes, with a pause before each key', async () => {
	assert.equal(commandPasteInput('a\nb', false), 'a\rb');
	assert.equal(commandPasteInput('a\nb', true), '\u001b[200~a\nb\u001b[201~');
	const writes = [];
	const pauses = [];
	const bytes = await writeSeparatedInput(
		{ body: 'hello', keys: [TERMINAL_KEYS.Backspace, SUBMIT_INPUT] },
		async (data) => {
			writes.push(data);
		},
		{
			sleep: async (ms) => {
				pauses.push([ms, writes.length]);
			},
		},
	);
	assert.deepEqual(writes, ['hello', '\u007f', '\r']);
	assert.equal(bytes, 7);
	// Each key waits for its own pause after what came before it.
	assert.equal(pauses.length, 2);
	assert.deepEqual(
		pauses.map(([, written]) => written),
		[1, 2],
	);
	assert.ok(pauses.every(([ms]) => ms > 0));
});

test('with no text, Enter is written at once', async () => {
	const writes = [];
	let paused = false;
	await writeSeparatedInput(
		{ body: '', keys: [SUBMIT_INPUT] },
		async (data) => {
			writes.push(data);
		},
		{
			sleep: async () => {
				paused = true;
			},
		},
	);
	assert.deepEqual(writes, ['\r']);
	assert.equal(paused, false);
});

test('a queued body is prepared after the previous submission finishes', async () => {
	const writes = [];
	const key = terminalInputKey('server-a', 'session-1');
	const write = async (data) => {
		writes.push(data);
	};
	const sleep = () => new Promise((resolve) => setImmediate(resolve));
	await Promise.all([
		writeSeparatedInput({ body: 'A', keys: [SUBMIT_INPUT] }, write, { terminal: key, sleep }),
		writeSeparatedInput(
			{
				body: async () => {
					assert.deepEqual(writes, ['A', '\r']);
					return 'B';
				},
				keys: [SUBMIT_INPUT],
			},
			write,
			{ terminal: key, sleep },
		),
	]);
	assert.deepEqual(writes, ['A', '\r', 'B', '\r']);
});

test('cancelling while preparing the body writes nothing and releases the queue', async () => {
	const writes = [];
	const write = async (data) => {
		writes.push(data);
	};
	const controller = new AbortController();
	const preparing = Promise.withResolvers();
	const prepared = Promise.withResolvers();
	const terminal = terminalInputKey('server-a', 'session-1');
	const submission = writeSeparatedInput(
		{
			body: () => {
				preparing.resolve();
				return prepared.promise;
			},
			keys: [SUBMIT_INPUT],
		},
		write,
		{ terminal, signal: controller.signal },
	);
	await preparing.promise;
	const next = writeSeparatedInput(
		{ body: '', keys: [SUBMIT_INPUT] },
		write,
		{ terminal },
	);
	controller.abort();
	prepared.resolve('a complete paste');
	await assert.rejects(submission, { name: 'AbortError' });
	await next;
	assert.deepEqual(writes, ['\r']);
});

test('a cancelled submission writes nothing after the pause', async () => {
	const writes = [];
	const controller = new AbortController();
	await assert.rejects(
		writeSeparatedInput(
			{ body: 'text', keys: [SUBMIT_INPUT] },
			async (data) => {
				writes.push(data);
			},
			{
				signal: controller.signal,
				sleep: async () => {
					controller.abort();
				},
			},
		),
		{ name: 'AbortError' },
	);
	assert.deepEqual(writes, ['text']);
});

test('a failed write stops the submission and releases the terminal', async () => {
	const key = terminalInputKey('server-a', 'session-2');
	const writes = [];
	const sleep = async () => {};
	await assert.rejects(
		writeSeparatedInput(
			{ body: 'text', keys: [TERMINAL_KEYS.Backspace, SUBMIT_INPUT] },
			async (data) => {
				if (data === TERMINAL_KEYS.Backspace) throw new Error('terminal exited');
				writes.push(data);
			},
			{ terminal: key, sleep },
		),
		/terminal exited/,
	);
	assert.deepEqual(writes, ['text']);
	// The next submission is not blocked by the failed one.
	await writeSeparatedInput(
		{ body: 'next', keys: [] },
		async (data) => {
			writes.push(data);
		},
		{ terminal: key, sleep },
	);
	assert.deepEqual(writes, ['text', 'next']);
});

test('typed text is written in chunks, a short pause apart, then Enter after the submit pause', async () => {
	assert.equal(TYPE_CHUNK_CHARS, 128);
	assert.equal(TYPE_DELAY_MS, 10);
	const writes = [];
	const pauses = [];
	const body = 'x'.repeat(300);
	const bytes = await writeSeparatedInput(
		{ body, keys: [SUBMIT_INPUT] },
		async (data) => {
			writes.push(data);
		},
		{
			typeChunkChars: TYPE_CHUNK_CHARS,
			sleep: async (ms) => {
				pauses.push([ms, writes.length]);
			},
		},
	);
	assert.deepEqual(
		writes.map((data) => data.length),
		[128, 128, 44, 1],
	);
	assert.equal(writes.slice(0, -1).join(''), body);
	assert.equal(writes.at(-1), '\r');
	assert.equal(bytes, 301);
	// 10 ms between chunks, then the 50 ms submit pause before Enter.
	assert.deepEqual(pauses, [
		[TYPE_DELAY_MS, 1],
		[TYPE_DELAY_MS, 2],
		[SUBMIT_DELAY_MS, 3],
	]);
});

test('typed chunks never split a surrogate pair', () => {
	const text = `${'a'.repeat(127)}😀b${'é'.repeat(3)}`;
	const chunks = typedChunks(text, 128);
	assert.equal(chunks.join(''), text);
	assert.ok(chunks.every((chunk) => chunk.length <= 128));
	assert.equal(chunks[0], 'a'.repeat(127));
	assert.ok(chunks[1].startsWith('😀'));
	assert.deepEqual(typedChunks('', 128), []);
	assert.throws(() => typedChunks('abc', 0), RangeError);
});

test('without typing, the body is one write as before', async () => {
	const writes = [];
	const pauses = [];
	await writeSeparatedInput(
		{ body: 'y'.repeat(300), keys: [SUBMIT_INPUT] },
		async (data) => {
			writes.push(data);
		},
		{
			sleep: async (ms) => {
				pauses.push(ms);
			},
		},
	);
	assert.deepEqual(
		writes.map((data) => data.length),
		[300, 1],
	);
	assert.deepEqual(pauses, [SUBMIT_DELAY_MS]);
});

test('typing cancelled mid-text writes no more chunks and no Enter, and releases the terminal', async () => {
	const key = terminalInputKey('server-a', 'session-3');
	const writes = [];
	const controller = new AbortController();
	await assert.rejects(
		writeSeparatedInput(
			{ body: 'z'.repeat(300), keys: [SUBMIT_INPUT] },
			async (data) => {
				writes.push(data);
			},
			{
				terminal: key,
				typeChunkChars: 128,
				signal: controller.signal,
				sleep: async () => {
					if (writes.length === 1) controller.abort();
				},
			},
		),
		{ name: 'AbortError' },
	);
	assert.deepEqual(writes, ['z'.repeat(128)]);
	await writeSeparatedInput(
		{ body: 'next', keys: [SUBMIT_INPUT] },
		async (data) => {
			writes.push(data);
		},
		{ terminal: key, typeChunkChars: 128, sleep: async () => {} },
	);
	assert.deepEqual(writes.slice(1), ['next', '\r']);
});

test('typing cancelled while queued behind another submission writes nothing', async () => {
	const key = terminalInputKey('server-a', 'session-4');
	const writes = [];
	const controller = new AbortController();
	const write = async (data) => {
		writes.push(data);
	};
	const first = writeSeparatedInput({ body: 'first', keys: [SUBMIT_INPUT] }, write, {
		terminal: key,
		sleep: async () => {
			controller.abort();
		},
	});
	const second = writeSeparatedInput({ body: 'w'.repeat(200), keys: [SUBMIT_INPUT] }, write, {
		terminal: key,
		typeChunkChars: 128,
		signal: controller.signal,
		sleep: async () => {},
	});
	await first;
	await assert.rejects(second, { name: 'AbortError' });
	assert.deepEqual(writes, ['first', '\r']);
});

test('a failed typed chunk stops the rest and the Enter, and releases the terminal', async () => {
	const key = terminalInputKey('server-a', 'session-5');
	const writes = [];
	let calls = 0;
	await assert.rejects(
		writeSeparatedInput(
			{ body: 'q'.repeat(300), keys: [SUBMIT_INPUT] },
			async (data) => {
				calls += 1;
				if (calls === 2) throw new Error('terminal exited');
				writes.push(data);
			},
			{ terminal: key, typeChunkChars: 128, sleep: async () => {} },
		),
		/terminal exited/,
	);
	assert.deepEqual(writes, ['q'.repeat(128)]);
	await writeSeparatedInput(
		{ body: 'next', keys: [] },
		async (data) => {
			writes.push(data);
		},
		{ terminal: key, typeChunkChars: 128, sleep: async () => {} },
	);
	assert.deepEqual(writes, ['q'.repeat(128), 'next']);
});
