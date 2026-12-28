import { AUTHENTICATED_WEBRTC_TRANSPORT_VERSION, type ByteTransport, type HostedEndpoints, type ServerInvite } from '@terminay/protocol';
import type {
	AuthenticatedClient,
	ServerConnectionLike,
} from '../../packages/server-core/src/types';
import {
	startHostedPairingHost,
	type HostedIceServer,
	type HostedPairingDiagnostic,
	type HostedPairingHost,
	type HostedPairingHostOptions,
	type MinimalArchive,
} from '../../apps/terminay-server/src/remote/hostedPairingHost';
import { createPairingOperationQueue } from '../../apps/terminay-server/src/remote/pairingOperationQueue';
import type { HostedHostKey, HostKeyStore } from '../../apps/terminay-server/src/remote/hostedHostKey';
import {
	createServerRemoteExposure,
	type ServerRemoteExposure,
} from '../../apps/terminay-server/src/remote/serverExposure';
import { ServerInviteAuthority } from '@terminay/server-core/remote';
import {
	projectRemoteAccessStatus,
	type RemoteAccessStatusInput,
} from '../../apps/terminay-server/src/remote/remoteAccessStatus';
import type { RemoteAccessStatus } from '../../src/types/terminay';
import { assertAuthenticatedRemoteAccessContract } from './desktopAuthenticatedWebRtc';

type RegisteredDevices = ReturnType<ServerRemoteExposure['devices']['list']>;

export interface DesktopServerOwnedExposureOptions {
	readonly acceptApplication?: (
		transport: ByteTransport,
		client: AuthenticatedClient,
	) => ServerConnectionLike;
	/** Reads the embedded server's summary for a paired device (ADR-0236). */
	readonly readSummary?: HostedPairingHostOptions['readSummary'];
	/** Builds an exposure holding `devices`. */
	readonly createExposure?: (
		sessionOrigin: string,
		devices: RegisteredDevices,
	) => ServerRemoteExposure;
	readonly ensureWebRtcRuntimeAvailable?: () => void | Promise<void>;
	readonly getUiArchive?: () => Promise<MinimalArchive> | MinimalArchive;
	/** Loads the host key lazily so a missing OS protector refuses exposure
	 * with a visible reason instead of failing Desktop startup. */
	readonly hostKeyStore?: HostKeyStore;
	/** The saved devices, for the first exposure only. Every later exposure
	 * starts from the devices of the exposure it replaces. */
	readonly initialDevices?: RegisteredDevices;
	readonly persistDevices?: (devices: RegisteredDevices) => void;
	/** Who this server has invited, shared by every exposure it makes. */
	readonly invites?: ServerInviteAuthority;
	/** A device joined by invite, once per device. */
	readonly onDeviceJoined?: (device: { readonly deviceName: string }) => void;
	readonly resolveSessionOrigin: () => string;
	/** The App Server and Session Server in effect (ADR-0136). Production
	 * when absent. */
	readonly resolveHostedEndpoints?: () => HostedEndpoints;
	/** A device is waiting for approval; Desktop raises a notification. */
	readonly onApprovalRequested?: (approval: Readonly<{ approvalId: string; deviceName: string; matchCode: string; expiresAt: number }>) => void;
	readonly serverId: string;
	readonly signal?: Readonly<{
		readonly connectHost?: string;
		readonly insecureTls?: boolean;
	}>;
	readonly webRtcUnavailableReason?: string;
	readonly webrtcRuntimeRoot?: string;
	readonly iceServers?: readonly HostedIceServer[];
	readonly resolveIceServers?: () => readonly HostedIceServer[];
	readonly iceRecoveryGraceMs?: number;
	readonly onStatusChanged?: () => void;
	readonly onAccountAllowed?: () => void;
	/** Called once per admitted remote device connection. */
	readonly onConnectionAdmitted?: (
		admission: Readonly<{ connectionId: string; deviceId: string; deviceName: string }>,
	) => void;
	readonly onDiagnostic?: (event: HostedPairingDiagnostic) => void;
}

