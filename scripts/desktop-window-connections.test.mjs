import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { build } from 'esbuild';

/**
 * One window, one primary connection, many attached ones.
 *
 * The host hands the renderer a connection id per attached profile and keeps
 * the transport, the credential, and the MessagePort in main. These tests
 * exercise that bookkeeping directly: two profiles attached from one window
 * must produce two endpoints bound to two distinct server identities, the
 * primary must never be rebound by an attach, and closing the window must
 * release every attached lane.
 */
let compiled;
async function loadModule(entry, name) {
	compiled ??= (async () => ({
		directory: await mkdtemp(join(tmpdir(), 'terminay-desktop-connections-')),
	}))();
	const { directory } = await compiled;
	const outfile = join(directory, name);
	await build({
		entryPoints: [entry],
		outfile,
		bundle: true,
		format: 'esm',
		platform: 'node',
		external: ['electron'],
		logLevel: 'silent',
	});
	return import(`file://${outfile}`);
}

after(async () => {
	if (compiled === undefined) return;
	const { directory } = await compiled;
	await rm(directory, { recursive: true, force: true });
});

const PROFILES = Object.freeze([
	Object.freeze({
		id: 'local:one',
		isLocal: true,
		label: 'Local',
		serverId: 'server-local',
	}),
	Object.freeze({
		id: 'remote:build',
		isLocal: false,
		label: 'Build box',
		serverId: 'server-build',
	}),
	Object.freeze({ id: 'remote:vps', isLocal: false, label: 'VPS' }),
]);

function harness(overrides = {}) {
	const opened = [];
	const changes = [];
	return {
		opened,
		changes,
		options: {
			primaryProfileId: 'local:one',
			primaryServerId: 'server-local',
			listProfiles: () => PROFILES,
			openLane: async (profile, connectionId, onLost, signal) => {
				const lane = {
					serverId: profile.serverId ?? `server-${profile.id}`,
					closed: false,
					close() {
						lane.closed = true;
					},
				};
				opened.push({ profile, connectionId, lane, onLost, signal });
				return lane;
			},
			onChanged: (profiles) => changes.push(profiles),
			...overrides,
		},
	};
}

test('one window attaches two profiles and gets two endpoints with distinct server ids', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opened } = harness();
	const connections = new DesktopWindowConnections(options);

	const build = await connections.attach('remote:build');
	const vps = await connections.attach('remote:vps');

	assert.equal(opened.length, 2);
	assert.notEqual(build.connectionId, vps.connectionId);
	assert.equal(build.serverId, 'server-build');
	assert.equal(vps.serverId, 'server-remote:vps');
	assert.notEqual(build.serverId, vps.serverId);

	const listed = connections.list();
	assert.deepEqual(
		listed.map((profile) => [profile.id, profile.status, profile.attached]),
		[
			['local:one', 'connected', true],
			['remote:build', 'connected', true],
			['remote:vps', 'connected', true],
		],
	);
	// The window's primary keeps its own server identity; an attached profile
	// never borrows it.
	assert.equal(
		listed.find((profile) => profile.id === 'local:one').serverId,
		'server-local',
	);
});

// @covers connections-and-client-hosts: Disconnect semantics
test('attach never rebinds the window primary and detach closes only its own lane', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opened } = harness();
	const connections = new DesktopWindowConnections(options);

	await assert.rejects(
		() => connections.attach('local:one'),
		/primary connection is already attached/u,
	);
	await connections.attach('remote:build');
	await connections.attach('remote:vps');
	await assert.rejects(
		() => connections.detach('local:one'),
		/primary connection cannot be detached/u,
	);

	await connections.detach('remote:build');
	assert.equal(opened[0].lane.closed, true);
	assert.equal(opened[1].lane.closed, false);
	assert.equal(
		connections.list().find((profile) => profile.id === 'remote:build')
			.attached,
		false,
	);
});

/** An `openLane` the test resolves or rejects by hand. */
function gatedHarness() {
	const opens = [];
	const { options, opened } = harness();
	const base = options.openLane;
	return {
		opens,
		opened,
		options: {
			...options,
			openLane: (profile, connectionId, onLost, signal) => {
				const gate = Promise.withResolvers();
				opens.push({ profile, connectionId, onLost, signal, gate });
				return gate.promise.then(() =>
					base(profile, connectionId, onLost, signal),
				);
			},
		},
	};
}

