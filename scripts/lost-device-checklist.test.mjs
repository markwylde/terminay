import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const require = createRequire(import.meta.url);
const directory = await mkdtemp(join(process.cwd(), '.lost-device-test-'));
const outfile = join(directory, 'lost-device.cjs');
await build({
	stdin: {
		contents: `
			export * from './src/shared/lostDevice/model';
			export { createServerAccess } from './src/shared/lostDevice/access';
			export { LostDevice, LostDeviceChecklist } from './src/shared/lostDevice/LostDeviceChecklist';
		`,
		loader: 'tsx',
		resolveDir: process.cwd(),
	},
	outfile,
	bundle: true,
	format: 'cjs',
	platform: 'node',
	external: ['react', 'react-dom'],
	loader: { '.css': 'empty' },
	logLevel: 'silent',
});
const lost = require(outfile);
test.after(() => rm(directory, { force: true, recursive: true }));

const paired = (deviceId, more = {}) => ({
	deviceId,
	name: 'Laptop',
	addedAt: '2026-01-01T00:00:00.000Z',
	lastSeenAt: null,
	...more,
});

/** Servers that trust what they are told they trust, and can be switched off. */
function fleet(servers) {
	const sent = [];
	const open = new Set();
	const access = {
		async open({ id }) {
			const server = servers[id];
			if (server.down) throw new Error('Could not connect.');
			if (server.refuses) throw Object.assign(new Error('no'), server.refuses);
			open.add(id);
			const status = () => ({
				pairedDevices: server.devices,
				joinedDevices: server.joined ?? [],
			});
			return {
				status: async () => status(),
				revokeDevice: async (deviceId) => {
					sent.push([id, deviceId]);
					if (server.failsRevoke) throw server.failsRevoke;
					server.devices = server.devices.filter(
						(d) => d.deviceId !== deviceId,
					);
					return status();
				},
				close: async () => void open.delete(id),
			};
		},
		abandon: () => undefined,
	};
	return { access, sent, open };
}

const known = (id, more = {}) => ({
	id,
	label: id,
	current: false,
	local: false,
	synced: false,
	...more,
});

// @covers lost-device-response: Each known server lists its own trusted devices
test('the window’s server comes first and is listed once', () => {
	const servers = lost.knownServers(
		[
			{ id: 'remote:b', label: 'Build box', serverId: 'b' },
			{ id: 'local:a', label: 'Local', serverId: 'a', isLocal: true },
			{ id: 'synced:c', label: 'Loft', synced: true },
		],
		{ profileId: 'primary', label: 'This server', serverId: 'b' },
	);
	assert.deepEqual(
		servers.map(({ id, label, current, synced }) => [
			id,
			label,
			current,
			synced,
		]),
		[
			['primary', 'Build box', true, false],
			['local:a', 'Local', false, false],
			['synced:c', 'Loft', false, true],
		],
	);
});

// @covers lost-device-response: Each known server lists its own trusted devices
test('two servers each list their own devices, newest first, with duplicate names kept apart', async () => {
	const { access, open } = fleet({
		a: {
			devices: [
				paired('device-old111'),
				paired('device-new222', {
					addedAt: '2026-02-01T00:00:00.000Z',
					thisDevice: true,
				}),
			],
			joined: [{ deviceId: 'device-old111' }],
		},
		b: { devices: [paired('device-other3')] },
	});
	const a = await lost.readServer(access, known('a'));
	const b = await lost.readServer(access, known('b'));
	assert.deepEqual(
		a.devices.map((d) => [
			d.name,
			lost.shortDeviceId(d.deviceId),
			d.joined,
			d.thisDevice,
		]),
		[
			['Laptop', 'new222', false, true],
			['Laptop', 'old111', true, false],
		],
	);
	assert.deepEqual(
		b.devices.map((d) => d.deviceId),
		['device-other3'],
	);
	assert.equal(open.size, 0, 'no lane is left open');
});

// @covers lost-device-response: Each known server lists its own trusted devices
test('a server only in the account is never opened', async () => {
	let opened = 0;
	const reading = await lost.readServer(
		{ open: async () => void opened++, abandon: () => undefined },
		known('c', { synced: true }),
	);
	assert.deepEqual(reading, { state: 'unavailable', reason: 'synced' });
	assert.equal(opened, 0);
});

// @covers lost-device-response: Revocation is one device on one server
test('revoking changes the one device on the one server', async () => {
	const servers = {
		a: { devices: [paired('lost'), paired('mine')] },
		b: { devices: [paired('lost')] },
	};
	const { access, sent } = fleet(servers);
	const outcome = await lost.revokeOnServer(access, known('a'), 'lost');
	assert.equal(outcome.state, 'revoked');
	assert.deepEqual(
		outcome.devices.map((d) => d.deviceId),
		['mine'],
	);
	assert.deepEqual(sent, [['a', 'lost']]);
	assert.equal(servers.b.devices.length, 1);
});

