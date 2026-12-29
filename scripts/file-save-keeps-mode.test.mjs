import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readdir, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MessageChannel } from 'node:worker_threads';
import {
	FileViewerClient,
	TerminayClient,
	TerminayClientFacade,
	WorkspaceClient,
} from '@terminay/client-core';
import { build } from 'esbuild';

/**
 * Issue #1029: the Desktop-embedded server's file writes, driven the way a
 * renderer drives them. A save keeps the file's mode, and a save or a create
 * works for every name the filesystem accepts.
 */

const {
	createServerFileGateway,
	ServerPortTransport,
	ServerScopedMessagePort,
	ServerTerminalAuthority,
	TerminalService,
} = await importAuthority();

/** A 240-byte name: a temporary name of the name plus 34 bytes overflows NAME_MAX. */
const LONG_NAME = `${'a'.repeat(236)}.txt`;
const posix = { skip: process.platform === 'win32' ? 'POSIX file modes' : false };
const modeOf = async (path) => ((await stat(path)).mode & 0o7777).toString(8);
// An explicit umask, so 0664 is a mode the umask would clear.
process.umask(0o022);
const defaultMode = () => '644';

async function project(t) {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'terminay-save-mode-')));
	t.after(() => rm(root, { recursive: true, force: true }));
	return root;
}

async function connected(t, serverId, root) {
	const server = await embeddedServer(t, serverId);
	await server.createProject('p', root);
	return new FileViewerClient(server.facade);
}

async function save(files, path, text) {
	const opened = await files.openFile(path, 'p');
	const edited = await files.editSession(opened.sessionId, text, 0);
	assert.equal(edited.ok, true, JSON.stringify(edited));
	const saved = await files.saveSession(opened.sessionId);
	assert.equal(saved.ok, true, JSON.stringify(saved));
}

// @covers file-viewer: Saving keeps the file's mode
test('saving a file keeps its mode, including bits the umask would clear', posix, async (t) => {
	const root = await project(t);
	await writeFile(join(root, 'deploy.sh'), '#!/bin/sh\necho old\n');
	await chmod(join(root, 'deploy.sh'), 0o755);
	await writeFile(join(root, 'shared.txt'), 'old\n');
	await chmod(join(root, 'shared.txt'), 0o664);
	await writeFile(join(root, 'suid'), 'old\n');
	await chmod(join(root, 'suid'), 0o4755);
	const files = await connected(t, 'save-mode', root);

	await save(files, 'deploy.sh', '#!/bin/sh\necho new\n');
	await save(files, 'shared.txt', 'new\n');
	await save(files, 'suid', 'new\n');

	assert.equal(await readFile(join(root, 'deploy.sh'), 'utf8'), '#!/bin/sh\necho new\n');
	assert.equal(await modeOf(join(root, 'deploy.sh')), '755');
	assert.equal(await modeOf(join(root, 'shared.txt')), '664');
	assert.equal(await modeOf(join(root, 'suid')), '755');
	assert.deepEqual((await readdir(root)).sort(), ['deploy.sh', 'shared.txt', 'suid']);
});

// @covers file-viewer: Atomic save on disk
// @covers file-explorer-and-folder-tabs: Creating a file works for every name and gets the default mode
test('saving and creating a file with a 240-byte name succeeds', async (t) => {
	const root = await project(t);
	await writeFile(join(root, LONG_NAME), 'old\n');
	const files = await connected(t, 'save-long-name', root);

	await save(files, LONG_NAME, 'new\n');
	assert.equal(await readFile(join(root, LONG_NAME), 'utf8'), 'new\n');

	const created = `${'b'.repeat(236)}.txt`;
	await files.createFile(created, new TextEncoder().encode('fresh\n'), 'p');
	assert.equal(await readFile(join(root, created), 'utf8'), 'fresh\n');
	if (process.platform !== 'win32')
		assert.equal(await modeOf(join(root, created)), defaultMode());
	assert.deepEqual((await readdir(root)).sort(), [LONG_NAME, created].sort());
});