// @covers connections-and-client-hosts: Attached connections recover after loss
test('a newer attach supersedes one still opening, which is stopped and closed first', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opens, opened } = gatedHarness();
	const connections = new DesktopWindowConnections(options);
	const first = connections.attach('remote:build');
	await new Promise((resolve) => setImmediate(resolve));
	const second = connections.attach('remote:build');
	await new Promise((resolve) => setImmediate(resolve));
	// Each attach gets its own channel; sharing one would let the stale
	// attempt close the port the newer one uses.
	assert.equal(opens[0].signal.aborted, true);
	assert.equal(opens.length, 1, 'the new open waits for the old one');
	opens[0].gate.resolve();
	await assert.rejects(first, /detached while it opened/u);
	assert.equal(opened[0].lane.closed, true);
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(opens.length, 2);
	opens[1].gate.resolve();
	const attached = await second;
	assert.equal(attached.connectionId, opens[1].connectionId);
	assert.notEqual(attached.connectionId, opens[0].connectionId);
	assert.equal(opened[1].lane.closed, false);
});

// @covers connections-and-client-hosts: Attached connections recover after loss
test('a failed open leaves nothing attached and a retry opens again', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opens } = gatedHarness();
	const connections = new DesktopWindowConnections(options);
	const first = connections.attach('remote:build');
	await new Promise((resolve) => setImmediate(resolve));
	opens[0].gate.reject(new Error('unreachable'));
	await assert.rejects(first, /unreachable/u);
	assert.equal(
		connections.list().find((profile) => profile.id === 'remote:build')
			.attached,
		false,
	);
	const retry = connections.attach('remote:build');
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(opens.length, 2);
	opens[1].gate.resolve();
	assert.equal((await retry).connectionId, opens[1].connectionId);
});

// @covers connections-and-client-hosts: Attached connections recover after loss
test('a lane lost while it opens is not reported connected', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opened } = harness({
		openLane: async (_profile, _connectionId, onLost) => {
			const lane = {
				serverId: 'server-build',
				closed: false,
				close() {
					lane.closed = true;
				},
			};
			opened.push({ lane });
			onLost();
			return lane;
		},
	});
	const connections = new DesktopWindowConnections(options);
	await assert.rejects(
		() => connections.attach('remote:build'),
		/lost while it opened/u,
	);
	assert.equal(opened[0].lane.closed, true);
	assert.notEqual(
		connections.list().find((profile) => profile.id === 'remote:build').status,
		'connected',
	);
});

// @covers connections-and-client-hosts: Attached connections recover after loss
test('re-attaching after the lane is lost opens a fresh lane under a new id', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opened } = harness();
	const connections = new DesktopWindowConnections(options);
	const first = await connections.attach('remote:build');
	opened[0].onLost();
	const second = await connections.attach('remote:build');
	assert.notEqual(second.connectionId, first.connectionId);
	assert.equal(opened.length, 2);
	assert.equal(opened[1].connectionId, second.connectionId);
	assert.equal(
		connections.list().find((profile) => profile.id === 'remote:build').status,
		'connected',
	);
	// The dead lane's late loss report must not knock the fresh one offline.
	opened[0].onLost();
	assert.equal(
		connections.list().find((profile) => profile.id === 'remote:build').status,
		'connected',
	);
});

// @covers connections-and-client-hosts: Attached connections recover after loss
test('re-attaching a connected profile replaces its lane and releases the old one', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opened } = harness();
	const connections = new DesktopWindowConnections(options);
	const first = await connections.attach('remote:build');
	const sibling = await connections.attach('remote:vps');
	// The renderer asks again only when it has no endpoint for this profile;
	// the one main already posted was consumed, so a new one must be opened.
	const second = await connections.attach('remote:build');
	assert.notEqual(second.connectionId, first.connectionId);
	assert.equal(opened.length, 3);
	assert.equal(opened[0].lane.closed, true);
	assert.equal(opened[0].signal.aborted, true);
	assert.equal(opened[2].lane.closed, false);
	// Another attached profile in the window is untouched.
	assert.equal(opened[1].connectionId, sibling.connectionId);
	assert.equal(opened[1].lane.closed, false);
});