/** Desktop projection over the server-owned hosted pairing host. */
export class DesktopServerOwnedExposure {
	private readonly acceptApplication:
		| DesktopServerOwnedExposureOptions['acceptApplication']
		| undefined;
	private readonly readSummary: DesktopServerOwnedExposureOptions['readSummary'];
	private readonly factory: (
		sessionOrigin: string,
		devices: RegisteredDevices,
	) => ServerRemoteExposure;
	/** The devices while there is no exposure to hold them. */
	private restingDevices: RegisteredDevices;
	private readonly invites: ServerInviteAuthority;
	private readonly getUiArchive:
		| DesktopServerOwnedExposureOptions['getUiArchive']
		| undefined;
	private readonly hostKeyStore: HostKeyStore | undefined;
	private hostKey: HostedHostKey | undefined;
	private readonly persistDevices:
		| DesktopServerOwnedExposureOptions['persistDevices']
		| undefined;
	private readonly resolveSessionOrigin: () => string;
	private readonly resolveHostedEndpoints: (() => HostedEndpoints) | undefined;
	private readonly serverId: string;
	private readonly signal: DesktopServerOwnedExposureOptions['signal'];
	private readonly onApprovalRequested:
		| DesktopServerOwnedExposureOptions['onApprovalRequested']
		| undefined;
	private stopApprovalSubscriptions: (() => void) | undefined;
	private readonly webrtcRuntimeRoot: string | undefined;
	private readonly iceServers: readonly HostedIceServer[] | undefined;
	private readonly resolveIceServers: (() => readonly HostedIceServer[]) | undefined;
	private readonly iceRecoveryGraceMs: number | undefined;
	private readonly ensureWebRtcRuntimeAvailable:
		| (() => void | Promise<void>)
		| undefined;
	private readonly webRtcUnavailableReason: string | undefined;
	private readonly onStatusChanged: (() => void) | undefined;
	private readonly onConnectionAdmitted: DesktopServerOwnedExposureOptions['onConnectionAdmitted'];
	private readonly onDiagnostic:
		| ((event: HostedPairingDiagnostic) => void)
		| undefined;
	private exposure: ServerRemoteExposure | undefined;
	private hosted: HostedPairingHost | undefined;
	/** Settles once every host detached so far has closed. */
	private hostsClosing: Promise<unknown> = Promise.resolve();
	/** A signaling host takes a while to register, so whatever starts or
	 * replaces one waits its turn. Stopping and withdrawing trust act when
	 * asked, and only finish in turn. */
	private readonly queue = createPairingOperationQueue();
	/** What the latest toggle still pending asked for. */
	private requestedToggle: { readonly expose: boolean } | undefined;
	private closed = false;
	private runtimeError: string | undefined;
	private sessionOrigin: string | undefined;
	private hostedConnections: Array<{
		attachedSessionCount: number;
		connectionId: string;
		deviceId: string;
		deviceName: string;
	}> = [];

	constructor(options: DesktopServerOwnedExposureOptions) {
		this.serverId = options.serverId;
		this.resolveSessionOrigin = options.resolveSessionOrigin;
		this.acceptApplication = options.acceptApplication;
		this.readSummary = options.readSummary;
		this.getUiArchive = options.getUiArchive;
		this.hostKeyStore = options.hostKeyStore;
		this.persistDevices = options.persistDevices;
		this.invites = options.invites ?? new ServerInviteAuthority();
		let announced = new Set(
			this.invites.joinedDevices().map((device) => device.deviceId),
		);
		let consent = this.invites.accessChoice;
		this.invites.onChange(() => {
			// The first decision may come from a remote administrator while
			// this computer still has the Local consent question open.
			const previous = consent;
			consent = this.invites.accessChoice;
			if (previous === 'undecided' && consent === 'allowed')
				options.onAccountAllowed?.();
			const joined = this.invites.joinedDevices();
			const fresh = joined.filter((device) => !announced.has(device.deviceId));
			announced = new Set(joined.map((device) => device.deviceId));
			for (const device of fresh) options.onDeviceJoined?.(device);
			this.onStatusChanged?.();
		});
		this.signal = options.signal;
		this.resolveHostedEndpoints = options.resolveHostedEndpoints;
		this.onApprovalRequested = options.onApprovalRequested;
		this.webrtcRuntimeRoot = options.webrtcRuntimeRoot;
		this.iceServers = options.iceServers;
		this.resolveIceServers = options.resolveIceServers;
		this.iceRecoveryGraceMs = options.iceRecoveryGraceMs;
		this.ensureWebRtcRuntimeAvailable = options.ensureWebRtcRuntimeAvailable;
		this.webRtcUnavailableReason = options.webRtcUnavailableReason;
		this.onStatusChanged = options.onStatusChanged;
		this.onConnectionAdmitted = options.onConnectionAdmitted;
		this.onDiagnostic = options.onDiagnostic;
		this.runtimeError = options.webRtcUnavailableReason;
		this.restingDevices = options.initialDevices ?? [];
		this.factory =
			options.createExposure ??
			((sessionOrigin, devices) => {
				const hostedEndpoints = options.resolveHostedEndpoints?.();
				const exposure = createServerRemoteExposure({
					pairingUrlFormat: 'hosted-compact',
					serverId: this.serverId,
					sessionOrigin,
					invites: this.invites,
					...(hostedEndpoints === undefined ? {} : { hostedEndpoints }),
				});
				exposure.devices.restore(devices);
				return exposure;
			});
	}

