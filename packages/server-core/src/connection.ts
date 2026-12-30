import {
	type ByteTransport,
	type CancelEnvelope,
	type ClientHello,
	COMMAND_RESULT_BODY_CAPABILITY,
	type CommandEnvelope,
	type CommandResultEnvelope,
	DEFAULT_PROTOCOL_LIMITS,
	DEFLATE_FRAMES_CAPABILITY,
	decodeFrame,
	type Envelope,
	encodeCanonicalJson,
	encodeFrame,
	type JsonValue,
	negotiateVersion,
	ProtocolException,
	protocolError,
	QUERY_RESULT_BODY_CAPABILITY,
	type QueryEnvelope,
	type QueryResultEnvelope,
	SERVER_DESKTOP_PREFIX,
	type ServerHello,
	validateEnvelope,
} from '@terminay/protocol';
import { authError, validateIdentity } from './auth.js';
import { canReadBotEvents } from './botService/authority.js';
import { hasServerDesktopAuthority } from './serverDesktop/authority.js';
import {
	createOperationDispatcher,
	type OperationDispatcher,
} from './dispatcher.js';
import { OrderedEventJournal } from './events.js';
import { recordStreamDiagnostic } from './streamDiagnostics.js';
import { createDeflateFrameEncoder } from './frameCompression.js';
import {
	OutboundDeliveryError,
	OutboundDeliveryPump,
	type OutboundDeliverySnapshot,
	type TerminalDeliveryCongestion,
} from './outboundDelivery.js';
import type {
	AuthenticateClient,
	AuthenticatedClient,
	ConnectionOptions,
	EventReplay,
	HeartbeatTimers,
	OrderedEvent,
	OrderedEventJournalLike,
	ServerConnectionLike,
	ServerCoreOptions,
} from './types.js';

type State = 'new' | 'handshaking' | 'open' | 'closing' | 'closed';

/** The application-protocol liveness probe. A client that advertises
 * `connection.heartbeat` promises to issue this query on an interval. */
export const CONNECTION_PING_OPERATION = 'connection.ping';
export const CONNECTION_HEARTBEAT_CAPABILITY = 'connection.heartbeat';
/**
 * How long a heartbeat client may be silent before the server reaps it.
 *
 * A transport can stop delivering while every datachannel still reports
 * `open`, and no close event ever arrives. Inbound silence is the only
 * evidence the server gets, so it is the signal — six missed 10s pings.
 */
export const DEFAULT_HEARTBEAT_TIMEOUT_MS = 60_000;
/** Upper bound on the lateness tolerated before a fired silence deadline is
 * read as a suspension of the server rather than silence from the client. */
export const MAX_HEARTBEAT_SUSPEND_TOLERANCE_MS = 5_000;

/** The process's own timers. The deadline never keeps the process alive. */
const GLOBAL_HEARTBEAT_TIMERS: HeartbeatTimers = {
	setTimeout(handler, ms) {
		const timer = globalThis.setTimeout(handler, ms);
		timer.unref?.();
		return timer;
	},
	clearTimeout(handle) {
		globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>);
	},
};

const MAX_IN_FLIGHT_FEATURES = 64;
const MAX_PENDING_FEATURES = 256;
interface PendingFeature {
	readonly envelope: QueryEnvelope | CommandEnvelope;
	readonly body: Uint8Array;
	readonly bytes: number;
	readonly resolve: () => void;
	readonly deadline?: number;
	timer?: ReturnType<typeof setTimeout>;
}

interface InFlightRequest {
	readonly controller: AbortController;
	readonly detachConnectionAbort: () => void;
}

function id(): string {
	const value =
		typeof globalThis.crypto?.randomUUID === 'function'
			? globalThis.crypto.randomUUID()
			: `${Date.now()}-${Math.random()}`;
	return `server-${value}`.slice(0, 128);
}

/** How often a connection reports what it sent (ADR-0168). */
export const TRAFFIC_SUMMARY_INTERVAL_MS = 10_000;

/** One protocol connection. Authentication and application dispatch remain
 * separate from the concrete transport and from Electron. */
export class ServerConnection implements ServerConnectionLike {
	readonly connectionId: string;
	private currentState: State = 'new';
	private authenticatedClient: AuthenticatedClient | undefined;
	private readonly clientCapabilities = new Set<string>();
	/** Numbers the byte-carrying events sent, so none replaces another. */
	private streamedEventItems = 0;
	private readonly dispatcher: OperationDispatcher;
	private readonly options: ServerCoreOptions;
	private readonly transport: ByteTransport;
	private readonly outbound: OutboundDeliveryPump;
	private readonly journal: OrderedEventJournalLike;
	private readonly authenticate: AuthenticateClient;
	private readonly transportAuthenticatedClient:
		| AuthenticatedClient
		| undefined;
	private readerTask: Promise<void> | undefined;
	private readonly abortController = new AbortController();
	private readonly inFlightRequests = new Map<string, InFlightRequest>();
	private readonly pendingFeatures: PendingFeature[] = [];
	private readonly pendingFeatureIds = new Map<string, PendingFeature>();
	private pendingFeatureBytes = 0;
	private activeFeatures = 0;
	private readonly eventSubscriptions = new Map<string, () => void>();
	private connectionCleaned = false;
	private heartbeatTimer: unknown;
	private readonly heartbeatTimeoutMs: number;
	private readonly heartbeatSuspendToleranceMs: number;
	private readonly heartbeatNow: () => number;
	private readonly heartbeatTimers: HeartbeatTimers;
	private readonly onClosed: (() => void) | undefined;
	private readonly onHandshake: ConnectionOptions['onHandshake'];
	private readonly onDeliveryDiagnostic: ConnectionOptions['onDeliveryDiagnostic'];
	private readonly compressFrames: boolean;
	private framesCompressed = false;
	private readonly onTrafficSummary: ConnectionOptions['onTrafficSummary'];
	private trafficTimer: ReturnType<typeof setInterval> | undefined;
	private closeTask: Promise<void> | undefined;