// @covers connections-and-client-hosts: Attached connections recover after loss
test('the replaced lane is closed before its replacement starts to open', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const steps = [];
	let closeOld;
	let opens = 0;
	const connections = new DesktopWindowConnections({
		...harness().options,
		openLane: async (profile) => {
			opens += 1;
			const n = opens;
			steps.push(`open:${n}`);
			return {
				serverId: profile.serverId,
				close: () =>
					new Promise((resolve) => {
						closeOld = () => {
							steps.push(`closed:${n}`);
							resolve();
						};
					}),
			};
		},
	});
	await connections.attach('remote:build');
	const again = connections.attach('remote:build');
	await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(steps, ['open:1']);
	closeOld();
	await again;
	assert.deepEqual(steps, ['open:1', 'closed:1', 'open:2']);
});

for (const [cause, emit] of [
	[
		'a committed main-frame load',
		(contents) => contents.emit('did-navigate', {}, 'https://x/', 200, 'OK'),
	],
	[
		'render-process-gone',
		(contents) =>
			contents.emit('render-process-gone', {}, { reason: 'crashed' }),
	],
]) {
	// @covers connections-and-client-hosts: Attached connections recover after loss
	test(`after ${cause} the attached set is released and a re-attach opens a fresh lane`, async () => {
		const { DesktopWindowConnections, releaseOnDocumentLoss } =
			await loadModule(
				'electron/desktopWindowConnections.ts',
				'desktopWindowConnections.mjs',
			);
		const { options, opened } = harness();
		const connections = new DesktopWindowConnections(options);
		const build = await connections.attach('remote:build');
		await connections.attach('remote:vps');

		// Wired as main.ts wires it: the old document's endpoints are gone.
		const { EventEmitter } = await import('node:events');
		const contents = new EventEmitter();
		let released;
		releaseOnDocumentLoss(contents, () => {
			released = connections.releaseDocument();
		});
		emit(contents);
		await released;
		const again = await connections.attach('remote:build');
		assert.notEqual(again.connectionId, build.connectionId);
		assert.equal(opened.length, 3);
		assert.equal(opened[2].connectionId, again.connectionId);
		assert.equal(opened[2].lane.closed, false);
		assert.deepEqual(
			opened.slice(0, 2).map((entry) => entry.lane.closed),
			[true, true],
			"the previous document's lanes hold no server window slot",
		);
		assert.equal(opened[0].signal.aborted, true);
		assert.deepEqual(
			connections
				.list()
				.filter((profile) => profile.id !== 'local:one')
				.map((profile) => [profile.id, profile.attached]),
			[
				['remote:build', true],
				['remote:vps', false],
			],
		);
	});
}

// @covers connections-and-client-hosts: Attached connections recover after loss
test('an attach still opening when its document is released never lands', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opens, opened } = gatedHarness();
	const connections = new DesktopWindowConnections(options);
	const stale = connections.attach('remote:build');
	await new Promise((resolve) => setImmediate(resolve));
	const released = connections.releaseDocument();
	// main.ts stops the open on this signal and posts no endpoint.
	assert.equal(opens[0].signal.aborted, true);
	// The next document's attach waits for the aborted open to finish, since
	// a handshake still in flight can hold a server window slot.
	const next = connections.attach('remote:build');
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(opens.length, 1);
	opens[0].gate.resolve();
	await assert.rejects(stale, /detached while it opened/u);
	await released;
	assert.equal(opened[0].lane.closed, true);
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(opens.length, 2);
	opens[1].gate.resolve();
	assert.equal((await next).connectionId, opens[1].connectionId);
});

