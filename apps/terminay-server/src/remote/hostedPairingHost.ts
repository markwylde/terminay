import {
	constants,
	createPrivateKey,
	randomBytes,
	sign,
	verify, createHash } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { gzipSync } from 'node:zlib';
import {
	ACCOUNT_ACCESS_ENABLE_PATH,
	ACCOUNT_ACCESS_STATUS_PATH,
	ACCOUNT_ACCESS_VERSION,
	type AccountAccessStatus,
	accountAccessCode,
	isAccountProof,
	AUTHENTICATED_WEBRTC_TRANSPORT_VERSION,
	type AuthenticatedWebRtcTransportScope,
	type ByteTransport,
	createAuthenticatedWebRtcPairingAuthenticator,
	createAuthenticatedWebRtcTransportTranscript,
	deriveMatchCode,
	deviceJoinProofPayload,
	type EnrollmentPushMessage,
	extractAuthenticatedWebRtcFingerprints,
	inviteEnrolmentPayload,
	inviteJoinPayload,
	inviteRefusalPayload,
	isServerInviteId,
	type HostedEndpoints,
	isDeviceJoinProof,
	matchHostedSessionOrigin,
	revokedDeviceRefusalPayload,
	SERVER_SUMMARY_PATH,
	SERVER_SUMMARY_VERSION,
	type ServerSummary,
	serializeAuthenticatedWebRtcTransportTranscript,
	sha256Base64Url,
	verifyInviteSignature,
} from '@terminay/protocol';
import type {
	AuthenticatedClient,
	ServerConnectionLike,
} from '@terminay/server-core';
import {
	HeadlessChannelTransport,
	type HeadlessDataChannel,
	ServerInviteError,
} from '@terminay/server-core/remote';
import { WebSocket } from 'ws';
import {
	WEBSOCKET_PONG_LIMIT,
	type WebSocketPongLimitOptions,
} from '../webSocketPongLimit.js';
import {
	createDeviceHostReadyMessage,
	type HostedHostKey,
} from './hostedHostKey.js';
import {
	deriveHostedPairingSecrets,
	hostedSessionId,
	hostedSignalingUrl,
} from './hostedPairingSecrets.js';
import {
	type AdvertisedIceAddress,
	collectHostIceAddresses,
	createDeviceReplacementChain,
	createHandshakeJoinQueue,
	DEVICE_HOST_AVAILABILITY_MS,
	deviceHostRefreshDelayMs,
	type HostedIceServer,
	type HostedLivePeer,
	HostedLivePeerRegistry,
	HostedPeerLifecycle,
	hostedPeerConfiguration,
	type HostedDevicePresence,
	MAX_LIVE_WINDOWS_PER_DEVICE,
	type PinnedIcePortRange,
	readWindowId,
	windowClientId,
	requiredLaneClosed,
	resolveIceRecoveryGraceMs,
	selectedIceCandidatePair,
} from './hostedPeerLifecycle.js';
import {
	createHostedStreamDiagnostics,
	frameByteLength,
} from './hostedStreamDiagnostics.js';
import {
	dropSocketWhenSilent,
	REGISTER_TIMEOUT_MS,
	SIGNALING_RETRY_MS,
	SIGNALING_SILENCE_MS,
	SignalingFailure,
	signalingFailureClass,
	signalingRetryDelayMs,
} from './hostedSignalingRecovery.js';
import { advertisedPairingUrlClass } from './publicPairingUrl.js';
import {
	loadSelectedSecureWeriftRuntime,
	type SecureWeriftRuntimeModule,
} from './secureWeriftRuntime.js';
import type {
	ServerPairingHandoff,
	ServerRemoteExposure,
} from './serverExposure.js';
import {
	SUMMARY_LINGER_MS,
	type SummaryPeerHold,
	SummaryPeerRegistry,
} from './summaryPeers.js';
import {
	bindUiArchiveChannels,
	readSctpMaxMessageBytes,
	safeChannelSend,
	type UiArchiveDataChannel,
} from './uiArchiveTransfer.js';

export type {
	AdvertisedIceAddress,
	HostedIceServer,
	PinnedIcePortRange,
} from './hostedPeerLifecycle.js';
export {
	collectHostIceAddresses,
	createHandshakeJoinQueue,
	DEFAULT_HOSTED_ICE_SERVERS,
	DEFAULT_ICE_RECOVERY_GRACE_MS,
	DEVICE_HOST_AVAILABILITY_MS,
	DEVICE_REFRESH_LEAD_MS,
	deviceHostRefreshDelayMs,
	HostedLivePeerRegistry,
	HostedPeerLifecycle,
	hostedPeerConfiguration,
	parseHostedIceServers,
	REQUIRED_LANES,
	requiredLaneClosed,
	resolveHostedIceServers,
	resolveIceRecoveryGraceMs,
} from './hostedPeerLifecycle.js';

const CHANNELS = [
	'api',
	'asset',
	'control',
	'application',
	'terminal',
	'assets',
] as const;

type WeriftIceCandidate = Readonly<{
	candidate?: string;
	sdpMLineIndex?: number | null;
	sdpMid?: string | null;
	toJSON?: () => WeriftIceCandidate;
}>;
type WeriftPeer = {
	readonly connectionState?: string;
	readonly iceConnectionState?: string;
	readonly iceGatheringState?: string;
	readonly signalingState?: string;
	getStats?: () => Promise<
		ReadonlyMap<string, Readonly<Record<string, unknown>>>
	>;
	readonly localDescription:
		| Readonly<{ sdp?: string; type?: string }>
		| null
		| undefined;
	addEventListener(
		type: string,
		listener: (event: Record<string, unknown>) => void,
	): void;
	addIceCandidate(
		candidate: Readonly<{ candidate: string; sdpMid: string }>,
	): Promise<void>;
	close(): void;
	createDataChannel(
		label: string,
		options?: { readonly ordered?: boolean },
	): WeriftDataChannel;
	createOffer(): Promise<Readonly<{ sdp?: string; type?: string }>>;
	setLocalDescription(
		description: Readonly<{ sdp?: string; type?: string }>,
	): Promise<void>;
	setRemoteDescription(
		description: Readonly<{ sdp: string; type: string }>,
	): Promise<void>;
};
type WeriftDataChannel = {
	readonly bufferedAmount?: number;
	readonly label?: string;
	readonly readyState: string;
	addEventListener(
		type: string,
		listener: (event: Record<string, unknown>) => void,
	): void;
	close?(): void;
	removeEventListener(
		type: string,
		listener: (event: Record<string, unknown>) => void,
	): void;
	send(data: string | Uint8Array): void;
};

export type MinimalArchive = Readonly<{ bundleId: string; bytes: Uint8Array }>;

export type HostedConnectedPeer = Readonly<{
	connectionId: string;
	deviceId: string;
	deviceName: string;
	/** The client window this connection belongs to; empty for a client that
	 * names none. */
	windowId: string;
	/** True when the device had no live window on this server before this
	 * one, across every pairing host sharing a presence. A window replacing
	 * its own previous connection is never the first. */
	firstWindowOfDevice: boolean;
}>;

export interface HostedPairingHostOptions {
	readonly acceptApplication?: (
		transport: ByteTransport,
		client: AuthenticatedClient,
	) => ServerConnectionLike;
	readonly getUiArchive?: () => Promise<MinimalArchive> | MinimalArchive;
	/** Start even while signaling cannot be reached, and keep registering. A
	 * refusal still fails the start. */
	readonly retryInitialRegistration?: boolean;
	/** Overrides of the signaling recovery timings, for tests. */
	readonly signalingRegisterTimeoutMs?: number;
	readonly signalingRetryMs?: number;
	readonly signalingSilenceMs?: number;
	/** Reads this server's summary (ADR-0236). Without it the server offers
	 * none. */
	readonly readSummary?: () => Promise<ServerSummary>;
	/** Shared by a server's pairing hosts, so its limits cover them together. */
	readonly summaryPeers?: SummaryPeerRegistry;
	readonly handoff: ServerPairingHandoff;
	readonly hostKey: HostedHostKey;
	readonly persistDevices: (
		devices: ReturnType<ServerRemoteExposure['devices']['list']>,
	) => void;
	readonly remote: ServerRemoteExposure;
	readonly serverId: string;
	/** Relay session id for saved-device reconnect. Defaults to the id carried
	 * by a hosted session origin's first label; a self-hosted direct endpoint
	 * supplies one derived from its own origin instead. */
	readonly sessionId?: string;
	/** App Server and Session Server this server advertises (ADR-0136).
	 * Production when absent. */
	readonly hostedEndpoints?: HostedEndpoints;
	readonly signal?: Readonly<{
		readonly connectHost?: string;
		readonly insecureTls?: boolean;
		/**
		 * The connect host redirects the signaling socket only.
		 *
		 * A server that serves its own signaling endpoint reaches it over the
		 * loopback interface, but the media path it offers is the one a remote
		 * client has to use. Without this, dialling its own relay would narrow
		 * ICE to `127.0.0.1` and every candidate it advertised would be
		 * unreachable from anywhere but the box itself.
		 */
		readonly signalingOnlyConnectHost?: boolean;
	}>;
	readonly webrtcRuntimeRoot: string;
	/** Test seam only. Production leaves this unset so the selected,
	 * integrity-verified artifact is the only runtime that can be loaded. */
	readonly loadRuntime?: (
		runtimeRoot: string,
	) => Promise<SecureWeriftRuntimeModule>;
	readonly iceServers?: readonly HostedIceServer[];
	readonly resolveIceServers?: () => readonly HostedIceServer[];
	/** An address and UDP port an administrator forwarded to this server, added
	 * to the gathered candidates rather than replacing them. */
	readonly advertiseAddress?: AdvertisedIceAddress;
	/** Confines every candidate to a published run of UDP ports, with or
	 * without an advertised address. */
	readonly icePortRange?: PinnedIcePortRange;
	readonly iceRecoveryGraceMs?: number;
	/** How long an invited peer has to open its channels. */
	readonly invitedOpenTimeoutMs?: number;
	readonly rotateHandoff?: () =>
		| ServerPairingHandoff
		| Promise<ServerPairingHandoff>;
	/** Serialize refresh plus relay registration across hosted/direct modes. */
	readonly serializePairingRefresh?: (
		operation: () => Promise<void>,
	) => Promise<void>;
	readonly onHandoff?: (handoff: ServerPairingHandoff) => void;
	readonly onPeerConnected?: (peer: HostedConnectedPeer) => void;
	/** Shared by a server's pairing hosts, so each knows whether a device is
	 * already connected through the other. */
	readonly devicePresence?: HostedDevicePresence;
	readonly onPeerDisconnected?: (connectionId: string) => void;
	readonly onDiagnostic?: (event: HostedPairingDiagnostic) => void;
}

