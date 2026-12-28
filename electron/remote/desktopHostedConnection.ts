import { randomBytes } from 'node:crypto';
import {
	ACCOUNT_ACCESS_ENABLE_PATH,
	ACCOUNT_ACCESS_STATUS_PATH,
	type AccountAccess,
	parseAccountAccessStatus,
	AUTHENTICATED_WEBRTC_TRANSPORT_VERSION,
	classifyPairingOrigin,
	deviceJoinProofPayload,
	type EnrollmentPushMessage,
	type HostedEndpoints,
	inviteEnrolmentPayload,
	inviteJoinPayload,
	inviteRefusalPayload,
	isEnrollmentPushMessage,
	parseEnrollmentPushMessage,
	parseHostedPairingUrl,
	parseInvitedEnrolmentResponse,
	parseServerInvite,
	type ServerInvite,
	type ServerInviteSuccessor,
	signWithInvite,
	validateAuthenticatedWebRtcTransportTranscript,
	verifyInviteSignature,
	verifyRevokedDeviceRefusal,
} from '@terminay/protocol';
import {
	HeadlessChannelTransport,
	type HeadlessDataChannel,
} from '@terminay/server-core/remote';
import WebSocket from 'ws';
import { relaySessionId } from '../../apps/terminay-server/src/remote/directSessionId';
import {
	deriveHostedPairingSecrets,
	hostedSignalingUrl,
} from '../../apps/terminay-server/src/remote/hostedPairingSecrets';
import {
	DEFAULT_HOSTED_ICE_SERVERS,
	DEFAULT_ICE_RECOVERY_GRACE_MS,
	type HostedIceServer,
	HostedPeerLifecycle,
	requiredLaneClosed,
	type SelectedIceCandidatePair,
	selectedIceCandidatePair,
} from '../../apps/terminay-server/src/remote/hostedPeerLifecycle';
import { loadSelectedSecureWeriftRuntime } from '../../apps/terminay-server/src/remote/secureWeriftRuntime';
import { readSctpMaxMessageBytes } from '../../apps/terminay-server/src/remote/uiArchiveTransfer';
import { DesktopRemotePairingRequiredError } from '../desktopRemoteRecoveryContract';
import { authenticateDevice } from '../../src/remote/services/auth';
import type { PinnedServerHostKey } from '../../src/remote/services/authenticatedWebRtcTransport';
import { establishDevicePairing } from '../../src/remote/services/devicePairingFlow';
import type { RemoteApiTransport } from '../../src/remote/services/transport';
import {
	createDesktopAuthenticatedOfferGate,
	createDesktopClientNonce,
} from './desktopAuthenticatedWebRtc';
import type { DesktopDeviceCredentialStore } from './deviceCredentialStore';
import {
	deriveDirectOriginCandidates,
	descriptionCandidates,
	directOriginAddresses,
} from './directOriginCandidate';

/**
 * Desktop as a hosted client, on exactly the contract the browser shell uses:
 * join hosted signaling, verify the signed offer transcript before any remote
 * description is installed, then run enrollment or the device challenge on the
 * `api` data channel and authenticate the application lane with the ticket.
 * No HTTPS request ever carries pairing material, a device key, a signature,
 * or a ticket to a hosted origin.
 */

const CHANNEL_LABELS = [
	'api',
	'asset',
	'control',
	'application',
	'terminal',
	'assets',
] as const;
type ChannelLabel = (typeof CHANNEL_LABELS)[number];
const CONNECT_TIMEOUT_MS = 45_000;
const API_TIMEOUT_MS = 15_000;
/**
 * How long ICE may stay `disconnected` before Desktop gives the peer up. Long
 * enough to ride out a network change, short enough that a pairing or first
 * load against a server that went away ends while the user is still watching.
 */
export const DEFAULT_ICE_DISCONNECT_LIMIT_MS = 15_000;
/** How long a closing peer stays up so its lane closes reach the server. */
const LANE_CLOSE_FLUSH_MS = 250;
export const DESKTOP_PAIRING_CANCELLED_MESSAGE =
	'Desktop pairing was cancelled.';

export function desktopHostedSignalCloseError(
	code: number,
	reason: unknown,
): Error {
	const description = String(reason ?? '');
	if (
		/unknown-room|no-registered-host|pairing-room-unavailable/iu.test(
			description,
		)
	)
		return new Error(
			'This pairing link has already been used or has expired. Generate a new link on the server.',
		);
	return new Error(
		`Hosted signaling closed before the connection opened (code ${code}).`,
	);
}

type WeriftChannel = {
	readonly bufferedAmount?: number;
	readonly label?: string;
	readonly readyState: string;
	addEventListener(
		type: string,
		listener: (event: Record<string, unknown>) => void,
	): void;
	removeEventListener(
		type: string,
		listener: (event: Record<string, unknown>) => void,
	): void;
	close?(): void;
	send(data: string | Uint8Array): void;
};
type WeriftPeer = {
	readonly connectionState?: string;
	readonly iceConnectionState?: string;
	readonly localDescription:
		| Readonly<{ sdp?: string; type?: string }>
		| null
		| undefined;
	getStats?: () => Promise<
		ReadonlyMap<string, Readonly<Record<string, unknown>>>
	>;
	addEventListener(
		type: string,
		listener: (event: Record<string, unknown>) => void,
	): void;
	addIceCandidate(
		candidate: Readonly<{ candidate: string; sdpMid: string }>,
	): Promise<void>;
	close(): void;
	createAnswer(): Promise<Readonly<{ sdp?: string; type?: string }>>;
	setLocalDescription(
		description: Readonly<{ sdp?: string; type?: string }>,
	): Promise<void>;
	setRemoteDescription(
		description: Readonly<{ sdp: string; type: string }>,
	): Promise<void>;
};

export type DesktopHostedSignalOptions = Readonly<{
	readonly connectHost?: string;
	readonly insecureTls?: boolean;
}>;

export type DesktopHostedScope =
	| Readonly<{ kind: 'pairing'; fragment: string; expectedServerId?: string }>
	| Readonly<{
			kind: 'device';
			deviceId: string;
			pinnedHostKey: PinnedServerHostKey;
			expectedServerId?: string;
			signDeviceJoin: (payload: string) => Promise<string>;
	  }>
	/** A device the server does not know yet, holding one of its invites. */
	| Readonly<{
			kind: 'invite';
			inviteId: string;
			privateKey: string;
			pinnedHostKey: PinnedServerHostKey;
			expectedServerId: string;
	  }>;

