import { constants, generateKeyPairSync, sign } from 'node:crypto';
import { createServer } from 'node:http';
import { deviceJoinProofPayload } from '@terminay/protocol';
import { WebSocketServer } from 'ws';
import { createHostedHostKey } from '../../dist/remote/hostedHostKey.js';
import { startHostedPairingHost } from '../../dist/remote/hostedPairingHost.js';
import { deriveHostedPairingSecrets } from '../../dist/remote/hostedPairingSecrets.js';
import { createServerRemoteExposure } from '../../dist/remote/serverExposure.js';

/** The hosted pairing host over a fake relay and a fake WebRTC runtime. */

export const SESSION_ID = 'session123';

export function deviceKey() {
	return generateKeyPairSync('rsa', {
		modulusLength: 2048,
		publicKeyEncoding: { type: 'spki', format: 'pem' },
		privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
	});
}

/** Minimal in-memory data channel with the surface the host uses. */
function fakeChannel(label, changed) {
	const listeners = new Map();
	return {
		label,
		readyState: 'open',
		bufferedAmount: 0,
		sent: [],
		addEventListener(type, listener) {
			if (!listeners.has(type)) listeners.set(type, new Set());
			listeners.get(type).add(listener);
			if (type === 'open') listener({});
		},
		removeEventListener(type, listener) {
			listeners.get(type)?.delete(listener);
		},
		close() {
			this.readyState = 'closed';
			for (const listener of listeners.get('close') ?? []) listener({});
		},
		send(data) {
			this.sent.push(String(data));
			changed();
		},
		/** Deliver a client frame to the host's listeners for this lane. */
		receive(value) {
			for (const listener of listeners.get('message') ?? [])
				listener({ data: value });
		},
	};
}

export function fakeRuntime(state) {
	return {
		RTCPeerConnection: class FakePeer {
			constructor() {
				this.connectionState = 'connected';
				this.iceConnectionState = 'connected';
				this.localDescription = { sdp: 'v=0\r\n', type: 'offer' };
				this.channels = new Map();
				state.peers.push(this);
			}
			addEventListener() {}
			// Never settles: the host must not make anything a client waits on
			// depend on this promise.
			addIceCandidate() {
				state.iceCalls += 1;
				state.changed();
				return new Promise(() => {});
			}
			close() {
				this.closed = true;
				state.changed();
			}
			createDataChannel(label) {
				const channel = fakeChannel(label, state.changed);
				this.channels.set(label, channel);
				state.channels.set(label, channel);
				state.changed();
				return channel;
			}
			async createOffer() {
				return {
					sdp: `v=0\r\na=fingerprint:sha-256 ${'AA:'.repeat(31)}AA\r\n`,
					type: 'offer',
				};
			}
			async setLocalDescription() {}
			async setRemoteDescription() {}
		},
	};
}

/**
 * Route frames by type; the client half lives in the test.
 *
 * `state.relay` scripts an outage: `silent` takes a registration and never
 * answers it, `reject` answers it with an error. With `pingOnce` it pings each
 * registration once and then falls silent, a path that has died without either
 * end hearing a close. With `listenLater` nothing listens until `listen()`.
 */
async function startRelay(state, { pingOnce = false, listenLater = false } = {}) {
	const http = createServer();
	const server = new WebSocketServer({ server: http, path: '/signal' });
	server.on('connection', (socket) => {
		socket.on('message', (raw) => {
			const message = JSON.parse(String(raw));
			if (
				message.type === 'host-ready' ||
				message.type === 'device-host-ready'
			) {
				state.registrations.push({ socket, type: message.type });
				state.changed();
				if (pingOnce) socket.ping();
				if (state.relay === 'silent') return;
				if (state.relay === 'reject') {
					socket.send(
						JSON.stringify({ message: 'Unavailable.', type: 'error' }),
					);
					return;
				}
			}
			if (message.type === 'host-ready') {
				state.pairingHost = socket;
				socket.send(
					JSON.stringify({ roomId: message.roomId, type: 'host-registered' }),
				);
				return;
			}
			if (message.type === 'device-host-ready') {
				state.deviceHost = socket;
				socket.send(
					JSON.stringify({
						sessionId: message.sessionId,
						type: 'device-host-registered',
					}),
				);
				return;
			}
			state.hostSignals.push(message);
			state.changed();
		});
	});
	const listen = (port) =>
		new Promise((resolve) => http.listen(port, '127.0.0.1', resolve));
	await listen(0);
	const { port } = http.address();
	if (listenLater) await new Promise((resolve) => http.close(resolve));
	return {
		port,
		listen: () => listen(port),
		send: (message) => state.pairingHost?.send(JSON.stringify(message)),
		sendDevice: (message) => state.deviceHost?.send(JSON.stringify(message)),
		close: async () => {
			for (const client of server.clients) client.terminate();
			await new Promise((resolve) => server.close(() => http.close(resolve)));
		},
	};
}

