/**
 * One window, one workspace bundle, many server connections.
 *
 * A window used to hold exactly one `TerminayClient`, one heartbeat, one
 * recovery loop, one `WorkspaceSnapshotStore`, and one agent status store, all
 * as refs in the browser entry. This registry owns that set once per
 * connection instead: a primary connection whose bundle the window runs, and
 * zero or more attached connections.
 *
 * Nothing here merges state across connections. Each entry is a self-contained
 * client for one server, and every id it holds belongs to that server's
 * namespace. Composition — which servers are attached and how their project
 * tabs interleave — is the client's, and lives in `composition.ts`.
 */

import {
	compatibilityToConnectionStatus,
	connectWithCompatibility,
	type ConnectionProfileStore,
	TerminayClient,
	type TerminayClientOptions,
} from '@terminay/client-core';
import {
	CLIENT_SERVER_COMPATIBILITY,
	CONNECTION_METRICS_CAPABILITY,
	CONNECTION_METRICS_OPERATIONS,
	type ConnectionMetricHost,
	type ConnectionMetricSample,
	FEATURE_CAPABILITIES,
	type HostConnectTimings,
	normalizeHostConnectTimings,
	type ByteTransport,
	type ConnectionCompatibility,
	type ServerCompatibilityRequirements,
	type ServerHello,
	type TerminayHostContext,
} from '@terminay/protocol';
import {
	type AgentStatusStore,
	createAgentStatusStore,
} from '../../agentStatusStore.ts';
import type { TerminalPanelClientContextValue } from '../../components/TerminalPanel';
import {
	createRecoveryLoop,
	createSessionHeartbeat,
	logSessionLane,
	RecoveryRetrySchedule,
	SESSION_RESUME_PROBE_DEADLINE_MS,
	type SessionProbeOptions,
	type RecoveryLoopRunOptions,
	type SessionConnectAttempt,
} from '../../web/sessionConnectAttempt.ts';
import type { ConnectionMilestone } from '../../../electron/connectionMilestones';
import { ConnectionTimingTracker } from './connectionTimings.ts';

/** The feature clients and stores one connection projects for the UI. */
export type WorkspaceConnectionContext = Omit<
	TerminalPanelClientContextValue,
	'projectId'
>;

/** The primary connection supplies the running bundle. Desktop's is always
 * Local; a browser session's is the server the manager opened. */
export type ConnectionRole = 'primary' | 'attached';

export type ConnectionPhase =
	/** No connection yet, and one is being made. */
	| 'connecting'
	/** Connected before; the transport went away and is being remade. */
	| 'reconnecting'
	/** Live, and speaking a protocol this bundle supports. */
	| 'ready'
	/** Not reachable, and not retrying on its own any more. */
	| 'unreachable'
	/** Reached, and refused: the protocol or a required capability does not
	 * match. Its tabs stay in the strip, greyed, and receive no operations. */
	| 'incompatible';

/**
 * The connection is between transports and the reconnecting surface is
 * already saying so. A failure a surface collected from the dead transport
 * is not a second thing to tell the user; it is the same thing, and the
 * rebind onto the replacement clears it.
 */
export function isConnectionReconnecting(
	phase: ConnectionPhase | undefined,
): boolean {
	return phase === 'reconnecting';
}

export type WorkspaceConnection = Readonly<{
	profileId: string;
	role: ConnectionRole;
	label: string;
	/** Known once the server has said hello. */
	serverId?: string;
	origin?: string;
	phase: ConnectionPhase;
	error?: string;
	recoveryProgress?: 'checking' | 'retrying';
	/** The current attempt is running, apart from time spent waiting in backoff. */
	attemptInFlight?: true;
	workspaceGeneration?: number;
	hello?: ServerHello;
	compatibility?: ConnectionCompatibility;
	hostContext?: TerminayHostContext;
	client?: TerminayClient;
	/** Per connection, never shared: a second server's agents are its own. */
	agentStatusStore: AgentStatusStore;
	/** Present only while the connection is usable. An incompatible or
	 * unreachable connection has none, which is what makes its tabs inert. */
	context?: WorkspaceConnectionContext;
	/** Ask for an attempt now rather than waiting out the backoff. */
	retry: () => void;
}>;