	constructor(
		transport: ByteTransport,
		options: ServerCoreOptions,
		connectionOptions: ConnectionOptions = {},
	) {
		this.transport = transport;
		this.options = options;
		this.connectionId = connectionOptions.connectionId ?? id();
		this.journal = options.eventJournal ?? new OrderedEventJournal();
		this.authenticate =
			options.authenticate ??
			((context) => ({ clientId: context.hello.clientId, authScope: 'none' }));
		this.transportAuthenticatedClient = connectionOptions.authenticatedClient;
		this.heartbeatTimeoutMs =
			options.heartbeatTimeoutMs ?? DEFAULT_HEARTBEAT_TIMEOUT_MS;
		this.heartbeatSuspendToleranceMs =
			options.heartbeatSuspendToleranceMs ??
			Math.min(
				MAX_HEARTBEAT_SUSPEND_TOLERANCE_MS,
				this.heartbeatTimeoutMs / 2,
			);
		this.heartbeatNow = options.heartbeatNow ?? Date.now;
		this.heartbeatTimers = options.heartbeatTimers ?? GLOBAL_HEARTBEAT_TIMERS;
		this.dispatcher = createOperationDispatcher(options);
		this.onClosed = connectionOptions.onClosed;
		this.onHandshake = connectionOptions.onHandshake;
		this.onDeliveryDiagnostic = connectionOptions.onDeliveryDiagnostic;
		this.compressFrames = connectionOptions.compressFrames === true;
		this.onTrafficSummary = connectionOptions.onTrafficSummary;
		this.outbound = new OutboundDeliveryPump(
			transport,
			{
				maxQueuedBytes:
					options.limits?.maxQueuedBytes ??
					DEFAULT_PROTOCOL_LIMITS.maxQueuedBytes,
				...(options.maxTerminalUnconfirmedBytes === undefined
					? {}
					: {
							maxTerminalUnconfirmedBytes: options.maxTerminalUnconfirmedBytes,
						}),
			},
			(error, snapshot) => this.handleOutboundFailure(error, snapshot),
			(congestion) => this.handleTerminalCongestion(congestion),
			options.terminalDeliveryNow,
		);
		this.outbound.setDiagnosticLabel(this.connectionId);
	}

	get state(): State {
		return this.currentState;
	}
	get client(): AuthenticatedClient | undefined {
		return this.authenticatedClient;
	}

	async start(signal?: AbortSignal): Promise<void> {
		if (this.currentState !== 'new') return;
		this.currentState = 'handshaking';
		try {
			await this.transport.open(signal);
		} catch (cause) {
			const reason = {
				code: 'unavailable' as const,
				message: 'transport failed to open',
				cause,
			};
			this.outbound.close(reason);
			this.abortController.abort(cause);
			this.cleanupConnection();
			this.currentState = 'closed';
			this.reportDeliveryDiagnostic({
				phase: 'closed',
				code: reason.code,
				queuedBytes: 0,
				queuedFrames: 0,
			});
			throw cause;
		}
		this.readerTask = this.readLoop();
		await this.readerTask;
	}

	async process(frame: Uint8Array, body = new Uint8Array()): Promise<void> {
		const decoded = decodeFrame(frame, this.options.limits);
		await this.processEnvelope(
			decoded.envelope,
			body.byteLength === 0 ? decoded.body : body,
			frame.byteLength + body.byteLength,
		);
	}

	async subscribe(
		subscriptionId: string,
		fromRevision = 0,
	): Promise<EventReplay> {
		if (this.currentState !== 'open') throw new Error('connection is not open');
		validateIdentity(subscriptionId, 'read');
		const replay = await Promise.resolve(this.journal.replay(fromRevision));
		return {
			...replay,
			events: replay.events.flatMap((event) => {
				const projected = this.projectEvent(event);
				return projected === undefined ? [] : [projected];
			}),
		};
	}

	async close(reason?: ReturnType<typeof protocolError>): Promise<void> {
		if (this.closeTask !== undefined) return this.closeTask;
		if (this.currentState === 'closed') return;
		const closeReason = {
			code:
				reason?.code === 'unauthorized'
					? ('unauthorized' as const)
					: ('normal' as const),
			...(reason?.message === undefined ? {} : { message: reason.message }),
		};
		this.currentState = 'closing';
		this.outbound.close(closeReason);
		this.abortController.abort(
			reason === undefined ? undefined : new Error(reason.message),
		);
		this.cleanupConnection();
		this.closeTask = (async () => {
			try {
				await this.transport.close(closeReason);
			} finally {
				this.currentState = 'closed';
				this.reportDeliveryDiagnostic({
					phase: 'closed',
					code: closeReason.code,
					queuedBytes: 0,
					queuedFrames: 0,
				});
			}
		})();
		return this.closeTask;
	}

	private async readLoop(): Promise<void> {
		const inFlight = new Set<Promise<void>>();
		let framesThisTurn = 0;
		try {
			for await (const frame of this.transport.incoming) {
				// Keep the handshake ordered, then let the transport close reach the
				// connection abort signal while a long-running command is in flight.
				// Request correlation ids preserve response ownership after this point.
				this.noteInboundFrame();
				if (this.currentState === 'handshaking') {
					await this.process(frame);
					// A refused hello closed the connection: read nothing behind it, and
					// do not let a transport that failed meanwhile reject start().
					if (this.closeTask !== undefined) break;
					continue;
				}
				const task = this.process(frame).catch(() => undefined);
				inFlight.add(task);
				void task.finally(() => inFlight.delete(task));
				// A MessagePort may already have a populated queue when its transferred
				// endpoint starts. Feature admission bounds dispatch; bound each microtask
				// turn so Electron's main loop remains responsive under a frame storm.

				framesThisTurn += 1;
				if (framesThisTurn >= 128) {
					framesThisTurn = 0;
					await new Promise<void>((resolve) =>
						globalThis.setTimeout(resolve, 0),
					);
				}
			}
		} finally {
			// A connection that began closing itself (a refused hello, a failed
			// authentication) has already reported its close; it did not disconnect.
			const disconnected = this.closeTask === undefined;
			if (disconnected) {
				const reason = {
					code: 'unavailable' as const,
					message: 'transport disconnected',
				};
				this.outbound.close(reason);
				this.abortController.abort(new Error(reason.message));
			}
			this.clearPendingFeatures();
			await Promise.all([...inFlight]);
			if (disconnected && this.closeTask === undefined) {
				this.cleanupConnection();
				this.currentState = 'closed';
				this.reportDeliveryDiagnostic({
					phase: 'closed',
					code: 'unavailable',
					queuedBytes: 0,
					queuedFrames: 0,
				});
			}
		}
	}