// @covers connections-and-client-hosts: Attached connections recover after loss
test('the next document opens only after the released lanes are closed', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const steps = [];
	let finishClose;
	const connections = new DesktopWindowConnections({
		...harness().options,
		openLane: async (profile, connectionId) => {
			steps.push(`open:${connectionId === undefined ? '' : steps.length}`);
			return {
				serverId: profile.serverId,
				close: () =>
					new Promise((resolve) => {
						finishClose = () => {
							steps.push('closed');
							resolve();
						};
					}),
			};
		},
	});
	await connections.attach('remote:build');
	void connections.releaseDocument();
	const next = connections.attach('remote:build');
	await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(steps, ['open:0']);
	finishClose();
	await next;
	assert.deepEqual(steps, ['open:0', 'closed', 'open:2']);
});

// @covers connections-and-client-hosts: Attached connections recover after loss
test('only a committed main-frame load or a gone renderer releases the attached set', async () => {
	const { releaseOnDocumentLoss } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { EventEmitter } = await import('node:events');
	const contents = new EventEmitter();
	let released = 0;
	releaseOnDocumentLoss(contents, () => {
		released += 1;
	});
	// A navigation that starts but is then blocked or becomes a download.
	contents.emit('did-start-navigation', {}, 'https://x/', false, true);
	// An app window's view loading inside the document.
	contents.emit('did-frame-navigate', {}, 'https://x/view', 200, 'OK', false);
	// A same-document (hash or history) navigation.
	contents.emit('did-navigate-in-page', {}, 'https://x/#a', true);
	assert.equal(released, 0);
	// Reload or Force reload, once the new document commits.
	contents.emit('did-navigate', {}, 'https://x/', 200, 'OK');
	assert.equal(released, 1);
	contents.emit('render-process-gone', {}, { reason: 'crashed' });
	assert.equal(released, 2);
	// Desktop wires it to every server-UI window.
	const main = await readFile('electron/main.ts', 'utf8');
	assert.match(
		main,
		/releaseOnDocumentLoss\(window\.webContents, \(\) => \{[\s\S]{0,200}\?\.releaseDocument\(\)/u,
	);
});

// @covers connections-and-client-hosts: Attached connections recover after loss
test('detach or window close while an attach opens stops it and waits for it', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	for (const end of ['detach', 'dispose']) {
		const { options, opens, opened } = gatedHarness();
		const connections = new DesktopWindowConnections(options);
		const pending = connections.attach('remote:build');
		await new Promise((resolve) => setImmediate(resolve));
		let ended = false;
		const ending = (
			end === 'detach'
				? connections.detach('remote:build')
				: connections.dispose()
		).then(() => {
			ended = true;
		});
		assert.equal(opens[0].signal.aborted, true, end);
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(ended, false, `${end} waits for the open to finish`);
		opens[0].gate.resolve();
		await assert.rejects(pending, /detached while it opened/u);
		await ending;
		assert.equal(opened[0].lane.closed, true, end);
	}
});

// @covers connections-and-client-hosts: Attached connections recover after loss
test('a retry waits for a lost lane that is still closing', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const steps = [];
	let onLost;
	let finishClose;
	let n = 0;
	const connections = new DesktopWindowConnections({
		...harness().options,
		openLane: async (profile, _connectionId, lost) => {
			n += 1;
			const lane = n;
			steps.push(`open:${lane}`);
			onLost = lost;
			return {
				serverId: profile.serverId,
				close: () =>
					new Promise((resolve) => {
						finishClose = () => {
							steps.push(`closed:${lane}`);
							resolve();
						};
					}),
			};
		},
	});
	await connections.attach('remote:build');
	onLost();
	const retry = connections.attach('remote:build');
	await new Promise((resolve) => setImmediate(resolve));
	assert.deepEqual(steps, ['open:1']);
	finishClose();
	await retry;
	assert.deepEqual(steps, ['open:1', 'closed:1', 'open:2']);
});

// @covers connections-and-client-hosts: Attached connections recover after loss
test('re-attaching a profile that is no longer remembered releases its lane', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	let profiles = PROFILES;
	const { options, opened } = harness({ listProfiles: () => profiles });
	const connections = new DesktopWindowConnections(options);
	await connections.attach('remote:build');
	profiles = PROFILES.filter((profile) => profile.id !== 'remote:build');
	await assert.rejects(
		() => connections.attach('remote:build'),
		/no longer available/u,
	);
	assert.equal(opened.length, 1);
	assert.equal(opened[0].lane.closed, true);
	assert.equal(opened[0].signal.aborted, true);
});