/** The server itself said this invite no longer admits anyone. */
export class DesktopInviteRefusedError extends Error {
	readonly code = 'invite-refused';
	constructor() {
		super('The server no longer accepts this invite.');
		this.name = 'DesktopInviteRefusedError';
	}
}

export interface DesktopHostedPeer {
	readonly api: RemoteApiTransport;
	readonly channels: ReadonlyMap<ChannelLabel, HeadlessDataChannel>;
	readonly clientNonce: string;
	readonly hostPublicKey: PinnedServerHostKey;
	readonly serverId: string;
	readonly sessionOrigin: string;
	/** Consume a ticket on the control lane; true only when the server accepted it. */
	/** Present the ticket, and which window this is where the caller has one.
	 * Rejects with `DesktopWindowLimitError` when the device already holds
	 * every window the server allows. */
	authenticate(ticket: string, windowId?: string): Promise<boolean>;
	close(): void;
}

export interface DesktopHostedConnection {
	readonly transport: HeadlessChannelTransport;
	readonly serverId: string;
	readonly hostContext: unknown;
}

export function isHostedDesktopOrigin(origin: string): boolean {
	const parsed = new URL(origin);
	if (parsed.protocol === 'https:') return true;
	const host = parsed.hostname.toLowerCase();
	return host.endsWith('.localhost') || /^\d+\.127\.0\.0\.1$/u.test(host);
}

/** Open one transport-authenticated hosted peer. Nothing but the join message
 * and answer/ICE frames leave before the offer transcript verifies. */