	private async processEnvelope(
		envelope: Envelope,
		body: Uint8Array,
		frameBytes: number,
	): Promise<void> {
		validateEnvelope(envelope);
		if (this.currentState === 'handshaking') {
			if (envelope.type !== 'client_hello') {
				await this.send({
					type: 'error',
					error: protocolError('unauthorized', 'client hello required'),
				});
				return;
			}
			await this.handleHello(envelope);
			return;
		}
		if (this.currentState !== 'open') return;
		if (envelope.type === 'query' && envelope.operation === CONNECTION_PING_OPERATION)
			await this.handleQuery(envelope, body);
		else if (envelope.type === 'query' || envelope.type === 'command')
			await this.admitFeature(envelope, body, frameBytes);
		else if (envelope.type === 'cancel') this.cancelRequest(envelope);
	}

	private async admitFeature(envelope: QueryEnvelope | CommandEnvelope, body: Uint8Array, bytes: number): Promise<void> {
		const correlation = envelope.type === 'query' ? envelope.queryId : envelope.correlationId;
		if (this.pendingFeatureIds.has(correlation) || this.inFlightRequests.has(correlation)) {
			await this.sendFeatureError(envelope, duplicateRequestError());
			return;
		}
		if (this.activeFeatures < MAX_IN_FLIGHT_FEATURES && this.pendingFeatures.length === 0) {
			await this.dispatchFeature(envelope, body);
			return;
		}
		const maxBytes = this.options.limits?.maxQueuedBytes ?? DEFAULT_PROTOCOL_LIMITS.maxQueuedBytes;
		if (this.pendingFeatures.length >= MAX_PENDING_FEATURES || this.pendingFeatureBytes + bytes > maxBytes) {
			recordStreamDiagnostic('transport', 'inbound_feature_queue_exhausted', { connectionId: this.connectionId, queuedBytes: this.pendingFeatureBytes, queuedFrames: this.pendingFeatures.length });
			const error = new OutboundDeliveryError({ code: 'resource', message: 'connection inbound feature queue limit reached' });
			this.outbound.close(error.reason);
			await this.failConnection(error);
			return;
		}
		await new Promise<void>(resolve => {
			const item: PendingFeature = { envelope, body, bytes, resolve, ...(envelope.deadlineMs === undefined ? {} : { deadline: Date.now() + envelope.deadlineMs }) };
			this.pendingFeatures.push(item);
			this.pendingFeatureIds.set(correlation, item);
			this.pendingFeatureBytes += bytes;
			this.armPendingDeadline(item);
		});
	}

	private async dispatchFeature(envelope: QueryEnvelope | CommandEnvelope, body: Uint8Array): Promise<void> {
		this.activeFeatures++;
		try {
			if (envelope.type === 'query') await this.handleQuery(envelope, body);
			else await this.handleCommand(envelope, body);
		} finally {
			this.activeFeatures--;
			this.drainFeatures();
		}
	}

	private drainFeatures(): void {
		while (this.currentState === 'open' && !this.abortController.signal.aborted && this.activeFeatures < MAX_IN_FLIGHT_FEATURES && this.pendingFeatures.length > 0) {
			const item = this.pendingFeatures[0]!;
			this.removePendingFeature(item);
			const remaining = item.deadline === undefined ? undefined : item.deadline - Date.now();
			if (remaining !== undefined && remaining <= 0) {
				void this.sendFeatureError(item.envelope, protocolError('deadline', 'operation deadline exceeded')).catch(() => undefined).finally(item.resolve);
				continue;
			}
			const envelope = remaining === undefined ? item.envelope : { ...item.envelope, deadlineMs: remaining };
			void this.dispatchFeature(envelope, item.body).catch(() => undefined).finally(item.resolve);
		}
	}

	private removePendingFeature(item: PendingFeature): void {
		const index = this.pendingFeatures.indexOf(item);
		if (index < 0) return;
		this.pendingFeatures.splice(index, 1);
		this.pendingFeatureBytes -= item.bytes;
		this.pendingFeatureIds.delete(item.envelope.type === 'query' ? item.envelope.queryId : item.envelope.correlationId);
		if (item.timer !== undefined) clearTimeout(item.timer);
	}

	private armPendingDeadline(item: PendingFeature): void {
		if (item.deadline === undefined) return;
		item.timer = setTimeout(() => {
			if (!this.pendingFeatures.includes(item)) return;
			if (item.deadline! > Date.now()) { this.armPendingDeadline(item); return; }
			this.removePendingFeature(item);
			void this.sendFeatureError(item.envelope, protocolError('deadline', 'operation deadline exceeded')).catch(() => undefined).finally(item.resolve);
		}, Math.max(0, Math.min(2147483647, item.deadline - Date.now())));
	}

	private clearPendingFeatures(): void {
		for (const item of this.pendingFeatures.splice(0)) {
			if (item.timer !== undefined) clearTimeout(item.timer);
			item.resolve();
		}
		this.pendingFeatureIds.clear();
		this.pendingFeatureBytes = 0;
	}

	private async sendFeatureError(envelope: QueryEnvelope | CommandEnvelope, error: ReturnType<typeof protocolError>): Promise<void> {
		await this.send(envelope.type === 'query'
			? { type: 'query_result', queryId: envelope.queryId, ok: false, error }
			: { type: 'command_result', commandId: envelope.commandId, correlationId: envelope.correlationId, ok: false, error });
	}

	private reportHandshake(stage: 'hello-received' | 'opened'): void {
		try {
			this.onHandshake?.(stage);
		} catch {
			/* an observer of the handshake cannot affect the connection */
		}
	}