test('Desktop stops an aborted attached open before it posts an endpoint', async () => {
	const main = await readFile('electron/main.ts', 'utf8');
	const lane = main.slice(
		main.indexOf('async function openDesktopConnectionLane('),
		main.indexOf('function sanitizedDesktopConnectionProfiles('),
	);
	// Checked right before posting, so a stale open never reaches the next
	// document, and forwarded to every abortable step of a remote open.
	assert.match(
		lane,
		/signal\.throwIfAborted\(\);\s*target\.webContents\.postMessage/u,
	);
	assert.match(lane, /openDesktopRemoteLanes\([\s\S]{0,200}?\bsignal,?\s*\);/u);
	assert.match(lane, /readRemoteServerIdentity\(remote\.origin, signal\)/u);
	assert.match(lane, /lanes\.transport\.open\(signal\)/u);
});

// @covers connections-and-client-hosts: Connection failure behaviour
test('a lost lane is reported offline and keeps the profile in the window', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opened, changes } = harness();
	const connections = new DesktopWindowConnections(options);
	await connections.attach('remote:build');
	opened[0].onLost();
	const profile = connections
		.list()
		.find((candidate) => candidate.id === 'remote:build');
	assert.equal(profile.status, 'offline');
	assert.equal(profile.attached, true);
	assert.ok(changes.length >= 2);
});

test('every attached connection is released with the window', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opened } = harness();
	const connections = new DesktopWindowConnections(options);
	await connections.attach('remote:build');
	await connections.attach('remote:vps');
	await connections.dispose();
	assert.deepEqual(
		opened.map((entry) => entry.lane.closed),
		[true, true],
	);
	await assert.rejects(
		() => connections.attach('remote:build'),
		/window is closed/u,
	);
});

test('an unknown profile is refused and leaves no attachment behind', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opened } = harness();
	const connections = new DesktopWindowConnections(options);
	await assert.rejects(
		() => connections.attach('remote:missing'),
		/no longer available/u,
	);
	assert.equal(opened.length, 0);
	assert.equal(connections.list().length, PROFILES.length);
});

test('a window composition round-trips through the host store and keeps unreachable profiles', async () => {
	const { DesktopWindowCompositionStore, desktopWindowCompositionKey } =
		await loadModule(
			'electron/desktopWindowComposition.ts',
			'desktopWindowComposition.mjs',
		);
	const { directory } = await compiled;
	const file = join(directory, 'window-composition.v1.json');
	const composition = {
		version: 1,
		primaryProfileId: 'local:one',
		attached: [
			{ profileId: 'local:one' },
			{ profileId: 'remote:build', viewId: 'view-2' },
		],
		tabOrder: [
			{ serverId: 'server-local', projectId: 'project-a' },
			{ serverId: 'server-build', projectId: 'project-a' },
		],
	};
	const key = desktopWindowCompositionKey('local:one', 'view-1');
	new DesktopWindowCompositionStore(file).write(key, composition);

	// A fresh store is what a restart sees.
	const restored = new DesktopWindowCompositionStore(file).read(key);
	assert.deepEqual(JSON.parse(JSON.stringify(restored)), composition);
	assert.equal(
		new DesktopWindowCompositionStore(file).read('other'),
		undefined,
	);

	// Nothing server-owned may reach the host store.
	const body = await readFile(file, 'utf8');
	assert.doesNotMatch(body, /workspace|snapshot|panel|terminal|root/iu);
});

test('a composition carrying workspace state is refused rather than persisted', async () => {
	const { DesktopWindowCompositionStore } = await loadModule(
		'electron/desktopWindowComposition.ts',
		'desktopWindowComposition.mjs',
	);
	const { directory } = await compiled;
	const store = new DesktopWindowCompositionStore(
		join(directory, 'rejected-composition.json'),
	);
	assert.throws(() =>
		store.write('local:one:primary', {
			version: 1,
			primaryProfileId: 'local:one',
			attached: [],
			tabOrder: [],
			workspaceSnapshot: { projects: [] },
		}),
	);
});