export type ConnectionsSnapshot = Readonly<{
	revision: number;
	primary?: WorkspaceConnection;
	/** Primary first, then attached in attach order. */
	connections: readonly WorkspaceConnection[];
	byServerId: ReadonlyMap<string, WorkspaceConnection>;
}>;

export type ConnectionOpenRequest = Readonly<{
	profileId: string;
	role: ConnectionRole;
	/** Desktop recovery has to ask the preload for a fresh byte endpoint. */
	replaceEndpoint: boolean;
	manual?: boolean;
	/** The opener calls this when its transport dies underneath us. */
	onTransportClosed: () => void;
}>;

export type ConnectionOpenResult = Readonly<{
	transport: ByteTransport;
	label: string;
	origin?: string;
	hostContext?: TerminayHostContext;
	/** The host's own step durations for the connect that produced this
	 * transport, where the host reports them. Re-validated before use. */
	connectTimings?: () => unknown;
}>;

export type ConnectionRegistryOptions = Readonly<{
	/** Hosts are protocol-blind: they hand back one opaque byte endpoint. */
	open: (request: ConnectionOpenRequest) => Promise<ConnectionOpenResult>;
	createClientId: (role: ConnectionRole) => string;
	clientVersion?: string;
	requirements?: ServerCompatibilityRequirements;
	/** Overridable so a unit test can drive a connection without a server. */
	createClient?: (options: TerminayClientOptions) => TerminayClient;
	/** Kept in step with what this window actually holds: the store is what
	 * the connections control reads, and `attachedProfiles` is the set the
	 * composition is written from. */
	profileStore?: ConnectionProfileStore;
	/** Overridable so a unit test can drive a connection without a server. */
	createContext?: (
		client: TerminayClient,
		hello: ServerHello,
		options: Readonly<{ onTransportClosed: () => void }>,
	) => Promise<WorkspaceConnectionContext>;
	createSchedule?: () => RecoveryRetrySchedule;
	isDocumentHidden?: () => boolean;
	heartbeatIntervalMs?: number;
	onRemoteRetryJoin?: () => void;
	/** Told how far each attempt of the window's own connection got. */
	onMilestone?: (milestone: ConnectionMilestone) => void;
	/** Which kind of host this window is, for connection timing samples. */
	metricsHost?: ConnectionMetricHost;
	/** Overridable so a unit test can drive the timing marks. */
	now?: () => number;
}>;

type Listener = (snapshot: ConnectionsSnapshot) => void;

class ConnectionEntry {
	readonly agentStatusStore = createAgentStatusStore();
	label: string;
	phase: ConnectionPhase = 'connecting';
	serverId: string | undefined;
	origin: string | undefined;
	error: string | undefined;
	private recoveryProgress: WorkspaceConnection['recoveryProgress'];
	private resumeProbeStartedAt: number | undefined;
	private remoteEndpointOpened = false;
	private workspaceGeneration: number | undefined;
	hello: ServerHello | undefined;
	compatibility: ConnectionCompatibility | undefined;
	hostContext: TerminayHostContext | undefined;
	client: TerminayClient | undefined;
	context: WorkspaceConnectionContext | undefined;
	private heartbeat:
		| { stop(): void; probeNow(probe?: SessionProbeOptions): void }
		| undefined;
	private readonly timings: ConnectionTimingTracker;
	private readonly loop: ReturnType<typeof createRecoveryLoop>;
	private disposed = false;
	private view: WorkspaceConnection | undefined;

