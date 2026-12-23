import assert from 'node:assert/strict';
import { constants, sign } from 'node:crypto';
import test from 'node:test';
import { MAX_CONCURRENT_HANDSHAKES } from '../dist/remote/hostedPairingHost.js';
import { MAX_LIVE_WINDOWS_PER_DEVICE } from '../dist/remote/hostedPeerLifecycle.js';
import {
	MAX_SUMMARY_PEERS,
	SUMMARY_IDLE_MS,
	SUMMARY_LINGER_MS,
	SummaryPeerRegistry,
} from '../dist/remote/summaryPeers.js';
import {
	deviceJoin,
	deviceKey,
	lastReply,
	startHost,
	until,
} from './fixtures/hosted-pairing-fakes.mjs';

const SUMMARY = {
	v: 1,
	cpu: 5,
	memory: null,
	disk: null,
	projects: 1,
	busyTerminals: 0,
	workflows: { active: 0, shown: [] },
	bots: { running: 0, shown: [] },
};
let nonce = 0;

function enrolled(context, deviceName = 'Phone') {
	const key = deviceKey();
	const { deviceId } = context.exposure.devices.enroll({
		deviceName,
		publicKeyPem: key.publicKey,
	});
	return { deviceId, privateKey: key.privateKey };
}

/** Join as `device`, prove its key, and hold what its page would hold. */
async function join(context, device) {
	const { relay, state } = context;
	await until(state, () => state.deviceHost);
	const count = state.peers.length;
	relay.sendDevice(deviceJoin(device, device.privateKey, ++nonce));
	const peer = await until(state, () => state.peers[count]);
	const api = await until(state, () => peer.channels.get('api'));
	const control = await until(state, () => peer.channels.get('control'));
	let id = 0;
	const ask = async (pathname, body = {}) => {
		const request = `r${++id}`;
		api.receive(
			JSON.stringify({ body, id: request, pathname, type: 'api-request' }),
		);
		return until(state, () =>
			api.sent
				.map((frame) => JSON.parse(frame))
				.find((message) => message.id === request),
		);
	};
	const ticket = async () => {
		const { body } = await ask('/api/devices/challenge', {
			deviceId: device.deviceId,
		});
		const verified = await ask('/api/devices/verify', {
			challengeId: body.challengeId,
			deviceId: device.deviceId,
			deviceSignature: sign('sha256', Buffer.from(body.signingInput), {
				key: device.privateKey,
				padding: constants.RSA_PKCS1_PSS_PADDING,
				saltLength: 32,
			}).toString('base64url'),
		});
		assert.equal(verified.ok, true, verified.error);
		return verified.body.ticket;
	};
	const authenticate = async (value, name, windowId) => {
		control.receive(
			JSON.stringify({ id: name, ticket: value, type: 'application-auth', windowId }),
		);
		return until(state, () => lastReply(control, name));
	};
	return { api, ask, authenticate, control, peer, ticket };
}

function summaryHost(t, overrides = {}) {
	const connected = [];
	const disconnected = [];
	return startHost(t, {
		readSummary: async () => SUMMARY,
		onPeerConnected: (peer) => connected.push(peer),
		onPeerDisconnected: (id) => disconnected.push(id),
		...overrides,
	}).then((context) => ({ ...context, connected, disconnected }));
}

// @covers server-summaries: A paired device can ask for a summary
test('a paired device reads a summary, and again without another ticket', async (t) => {
	const context = await summaryHost(t);
	const page = await join(context, enrolled(context));
	const first = await page.ask('/api/summary', {
		ticket: await page.ticket(),
		version: 1,
	});
	assert.deepEqual(first.body, SUMMARY);
	const again = await page.ask('/api/summary', { version: 1 });
	assert.deepEqual(again.body, SUMMARY);
	for (const [label, channel] of page.peer.channels)
		if (label !== 'api')
			assert.deepEqual(channel.sent, [], `${label} carries nothing`);
	assert.equal(context.accepted.length, 0);
	assert.deepEqual(context.connected, [], 'no automation hears of a device connecting');
});