test('Desktop declares the connections host capability and keeps no bundle cache', async () => {
	const [main, session, hostState] = await Promise.all([
		readFile('electron/main.ts', 'utf8'),
		readFile('apps/terminay-desktop/src/main/localServerUiSession.ts', 'utf8'),
		readFile('apps/terminay-desktop/src/main/hostState.ts', 'utf8'),
	]);
	assert.match(main, /connections: 1,/u);
	assert.match(session, /connections: 1,/u);
	assert.match(main, /case 'connections\.attach':/u);
	assert.match(main, /case 'connections\.detach':/u);
	assert.match(main, /case 'connections\.composition\.write':/u);
	assert.match(main, /case 'connections\.list':/u);
	// Desktop runs its packaged bundle for every connection.
	assert.doesNotMatch(main, /prepareRemote|installRemoteArchive/u);
	assert.doesNotMatch(hostState, /readonly bundleCache/u);
});

test('two windows on one profile keep separate compositions', async () => {
	const { DesktopWindowCompositionStore, desktopWindowCompositionKey } =
		await loadModule(
			'electron/desktopWindowComposition.ts',
			'desktopWindowComposition.mjs',
		);
	const { directory } = await compiled;
	const file = join(directory, 'window-composition-two-windows.v1.json');
	const composition = (profileId) => ({
		version: 1,
		primaryProfileId: 'local:one',
		attached: [{ profileId }],
		tabOrder: [],
	});
	// Two Local windows share a profile and a view; without the window slot in
	// the key they would share one record and overwrite each other's attached
	// set and tab order.
	const first = desktopWindowCompositionKey('local:one', undefined, 0);
	const second = desktopWindowCompositionKey('local:one', undefined, 1);
	assert.notEqual(first, second);
	// The first window keys exactly as a single window always did, so records
	// written before the slot existed are still found.
	assert.equal(first, desktopWindowCompositionKey('local:one'));

	const store = new DesktopWindowCompositionStore(file);
	store.write(first, composition('remote:build'));
	store.write(second, composition('remote:vps'));
	const reopened = new DesktopWindowCompositionStore(file);
	assert.deepEqual(reopened.read(first).attached, [
		{ profileId: 'remote:build' },
	]);
	assert.deepEqual(reopened.read(second).attached, [
		{ profileId: 'remote:vps' },
	]);
});

test('an attached Local lane owns its own port slot in the authority', async () => {
	const main = await readFile(
		new URL('../electron/main.ts', import.meta.url),
		'utf8',
	);
	// The authority evicts an owner slot when it is claimed again. The window's
	// primary document endpoint claims the webContents id, so an attached lane
	// claiming the same id would silently close the connection it replaced.
	assert.match(main, /ownerId: `\$\{ownerId\}:\$\{connectionId\}`/u);
	const authority = await readFile(
		new URL('../electron/serverTerminalAuthority.ts', import.meta.url),
		'utf8',
	);
	assert.match(authority, /rendererConnectionsByOwner/u);
});

test('a remembered-set change is published to the window, and the primary is named', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'refresh.mjs',
	);
	let remembered = [
		{ id: 'local', isLocal: true, label: 'Local', serverId: 'server-local' },
		{ id: 'remote:a', isLocal: false, label: 'Old name' },
	];
	const published = [];
	const connections = new DesktopWindowConnections({
		primaryProfileId: 'local',
		primaryServerId: 'server-local',
		listProfiles: () => remembered,
		openLane: async () => {
			throw new Error('not opened in this test');
		},
		onChanged: (profiles) => published.push(profiles),
	});
	assert.equal(connections.primaryProfileId, 'local');
	remembered = [remembered[0], { ...remembered[1], label: 'New name' }];
	connections.refresh();
	assert.deepEqual(
		published.at(-1).map((profile) => profile.label),
		['Local', 'New name'],
	);
	remembered = [remembered[0]];
	connections.refresh();
	assert.deepEqual(
		published.at(-1).map((profile) => profile.id),
		['local'],
	);
});