	readonly profileId: string;
	readonly role: ConnectionRole;
	private readonly options: ConnectionRegistryOptions;
	private readonly changed: () => void;

	constructor(
		profileId: string,
		role: ConnectionRole,
		options: ConnectionRegistryOptions,
		changed: () => void,
	) {
		this.profileId = profileId;
		this.role = role;
		this.options = options;
		this.changed = changed;
		this.label = profileId;
		this.timings = new ConnectionTimingTracker(
			options.metricsHost ?? 'browser',
			options.now,
		);
		this.loop = createRecoveryLoop({
			run: (attempt, runOptions, controller) =>
				this.runAttempt(attempt, runOptions, controller),
			ownsDeadline: () => this.usesRemoteRecovery(),
			recovering: () => this.context !== undefined,
			onAttemptStart: ({ recovering }) => {
				this.timings.attemptStarted();
				if (
					this.usesRemoteRecovery() &&
					(recovering || this.recoveryProgress !== undefined)
				) {
					this.recoveryProgress ??= 'checking';
					this.error = undefined;
				}
				if (recovering) {
					this.phase = 'reconnecting';
				} else {
					this.phase = 'connecting';
					this.clearContext();
				}
				this.changed();
			},
			onAttemptFailed: ({ message, retrying }) => {
				this.timings.attemptFailed(new Error(message));
				this.milestone('attempt-failed');
				if (!retrying || !this.usesRemoteRecovery()) this.clearContext();
				this.error = message;
				this.recoveryProgress = undefined;
				this.phase = retrying ? 'reconnecting' : 'unreachable';
				this.changed();
			},
			schedule:
				this.options.createSchedule?.() ??
				new RecoveryRetrySchedule({
					isHidden: () => this.options.isDocumentHidden?.() === true,
				}),
		});
	}

	start(replaceEndpoint = false, manual = false): void {
		if (this.disposed) return;
		this.loop.start({ replaceDesktopEndpoint: replaceEndpoint, manual });
	}

	private usesRemoteRecovery(): boolean {
		return (
			this.role === 'primary' &&
			this.options.onRemoteRetryJoin !== undefined &&
			this.hostContext?.profile?.isLocal === false
		);
	}

	private retry(): void {
		if (this.usesRemoteRecovery()) {
			this.recoveryProgress = 'retrying';
			this.error = undefined;
			this.changed();
			if (this.loop.gate.inFlight) {
				this.options.onRemoteRetryJoin?.();
				return;
			}
		}
		this.timings.lost('manual');
		this.start(true, true);
	}

	/** The document was hidden: the next resume reports how long for. */
	suspend(): void {
		if (this.disposed) return;
		this.timings.hidden();
	}

	/**
	 * The document is shown again. Its transport may have died while it was
	 * hidden with nothing reporting it, so one short probe decides: a single
	 * miss retires the generation at once.
	 */
	resume(): void {
		if (this.disposed) return;
		this.timings.shown();
		this.loop.resume();
		const heartbeat = this.heartbeat;
		if (heartbeat === undefined) return;
		const now = this.options.now?.() ?? Date.now();
		if (
			this.usesRemoteRecovery() &&
			this.resumeProbeStartedAt !== undefined &&
			now - this.resumeProbeStartedAt < SESSION_RESUME_PROBE_DEADLINE_MS
		)
			return;
		const client = this.client;
		const hello = this.hello;
		this.resumeProbeStartedAt = now;
		heartbeat.probeNow({
			deadlineMs: SESSION_RESUME_PROBE_DEADLINE_MS,
			decisive: true,
			onSettled: ({ answered, roundTripMs }) => {
				this.resumeProbeStartedAt = undefined;
				if (!answered) {
					this.timings.lost('resume-probe');
					return;
				}
				this.report(
					client,
					hello,
					this.timings.resumeAnswered(roundTripMs ?? 0),
				);
			},
		});
	}