	private async handleHello(hello: ClientHello): Promise<void> {
		this.reportHandshake('hello-received');
		let auth: AuthenticatedClient | ReturnType<typeof authError>;
		try {
			auth =
				this.transportAuthenticatedClient ??
				(await this.authenticate({
					hello,
					signal: this.abortController.signal,
				}));
		} catch {
			auth = authError();
		}
		if ('code' in auth) {
			try {
				await this.send({ type: 'error', error: auth });
			} catch {
				/* the peer left before the refusal was written; close regardless */
			}
			await this.close(auth);
			return;
		}
		validateIdentity(auth.clientId, auth.authScope);
		let version: number;
		try {
			version = negotiateVersion(hello.protocolMin, hello.protocolMax);
		} catch (cause) {
			await this.refuseHello(hello, cause);
			return;
		}
		this.clientCapabilities.clear();
		for (const capability of hello.capabilities)
			this.clientCapabilities.add(capability);
		this.authenticatedClient = auth;
		const server: ServerHello = {
			type: 'server_hello',
			protocolVersion: version,
			serverId: this.options.serverId,
			serverVersion: this.options.serverVersion,
			clientId: auth.clientId,
			capabilities: [...this.options.capabilities],
			limits: { ...(this.options.limits ?? {}) },
			authScope: auth.authScope,
		};
		await this.send(server);
		// Only frames after the hello are compressed: the client learns from the
		// hello that it may receive them (ADR-0168).
		if (
			this.compressFrames &&
			this.clientCapabilities.has(DEFLATE_FRAMES_CAPABILITY)
		) {
			this.outbound.setWireEncoder(createDeflateFrameEncoder());
			this.framesCompressed = true;
		}
		this.currentState = 'open';
		this.startTrafficSummary();
		if (!this.connectionCleaned) this.reportHandshake('opened');
		try {
			// A connection torn down while its hello was being answered has
			// already been reported closed, and is not reported open after it.
			if (!this.connectionCleaned)
				this.options.onConnectionOpened?.(this.connectionId, auth);
		} catch {
			/* an observer of the open cannot affect the connection */
		}
		// Capabilities are only known once the hello is processed, so the silence
		// deadline for a heartbeat client starts here rather than on its own frame.
		this.noteInboundFrame();
	}

	/**
	 * Answer a hello whose protocol range cannot be negotiated, then close.
	 *
	 * A client that hears nothing cannot tell an incompatible server from an
	 * unreachable one, and an open socket per retry leaks. A range that does not
	 * overlap gets `incompatible_version` so the client can say which side to
	 * upgrade; an inverted range is answered like any other invalid frame. The
	 * peer may already be gone, so a failed reply still closes the connection.
	 */
	private async refuseHello(hello: ClientHello, cause: unknown): Promise<void> {
		if (!(cause instanceof ProtocolException)) throw cause;
		const { supportedMin, supportedMax } = cause;
		const incompatible =
			cause.code === 'incompatible' &&
			supportedMin !== undefined &&
			supportedMax !== undefined;
		const error = incompatible
			? protocolError('incompatible', cause.message, { supportedMin, supportedMax })
			: protocolError(cause.code, cause.message);
		try {
			await this.send(
				incompatible
					? {
							type: 'incompatible_version',
							supportedMin,
							supportedMax,
							requestedMin: hello.protocolMin,
							requestedMax: hello.protocolMax,
							error,
						}
					: { type: 'error', error },
			);
		} catch {
			/* the peer left before the refusal was written; close regardless */
		}
		await this.close(error);
	}

	/**
	 * Restart the inbound-silence deadline.
	 *
	 * Only a client that advertised `connection.heartbeat` is reaped: it has
	 * promised to keep proving liveness. A Local Desktop, MCP, or test client
	 * that makes no such promise may idle indefinitely.
	 */
	private noteInboundFrame(): void {
		if (!this.clientCapabilities.has(CONNECTION_HEARTBEAT_CAPABILITY)) return;
		this.armHeartbeatDeadline();
	}

	private armHeartbeatDeadline(): void {
		if (this.heartbeatTimer !== undefined)
			this.heartbeatTimers.clearTimeout(this.heartbeatTimer);
		const armedAt = this.heartbeatNow();
		this.heartbeatTimer = this.heartbeatTimers.setTimeout(() => {
			this.heartbeatTimer = undefined;
			if (this.currentState !== 'open') return;
			// A deadline that fires late came due while this process was not
			// running: a sleeping machine, a paused container. The client had no
			// chance to be heard in that time, so it proves nothing about the
			// client. Give it one deadline measured while the server is awake.
			const overshootMs =
				this.heartbeatNow() - armedAt - this.heartbeatTimeoutMs;
			if (overshootMs > this.heartbeatSuspendToleranceMs) {
				this.armHeartbeatDeadline();
				return;
			}
			void this.failConnection(
				new OutboundDeliveryError({
					code: 'timeout',
					message: 'application heartbeat timed out',
				}),
			).catch(() => undefined);
		}, this.heartbeatTimeoutMs);
	}

	private async handleQuery(
		query: QueryEnvelope,
		body: Uint8Array,
	): Promise<void> {
		if (query.operation === CONNECTION_PING_OPERATION) {
			// Liveness is answered by the connection itself, so a busy or misconfigured
			// operation registry can never make a live connection look dead.
			await this.send(
				{
					type: 'query_result',
					queryId: query.queryId,
					ok: true,
					result: { sentAt: pingSentAt(query.payload), serverTime: Date.now() },
				},
				undefined,
				`result:${query.operation}`,
			);
			return;
		}
		const request = this.beginRequest(query.queryId);
		if (request === undefined) {
			await this.send({
				type: 'query_result',
				queryId: query.queryId,
				ok: false,
				error: duplicateRequestError(),
			});
			return;
		}
		try {
			const dispatched = await this.dispatcher.query({
				envelope: query,
				body,
				context: this.context(query, request.controller.signal),
			});
			const result = this.carryResultInBody(
				dispatched.envelope,
				dispatched.body,
			);
			await this.send(
				result.envelope,
				result.body,
				`result:${query.operation}`,
			);
		} catch (error) {
			await this.send({
				type: 'query_result',
				queryId: query.queryId,
				ok: false,
				error: responseFailureError(error),
			}).catch(() => undefined);
		} finally {
			this.finishRequest(query.queryId, request);
		}
	}

	private async handleCommand(
		command: CommandEnvelope,
		body: Uint8Array,
	): Promise<void> {
		const request = this.beginRequest(command.correlationId);
		if (request === undefined) {
			await this.send({
				type: 'command_result',
				commandId: command.commandId,
				correlationId: command.correlationId,
				ok: false,
				error: duplicateRequestError(),
			});
			return;
		}
		try {
			if (command.operation === 'events.subscribe') {
				const result = await this.validateEventSubscription(command);
				await this.send(result, undefined, `result:${command.operation}`);
				if (result.ok) await this.activateEventSubscription(command);
				return;
			}
			if (command.operation === 'events.unsubscribe') {
				const result = this.unsubscribeEventSubscription(command);
				await this.send(result, undefined, `result:${command.operation}`);
				return;
			}
			const dispatched = await this.dispatcher.commandWithOutcome({
				envelope: command,
				body,
				context: this.context(command, request.controller.signal),
			});
			if (dispatched.executed) this.applyTerminalDeliveryCommand(command, dispatched.envelope);
			const result = this.carryResultInBody(dispatched.envelope);
			await this.send(result.envelope, result.body, `result:${command.operation}`);
		} catch (error) {
			await this.send({
				type: 'command_result',
				commandId: command.commandId,
				correlationId: command.correlationId,
				ok: false,
				error: responseFailureError(error),
			}).catch(() => undefined);
		} finally {
			this.finishRequest(command.correlationId, request);
		}
	}