// @covers server-summaries: A paired device can ask for a summary
test('no ticket, a spent one, another peer’s, or another version reads nothing', async (t) => {
	const context = await summaryHost(t, {
		readSummary: () => assert.fail('nothing is read'),
	});
	const phone = await join(context, enrolled(context));
	const laptop = await join(context, enrolled(context, 'Laptop'));
	for (const version of [undefined, 2, '1'])
		assert.match(
			(await phone.ask('/api/summary', { version })).error,
			/version is not supported/u,
		);
	assert.equal((await phone.ask('/api/summary', { version: 1 })).ok, false);
	const ticket = await laptop.ticket();
	assert.equal((await phone.ask('/api/summary', { ticket, version: 1 })).ok, false);
	assert.equal((await laptop.ask('/api/summary', { ticket, version: 1 })).ok, false);
});

// @covers server-summaries: A paired device can ask for a summary
test('one request is answered at a time, and a failed read says no more than that', async (t) => {
	let settle;
	const context = await summaryHost(t, {
		readSummary: () =>
			new Promise((resolve, reject) => {
				settle = { resolve, reject };
				context.state.changed();
			}),
	});
	const page = await join(context, enrolled(context));
	const first = page.ask('/api/summary', { ticket: await page.ticket(), version: 1 });
	await until(context.state, () => settle);
	assert.match(
		(await page.ask('/api/summary', { version: 1 })).error,
		/already being answered/u,
	);
	settle.reject(new Error('/home/me/secret'));
	assert.equal((await first).error, 'This server could not read its summary.');
});

// @covers server-summaries: A paired device can ask for a summary
test('a device removed while its summary is read is not sent it', async (t) => {
	let resolve;
	const context = await summaryHost(t, {
		readSummary: () =>
			new Promise((settle) => {
				resolve = settle;
				context.state.changed();
			}),
	});
	const device = enrolled(context);
	const page = await join(context, device);
	const answer = page.ask('/api/summary', { ticket: await page.ticket(), version: 1 });
	await until(context.state, () => resolve);
	// As a new server identity does it: marked first, and closed a moment later.
	context.exposure.devices.revokeDevice(device.deviceId);
	resolve(SUMMARY);
	const { body, ok } = await answer;
	assert.equal(ok, false);
	assert.equal(body, undefined);
	assert.equal((await page.ask('/api/summary', { version: 1 })).ok, false);
});

// @covers server-summaries: A paired device can ask for a summary
test('a removed device’s ticket reads nothing, and a server without summaries says Not found', async (t) => {
	const context = await summaryHost(t, { readSummary: () => assert.fail('nothing is read') });
	const device = enrolled(context);
	const page = await join(context, device);
	const ticket = await page.ticket();
	context.exposure.devices.revokeDevice(device.deviceId);
	assert.equal((await page.ask('/api/summary', { ticket, version: 1 })).ok, false);

	const older = await summaryHost(t, { readSummary: undefined });
	const other = await join(older, enrolled(older));
	assert.equal(
		(await other.ask('/api/summary', { ticket: await other.ticket(), version: 1 })).error,
		'Not found',
	);
});

// @covers server-summaries: A summary connection can do nothing else
test('a summary peer is refused a workspace and every other request', async (t) => {
	const context = await summaryHost(t);
	const page = await join(context, enrolled(context));
	const [first, second] = [await page.ticket(), await page.ticket()];
	assert.equal((await page.ask('/api/summary', { ticket: first, version: 1 })).ok, true);
	assert.equal((await page.authenticate(second, 'auth-1')).ok, false);
	assert.equal(context.accepted.length, 0);
	for (const path of ['/api/invites/start', '/api/host-context', '/api/devices/challenge'])
		assert.match((await page.ask(path)).error, /only read summaries/u, path);
	assert.throws(() => context.exposure.consumeConnectionTicket(second), 'the ticket is spent');
});