	getStatus(): RemoteAccessStatus {
		const status = projectStatus(
			this.exposure,
			this.sessionOrigin,
			this.hostedConnections,
			{ devices: this.restingDevices, joined: this.restingArrivals() },
		);
		if (this.runtimeError === undefined) return status;
		return {
			...status,
			errorMessage: this.runtimeError,
			isRunning: false,
			webRtcPairingExpiresAt: null,
			webRtcPairingUrl: null,
			webRtcRoomId: null,
			webRtcStatus: 'error',
			webRtcStatusMessage: this.runtimeError,
		};
	}

	/** Arrivals nobody has answered for, from devices that still have access. */
	private restingArrivals() {
		return this.invites
			.joinedDevices()
			.filter((notice) =>
				this.restingDevices.some(
					(device) =>
						device.deviceId === notice.deviceId && device.revokedAt === null,
				),
			);
	}

	/** Whether this exposes or stops is settled now, not when its turn comes: a
	 * stop waiting behind a start that fails must not start it again. */
	toggle(): Promise<RemoteAccessStatus> {
		const request = {
			expose: !(
				this.requestedToggle?.expose ??
				this.exposure?.status.exposure.state === 'exposed'
			),
		};
		this.requestedToggle = request;
		if (!request.expose) this.stopAtOnce();
		return this.queue.run(async () => {
			try {
				return await (request.expose ? this.exposeNow() : this.stopNow());
			} finally {
				if (this.requestedToggle === request) this.requestedToggle = undefined;
			}
		});
	}

	/** Closing the host also releases a request still waiting on it. */
	private closeHost(): Promise<unknown> {
		const { hosted } = this;
		this.hosted = undefined;
		this.hostedConnections = [];
		if (hosted !== undefined)
			// One host that fails to close must not block every later operation.
			this.hostsClosing = Promise.allSettled([this.hostsClosing, hosted.close()]);
		return this.hostsClosing;
	}

	private stopAtOnce(): void {
		void this.closeHost();
		this.exposure?.stopExposure();
		this.runtimeError = this.webRtcUnavailableReason;
		this.onStatusChanged?.();
	}

	/** Catches whatever an operation ahead of the stop started meanwhile. */
	private async stopNow(): Promise<RemoteAccessStatus> {
		this.stopAtOnce();
		await this.hostsClosing;
		return this.getStatus();
	}