// @covers lost-device-response: Outcomes are per server and truthful
test('an offline server, a refusing one and a failing one each say so, beside one that succeeds', async () => {
	const failure = (code) =>
		Object.assign(new Error('refused'), { cause: { code, message: 'x' } });
	const servers = {
		ok: { devices: [paired('lost')] },
		off: { devices: [paired('lost')], down: true },
		denied: { devices: [paired('lost')], failsRevoke: failure('forbidden') },
		removed: {
			devices: [],
			refuses: { message: 'This device must be paired again.' },
		},
		broken: { devices: [paired('lost')], failsRevoke: failure('internal') },
		cut: {
			devices: [paired('lost')],
			failsRevoke: failure('unknown_command_outcome'),
		},
		old: { devices: [paired('lost')], failsRevoke: failure('unsupported') },
		full: {
			devices: [],
			refuses: {
				message:
					'This device already has as many windows connected to this server as it allows.',
			},
		},
		// What Desktop's two lanes say: Electron IPC keeps only the message.
		hosted: {
			devices: [],
			refuses: {
				message:
					"Error invoking remote method 'x': Error: The server revoked this paired device.",
			},
		},
		direct: {
			devices: [],
			refuses: { message: 'Desktop reconnect was denied by the server.' },
		},
	};
	const { access, open } = fleet(servers);
	const outcomes = {};
	for (const id of Object.keys(servers))
		outcomes[id] = (await lost.revokeOnServer(access, known(id), 'lost')).state;
	assert.deepEqual(outcomes, {
		ok: 'revoked',
		off: 'offline',
		denied: 'permission-denied',
		removed: 'permission-denied',
		broken: 'failed',
		cut: 'offline',
		old: 'unavailable',
		full: 'unavailable',
		hosted: 'permission-denied',
		direct: 'permission-denied',
	});
	assert.equal(open.size, 0);
});

// @covers lost-device-response: Outcomes are per server and truthful
test('a retry reaches a server that came back, and sends the revocation again', async () => {
	const servers = { a: { devices: [paired('lost')], down: true } };
	const { access, sent } = fleet(servers);
	assert.equal((await lost.readServer(access, known('a'))).state, 'offline');
	assert.equal(
		(await lost.revokeOnServer(access, known('a'), 'lost')).state,
		'offline',
	);
	servers.a.down = false;
	assert.equal(
		(await lost.revokeOnServer(access, known('a'), 'lost')).state,
		'revoked',
	);
	// Already off the list, and still sent: an unsaved revocation needs it.
	assert.equal(
		(await lost.revokeOnServer(access, known('a'), 'lost')).state,
		'revoked',
	);
	assert.equal(sent.length, 2);
});

// @covers lost-device-response: Outcomes are per server and truthful
test('a server that still lists the device has not revoked it', async () => {
	const status = { pairedDevices: [paired('lost')], joinedDevices: [] };
	const outcome = await lost.revokeOnServer(
		{
			open: async () => ({
				revokeDevice: async () => status,
				close: async () => {},
			}),
			abandon: () => undefined,
		},
		known('a'),
		'lost',
	);
	assert.equal(outcome.state, 'failed');
});

// @covers lost-device-response: Outcomes are per server and truthful
test('a server that never answers is given up on and let go of', async () => {
	const abandoned = [];
	const reading = await lost.readServer(
		{
			open: () => new Promise(() => {}),
			abandon: (server) => abandoned.push(server.id),
		},
		known('a'),
		20,
	);
	assert.equal(reading.state, 'offline');
	assert.deepEqual(abandoned, ['a']);
});

// @covers lost-device-response: Each known server lists its own trusted devices
test('a held client is used as it is, and another server only over a lane the host lends', async () => {
	const lane = [];
	const access = lost.createServerAccess({
		heldClient: (id) =>
			id === 'held' ? { query: async () => ({ result: 'held' }) } : undefined,
		lane: {
			open: async (id) => {
				lane.push(['open', id]);
				return {};
			},
			close: async (id) => void lane.push(['close', id]),
		},
		createClient: () => ({
			connect: async () => {
				throw new Error('refused');
			},
			close: async () => undefined,
		}),
	});
	assert.equal(await (await access.open(known('held'))).status(), 'held');
	await assert.rejects(access.open(known('far')), /refused/u);
	assert.deepEqual(lane, [
		['open', 'far'],
		['close', 'far'],
	]);
	await assert.rejects(
		access.open(known('gone', { current: true })),
		/not connected/u,
	);
	const without = lost.createServerAccess({ heldClient: () => undefined });
	assert.deepEqual(await lost.readServer(without, known('far')), {
		state: 'unavailable',
		reason: 'no-lane',
	});
});

const checklist = () =>
	renderToStaticMarkup(
		React.createElement(lost.LostDeviceChecklist, {
			access: { open: () => new Promise(() => {}), abandon: () => undefined },
			openSessions: () => undefined,
			servers: [],
		}),
	);

