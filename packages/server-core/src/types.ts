import type {
	AuthScope,
	ByteTransport,
	ClientHello,
	CommandEnvelope,
	JsonValue,
	ProtocolError,
	ProtocolId,
	ProtocolLimits,
	QueryEnvelope,
	TransportCloseCode,
} from '@terminay/protocol';

/** A canonical identity returned by the transport/application authenticator. */
export interface AuthenticatedClient {
	/** Identity from the authentication layer, never from hello.authScope. */
	readonly clientId: ProtocolId;
	/** The enrolled device this client belongs to, where it has one. Several
	 * clients, one per window, may share a device. Authority and audit read
	 * this; a client identity is only ever a key. */
	readonly deviceId?: ProtocolId;
	readonly authScope: AuthScope;
	/** Named privileged operations granted by the transport/device authority.
	 * Scope remains the coarse read/write gate; services enforce these grants. */
	readonly permissions?: readonly string[];
	/** Optional transport/application claims. Claims are never sent back to clients. */
	readonly claims?: JsonValue;
}

export interface AuthenticationContext {
	readonly hello: ClientHello;
	readonly signal: AbortSignal;
}

export type AuthenticationResult = AuthenticatedClient | ProtocolError;

export type AuthenticateClient = (
	context: AuthenticationContext,
) => AuthenticationResult | Promise<AuthenticationResult>;

export interface ServerIdentity {
	readonly serverId: ProtocolId;
	readonly serverVersion: string;
	readonly capabilities: readonly string[];
	readonly limits?: ProtocolLimits;
}

export interface RequestContext {
	readonly connectionId: ProtocolId;
	readonly clientId: ProtocolId;
	/** The enrolled device behind this client, where it has one. State that
	 * must outlive a window, and anything that names who acted, keys on this
	 * rather than on the client identity. */
	readonly deviceId?: ProtocolId;
	readonly authScope: AuthScope;
	readonly permissions?: readonly string[];
	readonly claims?: JsonValue;
	/** Feature capabilities the client declared in its hello. A feature that
	 * changes what a projection contains (for example `automations.v1`) is
	 * served only to connections that negotiated it. */
	readonly clientCapabilities?: readonly string[];
	readonly signal: AbortSignal;
	readonly deadline?: number;
	readonly expectedRevision?: number;
}

export interface QueryRequest {
	readonly envelope: QueryEnvelope;
	readonly body: Uint8Array;
	readonly context: RequestContext;
}

export interface CommandRequest {
	readonly envelope: CommandEnvelope;
	readonly body: Uint8Array;
	readonly context: RequestContext;
}

export interface BinaryQueryHandlerResult {
	readonly result: JsonValue;
	readonly body: Uint8Array;
}

export type QueryHandler = (
	request: QueryRequest,
) =>
	| JsonValue
	| BinaryQueryHandlerResult
	| Promise<JsonValue | BinaryQueryHandlerResult>;

export interface CommandHandlerResult {
	readonly result?: JsonValue;
	readonly revision?: number;
}

export type CommandHandler = (
	request: CommandRequest,
) =>
	| CommandHandlerResult
	| JsonValue
	| Promise<CommandHandlerResult | JsonValue>;

export interface OperationPolicy {
	readonly scope?: AuthScope;
	readonly query?: QueryHandler;
	readonly command?: CommandHandler;
}

export interface OperationRegistries {
	readonly queries?:
		| ReadonlyMap<string, QueryHandler>
		| Record<string, QueryHandler>;
	readonly commands?:
		| ReadonlyMap<string, CommandHandler>
		| Record<string, CommandHandler>;
	readonly policies?:
		| ReadonlyMap<string, OperationPolicy>
		| Record<string, OperationPolicy>;
}

export interface OrderedEvent {
	readonly revision: number;
	readonly cursor: string;
	readonly event: string;
	readonly payload: JsonValue;
	/** Ephemeral transport bytes for a live event. They are never journaled. */
	readonly body?: Uint8Array;
}

export interface EventSubscription {
	readonly subscriptionId: ProtocolId;
	readonly fromRevision: number;
	readonly signal?: AbortSignal;
}

export interface ResyncSnapshot {
	readonly revision: number;
	readonly cursor: string;
	readonly payload: JsonValue;
}

export interface EventReplay {
	readonly kind: 'events' | 'resync';
	readonly events: readonly OrderedEvent[];
	readonly snapshot?: ResyncSnapshot;
	/** Resync watermark the client should adopt. Present on a resync whose
	 * starting revision was ahead of the journal, where the journal's own
	 * revision and cursor replace the client's stale ones. */
	readonly revision?: number;
	readonly cursor?: string;
}

export type EventListener = (event: OrderedEvent) => void;

export interface EventJournalOptions {
	readonly maxEvents?: number;
	readonly initialRevision?: number;
	readonly initialCursor?: string;
	readonly snapshot?: () => ResyncSnapshot | Promise<ResyncSnapshot>;
}