	snapshot(): WorkspaceConnection {
		this.view ??= Object.freeze({
			profileId: this.profileId,
			role: this.role,
			label: this.label,
			phase: this.phase,
			agentStatusStore: this.agentStatusStore,
			retry: () => this.retry(),
			...(this.loop.gate.inFlight ? { attemptInFlight: true as const } : {}),
			...(this.workspaceGeneration === undefined
				? {}
				: { workspaceGeneration: this.workspaceGeneration }),
			...(this.recoveryProgress === undefined
				? {}
				: { recoveryProgress: this.recoveryProgress }),
			...(this.serverId === undefined ? {} : { serverId: this.serverId }),
			...(this.origin === undefined ? {} : { origin: this.origin }),
			...(this.error === undefined ? {} : { error: this.error }),
			...(this.hello === undefined ? {} : { hello: this.hello }),
			...(this.compatibility === undefined
				? {}
				: { compatibility: this.compatibility }),
			...(this.hostContext === undefined
				? {}
				: { hostContext: this.hostContext }),
			...(this.client === undefined ? {} : { client: this.client }),
			...(this.context === undefined ? {} : { context: this.context }),
		});
		return this.view;
	}

	invalidate(): void {
		this.view = undefined;
	}

	async dispose(): Promise<void> {
		this.disposed = true;
		this.loop.dispose();
		this.heartbeat?.stop();
		this.heartbeat = undefined;
		const client = this.client;
		this.client = undefined;
		this.context = undefined;
		await client?.close().catch(() => undefined);
	}

	private milestone(milestone: ConnectionMilestone): void {
		if (this.role !== 'primary') return;
		try {
			this.options.onMilestone?.(milestone);
		} catch {
			// Diagnostics cannot change connection state.
		}
	}

	private clearContext(): void {
		this.context = undefined;
		this.hello = undefined;
	}