// @covers server-summaries: A summary connection can do nothing else
test('sent together, the first request decides what the peer is', async (t) => {
	const context = await summaryHost(t);
	for (const summaryFirst of [true, false]) {
		const page = await join(context, enrolled(context));
		const [one, two] = [await page.ticket(), await page.ticket()];
		const send = {
			summary: () => page.ask('/api/summary', { ticket: one, version: 1 }),
			workspace: () => page.authenticate(two, 'auth'),
		};
		const order = summaryFirst ? ['summary', 'workspace'] : ['workspace', 'summary'];
		const answers = Object.fromEntries(
			await Promise.all(
				order.map((name) => [name, send[name]()]).map(async ([n, p]) => [n, (await p).ok]),
			),
		);
		assert.deepEqual(answers, { summary: summaryFirst, workspace: !summaryFirst });
	}
	await until(context.state, () => context.accepted.length === 1);
	assert.equal(context.accepted[0].closed, false);
});

// @covers server-summaries: A summary connection is not a connected device
test('a summary leaves the device’s open window alone and announces nothing', async (t) => {
	const context = await summaryHost(t);
	const device = enrolled(context);
	const window = await join(context, device);
	await window.authenticate(await window.ticket(), 'auth-1');
	await until(context.state, () => context.connected.length === 1);

	const page = await join(context, device);
	assert.equal(
		(await page.ask('/api/summary', { ticket: await page.ticket(), version: 1 })).ok,
		true,
	);
	assert.equal(context.accepted[0].closed, false);
	assert.equal(window.peer.closed, undefined);
	assert.equal(context.connected.length, 1);
	assert.deepEqual(context.disconnected, []);
	assert.equal(await context.host.closeDevice(device.deviceId), 1, 'only the window counts');
});

// @covers server-summaries: A summary connection is not a connected device
test('a device at its window limit still reads a summary', async (t) => {
	const context = await summaryHost(t);
	const device = enrolled(context);
	for (let index = 0; index < MAX_LIVE_WINDOWS_PER_DEVICE; index += 1) {
		const window = await join(context, device);
		const { ok } = await window.authenticate(await window.ticket(), 'auth', `window-${index}-0123456789abcdef`);
		assert.equal(ok, true);
	}
	const extra = await join(context, device);
	assert.equal((await extra.authenticate(await extra.ticket(), 'auth', 'window-extra-0123456789abcdef')).ok, false);
	const page = await join(context, device);
	assert.equal((await page.ask('/api/summary', { ticket: await page.ticket(), version: 1 })).ok, true);
	assert.equal(context.accepted.every(({ closed }) => !closed), true);
});

// @covers server-summaries: Summary connections are bounded
test('summary peers hold no handshake slot', async (t) => {
	const context = await summaryHost(t);
	for (let index = 0; index < MAX_CONCURRENT_HANDSHAKES; index += 1) {
		const page = await join(context, enrolled(context));
		await page.ask('/api/summary', { ticket: await page.ticket(), version: 1 });
	}
	const late = await join(context, enrolled(context));
	assert.equal((await late.authenticate(await late.ticket(), 'auth')).ok, true);
});

// @covers server-summaries: Summary connections are bounded
test('revoking a device and stopping the host close its summary peers', async (t) => {
	const context = await summaryHost(t);
	const [phone, laptop] = [enrolled(context), enrolled(context, 'Laptop')];
	const pages = [await join(context, phone), await join(context, laptop)];
	for (const page of pages)
		await page.ask('/api/summary', { ticket: await page.ticket(), version: 1 });
	await context.exposure.revokeDevice(phone.deviceId);
	await until(context.state, () => pages[0].peer.closed);
	assert.equal(pages[1].peer.closed, undefined);
	await context.host.close();
	assert.equal(pages[1].peer.closed, true);
});