	/**
	 * Spill an oversized successful JSON result only for a client that opted
	 * in to that result type. The frame encoder still enforces all limits.
	 */
	private carryResultInBody(
		envelope: QueryResultEnvelope | CommandResultEnvelope,
		body: Uint8Array = new Uint8Array(),
	): { envelope: QueryResultEnvelope | CommandResultEnvelope; body: Uint8Array } {
		const capability = envelope.type === 'query_result'
			? QUERY_RESULT_BODY_CAPABILITY
			: COMMAND_RESULT_BODY_CAPABILITY;
		if (
			!envelope.ok ||
			envelope.result === undefined ||
			envelope.bodyLength !== undefined ||
			body.byteLength !== 0 ||
			!this.clientCapabilities.has(capability)
		)
			return { envelope, body };
		const maxHeaderBytes =
			this.options.limits?.maxHeaderBytes ??
			DEFAULT_PROTOCOL_LIMITS.maxHeaderBytes;
		if (encodeCanonicalJson(envelope).byteLength <= maxHeaderBytes)
			return { envelope, body };
		const { result, ...rest } = envelope;
		const json = encodeCanonicalJson(result);
		return {
			envelope: { ...rest, resultInBody: true, bodyLength: json.byteLength },
			body: json,
		};
	}

	private beginRequest(correlationId: string): InFlightRequest | undefined {
		if (this.inFlightRequests.has(correlationId)) return undefined;
		const controller = new AbortController();
		const onConnectionAbort = (): void =>
			controller.abort(this.abortController.signal.reason);
		this.abortController.signal.addEventListener('abort', onConnectionAbort, {
			once: true,
		});
		if (this.abortController.signal.aborted)
			controller.abort(this.abortController.signal.reason);
		const request = {
			controller,
			detachConnectionAbort: () =>
				this.abortController.signal.removeEventListener(
					'abort',
					onConnectionAbort,
				),
		};
		this.inFlightRequests.set(correlationId, request);
		return request;
	}

	private finishRequest(correlationId: string, request: InFlightRequest): void {
		if (this.inFlightRequests.get(correlationId) !== request) return;
		this.inFlightRequests.delete(correlationId);
		request.detachConnectionAbort();
	}

	private cancelRequest(cancel: CancelEnvelope): void {
		const pending = this.pendingFeatureIds.get(cancel.correlationId);
		if (pending !== undefined) {
			this.removePendingFeature(pending);
			void this.sendFeatureError(pending.envelope, protocolError('cancelled', 'operation cancelled')).catch(() => undefined).finally(pending.resolve);
		}
		this.inFlightRequests
			.get(cancel.correlationId)
			?.controller.abort(new Error('operation cancelled'));
	}

	private async validateEventSubscription(
		command: CommandEnvelope,
	): Promise<CommandResultEnvelope> {
		if (this.authenticatedClient?.authScope === 'none')
			return commandError(
				command,
				'forbidden',
				'event subscription requires read access',
			);
		// A bounded journal can require a feature snapshot refresh. Refuse to
		// create a subscription for peers that cannot decode that explicit signal
		// instead of silently leaving a legacy client permanently stale.
		if (!this.clientCapabilities.has('events.resync'))
			return commandError(
				command,
				'validation',
				'event subscription requires events.resync capability',
			);
		const payload = objectPayload(command.payload);
		const subscriptionId = payload.subscriptionId;
		if (!isSafeId(subscriptionId))
			return commandError(
				command,
				'validation',
				'event subscription id is invalid',
			);
		const event =
			payload.event === null || payload.event === undefined
				? undefined
				: payload.event;
		if (
			typeof event === 'string' &&
			event.startsWith(SERVER_DESKTOP_PREFIX) &&
			!hasServerDesktopAuthority(this.authenticatedClient)
		)
			return commandError(
				command, 'forbidden', 'the server desktop needs an unrestricted connection to this server',
			);
		if (
			typeof event === 'string' &&
			event.startsWith('bots.') &&
			!canReadBotEvents(this.authenticatedClient)
		)
			return commandError(
				command, 'forbidden', 'bots require terminal-create authority',
			);
		if (
			event !== undefined &&
			(typeof event !== 'string' || event.length === 0 || event.length > 256)
		)
			return commandError(command, 'validation', 'event name is invalid');
		if (
			payload.payload !== undefined &&
			(typeof payload.payload !== 'object' ||
				payload.payload === null ||
				Array.isArray(payload.payload))
		) {
			return commandError(
				command,
				'validation',
				'event subscription selector is invalid',
			);
		}
		const fromRevision =
			payload.fromRevision === undefined ? 0 : payload.fromRevision;
		if (!Number.isSafeInteger(fromRevision) || (fromRevision as number) < 0)
			return commandError(command, 'validation', 'event revision is invalid');
		return {
			type: 'command_result',
			commandId: command.commandId,
			correlationId: command.correlationId,
			ok: true,
			result: {
				subscriptionId,
				...(event === undefined ? {} : { event }),
				fromRevision: fromRevision as number,
			},
		};
	}

	private unsubscribeEventSubscription(
		command: CommandEnvelope,
	): CommandResultEnvelope {
		if (this.authenticatedClient?.authScope === 'none')
			return commandError(
				command,
				'forbidden',
				'event subscription requires read access',
			);
		const subscriptionId = objectPayload(command.payload).subscriptionId;
		if (!isSafeId(subscriptionId))
			return commandError(
				command,
				'validation',
				'event subscription id is invalid',
			);
		this.eventSubscriptions.get(subscriptionId)?.();
		this.eventSubscriptions.delete(subscriptionId);
		return {
			type: 'command_result',
			commandId: command.commandId,
			correlationId: command.correlationId,
			ok: true,
			result: { subscriptionId, unsubscribed: true },
		};
	}

