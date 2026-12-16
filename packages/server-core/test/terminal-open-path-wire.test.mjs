import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
	createOperationDispatcher,
	createTerminalOperationRegistry,
	OrderedEventJournal,
	TerminalPathGrantRegistry,
	TerminalService,
} from '../dist/index.js';

function createPtyFactory() {
	const exits = [];
	return {
		exits,
		spawn() {
			return {
				pid: 9100,
				write() {},
				resize() {},
				kill() {},
				onData() {
					return () => {};
				},
				onExit(listener) {
					exits.push(listener);
					return () => {};
				},
			};
		},
	};
}

function command(operation, payload, options = {}) {
	return {
		envelope: {
			type: 'command',
			commandId: `c-${Math.random().toString(36).slice(2)}`,
			correlationId: 'correlation',
			operation,
			payload,
		},
		body: new Uint8Array(),
		context: {
			connectionId: options.connectionId ?? 'connection-a',
			clientId: options.clientId ?? 'client-a',
			authScope: options.authScope ?? 'write',
			...(options.claims === undefined ? {} : { claims: options.claims }),
			signal: new AbortController().signal,
		},
	};
}

async function withRegistry(run, extra = {}) {
	const root = await realpath(await mkdtemp(join(tmpdir(), 'terminay-open-path-wire-')));
	const project = join(root, 'project');
	await mkdir(join(project, 'src'), { recursive: true });
	await writeFile(join(project, 'src', 'App.tsx'), 'app');
	await writeFile(join(root, 'shot.png'), 'png');
	const pty = createPtyFactory();
	const service = new TerminalService({
		serverId: 'server-a',
		ptyFactory: pty,
		generateSessionId: () => 'session-a',
	});
	const session = await service.createSession({
		projectId: 'project-a',
		cols: 80,
		rows: 24,
		cwd: join(project, 'src'),
	});
	const grants = new TerminalPathGrantRegistry({ serverId: 'server-a' });
	const registry = createTerminalOperationRegistry({
		service,
		eventJournal: new OrderedEventJournal(),
		allowUnresolvedTestSessions: true,
		pathGrants: grants,
		openPathRoot: async (projectId, folderId) =>
			projectId === 'project-a' && folderId === undefined ? project : null,
		...extra,
	});
	const dispatcher = createOperationDispatcher(registry.operations);
	const identity = { serverId: 'server-a', projectId: 'project-a', sessionId: session.sessionId };
	try {
		await run({ dispatcher, identity, root, project, grants, registry, pty });
	} finally {
		registry.closeConnection('connection-a');
		await rm(root, { recursive: true, force: true });
	}
}

// @covers terminal-workspace: Opening the resolved file
test('a path inside the panel folder answers with the path, any other with a grant', async () => {
	await withRegistry(async ({ dispatcher, identity, root, project, grants }) => {
		const inside = await dispatcher.command(
			command('terminal.open-path', { identity, text: 'App.tsx' }),
		);
		assert.equal(inside.ok, true, JSON.stringify(inside));
		assert.deepEqual(inside.result, { kind: 'folder', path: join(project, 'src', 'App.tsx') });
		assert.equal(grants.size, 0);
		const outside = await dispatcher.command(
			command('terminal.open-path', { identity, text: `'${join(root, 'shot.png')}'` }),
		);
		assert.equal(outside.ok, true, JSON.stringify(outside));
		assert.equal(outside.result.kind, 'grant');
		assert.equal(outside.result.path, join(root, 'shot.png'));
		const again = await dispatcher.command(
			command('terminal.open-path', { identity, text: join(root, 'shot.png') }),
		);
		assert.equal(again.result.grantId, outside.result.grantId);
		// A panel in a folder with no answer treats everything as outside.
		const folder = await dispatcher.command(
			command('terminal.open-path', { identity, text: 'App.tsx', folderId: 'folder-b' }),
		);
		assert.equal(folder.result.kind, 'grant');
	});
});

// @covers terminal-workspace: Server resolution of a selected path
test('a missing path is refused with its reason and grants nothing', async () => {
	await withRegistry(async ({ dispatcher, identity, grants }) => {
		const result = await dispatcher.command(
			command('terminal.open-path', { identity, text: 'missing.txt' }),
		);
		assert.equal(result.ok, false);
		assert.equal(result.error.code, 'not_found');
		assert.equal(result.error.details?.reason, 'open_path_not_found');
		assert.equal(grants.size, 0);
	});
});