	private async exposeNow(): Promise<RemoteAccessStatus> {
		if (this.closed || this.exposure?.status.exposure.state === 'exposed')
			return this.getStatus();
		// An exposure that expired can still hold its host.
		await this.closeHost();
		this.runtimeError = this.webRtcUnavailableReason;
		const origin = normalizeSessionOrigin(this.resolveSessionOrigin());
		if (origin !== this.sessionOrigin) {
			const previous = this.exposure;
			await previous?.shutdown();
			// Read after shutdown so nothing changes the list once it is taken.
			if (previous !== undefined) this.restingDevices = previous.devices.list();
			this.exposure = this.factory(origin, this.restingDevices);
			this.sessionOrigin = origin;
		}
		const exposure = this.requireExposure();
		try {
			if (this.webRtcUnavailableReason !== undefined)
				throw new Error(this.webRtcUnavailableReason);
			this.hostKey = this.requireHostKey();
			await this.ensureWebRtcRuntimeAvailable?.();
		} catch (error) {
			this.runtimeError =
				error instanceof Error
					? error.message
					: 'Desktop WebRTC runtime is unavailable.';
			return this.getStatus();
		}
		exposure.start();
		try {
			this.hosted = await this.register(exposure);
			this.runtimeError = undefined;
		} catch (error) {
			this.hosted = undefined;
			exposure.stopExposure();
			this.runtimeError =
				error instanceof Error
					? error.message
					: 'Hosted signaling could not connect.';
			return this.getStatus();
		}
		return this.getStatus();
	}

	createPairingLink(): Promise<RemoteAccessStatus> {
		return this.queue.run(() => this.createPairingLinkNow());
	}

	private async createPairingLinkNow(): Promise<RemoteAccessStatus> {
		this.assertOpen();
		if (this.requireExposure().status.exposure.state !== 'exposed')
			throw new Error('Remote access is not exposed.');
		const hosted = this.hosted;
		if (hosted === undefined)
			throw new Error('Hosted pairing is not available.');
		await hosted.mintPairing();
		return this.getStatus();
	}

	rotate(): Promise<RemoteAccessStatus> {
		return this.queue.run(() => this.replaceExposure(false));
	}

	/** Builds a new exposure beside the current one and swaps to it. With
	 * `revokeEverything`, every device the new exposure holds is revoked,
	 * including any paired on the current exposure while the new one connected. */
	private async replaceExposure(
		revokeEverything: boolean,
	): Promise<RemoteAccessStatus> {
		this.assertOpen();
		const current = this.requireExposure();
		if (current.status.exposure.state !== 'exposed')
			throw new Error('Remote access is not exposed.');
		if (this.webRtcUnavailableReason !== undefined)
			throw new Error(this.webRtcUnavailableReason);
		this.hostKey = this.requireHostKey();
		await this.ensureWebRtcRuntimeAvailable?.();
		const origin = this.sessionOrigin;
		if (origin === undefined)
			throw new Error('Remote access session origin is unavailable.');
		const candidate = this.factory(origin, current.devices.list());
		candidate.start();
		let hosted: HostedPairingHost | undefined;
		try {
			hosted = await this.register(candidate);
		} catch (error) {
			await candidate.shutdown();
			throw error;
		}
		await this.hosted?.close();
		await current.shutdown();
		// The current exposure kept serving while the candidate connected: bring
		// over what changed since, with no await before the swap.
		const revokedSince = carryDevices(current, candidate, revokeEverything);
		this.exposure = candidate;
		this.hosted = hosted;
		this.hostedConnections = [];
		// Close anything the candidate admitted for a device revoked meanwhile.
		// The swap is done; one device's failure must not leave the rest open.
		for (const deviceId of revokedSince) {
			try {
				await candidate.revokeDevice(deviceId);
			} catch {
				// The registry already refuses the device; only its peers stay.
			}
		}
		return this.getStatus();
	}

	/** Where this server is exposed, once it has been. */
	get currentSessionOrigin(): string | undefined {
		return this.sessionOrigin;
	}

	async revokeDevice(deviceId: string): Promise<RemoteAccessStatus> {
		const { exposure } = this;
		if (exposure !== undefined) {
			try {
				await exposure.revokeDevice(deviceId);
			} finally {
				this.persistDevices?.(exposure.devices.list());
				this.onStatusChanged?.();
			}
			return this.getStatus();
		}
		// Not exposed since startup: the saved device loses trust all the same.
		try {
			this.withdrawInvites(deviceId);
		} finally {
			this.revokeResting((device) => device.deviceId === deviceId);
			this.onStatusChanged?.();
		}
		return this.getStatus();
	}

	/** Ends every invite and forgets the arrival of one device, or of them all.
	 * Both happen here even when they cannot be saved, and then it throws. */
	private withdrawInvites(deviceId?: string): void {
		try {
			this.invites.endAll();
		} finally {
			this.invites.forgetJoined(deviceId);
		}
	}

