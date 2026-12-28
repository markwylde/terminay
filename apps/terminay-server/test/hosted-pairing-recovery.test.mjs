import assert from 'node:assert/strict';
import { constants, sign } from 'node:crypto';
import test from 'node:test';
import { MAX_LIVE_WINDOWS_PER_DEVICE } from '../dist/remote/hostedPeerLifecycle.js';
import {
	deviceJoin,
	deviceKey,
	lastReply,
	startHost,
	until,
} from './fixtures/hosted-pairing-fakes.mjs';

/**
 * A hosted server takes a client back after an outage without being restarted
 * (issue #1689).
 */

const count = (state, type) =>
	state.registrations.filter((entry) => entry.type === type).length;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** `until`, but failing with what never happened instead of hanging. */
async function within(state, ms, what, predicate) {
	let timer;
	try {
		return await Promise.race([
			until(state, predicate),
			new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error(`never: ${what}`)), ms);
			}),
		]);
	} finally {
		clearTimeout(timer);
	}
}

// @covers remote-access: Exposure is explicit and administrator-controlled
test('a server starting while signaling is unreachable stays up and registers', async (t) => {
	const context = await startHost(
		t,
		{ retryInitialRegistration: true, signalingRetryMs: 100 },
		{ listenLater: true },
	);
	assert.equal(context.state.registrations.length, 0);
	await context.relay.listen();
	await within(context.state, 5_000, 'both rooms registered', () =>
		Boolean(
			count(context.state, 'host-ready') &&
				count(context.state, 'device-host-ready'),
		),
	);
});

// @covers remote-access: Hosted signaling recovers without a restart
test('a re-registration the relay never answers is given up and tried again', async (t) => {
	const { state } = await startHost(t, {
		signalingRegisterTimeoutMs: 200,
		signalingRetryMs: 100,
	});
	state.relay = 'silent';
	state.deviceHost.terminate();
	await within(
		state,
		2_000,
		'the reconnect host re-registered',
		() => count(state, 'device-host-ready') === 2,
	);
	await within(
		state,
		3_000,
		'the unanswered registration was retried',
		() => count(state, 'device-host-ready') >= 3,
	);
});

// @covers remote-access: Hosted signaling recovers without a restart
test('a signaling socket whose path has died is replaced', async (t) => {
	const { state } = await startHost(
		t,
		{ signalingSilenceMs: 200, signalingRetryMs: 100 },
		{ pingOnce: true },
	);
	await within(state, 3_000, 'both rooms re-registered', () =>
		Boolean(
			count(state, 'device-host-ready') >= 2 && count(state, 'host-ready') >= 2,
		),
	);
});

// @covers remote-access: Hosted signaling recovers without a restart
test('repeated failures leave one retry loop, which stops once registered', async (t) => {
	const { host, state } = await startHost(t, { signalingRetryMs: 100 });
	state.relay = 'reject';
	await assert.rejects(host.mintPairing());
	await assert.rejects(host.mintPairing());
	state.relay = 'ok';
	const before = count(state, 'host-ready');
	// The server's own retry, whatever delay it uses.
	await within(
		state,
		10_000,
		'a recovery registration',
		() => count(state, 'host-ready') > before,
	);
	// Longer than two default retry delays, so a second loop would fire too.
	await pause(4_500);
	assert.equal(
		count(state, 'host-ready') - before,
		1,
		'a leftover retry tore down the registration that had succeeded',
	);
});

/** An enrolled device opening `window` through the reconnect host. */
async function openWindow(context, device, key, nonce, window) {
	const { state } = context;
	const offers = () =>
		state.hostSignals.filter((message) => message.type === 'device-offer')
			.length;
	const offered = offers();
	context.relay.sendDevice(deviceJoin(device, key.privateKey, nonce));
	// A client authenticates only over a connection it was offered.
	await within(state, 2_000, 'an offer', () => offers() > offered);
	const peer = state.peers.at(-1);
	const api = await within(state, 2_000, 'the api lane', () =>
		peer.channels.get('api'),
	);
	const reply = async (id, pathname, body) => {
		api.receive(JSON.stringify({ body, id, pathname, type: 'api-request' }));
		return within(state, 2_000, `${pathname} answered`, () =>
			api.sent.map((frame) => JSON.parse(frame)).find((m) => m.id === id),
		);
	};
	const challenge = await reply('challenge', '/api/devices/challenge', {
		deviceId: device.deviceId,
	});
	const verified = await reply('verify', '/api/devices/verify', {
		challengeId: challenge.body.challengeId,
		deviceId: device.deviceId,
		deviceSignature: sign('sha256', Buffer.from(challenge.body.signingInput), {
			key: key.privateKey,
			padding: constants.RSA_PKCS1_PSS_PADDING,
			saltLength: 32,
		}).toString('base64url'),
	});
	assert.equal(typeof verified.body.ticket, 'string', verified.error);
	const control = peer.channels.get('control');
	control.receive(
		JSON.stringify({
			id: 'auth',
			ticket: verified.body.ticket,
			type: 'application-auth',
			windowId: window,
		}),
	);
	const answer = await within(state, 2_000, 'application auth', () =>
		lastReply(control, 'auth'),
	);
	return { answer, peer };
}