	private async activateEventSubscription(
		command: CommandEnvelope,
	): Promise<void> {
		if (this.currentState !== 'open') return;
		const payload = objectPayload(command.payload);
		const subscriptionId = payload.subscriptionId;
		if (!isSafeId(subscriptionId)) return;
		const event =
			payload.event === null || payload.event === undefined
				? undefined
				: typeof payload.event === 'string'
					? payload.event
					: undefined;
		const selector = payload.payload as JsonValue | undefined;
		const fromRevision = (payload.fromRevision ?? 0) as number;
		this.eventSubscriptions.get(subscriptionId)?.();
		const pending: OrderedEvent[] = [];
		const replayedRevisions = new Set<number>();
		let replaying = true;
		const listener = (value: OrderedEvent): void => {
			const projected = this.projectEvent(value);
			if (
				projected === undefined ||
				!matchesEvent(projected, this.authenticatedClient?.clientId, event, this.connectionId) ||
				!matchesEventSelector(projected.payload, selector)
			)
				return;
			if (replaying) pending.push(projected);
			else
				void this.sendEvent(subscriptionId, projected).catch(() => undefined);
		};
		const unsubscribe = this.journal.subscribe(listener);
		this.eventSubscriptions.set(subscriptionId, unsubscribe);
		const replay = await Promise.resolve(this.journal.replay(fromRevision));
		if (replay.kind === 'resync') {
			// A generic journal snapshot is not necessarily authorized for this
			// client (event projection is per event). Send only a watermark; each
			// feature owns the scoped snapshot operation it must refresh from.
			if (this.clientCapabilities.has('events.resync')) {
				const snapshot = replay.snapshot;
				await this.send({
					type: 'event_resync',
					subscriptionId,
					// A client ahead of the journal reconnects after a restart:
					// replay carries the journal's own watermark to anchor it.
					revision: snapshot?.revision ?? replay.revision ?? fromRevision,
					cursor: snapshot?.cursor ?? replay.cursor ?? String(fromRevision),
				});
			}
			replaying = false;
			for (const value of pending) {
				if (terminalOutputMetadata(value) !== undefined)
					await this.sendEvent(subscriptionId, value);
			}
			return;
		}
		for (const value of replay.events) {
			const projected = this.projectEvent(value);
			if (
				projected !== undefined &&
				matchesEvent(projected, this.authenticatedClient?.clientId, event, this.connectionId) &&
				matchesEventSelector(projected.payload, selector)
			) {
				replayedRevisions.add(projected.revision);
				await this.sendEvent(subscriptionId, projected);
			}
		}
		replaying = false;
		for (const value of pending) {
			if (
				terminalOutputMetadata(value) !== undefined ||
				(value.revision > fromRevision &&
					!replayedRevisions.has(value.revision))
			) {
				await this.sendEvent(subscriptionId, value);
			}
		}
	}

	private context(
		request: QueryEnvelope | CommandEnvelope,
		signal: AbortSignal = this.abortController.signal,
	) {
		return {
			connectionId: this.connectionId,
			clientId: this.authenticatedClient?.clientId ?? 'unknown',
			...(this.authenticatedClient?.deviceId === undefined
				? {}
				: { deviceId: this.authenticatedClient.deviceId }),
			authScope: this.authenticatedClient?.authScope ?? 'none',
			...(this.authenticatedClient?.permissions === undefined
				? {}
				: { permissions: this.authenticatedClient.permissions }),
			...(this.authenticatedClient?.claims === undefined
				? {}
				: { claims: this.authenticatedClient.claims }),
			clientCapabilities: [...this.clientCapabilities],
			signal,
			...(request.deadlineMs === undefined
				? {}
				: { deadline: Date.now() + request.deadlineMs }),
			...(request.type === 'command' && request.expectedRevision === undefined
				? {}
				: request.type === 'command'
					? { expectedRevision: request.expectedRevision }
					: {}),
		};
	}

	private async send(
		envelope: Envelope,
		body: Uint8Array = new Uint8Array(),
		kind: string = envelope.type,
	): Promise<void> {
		await this.outbound.send(
			encodeFrame(envelope, body, this.options.limits),
			kind,
		);
	}

	private startTrafficSummary(): void {
		if (this.onTrafficSummary === undefined || this.trafficTimer !== undefined)
			return;
		this.trafficTimer = setInterval(
			() => this.reportTraffic(false),
			TRAFFIC_SUMMARY_INTERVAL_MS,
		);
		this.trafficTimer.unref?.();
	}

	private reportTraffic(final: boolean): void {
		const report = this.onTrafficSummary;
		if (report === undefined) return;
		const kinds = this.outbound.takeTrafficSummary();
		if (kinds.length === 0) return;
		try {
			report({
				compressed: this.framesCompressed,
				final,
				intervalMs: TRAFFIC_SUMMARY_INTERVAL_MS,
				kinds,
			});
		} catch {
			/* A diagnostic sink cannot affect the connection. */
		}
	}

	private applyTerminalDeliveryCommand(
		command: CommandEnvelope,
		result: CommandResultEnvelope,
	): void {
		if (!result.ok) return;
		if (
			command.operation === 'terminal.attach' ||
			command.operation === 'terminal.resume'
		) {
			// A replaced attachment's lane keeps its congestion and resynchronization
			// state. Retire it with the attachment so the replacement starts on a
			// clean scheduler and the superseded lane cannot leak.
			const replaced = objectPayload(result.result).replacedAttachmentId;
			if (isSafeId(replaced)) {
				this.outbound.releaseTerminal(replaced);
			}
			return;
		}
		const payload = objectPayload(command.payload);
		const attachmentId = payload.attachmentId;
		if (!isSafeId(attachmentId)) return;
		if (command.operation === 'terminal.ack') {
			const position = payload.position;
			if (typeof position === 'number')
				this.outbound.acknowledgeTerminal(attachmentId, position);
		} else if (command.operation === 'terminal.detach') {
			this.outbound.releaseTerminal(attachmentId);
		}
	}