/** Schedules and cancels the heartbeat silence deadline. */
export interface HeartbeatTimers {
	setTimeout(handler: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

export interface ServerCoreOptions extends ServerIdentity, OperationRegistries {
	readonly authenticate?: AuthenticateClient;
	readonly eventJournal?: OrderedEventJournalLike;
	readonly maxConnections?: number;
	/** Inbound silence a heartbeat client may show before the server reaps it.
	 * Applies only to clients advertising `connection.heartbeat`. */
	readonly heartbeatTimeoutMs?: number;
	/** How late the silence deadline may fire before the lateness is read as
	 * the server itself having been suspended. Defaults to the smaller of 5s
	 * and half the deadline. */
	readonly heartbeatSuspendToleranceMs?: number;
	/** Wall clock the silence deadline is measured against. */
	readonly heartbeatNow?: () => number;
	/** What schedules the silence deadline. Defaults to the global timers. */
	readonly heartbeatTimers?: HeartbeatTimers;
	readonly defaultQueryScope?: AuthScope;
	readonly defaultCommandScope?: AuthScope;
	/** The server data root. Only chooses the wording of a permission refusal. */
	readonly dataRoot?: string;
	/** Presentation-lane unconfirmed-bytes bound. Catch-up on a fresh
	 * presentation is derived from this so a lowered host limit cannot
	 * hydrate into congestion. */
	readonly maxTerminalUnconfirmedBytes?: number;
	/** Clock a presentation lane's unconfirmed-age bound is measured against.
	 * Defaults to `Date.now`. */
	readonly terminalDeliveryNow?: () => number;

	/** Optional server-owned projection applied immediately before a journal
	 * event is replayed or sent to an authenticated client. */
	readonly projectEvent?: (
		event: OrderedEvent,
		client: AuthenticatedClient | undefined,
		/** What the connection negotiated in its hello. */
		connection?: { readonly clientCapabilities?: readonly string[] },
	) => OrderedEvent | undefined;
	/** Runs once a connection's hello has been authenticated and answered. A
	 * connection that opened is always reported closed afterwards. */
	readonly onConnectionOpened?: (
		connectionId: ProtocolId,
		client: AuthenticatedClient,
	) => void;
	/** Host-owned cleanup for connection-scoped protocol adapters. Teardown is
	 * scoped to the exact connection: another live connection authenticated by
	 * the same client keeps its attachments, leases, and subscriptions. */
	readonly onConnectionClosed?: (
		connectionId: ProtocolId,
		clientId: ProtocolId,
	) => void;
	/** Internal attachment-owned output suppression after presentation
	 * congestion. The PTY and canonical checkpoint remain live. */
	readonly onTerminalCongestion?: (
		attachmentId: ProtocolId,
		clientId: ProtocolId,
		connectionId: ProtocolId,
	) => void;
}

export interface OrderedEventJournalLike {
	readonly revision: number;
	readonly cursor: string;
	append(event: string, payload: JsonValue): OrderedEvent;
	/** Publish a live event without advancing or consuming retained history. */
	publishTransient(
		event: string,
		payload: JsonValue,
		body?: Uint8Array,
	): OrderedEvent;
	replay(afterRevision?: number): EventReplay | Promise<EventReplay>;
	subscribe(listener: EventListener): () => void;
}

export interface ConnectionOptions {
	readonly connectionId?: ProtocolId;
	/** Authority established by the concrete transport before application
	 * framing starts. When present, ClientHello is negotiation metadata only and
	 * cannot replace the authenticated identity, scope, or claims. */
	readonly authenticatedClient?: AuthenticatedClient;
	readonly signal?: AbortSignal;
	readonly handshakeTimeoutMs?: number;
	/** Internal lifecycle observer; runs exactly once even for unauthenticated
	 * handshakes so connection limits and host tracking cannot leak. */
	readonly onClosed?: () => void;
	/** How far the handshake got: a client hello arrived, then it was answered
	 * and the connection is open. Carries nothing the client sent. */
	readonly onHandshake?: (stage: 'hello-received' | 'opened') => void;
	/** Metadata-only delivery diagnostics. Frames and application payloads are
	 * intentionally unavailable at this boundary. */
	readonly onDeliveryDiagnostic?: (
		diagnostic: ConnectionDeliveryDiagnostic,
	) => void;
	/**
	 * Compress frames for a client that advertises `connection.deflate-frames`
	 * (ADR-0168). Set only on routes that cross a network; an in-process
	 * route gains nothing from it.
	 */
	readonly compressFrames?: boolean;
	/** Per-kind counts of what the connection sent: every 10 seconds in which
	 * it sent anything, and once when it closes. Metadata only. */
	readonly onTrafficSummary?: (summary: ConnectionTrafficSummary) => void;
}

export interface ConnectionTrafficSummary {
	/** Whether frames on this connection are being compressed. */
	readonly compressed: boolean;
	/** True for the report made as the connection closes. */
	readonly final: boolean;
	readonly intervalMs: number;
	readonly kinds: readonly import('./outboundDelivery.js').OutboundTrafficCount[];
}

export interface ConnectionDeliveryDiagnostic {
	readonly phase: 'terminal_congestion' | 'failure' | 'closed';
	readonly code: TransportCloseCode;
	readonly queuedBytes: number;
	readonly queuedFrames: number;
	readonly attachmentId?: string;
	readonly confirmedPosition?: number;
	readonly headPosition?: number;
}

export interface ServerConnectionLike {
	readonly connectionId: ProtocolId;
	readonly state: 'new' | 'handshaking' | 'open' | 'closing' | 'closed';
	readonly client: AuthenticatedClient | undefined;
	start(signal?: AbortSignal): Promise<void>;
	process(frame: Uint8Array, body?: Uint8Array): Promise<void>;
	subscribe(
		subscriptionId: ProtocolId,
		fromRevision?: number,
	): Promise<EventReplay>;
	close(reason?: ProtocolError): Promise<void>;
}

export interface ConnectionFactory {
	accept(
		transport: ByteTransport,
		options?: ConnectionOptions,
	): ServerConnectionLike;
}

export function isJsonObject(
	value: JsonValue,
): value is { readonly [key: string]: JsonValue } {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isAuthenticatedClient(
	value: unknown,
): value is AuthenticatedClient {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		return false;
	const candidate = value as Record<string, unknown>;
	return (
		typeof candidate.clientId === 'string' &&
		typeof candidate.authScope === 'string'
	);
}