export type HostedPairingDiagnostic = Readonly<{
	readonly type:
		| 'advertised'
		| 'registered'
		| 'signaling-closed'
		| 'rotated'
		| 'reregistered'
		| 'client-join'
		| 'failed'
		| 'peer-state'
		| 'ice-grace'
		| 'channel-state'
		| 'application-lane'
		| 'peer-closed'
		| 'approval-pending'
		| 'candidate-pair'
		| 'ice-range-exhausted';
	readonly scope?: 'pairing' | 'device';
	/** Pending approval metadata: the code is shown on both devices, never secret. */
	readonly approvalId?: string;
	readonly deviceName?: string;
	readonly matchCode?: string;
	readonly expiresAt?: string;
	readonly advertisedUrlClass?: 'manager' | 'session' | 'direct' | 'other';
	readonly signalingHostClass?: 'terminay-session' | 'loopback' | 'other';
	readonly closeCode?: number;
	readonly closeReasonClass?: string;
	readonly remainingMs?: number;
	readonly cause?: string;
	readonly peerState?: string | undefined;
	readonly iceState?: string | undefined;
	readonly iceGracePhase?: 'started' | 'cleared' | 'expired';
	readonly channel?:
		| 'api'
		| 'asset'
		| 'assets'
		| 'application'
		| 'control'
		| 'terminal';
	readonly channelState?: string | undefined;
	readonly inboundFrames?: number;
	readonly outboundFrames?: number;
	readonly inboundBytes?: number;
	readonly outboundBytes?: number;
	readonly lastInboundAgeMs?: number | null;
	readonly lastOutboundAgeMs?: number | null;
	readonly firstInboundAgeMs?: number | null;
	readonly firstOutboundAgeMs?: number | null;
	readonly liveGenerationCount?: number;
	readonly hangup?: boolean;
	readonly inboundKind?:
		| 'bytes'
		| 'blob'
		| 'string'
		| 'empty'
		| 'other'
		| undefined;
	readonly droppedFrames?: number;
	readonly droppedClass?: 'bytes' | 'blob' | 'string' | 'empty' | 'other';
	readonly sendFailures?: number;
	readonly sendFailure?: boolean;
	readonly first?: 'inbound' | 'outbound';
	readonly summary?: boolean;
	readonly reasonClass?: string;
	readonly bufferedAmount?: number;
	readonly localType?: string;
	readonly protocol?: string;
	readonly remoteType?: string;
	readonly pairState?: string;
}>;

export interface HostedPairingHost {
	readonly close: () => Promise<void>;
	/** Close every live window of one device without revoking it. Resolves
	 * with how many were closed. */
	readonly closeDevice: (deviceId: string) => Promise<number>;
	/** Mint and advertise a replacement one-time pairing room. Live peers stay up. */
	readonly mintPairing: () => Promise<void>;
	/** Wait for approval-triggered room rotation and relay re-registration. */
	readonly waitForPairingRefresh: () => Promise<void>;
}

const PAIRING_REFRESH_LEAD_MS = 15_000;
/** How long a lane's own close may take to retire a finished peer, and a
 * refusal already sent may take to reach its client. */
const ENDED_CONNECTION_LINGER_MS = 1_000;
/** In-progress handshakes across every room and device session. */
export const MAX_CONCURRENT_HANDSHAKES = 4;
/** A handshake that has not consumed a ticket by then is closed. */
export const HANDSHAKE_TIMEOUT_MS = 60_000;
/** An invite admits one holder at a time, so one that never opens a channel may
 * not keep the next one out for the whole of that. */
export const INVITED_OPEN_TIMEOUT_MS = 20_000;
const DEVICE_JOIN_NONCE_LIFETIME_MS = 2 * 60_000;
const SUMMARY_REQUEST_ID_MAX = 64;

type HandshakeEntry = {
	readonly key: string;
	readonly generation: number;
	readonly peerId: string;
	/** Joined with a server invite rather than a registered device key. */
	readonly invited: boolean;
	peer: WeriftPeer | undefined;
	timer: ReturnType<typeof setTimeout> | undefined;
	retired: boolean;
};