export async function connectDesktopHostedPeer(
	options: Readonly<{
		sessionOrigin: string;
		scope: DesktopHostedScope;
		webrtcRuntimeRoot: string;
		/** The App Server and Session Server this Desktop is configured with
		 * (ADR-0136). Production and loopback are always recognised too. */
		hostedEndpoints?: HostedEndpoints;
		iceServers?: readonly HostedIceServer[];
		signal?: DesktopHostedSignalOptions;
		abort?: AbortSignal;
		onPinned?: (pin: PinnedServerHostKey) => void | Promise<void>;
		onConnectionFailure?: (reason: string) => void;
		onConnectionStatus?: (status: 'degraded' | 'recovered') => void;
		onCandidatePair?: (pair: SelectedIceCandidatePair) => void;
		/** Test seam; production uses `DEFAULT_ICE_DISCONNECT_LIMIT_MS`. */
		iceDisconnectLimitMs?: number;
		/** Test seam; production resolves the direct origin's host itself. */
		resolveDirectOriginAddresses?: (
			directOrigin: string,
		) => Promise<readonly string[]>;
	}>,
): Promise<DesktopHostedPeer> {
	const sessionOrigin = normalizeHostedOrigin(options.sessionOrigin);
	const sessionId = relaySessionId(sessionOrigin, options.hostedEndpoints);
	const runtime = await loadSelectedSecureWeriftRuntime(
		options.webrtcRuntimeRoot,
	);
	const Peer = runtime.RTCPeerConnection as unknown as new (
		configuration?: Record<string, unknown>,
	) => WeriftPeer;
	const clientNonce = createDesktopClientNonce();
	const secrets =
		options.scope.kind === 'pairing'
			? deriveHostedPairingSecrets(options.scope.fragment)
			: undefined;
	const socket = openSignalSocket(
		hostedSignalingUrl(sessionOrigin),
		sessionOrigin,
		options.signal,
	);
	const loopbackSignal = isLoopbackHost(options.signal?.connectHost);
	const peer = new Peer({
		iceServers: [
			...(options.iceServers && options.iceServers.length > 0
				? options.iceServers
				: DEFAULT_HOSTED_ICE_SERVERS),
		],
		maxMessageSize: 1024 * 1024,
		...(loopbackSignal
			? {
					iceAdditionalHostAddresses: ['127.0.0.1'],
					iceInterfaceAddresses: { udp4: '127.0.0.1' },
					iceUseIpv4: false,
					iceUseIpv6: false,
				}
			: { iceUseIpv4: true, iceUseIpv6: true }),
	});
	const channels = new Map<ChannelLabel, HeadlessDataChannel>();
	const rawChannels = new Map<ChannelLabel, WeriftChannel>();
	let closed = false;
	let lifecycle: HostedPeerLifecycle | undefined;
	let apiLane: ReturnType<typeof createDesktopApiLane> | undefined;
	const iceDisconnectLimitMs =
		options.iceDisconnectLimitMs ?? DEFAULT_ICE_DISCONNECT_LIMIT_MS;
	const iceStatus = createDesktopConnectionStatusReporter(
		(status) => options.onConnectionStatus?.(status),
		{
			limitMs: iceDisconnectLimitMs,
			onStalled: () =>
				lifecycle?.fail(
					`WebRTC ICE stayed disconnected for ${iceDisconnectLimitMs}ms.`,
				),
		},
	);
	const close = () => {
		if (closed) return;
		closed = true;
		lifecycle?.stop();
		iceStatus.stop();
		// Nothing can answer once the peer is gone, so a caller waiting on this
		// lane — including one waiting for the host's approval — is released now
		// rather than at its own timeout.
		apiLane?.fail(new Error(DESKTOP_HOSTED_CONNECTION_CLOSED_MESSAGE));
		try {
			socket.close(1000, 'Desktop hosted connection closed');
		} catch {
			/* best effort */
		}
		// Closing the lanes first tells the server this peer is leaving. A bare
		// peer close is silent: the server would only see ICE go quiet, keep the
		// peer, and leave its pending approval open for a device that has gone.
		for (const channel of rawChannels.values()) {
			try {
				channel.close?.();
			} catch {
				/* best effort */
			}
		}
		const closePeer = () => {
			try {
				peer.close();
			} catch {
				/* best effort */
			}
		};
		if (rawChannels.size === 0) closePeer();
		else setTimeout(closePeer, LANE_CLOSE_FLUSH_MS).unref?.();
	};
	lifecycle = new HostedPeerLifecycle(
		peer,
		DEFAULT_ICE_RECOVERY_GRACE_MS,
		(reason) => {
			options.onConnectionFailure?.(reason);
			apiLane?.fail(new Error(DESKTOP_HOSTED_CONNECTION_LOST_MESSAGE));
			close();
		},
	);
	let lastCandidatePair: string | undefined;
	const reportCandidatePair = async () => {
		const pair = await selectedIceCandidatePair(peer);
		if (pair === undefined) return;
		const signature = JSON.stringify(pair);
		if (signature === lastCandidatePair) return;
		lastCandidatePair = signature;
		options.onCandidatePair?.(pair);
	};
	let hostPublicKey: PinnedServerHostKey | undefined;
	let serverId: string | undefined;
	const remoteIce: Array<Readonly<{ candidate: string; sdpMid: string }>> = [];
	let remoteSet = false;
	// The host of a direct origin reaches the server's machine: signaling just
	// arrived through it. A server behind a forward or in a container may offer
	// no address this client can route to, so each UDP host port it offers is
	// also tried at that host. Hosted signaling derives nothing — the relay's
	// host is not the server's. Derived candidates are added only once the
	// server's signed description has verified, and a hint that cannot be added
	// never fails the connection.
	const directAddresses =
		classifyPairingOrigin(sessionOrigin, options.hostedEndpoints) === 'direct'
			? (options.resolveDirectOriginAddresses ?? directOriginAddresses)(
					sessionOrigin,
				)
			: Promise.resolve([] as readonly string[]);
	const derivedCandidates = new Set<string>();
	const addDirectOriginCandidates = async (
		offered: Readonly<{ candidate: string; sdpMid: string }>,
	) => {
		for (const candidate of deriveDirectOriginCandidates(
			offered.candidate,
			await directAddresses,
			derivedCandidates,
		)) {
			await peer
				.addIceCandidate({ candidate, sdpMid: offered.sdpMid })
				.catch(() => undefined);
		}
	};
	const scopeId =
		options.scope.kind === 'pairing'
			? secrets!.pairingRoomId
			: options.scope.kind === 'invite'
				? options.scope.inviteId
				: options.scope.deviceId;

	const send = (message: Record<string, unknown>) => {
		if (socket.readyState !== WebSocket.OPEN) return;
		socket.send(
			JSON.stringify(
				options.scope.kind === 'pairing'
					? { ...message, roomId: scopeId }
					: { ...message, deviceId: scopeId, sessionId },
			),
		);
	};

	const connected = new Promise<void>((resolve, reject) => {
		const timer = setTimeout(
			() =>
				finish(
					new Error(
						'Desktop hosted pairing timed out before the connection opened.',
					),
				),
			CONNECT_TIMEOUT_MS,
		);
		timer.unref?.();
		let settled = false;
		const finish = (error?: Error) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			if (error) {
				close();
				reject(error);
			} else resolve();
		};
		// Cancelling releases whatever the caller is waiting on: the handshake
		// before the peer opens, or a request on its API lane afterwards.
		const cancel = () => {
			const error = new Error(DESKTOP_PAIRING_CANCELLED_MESSAGE);
			finish(error);
			apiLane?.fail(error);
			close();
		};
		if (options.abort?.aborted) cancel();
		else options.abort?.addEventListener('abort', cancel, { once: true });
		socket.on('error', () =>
			finish(new Error('Desktop could not reach hosted signaling.')),
		);
		socket.on('close', (code, rawReason) => {
			if (!settled) {
				finish(desktopHostedSignalCloseError(code, rawReason));
			}
		});
		peer.addEventListener('datachannel', (event) => {
			const channel = event.channel as WeriftChannel;
			const label = channel.label as ChannelLabel;
			if (!CHANNEL_LABELS.includes(label) || rawChannels.has(label)) {
				finish(new Error('The server offered an unexpected data channel.'));
				return;
			}
			rawChannels.set(label, channel);
			channels.set(label, asHeadlessChannel(channel));
			let everOpened = false;
			const observeLane = () => {
				if (channel.readyState === 'open') everOpened = true;
				if (requiredLaneClosed(label, channel.readyState, everOpened))
					lifecycle?.fail(`WebRTC ${label} lane ${channel.readyState}.`);
			};
			const ready = () => {
				if (
					CHANNEL_LABELS.every(
						(name) => rawChannels.get(name)?.readyState === 'open',
					)
				)
					finish();
			};
			channel.addEventListener('open', ready);
			channel.addEventListener('open', observeLane);
			channel.addEventListener('close', observeLane);
			channel.addEventListener('error', observeLane);
			ready();
		});
		peer.addEventListener('icecandidate', (event) => {
			const raw = event.candidate as Record<string, unknown> | null | undefined;
			const candidate =
				typeof raw?.toJSON === 'function'
					? (raw.toJSON as () => Record<string, unknown>)()
					: raw;
			if (
				!candidate ||
				typeof candidate.candidate !== 'string' ||
				candidate.candidate.length === 0
			)
				return;
			const sdpMid =
				typeof candidate.sdpMid === 'string' && candidate.sdpMid.length > 0
					? candidate.sdpMid
					: typeof candidate.sdpMLineIndex === 'number'
						? String(candidate.sdpMLineIndex)
						: '0';
			send({
				type: options.scope.kind === 'pairing' ? 'ice' : 'device-ice',
				candidate: { candidate: candidate.candidate, sdpMid },
			});
		});
		peer.addEventListener('connectionstatechange', () => {
			lifecycle?.observe('peer');
			void reportCandidatePair().catch(() => undefined);
			if (
				peer.connectionState === 'failed' ||
				peer.connectionState === 'closed'
			) {
				finish(new Error('Desktop hosted WebRTC connection failed.'));
			}
		});
		peer.addEventListener('iceconnectionstatechange', () => {
			lifecycle?.observe('ice');
			iceStatus.observe(peer.iceConnectionState);
			void reportCandidatePair().catch(() => undefined);
		});
		socket.on('message', (raw) => {
			void (async () => {
				let message: Record<string, unknown>;
				try {
					message = JSON.parse(String(raw)) as Record<string, unknown>;
				} catch {
					return;
				}
				if (message.type === 'error') {
					finish(
						new Error(
							typeof message.message === 'string'
								? message.message
								: 'Hosted signaling rejected the connection.',
						),
					);
					return;
				}
				if (
					message.type === 'device-offer' &&
					'revokedDeviceRefusal' in message
				) {
					if (remoteSet || options.scope.kind !== 'device') return;
					if (
						await verifyRevokedDeviceRefusal(
							{ sessionId, deviceId: options.scope.deviceId, clientNonce },
							options.scope.pinnedHostKey.publicKey,
							message.revokedDeviceRefusal,
						)
					)
						finish(
							new DesktopRemotePairingRequiredError(
								'The server revoked this paired device.',
							),
						);
					return;
				}
				if (message.type === 'device-offer' && 'inviteRefusal' in message) {
					if (remoteSet || options.scope.kind !== 'invite') return;
					const { inviteId, pinnedHostKey } = options.scope;
					if (
						await verifyInviteSignature(
							pinnedHostKey.publicKey,
							inviteRefusalPayload({ sessionId, inviteId, clientNonce }),
							message.inviteRefusal,
						)
					)
						finish(new DesktopInviteRefusedError());
					return;
				}
				if (message.type === 'offer' || message.type === 'device-offer') {
					if (remoteSet) return;
					const description = message.sdp as
						| Record<string, unknown>
						| undefined;
					if (!description || typeof description.sdp !== 'string')
						throw new Error('The server offer is invalid.');
					const proof = message.authenticatedTransport;
					const expectedServerId =
						options.scope.expectedServerId ??
						validateAuthenticatedWebRtcTransportTranscript(
							(proof as Record<string, unknown>)?.transcript,
						).serverId;
					const gate = createDesktopAuthenticatedOfferGate({
						clientNonce,
						scope: options.scope.kind === 'pairing' ? 'pairing' : 'reconnect',
						scopeId,
						sessionOrigin,
						serverId: expectedServerId,
						...(options.scope.kind === 'pairing'
							? { pairingSecret: secrets!.qrSecret }
							: { pinnedHostKey: options.scope.pinnedHostKey }),
						...(options.onPinned === undefined
							? {}
							: { onPinned: options.onPinned }),
					});
					const pin = await gate
						.verifyRemoteDescription(description.sdp, proof)
						.catch((error: unknown) => {
							if (
								error instanceof Error &&
								error.message ===
									'Server host identity changed; explicit re-pairing is required.'
							)
								throw new DesktopRemotePairingRequiredError(error.message);
							throw error;
						});
					hostPublicKey =
						pin ??
						(options.scope.kind === 'pairing'
							? undefined
							: options.scope.pinnedHostKey);
					serverId = expectedServerId;
					await peer.setRemoteDescription({
						type: 'offer',
						sdp: description.sdp,
					});
					remoteSet = true;
					const answer = await peer.createAnswer();
					await peer.setLocalDescription(answer);
					const local = peer.localDescription;
					if (!local || typeof local.sdp !== 'string')
						throw new Error('Desktop could not create a WebRTC answer.');
					send({
						type: options.scope.kind === 'pairing' ? 'answer' : 'device-answer',
						sdp: { type: 'answer', sdp: local.sdp },
					});
					for (const candidate of descriptionCandidates(description.sdp))
						await addDirectOriginCandidates(candidate);
					for (const candidate of remoteIce.splice(0)) {
						await peer.addIceCandidate(candidate);
						await addDirectOriginCandidates(candidate);
					}
					return;
				}
				if (message.type === 'ice' || message.type === 'device-ice') {
					const candidate = message.candidate as
						| Record<string, unknown>
						| undefined;
					if (
						!candidate ||
						typeof candidate.candidate !== 'string' ||
						typeof candidate.sdpMid !== 'string'
					)
						return;
					const parsed = {
						candidate: candidate.candidate,
						sdpMid: candidate.sdpMid,
					};
					if (remoteSet) {
						await peer.addIceCandidate(parsed);
						await addDirectOriginCandidates(parsed);
					} else remoteIce.push(parsed);
				}
			})().catch((error: unknown) =>
				finish(error instanceof Error ? error : new Error(String(error))),
			);
		});
		socket.once('open', () => {
			void (async () => {
				if (options.scope.kind === 'pairing') {
					send({
						authenticatedTransportVersion:
							AUTHENTICATED_WEBRTC_TRANSPORT_VERSION,
						type: 'client-join',
						clientNonce,
						relayJoinToken: secrets!.relayJoinToken,
					});
					return;
				}
				const { scope } = options;
				const deviceProof =
					scope.kind === 'invite'
						? await signWithInvite(
								scope.privateKey,
								inviteJoinPayload({
									sessionId,
									inviteId: scope.inviteId,
									clientNonce,
								}),
							)
						: await scope.signDeviceJoin(
								new TextDecoder().decode(
									deviceJoinProofPayload({ sessionId, clientNonce }),
								),
							);
				send({
					authenticatedTransportVersion: AUTHENTICATED_WEBRTC_TRANSPORT_VERSION,
					type: 'device-join',
					acceptsSignedDeviceRefusal: true,
					clientNonce,
					deviceProof,
				});
			})().catch((error: unknown) =>
				finish(error instanceof Error ? error : new Error(String(error))),
			);
		});
	});
	await connected;
	if (hostPublicKey === undefined || serverId === undefined) {
		close();
		throw new Error(
			'Desktop hosted connection opened without a verified server identity.',
		);
	}
	apiLane = createDesktopApiLane(rawChannels.get('api')!);
	const api = apiLane.transport;
	return Object.freeze({
		api,
		channels,
		clientNonce,
		hostPublicKey,
		serverId,
		sessionOrigin,
		authenticate: (ticket: string, windowId?: string) =>
			authenticateApplication(rawChannels.get('control')!, ticket, windowId),
		close,
	});
}