// @covers lost-device-response: A lost device has a guided checklist
test('the checklist separates the three kinds of action and says what stays reachable', () => {
	const markup = checklist();
	for (const title of [
		'End its account session',
		'Revoke its server access',
		'Stop new devices joining',
		'Sign out on this computer',
		'Forget a server on this computer',
		'Delete account data',
		'Revoke it on a server',
	])
		assert.ok(markup.includes(title), title);
	assert.match(markup, /before you forget any server/u);
	assert.match(
		markup,
		/even if the lost device is offline now.*A server that is offline is not changed/u,
	);
	assert.match(markup, /only after your account is secured/u);
	assert.match(markup, /cannot say any other is safe/u);
	const entry = renderToStaticMarkup(React.createElement(lost.LostDevice));
	assert.match(entry, /Lost a device\?/u);
	assert.match(entry, /aria-expanded="false"/u);
});

// @covers lost-device-response: Account sessions are ended at Puzed and never claimed
test('sessions are ended at Puzed, and never said to have ended', () => {
	assert.equal(lost.PUZED_SESSIONS_URL, 'https://auth.puzed.com/security');
	assert.match(checklist(), /cannot confirm that one ended/u);
});

// @covers lost-device-response: Each known server lists its own trusted devices
test('no more than four servers are spoken to at once, and all are read', async () => {
	let open = 0;
	let most = 0;
	const access = {
		open: async () => {
			most = Math.max(most, ++open);
			await new Promise((resolve) => setTimeout(resolve, 5));
			return {
				status: async () => ({ pairedDevices: [], joinedDevices: [] }),
				close: async () => void open--,
			};
		},
		abandon: () => undefined,
	};
	const readings = await Promise.all(
		Array.from({ length: 11 }, (_, index) =>
			lost.readServer(access, known(`s${index}`)),
		),
	);
	assert.equal(most, 4);
	assert.ok(readings.every((reading) => reading.state === 'read'));
});

// @covers lost-device-response: Each known server lists its own trusted devices
test('an older server with no joins is still listed', () => {
	assert.deepEqual(
		lost
			.listedDevices({ pairedDevices: [paired('lost')] })
			.map((device) => [device.deviceId, device.joined]),
		[['lost', false]],
	);
});

// @covers lost-device-response: A lost device has a guided checklist
test('another saved route to the window’s server is not listed again', () => {
	const servers = lost.knownServers(
		[
			{ id: 'remote:first', label: 'By address', serverId: 'b' },
			{ id: 'remote:second', label: 'By name', serverId: 'b' },
		],
		{ profileId: 'remote:second', label: 'This server', serverId: 'b' },
	);
	assert.deepEqual(
		servers.map(({ id, label }) => [id, label]),
		[['remote:second', 'By name']],
	);
});

// @covers lost-device-response: Outcomes are per server and truthful
test('a full server says to close a window', async () => {
	const { access } = fleet({
		full: {
			devices: [],
			refuses: {
				message:
					'This device already has as many windows connected to this server as it allows.',
			},
		},
	});
	assert.deepEqual(await lost.readServer(access, known('full')), {
		state: 'unavailable',
		reason: 'window-limit',
	});
});

// @covers lost-device-response: Revocation is one device on one server
test('a second operation on a server waits for the first, so neither cuts the other off', async () => {
	const order = [];
	const access = {
		open: async () => {
			order.push('open');
			const say = async () => {
				await new Promise((resolve) => setTimeout(resolve, 5));
				return { pairedDevices: [], joinedDevices: [] };
			};
			return {
				status: say,
				revokeDevice: say,
				close: async () => void order.push('close'),
			};
		},
		abandon: () => undefined,
	};
	await Promise.all([
		lost.revokeOnServer(access, known('same'), 'lost'),
		lost.readServer(access, known('same')),
	]);
	assert.deepEqual(order, ['open', 'close', 'open', 'close']);
});

// @covers lost-device-response: Outcomes are per server and truthful
test('a connection that ends before the command leaves is offline, not an old server', () => {
	const notSent = Object.assign(new Error('request was not sent'), {
		name: 'RequestNotSentError',
		code: 'unavailable',
	});
	assert.equal(lost.classifyFailure(notSent), 'offline');
});

// @covers lost-device-response: Revocation is one device on one server
test('a revocation does not wait behind servers that are not answering', async () => {
	const hung = new Promise(() => {});
	const access = {
		open: async () => ({
			status: () => hung,
			revokeDevice: async () => ({ pairedDevices: [], joinedDevices: [] }),
			close: async () => undefined,
		}),
		abandon: () => undefined,
	};
	const reads = [1, 2, 3, 4].map((n) =>
		lost.readServer(access, known(`hung${n}`), 200),
	);
	const revoked = await lost.revokeOnServer(access, known('up'), 'lost', 50);
	assert.equal(revoked.state, 'revoked');
	await Promise.all(reads);
});