export async function startHostedPairingHost(
	options: HostedPairingHostOptions,
): Promise<HostedPairingHost> {
	const sessionId =
		options.sessionId ??
		hostedSessionId(options.handoff.sessionOrigin, options.hostedEndpoints);
	const signalingUrl = hostedSignalingUrl(options.handoff.sessionOrigin);
	const signalingHostClass = classifySignalingHost(
		options.handoff.sessionOrigin,
		options.hostedEndpoints,
	);
	const runtime = await (
		options.loadRuntime ?? loadSelectedSecureWeriftRuntime
	)(options.webrtcRuntimeRoot);
	const Peer = runtime.RTCPeerConnection as unknown as new (
		configuration?: Record<string, unknown>,
	) => WeriftPeer;
	const archive = options.getUiArchive
		? await options.getUiArchive()
		: createMinimalUiArchive();
	const livePeers = new HostedLivePeerRegistry(options.devicePresence);
	const summaryPeers = options.summaryPeers ?? new SummaryPeerRegistry();
	/** Those that reached the server through this host. */
	const ownSummaryPeers = new Set<SummaryPeerHold>();
	/** Whether this endpoint's relay pings, learnt from any of its sockets. */
	const relayLiveness = { pings: false };
	const joinQueue = createHandshakeJoinQueue();
	const deviceReplacements = createDeviceReplacementChain();
	const apiChannelsByPeer = new Map<string, WeriftDataChannel>();
	const context = {
		archive,
		options,
		livePeers,
		apiChannelsByPeer,
		replaceDevicePeer: deviceReplacements.run,
	};
	let handshakeGeneration = 0;
	const handshakes = new Map<string, HandshakeEntry>();
	const seenDeviceJoinNonces = new Map<string, number>();
	let pairingSocket: WebSocket | undefined;
	let deviceSocket: WebSocket | undefined;
	let pairingGeneration = 0;
	let deviceGeneration = 0;
	let pairingRefreshTimer: ReturnType<typeof setTimeout> | undefined;
	let deviceRefreshTimer: ReturnType<typeof setTimeout> | undefined;
	let pairingReady = false;
	let deviceReady = false;
	let currentHandoff = options.handoff;
	let closed = false;
	let deviceExpiresAt = Date.now() + DEVICE_HOST_AVAILABILITY_MS;
	let pairingRefreshChain = Promise.resolve();
	let deviceRefreshChain = Promise.resolve();
	// Successful registrations and consecutive failures of each scope.
	let pairingRegistrations = 0;
	let deviceRegistrations = 0;
	let pairingFailures = 0;
	let deviceFailures = 0;
	// The failure of the latest pairing refresh, kept so an explicit mint can
	// report it while the host keeps retrying in the background.
	let lastPairingFailure: unknown;

	const diagnose = (event: HostedPairingDiagnostic) => {
		options.onDiagnostic?.(event);
	};

	// Revocation is the device's, so it closes every window the device has
	// open here. Nothing else closes a window on another window's behalf.
	const closeDevicePeers = async (deviceId: string): Promise<number> => {
		const retired = await livePeers.closeDevice(deviceId);
		for (const live of retired) {
			diagnose({ type: 'peer-closed', reasonClass: 'device-closed' });
			if (live.connectionId !== undefined)
				options.onPeerDisconnected?.(live.connectionId);
		}
		return retired.length;
	};
	const stopRevocationWatch =
		options.remote.onDeviceRevoked?.((deviceId) => {
			summaryPeers.closeDevice(deviceId);
			void deviceReplacements
				.run(deviceId, () => closeDevicePeers(deviceId))
				.catch((error) => {
					console.error(error instanceof Error ? error.message : error);
				});
		}) ?? (() => undefined);

	// Approval decisions arrive from the exposure surface, not from the peer.
	// Push the outcome to the peer that asked, and only to that peer.
	const stopApprovalPush = options.remote.onApprovalResolved((resolution) => {
		const channel = apiChannelsByPeer.get(resolution.approval.peerId);
		if (resolution.outcome === 'approved') {
			options.persistDevices(options.remote.devices.list());
		}
		// A decision retires this one-time handoff, not a later peer-auth callback.
		// Rotate even if Desktop closes its pairing peer before completing setup.
		if (resolution.outcome === 'approved' || resolution.outcome === 'denied')
			void refreshPairing(
				resolution.outcome === 'approved' ? 'consumed' : 'denied',
			);
		if (channel === undefined) return;
		const message: EnrollmentPushMessage =
			resolution.outcome === 'approved'
				? {
						type: 'enrollment-approved',
						approvalId: resolution.approval.approvalId,
						deviceId: resolution.deviceId,
						deviceName: resolution.deviceName,
						ticket: resolution.ticket,
					}
				: {
						type: 'enrollment-denied',
						approvalId: resolution.approval.approvalId,
						reason: resolution.outcome,
					};
		try {
			safeChannelSend(channel, JSON.stringify(message));
		} catch (error) {
			logHostError(error);
		}
	});

	// An ended chain admits nobody, including a peer already part-way in.
	const stopInviteWatch = options.remote.invites.onEnded(() => {
		for (const entry of [...handshakes.values()])
			if (entry.invited) retireHandshake(entry, 'invite-ended');
	});

	const retireHandshake = (entry: HandshakeEntry, reasonClass: string) => {
		if (entry.retired) return;
		entry.retired = true;
		clearTimeout(entry.timer);
		if (handshakes.get(entry.key) === entry) handshakes.delete(entry.key);
		options.remote.cancelPendingApprovalsForPeer(entry.peerId);
		apiChannelsByPeer.delete(entry.peerId);
		try {
			entry.peer?.close();
		} catch {
			/* Best effort while dropping an unfinished handshake. */
		}
		diagnose({ type: 'peer-closed', reasonClass });
	};

	const close = async () => {
		if (closed) return;
		closed = true;
		stopApprovalPush();
		stopRevocationWatch();
		stopInviteWatch();
		clearTimeout(pairingRefreshTimer);
		clearTimeout(deviceRefreshTimer);
		for (const entry of [...handshakes.values()])
			retireHandshake(entry, 'host-stopped');
		for (const hold of [...ownSummaryPeers]) hold.end('host-stopped');
		await livePeers.closeAll();
		pairingGeneration += 1;
		deviceGeneration += 1;
		closeSocket(pairingSocket);
		closeSocket(deviceSocket);
	};

	async function addHandshakePeer(
		socket: WebSocket,
		scope: SignalScope,
	): Promise<void> {
		// A join holds only a handshake slot for its own room or device session.
		// The device's live peer, if any, stays untouched until this joiner has
		// consumed a valid ticket: an unauthenticated `device-join` must never
		// be able to disconnect a paired device.
		const key = handshakeKey(scope);
		const previous = handshakes.get(key);
		// One invite admits one device, so a second holder waits its turn
		// instead of ending the first one's handshake.
		if (previous !== undefined && scope.kind === 'invite') {
			refuseInvite(socket, scope);
			return;
		}
		if (previous !== undefined) retireHandshake(previous, 'replaced-by-rejoin');
		if (handshakes.size >= MAX_CONCURRENT_HANDSHAKES) {
			diagnose({
				type: 'failed',
				scope: diagnosticScope(scope),
				cause: 'handshake-limit',
			});
			return;
		}
		const generation = ++handshakeGeneration;
		const entry: HandshakeEntry = {
			key,
			generation,
			peerId: `peer-${randomBytes(12).toString('base64url')}`,
			invited: scope.kind === 'invite',
			peer: undefined,
			timer: undefined,
			retired: false,
		};
		handshakes.set(key, entry);
		const allow = (ms: number) => {
			clearTimeout(entry.timer);
			entry.timer = setTimeout(
				() => retireHandshake(entry, 'handshake-timeout'),
				ms,
			);
			entry.timer.unref?.();
		};
		allow(
			entry.invited
				? (options.invitedOpenTimeoutMs ?? INVITED_OPEN_TIMEOUT_MS)
				: HANDSHAKE_TIMEOUT_MS,
		);
		let summaryHold: SummaryPeerHold | undefined;
		const releaseSummary = () => {
			if (summaryHold === undefined) return;
			summaryHold.release();
			ownSummaryPeers.delete(summaryHold);
		};
		/** Turn this handshake into a summary peer, which frees its slot. */
		const admitSummary = (
			deviceId: string,
			peer: WeriftPeer,
		): SummaryPeerHold => {
			if (entry.retired || closed)
				throw new Error('This connection has been closed.');
			const hold = summaryPeers.admit(deviceId, (reasonClass) => {
				ownSummaryPeers.delete(hold!);
				apiChannelsByPeer.delete(entry.peerId);
				try {
					peer.close();
				} catch {
					/* One peer that will not close must not keep the rest open. */
				}
				diagnose({ type: 'peer-closed', reasonClass });
			});
			clearTimeout(entry.timer);
			if (hold === undefined) {
				entry.timer = setTimeout(
					() => retireHandshake(entry, 'summary-limit'),
					SUMMARY_LINGER_MS,
				);
				entry.timer.unref?.();
				throw new Error('This server is answering as many devices as it can.');
			}
			entry.timer = undefined;
			handshakes.delete(key);
			ownSummaryPeers.add(hold);
			summaryHold = hold;
			return hold;
		};
		let next: WeriftPeer;
		try {
			next = await startPeer(
				Peer,
				socket,
				scope,
				entry.peerId,
				context,
				async (connection, peer, replaced) => {
					// The host stopped, or this handshake was retired, while the
					// device was authenticating. Retire it rather than leaving an
					// untracked live connection: nothing else would close it.
					if (entry.retired || closed) {
						void connection.close();
						next.close();
						diagnose({
							type: 'peer-closed',
							reasonClass: closed
								? 'host-stopped'
								: 'retired-during-authentication',
						});
						return;
					}
					clearTimeout(entry.timer);
					entry.timer = undefined;
					handshakes.delete(key);
					if (replaced !== undefined) {
						diagnose({
							type: 'peer-closed',
							reasonClass: 'replaced-by-rejoin',
						});
						// Report the retirement here rather than relying on the native
						// datachannel emitting `close` before its peer is torn down.
						if (replaced.connectionId !== undefined) {
							options.onPeerDisconnected?.(replaced.connectionId);
						}
					}
					const firstWindowOfDevice =
						replaced === undefined &&
						livePeers.presence.count(peer.deviceId) === 0;
					livePeers.set(
						peer.deviceId,
						{
							peer: next,
							connection,
							connectionId: peer.connectionId,
						},
						peer.windowId,
					);
					options.onPeerConnected?.({ ...peer, firstWindowOfDevice });
				},
				(deviceId, retired) => {
					if (deviceId !== undefined) livePeers.drop(deviceId, retired);
					releaseSummary();
					if (!entry.retired && handshakes.get(key) === entry)
						retireHandshake(entry, 'peer-failed');
					apiChannelsByPeer.delete(entry.peerId);
					options.remote.cancelPendingApprovalsForPeer(entry.peerId);
				},
				() => {
					if (entry.invited && !entry.retired && handshakes.get(key) === entry)
						allow(HANDSHAKE_TIMEOUT_MS);
				},
				admitSummary,
			);
		} catch (error) {
			retireHandshake(entry, 'offer-failed');
			throw error;
		}
		entry.peer = next;
		if (closed || entry.retired) {
			retireHandshake(entry, 'replaced-by-rejoin');
			next.close();
		}
	}

	function assertFreshJoinNonce(clientNonce: string): void {
		const now = Date.now();
		for (const [nonce, expiresAt] of seenDeviceJoinNonces) {
			if (expiresAt <= now) seenDeviceJoinNonces.delete(nonce);
		}
		if (seenDeviceJoinNonces.has(clientNonce))
			throw new Error('Hosted signaling device join was replayed.');
	}

	/** Called only once a proof over the nonce has verified. */
	function rememberJoinNonce(clientNonce: string): void {
		if (seenDeviceJoinNonces.size >= 1_024) seenDeviceJoinNonces.clear();
		seenDeviceJoinNonces.set(
			clientNonce,
			Date.now() + DEVICE_JOIN_NONCE_LIFETIME_MS,
		);
	}

	/** Tell a proven holder that its invite will not be accepted, so it can
	 * tell that apart from a server that is not there. */
	function refuseInvite(
		socket: WebSocket,
		scope: Extract<SignalScope, { kind: 'invite' }>,
	): void {
		const inviteRefusal = sign(
			null,
			inviteRefusalPayload({
				sessionId: scope.sessionId,
				inviteId: scope.deviceId,
				clientNonce: scope.clientNonce,
			}),
			createPrivateKey(options.hostKey.privateKeyPem),
		).toString('base64url');
		socket.send(
			JSON.stringify(signalMessage(scope, 'offer', { inviteRefusal })),
		);
	}

	async function handleInviteJoin(
		inviteId: string,
		clientNonce: string,
		proof: unknown,
		socket: WebSocket,
	): Promise<void> {
		const invite = options.remote.invites.lookup(inviteId);
		if (invite === undefined)
			throw new Error('Hosted signaling device join names an unknown invite.');
		assertFreshJoinNonce(clientNonce);
		if (
			!(await verifyInviteSignature(
				invite.publicKey,
				inviteJoinPayload({ sessionId, inviteId, clientNonce }),
				proof,
			))
		)
			throw new Error('Hosted signaling invite proof does not verify.');
		assertFreshJoinNonce(clientNonce);
		rememberJoinNonce(clientNonce);
		const scope = {
			kind: 'invite',
			sessionId,
			deviceId: inviteId,
			clientNonce,
		} as const;
		await joinQueue.enqueue(async () => {
			// Read again: it may have been spent or ended while this waited.
			if (options.remote.invites.lookup(inviteId)?.state !== 'live') {
				refuseInvite(socket, scope);
				return;
			}
			await addHandshakePeer(socket, scope);
		});
	}

	function verifyDeviceJoinProof(
		deviceId: string,
		clientNonce: string,
		proof: unknown,
	): 'revoked' | 'active' {
		if (!isDeviceJoinProof(proof))
			throw new Error('Hosted signaling device join proof is invalid.');
		const device = options.remote.devices.get(deviceId);
		if (device === undefined) {
			throw new Error(
				'Hosted signaling device join names an unknown or revoked device.',
			);
		}
		assertFreshJoinNonce(clientNonce);
		const valid = verify(
			'sha256',
			Buffer.from(deviceJoinProofPayload({ sessionId, clientNonce })),
			{
				key: device.publicKeyPem,
				padding: constants.RSA_PKCS1_PSS_PADDING,
				saltLength: 32,
			},
			Buffer.from(proof, 'base64url'),
		);
		if (!valid)
			throw new Error('Hosted signaling device join proof does not verify.');
		rememberJoinNonce(clientNonce);
		return device.revokedAt === null ? 'active' : 'revoked';
	}

	async function handlePairingSignal(
		message: Record<string, unknown> | undefined,
		derived: ReturnType<typeof deriveHostedPairingSecrets>,
		socket: WebSocket,
		registered: ReturnType<typeof waitForSignalType>,
	): Promise<void> {
		if (!message || registered.handle(message)) return;
		if (message.type === 'client-join') {
			assertAuthenticatedTransportVersion(
				message.authenticatedTransportVersion,
			);
			if (message.roomId !== derived.pairingRoomId) {
				diagnose({
					type: 'failed',
					scope: 'pairing',
					cause: 'pairing-room-mismatch',
				});
				return;
			}
			try {
				options.remote.assertPairingAvailable(
					derived.pairingRoomId,
					derived.pairingToken,
				);
			} catch {
				// The relay owns the client websocket and is responsible for returning
				// its join rejection to that client. Never emit an invented signaling
				// message or close this room socket: that would disrupt valid peers.
				diagnose({
					type: 'failed',
					scope: 'pairing',
					cause: 'pairing-room-unavailable',
				});
				return;
			}
			diagnose({ type: 'client-join', scope: 'pairing' });
			const clientNonce = parseClientNonce(message.clientNonce);
			await joinQueue.enqueue(() =>
				addHandshakePeer(socket, {
					kind: 'pairing',
					roomId: derived.pairingRoomId,
					clientNonce,
					pairingSecret: derived.qrSecret,
				}),
			);
			return;
		}
		if (message.type === 'answer' || message.type === 'ice') {
			await joinQueue.enqueue(() =>
				applyHandshakeSignal(message, `pairing:${derived.pairingRoomId}`),
			);
		}
	}

	async function handleDeviceSignal(
		message: Record<string, unknown> | undefined,
		socket: WebSocket,
		registered: ReturnType<typeof waitForSignalType>,
	): Promise<void> {
		if (!message || registered.handle(message)) return;
		if (message.type === 'device-join') {
			assertAuthenticatedTransportVersion(
				message.authenticatedTransportVersion,
			);
			diagnose({ type: 'client-join', scope: 'device' });
			const clientNonce = parseClientNonce(message.clientNonce);
			const deviceId = parseDeviceId(message.deviceId);
			if (isServerInviteId(deviceId)) {
				await handleInviteJoin(
					deviceId,
					clientNonce,
					message.deviceProof,
					socket,
				);
				return;
			}
			// The relay stays data-blind, so the server is the party that checks a
			// device-join actually comes from the device key it names.
			if (verifyDeviceJoinProof(deviceId, clientNonce, message.deviceProof) === 'revoked') {
				if (message.acceptsSignedDeviceRefusal === true) {
					const proof = sign(
						null,
						revokedDeviceRefusalPayload({ sessionId, deviceId, clientNonce }),
						createPrivateKey(options.hostKey.privateKeyPem),
					).toString('base64url');
					socket.send(JSON.stringify(signalMessage(
						{ kind: 'device', sessionId, deviceId, clientNonce },
						'offer',
						{ revokedDeviceRefusal: proof },
					)));
				}
				return;
			}
			await joinQueue.enqueue(() =>
				addHandshakePeer(socket, {
					kind: 'device',
					sessionId,
					deviceId,
					clientNonce,
				}),
			);
			return;
		}
		if (message.type === 'device-answer' || message.type === 'device-ice') {
			const deviceId =
				typeof message.deviceId === 'string' ? message.deviceId : '';
			await joinQueue.enqueue(() =>
				applyHandshakeSignal(message, `device:${deviceId}`),
			);
		}
	}

	async function registerPairing(handoff: ServerPairingHandoff): Promise<void> {
		// A socket opened after `close` would have nobody left to close it.
		if (closed) return;
		const generation = ++pairingGeneration;
		pairingReady = false;
		const derived = deriveHostedPairingSecrets(
			new URL(handoff.pairingUrl).hash.slice(1),
		);
		const socket = openSignalSocket(
			signalingUrl,
			handoff.sessionOrigin,
			options.signal,
		);
		dropSocketWhenSilent(
			socket,
			options.signalingSilenceMs ?? SIGNALING_SILENCE_MS,
			relayLiveness,
		);
		pairingSocket = socket;
		const registered = waitForSignalType(socket, 'host-registered');
		socket.on('message', (raw) => {
			if (generation !== pairingGeneration) return;
			void handlePairingSignal(
				parseSignal(raw),
				derived,
				socket,
				registered,
			).catch(logHostError);
		});
		socket.once('close', (code, reason) => {
			if (closed || generation !== pairingGeneration || !pairingReady) return;
			diagnose({
				type: 'signaling-closed',
				scope: 'pairing',
				closeReasonClass: closeReasonClass(reason),
				signalingHostClass,
				...(typeof code === 'number' ? { closeCode: code } : {}),
			});
			void refreshPairing('socket-closed');
		});
		await boundedAttempt(socket, registered.promise, async () => {
			await waitForOpen(socket);
			if (closed || generation !== pairingGeneration) return;
			socket.send(
				JSON.stringify({
					authenticatedTransportVersion: AUTHENTICATED_WEBRTC_TRANSPORT_VERSION,
					expiresAt: handoff.pairingExpiresAt,
					relayJoinTokenHash: derived.relayJoinTokenHash,
					roomId: derived.pairingRoomId,
					type: 'host-ready',
				}),
			);
			await registered.promise;
		});
		if (closed || generation !== pairingGeneration) return;
		pairingReady = true;
		pairingRegistrations += 1;
		pairingFailures = 0;
		diagnose({
			type: 'registered',
			scope: 'pairing',
			advertisedUrlClass: advertisedPairingUrlClass(
				handoff.pairingUrl,
				options.hostedEndpoints,
			),
			signalingHostClass,
		});
		schedulePairingRefresh(handoff);
	}

	async function registerDevice(): Promise<void> {
		if (closed) return;
		const generation = ++deviceGeneration;
		deviceReady = false;
		const socket = openSignalSocket(
			signalingUrl,
			options.handoff.sessionOrigin,
			options.signal,
		);
		dropSocketWhenSilent(
			socket,
			options.signalingSilenceMs ?? SIGNALING_SILENCE_MS,
			relayLiveness,
		);
		deviceSocket = socket;
		const registered = waitForSignalType(socket, 'device-host-registered');
		socket.on('message', (raw) => {
			if (generation !== deviceGeneration) return;
			void handleDeviceSignal(parseSignal(raw), socket, registered).catch(
				logHostError,
			);
		});
		socket.once('close', (code, reason) => {
			if (closed || generation !== deviceGeneration || !deviceReady) return;
			diagnose({
				type: 'signaling-closed',
				scope: 'device',
				closeReasonClass: closeReasonClass(reason),
				signalingHostClass,
				...(typeof code === 'number' ? { closeCode: code } : {}),
			});
			void refreshDevice('socket-closed');
		});
		await boundedAttempt(socket, registered.promise, async () => {
			await waitForOpen(socket);
			if (closed || generation !== deviceGeneration) return;
			deviceExpiresAt = Date.now() + DEVICE_HOST_AVAILABILITY_MS;
			socket.send(
				JSON.stringify(
					createDeviceHostReadyMessage({
						expiresAt: new Date(deviceExpiresAt).toISOString(),
						hostKey: options.hostKey,
						sessionId,
					}),
				),
			);
			await registered.promise;
		});
		if (closed || generation !== deviceGeneration) return;
		deviceReady = true;
		deviceRegistrations += 1;
		deviceFailures = 0;
		diagnose({ type: 'registered', scope: 'device', signalingHostClass });
		scheduleDeviceRefresh();
	}

	/** One registration attempt: bounded, and its socket dropped on failure. */
	async function boundedAttempt(
		socket: WebSocket,
		registered: Promise<void>,
		attempt: () => Promise<void>,
	): Promise<void> {
		// Observed here so an abandoned attempt leaves no unhandled rejection.
		void registered.catch(() => undefined);
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			await Promise.race([
				attempt(),
				new Promise<never>((_, reject) => {
					timer = setTimeout(
						() =>
							reject(
								new SignalingFailure(
									'timed-out',
									'Hosted signaling room registration timed out.',
								),
							),
						options.signalingRegisterTimeoutMs ?? REGISTER_TIMEOUT_MS,
					);
				}),
			]);
		} catch (error) {
			socket.terminate();
			throw error;
		} finally {
			clearTimeout(timer);
		}
	}

	function retryDelayMs(failures: number): number {
		return signalingRetryDelayMs(
			failures,
			options.signalingRetryMs ?? SIGNALING_RETRY_MS,
		);
	}

	/** A recovery asked for before a later registration has nothing left to do.
	 * A new room (`mint`, `consumed`, `denied`) is always made. */
	function isRecovery(cause: string): boolean {
		return cause === 'retry' || cause === 'expiry' || cause === 'socket-closed';
	}

	function refreshPairing(cause: string): Promise<void> {
		const asked = pairingRegistrations;
		const run = async () => {
			if (isRecovery(cause) && asked !== pairingRegistrations) return;
			await refreshPairingNow(cause);
		};
		const refresh = () =>
			options.serializePairingRefresh
				? options.serializePairingRefresh(run)
				: run();
		pairingRefreshChain = pairingRefreshChain.then(refresh, refresh);
		return pairingRefreshChain;
	}

	function schedulePairingRetry(): void {
		if (closed) return;
		clearTimeout(pairingRefreshTimer);
		pairingFailures += 1;
		pairingRefreshTimer = setTimeout(() => {
			void refreshPairing('retry');
		}, retryDelayMs(pairingFailures));
		pairingRefreshTimer.unref?.();
	}

	function refreshDevice(cause: string): Promise<void> {
		const asked = deviceRegistrations;
		const run = async () => {
			if (isRecovery(cause) && asked !== deviceRegistrations) return;
			await refreshDeviceNow(cause);
		};
		deviceRefreshChain = deviceRefreshChain.then(run, run);
		return deviceRefreshChain;
	}

	function scheduleDeviceRetry(): void {
		if (closed) return;
		clearTimeout(deviceRefreshTimer);
		deviceFailures += 1;
		deviceRefreshTimer = setTimeout(() => {
			void refreshDevice('retry');
		}, retryDelayMs(deviceFailures));
		deviceRefreshTimer.unref?.();
	}

	async function refreshPairingNow(cause: string): Promise<void> {
		if (closed) return;
		// This attempt stands in for whatever was pending.
		clearTimeout(pairingRefreshTimer);
		const remaining = Date.parse(currentHandoff.pairingExpiresAt) - Date.now();
		const forceRotate =
			cause === 'consumed' || cause === 'denied' || cause === 'mint';
		const shouldRotate =
			Boolean(options.rotateHandoff) &&
			(forceRotate || !(remaining > PAIRING_REFRESH_LEAD_MS));
		try {
			if (shouldRotate && options.rotateHandoff) {
				currentHandoff = await options.rotateHandoff();
				options.onHandoff?.(currentHandoff);
				diagnose({
					type: 'rotated',
					cause,
					advertisedUrlClass: advertisedPairingUrlClass(
						currentHandoff.pairingUrl,
						options.hostedEndpoints,
					),
					remainingMs: Date.parse(currentHandoff.pairingExpiresAt) - Date.now(),
				});
			} else {
				diagnose({
					type: 'reregistered',
					scope: 'pairing',
					cause,
					remainingMs: remaining,
				});
			}
			const previous = pairingSocket;
			pairingGeneration += 1;
			closeSocket(previous);
			await registerPairing(currentHandoff);
			lastPairingFailure = undefined;
		} catch (error) {
			lastPairingFailure = error;
			// An attempt cut off by `close` is the server's own teardown.
			if (closed) return;
			diagnose({
				type: 'failed',
				scope: 'pairing',
				cause,
				reasonClass: signalingFailureClass(error),
			});
			logHostError(error);
			schedulePairingRetry();
		}
	}

	async function refreshDeviceNow(cause: string): Promise<void> {
		if (closed) return;
		clearTimeout(deviceRefreshTimer);
		try {
			diagnose({ type: 'reregistered', scope: 'device', cause });
			const previous = deviceSocket;
			deviceGeneration += 1;
			closeSocket(previous);
			await registerDevice();
		} catch (error) {
			if (closed) return;
			diagnose({
				type: 'failed',
				scope: 'device',
				cause,
				reasonClass: signalingFailureClass(error),
			});
			logHostError(error);
			scheduleDeviceRetry();
		}
	}

	function schedulePairingRefresh(handoff: ServerPairingHandoff): void {
		clearTimeout(pairingRefreshTimer);
		const delay = Math.max(
			1_000,
			Date.parse(handoff.pairingExpiresAt) -
				Date.now() -
				PAIRING_REFRESH_LEAD_MS,
		);
		pairingRefreshTimer = setTimeout(() => {
			void refreshPairing('expiry');
		}, delay);
		pairingRefreshTimer.unref?.();
	}

	function scheduleDeviceRefresh(): void {
		clearTimeout(deviceRefreshTimer);
		const delay = deviceHostRefreshDelayMs(deviceExpiresAt, Date.now());
		deviceRefreshTimer = setTimeout(() => {
			void refreshDevice('expiry');
		}, delay);
		deviceRefreshTimer.unref?.();
	}

	diagnose({
		type: 'advertised',
		advertisedUrlClass: advertisedPairingUrlClass(
			currentHandoff.pairingUrl,
			options.hostedEndpoints,
		),
		signalingHostClass,
		remainingMs: Date.parse(currentHandoff.pairingExpiresAt) - Date.now(),
	});

	const registerAtStart = async (
		scope: 'pairing' | 'device',
		register: () => Promise<void>,
		retry: () => void,
	) => {
		try {
			await register();
		} catch (error) {
			// The other scope failed startup and closed this attempt.
			if (closed) return;
			const reasonClass = signalingFailureClass(error);
			if (
				!options.retryInitialRegistration ||
				reasonClass === 'refused' ||
				reasonClass === 'other'
			)
				throw error;
			diagnose({ type: 'failed', scope, cause: 'initial', reasonClass });
			logHostError(error);
			retry();
		}
	};
	try {
		await Promise.all([
			registerAtStart(
				'pairing',
				() => registerPairing(currentHandoff),
				schedulePairingRetry,
			),
			registerAtStart('device', registerDevice, scheduleDeviceRetry),
		]);
	} catch (error) {
		diagnose({
			type: 'failed',
			signalingHostClass,
			cause: 'initial',
			reasonClass: signalingFailureClass(error),
		});
		await close();
		throw error;
	}

	return {
		close,
		closeDevice: (deviceId) =>
			deviceReplacements.run(deviceId, () => closeDevicePeers(deviceId)),
		mintPairing: () =>
			refreshPairing('mint').then(() => {
				if (lastPairingFailure !== undefined) throw lastPairingFailure;
			}),
		waitForPairingRefresh: () => pairingRefreshChain,
	};

	async function applyHandshakeSignal(
		message: Record<string, unknown>,
		key: string,
	): Promise<void> {
		// Answers and ICE are applied only to the handshake for their own room or
		// session, so two offers can never have candidates mixed across them.
		const current = handshakes.get(key);
		if (!current || current.retired || current.peer === undefined) return;
		const peer = current.peer;
		try {
			if (message.type === 'answer' || message.type === 'device-answer') {
				const description = asSessionDescription(message.sdp);
				if (description) await peer.setRemoteDescription(description);
				return;
			}
			const candidate = asIceCandidate(message.candidate);
			if (candidate) await peer.addIceCandidate(candidate);
		} catch (error) {
			logHostError(error);
		}
	}

	function logHostError(error: unknown): void {
		if (!closed) console.error(error instanceof Error ? error.message : error);
	}
}