/** Pair Desktop with a hosted server. Resolves once the host approved the
 * match code and the device credential plus pinned host key are stored. */
export async function pairDesktopHostedDevice(
	options: Readonly<{
		pairingUrl: string;
		deviceName: string;
		store: DesktopDeviceCredentialStore;
		webrtcRuntimeRoot: string;
		/** The App Server and Session Server this Desktop is configured with
		 * (ADR-0136). Production and loopback are always recognised too. */
		hostedEndpoints?: HostedEndpoints;
		iceServers?: readonly HostedIceServer[];
		signal?: DesktopHostedSignalOptions;
		abort?: AbortSignal;
		onConnectionFailure?: (reason: string) => void;
		onConnectionStatus?: (status: 'degraded' | 'recovered') => void;
		onCandidatePair?: (pair: SelectedIceCandidatePair) => void;
		/** Test seam; production uses `DEFAULT_ICE_DISCONNECT_LIMIT_MS`. */
		iceDisconnectLimitMs?: number;
		/** Test seam; production resolves the direct origin's host itself. */
		resolveDirectOriginAddresses?: (
			directOrigin: string,
		) => Promise<readonly string[]>;
		onMatchCode?: (
			code: Readonly<{ matchCode: string; expiresAt: number }>,
		) => void;
	}>,
): Promise<
	Readonly<{
		deviceId: string;
		deviceName: string;
		label: string;
		origin: string;
		serverId: string;
	}>