// @covers file-viewer: HEX mode
test('saving a HEX edit writes the exact bytes to disk', async (t) => {
	const root = await project(t);
	const name = 'sample.bin';
	const file = join(root, name);
	await writeFile(file, Buffer.from([0x00, 0xff, 0x41, 0x80]));
	const client = await connected(t, 'save-hex', root);
	const gateway = createServerFileGateway({ client, projectId: 'p', projectRoot: root });
	const info = await gateway.getFileInfo(file);
	const read = await gateway.readFileBytes(file, { offset: 0, length: info.size });
	const draft = Buffer.from(read.base64, 'base64');
	draft[2] = 0xfe;

	await gateway.saveFile(file, { kind: 'binary', base64: draft.toString('base64') }, {
		mtimeMs: info.mtimeMs,
		size: info.size,
	});

	assert.deepEqual(await readFile(file), Buffer.from([0x00, 0xff, 0xfe, 0x80]));
	const reopened = await gateway.readFileBytes(file, { offset: 0, length: draft.length });
	assert.equal(reopened.base64, draft.toString('base64'));
});

// @covers file-viewer: HEX mode
test('a stale HEX save preserves the disk write and can retry with its draft', async (t) => {
	const root = await project(t);
	const name = 'sample.bin';
	const file = join(root, name);
	await writeFile(file, Buffer.from([0x00, 0xff]));
	const client = await connected(t, 'save-hex-stale', root);
	const gateway = createServerFileGateway({ client, projectId: 'p', projectRoot: root });
	const base = await gateway.getFileInfo(file);
	const external = Buffer.from([0x00, 0x11, 0x22]);
	const draft = Buffer.from([0x00, 0xfe]);
	const payload = { kind: 'binary', base64: draft.toString('base64') };
	await writeFile(file, external);

	await assert.rejects(gateway.saveFile(file, payload, {
		mtimeMs: base.mtimeMs,
		size: base.size,
	}), { name: 'FileSaveConflictError' });
	assert.deepEqual(await readFile(file), external);
	assert.equal((await client.openFile(name, 'p')).metadata.dirty, false);

	const fresh = await gateway.getFileInfo(file);
	await gateway.saveFile(file, payload, { mtimeMs: fresh.mtimeMs, size: fresh.size });
	assert.deepEqual(await readFile(file), draft);
});

// @covers file-viewer: Authoritative draft revisions
for (const operation of ['editSession', 'saveSession']) {
	test(`a HEX save preserves a newer shared draft before ${operation}`, async (t) => {
		const root = await project(t);
		const name = 'sample.bin';
		const file = join(root, name);
		const original = Buffer.from([0x00, 0xff]);
		const peerDraft = Uint8Array.of(0x00, 0xaa);
		await writeFile(file, original);
		const client = await connected(t, 'save-hex-peer', root);
		const gateway = createServerFileGateway({ client, projectId: 'p', projectRoot: root });
		const { size, mtimeMs } = await gateway.getFileInfo(file);
		const opened = await client.openFile(name, 'p');
		const forward = client[operation].bind(client);
		const edit = client.editSession.bind(client);
		client[operation] = async (...args) => {
			const { metadata } = await client.openFile(name, 'p');
			assert.equal((await edit(opened.sessionId, peerDraft, metadata.draftRevision)).ok, true);
			return forward(...args);
		};

		const payload = { kind: 'binary', base64: Buffer.from([0x00, 0xfe]).toString('base64') };
		await assert.rejects(gateway.saveFile(file, payload, { mtimeMs, size }), /draft changed in another window/);
		assert.deepEqual(await readFile(file), original);

		const { sessionId, metadata } = await client.openFile(name, 'p');
		assert.equal(metadata.dirty, true);
		assert.deepEqual((await client.readSessionRange(sessionId, 0, 2)).bytes, peerDraft);
		await assert.rejects(gateway.saveFile(file, payload), /unsaved changes to this file/);
		assert.deepEqual((await client.readSessionRange(sessionId, 0, 2)).bytes, peerDraft);
	});
}