function openSignalSocket(
	signalingUrl: string,
	origin: string,
	signal: HostedPairingHostOptions['signal'],
): WebSocket {
	const url = new URL(signalingUrl);
	const connectUrl = signal?.connectHost
		? `${url.protocol}//${formatConnectHost(signal.connectHost, url.port)}${url.pathname}`
		: signalingUrl;
	const socketOptions: WebSocket.ClientOptions &
		WebSocketPongLimitOptions & { servername?: string } = {
		...WEBSOCKET_PONG_LIMIT,
		headers: { Host: url.host },
		origin,
		servername: url.hostname,
	};
	if (signal?.insecureTls === true) socketOptions.rejectUnauthorized = false;
	const socket = new WebSocket(connectUrl, socketOptions);
	socket.on('error', () => undefined);
	return socket;
}

function closeSocket(socket: WebSocket | undefined): void {
	if (!socket) return;
	if (
		socket.readyState === WebSocket.OPEN ||
		socket.readyState === WebSocket.CONNECTING
	) {
		socket.close(1000, 'Terminay pairing host stopped');
	}
}

function parseSignal(raw: unknown): Record<string, unknown> | undefined {
	try {
		return JSON.parse(String(raw)) as Record<string, unknown>;
	} catch {
		return undefined;
	}
}