> {
	const hosted = parseHostedPairingUrl(
		options.pairingUrl,
		options.hostedEndpoints,
	);
	const origin = hosted.origin;
	const secrets = deriveHostedPairingSecrets(hosted.fragment);
	const pairingExpiresAt =
		hosted.pairingExpiresAt ||
		new Date(Date.now() + 10 * 60 * 1000).toISOString();
	if (!(Date.parse(pairingExpiresAt) > Date.now())) {
		throw new Error('Desktop pairing URL is expired or has an invalid expiry.');
	}
	// Same rule as reconnect: a direct endpoint's own certificate is not an
	// authentication input, so verification is disabled for this socket alone.
	const signal =
		hosted.class === 'direct'
			? Object.freeze({ ...options.signal, insecureTls: true })
			: options.signal;
	const peer = await connectDesktopHostedPeer({
		sessionOrigin: origin,
		scope: { kind: 'pairing', fragment: hosted.fragment },
		webrtcRuntimeRoot: options.webrtcRuntimeRoot,
		...(options.hostedEndpoints === undefined
			? {}
			: { hostedEndpoints: options.hostedEndpoints }),
		...(options.iceServers === undefined
			? {}
			: { iceServers: options.iceServers }),
		...(signal === undefined ? {} : { signal }),
		...(options.abort === undefined ? {} : { abort: options.abort }),
		...(options.onConnectionFailure === undefined
			? {}
			: { onConnectionFailure: options.onConnectionFailure }),
		...(options.onConnectionStatus === undefined
			? {}
			: { onConnectionStatus: options.onConnectionStatus }),
		...(options.onCandidatePair === undefined
			? {}
			: { onCandidatePair: options.onCandidatePair }),
		...(options.iceDisconnectLimitMs === undefined
			? {}
			: { iceDisconnectLimitMs: options.iceDisconnectLimitMs }),
		...(options.resolveDirectOriginAddresses === undefined
			? {}
			: {
					resolveDirectOriginAddresses: options.resolveDirectOriginAddresses,
				}),
	});
	try {
		const paired = await establishDevicePairing({
			api: peer.api,
			bootstrap: {
				pairingExpiresAt,
				pairingSessionId: secrets.pairingRoomId,
				pairingToken: secrets.pairingToken,
			},
			credentials: {
				saveDeviceIdentity: (identity) =>
					options.store.saveDeviceIdentity({
						...identity,
						hostPin: peer.hostPublicKey,
					}),
			},
			deviceName: options.deviceName,
			generateKeyPair: async () => {
				const key = options.store.createDeviceKey(origin);
				return Object.freeze({
					privateKey: key.keyRef,
					publicKeyPem: key.publicKeyPem,
				});
			},
			origin,
			matchCode: {
				pairingSecret: secrets.qrSecret,
				clientNonce: peer.clientNonce,
				hostPublicKey: peer.hostPublicKey.publicKey,
			},
			...(options.onMatchCode === undefined
				? {}
				: { onMatchCode: options.onMatchCode }),
			...(options.abort === undefined ? {} : { signal: options.abort }),
		});
		return Object.freeze({
			deviceId: paired.deviceId,
			deviceName: paired.deviceName,
			label: hosted.label,
			origin,
			serverId: peer.serverId,
		});
	} finally {
		peer.close();
	}
}

type DesktopPairedPeerOptions = Readonly<{
	origin: string;
	store: DesktopDeviceCredentialStore;
	webrtcRuntimeRoot: string;
	expectedServerId?: string;
	/** The App Server and Session Server this Desktop is configured with
	 * (ADR-0136). Production and loopback are always recognised too. */
	hostedEndpoints?: HostedEndpoints;
	iceServers?: readonly HostedIceServer[];
	signal?: DesktopHostedSignalOptions;
	abort?: AbortSignal;
	onConnectionFailure?: (reason: string) => void;
	onConnectionStatus?: (status: 'degraded' | 'recovered') => void;
	onCandidatePair?: (pair: SelectedIceCandidatePair) => void;
	/** Test seam; production uses `DEFAULT_ICE_DISCONNECT_LIMIT_MS`. */
	iceDisconnectLimitMs?: number;
	/** Test seam; production resolves the direct origin's host itself. */
	resolveDirectOriginAddresses?: (
		directOrigin: string,
	) => Promise<readonly string[]>;
}>;

/** Reach a server as the device it already knows, without a ticket yet. */
async function openPairedPeer(options: DesktopPairedPeerOptions): Promise<
	Readonly<{
		peer: DesktopHostedPeer;
		/** One connection ticket, spent by whatever it is sent with. */
		ticket: () => Promise<string>;
	}>
> {
	const origin = normalizeHostedOrigin(options.origin);
	const device = await options.store.loadDevice(origin);
	if (device === null)
		throw new DesktopRemotePairingRequiredError(
			'No paired device exists for this server origin.',
		);
	const pinnedHostKey = await options.store.loadPinnedHostKey(origin);
	if (pinnedHostKey === null)
		throw new DesktopRemotePairingRequiredError(
			'Server host identity is not pinned; explicit re-pairing is required.',
		);
	// A saved direct profile reaches the server's own signaling listener, which
	// presents a certificate the server minted for itself. That certificate
	// authenticates nothing here either: the pinned host key's signature over
	// the transport transcript does. Verification is disabled only for this
	// socket, exactly as it is when pairing with the same endpoint.
	const signal =
		classifyPairingOrigin(origin, options.hostedEndpoints) === 'direct'
			? Object.freeze({ ...options.signal, insecureTls: true })
			: options.signal;
	const peer = await connectDesktopHostedPeer({
		sessionOrigin: origin,
		scope: {
			kind: 'device',
			deviceId: device.deviceId,
			pinnedHostKey,
			signDeviceJoin: (payload) => options.store.signChallenge(origin, payload),
			...(options.expectedServerId === undefined
				? {}
				: { expectedServerId: options.expectedServerId }),
		},
		webrtcRuntimeRoot: options.webrtcRuntimeRoot,
		...(options.hostedEndpoints === undefined
			? {}
			: { hostedEndpoints: options.hostedEndpoints }),
		...(options.iceServers === undefined
			? {}
			: { iceServers: options.iceServers }),
		...(signal === undefined ? {} : { signal }),
		...(options.abort === undefined ? {} : { abort: options.abort }),
		...(options.onConnectionFailure === undefined
			? {}
			: { onConnectionFailure: options.onConnectionFailure }),
		...(options.onConnectionStatus === undefined
			? {}
			: { onConnectionStatus: options.onConnectionStatus }),
		...(options.onCandidatePair === undefined
			? {}
			: { onCandidatePair: options.onCandidatePair }),
		...(options.iceDisconnectLimitMs === undefined
			? {}
			: { iceDisconnectLimitMs: options.iceDisconnectLimitMs }),
		...(options.resolveDirectOriginAddresses === undefined
			? {}
			: {
					resolveDirectOriginAddresses: options.resolveDirectOriginAddresses,
				}),
	});
	return Object.freeze({
		peer,
		ticket: async () =>
			(
				await authenticateDevice({
					api: peer.api,
					deviceId: device.deviceId,
					origin,
					signChallenge: (signingInput) =>
						options.store.signChallenge(origin, signingInput),
				})
			).ticket,
	});
}