// @covers remote-access: Explicit generation liveness signals
test('a connection the server timed out releases its peer for a fresh client', async (t) => {
	const disconnected = [];
	const context = await startHost(t, {
		iceRecoveryGraceMs: 50,
		onPeerDisconnected: (id) => disconnected.push(id),
	});
	const key = deviceKey();
	const device = context.exposure.devices.enroll({
		deviceName: 'Phone',
		publicKeyPem: key.publicKey,
	});
	const peers = [];
	for (let index = 0; index < MAX_LIVE_WINDOWS_PER_DEVICE; index += 1) {
		const { answer, peer } = await openWindow(
			context,
			device,
			key,
			index + 1,
			`window-${index}`,
		);
		assert.equal(answer.ok, true);
		await within(
			context.state,
			2_000,
			'accepted',
			() => context.accepted.length === index + 1,
		);
		peers.push(peer);
	}
	// The path dies as it did in the incident: the peer still says connected,
	// ICE says disconnected, no lane reports closed, and the server's heartbeat
	// ends each connection.
	for (const peer of peers) peer.iceConnectionState = 'disconnected';
	for (const connection of context.accepted) connection.timeOut();

	await within(context.state, 3_000, 'the timed-out peers closed', () =>
		peers.every((peer) => peer.closed),
	);
	assert.equal(disconnected.length, MAX_LIVE_WINDOWS_PER_DEVICE);
	const fresh = await openWindow(context, device, key, 100, 'window-fresh');
	assert.equal(fresh.answer.ok, true, fresh.answer.error);
});

test('a refused startup registration still fails exposure', async (t) => {
	await assert.rejects(
		startHost(t, { retryInitialRegistration: true }, { refuse: true }),
		/Unavailable/u,
	);
});

// @covers remote-access: Hosted signaling recovers without a restart
test('the reconnect host keeps one retry loop with a failure class', async (t) => {
	const diagnostics = [];
	let changed = () => {};
	const { state } = await startHost(t, {
		onDiagnostic: (event) => {
			diagnostics.push(event);
			changed();
		},
		signalingRetryMs: 100,
	});
	changed = state.changed;
	state.relay = 'reject';
	state.deviceHost.terminate();
	await within(
		state,
		3_000,
		'two refused attempts',
		() => count(state, 'device-host-ready') >= 3,
	);
	state.relay = 'ok';
	const registered = () =>
		diagnostics.filter(
			(event) => event.type === 'registered' && event.scope === 'device',
		).length;
	await within(state, 3_000, 'registered again', () => registered() === 2);
	const settled = count(state, 'device-host-ready');
	await pause(600);
	assert.equal(count(state, 'device-host-ready'), settled);
	const failure = diagnostics.find((event) => event.type === 'failed');
	assert.equal(failure.reasonClass, 'refused');
	assert.doesNotMatch(JSON.stringify(failure), /Unavailable/u);
});

// @covers remote-access: Hosted signaling recovers without a restart
test('stopping exposure during an outage ends the retries', async (t) => {
	const { host, state } = await startHost(t, { signalingRetryMs: 100 });
	state.relay = 'reject';
	state.deviceHost.terminate();
	await within(
		state,
		2_000,
		'a refused attempt',
		() => count(state, 'device-host-ready') >= 2,
	);
	await host.close();
	const stopped = count(state, 'device-host-ready');
	await pause(600);
	assert.equal(count(state, 'device-host-ready'), stopped);
});

// @covers remote-access: Hosted signaling recovers without a restart
test('a live peer stays connected through a signaling outage', async (t) => {
	const context = await startHost(t, { signalingRetryMs: 100 });
	const { exposure, state } = context;
	const key = deviceKey();
	const device = exposure.devices.enroll({
		deviceName: 'Phone',
		publicKeyPem: key.publicKey,
	});
	const { peer } = await openWindow(context, device, key, 1, 'window-1');
	state.deviceHost.terminate();
	state.pairingHost.terminate();
	await within(state, 3_000, 'both rooms re-registered', () =>
		Boolean(
			count(state, 'device-host-ready') >= 2 && count(state, 'host-ready') >= 2,
		),
	);
	assert.notEqual(peer.closed, true);
	assert.equal(context.accepted[0].closed, false);
	// And a further window joins through the restored registration.
	const next = await openWindow(context, device, key, 2, 'window-2');
	assert.equal(next.answer.ok, true);
});

test('an unanswered relay at startup leaves the server running', async (t) => {
	const diagnostics = [];
	await startHost(
		t,
		{
			onDiagnostic: (event) => diagnostics.push(event),
			retryInitialRegistration: true,
			signalingRegisterTimeoutMs: 200,
		},
		{ silent: true },
	);
	assert.deepEqual(
		diagnostics
			.filter((event) => event.type === 'failed')
			.map((event) => event.reasonClass),
		['timed-out', 'timed-out'],
	);
});