function waitForSignalType(
	socket: WebSocket,
	type: 'host-registered' | 'device-host-registered',
): {
	readonly handle: (message: Record<string, unknown>) => boolean;
	readonly promise: Promise<void>;
} {
	let settled = false;
	let resolve: (() => void) | undefined;
	let reject: ((error: Error) => void) | undefined;
	const promise = new Promise<void>((nextResolve, nextReject) => {
		resolve = nextResolve;
		reject = nextReject;
	});
	const fail = (error: Error) => {
		if (settled) return;
		settled = true;
		reject?.(error);
	};
	socket.once('error', () =>
		fail(
			new SignalingFailure(
				'unreachable',
				'Hosted signaling room registration failed.',
			),
		),
	);
	socket.once('close', (code) =>
		fail(
			new SignalingFailure(
				// The direct relay refuses by closing with a policy violation.
				code === 1008 ? 'refused' : 'closed',
				'Hosted signaling closed before the room registered.',
			),
		),
	);
	return {
		promise,
		handle(message) {
			if (message.type === 'error') {
				fail(
					new SignalingFailure(
						'refused',
						typeof message.message === 'string'
							? message.message
							: 'Hosted signaling rejected room registration.',
					),
				);
				return true;
			}
			if (message.type !== type) return false;
			if (!settled) {
				settled = true;
				resolve?.();
			}
			return true;
		},
	};
}

type SignalScope =
	| {
			readonly kind: 'pairing';
			readonly roomId: string;
			readonly clientNonce: string;
			readonly pairingSecret: string;
	  }
	| {
			readonly kind: 'device';
			readonly sessionId: string;
			readonly deviceId: string;
			readonly clientNonce: string;
	  }
	| {
			readonly kind: 'invite';
			readonly sessionId: string;
			/** The invite's id, in the place a registered device's id takes. */
			readonly deviceId: string;
			readonly clientNonce: string;
	  };

function diagnosticScope(scope: SignalScope): 'pairing' | 'device' {
	return scope.kind === 'pairing' ? 'pairing' : 'device';
}

function handshakeKey(scope: SignalScope): string {
	return scope.kind === 'pairing'
		? `pairing:${scope.roomId}`
		: `device:${scope.deviceId}`;
}

type HostContext = Readonly<{
	archive: MinimalArchive;
	livePeers: HostedLivePeerRegistry;
	options: HostedPairingHostOptions;
	apiChannelsByPeer: Map<string, WeriftDataChannel>;
	/** Orders one device's takeover; never shared with handshake signaling. */
	replaceDevicePeer: (
		deviceId: string,
		task: () => Promise<void>,
	) => Promise<void>;
}>;

/** Per-peer authentication state shared by the api and control lanes. */
type PeerAuthState = {
	readonly peerId: string;
	readonly scope: SignalScope;
	authenticated: boolean;
	/** Set as the peer spends its ticket on a summary. It is then a summary
	 * peer for good, whether or not it was admitted as one. */
	summary:
		| { hold?: SummaryPeerHold; answering: boolean; readonly deviceId: string }
		| undefined;
	readonly admitSummary: (deviceId: string) => SummaryPeerHold;
};

function formatConnectHost(host: string, port: string): string {
	return port ? `${host}:${port}` : host;
}

function waitForOpen(socket: WebSocket): Promise<void> {
	if (socket.readyState === WebSocket.OPEN) return Promise.resolve();
	if (
		socket.readyState === WebSocket.CLOSING ||
		socket.readyState === WebSocket.CLOSED
	) {
		return Promise.reject(new SignalingFailure('unreachable', 'Hosted signaling could not connect.'));
	}
	return new Promise((resolve, reject) => {
		let settled = false;
		const finish = (error?: Error) => {
			if (settled) return;
			settled = true;
			socket.off('open', onOpen);
			socket.off('error', onFail);
			socket.off('close', onFail);
			if (error) reject(error);
			else resolve();
		};
		const onOpen = () => finish();
		const onFail = () =>
			finish(new SignalingFailure('unreachable', 'Hosted signaling could not connect.'));
		socket.once('open', onOpen);
		socket.once('error', onFail);
		socket.once('close', onFail);
	});
}

function classifySignalingHost(
	sessionOrigin: string,
	endpoints?: HostedEndpoints,
): 'terminay-session' | 'loopback' | 'other' {
	try {
		const host = new URL(sessionOrigin).hostname.toLowerCase();
		if (
			host === 'localhost' ||
			host === '127.0.0.1' ||
			host.endsWith('.localhost')
		) {
			return 'loopback';
		}
		if (matchHostedSessionOrigin(sessionOrigin, endpoints))
			return 'terminay-session';
		return 'other';
	} catch {
		return 'other';
	}
}

function closeReasonClass(reason: unknown): string {
	const text = (
		typeof reason === 'string'
			? reason
			: Buffer.isBuffer(reason)
				? reason.toString('utf8')
				: String(reason ?? '')
	).toLowerCase();
	if (text.includes('expired')) return 'expired';
	if (text.includes('complete')) return 'complete';
	if (text.includes('stopped')) return 'host-stopped';
	if (!text.trim()) return 'empty';
	return 'other';
}

