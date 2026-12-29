import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
import test from 'node:test';
import { LanguageSessionRuntime } from '../dist/extensions/languageSessionRuntime.js';

function mockLanguageServer(hoverContents) {
	const child = new EventEmitter();
	child.stdin = new EventEmitter();
	child.stdout = new EventEmitter();
	child.stderr = new EventEmitter();
	const responses = {
		initialize: { capabilities: {} },
		'textDocument/hover':
			hoverContents === undefined ? undefined : { contents: hoverContents },
	};
	child.stdin.write = (chunk) => {
		child.stdin.errorListenersAtFirstWrite ??=
			child.stdin.listenerCount('error');
		if (!Buffer.isBuffer(chunk)) return true;
		const { id, method } = JSON.parse(chunk.toString('utf8'));
		const result = responses[method];
		if (result !== undefined) {
			const body = JSON.stringify({ jsonrpc: '2.0', id, result });
			child.stdout.emit(
				'data',
				Buffer.from(
					`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
				),
			);
		}
		return true;
	};
	return child;
}

// @covers extension-platform: Language session lifecycle in the extension host
test('a language server stdin error is contained to its session', async () => {
	const children = {
		failed: mockLanguageServer(),
		healthy: mockLanguageServer('still running'),
	};
	const exits = [];
	const runtime = new LanguageSessionRuntime({
		spawnProcess: (_command, _args, { cwd }) =>
			children[cwd === resolve('failed') ? 'failed' : 'healthy'],
		onDiagnostics: () => undefined,
		onSessionExit: (exit) => exits.push(exit),
	});
	runtime.register('stub', {
		launch: () => ({ command: 'mock-language-server' }),
	});
	const path = 'a.ts';
	const handle = (method, sessionId, input = {}) =>
		runtime.handle(
			method,
			{ ...input, sessionId },
			new AbortController().signal,
		);

	for (const sessionId of ['failed', 'healthy']) {
		await handle('language.session.start', sessionId, {
			languageServerId: 'stub',
			projectRoot: resolve(sessionId),
		});
		await handle('language.document.open', sessionId, {
			path,
			languageId: 'typescript',
			revision: 1,
			text: 'const a = 1;',
		});
	}
	await handle('language.document.change', 'failed', {
		path,
		revision: 2,
		text: 'const a = 2;',
	});

	const position = { line: 0, character: 0 };
	const pending = assert.rejects(
		handle('language.hover', 'failed', { path, position }),
		{
			name: 'LanguageServerUnavailableError',
			message: 'language server exited',
		},
	);
	const streamError = Object.assign(
		new Error('simulated language server stdin error'),
		{ code: 'EPIPE' },
	);
	assert.doesNotThrow(() => children.failed.stdin.emit('error', streamError));
	assert.deepEqual(exits, []);

	children.failed.emit('exit', 1, null);
	await pending;
	assert.doesNotThrow(() => children.failed.stdin.emit('error', streamError));
	assert.deepEqual(exits, [
		{
			sessionId: 'failed',
			languageServerId: 'stub',
			reason: 'exited',
			exitCode: 1,
		},
	]);
	await assert.rejects(handle('language.hover', 'failed', { path, position }), {
		name: 'LanguageServerUnavailableError',
	});
	assert.deepEqual(
		await handle('language.hover', 'healthy', { path, position }),
		{
			contents: 'still running',
			isTruncated: false,
		},
	);
	assert.ok(
		children.failed.stdin.errorListenersAtFirstWrite,
		'stdin errors are handled before the first write',
	);
});