/**
 * Resolves with what `predicate` returns once it is truthy, re-checked on every
 * change the fakes and the exposure report.
 */
export function until(state, predicate) {
	return new Promise((resolveWait) => {
		const check = () => {
			const value = predicate();
			if (!value) return;
			state.checks.delete(check);
			resolveWait(value);
		};
		state.checks.add(check);
		check();
	});
}

export function lastReply(channel, id) {
	return channel.sent
		.map((frame) => JSON.parse(frame))
		.find(
			(message) =>
				message.type === 'application-authenticated' && message.id === id,
		);
}

export async function startHost(t, overrides = {}, relayOptions = {}) {
	const state = {
		channels: new Map(),
		checks: new Set(),
		changed: () => {
			for (const check of [...state.checks]) check();
		},
		hostSignals: [],
		iceCalls: 0,
		peers: [],
		pairingHost: undefined,
		deviceHost: undefined,
		registrations: [],
		relay: 'ok',
	};
	if (relayOptions.refuse) state.relay = 'reject';
	if (relayOptions.silent) state.relay = 'silent';
	const relay = await startRelay(state, relayOptions);
	const sessionOrigin = `http://${SESSION_ID}.localhost:${relay.port}`;
	const exposure = createServerRemoteExposure({
		serverId: 'server-a',
		sessionOrigin,
		pairingUrlFormat: 'hosted-compact',
		cleanupIntervalMs: 0,
	});
	const handoff = exposure.start();
	exposure.onApprovalRequested(() => state.changed());
	const hostKey = createHostedHostKey();
	const accepted = [];
	let host;
	t.after(async () => {
		await host?.close();
		await exposure.shutdown();
		await relay.close();
	});
	host = await startHostedPairingHost({
		acceptApplication: () => {
			let end;
			const ended = new Promise((resolve) => {
				end = resolve;
			});
			const connection = {
				connectionId: `connection-${accepted.length + 1}`,
				closed: false,
				start: () => ended,
				close: async () => {
					connection.closed = true;
					end();
				},
				/** The server ends it itself, as its heartbeat deadline does. */
				timeOut: () => end(),
			};
			accepted.push(connection);
			state.changed();
			return connection;
		},
		handoff,
		hostKey,
		loadRuntime: async () => fakeRuntime(state),
		persistDevices: () => undefined,
		remote: exposure,
		serverId: 'server-a',
		signal: { connectHost: '127.0.0.1' },
		webrtcRuntimeRoot: '/unused-by-the-fake-runtime',
		iceServers: [],
		...overrides,
	});
	const secrets = deriveHostedPairingSecrets(
		new URL(handoff.pairingUrl).hash.slice(1),
	);
	return { accepted, exposure, handoff, host, hostKey, relay, secrets, state };
}

/** A signed `device-join` for an enrolled device, as its browser sends it. */
export function deviceJoin(device, privateKeyPem, nonceByte) {
	const clientNonce = Buffer.alloc(32, nonceByte).toString('base64url');
	return {
		authenticatedTransportVersion: 2,
		clientNonce,
		deviceId: device.deviceId,
		deviceProof: sign(
			'sha256',
			Buffer.from(deviceJoinProofPayload({ sessionId: SESSION_ID, clientNonce })),
			{
				key: privateKeyPem,
				padding: constants.RSA_PKCS1_PSS_PADDING,
				saltLength: 32,
			},
		).toString('base64url'),
		type: 'device-join',
	};
}