async function startPeer(
	Peer: new (configuration?: Record<string, unknown>) => WeriftPeer,
	socket: WebSocket,
	scope: SignalScope,
	peerId: string,
	context: HostContext,
	onApplication: (
		connection: ServerConnectionLike,
		peer: HostedConnectedPeer,
		replaced: HostedLivePeer | undefined,
	) => void | Promise<void>,
	onRetire: (deviceId: string | undefined, peer: WeriftPeer) => void,
	/** The lane a new device enrols on opened. */
	onApiOpen: () => void,
	admitSummary: (deviceId: string, peer: WeriftPeer) => SummaryPeerHold,
): Promise<WeriftPeer> {
	const native = new Peer(
		hostedPeerConfiguration(
			context.options.signal?.signalingOnlyConnectHost === true
				? undefined
				: context.options.signal?.connectHost,
			context.options.resolveIceServers?.() ?? context.options.iceServers,
			collectHostIceAddresses(networkInterfaces()),
			context.options.advertiseAddress,
			context.options.icePortRange,
		),
	);
	const session: {
		connection?: ServerConnectionLike;
		peer?: HostedConnectedPeer;
	} = {};
	let lifecycle: HostedPeerLifecycle;
	let wrapped: WeriftPeer;
	const stream = createHostedStreamDiagnostics({
		emit: (event) => {
			context.options.onDiagnostic?.({
				...event,
				liveGenerationCount: context.livePeers.size,
			});
		},
	});
	lifecycle = new HostedPeerLifecycle(
		native,
		resolveIceRecoveryGraceMs(context.options.iceRecoveryGraceMs),
		(reason) => {
			stream.peerClosed(reason);
			const connectionId = session.peer?.connectionId;
			onRetire(session.peer?.deviceId, wrapped);
			void session.connection?.close();
			try {
				native.close();
			} catch {
				/* Best effort after ICE/peer failure. */
			}
			if (connectionId) context.options.onPeerDisconnected?.(connectionId);
		},
		{
			onGrace(phase, peerState, iceState) {
				stream.iceGrace(phase, peerState, iceState);
			},
		},
	);
	wrapped = wrapPeer(native, lifecycle);
	const peer = wrapped;
	const auth: PeerAuthState = {
		peerId,
		scope,
		authenticated: false,
		summary: undefined,
		admitSummary: (deviceId) => admitSummary(deviceId, peer),
	};
	let apiOpened = false;
	const channels = Object.fromEntries(
		CHANNELS.map((label) => [
			label,
			peer.createDataChannel(label, { ordered: true }),
		]),
	) as Record<(typeof CHANNELS)[number], WeriftDataChannel>;
	native.addEventListener('connectionstatechange', () => {
		lifecycle.observe('peer');
		stream.peerState(native.connectionState, native.iceConnectionState);
		void reportCandidatePair().catch(() => undefined);
	});
	native.addEventListener('iceconnectionstatechange', () => {
		lifecycle.observe('ice');
		stream.peerState(native.connectionState, native.iceConnectionState);
		void reportCandidatePair().catch(() => undefined);
		// A client that closes or goes away is only ever seen here as a lost ICE
		// path; the peer stays `connected`. A device keeps its peer in case it
		// comes back, but an invited one is keeping the next holder out.
		if (
			scope.kind === 'invite' &&
			apiOpened &&
			!auth.authenticated &&
			native.iceConnectionState === 'disconnected'
		)
			lifecycle.fail('WebRTC path to an invited peer was lost.');
	});
	let lastCandidatePair: string | undefined;
	const reportCandidatePair = async () => {
		const selected = await selectedIceCandidatePair(native);
		if (selected === undefined) return;
		const signature = JSON.stringify(selected);
		if (signature === lastCandidatePair) return;
		lastCandidatePair = signature;
		const { state: pairState, ...route } = selected;
		context.options.onDiagnostic?.({
			type: 'candidate-pair',
			scope: diagnosticScope(scope),
			...route,
			pairState,
		});
	};
	for (const label of CHANNELS) {
		const channel = channels[label]!;
		// A lane that never opened is still negotiating; only a lane that has
		// carried traffic and then left `open` proves this peer cannot deliver.
		let everOpened = false;
		const emitState = () => {
			if (channel.readyState === 'open') everOpened = true;
			const hangup = requiredLaneClosed(label, channel.readyState, everOpened);
			stream.channelState(label, channel.readyState, hangup);
			if (hangup) lifecycle.fail(`WebRTC ${label} lane ${channel.readyState}.`);
		};
		channel.addEventListener('open', emitState);
		channel.addEventListener('close', emitState);
		channel.addEventListener('error', emitState);
	}

	let gatheredCandidates = 0;
	peer.addEventListener('icecandidate', (event) => {
		const candidate = asIceCandidate(event.candidate);
		if (candidate) gatheredCandidates += 1;
		if (!candidate || socket.readyState !== WebSocket.OPEN) return;
		socket.send(JSON.stringify(signalMessage(scope, 'ice', { candidate })));
	});
	channels.api!.addEventListener('open', () => {
		apiOpened = true;
		onApiOpen();
	});
	bindApi(channels.api!, auth, context);
	bindControl(
		channels.control!,
		channels.application!,
		auth,
		context,
		stream,
		(connection, connected, replaced) => {
			session.connection = connection;
			session.peer = connected;
			// Host context and the UI archive are served only to a peer that has
			// consumed a ticket. Bind the archive lanes now, not at peer creation.
			bindUiArchiveChannels(
				[channels.asset!, channels.assets!],
				context.archive,
			);
			return onApplication(connection, connected, replaced);
		},
		// The lane's `close` normally retires the peer. It never arrives over a
		// dead path, and a finished connection cannot resume.
		() => {
			setTimeout(
				() => lifecycle.fail('Server connection ended.'),
				ENDED_CONNECTION_LINGER_MS,
			).unref?.();
		},
	);

	const offer = await peer.createOffer();
	if (typeof offer.sdp !== 'string' || typeof offer.type !== 'string') {
		throw new Error('Hosted pairing host could not create a WebRTC offer.');
	}
	const signalingOffer = await createAuthenticatedTransportSignal({
		hostKey: context.options.hostKey,
		offer,
		scope,
		serverId: context.options.serverId,
		sessionOrigin: context.options.handoff.sessionOrigin,
	});
	// Applying the offer gathers candidates, and the runtime does not return
	// until every local address has had up to five seconds to get a STUN
	// answer. An address that cannot reach STUN (loopback, a VPN, a container
	// bridge, or a host with no internet) would put those five seconds on every
	// connect and reconnect, because the browser's answer is applied only once
	// this peer is handed back. Candidates trickle on their own messages, so the
	// peer is handed back as soon as the offer is in place and gathering
	// finishes behind it. The offer is sent before the first await, so it
	// always precedes the first candidate.
	const offerInPlace = new Promise<void>((resolve) => {
		native.addEventListener('signalingstatechange', () => {
			if (native.signalingState === 'have-local-offer') resolve();
		});
	});
	const applied = peer.setLocalDescription(offer);
	try {
		socket.send(JSON.stringify(signalMessage(scope, 'offer', signalingOffer)));
	} catch (error) {
		applied.catch(() => undefined);
		throw error;
	}
	await Promise.race([applied, offerInPlace]);
	applied.catch(() => lifecycle.fail('WebRTC offer could not be applied.'));
	if (
		context.options.advertiseAddress !== undefined ||
		context.options.icePortRange !== undefined
	) {
		// A pinned range is a budget every live peer draws from. A peer that finds
		// it spent gathers nothing and would otherwise sit in `checking` with no
		// explanation, so the one cause an operator can act on is named. Gathering
		// is only over once the runtime says so: reflexive candidates can take
		// seconds, and a peer still gathering has not come up empty.
		let reported = false;
		peer.addEventListener('icegatheringstatechange', () => {
			if (reported || peer.iceGatheringState !== 'complete') return;
			const described = (peer.localDescription?.sdp ?? '')
				.split(/\r?\n/u)
				.some((line) => line.startsWith('a=candidate:'));
			if (gatheredCandidates > 0 || described) return;
			reported = true;
			context.options.onDiagnostic?.({
				type: 'ice-range-exhausted',
				scope: diagnosticScope(scope),
			});
		});
	}
	return peer;
}

export async function createAuthenticatedTransportSignal(
	input: Readonly<{
		hostKey: HostedHostKey;
		offer: Readonly<{ sdp?: string; type?: string }>;
		scope: SignalScope;
		serverId: string;
		sessionOrigin: string;
	}>,
): Promise<
	Readonly<{
		authenticatedTransport: Record<string, unknown>;
		sdp: Readonly<{ sdp: string; type: string }>;
	}>
> {
	if (
		typeof input.offer.sdp !== 'string' ||
		typeof input.offer.type !== 'string'
	) {
		throw new Error('Hosted pairing host could not snapshot its WebRTC offer.');
	}
	const sdp = input.offer.sdp;
	const type = input.offer.type;
	const authenticatedTransport = await createAuthenticatedTransportOffer({
		hostKey: input.hostKey,
		scope: input.scope,
		sdp,
		serverId: input.serverId,
		sessionOrigin: input.sessionOrigin,
	});
	return Object.freeze({
		authenticatedTransport,
		sdp: Object.freeze({ sdp, type }),
	});
}

export async function createAuthenticatedTransportOffer(
	input: Readonly<{
		hostKey: HostedHostKey;
		scope: SignalScope;
		sdp: string;
		serverId: string;
		sessionOrigin: string;
	}>,
): Promise<Record<string, unknown>> {
	const issuedAt = Date.now();
	const scope: AuthenticatedWebRtcTransportScope =
		input.scope.kind === 'pairing' ? 'pairing' : 'reconnect';
	const transcript = createAuthenticatedWebRtcTransportTranscript({
		scope,
		scopeId:
			input.scope.kind === 'pairing'
				? input.scope.roomId
				: input.scope.deviceId,
		sessionOrigin: input.sessionOrigin,
		serverId: input.serverId,
		hostKeyAlgorithm: 'ed25519',
		hostPublicKey: input.hostKey.publicKey,
		clientNonce: input.scope.clientNonce,
		offerId: randomBytes(32).toString('base64url'),
		issuedAt,
		expiresAt: issuedAt + 60_000,
		sdpSha256: await sha256Base64Url(input.sdp),
		fingerprints: extractAuthenticatedWebRtcFingerprints(input.sdp),
	});
	const hostSignature = sign(
		null,
		Buffer.from(serializeAuthenticatedWebRtcTransportTranscript(transcript)),
		createPrivateKey(input.hostKey.privateKeyPem),
	).toString('base64url');
	return Object.freeze({
		transcript,
		hostSignature,
		...(input.scope.kind === 'pairing'
			? {
					pairingAuthenticator:
						await createAuthenticatedWebRtcPairingAuthenticator(
							input.scope.pairingSecret,
							transcript,
						),
				}
			: {}),
	});
}

function parseClientNonce(value: unknown): string {
	if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{43}$/u.test(value)) {
		throw new Error('Hosted signaling client nonce is invalid.');
	}
	return value;
}

function parseDeviceId(value: unknown): string {
	if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/u.test(value)) {
		throw new Error('Hosted signaling device id is invalid.');
	}
	return value;
}

function assertAuthenticatedTransportVersion(value: unknown): void {
	if (value !== AUTHENTICATED_WEBRTC_TRANSPORT_VERSION) {
		throw new Error(
			'Hosted signaling authenticated transport version is incompatible.',
		);
	}
}

function signalMessage(
	scope: SignalScope,
	kind: 'offer' | 'ice',
	extra: Record<string, unknown>,
): Record<string, unknown> {
	if (scope.kind === 'pairing') {
		return {
			...extra,
			roomId: scope.roomId,
			type: kind === 'offer' ? 'offer' : 'ice',
		};
	}
	return {
		...extra,
		deviceId: scope.deviceId,
		sessionId: scope.sessionId,
		type: kind === 'offer' ? 'device-offer' : 'device-ice',
	};
}

function wrapPeer(
	peer: WeriftPeer,
	lifecycle: HostedPeerLifecycle,
): WeriftPeer {
	const queued: Array<() => void> = [];
	let remoteSet = false;
	return {
		get localDescription() {
			return peer.localDescription;
		},
		addEventListener(type, listener) {
			if (type !== 'icecandidate') {
				peer.addEventListener(type, listener);
				return;
			}
			peer.addEventListener('icecandidate', (event) => {
				const deliver = () => listener(event);
				if (remoteSet) deliver();
				else queued.push(deliver);
			});
		},
		addIceCandidate: (candidate) => peer.addIceCandidate(candidate),
		close: () => {
			lifecycle.stop();
			peer.close();
		},
		createDataChannel: (label, options) =>
			peer.createDataChannel(label, options),
		createOffer: () => peer.createOffer(),
		setLocalDescription: (description) => peer.setLocalDescription(description),
		async setRemoteDescription(description) {
			await peer.setRemoteDescription(description);
			remoteSet = true;
			for (const deliver of queued.splice(0)) deliver();
		},
	};
}

function asSessionDescription(
	value: unknown,
): { sdp: string; type: string } | undefined {
	if (!value || typeof value !== 'object') return undefined;
	const record = value as Record<string, unknown>;
	if (typeof record.sdp !== 'string' || typeof record.type !== 'string')
		return undefined;
	return { sdp: record.sdp, type: record.type };
}

function asIceCandidate(
	value: unknown,
): { candidate: string; sdpMid: string } | undefined {
	if (!value || typeof value !== 'object') return undefined;
	const record = (
		typeof (value as WeriftIceCandidate).toJSON === 'function'
			? (value as WeriftIceCandidate).toJSON!()
			: value
	) as Record<string, unknown>;
	if (typeof record.candidate !== 'string' || record.candidate.length === 0)
		return undefined;
	const sdpMid =
		typeof record.sdpMid === 'string' && record.sdpMid.length > 0
			? record.sdpMid
			: typeof record.sdpMLineIndex === 'number'
				? String(record.sdpMLineIndex)
				: undefined;
	return sdpMid === undefined
		? undefined
		: { candidate: record.candidate, sdpMid };
}

