import assert from 'node:assert/strict';
import test from 'node:test';
import {
	FileViewerClient,
	TERMINAL_OPEN_PATH_CAPABILITY,
	TerminalOpenPathError,
	TerminayTerminalClient,
} from '../dist/index.js';

const identity = { serverId: 'server-a', projectId: 'project-a', sessionId: 'session-a' };

function terminalTransport(reply) {
	const calls = [];
	return {
		calls,
		transport: {
			async query() {
				throw new Error('unexpected query');
			},
			async command(operation, payload) {
				calls.push({ operation, payload });
				return reply(operation, payload);
			},
			subscribe() {
				return { unsubscribe() {} };
			},
		},
	};
}

// @covers terminal-workspace: Authorising a selected-path request
test('openPath sends only the selected text, the terminal identity and the folder', async () => {
	const { calls, transport } = terminalTransport(() => ({
		commandId: 'c1',
		ok: true,
		result: { kind: 'grant', grantId: 'grant-1', path: '/tmp/a.png' },
	}));
	const client = new TerminayTerminalClient(transport);
	const result = await client.openPath({ identity, text: "'/tmp/a.png'", folderId: 'folder-1' });
	assert.deepEqual(result, { kind: 'grant', grantId: 'grant-1', path: '/tmp/a.png' });
	assert.deepEqual(calls, [
		{
			operation: 'terminal.open-path',
			payload: { identity, text: "'/tmp/a.png'", folderId: 'folder-1' },
		},
	]);
	assert.equal(TERMINAL_OPEN_PATH_CAPABILITY, 'terminal-open-path.v1');
});

// @covers terminal-workspace: Opening the resolved file
test('openPath returns an in-folder path without a grant', async () => {
	const { transport } = terminalTransport(() => ({
		commandId: 'c1',
		ok: true,
		result: { kind: 'folder', path: '/repo/src/App.tsx' },
	}));
	const client = new TerminayTerminalClient(transport);
	assert.deepEqual(await client.openPath({ identity, text: 'src/App.tsx' }), {
		kind: 'folder',
		path: '/repo/src/App.tsx',
	});
});

// @covers terminal-workspace: Opening the resolved file
test('openPath turns a refusal into a typed error with the server reason', async () => {
	const { transport } = terminalTransport(() => ({
		commandId: 'c1',
		ok: false,
		error: { code: 'not_found', message: 'There is no file at that path.', retryable: false, details: { reason: 'open_path_not_found' } },
	}));
	const client = new TerminayTerminalClient(transport);
	await assert.rejects(client.openPath({ identity, text: '/nope' }), (error) => {
		assert.ok(error instanceof TerminalOpenPathError);
		assert.equal(error.code, 'open_path_not_found');
		assert.equal(error.message, 'There is no file at that path.');
		return true;
	});
});

test('openPath rejects malformed responses and empty or oversized text', async () => {
	const { transport } = terminalTransport(() => ({
		commandId: 'c1',
		ok: true,
		result: { kind: 'grant', grantId: '../escape', path: '/tmp/a.png' },
	}));
	const client = new TerminayTerminalClient(transport);
	await assert.rejects(client.openPath({ identity, text: '/tmp/a.png' }), TypeError);
	await assert.rejects(client.openPath({ identity, text: '' }), TerminalOpenPathError);
	await assert.rejects(client.openPath({ identity, text: 'a'.repeat(4097) }), TerminalOpenPathError);
});

test('releasePath names the project and the grant', async () => {
	const { calls, transport } = terminalTransport(() => ({ commandId: 'c1', ok: true, result: { released: true } }));
	const client = new TerminayTerminalClient(transport);
	await client.releasePath({ projectId: 'project-a', grantId: 'grant-1' });
	assert.deepEqual(calls, [
		{ operation: 'terminal.open-path-release', payload: { projectId: 'project-a', grantId: 'grant-1' } },
	]);
});

test('a grant-scoped file client names the grant and never a folder', async () => {
	const calls = [];
	const transport = {
		async query(operation, payload) {
			calls.push({ operation, payload });
			return {
				relativePath: 'a.txt',
				size: 1,
				previewKind: 'text',
				preferredMode: 'text',
				isBinary: false,
				isLargeFile: false,
				safePreview: true,
				canEditText: true,
				canEditHex: true,
				inspectedBytes: 1,
				inspectionTruncated: false,
			};
		},
		async command() {
			return null;
		},
	};
	const client = new FileViewerClient(transport).forFolder('folder-1').forGrant('grant-1');
	await client.getCapabilities('a.txt', 'project-a');
	assert.deepEqual(calls[0].payload, {
		path: 'a.txt',
		projectId: 'project-a',
		grantId: 'grant-1',
		options: { acceptPreviewKinds: ['html'] },
	});
	assert.throws(() => new FileViewerClient(transport).forGrant('bad id'), TypeError);
	await assert.rejects(client.saveSparseFile({}), /does not allow/);
	await assert.rejects(client.getTextMetadata('a.txt', '/root'), /does not allow/);
});