	private revokeResting(
		match: (device: RegisteredDevices[number]) => boolean,
	): void {
		const revokedAt = Date.now();
		this.restingDevices = this.restingDevices.map((device) =>
			device.revokedAt === null && match(device)
				? { ...device, revokedAt }
				: device,
		);
		this.persistDevices?.(this.restingDevices);
	}

	/** Someone other than the device itself chose to keep it. */
	keepDevice(deviceId: string, readerDeviceId?: string): RemoteAccessStatus {
		this.invites.keep(deviceId, readerDeviceId);
		return this.getStatus();
	}

	/** The identity another device checks this server against. */
	syncIdentity(): Readonly<{
		serverId: string;
		sessionOrigin: string;
		hostPublicKey: string;
	}> {
		const hostKey = this.requireHostKey();
		this.hostKey = hostKey;
		return {
			serverId: this.serverId,
			sessionOrigin: normalizeSessionOrigin(this.resolveSessionOrigin()),
			hostPublicKey: hostKey.publicKey,
		};
	}

	/** What Desktop needs to sync its own server: an invite, and the identity
	 * another device checks it against. No invite when the one it holds is
	 * still good. */
	createSyncInvite(
		chainId?: string,
		holding?: string,
		again = false,
		proof?: string,
	): Readonly<{
		serverId: string;
		sessionOrigin: string;
		hostPublicKey: string;
		invite?: ServerInvite;
	}> {
		return {
			...this.syncIdentity(),
			...(chainId !== undefined &&
			holding !== undefined &&
			this.invites.holds(chainId, holding, proof)
				? {}
				: {
						invite:
							chainId === undefined
								? this.invites.start({
										again,
										...(proof === undefined ? {} : { proof }),
									})
								: this.invites.refresh(chainId, proof),
					}),
		};
	}

	/** Whether the owner of this computer allows an account to add devices. */
	get accountConsent(): 'undecided' | 'declined' | 'allowed' {
		return this.invites.accessChoice;
	}

	accountAccessFor(proof: string) {
		return this.invites.accessFor(proof);
	}

	/** Only the user's own answer reaches this (ADR-0238). */
	allowAccount(proof: string): void {
		this.invites.allow(proof);
	}

	/** Manual pairing only: every invite ends, durably. */
	declineAccount(): void {
		this.invites.withdrawAccess('declined');
	}

	/** True when the chain was live until now. */
	endSyncInvites(chainId: string): boolean {
		return this.invites.end(chainId);
	}

	get syncEndedByRevocation(): boolean {
		return this.invites.endedByRevocation;
	}

	/** The administrator compared the match code and confirmed the device. */
	approveDevice(approvalId: string): RemoteAccessStatus {
		this.requireExposure().approveEnrollment(approvalId);
		this.onStatusChanged?.();
		return this.getStatus();
	}

	denyDevice(approvalId: string): RemoteAccessStatus {
		this.requireExposure().denyEnrollment(approvalId);
		this.onStatusChanged?.();
		return this.getStatus();
	}

	/**
	 * Explicit trust reset: a new host key, every device revoked, live peers
	 * closed, and the reconnect host re-registered under the new key.
	 */
	resetIdentity(): Promise<RemoteAccessStatus> {
		const store = this.hostKeyStore;
		if (store === undefined)
			return Promise.reject(
				new Error('Desktop hosted signaling host is not configured.'),
			);
		// A lost device is cut off now, not once earlier operations finish.
		const withdrawn = this.withdrawTrust();
		withdrawn.catch(() => undefined);
		return this.queue.run(async () =>
			this.resetIdentityNow(store, await withdrawn),
		);
	}

	/** Returns a failure to save, for the reset to report once it is done. */
	private async withdrawTrust(): Promise<
		{ readonly error: unknown } | undefined
	> {
		const exposure = this.exposure;
		// Trust is withdrawn even when ending the invites cannot be saved; the
		// reset then fails at the end rather than being reported as done.
		let unsaved: { readonly error: unknown } | undefined;
		try {
			try {
				this.withdrawInvites();
			} finally {
				// A new identity is a new server: its owner is asked again.
				this.invites.withdrawAccess('undecided');
			}
		} catch (error) {
			unsaved = { error };
		}
		if (exposure !== undefined) {
			await exposure.revokeAllDevices().catch((error: unknown) => {
				unsaved ??= { error };
			});
			this.persistDevices?.(exposure.devices.list());
		} else {
			// Not exposed since startup: the saved devices lose trust all the same.
			this.revokeResting(() => true);
		}
		return unsaved;
	}