function bindApi(
	channel: WeriftDataChannel,
	auth: PeerAuthState,
	context: HostContext,
): void {
	context.apiChannelsByPeer.set(auth.peerId, channel);
	channel.addEventListener('close', () => {
		if (context.apiChannelsByPeer.get(auth.peerId) === channel)
			context.apiChannelsByPeer.delete(auth.peerId);
	});
	channel.addEventListener('message', (event) => {
		void (async () => {
			let request: Record<string, unknown>;
			try {
				request = JSON.parse(String(event.data ?? '')) as Record<
					string,
					unknown
				>;
			} catch {
				return;
			}
			if (request.type !== 'api-request' || typeof request.id !== 'string')
				return;
			// The id comes back in the answer, whose size a summary bounds.
			if (
				request.pathname === SERVER_SUMMARY_PATH &&
				request.id.length > SUMMARY_REQUEST_ID_MAX
			)
				return;
			try {
				const body = await handleApi(
					request.pathname,
					request.body,
					auth,
					context,
				);
				safeChannelSend(
					channel,
					JSON.stringify({
						body,
						id: request.id,
						ok: true,
						type: 'api-response',
					}),
				);
			} catch (error) {
				safeChannelSend(
					channel,
					JSON.stringify({
						error:
							error instanceof Error
								? error.message
								: 'Terminay rejected the bootstrap request.',
						id: request.id,
						ok: false,
						type: 'api-response',
					}),
				);
			}
		})().catch((error) => {
			console.error(error instanceof Error ? error.message : error);
		});
	});
}

async function handleApi(
	pathname: unknown,
	body: unknown,
	auth: PeerAuthState,
	context: HostContext,
): Promise<unknown> {
	const request =
		body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
	if (pathname === SERVER_SUMMARY_PATH)
		return answerSummary(request, auth, context);
	if (auth.summary !== undefined)
		throw new Error('This connection can only read summaries.');
	if (pathname === '/api/devices/enroll-invited')
		return enrollInvited(request, auth, context);
	// An invite is authority to enrol one device and nothing else.
	if (auth.scope.kind === 'invite' && !auth.authenticated)
		throw new Error('An invited device must enrol first.');
	if (
		pathname === ACCOUNT_ACCESS_STATUS_PATH ||
		pathname === ACCOUNT_ACCESS_ENABLE_PATH
	)
		return answerAccountAccess(
			request,
			auth,
			context,
			pathname === ACCOUNT_ACCESS_ENABLE_PATH,
		);
	if (
		pathname === '/api/invites/start' ||
		pathname === '/api/invites/refresh' ||
		pathname === '/api/invites/end'
	)
		return handleInvites(pathname, request, auth, context);
	if (pathname === '/api/host-context') {
		if (!auth.authenticated)
			throw new Error(
				'Terminay requires an authenticated device before host context.',
			);
		const sessionId =
			context.options.sessionId ??
			new URL(context.options.handoff.sessionOrigin).hostname.split('.')[0] ??
			'session';
		return {
			applicationProtocolVersion: '1',
			bootstrapVersion: 1,
			bundleId: context.archive.bundleId,
			byteEndpointVersion: 1,
			capabilities: { clipboardWrite: 1, notifications: 1 },
			hostBridgeVersion: 1,
			hostKind: 'browser',
			profileId: context.options.serverId,
			schemaVersion: 1,
			serverId: context.options.serverId,
			sourceId: `browser-${sessionId}`,
			windowId: `browser-${sessionId}`,
		};
	}
	if (pathname === '/api/devices/enroll') {
		// Enrollment only ever parks a request. The device is registered when
		// the administrator approves the match code on the exposing host, and
		// the outcome is pushed back on this same lane.
		if (auth.scope.kind !== 'pairing')
			throw new Error('pairing authority is invalid');
		const publicKeyPem = String(request.publicKeyPem ?? '');
		const matchCode = await deriveMatchCode({
			pairingSecret: auth.scope.pairingSecret,
			clientNonce: auth.scope.clientNonce,
			hostPublicKey: context.options.hostKey.publicKey,
			devicePublicKeyPem: publicKeyPem,
		});
		const pending = context.options.remote.requestEnrollment({
			deviceName: String(request.deviceName ?? 'Browser'),
			pairingSessionId: String(request.pairingSessionId ?? ''),
			pairingToken: String(request.pairingToken ?? ''),
			publicKeyPem,
			matchCode,
			peerId: auth.peerId,
		});
		return {
			status: 'pending',
			approvalId: pending.approvalId,
			expiresAt: pending.expiresAt,
		};
	}
	if (pathname === '/api/devices/challenge') {
		// The client checks the challenge against the origin it dialled, so this
		// names the origin this host is registered under, not whichever origin
		// the shared exposure was constructed with.
		const pending = context.options.remote.createDeviceChallenge(
			String(request.deviceId ?? ''),
			context.options.handoff.sessionOrigin,
		);
		const expiresAt = new Date(pending.challenge.expiresAt).toISOString();
		return {
			challenge: {
				challengeId: pending.challenge.challengeId,
				deviceId: pending.challenge.deviceId,
				expiresAt,
				expiry: expiresAt,
				nonce: pending.challenge.nonce,
				origin: pending.challenge.sessionOrigin,
				serverId: pending.challenge.serverId,
			},
			challengeId: pending.challenge.challengeId,
			signingInput: pending.signingInput,
		};
	}
	if (pathname === '/api/devices/verify') {
		const ticket = context.options.remote.verifyDeviceSignature({
			challengeId: String(request.challengeId ?? ''),
			deviceId: String(request.deviceId ?? ''),
			deviceSignature: String(request.deviceSignature ?? ''),
			peerId: auth.peerId,
			// A challenge minted for one exposure cannot be redeemed on another.
			sessionOrigin: context.options.handoff.sessionOrigin,
		});
		return { ticket: ticket.ticket };
	}
	throw new Error('Not found');
}

/**
 * Answer a paired device that lists this server without opening it. The ticket
 * is spent and the peer marked in one synchronous step, so a workspace
 * authentication sent beside it finds a summary peer, or the other way round.
 */
async function answerSummary(
	request: Record<string, unknown>,
	auth: PeerAuthState,
	context: HostContext,
): Promise<ServerSummary> {
	const { readSummary, remote } = context.options;
	if (readSummary === undefined) throw new Error('Not found');
	if (request.version !== SERVER_SUMMARY_VERSION)
		throw new Error('This summary version is not supported.');
	if (auth.authenticated || auth.scope.kind !== 'device')
		throw new Error('This connection cannot read summaries.');
	if (auth.summary === undefined) {
		const ticket = remote.consumeConnectionTicket(
			String(request.ticket ?? ''),
			auth.peerId,
		);
		auth.summary = { answering: false, deviceId: ticket.deviceId };
		auth.summary.hold = auth.admitSummary(ticket.deviceId);
	}
	const { summary } = auth;
	const { hold } = summary;
	// Asked before and after reading: the device may be removed meanwhile.
	const mayRead = () =>
		hold?.live === true &&
		remote.devices.get(summary.deviceId)?.revokedAt === null;
	if (summary.answering)
		throw new Error('A summary is already being answered.');
	if (hold === undefined || !mayRead() || !hold.asked())
		throw new Error('This connection has been closed.');
	summary.answering = true;
	let answer: ServerSummary | undefined;
	try {
		answer = await readSummary();
	} catch {
		throw new Error('This server could not read its summary.');
	} finally {
		summary.answering = false;
		// A pinned range is a few ports, and an open workspace needs them more.
		hold.answered(
			context.options.icePortRange !== undefined ||
				context.options.advertiseAddress !== undefined,
		);
	}
	if (!mayRead()) throw new Error('This connection has been closed.');
	return answer;
}

/**
 * Enrol the device an invite admits. The invite id, nonce and host key are
 * this peer's own, never the request's, and the invite is spent in the same
 * synchronous step that checks it.
 */
async function enrollInvited(
	request: Record<string, unknown>,
	auth: PeerAuthState,
	context: HostContext,
): Promise<unknown> {
	const { scope } = auth;
	if (scope.kind !== 'invite' || auth.authenticated)
		throw new Error('invite authority is invalid');
	const { remote, hostKey, serverId } = context.options;
	const publicKeyPem = String(request.publicKeyPem ?? '');
	const payload = await inviteEnrolmentPayload({
		inviteId: scope.deviceId,
		clientNonce: scope.clientNonce,
		serverId,
		hostPublicKey: hostKey.publicKey,
		devicePublicKeyPem: publicKeyPem,
	});
	const invite = remote.invites.lookup(scope.deviceId);
	if (
		invite === undefined ||
		!(await verifyInviteSignature(invite.publicKey, payload, request.proof))
	)
		throw new Error('This invite proof does not verify.');
	const enrolled = remote.enrollInvitedDevice({
		inviteId: scope.deviceId,
		deviceName: String(request.deviceName ?? 'Browser'),
		publicKeyPem,
		peerId: auth.peerId,
	});
	context.options.persistDevices(remote.devices.list());
	const { inviteId, privateKey, expiresAt } = enrolled.successor;
	return {
		deviceId: enrolled.deviceId,
		deviceName: enrolled.deviceName,
		ticket: enrolled.ticket,
		successor: { inviteId, privateKey, expiresAt },
	};
}

/** Full device peers have the same administrative scope here and on the
 * workspace connection (ADR-0146). Pairing, invite and summary peers cannot grant. */
function pairedDeviceScope(remote: ServerRemoteExposure, deviceId: string) {
	if (remote.devices.get(deviceId)?.revokedAt !== null)
		throw new Error('This device no longer has access.');
	return 'admin' as const;
}

function answerAccountAccess(
	request: Record<string, unknown>,
	auth: PeerAuthState,
	context: HostContext,
	enable: boolean,
): AccountAccessStatus {
	const { remote } = context.options;
	const ticket = remote.consumeConnectionTicket(
		String(request.ticket ?? ''),
		auth.peerId,
	);
	const proof = proofOf(request);
	const administrator =
		context.apiChannelsByPeer.has(auth.peerId) &&
		auth.scope.kind === 'device' &&
		ticket.peerId === auth.peerId &&
		ticket.deviceId === auth.scope.deviceId &&
		pairedDeviceScope(remote, ticket.deviceId) === 'admin';
	if (enable) {
		if (!administrator || proof === undefined)
			throw new Error(
				'Account approval requires a paired administrator and account proof.',
			);
		remote.invites.allowFirstAccount(proof);
	}
	return {
		version: ACCOUNT_ACCESS_VERSION,
		access: remote.invites.accessFor(proof),
		...(request.offer === true &&
		administrator &&
		proof !== undefined &&
		remote.invites.canEnableRemotely
			? { canEnable: true as const }
			: {}),
	};
}