/** Reconnect a paired Desktop to a hosted server and return the authenticated
 * application transport and bundle lane from that same verified peer. */
export async function connectDesktopHostedRemote(
	options: DesktopPairedPeerOptions &
		Readonly<{
			/** The native window this connection is for. A reconnect presenting the
			 * same id replaces that window's previous connection and no other. */
			windowId?: string;
		}>,
): Promise<DesktopHostedConnection> {
	const { peer, ticket } = await openPairedPeer(options);
	try {
		if (!(await peer.authenticate(await ticket(), options.windowId))) {
			throw new Error('Desktop reconnect was denied by the server.');
		}
		const hostContext = await peer.api.postJson<unknown>(
			'/api/host-context',
			{},
		);
		const application = peer.channels.get('application')!;
		const transport = new HeadlessChannelTransport(application);
		transport.onStateChange((state) => {
			if (state === 'closed' || state === 'failed') peer.close();
		});
		return Object.freeze({
			transport,
			serverId: peer.serverId,
			hostContext,
		});
	} catch (error) {
		peer.close();
		if (
			error instanceof Error &&
			/^(?:remote device is revoked|remote device is not registered|the device is not trusted)\.?$/i.test(
				error.message,
			)
		)
			throw new DesktopRemotePairingRequiredError(error.message);
		throw error;
	}
}

/** What a paired Desktop may ask about a server's invites. */
export type DesktopInviteRequest =
	/** Whether the server's owner allows the account proved. Mints nothing. */
	| Readonly<{ action: 'access'; accountProof: string }>
	/** The host rechecks the confirmation just before sending it. */
	| Readonly<{
			action: 'enable';
			accountProof: string;
			check: (hostPublicKey: string) => void;
	  }>
	/** `again` says a person asked, which a server needs after a removal. */
	| Readonly<{ action: 'start'; again?: true; accountProof: string }>
	/** `inviteId` names the invite already stored, so it is kept while good. */
	| Readonly<{
			action: 'refresh';
			chainId: string;
			inviteId?: string;
			accountProof: string;
	  }>
	| Readonly<{ action: 'end'; chainId: string }>;

export type DesktopInviteAnswer =
	/** No invite when the one named is still good. */
	| Readonly<{ status: 'live'; invite?: ServerInvite }>
	| Readonly<{ status: 'ended'; deviceRemoved: boolean }>
	| Readonly<{ status: 'access'; access: AccountAccess; canEnable?: true }>
	/** The owner has not allowed this account. */
	| Readonly<{ status: 'consent-required' }>;

/**
 * Ask a paired server about its invites on a short peer of its own, so no
 * window's connection is involved and the invite key stays in this process.
 */
export async function requestDesktopInvite(
	options: DesktopPairedPeerOptions &
		Readonly<{ request: DesktopInviteRequest }>,
): Promise<
	Readonly<{
		answer: DesktopInviteAnswer;
		serverId: string;
		hostPublicKey: string;
	}>
> {
	const { peer, ticket } = await openPairedPeer(options);
	try {
		const { request } = options;
		const identity = {
			serverId: peer.serverId,
			hostPublicKey: peer.hostPublicKey.publicKey,
		};
		const token = await ticket();
		if (request.action === 'access' || request.action === 'enable') {
			if (request.action === 'enable') request.check(identity.hostPublicKey);
			const status = parseAccountAccessStatus(
				await peer.api.postJson(
					request.action === 'access'
						? ACCOUNT_ACCESS_STATUS_PATH
						: ACCOUNT_ACCESS_ENABLE_PATH,
					{
						accountProof: request.accountProof,
						ticket: token,
						...(request.action === 'access' ? { offer: true } : {}),
					},
				),
			);
			return {
				...identity,
				answer: {
					status: 'access',
					access: status.access,
					...(status.canEnable ? { canEnable: true as const } : {}),
				},
			};
		}
		const { action, ...body } = request;
		const value = await peer.api.postJson<Record<string, unknown> | null>(
			`/api/invites/${action}`,
			{ ...body, ticket: token },
		);
		return Object.freeze({ ...identity, answer: parseInviteAnswer(value) });
	} finally {
		peer.close();
	}
}

function parseInviteAnswer(
	value: Record<string, unknown> | null,
): DesktopInviteAnswer {
	if (value?.status === 'consent-required')
		return Object.freeze({ status: 'consent-required' });
	if (value?.status === 'ended')
		return Object.freeze({
			status: 'ended',
			deviceRemoved: value.deviceRemoved === true,
		});
	if (value?.status !== 'live')
		throw new Error('The server sent an answer Desktop cannot use.');
	return Object.freeze({
		status: 'live',
		...(value.invite === undefined
			? {}
			: { invite: parseServerInvite(value.invite) }),
	});
}

/**
 * Enrol this Desktop with an invite from a synced server. Nothing about this
 * device leaves it before the server has proved the host key the invite came
 * with. Resolves once the new device key is stored.
 */