	private async sendEvent(
		subscriptionId: string,
		event: OrderedEvent,
	): Promise<void> {
		const envelope = eventEnvelope(subscriptionId, event);
		const output = terminalOutputMetadata(event);
		if (output === undefined) {
			// Subscription events are reconstructible projections, never RPC
			// control. Keep them outside the fatal reliable-control queue even for
			// features that do not yet have a semantic coalescing key. Full snapshot
			// projections coalesce aggressively; ordered deltas retain unique keys
			// until the bounded lane replaces them with event_resync.
			// An event that carries bytes is one item of a feature-owned stream,
			// not a projection a later event can stand in for, so it is never
			// coalesced; the bounded lane still replaces a backlog with
			// event_resync, and the feature recovers from there.
			const body = event.body;
			const createResyncFrame = () =>
				encodeFrame(
					{
						type: 'event_resync',
						subscriptionId,
						revision: event.revision,
						cursor: event.cursor,
					},
					new Uint8Array(),
					this.options.limits,
				);
			let frame: Uint8Array;
			let kind = `event:${event.event}`;
			let key = body === undefined
				? projectionDeliveryKey(event)
				: `${event.event}:item:${++this.streamedEventItems}`;
			try {
				frame = encodeFrame(envelope, body, this.options.limits);
			} catch (error) {
				if (
					!this.clientCapabilities.has('events.resync') ||
					responseFailureError(error).code !== 'resource'
				) throw error;
				frame = createResyncFrame();
				kind = 'event_resync';
				key = `resync:${event.revision}`;
			}
			await this.outbound.sendState(frame, {
				laneId: subscriptionId,
				kind,
				key,
				createResyncFrame,
			});
			return;
		}
		const binaryBody = terminalOutputBody(event, output);
		const useBinaryBody =
			binaryBody !== undefined &&
			this.clientCapabilities.has('terminal.binary-output');
		const terminalEnvelope = terminalOutputEnvelope(
			subscriptionId,
			event,
			binaryBody,
			useBinaryBody,
		);
		// Overlapping subscriptions may project the same byte range more than
		// once. The delivery lane drops those duplicates itself: it is the only
		// component that knows what already reached the wire, and a second
		// tracker here could disagree with it.
		await this.outbound.sendTerminal(
			encodeFrame(
				terminalEnvelope,
				useBinaryBody ? binaryBody : new Uint8Array(),
				this.options.limits,
			),
			{
				laneId: output.attachmentId,
				position: output.position,
				nextPosition: output.nextPosition,
				createSkipFrame: ({ fromPosition, toPosition }) =>
					encodeFrame(
						eventEnvelope(subscriptionId, {
							...event,
							payload: {
								clientId: output.clientId,
								attachmentId: output.attachmentId,
								type: 'skip',
								serverId: output.serverId,
								projectId: output.projectId,
								sessionId: output.sessionId,
								fromPosition,
								toPosition,
								reason: 'congestion',
							},
						}),
						new Uint8Array(),
						this.options.limits,
					),
			},
		);
	}

	private handleTerminalCongestion(
		congestion: TerminalDeliveryCongestion,
	): void {
		const clientId = this.authenticatedClient?.clientId;
		if (clientId !== undefined) {
			try {
				this.options.onTerminalCongestion?.(
					congestion.laneId,
					clientId,
					this.connectionId,
				);
			} catch {
				/* Output suppression cannot affect connection delivery. */
			}
		}
		this.reportDeliveryDiagnostic({
			phase: 'terminal_congestion',
			code: 'resource',
			queuedBytes: congestion.queuedBytes,
			queuedFrames: congestion.queuedFrames,
			attachmentId: congestion.laneId,
			confirmedPosition: congestion.confirmedPosition,
			headPosition: congestion.headPosition,
		});
	}

	private handleOutboundFailure(
		error: OutboundDeliveryError,
		snapshot: OutboundDeliverySnapshot,
	): void {
		this.reportDeliveryDiagnostic({
			phase: 'failure',
			code: error.reason.code,
			queuedBytes: snapshot.queuedBytes,
			queuedFrames: snapshot.queuedFrames,
		});
		void this.failConnection(error).catch(() => undefined);
	}

	private async failConnection(error: OutboundDeliveryError): Promise<void> {
		if (this.closeTask !== undefined || this.currentState === 'closed')
			return this.closeTask;
		this.currentState = 'closing';
		this.abortController.abort(error);
		this.cleanupConnection();
		this.closeTask = (async () => {
			try {
				await this.transport.close(error.reason);
			} finally {
				this.currentState = 'closed';
				this.reportDeliveryDiagnostic({
					phase: 'closed',
					code: error.reason.code,
					queuedBytes: 0,
					queuedFrames: 0,
				});
			}
		})();
		return this.closeTask;
	}

	private reportDeliveryDiagnostic(
		diagnostic: Parameters<
			NonNullable<ConnectionOptions['onDeliveryDiagnostic']>
		>[0],
	): void {
		try {
			this.onDeliveryDiagnostic?.(diagnostic);
		} catch {
			/* Diagnostic sinks cannot affect connection lifecycle. */
		}
	}

	private projectEvent(event: OrderedEvent): OrderedEvent | undefined {
		// A narrowed connection learns nothing of the desktop, not even that
		// its state changed.
		if (
			event.event.startsWith(SERVER_DESKTOP_PREFIX) &&
			!hasServerDesktopAuthority(this.authenticatedClient)
		) return undefined;
		if (
			event.event.startsWith('bots.') &&
			!canReadBotEvents(this.authenticatedClient)
		) return undefined;
		return this.options.projectEvent === undefined
			? event
			: this.options.projectEvent(event, this.authenticatedClient, {
					clientCapabilities: [...this.clientCapabilities],
				});
	}

	private cleanupConnection(): void {
		if (this.connectionCleaned) return;
		this.connectionCleaned = true;
		if (this.trafficTimer !== undefined) clearInterval(this.trafficTimer);
		this.trafficTimer = undefined;
		this.reportTraffic(true);
		this.clearPendingFeatures();
		for (const request of this.inFlightRequests.values()) {
			request.controller.abort(this.abortController.signal.reason);
			request.detachConnectionAbort();
		}
		this.inFlightRequests.clear();
		if (this.heartbeatTimer !== undefined)
			this.heartbeatTimers.clearTimeout(this.heartbeatTimer);
		this.heartbeatTimer = undefined;
		for (const unsubscribe of this.eventSubscriptions.values()) unsubscribe();
		this.eventSubscriptions.clear();
		const clientId = this.authenticatedClient?.clientId;
		if (clientId !== undefined)
			this.options.onConnectionClosed?.(this.connectionId, clientId);
		this.onClosed?.();
	}
}

/**
 * What a pending subscription event may be replaced by. Events that are the
 * current state of one entity share a key per entity, so on a congested
 * connection a newer value stands in for the one still waiting; every other
 * event is ordered and keeps a key of its own.
 */