function proofOf(request: Record<string, unknown>): string | undefined {
	return isAccountProof(request.accountProof)
		? request.accountProof
		: undefined;
}

/** Each request spends a ticket, so a channel left open by a device that has
 * since been removed can mint nothing. Ending a chain needs no consent; every
 * other request needs the approved account's proof. */
function handleInvites(
	pathname: '/api/invites/start' | '/api/invites/refresh' | '/api/invites/end',
	request: Record<string, unknown>,
	auth: PeerAuthState,
	context: HostContext,
): unknown {
	const { remote } = context.options;
	const { deviceId } = remote.consumeConnectionTicket(
		String(request.ticket ?? ''),
		auth.peerId,
	);
	const chainId = String(request.chainId ?? '');
	const proof = proofOf(request);
	if (pathname === '/api/invites/end') {
		const { endedByRevocation } = remote.invites;
		const deviceRemoved =
			!remote.endInviteChain(chainId) && endedByRevocation;
		return { status: 'ended', deviceRemoved };
	}
	try {
		if (pathname === '/api/invites/start')
			return {
				status: 'live',
				invite: remote.startInviteChain({
					again: request.again === true,
					...(proof === undefined ? {} : { proof }),
					device: {
						deviceId,
						deviceName: remote.devices.get(deviceId)?.deviceName ?? deviceId,
					},
				}),
			};
		// A client that names the invite it stored gets another only if it needs one.
		if (
			typeof request.inviteId === 'string' &&
			remote.invites.holds(chainId, request.inviteId, proof)
		)
			return { status: 'live' };
		return { status: 'live', invite: remote.invites.refresh(chainId, proof) };
	} catch (error) {
		if (
			error instanceof ServerInviteError &&
			error.code === 'consent-required'
		)
			return proof === undefined
				? { status: 'consent-required' }
				: {
						status: 'consent-required',
						code: accountAccessCode(
							createHash('sha256').update(proof).digest('base64url'),
						),
					};
		if (!(error instanceof ServerInviteError) || error.code !== 'chain-ended')
			throw error;
		return {
			status: 'ended',
			deviceRemoved: remote.invites.endedByRevocation,
		};
	}
}

function bindControl(
	channel: WeriftDataChannel,
	application: WeriftDataChannel,
	auth: PeerAuthState,
	context: HostContext,
	stream: ReturnType<typeof createHostedStreamDiagnostics>,
	onApplication: (
		connection: ServerConnectionLike,
		peer: HostedConnectedPeer,
		replaced: HostedLivePeer | undefined,
	) => void | Promise<void>,
	onConnectionEnded: () => void,
): void {
	channel.addEventListener('message', (event) => {
		let request: Record<string, unknown>;
		try {
			request = JSON.parse(String(event.data ?? '')) as Record<string, unknown>;
		} catch {
			return;
		}
		if (request.type !== 'application-auth' || typeof request.id !== 'string')
			return;
		// Consume and answer inline. Nothing a waiting client depends on may sit
		// behind handshake signaling: an `addIceCandidate` for any peer can take
		// seconds or never settle, and this reply has a client-side deadline.
		let ticket:
			| ReturnType<ServerRemoteExposure['consumeConnectionTicket']>
			| undefined;
		try {
			ticket = context.options.remote.consumeConnectionTicket(
				String(request.ticket ?? ''),
				auth.peerId,
			);
		} catch {
			ticket = undefined;
		}
		// Which window this is arrives here, on the authenticated lane beside
		// the ticket, and nowhere earlier: it decides which live peer is replaced.
		const windowId = readWindowId(request.windowId);
		// A device at its window limit is refused. A window reconnecting replaces
		// its own peer and is not a further window.
		const atWindowLimit =
			ticket !== undefined &&
			windowId !== null &&
			!context.livePeers.admits(ticket.deviceId, windowId);
		// An already-authenticated peer still spends whatever it presented, but
		// never opens a second application connection for itself, and a summary
		// peer never opens one at all.
		const ok =
			ticket !== undefined &&
			windowId !== null &&
			!atWindowLimit &&
			!auth.authenticated &&
			auth.summary === undefined;
		if (ok) auth.authenticated = true;
		try {
			safeChannelSend(
				channel,
				JSON.stringify({
					error: ok
						? undefined
						: atWindowLimit
							? WINDOW_LIMIT_MESSAGE
							: 'Terminay rejected the workspace.',
					...(atWindowLimit ? { code: WINDOW_LIMIT_CODE } : {}),
					id: request.id,
					ok,
					type: 'application-authenticated',
				}),
			);
		} catch (error) {
			console.error(error instanceof Error ? error.message : error);
			return;
		}
		if (
			!ok ||
			!ticket ||
			windowId === null ||
			context.options.acceptApplication === undefined
		)
			return;
		const authenticated = ticket;
		// Only now, with a consumed ticket for this device, does the previous
		// live peer of this window get retired, and its server-side cleanup
		// completes before the replacement attaches to the workspace. The
		// device's other windows are untouched. Ordering is per device, so
		// another device's takeover never waits on this one.
		void context
			.replaceDevicePeer(authenticated.deviceId, async () => {
				const replaced = await context.livePeers.close(
					authenticated.deviceId,
					windowId,
				);
				await acceptAuthenticatedApplication(authenticated, windowId, replaced);
			})
			.catch((error) => {
				console.error(error instanceof Error ? error.message : error);
			});
	});

	async function acceptAuthenticatedApplication(
		ticket: ReturnType<ServerRemoteExposure['consumeConnectionTicket']>,
		windowId: string,
		replaced: HostedLivePeer | undefined,
	): Promise<void> {
		try {
			const connection = context.options.acceptApplication!(
				new HeadlessChannelTransport(asHeadlessChannel(application, stream)),
				{
					authScope: pairedDeviceScope(context.options.remote, ticket.deviceId),
					// Each window is its own client of the workspace. Authority is
					// still the device's.
					clientId: windowClientId(ticket.deviceId, windowId),
					deviceId: ticket.deviceId,
					permissions: [
						'environments:read',
						'environments:manage',
						'workspace:write',
						'extensions:read',
						'extensions:manage',
					],
				},
			);
			const device = context.options.remote.devices
				.list()
				.find((entry) => entry.deviceId === ticket.deviceId);
			const peer = Object.freeze({
				connectionId: connection.connectionId,
				deviceId: ticket.deviceId,
				deviceName: device?.deviceName?.trim() || 'Browser',
				windowId,
				// Decided where the peer joins the registry.
				firstWindowOfDevice: false,
			});
			await onApplication(connection, peer, replaced);
			// The application lane closing ends this generation. Releasing the
			// server connection here frees exactly this connection's attachments;
			// the peer-level required-lane handler retires the peer itself.
			application.addEventListener('close', () => {
				void connection.close();
				context.options.onPeerDisconnected?.(peer.connectionId);
			});
			void connection
				.start()
				.catch((error) => {
					console.error(error instanceof Error ? error.message : error);
					void connection.close();
				})
				.finally(onConnectionEnded);
		} catch (error) {
			console.error(error instanceof Error ? error.message : error);
		}
	}
}

/** What a client is told when its device already holds every window it may. */
export const WINDOW_LIMIT_CODE = 'window-limit';
const WINDOW_LIMIT_MESSAGE = `This device already has ${MAX_LIVE_WINDOWS_PER_DEVICE} windows connected to this server. Close one to open another.`;

function asHeadlessChannel(
	channel: WeriftDataChannel,
	stream?: ReturnType<typeof createHostedStreamDiagnostics>,
): HeadlessDataChannel {
	const listeners = new Set<
		(state: HeadlessDataChannel['readyState']) => void
	>();
	const emit = () => {
		const state = mapChannelState(channel.readyState);
		for (const listener of listeners) listener(state);
	};
	channel.addEventListener('open', emit);
	channel.addEventListener('close', emit);
	channel.addEventListener('error', emit);
	return {
		get label() {
			return channel.label ?? 'application';
		},
		get readyState() {
			return mapChannelState(channel.readyState);
		},
		get bufferedAmount() {
			return typeof channel.bufferedAmount === 'number'
				? channel.bufferedAmount
				: 0;
		},
		// The transport fragments to exactly what this lane accepts, so a large
		// query result never reaches `safeChannelSend` as one oversized message.
		get maxMessageBytes() {
			return readSctpMaxMessageBytes(
				channel as unknown as UiArchiveDataChannel,
			);
		},
		send(frame) {
			try {
				safeChannelSend(channel, frame);
				stream?.noteOutbound(frameByteLength(frame));
			} catch (error) {
				stream?.noteOutbound(frameByteLength(frame), false);
				throw error;
			}
		},
		close() {
			channel.close?.();
		},
		onMessage(listener) {
			const handler = (event: Record<string, unknown>) => {
				const value = event.data;
				stream?.noteInbound(value);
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

function mapChannelState(state: string): HeadlessDataChannel['readyState'] {
	if (state === 'open') return 'open';
	if (state === 'connecting') return 'connecting';
	if (state === 'closing') return 'closing';
	return 'closed';
}

function createMinimalUiArchive(): MinimalArchive {
	const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Terminay</title></head><body><main id="terminay-workspace">Terminay workspace is connected.</main></body></html>`;
	const metadata = JSON.stringify({
		archiveFormatVersion: 1,
		bundleId: 'standalonehostedui',
		entryPath: 'workspace.html',
	});
	return Object.freeze({
		bundleId: 'standalonehostedui',
		bytes: gzipSync(
			makeTar([
				['terminay-bundle.json', metadata],
				['workspace.html', html],
			]),
		),
	});
}

function makeTar(
	entries: ReadonlyArray<readonly [string, string]>,
): Uint8Array {
	const encoder = new TextEncoder();
	const blocks: Uint8Array[] = [];
	for (const [name, bodyText] of entries) {
		const body = encoder.encode(bodyText);
		const header = new Uint8Array(512);
		writeTarString(header, 0, 100, name);
		writeTarString(header, 100, 8, '0000644');
		writeTarString(
			header,
			124,
			12,
			`${body.byteLength.toString(8).padStart(11, '0')} `,
		);
		writeTarString(header, 257, 6, 'ustar');
		header[156] = 48;
		header.fill(32, 148, 156);
		let checksum = 0;
		for (const value of header) checksum += value;
		writeTarString(
			header,
			148,
			8,
			`${checksum.toString(8).padStart(6, '0')}\0 `,
		);
		blocks.push(header, body);
		if (body.byteLength % 512)
			blocks.push(new Uint8Array(512 - (body.byteLength % 512)));
	}
	blocks.push(new Uint8Array(1024));
	const total = blocks.reduce((sum, block) => sum + block.byteLength, 0);
	const tar = new Uint8Array(total);
	let offset = 0;
	for (const block of blocks) {
		tar.set(block, offset);
		offset += block.byteLength;
	}
	return tar;
}

function writeTarString(
	target: Uint8Array,
	offset: number,
	length: number,
	value: string,
): void {
	target.set(new TextEncoder().encode(String(value)).slice(0, length), offset);
}