export async function enrolDesktopByInvite(
	options: Readonly<{
		origin: string;
		serverId: string;
		hostPublicKey: string;
		invite: ServerInviteSuccessor;
		deviceName: string;
		store: DesktopDeviceCredentialStore;
		webrtcRuntimeRoot: string;
		hostedEndpoints?: HostedEndpoints;
		iceServers?: readonly HostedIceServer[];
		signal?: DesktopHostedSignalOptions;
		abort?: AbortSignal;
	}>,
): Promise<ServerInviteSuccessor> {
	const origin = normalizeHostedOrigin(options.origin);
	const pinnedHostKey = Object.freeze({
		algorithm: 'ed25519' as const,
		publicKey: options.hostPublicKey,
	});
	const peer = await connectDesktopHostedPeer({
		sessionOrigin: origin,
		scope: {
			kind: 'invite',
			inviteId: options.invite.inviteId,
			privateKey: options.invite.privateKey,
			pinnedHostKey,
			expectedServerId: options.serverId,
		},
		webrtcRuntimeRoot: options.webrtcRuntimeRoot,
		...(options.hostedEndpoints === undefined
			? {}
			: { hostedEndpoints: options.hostedEndpoints }),
		...(options.iceServers === undefined
			? {}
			: { iceServers: options.iceServers }),
		...(options.signal === undefined ? {} : { signal: options.signal }),
		...(options.abort === undefined ? {} : { abort: options.abort }),
	});
	try {
		const key = options.store.createDeviceKey(origin);
		const enrolled = parseInvitedEnrolmentResponse(
			await peer.api.postJson('/api/devices/enroll-invited', {
				deviceName: options.deviceName,
				publicKeyPem: key.publicKeyPem,
				proof: await signWithInvite(
					options.invite.privateKey,
					await inviteEnrolmentPayload({
						inviteId: options.invite.inviteId,
						clientNonce: peer.clientNonce,
						serverId: options.serverId,
						hostPublicKey: options.hostPublicKey,
						devicePublicKeyPem: key.publicKeyPem,
					}),
				),
			}),
		);
		await options.store.saveDeviceIdentity({
			deviceId: enrolled.deviceId,
			deviceName: enrolled.deviceName,
			origin,
			privateKey: key.keyRef,
			hostPin: pinnedHostKey,
		});
		return enrolled.successor;
	} finally {
		peer.close();
	}
}

export const DESKTOP_HOSTED_CONNECTION_LOST_MESSAGE =
	'The connection to the server was lost before it answered.';
const DESKTOP_HOSTED_CONNECTION_CLOSED_MESSAGE =
	'The hosted connection closed.';

/**
 * Turn raw ICE states into the transitions a user can act on. The first
 * `connected` is ordinary setup, not a recovery, so `recovered` is reported
 * only after a `degraded` it ends.
 *
 * The runtime keeps the peer `connected` while ICE is `disconnected`, however
 * long that lasts, so a server that has gone away would otherwise look alive
 * until some unrelated timeout. A path that stays disconnected past
 * `stallLimitMs` is reported once as stalled.
 */
export function createDesktopConnectionStatusReporter(
	report: (status: 'degraded' | 'recovered') => void,
	stall?: Readonly<{ limitMs: number; onStalled: () => void }>,
): Readonly<{
	observe: (iceState: string | undefined) => void;
	stop: () => void;
}> {
	let degraded = false;
	let stallTimer: ReturnType<typeof setTimeout> | undefined;
	const stop = () => {
		clearTimeout(stallTimer);
		stallTimer = undefined;
	};
	return Object.freeze({
		observe(iceState: string | undefined) {
			if (iceState === 'disconnected') {
				if (degraded) return;
				degraded = true;
				if (stall !== undefined) {
					stallTimer = setTimeout(() => {
						stallTimer = undefined;
						stall.onStalled();
					}, stall.limitMs);
					stallTimer.unref?.();
				}
				report('degraded');
				return;
			}
			if ((iceState === 'connected' || iceState === 'completed') && degraded) {
				degraded = false;
				stop();
				report('recovered');
			}
		},
		stop,
	});
}

type ApiLaneChannel = Pick<WeriftChannel, 'addEventListener' | 'send'>;

/** The request/response and enrollment-push lane, plus the one way to fail
 * everything waiting on it when its peer is gone. */
export function createDesktopApiLane(channel: ApiLaneChannel): Readonly<{
	transport: RemoteApiTransport;
	fail: (error: Error) => void;
}> {
	let failure: Error | undefined;
	const pushWaiters = new Set<(error: Error) => void>();
	let sequence = 0;
	const pending = new Map<
		string,
		{
			resolve: (value: unknown) => void;
			reject: (error: Error) => void;
			timer: ReturnType<typeof setTimeout>;
		}
	>();
	const pushListeners = new Set<(message: EnrollmentPushMessage) => void>();
	channel.addEventListener('message', (event) => {
		let message: Record<string, unknown>;
		try {
			message = JSON.parse(String(event.data ?? '')) as Record<string, unknown>;
		} catch {
			return;
		}
		if (isEnrollmentPushMessage(message)) {
			let parsed: EnrollmentPushMessage;
			try {
				parsed = parseEnrollmentPushMessage(message);
			} catch {
				return;
			}
			for (const listener of pushListeners) listener(parsed);
			return;
		}
		if (message.type !== 'api-response' || typeof message.id !== 'string')
			return;
		const entry = pending.get(message.id);
		if (entry === undefined) return;
		pending.delete(message.id);
		clearTimeout(entry.timer);
		if (message.ok === true) entry.resolve(message.body);
		else
			entry.reject(
				new Error(
					typeof message.error === 'string'
						? message.error
						: 'Terminay rejected the request.',
				),
			);
	});
	const fail = (error: Error) => {
		if (failure !== undefined) return;
		failure = error;
		for (const [id, entry] of pending) {
			pending.delete(id);
			clearTimeout(entry.timer);
			entry.reject(error);
		}
		for (const reject of [...pushWaiters]) reject(error);
	};
	channel.addEventListener('close', () =>
		fail(new Error(DESKTOP_HOSTED_CONNECTION_CLOSED_MESSAGE)),
	);
	const transport: RemoteApiTransport = {
		postJson<TResponse>(pathname: string, body: unknown): Promise<TResponse> {
			if (failure !== undefined) return Promise.reject(failure);
			if (
				typeof pathname !== 'string' ||
				!pathname.startsWith('/api/') ||
				pathname.length > 128
			) {
				return Promise.reject(
					new TypeError('Desktop hosted API endpoint is invalid.'),
				);
			}
			const id = `desktop-${++sequence}-${randomBytes(6).toString('base64url')}`;
			return new Promise<TResponse>((resolve, reject) => {
				const timer = setTimeout(() => {
					pending.delete(id);
					reject(new Error('The server did not answer in time.'));
				}, API_TIMEOUT_MS);
				timer.unref?.();
				pending.set(id, {
					resolve: resolve as (value: unknown) => void,
					reject,
					timer,
				});
				try {
					channel.send(
						JSON.stringify({ type: 'api-request', id, pathname, body }),
					);
				} catch (error) {
					pending.delete(id);
					clearTimeout(timer);
					reject(error instanceof Error ? error : new Error(String(error)));
				}
			});
		},
		waitForEnrollmentDecision(approvalId, options) {
			return new Promise<EnrollmentPushMessage>((resolve, reject) => {
				if (failure !== undefined) {
					reject(failure);
					return;
				}
				if (options.signal?.aborted) {
					reject(new Error(DESKTOP_PAIRING_CANCELLED_MESSAGE));
					return;
				}
				const settle = () => {
					pushListeners.delete(listener);
					pushWaiters.delete(onLaneFailure);
					clearTimeout(timer);
				};
				const onLaneFailure = (error: Error) => {
					settle();
					reject(error);
				};
				const timer = setTimeout(
					() => {
						settle();
						reject(
							new Error(
								'The pairing request expired before it was approved. Scan a fresh QR code.',
							),
						);
					},
					Math.max(1_000, options.expiresAt - Date.now() + 5_000),
				);
				timer.unref?.();
				const listener = (message: EnrollmentPushMessage) => {
					if (message.approvalId !== approvalId) return;
					settle();
					resolve(message);
				};
				pushListeners.add(listener);
				pushWaiters.add(onLaneFailure);
				options.signal?.addEventListener(
					'abort',
					() => {
						settle();
						reject(new Error(DESKTOP_PAIRING_CANCELLED_MESSAGE));
					},
					{ once: true },
				);
			});
		},
	};
	return Object.freeze({ transport, fail });
}