	private async runAttempt(
		attempt: SessionConnectAttempt,
		runOptions: RecoveryLoopRunOptions,
		controller: AbortController,
	): Promise<void> {
		const { generation } = attempt;
		const remoteRecovery = this.usesRemoteRecovery();
		const stale = () =>
			this.disposed || controller.signal.aborted || !this.isCurrent(generation);
		await this.client?.close().catch(() => undefined);
		this.heartbeat?.stop();
		this.heartbeat = undefined;
		this.resumeProbeStartedAt = undefined;

		const opened = await this.options.open({
			profileId: this.profileId,
			role: this.role,
			replaceEndpoint:
				runOptions.replaceDesktopEndpoint === true || this.remoteEndpointOpened,
			manual: runOptions.manual === true,
			onTransportClosed: () => this.recoverFromClose(generation),
		});
		if (stale()) {
			await opened.transport.close().catch(() => undefined);
			return;
		}
		this.timings.transportOpened(readHostTimings(opened));
		this.label = opened.label;
		this.origin = opened.origin;
		this.hostContext = opened.hostContext;
		this.remoteEndpointOpened = this.usesRemoteRecovery();
		if (
			opened.transport.state === 'closed' ||
			opened.transport.state === 'failed'
		) {
			throw new Error('Session transport closed during connect.');
		}
		this.milestone('transport-opened');

		const clientOptions: TerminayClientOptions = {
			transport: opened.transport,
			clientId: this.options.createClientId(this.role),
			clientVersion: this.options.clientVersion ?? '0.0.0',
			// The bundle's declared requirements travel in the hello on their own;
			// only the connection mechanics are named here, because liveness and
			// health are not features.
			capabilities: [
				FEATURE_CAPABILITIES.health,
				FEATURE_CAPABILITIES.heartbeat,
			],
		};
		const client = (this.options.createClient ?? defaultCreateClient)(
			clientOptions,
		);
		this.client = client;
		const hydrate = async () => {
			const { hello, compatibility } = await connectWithCompatibility(
				client,
				this.options.requirements ?? CLIENT_SERVER_COMPATIBILITY,
			);
			if (stale()) {
				await client.close().catch(() => undefined);
				if (this.client === client) this.client = undefined;
				return;
			}
			this.timings.helloReceived();
			if (hello !== undefined) this.milestone('handshake-done');
			this.compatibility = compatibility;
			this.serverId = hello?.serverId;
			this.hello = hello;
			this.publishProfileStatus(compatibilityToConnectionStatus(compatibility));
			// A server this bundle cannot speak to stays attached and inert. It
			// gets no feature clients, so nothing can send it an operation.
			if (compatibility.state === 'incompatible' || hello === undefined) {
				this.phase = 'incompatible';
				this.recoveryProgress = undefined;
				this.error =
					compatibility.state === 'incompatible'
						? compatibility.message
						: 'This server refused the connection.';
				this.context = undefined;
				this.milestone('attempt-failed');
				this.loop.gate.finish({ generation });
				this.changed();
				return;
			}
			let context: WorkspaceConnectionContext;
			try {
				context = await (this.options.createContext ?? defaultCreateContext)(
					client,
					hello,
					{
						onTransportClosed: () => this.recoverFromClose(generation),
					},
				);
			} catch (cause) {
				// A workspace from another release passes the hello and fails here.
				// It is the same answer on every attempt, so it is recorded as an
				// incompatible server rather than retried behind a spinner.
				if (stale() || !isWorkspaceSchemaIncompatible(cause)) throw cause;
				await client.close().catch(() => undefined);
				if (this.client === client) this.client = undefined;
				this.phase = 'incompatible';
				this.recoveryProgress = undefined;
				this.error = cause.message;
				this.clearContext();
				// The hello's verdict was about the protocol, and no longer the
				// whole story; the error names the side to update.
				this.compatibility = undefined;
				this.publishProfileStatus('incompatible');
				this.milestone('attempt-failed');
				this.loop.gate.finish({ generation });
				this.changed();
				return;
			}
			if (stale()) {
				await client.close().catch(() => undefined);
				if (this.client === client) this.client = undefined;
				return;
			}
			this.loop.gate.finish({ generation });
			// Liveness is proven by asking, not by watching traffic: a WebRTC
			// generation can stop delivering while every lane still reports open.
			const heartbeat = createSessionHeartbeat({
				ping: (signal) =>
					client.query('connection.ping', { sentAt: Date.now() }, { signal }),
				onLost: (snapshot) => {
					this.timings.lost('heartbeat');
					logSessionLane('connection-heartbeat-lost', snapshot);
					this.error = 'Connection lost. Reconnecting…';
					this.changed();
					this.recoverFromClose(generation);
				},
				...(this.options.heartbeatIntervalMs === undefined
					? {}
					: { intervalMs: this.options.heartbeatIntervalMs }),
			});
			this.heartbeat = heartbeat;
			heartbeat.start();
			this.context = context;
			if (this.usesRemoteRecovery()) this.workspaceGeneration = generation;
			this.phase = 'ready';
			this.recoveryProgress = undefined;
			this.error = undefined;
			this.changed();
			this.report(client, hello, this.timings.ready());
			this.milestone('workspace-ready');
		};
		try {
			if (remoteRecovery)
				await this.loop.gate.withDeadline(attempt, hydrate(), undefined, () =>
					controller.abort(),
				);
			else await hydrate();
		} catch (cause) {
			await client.close().catch(() => undefined);
			if (this.client === client) this.client = undefined;
			if (remoteRecovery && controller.signal.aborted && !this.disposed)
				throw new Error('Workspace setup timed out. Retry connection.');
			throw cause;
		}
	}

	/** A degraded server is still usable and stays connected; only one this
	 * bundle cannot talk to at all is recorded incompatible. */
	private publishProfileStatus(
		status: ReturnType<typeof compatibilityToConnectionStatus>,
	): void {
		const store = this.options.profileStore;
		const profile = store?.get(this.profileId);
		if (store === undefined || profile === undefined) return;
		store.remember({ ...profile, status });
	}

