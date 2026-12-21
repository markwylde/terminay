import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MessageChannel } from 'node:worker_threads';
import {
	FileObservationClient,
	FileViewerClient,
	TerminayAiClient,
	TerminayClient,
	TerminayClientFacade,
	TerminayTerminalClient,
	WorkspaceClient,
} from '@terminay/client-core';
import { build } from 'esbuild';

const {
	ServerPortTransport,
	ServerScopedMessagePort,
	ServerTerminalAuthority,
	createManualServerClock,
	TerminalService,
	TerminalServiceError,
	getPathRelativeToRoot,
	WorkspaceStore,
	createInitialWorkspace,
} = await importAuthority();

test('Electron detaches authority consumers when a renderer is destroyed', async () => {
	const main = await readFile(
		new URL('../electron/main.ts', import.meta.url),
		'utf8',
	);

	assert.match(
		main,
		/app\.on\('web-contents-created',[\s\S]*?const webContentsId = contents\.id;[\s\S]*?contents\.once\('destroyed',[\s\S]*?detachSessionsForWebContents\(webContentsId\)/u,
	);
	assert.match(
		main,
		/function detachSessionsForWebContents\(webContentsId: number\): void \{[\s\S]*?serverTerminalAuthority\?\.detachRendererAll\(webContentsId\)/u,
	);
	assert.match(
		main,
		/serverTerminalAuthority\?\.acceptRendererPort\([\s\S]*?ownerId:\s*windowWebContentsId/u,
	);
	assert.doesNotMatch(
		main,
		/function detachSessionsForWebContents[\s\S]*?serverTerminalAuthority\?\.kill\(/u,
	);
});

test('Electron hands a moved terminal to the MCP host, which never widens its capability', async () => {
	const main = await readFile(
		new URL('../electron/main.ts', import.meta.url),
		'utf8',
	);
	const host = await readFile(
		new URL('../apps/terminay-server/src/mcp/host.ts', import.meta.url),
		'utf8',
	);

	// The token lives in the running shell and cannot be replaced, so the
	// capability follows its terminal to the new project (ADR-0074). Entering
	// the automation space would widen it to workspace reach, so that revokes.
	assert.match(
		main,
		/onTerminalRehomed: \(move\) => host\.onTerminalRehomed\(move\)/u,
	);
	assert.match(
		host,
		/onTerminalRehomed: \(move\) => \{\s*if \(move\.targetProjectId === AUTOMATION_SPACE_PROJECT_ID\)\s*mcpCapabilities\.revokeSession\(move\.sessionId\);\s*else mcpCapabilities\.followTerminal\(move\.sessionId, move\.targetProjectId\);\s*\}/u,
	);
	assert.doesNotMatch(main, /mcpCapabilities\.moveTerminal\(/u);
});

function bindRendererChannel(channel) {
	let serverMessage;
	let serverMessageError;
	let closed = 0;
	let markClosed;
	const firstClose = new Promise((resolve) => {
		markClosed = resolve;
	});
	channel.port1.on('message', (data) => serverMessage?.({ data }));
	channel.port1.on('messageerror', () => serverMessageError?.());
	return {
		closed: () => closed,
		/** Settles when the server first closes its end. */
		firstClose,
		port: {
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
			close: () => {
				closed += 1;
				markClosed();
				channel.port1.close();
			},
		},
	};
}

/** Resolves with the session's activity once it satisfies `predicate`, checked
 * now and on every activity event. */
function activityReaches(authority, identity, predicate) {
	return new Promise((resolve) => {
		let reached = false;
		const check = () => {
			const snapshot = authority.activity.get(identity);
			if (reached || snapshot === undefined || !predicate(snapshot)) return;
			reached = true;
			stop?.();
			resolve(snapshot);
		};
		const stop = authority.activity.subscribe(check);
		check();
	});
}

function createPtyFactory() {
	const processes = [];
	return {
		processes,
		spawn(options) {
			const exitListeners = new Set();
			const dataListeners = new Set();
			const process = {
				pid: 7_000 + processes.length,
				options,
				writes: [],
				resizes: [],
				write(bytes) {
					this.writes.push(new Uint8Array(bytes));
				},
				resize(dimensions) {
					this.resizes.push({ ...dimensions });
				},
				kills: 0,
				kill() {
					this.kills += 1;
				},
				onData(listener) {
					dataListeners.add(listener);
					return () => dataListeners.delete(listener);
				},
				onExit(listener) {
					exitListeners.add(listener);
					return () => exitListeners.delete(listener);
				},
				emitData(data) {
					for (const listener of dataListeners) listener(data);
				},
				emitExit(exit = {}) {
					for (const listener of exitListeners) listener(exit);
				},
			};
			processes.push(process);
			return process;
		},
	};
}

function systemShellProfiles(shellPath = '/bin/zsh', environment = {}) {
	const definition = {
		id: 'system',
		name: 'System default',
		target: { kind: 'system' },
		args: [],
		startupMode: 'login',
		environment,
	};
	const profile = {
		...definition,
		kind: 'system',
		readOnly: true,
		source: 'system',
		availability: { available: true },
		projectReferences: [],
		environmentEntryCount: 0,
		hasEnvironmentOverlay: false,
	};
	return {
		async catalogue() {
			return {
				settingsRevision: 3,
				defaultProfileId: 'system',
				cwdPolicy: 'current',
				entries: [profile],
			};
		},
		async resolveProfile(_id, catalogue) {
			return {
				profile,
				definition,
				settingsRevision: catalogue.settingsRevision,
				target: { kind: 'executable', executable: shellPath },
			};
		},
	};
}

test('ServerTerminalAuthority exposes redacted workspace command records only in test mode', async () => {
	const previousTestMode = process.env.TERMINAY_TEST;
	process.env.TERMINAY_TEST = '1';
	const authority = new ServerTerminalAuthority({
		serverId: 'workspace-command-observer',
		terminalService: new TerminalService({
			serverId: 'workspace-command-observer',
			ptyFactory: createPtyFactory(),
		}),
	});
	const channel = new MessageChannel();
	const renderer = bindRendererChannel(channel);
	try {
		const viewId = authority.workspace.state.viewOrder[0];
		authority.workspace.apply({
			commandId: 'seed-sidebar-project',
			command: {
				type: 'project.create',
				projectId: 'sidebar-project',
				viewId,
				root: '/workspace/sidebar-project',
				name: 'Sidebar project',
			},
		});
		authority.resetWorkspaceCommandTestRecords();

		authority.acceptRendererPort(renderer.port, { ownerId: 901 });
		const client = new TerminayClient({
			clientId: 'workspace-command-observer-renderer',
			clientVersion: 'test',
			capabilities: ['workspace'],
			transport: new ServerPortTransport(
				new ServerScopedMessagePort(
					channel.port2,
					'workspace-command-observer',
				),
			),
		});
		await client.connect();
		const workspace = new WorkspaceClient(client);
		await workspace.updateProjectSidebar({
			projectId: 'sidebar-project',
			sidebar: { sidebarExplorerHeight: 432, sidebarGitHeight: 198 },
		});

		const records = authority.getWorkspaceCommandTestRecords();
		assert.deepEqual(records, [
			{
				operation: 'workspace.command',
				command: {
					type: 'project.sidebar.update',
					projectId: 'sidebar-project',
					sidebar: { sidebarExplorerHeight: 432, sidebarGitHeight: 198 },
				},
			},
		]);
		records[0].command.sidebar.sidebarExplorerHeight = 1;
		assert.equal(
			authority.getWorkspaceCommandTestRecords()[0].command.sidebar
				.sidebarExplorerHeight,
			432,
		);
		authority.resetWorkspaceCommandTestRecords();
		assert.deepEqual(authority.getWorkspaceCommandTestRecords(), []);
		await client.close();
	} finally {
		await authority.shutdown();
		if (previousTestMode === undefined) delete process.env.TERMINAY_TEST;
		else process.env.TERMINAY_TEST = previousTestMode;
	}
});

// @covers local-desktop-diagnostics: Local server connection milestones are recorded
test('the authority reports each connection by window, lane and number', async () => {
	const seen = [];
	const authority = new ServerTerminalAuthority({
		serverId: 'observed-renderer',
		terminalService: new TerminalService({
			serverId: 'observed-renderer',
			ptyFactory: createPtyFactory(),
		}),
		onRendererConnection: (observation) => seen.push(observation),
	});
	const channels = [new MessageChannel(), new MessageChannel(), new MessageChannel()];
	const renderers = channels.map(bindRendererChannel);
	try {
		authority.acceptRendererPort(renderers[0].port, { ownerId: 17, webContentsId: 17 });
		const client = new TerminayClient({
			clientId: 'observed-renderer-client',
			clientVersion: 'test',
			capabilities: ['workspace'],
			transport: new ServerPortTransport(
				new ServerScopedMessagePort(channels[0].port2, 'observed-renderer'),
			),
		});
		await client.connect();
		authority.acceptRendererPort(renderers[1].port, {
			ownerId: '17:secret-connection',
			lane: 'attached',
			webContentsId: 17,
		});
		authority.acceptRendererPort(renderers[2].port, { ownerId: 17, webContentsId: 17 });
		await renderers[0].firstClose;
		while (!seen.some(({ stage }) => stage === 'closed'))
			await new Promise((resolve) => setImmediate(resolve));
		const primary = { lane: 'primary', webContentsId: 17 };
		assert.deepEqual(seen.filter(({ connection }) => connection === 1), [
			{ stage: 'accepted', ...primary, connection: 1, replaced: false },
			{ stage: 'hello-received', ...primary, connection: 1 },
			{ stage: 'opened', ...primary, connection: 1 },
			{ stage: 'closed', ...primary, connection: 1 },
		]);
		assert.deepEqual(seen.filter(({ connection }) => connection !== 1), [
			{ stage: 'accepted', lane: 'attached', webContentsId: 17, connection: 2, replaced: false },
			{ stage: 'accepted', ...primary, connection: 3, replaced: true },
		]);
		assert.equal(JSON.stringify(seen).includes('secret-connection'), false);
		await client.close().catch(() => undefined);
	} finally {
		for (const channel of channels) {
			channel.port1.close();
			channel.port2.close();
		}
		await authority.shutdown();
	}
});

test('replacing a renderer port for the same window closes the previous connection', async () => {
	const authority = new ServerTerminalAuthority({
		serverId: 'reload-renderer-owner',
		terminalService: new TerminalService({
			serverId: 'reload-renderer-owner',
			ptyFactory: createPtyFactory(),
		}),
	});
	const firstChannel = new MessageChannel();
	const secondChannel = new MessageChannel();
	const first = bindRendererChannel(firstChannel);
	const second = bindRendererChannel(secondChannel);
	try {
		authority.acceptRendererPort(first.port, { ownerId: 17 });
		const firstClient = new TerminayClient({
			clientId: 'first-renderer',
			clientVersion: 'test',
			capabilities: ['workspace'],
			transport: new ServerPortTransport(
				new ServerScopedMessagePort(
					firstChannel.port2,
					'reload-renderer-owner',
				),
			),
		});
		await firstClient.connect();

		authority.acceptRendererPort(second.port, { ownerId: 17 });
		await first.firstClose;
		assert.ok(first.closed() >= 1);

		const secondClient = new TerminayClient({
			clientId: 'second-renderer',
			clientVersion: 'test',
			capabilities: ['workspace'],
			transport: new ServerPortTransport(
				new ServerScopedMessagePort(
					secondChannel.port2,
					'reload-renderer-owner',
				),
			),
		});
		await secondClient.connect();
		const workspace = new WorkspaceClient(secondClient);
		const snapshot = await workspace.snapshot();
		assert.equal(typeof snapshot.revision, 'number');

		await secondClient.close().catch(() => undefined);
		await firstClient.close().catch(() => undefined);
	} finally {
		firstChannel.port1.close();
		firstChannel.port2.close();
		secondChannel.port1.close();
		secondChannel.port2.close();
		await authority.shutdown();
	}
});

test('Local reopening drops every stale terminal tab and seeds one fresh terminal in every restored project', async () => {
	const pty = createPtyFactory();
	const workspace = new WorkspaceStore(
		createInitialWorkspace('desktop-local-reopen'),
	);
	const viewId = workspace.state.viewOrder[0];
	if (viewId === undefined)
		throw new Error('Expected the initial Local workspace view.');
	const apply = (commandId, command) => {
		const result = workspace.apply({ commandId, command });
		assert.equal(
			result.ok,
			true,
			result.ok ? undefined : result.conflict.message,
		);
	};
	apply('seed-default-project', {
		type: 'project.create',
		projectId: 'default',
		viewId,
		root: tmpdir(),
		name: 'Project',
	});
	apply('seed-default-terminal', {
		type: 'terminal.createPanel',
		projectId: 'default',
		sessionId: 'stale-default',
		panelId: 'stale-default-panel',
		title: 'Terminal 1',
		cwd: tmpdir(),
		createdAt: 1,
	});
	apply('seed-default-file', {
		type: 'panel.create',
		panel: {
			id: 'default-file',
			projectId: 'default',
			type: 'file',
			path: 'README.md',
			createdAt: 1,
		},
	});
	apply('seed-idle-project', {
		type: 'project.create',
		projectId: 'idle-project',
		viewId,
		root: tmpdir(),
		name: 'Idle',
	});
	apply('seed-idle-terminal-1', {
		type: 'terminal.createPanel',
		projectId: 'idle-project',
		sessionId: 'stale-idle-1',
		panelId: 'stale-idle-panel-1',
		title: 'Terminal 1',
		cwd: tmpdir(),
		createdAt: 2,
	});
	apply('seed-idle-terminal-2', {
		type: 'terminal.createPanel',
		projectId: 'idle-project',
		sessionId: 'stale-idle-2',
		panelId: 'stale-idle-panel-2',
		title: 'Terminal 2',
		cwd: tmpdir(),
		createdAt: 3,
	});
	apply('seed-active-project', {
		type: 'project.create',
		projectId: 'active-project',
		viewId,
		root: tmpdir(),
		name: 'Active',
	});
	apply('seed-active-terminal', {
		type: 'terminal.createPanel',
		projectId: 'active-project',
		sessionId: 'stale-active',
		panelId: 'stale-active-panel',
		title: 'Terminal 1',
		cwd: tmpdir(),
		createdAt: 4,
	});
	// A process can fail between creating a persisted session and its panel.
	// Restart recovery must not retain that unpresented Local session either.
	apply('seed-orphaned-terminal', {
		type: 'terminal.create',
		projectId: 'active-project',
		sessionId: 'stale-orphan',
		createdAt: 5,
	});
	apply('restore-active-project', {
		type: 'project.activate',
		projectId: 'active-project',
	});

	let nextSession = 0;
	const authority = new ServerTerminalAuthority({
		serverId: 'desktop-local-reopen',
		terminalService: new TerminalService({
			serverId: 'desktop-local-reopen',
			ptyFactory: pty,
			generateSessionId: () => `fresh-after-reopen-${++nextSession}`,
		}),
		shellProfiles: systemShellProfiles('/bin/sh'),
		// The production host supplies this already-open durable repository. The
		// recovery branch relies only on its loaded state and creation marker.
		workspaceRepository: { wasCreated: false, workspace },
	});

	const terminalPanelsFor = (projectId) =>
		Object.values(workspace.state.panels).filter(
			(panel) => panel.projectId === projectId && panel.type === 'terminal',
		);

	try {
		await authority.initializeWorkspace();
		const terminalPanels = Object.values(workspace.state.panels).filter(
			(panel) => panel.type === 'terminal',
		);
		const sessions = Object.values(workspace.state.terminalSessions);
		const projectIds = ['active-project', 'default', 'idle-project'];
		assert.equal(
			pty.processes.length,
			3,
			'Local reopening must spawn one replacement PTY per restored project',
		);
		assert.equal(terminalPanels.length, 3);
		assert.equal(sessions.length, 3);
		assert.deepEqual(
			sessions.map((session) => session.projectId).toSorted(),
			projectIds.toSorted(),
		);
		for (const projectId of projectIds) {
			const panels = terminalPanelsFor(projectId);
			assert.equal(
				panels.length,
				1,
				`${projectId} must have exactly one fresh terminal after Local reopen`,
			);
			assert.match(panels[0]?.sessionId ?? '', /^fresh-after-reopen-\d+$/u);
		}
		assert.equal(workspace.state.panels['default-file']?.type, 'file');
		assert.deepEqual(
			workspace.state.projects.default?.panelIds.toSorted(),
			[terminalPanelsFor('default')[0]?.id, 'default-file'].toSorted(),
		);
		assert.equal(workspace.state.terminalSessions['stale-orphan'], undefined);
		assert.equal(workspace.state.terminalSessions['stale-default'], undefined);
		assert.equal(workspace.state.terminalSessions['stale-idle-1'], undefined);
		assert.equal(workspace.state.terminalSessions['stale-idle-2'], undefined);
		assert.equal(
			terminalPanelsFor('active-project')[0]?.sessionId,
			'fresh-after-reopen-1',
			'the restored active project is seeded first so its tab is ready immediately',
		);

		await authority.initializeWorkspace();
		assert.equal(
			pty.processes.length,
			3,
			'recovery is idempotent once each project has a fresh PTY',
		);
		assert.equal(Object.keys(workspace.state.terminalSessions).length, 3);
	} finally {
		await authority.shutdown();
	}
});

test('Local reopening preserves a missing persisted root without aborting the rest of workspace startup', async () => {
	const pty = createPtyFactory();
	const workspace = new WorkspaceStore(
		createInitialWorkspace('desktop-local-missing-root'),
	);
	const viewId = workspace.state.viewOrder[0];
	if (viewId === undefined)
		throw new Error('Expected the initial Local workspace view.');
	const apply = (commandId, command) => {
		const result = workspace.apply({ commandId, command });
		assert.equal(
			result.ok,
			true,
			result.ok ? undefined : result.conflict.message,
		);
	};
	apply('seed-available-project', {
		type: 'project.create',
		projectId: 'available',
		viewId,
		root: tmpdir(),
		name: 'Available',
	});
	apply('seed-available-terminal', {
		type: 'terminal.createPanel',
		projectId: 'available',
		sessionId: 'stale-available',
		panelId: 'stale-available-panel',
		title: 'Terminal 1',
		cwd: tmpdir(),
		createdAt: 1,
	});
	apply('seed-missing-project', {
		type: 'project.create',
		projectId: 'missing',
		viewId,
		root: join(tmpdir(), 'terminay-root-that-does-not-exist'),
		name: 'Missing',
	});
	apply('seed-missing-terminal', {
		type: 'terminal.createPanel',
		projectId: 'missing',
		sessionId: 'stale-missing',
		panelId: 'stale-missing-panel',
		title: 'Terminal 1',
		cwd: join(tmpdir(), 'terminay-root-that-does-not-exist'),
		createdAt: 2,
	});

	const authority = new ServerTerminalAuthority({
		serverId: 'desktop-local-missing-root',
		terminalService: new TerminalService({
			serverId: 'desktop-local-missing-root',
			ptyFactory: pty,
		}),
		shellProfiles: systemShellProfiles('/bin/sh'),
		workspaceRepository: { wasCreated: false, workspace },
	});
	try {
		await authority.initializeWorkspace();
		assert.equal(pty.processes.length, 1);
		assert.equal(pty.processes[0]?.options.projectId, 'available');
		assert.ok(workspace.state.projects.missing);
		assert.equal(workspace.state.projects.missing.panelIds.length, 0);
		assert.equal(workspace.state.projects.available.panelIds.length, 1);
	} finally {
		await authority.shutdown();
	}
});

test('Desktop production authority projects a real PTY foreground process onto its exact activity session', async () => {
	const authority = new ServerTerminalAuthority({
		serverId: 'desktop-real-foreground',
		shellProfiles: systemShellProfiles('/bin/sh'),
	});
	await authority.initializeWorkspace();
	const session = await authority.service.createSession({
		projectId: 'default',
		sessionId: 'real-foreground-session',
		shellPath: '/bin/sh',
		cwd: process.cwd(),
		cols: 80,
		rows: 24,
	});
	try {
		await authority.service.input(session.identity, 'sleep 10\r', {
			...session.identity,
			clientId: 'foreground-test',
			scope: 'write',
		});
		const snapshot = await activityReaches(
			authority,
			session.identity,
			(current) => current.foregroundBusy === true,
		);
		assert.equal(snapshot?.sessionId, session.identity.sessionId);
		assert.equal(snapshot?.projectId, session.identity.projectId);
		assert.equal(snapshot?.foregroundBusy, true);
		assert.equal(snapshot?.source, 'structured:foreground');
	} finally {
		await authority.service
			.kill(session.identity, undefined, 'SIGKILL')
			.catch(() => undefined);
		await authority.shutdown();
	}
});

test('Desktop authority resolves every compatibility-created PTY through the canonical profile and cwd boundary', async () => {
	const pty = createPtyFactory();
	process.env.PROFILE_LAYER_TEST = 'host';
	const authority = new ServerTerminalAuthority({
		serverId: 'desktop-launch',
		terminalService: new TerminalService({
			serverId: 'desktop-launch',
			ptyFactory: pty,
		}),
		shellProfiles: systemShellProfiles('/bin/zsh', {
			PROFILE_LAYER_TEST: 'profile',
		}),
	});
	try {
		const cwd = process.cwd();
		const first = await authority.create({
			projectId: 'project-a',
			cwd,
			cols: 80,
			rows: 24,
		});
		const second = await authority.create({
			projectId: 'project-a',
			cwd,
			cols: 100,
			rows: 30,
		});
		assert.equal(first.cwd, cwd);
		assert.equal(second.cwd, cwd);
		assert.deepEqual(
			pty.processes.map((process) => ({
				shellPath: process.options.shellPath,
				args: process.options.args,
				cwd: process.options.cwd,
			})),
			[
				{ shellPath: '/bin/zsh', args: ['-l'], cwd },
				{ shellPath: '/bin/zsh', args: ['-l'], cwd },
			],
		);
		assert.equal(pty.processes[0].options.env.PROFILE_LAYER_TEST, 'profile');
	} finally {
		delete process.env.PROFILE_LAYER_TEST;
		await authority.shutdown();
	}
});

// @covers recording: Host-created terminals follow the server recording setting
test('Desktop authority hands a host-opened terminal its resolved launch before the PTY spawns', async () => {
	const pty = createPtyFactory();
	const authority = new ServerTerminalAuthority({
		serverId: 'desktop-before-spawn',
		terminalService: new TerminalService({
			serverId: 'desktop-before-spawn',
			ptyFactory: pty,
		}),
		shellProfiles: systemShellProfiles('/bin/zsh'),
	});
	try {
		const cwd = process.cwd();
		const seen = [];
		const session = await authority.create({
			sessionId: 'host-opened',
			projectId: 'project-a',
			cwd,
			cols: 90,
			rows: 20,
			beforeSpawn: (launch) => {
				seen.push({
					spawnedSoFar: pty.processes.length,
					sessionId: launch.identity.sessionId,
					projectId: launch.identity.projectId,
					cwd: launch.cwd,
					shellPath: launch.shellPath,
					cols: launch.cols,
					rows: launch.rows,
				});
			},
		});
		assert.equal(session.id, 'host-opened');
		assert.deepEqual(seen, [
			{
				spawnedSoFar: 0,
				sessionId: 'host-opened',
				projectId: 'project-a',
				cwd,
				shellPath: '/bin/zsh',
				cols: 90,
				rows: 20,
			},
		]);
		assert.equal(pty.processes.length, 1);
	} finally {
		await authority.shutdown();
	}
});

function writeAuthorization() {
	return {
		serverId: 'authority-server',
		projectId: 'authority-project',
		sessionId: 'authority-session',
		scope: 'write',
	};
}

test('trusted Desktop writes produce canonical OSC completion activity through the PTY boundary', async () => {
	const pty = createPtyFactory();
	// Activity keeps time by the test's clock, so its input windows end only
	// when the test moves it.
	const clock = createManualServerClock(1_000_000);
	const authority = new ServerTerminalAuthority({
		clock,
		serverId: 'trusted-activity',
		terminalService: new TerminalService({
			serverId: 'trusted-activity',
			ptyFactory: pty,
			generateSessionId: () => 'activity-session',
		}),
	});
	try {
		const session = await authority.create({
			projectId: 'project-a',
			cwd: process.cwd(),
			cols: 80,
			rows: 24,
		});
		const identity = {
			serverId: session.serverId,
			projectId: session.projectId,
			sessionId: session.id,
		};
		pty.processes[0].write = function (bytes) {
			this.writes.push(new Uint8Array(bytes));
			const command = new TextDecoder().decode(bytes);
			const marker = command.match(/(?:9;4;[03];|133;[CD](?:;0)?)/)?.[0];
			// A real PTY delivers output after accepting input. Preserve that
			// ordering so accepted user input cannot overwrite a completion marker
			// emitted synchronously by the test double.
			if (marker !== undefined)
				setImmediate(() => this.emitData(`\u001b]${marker}\u0007`));
		};

		const reaches = (predicate) => activityReaches(authority, identity, predicate);
		await authority.write(session.id, "printf '\\033]9;4;3;\\007'\r");
		await reaches((activity) => activity.status === 'working');
		await authority.write(session.id, "printf '\\033]9;4;0;\\007'\r");
		await reaches((activity) => activity.status === 'idle');
		assert.equal(authority.activity.get(identity)?.acknowledged, true);
		// The completion is the user's own until their input has been quiet
		// for two seconds.
		clock.advance(1_999);
		assert.equal(authority.activity.get(identity)?.acknowledged, true);
		clock.advance(1);
		assert.equal(authority.activity.get(identity)?.acknowledged, false);
		assert.equal(
			authority.activity.get(identity)?.source,
			'structured:input-quiet',
		);

		await authority.write(session.id, "printf '\\033]133;C\\007'\r");
		await reaches((activity) => activity.status === 'working');
		await authority.write(session.id, "printf '\\033]133;D;0\\007'\r");
		await reaches((activity) => activity.status === 'idle');
		assert.equal(authority.activity.get(identity)?.acknowledged, false);
		assert.equal(
			authority.activity.get(identity)?.source,
			'structured:command',
		);
	} finally {
		await authority.shutdown();
	}
});

test('embedded framed clients receive canonical agent and folder projections', async () => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-embedded-projections-'));
	const initialRoot = join(root, 'initial');
	const updatedRoot = join(root, 'updated');
	await mkdir(initialRoot);
	await mkdir(join(updatedRoot, 'work', 'nested'), { recursive: true });
	await writeFile(
		join(updatedRoot, 'work', 'plan.md'),
		'# Plan\n- [ ] Root task\n',
	);
	await writeFile(
		join(updatedRoot, 'work', 'nested', 'roadmap.md'),
		'# Roadmap\n- [x] Nested task\n',
	);
	const pty = createPtyFactory();
	let nextSession = 0;
	const authority = new ServerTerminalAuthority({
		serverId: 'embedded-projections',
		terminalService: new TerminalService({
			serverId: 'embedded-projections',
			ptyFactory: pty,
			generateSessionId: () => `session-${++nextSession}`,
		}),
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
		clientId: 'embedded-renderer',
		clientVersion: 'test',
		capabilities: ['terminal', 'files', 'agents'],
		transport: new ServerPortTransport(
			new ServerScopedMessagePort(channel.port2, 'embedded-projections'),
		),
	});

	try {
		// Host registration mirrors Desktop's initial project/session adoption.
		const hostCreated = await authority.create({
			projectId: 'desktop',
			cwd: initialRoot,
			cols: 80,
			rows: 24,
		});
		await protocol.connect();
		const facade = new TerminayClientFacade(protocol);
		const workspace = new WorkspaceClient(protocol);
		const terminals = new TerminayTerminalClient(protocol);
		const files = new FileViewerClient(facade);
		const hostWorkspace = await workspace.snapshot();
		assert.equal(
			hostWorkspace.terminalSessions[hostCreated.id]?.projectId,
			'desktop',
		);
		const hostPanel = Object.values(hostWorkspace.panels).find(
			(panel) => panel.sessionId === hostCreated.id,
		);
		assert.equal(hostPanel?.type, 'terminal');
		assert.equal(hostPanel?.title, 'Terminal 1');
		const created = await terminals.create({ projectId: 'desktop' });
		const identity = {
			serverId: 'embedded-projections',
			projectId: 'desktop',
			sessionId: created.sessionId,
		};
		// Production composition registers this identity before spawning the PTY.
		// The injected TerminalService fixture deliberately has no lifecycle observer.
		authority.activity.register(identity);
		authority.agents.register(identity);
		const agentEntry = (state) => ({
			entryId: 'embedded-projection',
			kind: 'root',
			provider: 'com.example/agents',
			harness: 'example-cli',
			agentId: 'embedded-projection',
			sessionId: 'embedded-projection',
			activationTerminalSessionId: created.sessionId,
			external: false,
			projectIds: ['desktop'],
			model: { id: 'gpt-test-model' },
			state,
			stateStartedAt: 1,
			createdAt: 1,
			updatedAt: state === 'idle' ? 1 : 2,
			active: true,
			activeTools: [],
			unread: false,
			terminalSessionId: created.sessionId,
			inProcess: false,
			openSubagents: 0,
		});
		authority.agents.applyEntries([agentEntry('idle')]);
		const subscription = await protocol.subscribe('agent');
		const eventPromise = new Promise((resolve) => {
			const remove = subscription.onEvent((event) => {
				remove();
				resolve(event.payload);
			});
		});

		authority.agents.applyEntries([agentEntry('working')]);

		const event = await eventPromise;
		assert.equal(
			Object.values(event.entries)[0].activationTerminalSessionId,
			created.sessionId,
		);
		const snapshot = await protocol.query('agent.snapshot', {});
		assert.equal(
			Object.values(snapshot.result.entries)[0].activationTerminalSessionId,
			created.sessionId,
		);
		assert.equal(Object.values(snapshot.result.entries)[0].state, 'working');

		const rootUpdate = await workspace.updateProjectRoot(
			{
				projectId: 'desktop',
				root: updatedRoot,
				expectedRevision: authority.workspace.state.revision,
			},
			{ commandId: 'embedded-root-update' },
		);
		assert.equal(rootUpdate.root.endsWith('/updated'), true);
		assert.equal(
			authority.workspace.state.projects.desktop.root,
			rootUpdate.root,
		);
		const folder = await files.listFolder('work', 'desktop');
		assert.deepEqual(
			folder.entries.map((entry) => entry.name),
			['nested', 'plan.md'],
		);
		const tasks = await files.getFolderMarkdownTasks('work', 'desktop');
		assert.equal(tasks.stats.total, 2);
		assert.equal(tasks.stats.completed, 1);
		assert.deepEqual(
			tasks.files.map((file) => file.relativePath),
			['work/plan.md', 'work/nested/roadmap.md'],
		);

		await subscription.unsubscribe();
	} finally {
		await protocol.close().catch(() => undefined);
		channel.port1.close();
		channel.port2.close();
		await authority.shutdown();
		await rm(root, { recursive: true, force: true });
	}
});

test('a newly created project can list its Explorer root immediately', async () => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-new-project-explorer-'));
	await writeFile(join(root, 'README.md'), '# Explorer root\n');
	const authority = new ServerTerminalAuthority({
		serverId: 'new-project-explorer',
		terminalService: new TerminalService({
			serverId: 'new-project-explorer',
			ptyFactory: createPtyFactory(),
		}),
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
		clientId: 'embedded-renderer-new-project',
		clientVersion: 'test',
		capabilities: ['terminal', 'files', 'workspace'],
		transport: new ServerPortTransport(
			new ServerScopedMessagePort(channel.port2, 'new-project-explorer'),
		),
	});

	try {
		await authority.initializeWorkspace();
		await protocol.connect();
		const facade = new TerminayClientFacade(protocol);
		const workspace = new WorkspaceClient(protocol);
		const files = new FileViewerClient(facade);
		const viewId = (await workspace.snapshot()).viewOrder[0];
		assert.ok(viewId, 'Local workspace must expose an initial view');

		const projectId = 'explorer-project';
		await workspace.createProject({ projectId, viewId, root });
		assert.ok(
			(await workspace.snapshot()).projects[projectId],
			'project creation must publish the canonical project',
		);

		const listing = await files.listFolder('.', projectId);
		assert.deepEqual(
			listing.entries.map((entry) => entry.name),
			['README.md'],
		);
	} finally {
		await protocol.close().catch(() => undefined);
		channel.port1.close();
		channel.port2.close();
		await authority.shutdown();
		await rm(root, { recursive: true, force: true });
	}
});

/** A project, opened over the embedded renderer port, whose tree holds
 * `link` pointing at a directory outside its root (issue #1019). */
async function openProjectWithEscapingLink(serverId) {
	const base = await mkdtemp(join(tmpdir(), `terminay-${serverId}-`));
	const root = join(base, 'project');
	const outside = join(base, 'outside');
	await mkdir(root);
	await mkdir(join(outside, 'nested'), { recursive: true });
	await writeFile(join(root, 'README.md'), '# Contained\n');
	await writeFile(join(outside, 'secret.txt'), 'outside the project\n');
	await writeFile(join(outside, 'nested', 'more.txt'), 'still outside\n');
	await symlink(outside, join(root, 'link'), 'dir');
	const failures = [];
	const authority = new ServerTerminalAuthority({
		serverId,
		terminalService: new TerminalService({
			serverId,
			ptyFactory: createPtyFactory(),
		}),
		onFileOperationFailure: (failure) => failures.push(failure),
	});
	const channel = new MessageChannel();
	authority.acceptRendererPort(bindRendererChannel(channel).port);
	const protocol = new TerminayClient({
		clientId: `embedded-renderer-${serverId}`,
		clientVersion: 'test',
		capabilities: ['terminal', 'files', 'workspace'],
		transport: new ServerPortTransport(
			new ServerScopedMessagePort(channel.port2, serverId),
		),
	});
	await authority.initializeWorkspace();
	await protocol.connect();
	const workspace = new WorkspaceClient(protocol);
	const viewId = (await workspace.snapshot()).viewOrder[0];
	const projectId = 'contained-project';
	await workspace.createProject({ projectId, viewId, root });
	return {
		projectId,
		root,
		outside,
		failures,
		observation: new FileObservationClient(new TerminayClientFacade(protocol)),
		close: async () => {
			await protocol.close().catch(() => undefined);
			channel.port1.close();
			channel.port2.close();
			await authority.shutdown();
			await rm(base, { recursive: true, force: true });
		},
	};
}

/** The terminal folder-size event for a job, or `timeout`. */
async function folderSizeOutcome(observation, handle, timeoutMs = 10_000) {
	let unsubscribe;
	let timer;
	let settled = false;
	try {
		return await new Promise((resolve, reject) => {
			timer = setTimeout(() => resolve({ phase: 'timeout' }), timeoutMs);
			observation
				.subscribeFolderSize(handle, (event) => {
					if (event.phase !== 'progress') resolve(event);
				})
				.then((stop) => {
					// A replayed terminal event can settle the outcome before the
					// subscription resolves; end it either way.
					if (settled) stop();
					else unsubscribe = stop;
				}, reject);
		});
	} finally {
		settled = true;
		clearTimeout(timer);
		unsubscribe?.();
	}
}

test('desktop folder size never walks through a symlink out of the project root (#1019)', async () => {
	const project = await openProjectWithEscapingLink('folder-size-containment');
	try {
		const handle = await project.observation.startFolderSize(
			project.projectId,
			'link',
		);
		const outcome = await folderSizeOutcome(project.observation, handle);
		assert.equal(
			outcome.phase,
			'failed',
			`folder size through an escaping symlink must fail, but it ended ${JSON.stringify(outcome)}`,
		);
	} finally {
		await project.close();
	}
});

test('desktop file watch never observes a directory a symlink leads out of the project root (#1019)', async () => {
	const project = await openProjectWithEscapingLink('file-watch-containment');
	try {
		for (const resource of ['link', 'link/nested']) {
			const handle = await project.observation.startWatch(project.projectId, resource);
			await writeFile(join(project.outside, 'changed-outside.txt'), resource);
			await writeFile(join(project.outside, 'nested', 'changed-outside.txt'), resource);
			const events = [];
			for (let attempt = 0; attempt < 20; attempt += 1) {
				await new Promise((resolve) => setTimeout(resolve, 50));
				events.push(...(await project.observation.readWatch(handle)).events);
				if (events.some((event) => event.kind === 'unavailable')) break;
			}
			assert.deepEqual(
				events
					.map((event) => event.relatedResource)
					.filter((name) => name === 'changed-outside.txt'),
				[],
				`a watch on ${resource} must not publish names of files changing outside the project`,
			);
			assert.deepEqual(
				events.map((event) => event.kind),
				['unavailable'],
				`a watch on ${resource} through an escaping symlink is reported unavailable`,
			);
			await project.observation.stopWatch(handle.subscriptionId);
		}
		assert.deepEqual(
			project.failures,
			[
				{ operation: 'files.watch.start', code: 'path_escape' },
				{ operation: 'files.watch.start', code: 'path_escape' },
			],
			'a refused watch is reported with the resolver\'s code',
		);
	} finally {
		await project.close();
	}
});

test('desktop folder size refuses a path through an escaping symlink and sizes contained targets (#1019)', async () => {
	const project = await openProjectWithEscapingLink('folder-size-contained-targets');
	try {
		const outcome = async (resource) =>
			folderSizeOutcome(
				project.observation,
				await project.observation.startFolderSize(project.projectId, resource),
			);
		assert.equal((await outcome('link/nested')).phase, 'failed');
		await mkdir(join(project.root, 'docs'));
		await writeFile(join(project.root, 'docs', 'guide.md'), '12345');
		await symlink(join(project.root, 'docs'), join(project.root, 'docs-link'), 'dir');
		const inside = await outcome('docs-link');
		assert.deepEqual(
			{ phase: inside.phase, bytes: inside.bytes, files: inside.files, directories: inside.directories },
			{ phase: 'completed', bytes: 5, files: 1, directories: 1 },
		);
		const file = await outcome('README.md');
		assert.deepEqual(
			{ phase: file.phase, bytes: file.bytes, files: file.files, directories: file.directories },
			{ phase: 'completed', bytes: 12, files: 1, directories: 0 },
		);
		const whole = await outcome('');
		assert.deepEqual(
			{ phase: whole.phase, files: whole.files, directories: whole.directories },
			{ phase: 'completed', files: 2, directories: 2 },
			'the root is sized without following link or docs-link',
		);
	} finally {
		await project.close();
	}
});

// @covers server-owned-workspace-state: Closing a project releases its server-held resources
test('closing a project releases every per-project map, binding, and watch the host holds', async () => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-close-project-release-'));
	await writeFile(join(root, 'README.md'), '# Release\n');
	const { execFile } = await import('node:child_process');
	await new Promise((resolve, reject) =>
		execFile('git', ['init', '-b', 'main'], { cwd: root }, (error) =>
			error ? reject(error) : resolve(),
		),
	);
	const authority = new ServerTerminalAuthority({
		serverId: 'close-project-release',
		terminalService: new TerminalService({
			serverId: 'close-project-release',
			ptyFactory: createPtyFactory(),
		}),
	});
	const channel = new MessageChannel();
	const renderer = bindRendererChannel(channel);
	authority.acceptRendererPort(renderer.port);
	const protocol = new TerminayClient({
		clientId: 'embedded-renderer-close-project',
		clientVersion: 'test',
		capabilities: ['terminal', 'files', 'workspace'],
		transport: new ServerPortTransport(
			new ServerScopedMessagePort(channel.port2, 'close-project-release'),
		),
	});

	try {
		await authority.initializeWorkspace();
		await protocol.connect();
		const facade = new TerminayClientFacade(protocol);
		const workspace = new WorkspaceClient(protocol);
		const files = new FileViewerClient(facade);
		const viewId = (await workspace.snapshot()).viewOrder[0];
		const projectId = 'release-project';
		await workspace.createProject({ projectId, viewId, root });
		await files.listFolder('.', projectId);
		assert.notEqual(authority.git.getBinding(projectId), undefined);
		await writeFile(join(root, 'notes.txt'), 'kept\n');
		const fileSession = await files.openFile('notes.txt', projectId);
		await files.readSessionRange(fileSession.sessionId, 0, 4);

		await workspace.closeProject(projectId);
		// The closed project's file session ended with it (ADR-0205).
		await assert.rejects(files.readSessionRange(fileSession.sessionId, 0, 4), (error) => error.code === 'not_found' || error.cause?.code === 'not_found');
		assert.equal(authority.fileSessionAdapter.size, 0, 'no file session outlives its project');

		for (const map of [
			'fileCatalogProjects',
			'documentationProjects',
			'mdxRuntimeProjects',
			'fileContentProjects',
			'fileSessionProjects',
			'fileProjectRoots',
		])
			assert.equal(authority[map].has(projectId), false, `${map} still holds the closed project`);
		assert.equal(authority.git.getBinding(projectId), undefined, 'the Git binding is released');
		assert.equal(
			authority.git.observations.size,
			0,
			'no repository is observed for a closed project',
		);
		await assert.rejects(files.listFolder('.', projectId));
	} finally {
		await protocol.close().catch(() => undefined);
		channel.port1.close();
		channel.port2.close();
		await authority.shutdown();
		await rm(root, { recursive: true, force: true });
	}
});

test('a stale Explorer root after a server root update reproduces the forbidden files.list failure', async () => {
	const root = await mkdtemp(join(tmpdir(), 'terminay-stale-explorer-root-'));
	const formerRoot = join(root, 'former');
	const currentRoot = join(root, 'current');
	await mkdir(formerRoot);
	await mkdir(currentRoot);
	const authority = new ServerTerminalAuthority({
		serverId: 'stale-explorer-root',
		terminalService: new TerminalService({
			serverId: 'stale-explorer-root',
			ptyFactory: createPtyFactory(),
		}),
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
		clientId: 'embedded-renderer-stale-root',
		clientVersion: 'test',
		capabilities: ['terminal', 'files', 'workspace'],
		transport: new ServerPortTransport(
			new ServerScopedMessagePort(channel.port2, 'stale-explorer-root'),
		),
	});

	try {
		await authority.initializeWorkspace();
		await protocol.connect();
		const facade = new TerminayClientFacade(protocol);
		const workspace = new WorkspaceClient(protocol);
		const files = new FileViewerClient(facade);
		const viewId = (await workspace.snapshot()).viewOrder[0];
		assert.ok(viewId);
		const projectId = 'stale-root-project';
		await workspace.createProject({ projectId, viewId, root: formerRoot });
		await workspace.updateProjectRoot({
			projectId,
			root: currentRoot,
		});

		const stalePath = getPathRelativeToRoot(formerRoot, currentRoot);
		assert.equal(stalePath, '../former');
		await assert.rejects(
			files.listFolder(stalePath, projectId),
			(error) =>
				error?.operation === 'files.list' && error?.cause?.code === 'forbidden',
		);
	} finally {
		await protocol.close().catch(() => undefined);
		channel.port1.close();
		channel.port2.close();
		await authority.shutdown();
		await rm(root, { recursive: true, force: true });
	}
});

test('ServerTerminalAuthority reports only accepted writes and resizes to host bookkeeping', async () => {
	const pty = createPtyFactory();
	const service = new TerminalService({
		serverId: 'authority-server',
		ptyFactory: pty,
		generateSessionId: () => 'authority-session',
	});
	const writes = [];
	const resizes = [];
	let process;
	const authority = new ServerTerminalAuthority({
		serverId: 'authority-server',
		terminalService: service,
		onAcceptedWrite(event) {
			assert.equal(
				process.writes.length,
				1,
				'host observer runs after the PTY accepted the write',
			);
			writes.push(event);
			return Promise.reject(new Error('recording observer failed'));
		},
		onAcceptedResize(event) {
			assert.equal(
				process.resizes.length,
				1,
				'host observer runs after the PTY accepted the resize',
			);
			resizes.push(event);
			return Promise.reject(new Error('remote observer failed'));
		},
	});

	try {
		const session = await authority.create({
			projectId: 'authority-project',
			sessionId: 'authority-session',
			cwd: '/tmp',
			shellPath: '/bin/zsh',
			cols: 80,
			rows: 24,
		});
		assert.equal(
			session.shellPath,
			'/bin/zsh',
			'authority snapshots retain the immutable launch shell',
		);
		process = pty.processes[0];
		const input = new Uint8Array([0, 255]);

		await authority.write('authority-session', input, writeAuthorization());
		input[0] = 9;
		await authority.resize(
			'authority-session',
			{ cols: 120, rows: 40 },
			writeAuthorization(),
		);

		assert.deepEqual(process.writes, [new Uint8Array([0, 255])]);
		assert.deepEqual(process.resizes, [{ cols: 120, rows: 40 }]);
		assert.deepEqual(writes, [
			{
				serverId: 'authority-server',
				projectId: 'authority-project',
				sessionId: 'authority-session',
				data: new Uint8Array([0, 255]),
			},
		]);
		assert.deepEqual(resizes, [
			{
				serverId: 'authority-server',
				projectId: 'authority-project',
				sessionId: 'authority-session',
				cols: 120,
				rows: 40,
			},
		]);

		await assert.rejects(
			authority.write('authority-session', 'forbidden', {
				...writeAuthorization(),
				projectId: 'other-project',
			}),
			(error) =>
				error instanceof TerminalServiceError && error.code === 'forbidden',
		);
		await assert.rejects(
			authority.resize(
				'authority-session',
				{ cols: 0, rows: 40 },
				writeAuthorization(),
			),
			(error) =>
				error instanceof TerminalServiceError &&
				error.code === 'invalid_dimensions',
		);
		assert.equal(writes.length, 1);
		assert.equal(resizes.length, 1);
	} finally {
		await authority.shutdown();
	}
});

test('ServerTerminalAuthority tracks renderer attachment per immutable session', async () => {
	const service = new TerminalService({
		serverId: 'authority-server',
		ptyFactory: createPtyFactory(),
		generateSessionId: () => 'attachment-session',
	});
	const authority = new ServerTerminalAuthority({
		serverId: 'authority-server',
		terminalService: service,
	});

	try {
		await authority.create({
			projectId: 'authority-project',
			sessionId: 'attachment-session',
			shellPath: '/bin/zsh',
			cwd: tmpdir(),
			cols: 80,
			rows: 24,
		});

		assert.equal(authority.isRendererAttached('attachment-session', 41), false);
		const detach = authority.attachRenderer('attachment-session', 41, () => {});
		assert.equal(authority.isRendererAttached('attachment-session', 41), true);
		assert.equal(authority.isRendererAttached('attachment-session', 42), false);
		detach();
		assert.equal(authority.isRendererAttached('attachment-session', 41), false);
	} finally {
		await authority.shutdown();
	}
});

test('ServerTerminalAuthority follows a terminal whose panel is moved to another project', async () => {
	const pty = createPtyFactory();
	const service = new TerminalService({
		serverId: 'authority-server',
		ptyFactory: pty,
		generateSessionId: () => 'moved-session',
	});
	const rehomed = [];
	const authority = new ServerTerminalAuthority({
		serverId: 'authority-server',
		terminalService: service,
		onTerminalRehomed: (move) => rehomed.push(move),
	});

	try {
		await authority.create({
			projectId: 'authority-project',
			sessionId: 'moved-session',
			shellPath: '/bin/zsh',
			cwd: tmpdir(),
			cols: 80,
			rows: 24,
		});
		const operations = authority.composition.workspaceOperations;
		const viewId = authority.workspace.state.viewOrder[0];
		assert.equal(
			operations.applyHostCommand('target-project', {
				type: 'project.create',
				projectId: 'target-project',
				viewId,
				root: tmpdir(),
				name: 'Target',
			}).ok,
			true,
		);
		const panel = Object.values(authority.workspace.state.panels).find(
			(candidate) => candidate.sessionId === 'moved-session',
		);
		authority.attachRenderer('moved-session', 41, () => {});
		assert.equal(authority.isRendererAttached('moved-session', 41), true);

		assert.equal(
			operations.applyHostCommand('move-panel', {
				type: 'panel.move',
				panelId: panel.id,
				targetProjectId: 'target-project',
			}).ok,
			true,
		);

		assert.deepEqual(rehomed, [
			{
				sessionId: 'moved-session',
				sourceProjectId: 'authority-project',
				targetProjectId: 'target-project',
			},
		]);
		assert.equal(service.getSession('moved-session').projectId, 'target-project');
		assert.equal(pty.processes.length, 1);
		// What was attached under the old project ended with it, and the host
		// attaches again under the project the terminal now belongs to.
		assert.equal(authority.isRendererAttached('moved-session', 41), false);
		const detach = authority.attachRenderer('moved-session', 41, () => {});
		assert.equal(authority.isRendererAttached('moved-session', 41), true);
		detach();
	} finally {
		await authority.shutdown();
	}
});

test('ServerTerminalAuthority detaches every destroyed renderer consumer without killing the server PTY', async () => {
	const pty = createPtyFactory();
	const service = new TerminalService({
		serverId: 'authority-server',
		ptyFactory: pty,
		generateSessionId: () => 'detach-session',
	});
	const authority = new ServerTerminalAuthority({
		serverId: 'authority-server',
		terminalService: service,
	});

	try {
		await authority.create({
			projectId: 'authority-project',
			sessionId: 'detach-session',
			shellPath: '/bin/zsh',
			cwd: tmpdir(),
			cols: 80,
			rows: 24,
		});

		const destroyedRendererEvents = [];
		const survivingRendererEvents = [];
		authority.attachRenderer('detach-session', 41, (event) =>
			destroyedRendererEvents.push(event),
		);
		authority.attachRenderer('detach-session', 42, (event) =>
			survivingRendererEvents.push(event),
		);

		// This is the exact operation invoked by the global webContents
		// `destroyed` handler. It is consumer cleanup only: never a PTY kill.
		authority.detachRendererAll(41);

		assert.equal(authority.isRendererAttached('detach-session', 41), false);
		assert.equal(authority.isRendererAttached('detach-session', 42), true);
		assert.equal(pty.processes[0].kills, 0);

		pty.processes[0].emitData('still alive');
		assert.equal(pty.processes[0].kills, 0);
		assert.deepEqual(destroyedRendererEvents, []);
		assert.equal(survivingRendererEvents.length, 1);
		assert.equal(survivingRendererEvents[0].type, 'output');
	} finally {
		await authority.shutdown();
	}
});

test('ServerTerminalAuthority coalesces concurrent shutdown calls', async () => {
	const pty = createPtyFactory();
	const service = new TerminalService({
		serverId: 'authority-server',
		ptyFactory: pty,
		generateSessionId: () => 'shutdown-session',
	});
	const authority = new ServerTerminalAuthority({
		serverId: 'authority-server',
		terminalService: service,
	});

	await authority.create({
		projectId: 'authority-project',
		sessionId: 'shutdown-session',
		shellPath: '/bin/zsh',
		cwd: tmpdir(),
		cols: 80,
		rows: 24,
	});

	await Promise.all([authority.shutdown(), authority.shutdown()]);
	assert.equal(pty.processes[0].kills ?? 0, 1);
});

test('ServerTerminalAuthority attachment checks reject a different renderer at runtime', async () => {
	const service = new TerminalService({
		serverId: 'authority-server',
		ptyFactory: createPtyFactory(),
		generateSessionId: () => 'attachment-runtime-session',
	});
	const authority = new ServerTerminalAuthority({
		serverId: 'authority-server',
		terminalService: service,
	});

	try {
		await authority.create({
			projectId: 'authority-project',
			sessionId: 'attachment-runtime-session',
			shellPath: '/bin/zsh',
			cwd: tmpdir(),
			cols: 80,
			rows: 24,
		});

		authority.attachRenderer('attachment-runtime-session', 41, () => {});
		assert.equal(
			authority.isRendererAttached('attachment-runtime-session', 41),
			true,
		);
		assert.equal(
			authority.isRendererAttached('attachment-runtime-session', 42),
			false,
		);
	} finally {
		await authority.shutdown();
	}
});

test('ServerTerminalAuthority hands a renderer stream to one destination without retaining the source', async () => {
	const pty = createPtyFactory();
	const service = new TerminalService({
		serverId: 'authority-server',
		ptyFactory: pty,
		generateSessionId: () => 'handoff-session',
	});
	const authority = new ServerTerminalAuthority({
		serverId: 'authority-server',
		terminalService: service,
	});
	const sourceEvents = [];
	const destinationEvents = [];

	try {
		await authority.create({
			projectId: 'authority-project',
			sessionId: 'handoff-session',
			shellPath: '/bin/zsh',
			cwd: tmpdir(),
			cols: 80,
			rows: 24,
		});
		authority.attachRenderer('handoff-session', 41, (event) =>
			sourceEvents.push(event),
		);
		pty.processes[0].emitData('before');

		authority.handoffRenderer('handoff-session', 41, 42, (event) =>
			destinationEvents.push(event),
		);
		pty.processes[0].emitData('after');

		assert.equal(authority.isRendererAttached('handoff-session', 41), false);
		assert.equal(authority.isRendererAttached('handoff-session', 42), true);
		assert.deepEqual(
			sourceEvents
				.filter((event) => event.type === 'output')
				.map((event) => event.data),
			['before'],
		);
		assert.deepEqual(
			destinationEvents
				.filter((event) => event.type === 'output')
				.map((event) => event.data),
			['before', 'after'],
		);
		assert.throws(
			() => authority.handoffRenderer('handoff-session', 41, 43, () => {}),
			/source renderer is not attached/u,
		);
	} finally {
		await authority.shutdown();
	}
});

test('AI metadata generation commits the title and note to the canonical panel', async () => {
	let failure = null;
	const requests = [];
	const authority = new ServerTerminalAuthority({
		serverId: 'ai-metadata',
		terminalService: new TerminalService({
			serverId: 'ai-metadata',
			ptyFactory: createPtyFactory(),
			generateSessionId: () => 'ai-session',
		}),
		aiMetadata: {
			listModels: async () => [{ id: 'test-model', label: 'Test model' }],
			generate: async (request) => {
				requests.push(request);
				if (failure !== null) throw new Error(failure);
				return {
					text:
						request.target === 'title'
							? 'Build Warnings'
							: 'Reviewing package warnings.',
				};
			},
		},
	});
	const channel = new MessageChannel();
	const renderer = bindRendererChannel(channel);
	try {
		const session = await authority.create({
			projectId: 'project-a',
			cwd: process.cwd(),
			cols: 80,
			rows: 24,
		});
		const panel = Object.values(authority.workspace.state.panels).find(
			(candidate) => candidate.sessionId === session.id,
		);
		assert.ok(panel, 'the terminal has a canonical panel');
		const target = {
			serverId: 'ai-metadata',
			projectId: 'project-a',
			panelId: panel.id,
			sessionId: session.id,
		};
		authority.acceptRendererPort(renderer.port, { ownerId: 23 });
		const client = new TerminayClient({
			clientId: 'ai-renderer',
			clientVersion: 'test',
			capabilities: ['workspace'],
			transport: new ServerPortTransport(
				new ServerScopedMessagePort(channel.port2, 'ai-metadata'),
			),
		});
		await client.connect();
		const ai = new TerminayAiClient(new TerminayClientFacade(client));
		const generate = (targetType, requestId) =>
			ai.generateMetadata({
				requestId,
				target,
				targetType,
				provider: 'codex',
				model: 'test-model',
			});

		const title = await generate('title', 'request-title');
		assert.equal(title.text, 'Build Warnings');
		assert.equal(
			authority.workspace.state.panels[panel.id].title,
			'Build Warnings',
		);
		assert.equal(authority.workspace.state.panels[panel.id].metadataRevision, 1);
		assert.equal(requests[0].provider, 'codex');
		assert.equal(requests[0].context.sessionId, session.id);

		await generate('note', 'request-note');
		assert.equal(
			authority.workspace.state.panels[panel.id].note,
			'Reviewing package warnings.',
		);
		assert.equal(requests[1].context.currentTitle, 'Build Warnings');

		// A provider failure keeps its bounded message and changes nothing.
		failure = 'Codex test failure';
		await assert.rejects(
			generate('title', 'request-failure'),
			(error) =>
				(error.cause?.message ?? error.message).includes('Codex test failure'),
		);
		assert.equal(
			authority.workspace.state.panels[panel.id].title,
			'Build Warnings',
		);

		await client.close().catch(() => undefined);
	} finally {
		channel.port1.close();
		channel.port2.close();
		await authority.shutdown();
	}
});

async function importAuthority() {
	const cacheRoot = join(process.cwd(), 'node_modules', '.cache');
	await mkdir(cacheRoot, { recursive: true });
	const directory = await mkdtemp(
		join(cacheRoot, 'terminay-server-terminal-authority-'),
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
					`export { ServerTerminalAuthority } from ${JSON.stringify(new URL('../electron/serverTerminalAuthority.ts', import.meta.url).pathname)}`,
					`export { createManualServerClock } from ${JSON.stringify(new URL('../electron/testServerClock.ts', import.meta.url).pathname)}`,
					`export { TerminalService } from ${JSON.stringify(new URL('../packages/server-core/src/terminalService/service.ts', import.meta.url).pathname)}`,
					`export { TerminalServiceError } from ${JSON.stringify(new URL('../packages/server-core/src/terminalService/errors.ts', import.meta.url).pathname)}`,
					`export { WorkspaceStore, createInitialWorkspace } from ${JSON.stringify(new URL('../packages/server-core/src/workspace.ts', import.meta.url).pathname)}`,
					`export { ServerPortTransport, ServerScopedMessagePort } from ${JSON.stringify(new URL('../src/shared/serverPortTransport.ts', import.meta.url).pathname)}`,
					`export { getPathRelativeToRoot } from ${JSON.stringify(new URL('../src/pathUtils.ts', import.meta.url).pathname)}`,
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

test('native terminal creation kills a spawned PTY if panel persistence throws', async () => {
	const pty = createPtyFactory();
	const spawn = pty.spawn.bind(pty);
	pty.spawn = (options) => {
		const process = spawn(options);
		const kill = process.kill.bind(process);
		process.kill = () => {
			kill();
			process.emitExit({ exitCode: 0, signal: 'SIGTERM' });
		};
		return process;
	};
	const authority = new ServerTerminalAuthority({
		serverId: 'native-launch-test',
		terminalService: new TerminalService({
			serverId: 'native-launch-test',
			ptyFactory: pty,
		}),
	});
	const operations = authority.composition.workspaceOperations;
	const apply = operations.applyHostCommand;
	operations.applyHostCommand = (id, command, revision) => {
		if (command.type === 'terminal.createPanel')
			throw new Error('panel persistence failed');
		return apply(id, command, revision);
	};
	try {
		await assert.rejects(
			authority.create({
				projectId: 'native-project',
				sessionId: 'failed-native-terminal',
				shellPath: '/bin/zsh',
				cwd: tmpdir(),
				cols: 80,
				rows: 24,
			}),
			/panel persistence failed/,
		);
		assert.equal(pty.processes.length, 1);
		assert.equal(pty.processes[0].kills, 1);
		assert.equal(authority.get('failed-native-terminal')?.status, 'exited');
		assert.equal(
			Object.values(authority.workspace.state.panels).some(
				(p) => p.sessionId === 'failed-native-terminal',
			),
			false,
		);
	} finally {
		operations.applyHostCommand = apply;
		await authority.shutdown();
	}
});