/** The server refused this window because the device already holds every
 * window it may. Nothing was closed to make room; retrying changes nothing
 * until one of the device's windows closes. */
export class DesktopWindowLimitError extends Error {
	readonly code = 'window-limit';
	constructor(message: string) {
		super(message);
		this.name = 'DesktopWindowLimitError';
	}
}

const WINDOW_LIMIT_FALLBACK =
	'This device already has as many windows connected to this server as it allows. Close one to open another.';

function authenticateApplication(
	control: WeriftChannel,
	ticket: string,
	windowId?: string,
): Promise<boolean> {
	const id = `auth-${randomBytes(6).toString('base64url')}`;
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => {
			control.removeEventListener('message', listener);
			reject(new Error('The server did not confirm the workspace in time.'));
		}, API_TIMEOUT_MS);
		timer.unref?.();
		const listener = (event: Record<string, unknown>) => {
			let message: Record<string, unknown>;
			try {
				message = JSON.parse(String(event.data ?? '')) as Record<
					string,
					unknown
				>;
			} catch {
				return;
			}
			if (message.type !== 'application-authenticated' || message.id !== id)
				return;
			control.removeEventListener('message', listener);
			clearTimeout(timer);
			if (message.ok !== true && message.code === 'window-limit') {
				reject(
					new DesktopWindowLimitError(
						typeof message.error === 'string' &&
							message.error.length > 0 &&
							message.error.length <= 300
							? message.error
							: WINDOW_LIMIT_FALLBACK,
					),
				);
				return;
			}
			resolve(message.ok === true);
		};
		control.addEventListener('message', listener);
		// Which window this is travels here, on the authenticated lane beside
		// the ticket. It never passes through signaling.
		control.send(
			JSON.stringify({
				type: 'application-auth',
				id,
				ticket,
				...(windowId === undefined ? {} : { windowId }),
			}),
		);
	});
}

function asHeadlessChannel(channel: WeriftChannel): HeadlessDataChannel {
	const listeners = new Set<
		(state: HeadlessDataChannel['readyState']) => void
	>();
	const emit = () => {
		for (const listener of listeners) listener(mapState(channel.readyState));
	};
	channel.addEventListener('open', emit);
	channel.addEventListener('close', emit);
	channel.addEventListener('error', emit);
	return {
		get label() {
			return channel.label ?? 'application';
		},
		get readyState() {
			return mapState(channel.readyState);
		},
		get bufferedAmount() {
			return typeof channel.bufferedAmount === 'number'
				? channel.bufferedAmount
				: 0;
		},
		get maxMessageBytes() {
			return readSctpMaxMessageBytes(channel as never);
		},
		send(frame) {
			if (channel.readyState !== 'open')
				throw new Error('Desktop hosted data channel is not open.');
			channel.send(frame);
		},
		close() {
			channel.close?.();
		},
		onMessage(listener) {
			const handler = (event: Record<string, unknown>) => {
				const value = event.data;
				const frame =
					value instanceof ArrayBuffer
						? new Uint8Array(value)
						: ArrayBuffer.isView(value)
							? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
							: value instanceof Uint8Array
								? value
								: undefined;
				if (frame) listener(frame);
			};
			channel.addEventListener('message', handler);
			return () => channel.removeEventListener('message', handler);
		},
		onStateChange(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}

function mapState(state: string): HeadlessDataChannel['readyState'] {
	if (state === 'open') return 'open';
	if (state === 'connecting') return 'connecting';
	if (state === 'closing') return 'closing';
	return 'closed';
}

function openSignalSocket(
	signalingUrl: string,
	origin: string,
	signal: DesktopHostedSignalOptions | undefined,
): WebSocket {
	const url = new URL(signalingUrl);
	const connectUrl = signal?.connectHost
		? `${url.protocol}//${url.port ? `${signal.connectHost}:${url.port}` : signal.connectHost}${url.pathname}`
		: signalingUrl;
	const socketOptions: WebSocket.ClientOptions & { servername?: string } = {
		headers: { Host: url.host },
		origin,
		servername: url.hostname,
	};
	if (signal?.insecureTls === true) socketOptions.rejectUnauthorized = false;
	const socket = new WebSocket(connectUrl, socketOptions);
	socket.on('error', () => undefined);
	return socket;
}

function isLoopbackHost(host: string | undefined): boolean {
	return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

function normalizeHostedOrigin(value: string): string {
	let parsed: URL;
	try {
		parsed = new URL(value);
	} catch {
		throw new TypeError('Desktop hosted origin is invalid.');
	}
	if (
		parsed.username ||
		parsed.password ||
		parsed.pathname !== '/' ||
		parsed.search ||
		parsed.hash
	) {
		throw new TypeError('Desktop hosted origin must be an exact origin.');
	}
	if (parsed.protocol !== 'https:' && !isHostedDesktopOrigin(parsed.origin)) {
		throw new TypeError('Desktop hosted origin must use HTTPS.');
	}
	return parsed.origin;
}