	private async resetIdentityNow(
		store: HostKeyStore,
		earlier: { readonly error: unknown } | undefined,
	): Promise<RemoteAccessStatus> {
		// Again, for whatever paired while this waited its turn.
		const later = await this.withdrawTrust();
		const unsaved = earlier ?? later;
		const exposure = this.exposure;
		this.hostKey = store.rotate();
		if (exposure?.status.exposure.state === 'exposed') {
			await this.replaceExposure(true);
			this.persistDevices?.(this.requireExposure().devices.list());
		}
		this.onStatusChanged?.();
		if (unsaved !== undefined) throw unsaved.error;
		return this.getStatus();
	}

	/** Close a live connection. A hosted connection belongs to a device, and
	 * closing it closes every window that device has open; the device stays
	 * trusted. */
	async closeConnection(connectionId: string): Promise<RemoteAccessStatus> {
		const hosted = this.hostedConnections.find(
			(connection) => connection.connectionId === connectionId,
		);
		if (hosted !== undefined && this.hosted !== undefined) {
			await this.hosted.closeDevice(hosted.deviceId);
			this.hostedConnections = this.hostedConnections.filter(
				(connection) => connection.deviceId !== hosted.deviceId,
			);
			this.onStatusChanged?.();
			return this.getStatus();
		}
		this.requireExposure().manager.closePeer(connectionId);
		return this.getStatus();
	}

	shutdown(): Promise<void> {
		this.closed = true;
		void this.closeHost();
		return this.queue.run(() => this.shutdownNow());
	}

	private async shutdownNow(): Promise<void> {
		this.stopApprovalSubscriptions?.();
		this.stopApprovalSubscriptions = undefined;
		await this.closeHost();
		await this.exposure?.shutdown();
	}

	private requireHostKey(): HostedHostKey {
		if (this.hostKeyStore === undefined)
			throw new Error('Desktop hosted signaling host is not configured.');
		return this.hostKey ?? this.hostKeyStore.loadOrCreate();
	}

	private async register(exposure: ServerRemoteExposure) {
		assertAuthenticatedRemoteAccessContract(
			AUTHENTICATED_WEBRTC_TRANSPORT_VERSION,
			AUTHENTICATED_WEBRTC_TRANSPORT_VERSION,
		);
		const handoff = exposure.pairingHandoff;
		if (handoff === undefined)
			throw new Error('Server exposure did not create a pairing handoff.');
		if (this.webrtcRuntimeRoot === undefined) {
			throw new Error('Desktop hosted signaling host is not configured.');
		}
		const hostKey = this.requireHostKey();
		this.hostKey = hostKey;
		this.assertOpen();
		const hostedEndpoints = this.resolveHostedEndpoints?.();
		const hosted = await startHostedPairingHost({
			...(hostedEndpoints === undefined ? {} : { hostedEndpoints }),
			handoff,
			hostKey,
			persistDevices: (devices) => {
				this.persistDevices?.(devices);
				this.onStatusChanged?.();
			},
			remote: exposure,
			serverId: this.serverId,
			webrtcRuntimeRoot: this.webrtcRuntimeRoot,
			rotateHandoff: () => exposure.rotateHostedPairing(),
			onHandoff: () => this.onStatusChanged?.(),
			onPeerConnected: (peer) => {
				this.hostedConnections = [
					...this.hostedConnections.filter(
						(connection) => connection.connectionId !== peer.connectionId,
					),
					{
						attachedSessionCount: 1,
						connectionId: peer.connectionId,
						deviceId: peer.deviceId,
						deviceName: peer.deviceName,
					},
				];
				this.onStatusChanged?.();
				try {
					// The connected trigger is for a device coming online, not for
					// each further window it opens.
					if (peer.firstWindowOfDevice)
						this.onConnectionAdmitted?.({
							connectionId: peer.connectionId,
							deviceId: peer.deviceId,
							deviceName: peer.deviceName,
						});
				} catch {
					// An observer failure never undoes an admission.
				}
			},
			onPeerDisconnected: (connectionId) => {
				this.hostedConnections = this.hostedConnections.filter(
					(connection) => connection.connectionId !== connectionId,
				);
				this.onStatusChanged?.();
			},
			...(this.onDiagnostic === undefined ? {} : { onDiagnostic: this.onDiagnostic }),
			...(this.acceptApplication === undefined
				? {}
				: { acceptApplication: this.acceptApplication }),
			...(this.getUiArchive === undefined ? {} : { getUiArchive: this.getUiArchive }),
			...(this.readSummary === undefined ? {} : { readSummary: this.readSummary }),
			...(this.signal === undefined ? {} : { signal: this.signal }),
			...(this.resolveIceServers === undefined
				? this.iceServers === undefined
					? {}
					: { iceServers: this.iceServers }
				: { resolveIceServers: this.resolveIceServers }),
			...(this.iceRecoveryGraceMs === undefined
				? {}
				: { iceRecoveryGraceMs: this.iceRecoveryGraceMs }),
		});
		if (this.closed) await hosted.close();
		this.assertOpen();
		// Subscribe only once the new host is up. A start that throws must leave
		// the approval notifications on the exposure that is still serving, not
		// move them to a host that was never returned.
		this.stopApprovalSubscriptions?.();
		const stopRequested = exposure.onApprovalRequested((approval) => {
			this.onApprovalRequested?.(approval);
			this.onStatusChanged?.();
		});
		const stopResolved = exposure.onApprovalResolved(() => {
			this.onStatusChanged?.();
		});
		this.stopApprovalSubscriptions = () => {
			stopRequested();
			stopResolved();
		};
		return hosted;
	}