function createPtyFactory() {
	const processes = [];
	return {
		processes,
		spawn(options) {
			const process = {
				pid: 7_000 + processes.length,
				options,
				write() {},
				resize() {},
				kill() {},
				onData: () => () => {},
				onExit: () => () => {},
			};
			processes.push(process);
			return process;
		},
	};
}

/** An embedded server with one connected renderer. */
async function embeddedServer(t, serverId, options = {}) {
	const pty = createPtyFactory();
	const authority = new ServerTerminalAuthority({
		serverId,
		terminalService: new TerminalService({ serverId, ptyFactory: pty }),
		...options,
	});
	const channel = new MessageChannel();
	let serverMessage;
	let serverMessageError;
	channel.port1.on('message', (data) => serverMessage?.({ data }));
	channel.port1.on('messageerror', () => serverMessageError?.());
	authority.acceptRendererPort({
		get onmessage() {
			return serverMessage;
		},
		set onmessage(listener) {
			serverMessage = listener;
		},
		get onmessageerror() {
			return serverMessageError;
		},
		set onmessageerror(listener) {
			serverMessageError = listener;
		},
		postMessage: (data) => channel.port1.postMessage(data),
		start: () => channel.port1.start(),
		close: () => channel.port1.close(),
	});
	const protocol = new TerminayClient({
		clientId: `embedded-renderer-${serverId}`,
		clientVersion: 'test',
		capabilities: ['terminal', 'files', 'workspace', 'git'],
		transport: new ServerPortTransport(
			new ServerScopedMessagePort(channel.port2, serverId),
		),
	});
	t.after(async () => {
		await protocol.close().catch(() => undefined);
		channel.port1.close();
		channel.port2.close();
		await authority.shutdown();
	});
	await authority.initializeWorkspace();
	await protocol.connect();
	const facade = new TerminayClientFacade(protocol);
	const workspace = new WorkspaceClient(protocol);
	const viewId = (await workspace.snapshot()).viewOrder[0];
	return {
		authority,
		pty,
		protocol,
		facade,
		workspace,
		createProject: (projectId, root) =>
			workspace.createProject({ projectId, viewId, root }),
	};
}

async function importAuthority() {
	const cacheRoot = join(process.cwd(), 'node_modules', '.cache');
	await mkdir(cacheRoot, { recursive: true });
	const directory = await mkdtemp(
		join(cacheRoot, 'terminay-file-save-mode-'),
	);
	const outputPath = join(directory, 'authority.mjs');
	try {
		await build({
			absWorkingDir: process.cwd(),
			bundle: true,
			// Keep package dependencies external: several are CommonJS and must be
			// loaded through Node's ESM-to-CommonJS bridge rather than esbuild's
			// generated dynamic-require shim. Local TypeScript stays bundled.
			format: 'esm',
			packages: 'external',
			outfile: outputPath,
			platform: 'node',
			stdin: {
				contents: [
					`export { createServerFileGateway } from ${JSON.stringify(new URL('../src/services/fileViewer/serverFileGateway.ts', import.meta.url).pathname)}`,
					`export { ServerTerminalAuthority } from ${JSON.stringify(new URL('../electron/serverTerminalAuthority.ts', import.meta.url).pathname)}`,
					`export { TerminalService } from ${JSON.stringify(new URL('../packages/server-core/src/terminalService/service.ts', import.meta.url).pathname)}`,
					`export { ServerPortTransport, ServerScopedMessagePort } from ${JSON.stringify(new URL('../src/shared/serverPortTransport.ts', import.meta.url).pathname)}`,
				].join('\n'),
				loader: 'ts',
				resolveDir: process.cwd(),
			},
			target: 'node24',
		});
		return await import(outputPath);
	} finally {
		// The module remains loaded after import; the generated file is no longer
		// needed and must not become a worktree artifact.
		await rm(directory, { recursive: true, force: true });
	}
}
