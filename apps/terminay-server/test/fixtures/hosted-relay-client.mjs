import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	assertAuthenticatedWebRtcTransportTranscript,
	parseEnrollmentPushMessage,
	verifyAuthenticatedWebRtcHostSignature,
	verifyAuthenticatedWebRtcPairingAuthenticator,
} from '@terminay/protocol';
import { WebSocket, WebSocketServer } from 'ws';
import { loopbackIceServers } from '../../../../scripts/support/loopbackStun.mjs';
import { loadSelectedSecureWeriftRuntime } from '../../dist/remote/secureWeriftRuntime.js';

/** An in-process relay that only forwards frames, and a Werift client that
 * checks a host exactly as the browser shell does. */

// Resolve from this file, not the cwd: turbo runs the workspace suite from
// apps/terminay-server while the staged runtime lives at the repository root.
export const RUNTIME_ROOT = process.env.TERMINAY_WEBRTC_RUNTIME_ROOT
	? resolve(process.env.TERMINAY_WEBRTC_RUNTIME_ROOT)
	: fileURLToPath(new URL('../../../../build/webrtc-runtime', import.meta.url));
export const SESSION_ID = 'server123';
// The selected runtime artifact is staged for release and e2e lanes, not
// tracked. Without it this proof cannot run; say so instead of failing.
export const runtimeStaged = existsSync(
	resolve(RUNTIME_ROOT, 'artifact', 'lib', 'index.mjs'),
);
const { RTCPeerConnection } = runtimeStaged
	? await loadSelectedSecureWeriftRuntime(RUNTIME_ROOT)
	: { RTCPeerConnection: undefined };
const LOOPBACK_PEER = {
	iceServers: await loopbackIceServers(),
	iceAdditionalHostAddresses: ['127.0.0.1'],
	iceInterfaceAddresses: { udp4: '127.0.0.1' },
	iceUseIpv4: false,
	iceUseIpv6: false,
	maxMessageSize: 1024 * 1024,
};

export function deviceKey() {
	return generateKeyPairSync('rsa', {
		modulusLength: 2048,
		publicKeyEncoding: { type: 'spki', format: 'pem' },
		privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
	});
}

/** A data-blind relay: it never parses transcripts, only routes by type. */
export async function startRelay() {
	const http = createServer();
	const server = new WebSocketServer({ server: http, path: '/signal' });
	const state = {
		pairingHost: undefined,
		deviceHost: undefined,
		pairingClient: undefined,
		deviceClient: undefined,
		log: [],
	};
	server.on('connection', (socket) => {
		socket.on('message', (raw) => {
			const message = JSON.parse(String(raw));
			state.log.push(message.type);
			changed();
			switch (message.type) {
				case 'host-ready':
					state.pairingHost = socket;
					socket.send(
						JSON.stringify({ type: 'host-registered', roomId: message.roomId }),
					);
					return;
				case 'device-host-ready':
					state.deviceHost = socket;
					socket.send(
						JSON.stringify({
							type: 'device-host-registered',
							sessionId: message.sessionId,
						}),
					);
					return;
				case 'client-join':
					state.pairingClient = socket;
					state.pairingHost?.send(JSON.stringify(message));
					return;
				case 'answer':
				case 'ice':
					if (socket === state.pairingHost)
						state.pairingClient?.send(JSON.stringify(message));
					else state.pairingHost?.send(JSON.stringify(message));
					return;
				case 'offer':
					state.pairingClient?.send(JSON.stringify(message));
					return;
				case 'device-join':
					state.deviceClient = socket;
					state.deviceHost?.send(JSON.stringify(message));
					return;
				case 'device-offer':
				case 'device-ice':
					if (socket === state.deviceHost)
						state.deviceClient?.send(JSON.stringify(message));
					else state.deviceHost?.send(JSON.stringify(message));
					return;
				case 'device-answer':
					state.deviceHost?.send(JSON.stringify(message));
					return;
				default:
					return;
			}
		});
	});
	await new Promise((resolveListen) =>
		http.listen(0, '127.0.0.1', resolveListen),
	);
	const port = http.address().port;
	return {
		port,
		state,
		close: async () => {
			for (const client of server.clients) client.terminate();
			await new Promise((resolveClose) =>
				server.close(() => http.close(resolveClose)),
			);
		},
	};
}

const startedAtAll = Date.now();
export function mark(label) {
	process.stderr.write(`[flow +${Date.now() - startedAtAll}ms] ${label}\n`);
}
/**
 * Every wait is re-checked whenever something it could depend on happens: a
 * frame through the relay, a client lane appearing or opening, a client
 * rejection, and the host's callbacks. None of them runs on a timer.
 */
const waits = new Set();
export function changed() {
	for (const check of [...waits]) check();
}
export function waitFor(predicate, label) {
	mark(`wait: ${label}`);
	return new Promise((resolveWait) => {
		const check = () => {
			if (!predicate()) return;
			waits.delete(check);
			resolveWait();
		};
		waits.add(check);
		check();
	});
}