export function projectionDeliveryKey(event: OrderedEvent): string {
	if (event.event === 'agent') return 'agent:snapshot';
	if (event.event === 'activity') {
		const payload = objectPayload(event.payload);
		if (typeof payload.sessionId === 'string')
			return `activity:${payload.sessionId}`;
	}
	// The server's upgrade status is current state, whole in every event.
	if (event.event === 'server.upgrade') return 'server.upgrade:status';
	if (event.event === 'server.upgrade.attempt.changed')
		return 'server.upgrade:attempt';
	// A terminal's displayed title is current state: a newer one stands in
	// for one still waiting to be sent.
	if (event.event === 'terminal-titles') {
		const payload = objectPayload(event.payload);
		if (typeof payload.panelId === 'string')
			return `terminal-titles:${payload.panelId}`;
	}
	return `${event.event}:revision:${event.revision}`;
}

export interface ServerCore {
	readonly accept: (
		transport: ByteTransport,
		options?: ConnectionOptions,
	) => ServerConnection;
}

export function createServerCore(options: ServerCoreOptions): ServerCore {
	let connections = 0;
	return {
		accept: (transport, connectionOptions = {}) => {
			if (
				options.maxConnections !== undefined &&
				connections >= options.maxConnections
			)
				throw new Error('server connection limit reached');
			connections += 1;
			let released = false;
			return new ServerConnection(transport, options, {
				...connectionOptions,
				onClosed: () => {
					if (!released) {
						released = true;
						connections -= 1;
					}
					connectionOptions.onClosed?.();
				},
			});
		},
	};
}

function pingSentAt(payload: unknown): number | null {
	const value = objectPayload(payload).sentAt;
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function objectPayload(value: unknown): Readonly<Record<string, unknown>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Readonly<Record<string, unknown>>)
		: {};
}

function isSafeId(value: unknown): value is string {
	return (
		typeof value === 'string' &&
		/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)
	);
}

function commandError(
	command: CommandEnvelope,
	code: 'forbidden' | 'validation',
	message: string,
): CommandResultEnvelope {
	return {
		type: 'command_result',
		commandId: command.commandId,
		correlationId: command.correlationId,
		ok: false,
		error: { code, message },
	};
}

function duplicateRequestError() {
	return {
		code: 'validation' as const,
		message: 'request correlation id is already in flight',
		retryable: false,
	};
}

function responseFailureError(error: unknown) {
	if (
		error instanceof RangeError &&
		/(?:header|body|frame).*limit|frame exceeds|body exceeds|header exceeds/u.test(
			error.message,
		)
	) {
		return protocolError('resource', 'response exceeded protocol limits', {
			retryable: false,
		});
	}
	if (error instanceof Error && error.name === 'AbortError')
		return protocolError('cancelled', 'operation cancelled');
	return protocolError(
		'internal',
		error instanceof Error ? error.message : 'operation failed',
	);
}

function matchesEvent(
	event: OrderedEvent,
	clientId: string | undefined,
	name: string | undefined,
	connectionId?: string,
): boolean {
	if (name !== undefined && event.event !== name) return false;
	const payload = objectPayload(event.payload);
	// An event may be addressed to one client, and further to one of its
	// connections: a client id is what a client says it is, a connection is not.
	if (typeof payload.clientId === 'string' && payload.clientId !== clientId)
		return false;
	return (
		typeof payload.toConnectionId !== 'string' ||
		payload.toConnectionId === connectionId
	);
}

function matchesEventSelector(
	payload: JsonValue,
	selector: JsonValue | undefined,
): boolean {
	if (selector === undefined) return true;
	if (
		typeof selector !== 'object' ||
		selector === null ||
		Array.isArray(selector)
	)
		return false;
	if (typeof payload !== 'object' || payload === null || Array.isArray(payload))
		return false;
	const candidate = payload as Record<string, JsonValue>;
	for (const [key, expected] of Object.entries(selector)) {
		if (typeof expected === 'object' && expected !== null) return false;
		if (candidate[key] !== expected) return false;
	}
	return true;
}

interface TerminalOutputMetadata {
	readonly attachmentId: string;
	readonly clientId: string;
	readonly serverId: string;
	readonly projectId: string;
	readonly sessionId: string;
	readonly position: number;
	readonly nextPosition: number;
}

function terminalOutputMetadata(
	event: OrderedEvent,
): TerminalOutputMetadata | undefined {
	if (event.event !== 'terminal') return undefined;
	const payload = objectPayload(event.payload);
	if (
		payload.type !== 'output' ||
		!isSafeId(payload.attachmentId) ||
		typeof payload.clientId !== 'string' ||
		typeof payload.serverId !== 'string' ||
		typeof payload.projectId !== 'string' ||
		typeof payload.sessionId !== 'string' ||
		!Number.isSafeInteger(payload.position) ||
		!Number.isSafeInteger(payload.nextPosition) ||
		(payload.position as number) < 0 ||
		(payload.nextPosition as number) <= (payload.position as number)
	)
		return undefined;
	return {
		attachmentId: payload.attachmentId,
		clientId: payload.clientId,
		serverId: payload.serverId,
		projectId: payload.projectId,
		sessionId: payload.sessionId,
		position: payload.position as number,
		nextPosition: payload.nextPosition as number,
	};
}

function terminalOutputBody(
	event: OrderedEvent,
	output: TerminalOutputMetadata,
): Uint8Array | undefined {
	if (event.body === undefined) return undefined;
	if (!(event.body instanceof Uint8Array))
		throw new TypeError('terminal output body is invalid');
	if (event.body.byteLength !== output.nextPosition - output.position)
		throw new TypeError('terminal output body does not match its byte range');
	return event.body;
}

function terminalOutputEnvelope(
	subscriptionId: string,
	event: OrderedEvent,
	body: Uint8Array | undefined,
	useBinaryBody: boolean,
): Envelope {
	if (useBinaryBody) return eventEnvelope(subscriptionId, event);
	const payload = objectPayload(event.payload);
	const bytes =
		typeof payload.bytes === 'string'
			? payload.bytes
			: body === undefined
				? undefined
				: encodeBase64(body);
	if (bytes === undefined)
		throw new TypeError('legacy terminal output bytes are unavailable');
	return {
		type: 'event',
		subscriptionId,
		revision: event.revision,
		cursor: event.cursor,
		event: event.event,
		payload: { ...payload, bytes },
	};
}

function encodeBase64(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

function eventEnvelope(subscriptionId: string, event: OrderedEvent): Envelope {
	return {
		type: 'event',
		subscriptionId,
		revision: event.revision,
		cursor: event.cursor,
		event: event.event,
		payload: event.payload,
	};
}