	private isCurrent(generation: number): boolean {
		return this.loop.gate.currentGeneration === generation;
	}

	private recoverFromClose(generation: number): void {
		if (this.disposed) return;
		if (!this.loop.gate.shouldRecoverFromClose({ generation })) return;
		this.timings.lost('transport-closed');
		this.start(true);
	}

	/** Send one timing sample to a server that keeps them. The server decides
	 * whether recording is on; a failure here never touches the connection. */
	private report(
		client: TerminayClient | undefined,
		hello: ServerHello | undefined,
		sample: ConnectionMetricSample | undefined,
	): void {
		if (client === undefined || sample === undefined) return;
		if (!hello?.capabilities.includes(CONNECTION_METRICS_CAPABILITY)) return;
		void client
			.command(CONNECTION_METRICS_OPERATIONS.record, { sample })
			.catch(() => undefined);
	}
}

function readHostTimings(
	opened: ConnectionOpenResult,
): HostConnectTimings | undefined {
	try {
		return normalizeHostConnectTimings(opened.connectTimings?.());
	} catch {
		return undefined;
	}
}

/** Matched by its code, not its class: the error is thrown from the lazily
 * loaded feature tree this module deliberately does not import. */
function isWorkspaceSchemaIncompatible(cause: unknown): cause is Error {
	return (
		cause instanceof Error &&
		(cause as { code?: unknown }).code === 'workspace_schema_incompatible'
	);
}

function defaultCreateClient(options: TerminayClientOptions): TerminayClient {
	return new TerminayClient(options);
}

/** The feature projections are loaded on demand so this module stays a plain
 * lifecycle: a test can drive a whole connection without the renderer's
 * feature tree, and the tree is not pulled in until a server actually says
 * hello. */
async function defaultCreateContext(
	client: TerminayClient,
	hello: ServerHello,
	options: Readonly<{ onTransportClosed: () => void }>,
): Promise<WorkspaceConnectionContext> {
	const { createConnectedServerClientContext } = await import(
		'../rendererServerClient.js'
	);
	return createConnectedServerClientContext(client, hello, options);
}

const EMPTY_SNAPSHOT: ConnectionsSnapshot = Object.freeze({
	revision: 0,
	connections: Object.freeze([]),
	byServerId: new Map(),
});

/**
 * The set of connections one window holds.
 *
 * Order is attach order with the primary first, and it is the order the tab
 * strip groups by when the composition has nothing to say about a tab.
 */
export class ConnectionRegistry {
	private readonly entries = new Map<string, ConnectionEntry>();
	private readonly listeners = new Set<Listener>();
	private primaryProfileId: string | undefined;
	private revision = 0;
	private current: ConnectionsSnapshot = EMPTY_SNAPSHOT;
	private disposed = false;

	private readonly options: ConnectionRegistryOptions;

	constructor(options: ConnectionRegistryOptions) {
		this.options = options;
	}

	get snapshot(): ConnectionsSnapshot {
		return this.current;
	}

	subscribe(listener: Listener): () => void {
		this.listeners.add(listener);
		return () => {
			this.listeners.delete(listener);
		};
	}

	/** The connection whose bundle this window runs. Created exactly once per
	 * life of the registry: `dispose()` ends one life, and the next
	 * `startPrimary` — a StrictMode remount, or returning from the manager —
	 * starts another rather than crashing the shell. */
	startPrimary(
		profileId: string,
		hostContext?: TerminayHostContext,
	): WorkspaceConnection {
		if (this.primaryProfileId !== undefined)
			throw new Error('This window already has a primary connection.');
		this.disposed = false;
		this.primaryProfileId = profileId;
		// The primary is the selected profile, and selecting attaches it: a
		// workspace always runs against one server it chose.
		if (this.options.profileStore?.get(profileId) !== undefined)
			this.options.profileStore.select(profileId);
		const entry = this.createEntry(profileId, 'primary');
		entry.hostContext = hostContext;
		entry.start();
		this.publish();
		return entry.snapshot();
	}