	private assertOpen(): void {
		if (this.closed) throw new Error('Remote access is shut down.');
	}

	private requireExposure(): ServerRemoteExposure {
		if (this.exposure === undefined)
			throw new Error('Remote access session origin is unavailable.');
		return this.exposure;
	}
}

/**
 * Makes `to` hold every device record `from` holds: a record it lacks is
 * added, and a device revoked in `from` (or every device, with
 * `revokeEverything`) is revoked in `to`. Returns the devices revoked here.
 */
function carryDevices(
	from: ServerRemoteExposure,
	to: ServerRemoteExposure,
	revokeEverything: boolean,
): string[] {
	for (const device of from.devices.list())
		if (to.devices.get(device.deviceId) === undefined)
			to.devices.restore([device]);
	const revoked: string[] = [];
	for (const device of to.devices.list()) {
		if (device.revokedAt !== null) continue;
		const source = from.devices.get(device.deviceId);
		if (revokeEverything || (source !== undefined && source.revokedAt !== null)) {
			to.devices.revokeDevice(device.deviceId);
			revoked.push(device.deviceId);
		}
	}
	return revoked;
}

function normalizeSessionOrigin(address: string): string {
	let parsed: URL;
	try {
		parsed = new URL(address);
	} catch {
		throw new TypeError('Remote access session origin is invalid.');
	}
	const loopbackHttp =
		parsed.protocol === 'http:' &&
		(parsed.hostname === 'localhost' || parsed.hostname.endsWith('.localhost'));
	if (
		(!loopbackHttp && parsed.protocol !== 'https:') ||
		parsed.username ||
		parsed.password ||
		parsed.pathname !== '/' ||
		parsed.search ||
		parsed.hash
	) {
		throw new TypeError(
			'Remote access session origin must be an exact HTTPS or loopback HTTP origin.',
		);
	}
	return parsed.origin;
}

function projectStatus(
	exposure: ServerRemoteExposure | undefined,
	sessionOrigin: string | undefined,
	hostedConnections: readonly Readonly<{
		attachedSessionCount: number;
		connectionId: string;
		deviceId: string;
		deviceName: string;
	}>[] = [],
	resting?: RemoteAccessStatusInput['resting'],
): RemoteAccessStatus {
	return projectRemoteAccessStatus({
		exposure,
		hasSessionOrigin: sessionOrigin !== undefined,
		hostedConnections,
		...(resting === undefined ? {} : { resting }),
	});
}