// @covers server-summaries: Summary connections are bounded
test('a server on pinned ports closes a summary peer once it has answered', async (t) => {
	const context = await summaryHost(t, { icePortRange: { firstPort: 40_000, span: 4 } });
	const page = await join(context, enrolled(context));
	const answer = await page.ask('/api/summary', { ticket: await page.ticket(), version: 1 });
	assert.deepEqual(answer.body, SUMMARY);
	// Asking again does not keep the port.
	assert.equal((await page.ask('/api/summary', { version: 1 })).ok, false);
	await until(context.state, () => page.peer.closed);
});

// @covers server-summaries: Summary connections are bounded
test('two hosts of one server share its summary peers, and each closes only its own', async (t) => {
	const summaryPeers = new SummaryPeerRegistry();
	const hosted = await summaryHost(t, { summaryPeers });
	const direct = await summaryHost(t, { summaryPeers });
	const read = async (context, device) => {
		const page = await join(context, device);
		const answer = await page.ask('/api/summary', { ticket: await page.ticket(), version: 1 });
		return { ...page, answer };
	};
	const [here, there] = [await read(hosted, enrolled(hosted)), await read(direct, enrolled(direct))];
	assert.equal(summaryPeers.size, 2);
	// The same device through the other host takes the place of its first peer.
	summaryPeers.admit('laptop', () => {});
	const ended = [];
	summaryPeers.admit('phone', (reason) => ended.push(reason));
	summaryPeers.admit('phone', () => {});
	assert.deepEqual(ended, ['summary-replaced']);
	for (let index = summaryPeers.size; index < MAX_SUMMARY_PEERS; index += 1)
		summaryPeers.admit(`other-${index}`, () => {});
	const refused = await read(direct, enrolled(direct));
	assert.match(refused.answer.error, /as many devices as it can/u);
	assert.equal((await refused.authenticate(await refused.ticket().catch(() => 'none'), 'auth')).ok, false);
	await until(direct.state, () => refused.peer.closed);

	await hosted.host.close();
	assert.equal(here.peer.closed, true);
	assert.equal(there.peer.closed, undefined);
	assert.equal((await there.ask('/api/summary', { version: 1 })).ok, true);
});

// @covers server-summaries: Summary connections are bounded
test('a peer that will not close does not keep the others open', async (t) => {
	const context = await summaryHost(t);
	const pages = [];
	for (let index = 0; index < 2; index += 1) {
		const page = await join(context, enrolled(context));
		await page.ask('/api/summary', { ticket: await page.ticket(), version: 1 });
		pages.push(page);
	}
	pages[0].peer.close = () => {
		throw new Error('stuck');
	};
	await context.host.close();
	assert.equal(pages[1].peer.closed, true);
});

// @covers server-summaries: Summary connections are bounded
test('the registry replaces, limits and times out', (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] });
	const peers = new SummaryPeerRegistry();
	const ended = [];
	const admit = (id) => peers.admit(id, (reason) => ended.push([id, reason]));
	const first = admit('device-0');
	admit('device-0');
	assert.deepEqual(ended.splice(0), [['device-0', 'summary-replaced']]);
	assert.equal(first.live, false);
	const holds = [];
	for (let index = 1; index < MAX_SUMMARY_PEERS; index += 1)
		holds.push(admit(`device-${index}`));
	assert.equal(admit('one-too-many'), undefined);
	assert.equal(peers.size, MAX_SUMMARY_PEERS);
	assert.deepEqual(ended, []);

	const [idle, asking, last] = holds;
	idle.answered(false);
	asking.answered(false);
	last.answered(true);
	t.mock.timers.tick(SUMMARY_LINGER_MS);
	assert.deepEqual(ended.splice(0), [['device-3', 'summary-answered']]);
	asking.asked();
	t.mock.timers.tick(SUMMARY_IDLE_MS);
	assert.deepEqual(ended.splice(0), [['device-1', 'summary-idle']]);
	assert.equal(asking.live, true);
});