	/** Attach a remembered profile. Attaching twice is a no-op, not an error:
	 * the connections control and a restored composition can both ask. */
	attach(profileId: string): WorkspaceConnection | undefined {
		// A disposed registry owns no connections: attaching to one would create
		// an entry nothing will ever tear down.
		if (this.disposed) return undefined;
		const existing = this.entries.get(profileId);
		if (existing !== undefined) return existing.snapshot();
		if (
			this.options.profileStore?.get(profileId) !== undefined &&
			!this.options.profileStore.isAttached(profileId)
		)
			this.options.profileStore.attach(profileId);
		const entry = this.createEntry(profileId, 'attached');
		entry.start();
		this.publish();
		return entry.snapshot();
	}

	/** Detaching closes this window's connection and nothing on the server. */
	async detach(profileId: string): Promise<void> {
		if (profileId === this.primaryProfileId)
			throw new Error('The primary connection cannot be detached.');
		const entry = this.entries.get(profileId);
		if (entry === undefined) return;
		// Detaching leaves the profile remembered and closes nothing on the
		// server: its terminals keep running and re-attaching finds them.
		if (this.options.profileStore?.isAttached(profileId) === true)
			this.options.profileStore.detach(profileId);
		this.entries.delete(profileId);
		this.publish();
		await entry.dispose();
	}

	get(profileId: string): WorkspaceConnection | undefined {
		return this.entries.get(profileId)?.snapshot();
	}

	forServer(serverId: string): WorkspaceConnection | undefined {
		return this.current.byServerId.get(serverId);
	}

	/** The document came back to the foreground: probe every connection now
	 * rather than waiting out each one's interval. */
	resume(): void {
		for (const entry of this.entries.values()) entry.resume();
	}

	resumeRemotePrimary(): void {
		if (this.primaryProfileId !== undefined)
			this.entries.get(this.primaryProfileId)?.resume();
	}

	/** The document was hidden. */
	suspend(): void {
		for (const entry of this.entries.values()) entry.suspend();
	}

	async dispose(): Promise<void> {
		this.disposed = true;
		// The primary slot is freed with everything else, so a remount can start
		// this registry over instead of throwing.
		this.primaryProfileId = undefined;
		const entries = [...this.entries.values()];
		this.entries.clear();
		this.publish();
		await Promise.all(entries.map((entry) => entry.dispose()));
	}

	private createEntry(
		profileId: string,
		role: ConnectionRole,
	): ConnectionEntry {
		const entry = new ConnectionEntry(profileId, role, this.options, () => {
			entry.invalidate();
			this.publish();
		});
		this.entries.set(profileId, entry);
		return entry;
	}

	private publish(): void {
		if (this.disposed && this.entries.size > 0) return;
		this.revision += 1;
		const ordered: WorkspaceConnection[] = [];
		const byServerId = new Map<string, WorkspaceConnection>();
		for (const entry of this.entries.values()) {
			const view = entry.snapshot();
			if (view.role === 'primary') ordered.unshift(view);
			else ordered.push(view);
			// Two profiles can point at one server. First attached wins the key,
			// so a duplicate never displaces the connection the tabs already use.
			if (view.serverId !== undefined && !byServerId.has(view.serverId))
				byServerId.set(view.serverId, view);
		}
		const primary = ordered.find((entry) => entry.role === 'primary');
		this.current = Object.freeze({
			revision: this.revision,
			connections: Object.freeze(ordered),
			byServerId,
			...(primary === undefined ? {} : { primary }),
		});
		for (const listener of [...this.listeners]) listener(this.current);
	}
}