// @covers terminal-workspace: Authorising a selected-path request
test('opening needs write scope, the claimed project and a running session', async () => {
	await withRegistry(async ({ dispatcher, identity, root, grants, pty }) => {
		const text = join(root, 'shot.png');
		const readOnly = await dispatcher.command(
			command('terminal.open-path', { identity, text }, { authScope: 'read' }),
		);
		assert.equal(readOnly.ok, false);
		const otherProject = await dispatcher.command(
			command('terminal.open-path', { identity, text }, { claims: { projectId: 'project-b' } }),
		);
		assert.equal(otherProject.ok, false);
		const stray = await dispatcher.command(
			command('terminal.open-path', { identity, text, path: '/etc/passwd' }),
		);
		assert.equal(stray.ok, false);
		for (const listener of pty.exits) listener({ exitCode: 0 });
		await new Promise((resolve) => setTimeout(resolve, 10));
		const exited = await dispatcher.command(command('terminal.open-path', { identity, text }));
		assert.equal(exited.ok, false);
		assert.match(exited.error.message, /ended|exited|not found/iu);
		assert.equal(grants.size, 0);
	});
});

// @covers terminal-workspace: Authorising a selected-path request
test('a hidden project cannot be probed', async () => {
	await withRegistry(
		async ({ dispatcher, identity, root }) => {
			const result = await dispatcher.command(
				command('terminal.open-path', { identity, text: join(root, 'shot.png') }),
			);
			assert.equal(result.ok, false);
			assert.equal(result.error.code, 'not_found');
		},
		{ isProjectHidden: () => true },
	);
});

// @covers file-viewer: Releasing terminal-path read grants
test('only the owning connection releases a grant, and grants end with their connection and terminal', async () => {
	await withRegistry(async ({ dispatcher, identity, root, grants, registry }) => {
		const opened = await dispatcher.command(
			command('terminal.open-path', { identity, text: join(root, 'shot.png') }),
		);
		const { grantId } = opened.result;
		const foreign = await dispatcher.command(
			command('terminal.open-path-release', { projectId: 'project-a', grantId }, { connectionId: 'connection-b' }),
		);
		assert.deepEqual(foreign.result, { released: false });
		const mine = await dispatcher.command(
			command('terminal.open-path-release', { projectId: 'project-a', grantId }, { authScope: 'read' }),
		);
		assert.deepEqual(mine.result, { released: true });
		const twice = await dispatcher.command(
			command('terminal.open-path-release', { projectId: 'project-a', grantId }),
		);
		assert.deepEqual(twice.result, { released: false });

		await dispatcher.command(command('terminal.open-path', { identity, text: join(root, 'shot.png') }));
		assert.equal(grants.size, 1);
		registry.closeConnection('connection-a');
		assert.equal(grants.size, 0);

		await dispatcher.command(command('terminal.open-path', { identity, text: join(root, 'shot.png') }));
		registry.retireIdentity(identity);
		assert.equal(grants.size, 0);
	});
});

test('without a grant registry the open-path operations do not exist', async () => {
	const service = new TerminalService({ serverId: 'server-a', ptyFactory: createPtyFactory() });
	const registry = createTerminalOperationRegistry({
		service,
		eventJournal: new OrderedEventJournal(),
		allowUnresolvedTestSessions: true,
	});
	assert.equal('terminal.open-path' in registry.operations.commands, false);
	assert.equal('terminal.open-path-release' in registry.operations.commands, false);
});

// @covers terminal-workspace: Authorising a selected-path request
test('a terminal that ends while its path resolves is granted nothing', async () => {
	let endTerminal = () => {};
	await withRegistry(
		async ({ dispatcher, identity, root, grants, pty }) => {
			endTerminal = () => pty.exits[0]?.({ exitCode: 0 });
			const result = await dispatcher.command(
				command('terminal.open-path', { identity, text: join(root, 'shot.png') }),
			);
			assert.equal(result.ok, false, JSON.stringify(result));
			assert.equal(grants.size, 0);
		},
		{
			openPathRoot: async () => {
				endTerminal();
				await new Promise((resolve) => setImmediate(resolve));
				return null;
			},
		},
	);
});