/** Behave exactly like the browser shell: verify the transcript before setRemoteDescription. */
export async function connectClient(relay, options) {
	// A direct endpoint is reached at its own origin over `wss` with its
	// self-signed certificate; the transcript, not TLS, authenticates it.
	const socket = new WebSocket(
		options.signalingUrl ?? `ws://127.0.0.1:${relay.port}/signal`,
		options.socketOptions,
	);
	const sessionId = options.sessionId ?? SESSION_ID;
	await once(socket, 'open');
	const clientNonce = randomBytes(32).toString('base64url');
	const peer = new RTCPeerConnection(LOOPBACK_PEER);
	const channels = new Map();
	peer.addEventListener('datachannel', (event) => {
		channels.set(event.channel.label, event.channel);
		event.channel.addEventListener('open', changed);
		changed();
	});
	const remoteIce = [];
	let remoteSet = false;
	let offerVerified;
	const rejected = [];
	peer.addEventListener('icecandidate', (event) => {
		const candidate = event.candidate?.toJSON?.() ?? event.candidate;
		if (!candidate?.candidate || socket.readyState !== WebSocket.OPEN) return;
		socket.send(
			JSON.stringify({
				type: options.mode === 'pairing' ? 'ice' : 'device-ice',
				roomId: options.roomId,
				deviceId: options.deviceId,
				sessionId,
				candidate: {
					candidate: candidate.candidate,
					sdpMid: candidate.sdpMid ?? '0',
				},
			}),
		);
	});
	socket.on('message', (raw) => {
		void (async () => {
			const message = JSON.parse(String(raw));
			if (message.type === 'error') {
				rejected.push(new Error(message.message));
				changed();
				return;
			}
			if (message.inviteRefusal !== undefined) {
				api.inviteRefusal = message.inviteRefusal;
				changed();
				return;
			}
			if (message.type === 'offer' || message.type === 'device-offer') {
				const proof = message.authenticatedTransport;
				const sdp = message.sdp.sdp;
				const transcript = await assertAuthenticatedWebRtcTransportTranscript(
					proof.transcript,
					{
						scope: options.mode === 'pairing' ? 'pairing' : 'reconnect',
						scopeId:
							options.mode === 'pairing' ? options.roomId : options.deviceId,
						sessionOrigin: options.sessionOrigin,
						serverId: options.serverId,
						clientNonce,
						sdp,
					},
				);
				if (options.mode === 'pairing') {
					await verifyAuthenticatedWebRtcPairingAuthenticator(
						options.pairingSecret,
						transcript,
						proof.pairingAuthenticator,
					);
				}
				await verifyAuthenticatedWebRtcHostSignature(
					transcript,
					proof.hostSignature,
				);
				if (options.pinnedHostKey !== undefined)
					assert.equal(transcript.hostPublicKey, options.pinnedHostKey);
				offerVerified = transcript;
				if (options.answer === false) {
					changed();
					return;
				}
				await peer.setRemoteDescription({ type: 'offer', sdp });
				remoteSet = true;
				const answer = await peer.createAnswer();
				await peer.setLocalDescription(answer);
				socket.send(
					JSON.stringify({
						type: options.mode === 'pairing' ? 'answer' : 'device-answer',
						roomId: options.roomId,
						deviceId: options.deviceId,
						sessionId,
						sdp: { type: 'answer', sdp: peer.localDescription.sdp },
					}),
				);
				for (const candidate of remoteIce.splice(0))
					await peer.addIceCandidate(candidate);
				return;
			}
			if (message.type === 'ice' || message.type === 'device-ice') {
				if (remoteSet) await peer.addIceCandidate(message.candidate);
				else remoteIce.push(message.candidate);
			}
		})().catch((error) => {
			rejected.push(error);
			changed();
		});
	});
	socket.send(
		JSON.stringify({
			authenticatedTransportVersion: 2,
			type: options.mode === 'pairing' ? 'client-join' : 'device-join',
			roomId: options.roomId,
			deviceId: options.deviceId,
			sessionId,
			clientNonce,
			...(options.deviceProof === undefined
				? {}
				: { deviceProof: options.deviceProof(clientNonce) }),
		}),
	);
	const api = {
		clientNonce,
		peer,
		channels,
		rejected,
		inviteRefusal: undefined,
		socket,
		get transcript() {
			return offerVerified;
		},
		async open() {
			await waitFor(
				() =>
					rejected.length > 0 ||
					['api', 'control', 'application'].every(
						(label) => channels.get(label)?.readyState === 'open',
					),
				'client data channels to open',
			);
			if (rejected.length > 0) throw rejected[0];
		},
		request(pathname, body) {
			const id = randomBytes(6).toString('hex');
			const channel = channels.get('api');
			return new Promise((resolveRequest, reject) => {
				const listener = (event) => {
					const response = JSON.parse(String(event.data));
					if (response.type !== 'api-response' || response.id !== id) return;
					channel.removeEventListener('message', listener);
					if (response.ok) resolveRequest(response.body);
					else reject(new Error(response.error));
				};
				channel.addEventListener('message', listener);
				channel.send(
					JSON.stringify({ type: 'api-request', id, pathname, body }),
				);
			});
		},
		nextPush() {
			const channel = channels.get('api');
			return new Promise((resolvePush) => {
				const listener = (event) => {
					const message = JSON.parse(String(event.data));
					if (
						message.type !== 'enrollment-approved' &&
						message.type !== 'enrollment-denied'
					)
						return;
					channel.removeEventListener('message', listener);
					resolvePush(parseEnrollmentPushMessage(message));
				};
				channel.addEventListener('message', listener);
			});
		},
		authenticate(ticket, windowId) {
			const id = randomBytes(6).toString('hex');
			const channel = channels.get('control');
			return new Promise((resolveAuth) => {
				const listener = (event) => {
					const response = JSON.parse(String(event.data));
					if (
						response.type !== 'application-authenticated' ||
						response.id !== id
					)
						return;
					channel.removeEventListener('message', listener);
					resolveAuth(response.ok);
				};
				channel.addEventListener('message', listener);
				channel.send(
					JSON.stringify({
						type: 'application-auth',
						id,
						ticket,
						...(windowId === undefined ? {} : { windowId }),
					}),
				);
			});
		},
		close() {
			socket.close();
			try {
				peer.close();
			} catch {
				/* best effort */
			}
		},
	};
	return api;
}