test('forget removes the credential before the profile, and never touches Local or a window primary', async () => {
	const { forgetRememberedConnection } = await loadModule(
		'electron/forgetRememberedConnection.ts',
		'forget.mjs',
	);
	const run = async (overrides = {}) => {
		const steps = [];
		const profiles = new Map([
			['remote:a', { id: 'remote:a', origin: 'https://a.example' }],
			['remote:b', { id: 'remote:b', origin: 'https://b.example' }],
		]);
		const options = {
			profileId: 'remote:a',
			localProfileId: 'local',
			profiles,
			windows: [
				{
					primaryProfileId: 'local',
					detach: async (id) => void steps.push(`detach:${id}`),
				},
				{
					primaryProfileId: 'local',
					detach: async (id) => void steps.push(`detach:${id}`),
				},
			],
			removeCredential: async (origin) =>
				void steps.push(`credential:${origin}`),
			removeProfile: (id) => {
				steps.push(`profile:${id}`);
				profiles.delete(id);
			},
			...overrides,
		};
		return { steps, profiles, result: forgetRememberedConnection(options) };
	};

	// Every window lets go of it, then the credential, then the metadata.
	const forgotten = await run();
	assert.equal(await forgotten.result, true);
	assert.deepEqual(forgotten.steps, [
		'detach:remote:a',
		'detach:remote:a',
		'credential:https://a.example',
		'profile:remote:a',
	]);
	assert.deepEqual([...forgotten.profiles.keys()], ['remote:b']);

	// A credential that cannot be removed leaves the profile listed, so the
	// person can try again and no secret is orphaned.
	const failing = await run({
		removeCredential: async () => {
			throw new Error('disk refused');
		},
	});
	await assert.rejects(failing.result, /disk refused/u);
	assert.deepEqual([...failing.profiles.keys()], ['remote:a', 'remote:b']);
	assert.ok(!failing.steps.some((step) => step.startsWith('profile:')));

	// Local is not a remembered profile and is never forgotten.
	const local = await run({ profileId: 'local' });
	await assert.rejects(local.result, /Local cannot be forgotten/u);
	assert.deepEqual(local.steps, []);

	// A window that runs on this server is not pulled out from under itself.
	const primary = await run({
		windows: [
			{
				primaryProfileId: 'remote:a',
				detach: async () => {
					throw new Error('must not be asked');
				},
			},
		],
	});
	await assert.rejects(primary.result, /Switch that window to another server/u);
	assert.deepEqual([...primary.profiles.keys()], ['remote:a', 'remote:b']);

	// Forgetting something already gone is not an error and changes nothing.
	const gone = await run({ profileId: 'remote:missing' });
	assert.equal(await gone.result, false);
	assert.deepEqual(gone.steps, []);

	// Two profiles for one origin share one credential: it stays until the
	// last of them is forgotten.
	const shared = await run({
		profiles: new Map([
			['remote:a', { id: 'remote:a', origin: 'https://a.example' }],
			['remote:c', { id: 'remote:c', origin: 'https://a.example' }],
		]),
		removeProfile: () => undefined,
	});
	assert.equal(await shared.result, true);
	assert.ok(!shared.steps.some((step) => step.startsWith('credential:')));
});

// @covers account-sync: Synced servers appear on a signed-in device
test('a synced server is listed as one, with nothing but display metadata', async () => {
	const { DesktopWindowConnections } = await loadModule(
		'electron/desktopWindowConnections.ts',
		'desktopWindowConnections.mjs',
	);
	const { options, opened } = harness({
		listProfiles: () => [
			...PROFILES,
			{
				id: 'synced:abc',
				isLocal: false,
				label: 'Laptop',
				serverId: 'server-laptop',
				synced: true,
				invite: 'secret',
			},
		],
	});
	const listed = new DesktopWindowConnections(options).list();
	assert.deepEqual(listed.at(-1), {
		id: 'synced:abc',
		isLocal: false,
		label: 'Laptop',
		serverId: 'server-laptop',
		status: 'offline',
		attached: false,
		synced: true,
	});
	assert.equal('synced' in listed[1], false);
	assert.equal(opened.length, 0, 'listing opens nothing');
});
