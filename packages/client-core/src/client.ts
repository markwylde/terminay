import { isClientConnectionLoss } from './connectionLoss.js';
import { abortError } from './abort.js';
import { RequestAdmission } from './requestAdmission.js';
import { canInflateFrames, inflateFrame } from './frameInflation.js';
import {
  decodeCanonicalJson,
  decodeFrame,
  encodeFrame,
  COMMAND_RESULT_BODY_CAPABILITY,
  DEFAULT_PROTOCOL_LIMITS,
  DEFLATE_FRAMES_CAPABILITY,
  MAX_ID_LENGTH,
  QUERY_RESULT_BODY_CAPABILITY,
  isCompressedFrame,
  negotiateVersion,
  type ByteTransport,
  type CancelEnvelope,
  type ClientHello,
  type CommandResultEnvelope,
  type Envelope,
  type JsonValue,
  type QueryResultEnvelope,
  type ServerCompatibilityRequirements,
  type ServerHello,
} from "@terminay/protocol";
import {
  RequestNotSentError,
  ClientDisconnectedError,
  ClientError,
  CommandOutcomeUnknownError,
  ProtocolIncompatibleError,
  type ClientCommandResult,
  type ClientEvent,
  type ClientListenerErrorContext,
  type ClientQueryResult,
  type ClientBinaryQueryResult,
  type ClientSubscription,
  type CommandOptions,
  type ConnectionSnapshot,
  type ConnectionState,
  type ConnectionStateChange,
  type QueryOptions,
  type ReconnectOptions,
  type ResyncOptions,
  type ResyncResult,
  type SubscriptionOptions,
  type TerminayClientOptions,
} from "./types.js";

type Pending<T> = {
  readonly resolve: (value: T) => void;
  readonly reject: (error: unknown) => void;
  readonly settled: boolean;
};

type EventSubscriptionState = {
  readonly listeners: Set<(event: ClientEvent) => void>;
  readonly resyncListeners: Set<(resync: import("./types.js").ClientSubscriptionResync) => void>;
  readonly buffered: ClientEvent[];
  overflow: Error | undefined;
  resync: import("./types.js").ClientSubscriptionResync | undefined;
};

const MAX_PRE_LISTENER_EVENTS = 1_024;

function decodeJsonResult(
  result: QueryResultEnvelope | CommandResultEnvelope,
  body: Uint8Array,
): QueryResultEnvelope | CommandResultEnvelope {
  const kind = result.type === "query_result" ? "query" : "command";
  if (result.resultInBody !== true) {
    if (body.byteLength !== 0) throw new ClientError("invalid_response", `JSON ${kind} returned an unexpected binary body`);
    return result;
  }
  if (result.bodyLength !== body.byteLength) throw new ClientError("invalid_response", `${kind} result body length is invalid`);
  let value: JsonValue;
  try {
    value = decodeCanonicalJson(body);
  } catch (cause) {
    throw new ClientError("invalid_response", `${kind} result body is not valid JSON`, { cause });
  }
  const { resultInBody: _marker, bodyLength: _length, ...rest } = result;
  return { ...rest, result: value };
}

function id(prefix: string): string {
  const random = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${random}`.slice(0, 128);
}

function withAbort<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  const error = abortError(signal);
  if (error !== undefined) return Promise.reject(error);
  if (signal === undefined) return promise;
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError(signal));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then((value) => { signal.removeEventListener("abort", onAbort); resolve(value); }, (reason) => { signal.removeEventListener("abort", onAbort); reject(reason); });
  });
}

function resultError(result: { readonly ok: boolean; readonly error?: { readonly code: ClientError["code"]; readonly message: string; readonly details?: JsonValue; readonly retryable?: boolean } }): ClientError | undefined {
  if (result.ok || result.error === undefined) return undefined;
  return new ClientError(result.error.code, result.error.message, {
    ...(result.error.details === undefined ? {} : { details: result.error.details }),
    ...(result.error.retryable === undefined ? {} : { retryable: result.error.retryable }),
  });
}

/** Transport-neutral application client. Hosts provide only a ByteTransport. */
export class TerminayClient {
  private readonly transport: ByteTransport;
  private readonly options: TerminayClientOptions;
  private readonly listeners = new Set<(change: ConnectionStateChange) => void>();
  private readonly events = new Map<string, EventSubscriptionState>();
  private readonly pending = new Map<string, Pending<{ readonly envelope: QueryResultEnvelope | CommandResultEnvelope; readonly body: Uint8Array }>>();
  private current: ConnectionSnapshot = { state: "idle", revision: 0, cursor: "0", stale: false, reconnectAttempt: 0 };
  private readerStarted = false;
  private handshake: (Pending<ServerHello> & { readonly promise: Promise<ServerHello> }) | undefined;
  private closed = false;
  private transportClosePromise: Promise<void> | undefined;
  private commandCounter = 0;
  private readonly requestAdmission = new RequestAdmission(() => Math.min(
    this.options.limits?.maxQueuedBytes ?? DEFAULT_PROTOCOL_LIMITS.maxQueuedBytes,
    this.current.server?.limits?.maxQueuedBytes ?? DEFAULT_PROTOCOL_LIMITS.maxQueuedBytes,
  ));
  private serverCompatibilityRequirements: ServerCompatibilityRequirements | undefined;

  constructor(options: TerminayClientOptions) {
    this.transport = options.transport;
    this.options = options;
    this.serverCompatibilityRequirements = options.serverCompatibility;
		if (options.initialWatermark !== undefined) {
			if (
				!Number.isSafeInteger(options.initialWatermark.revision) ||
				options.initialWatermark.revision < 0 ||
				options.initialWatermark.cursor !== String(options.initialWatermark.revision)
			) {
				throw new TypeError("initial connection watermark is invalid");
			}
			this.current = { ...this.current, revision: options.initialWatermark.revision, cursor: options.initialWatermark.cursor, stale: true };
		}
  }

  /** Declare what this client needs from the server before the hello. It is
   * refused once connected: the hello is the only place the pair is judged. */
  declareServerCompatibility(requirements: ServerCompatibilityRequirements): void {
    if (this.current.state === "connected") throw new Error("server compatibility must be declared before connecting");
    this.serverCompatibilityRequirements = requirements;
  }

  get serverCompatibility(): ServerCompatibilityRequirements | undefined { return this.serverCompatibilityRequirements; }

  get snapshot(): ConnectionSnapshot { return this.current; }
  get state(): ConnectionState { return this.current.state; }

  onStateChange(listener: (change: ConnectionStateChange) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async connect(signal?: AbortSignal): Promise<ServerHello> {
    if (this.current.state === "connected" && this.current.server !== undefined) return this.current.server;
    if (this.closed) throw new ClientDisconnectedError("client has been closed");
    this.setState("connecting");
    await withAbort(this.transport.open(signal), signal);
    if (!this.readerStarted) { this.readerStarted = true; void this.readLoop(); }
    const hello: ClientHello = {
      type: "client_hello",
      protocolMin: 1,
      protocolMax: 1,
      clientId: this.options.clientId ?? id("client"),
      clientVersion: this.options.clientVersion ?? "0.0.0",
      // The capability gates the additive event_resync envelope so older v1
      // peers continue to receive only envelopes they understand.
		capabilities: [
			...new Set([
				...(this.options.capabilities ?? []),
				// The bundle's declared requirements travel in the hello so the
				// server sees both what this client cannot do without and what it
				// merely prefers.
				...(this.serverCompatibilityRequirements?.requiredCapabilities ?? []),
				...(this.serverCompatibilityRequirements?.optionalCapabilities ?? []),
				"events.resync",
				"terminal.binary-output",
				// A JSON result too large for the header comes back in the body,
				// and query() reads it from there (ADR-0179).
				QUERY_RESULT_BODY_CAPABILITY,
				COMMAND_RESULT_BODY_CAPABILITY,
				// Asked for only where frames can be inflated; the server decides
				// per route whether to compress (ADR-0168).
				...(canInflateFrames() ? [DEFLATE_FRAMES_CAPABILITY] : []),
			]),
		],
      limits: { ...(this.options.limits ?? DEFAULT_PROTOCOL_LIMITS) },
    };
    const handshake = this.pendingPromise<ServerHello>();
    this.handshake = handshake;
    try {
      await this.transport.send(encodeFrame(hello, new Uint8Array(), this.options.limits ?? DEFAULT_PROTOCOL_LIMITS), { signal });
      const server = await withAbort(handshake.promise, signal);
      negotiateVersion(hello.protocolMin, hello.protocolMax, server.protocolVersion, server.protocolVersion);
      this.setState("connected", { server, negotiated: { version: server.protocolVersion, limits: this.options.limits ?? DEFAULT_PROTOCOL_LIMITS, capabilities: server.capabilities } });
      return server;
    } catch (error) {
      this.handshake = undefined;
      const clientError = error instanceof ClientError ? error : new ClientError("disconnected", "connection handshake failed", { retryable: true, cause: error });
      this.setState("failed", { error: clientError });
      throw clientError;
    }
  }

  async query<T extends JsonValue = JsonValue>(operation: string, payload: JsonValue = {}, options: QueryOptions = {}): Promise<ClientQueryResult<T>> {
    this.requireConnected();
    const queryId = options.queryId ?? id("query");
    const response = await this.sendRequest<QueryResultEnvelope>({ type: "query", queryId, operation, payload, ...(options.deadlineMs === undefined ? {} : { deadlineMs: options.deadlineMs }) }, options.signal);
    const result = response.envelope;
    const error = resultError(result);
    if (error !== undefined) throw error;
    return decodeJsonResult(result, response.body) as ClientQueryResult<T>;
  }

  async queryWithBody<T extends JsonValue = JsonValue>(operation: string, payload: JsonValue = {}, options: QueryOptions = {}): Promise<ClientBinaryQueryResult<T>> {
    this.requireConnected();
    const queryId = options.queryId ?? id("query");
    const response = await this.sendRequest<QueryResultEnvelope>({ type: "query", queryId, operation, payload, ...(options.deadlineMs === undefined ? {} : { deadlineMs: options.deadlineMs }) }, options.signal);
    const result = response.envelope;
    const error = resultError(result);
    if (error !== undefined) throw error;
    if (result.bodyLength === undefined || result.bodyLength !== response.body.byteLength) throw new ClientError("invalid_response", "binary query body length is invalid");
    return { envelope: result as ClientQueryResult<T>, body: response.body };
  }

  async command<T extends JsonValue = JsonValue>(operation: string, payload: JsonValue = {}, options: CommandOptions = {}): Promise<ClientCommandResult<T>> {
    return this.commandWithBody<T>(operation, payload, new Uint8Array(), options);
  }

  /**
   * Send a command with a bounded binary body.  The JSON envelope remains the
   * operation metadata; callers use this for server-owned uploads such as
   * dictation audio without base64 expansion or exposing a provider API.
   */
  async commandWithBody<T extends JsonValue = JsonValue>(operation: string, payload: JsonValue = {}, body = new Uint8Array(), options: CommandOptions = {}): Promise<ClientCommandResult<T>> {
    this.requireConnected();
    if (!(body instanceof Uint8Array)) throw new TypeError("command body must be Uint8Array");
    const commandId = options.commandId ?? this.nextCommandId();
    const correlationId = id("correlation");
    try {
      const response = await this.sendRequest<CommandResultEnvelope>({
        type: "command", commandId, correlationId, operation, payload,
        ...(options.expectedRevision === undefined ? {} : { expectedRevision: options.expectedRevision }),
        ...(options.deadlineMs === undefined ? {} : { deadlineMs: options.deadlineMs }),
      }, options.signal, body);
      const result = response.envelope;
      const error = resultError(result);
      if (error !== undefined) throw error;
      return decodeJsonResult(result, response.body) as ClientCommandResult<T>;
    } catch (error) {
      if (error instanceof ClientDisconnectedError) throw new CommandOutcomeUnknownError(commandId, error);
      throw error;
    }
  }

  async commandStatus(commandId: string, options: QueryOptions = {}): Promise<ClientCommandResult> {
    const result = await this.query<JsonValue>("command.status", { commandId }, options);
    return result as unknown as ClientCommandResult;
  }

  async resync<T extends JsonValue = JsonValue>(options: ResyncOptions = {}): Promise<ResyncResult<T>> {
    const result = await this.query<JsonValue>(options.operation ?? "workspace.resync", options.payload ?? { revision: this.current.revision, cursor: this.current.cursor }, options);
    const value = result.result;
    if (value === undefined || typeof value !== "object" || value === null || Array.isArray(value)) throw new ClientError("invalid_response", "resync response is invalid");
    const candidate = value as unknown as { revision?: unknown; cursor?: unknown; snapshot?: T; events?: readonly ClientEvent[] };
    if (!Number.isSafeInteger(candidate.revision) || typeof candidate.cursor !== "string" || candidate.snapshot === undefined) throw new ClientError("invalid_response", "resync response is incomplete");
    this.setState("connected", { revision: candidate.revision as number, cursor: candidate.cursor, stale: false });
    return candidate as ResyncResult<T>;
  }

  async subscribe<T = JsonValue>(event: string | undefined, options: SubscriptionOptions = {}): Promise<ClientSubscription<T>> {
    this.requireConnected();
    const subscriptionId = options.subscriptionId ?? id("subscription");
    const state: EventSubscriptionState = { listeners: new Set(), resyncListeners: new Set(), buffered: [], overflow: undefined, resync: undefined };
    this.events.set(subscriptionId, state);
    try {
      // A server may emit replay/live frames in the same turn as the command
      // result. Reserve and buffer the route before asking it to activate.
      if (options.operation !== false) await this.command(options.operation ?? "events.subscribe", { subscriptionId, event: event ?? null, fromRevision: options.fromRevision ?? this.current.revision, cursor: options.cursor ?? this.current.cursor, ...(options.payload === undefined ? {} : { payload: options.payload }) }, { signal: options.signal });
    } catch (error) {
      this.events.delete(subscriptionId);
      throw error;
    }
    let unsubscribed = false;
    const unsubscribe = async () => {
      if (unsubscribed) return;
      unsubscribed = true;
      this.events.delete(subscriptionId);
      if (options.operation === false) return;
      if (this.current.state !== "connected") return;
      try {
        await this.command("events.unsubscribe", { subscriptionId }, { signal: options.signal });
      } catch (error) {
        if (isClientConnectionLoss(error)) return;
        throw error;
      }
    };
    if (options.signal !== undefined) options.signal.addEventListener("abort", () => { void unsubscribe(); }, { once: true });
    return {
      id: subscriptionId,
      ...(event === undefined ? {} : { event }),
      fromRevision: options.fromRevision ?? this.current.revision,
      unsubscribe,
      onEvent: (listener) => {
        if (state.overflow !== undefined) throw state.overflow;
        state.listeners.add(listener as unknown as (event: ClientEvent) => void);
        // Buffered events predate an outstanding resync and are superseded by
        // the snapshot the consumer is about to refetch. Returning a phantom
        // disposer instead of registering, as this did, is what made a terminal
        // panel's re-attach silent: it subscribed and was never wired up.
        const buffered = state.buffered.splice(0);
        if (state.resync === undefined) {
          buffered.sort((left, right) => left.revision - right.revision);
          for (const queued of buffered) {
            if (!state.listeners.has(listener as unknown as (event: ClientEvent) => void)) break;
            this.notify(listener, queued as ClientEvent<T>, { kind: "event", subscriptionId });
          }
        }
        return () => state.listeners.delete(listener as unknown as (event: ClientEvent) => void);
      },
      onResync: (listener) => {
        state.resyncListeners.add(listener);
        if (state.resync !== undefined) this.notify(listener, state.resync, { kind: "resync", subscriptionId });
        return () => state.resyncListeners.delete(listener);
      },
    };
  }

  async close(): Promise<void> {
    this.closed = true;
    this.setState("closing");
    this.events.clear();
    this.requestAdmission.clear();
    for (const pending of this.pending.values()) pending.reject(new ClientDisconnectedError("client is closing"));
    this.pending.clear();
    this.handshake?.reject(new ClientDisconnectedError("client is closing"));
    await this.closeTransport({ code: "normal" });
    this.setState("closed");
  }

  private closeTransport(reason: Parameters<ByteTransport["close"]>[0]): Promise<void> {
    if (this.transportClosePromise !== undefined) return this.transportClosePromise;
    try {
      this.transportClosePromise = Promise.resolve(this.transport.close(reason));
    } catch (error) {
      this.transportClosePromise = Promise.reject(error);
    }
    return this.transportClosePromise;
  }

  private pendingPromise<T>(): Pending<T> & { readonly promise: Promise<T> } {
    let resolve!: (value: T) => void; let reject!: (error: unknown) => void;
    let settled = false;
    const promise = new Promise<T>((resolvePromise, rejectPromise) => {
      resolve = (value) => { if (settled) return; settled = true; resolvePromise(value); };
      reject = (error) => { if (settled) return; settled = true; rejectPromise(error); };
    });
    return { resolve, reject, promise, get settled() { return settled; } };
  }

  private nextCommandId(): string {
    const suffix = `-${(++this.commandCounter).toString(36)}-${id("cmd")}`;
    const prefix = (this.options.clientId ?? "client").slice(0, MAX_ID_LENGTH - suffix.length);
    return `${prefix}${suffix}`;
  }

  private async sendRequest<T extends QueryResultEnvelope | CommandResultEnvelope>(envelope: Envelope, signal?: AbortSignal, body = new Uint8Array()): Promise<{ readonly envelope: T; readonly body: Uint8Array }> {
    let frame = encodeFrame(envelope, body, this.options.limits ?? DEFAULT_PROTOCOL_LIMITS);
    if (envelope.type === 'query' && envelope.operation === 'connection.ping')
      return this.sendPreparedRequest<T>(envelope, frame, signal);
    const deadline = (envelope.type === 'query' || envelope.type === 'command') && envelope.deadlineMs !== undefined ? Date.now() + envelope.deadlineMs : undefined;
    const admission = this.requestAdmission.acquire(frame.byteLength, signal, deadline);
    const waited = typeof admission !== 'function';
    const release = typeof admission === 'function' ? admission : await admission;
    try {
      if (this.closed || this.current.state !== 'connected') throw new RequestNotSentError();
      if (waited && deadline !== undefined) {
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new ClientError('deadline', 'request deadline exceeded before send');
        // Preserve the captured payload/body even if the caller mutated them
        // while waiting; only the remaining attempt deadline changes.
        const decoded = decodeFrame(frame, this.options.limits);
        if (decoded.envelope.type === 'query' || decoded.envelope.type === 'command')
          frame = encodeFrame({ ...decoded.envelope, deadlineMs: remaining }, decoded.body, this.options.limits ?? DEFAULT_PROTOCOL_LIMITS);
      }
      return await this.sendPreparedRequest<T>(envelope, frame, signal);
    } finally { release(); }
  }

  private async sendPreparedRequest<T extends QueryResultEnvelope | CommandResultEnvelope>(envelope: Envelope, frame: Uint8Array, signal?: AbortSignal): Promise<{ readonly envelope: T; readonly body: Uint8Array }> {
    const key = envelope.type === "query" ? envelope.queryId : envelope.type === "command" ? envelope.correlationId : "";
    const pending = this.pendingPromise<{ readonly envelope: T; readonly body: Uint8Array }>();
    this.pending.set(key, pending as unknown as Pending<{ readonly envelope: QueryResultEnvelope | CommandResultEnvelope; readonly body: Uint8Array }>);
    let accepted = false;
    let cancellationSent = false;
    const sendCancellation = (): void => {
      // Queries and commands both hold server work; an aborted query must
      // cancel it too, keyed by the id the server registered it under.
      if ((envelope.type !== "command" && envelope.type !== "query") || !accepted || pending.settled || cancellationSent) return;
      cancellationSent = true;
      const cancel: CancelEnvelope = { type: "cancel", correlationId: key, reason: "client-abort" };
      try {
        void this.transport.send(encodeFrame(cancel, new Uint8Array(), this.options.limits ?? DEFAULT_PROTOCOL_LIMITS)).catch(() => undefined);
      } catch {
        // A local abort remains authoritative if the transport is already
        // unavailable while the best-effort cancel is being queued.
      }
    };
    const abortSignal = signal;
    const onAbort = (envelope.type === "command" || envelope.type === "query") && abortSignal !== undefined ? sendCancellation : undefined;
    try {
      const preAbort = abortError(signal);
      if (preAbort !== undefined) throw preAbort;
      if (abortSignal !== undefined && onAbort !== undefined) abortSignal.addEventListener("abort", onAbort, { once: true });
      const sendPromise = this.transport.send(frame, { signal });
      // Keep the acceptance continuation alive even when the local abort
      // wins first; a transport may accept the frame after its signal fires.
      void sendPromise.then(() => {
        accepted = true;
        if (signal?.aborted) sendCancellation();
      }, () => undefined);
      await withAbort(sendPromise, signal);
      accepted = true;
      // A transport may resolve send() after observing an abort. In that
      // case the command frame was accepted, so still cancel the server work.
      if (signal?.aborted) sendCancellation();
      return await withAbort(pending.promise, signal);
    } finally {
      if (abortSignal !== undefined && onAbort !== undefined) abortSignal.removeEventListener("abort", onAbort);
      this.pending.delete(key);
    }
  }

  private requireConnected(): void { if (this.current.state !== "connected") throw new ClientDisconnectedError(); }

  private async readLoop(): Promise<void> {
    let framesThisTurn = 0;
    try {
      const limits = this.options.limits ?? DEFAULT_PROTOCOL_LIMITS;
      for await (const received of this.transport.incoming) {
        // Inflated in arrival order: this loop handles one frame at a time.
        const bytes = isCompressedFrame(received) ? await inflateFrame(received, limits.maxFrameBytes) : received;
        const frame = decodeFrame(bytes, limits);
        this.process(frame.envelope, frame.body);
        // MessagePort delivery and immediately-resolved async iterators can
        // otherwise form an unbounded microtask chain. Yield periodically so
        // connection deadlines, renderer input, and diagnostics remain live
        // even if a peer produces an event storm.
        framesThisTurn += 1;
        if (framesThisTurn >= 128) {
          framesThisTurn = 0;
          await new Promise<void>((resolve) => globalThis.setTimeout(resolve, 0));
        }
      }
      if (!this.closed) this.failDisconnected(new Error("transport closed"));
    } catch (error) { if (!this.closed) this.failDisconnected(error); }
  }

  private process(envelope: Envelope, body: Uint8Array = new Uint8Array()): void {
    const diagnostic = (globalThis as typeof globalThis & {
      __terminayClientDiagnostic?: (phase: string) => void;
    }).__terminayClientDiagnostic;
    diagnostic?.(`client.process.${envelope.type}`);
    if (envelope.type === "server_hello") { this.handshake?.resolve(envelope); this.handshake = undefined; return; }
    // A refused hello is an answer, not silence. Rejecting the handshake with
    // the envelope lets the caller say which side has to be upgraded instead
    // of waiting for the transport to close with a generic failure.
    if (envelope.type === "incompatible_version") {
      this.handshake?.reject(new ProtocolIncompatibleError(envelope));
      this.handshake = undefined;
      return;
    }
    if (envelope.type === "query_result" || envelope.type === "command_result") {
      this.pending.get(envelope.type === "query_result" ? envelope.queryId : envelope.correlationId)?.resolve({ envelope, body });
      diagnostic?.(`client.complete.${envelope.type}`);
      return;
    }
    if (envelope.type === "error") { if (envelope.correlationId !== undefined) this.pending.get(envelope.correlationId)?.reject(new ClientError(envelope.error.code, envelope.error.message, { ...(envelope.error.retryable === undefined ? {} : { retryable: envelope.error.retryable }), ...(envelope.error.details === undefined ? {} : { details: envelope.error.details }) })); return; }
    if (envelope.type === "event") {
      // Raw terminal presentation has its own byte-position recovery authority
      // and does not advance the server's durable event journal. A delayed
      // terminal frame must therefore never move the generic client watermark
      // backwards after a newer retained event has arrived.
      if (!isTransientTerminalEvent(envelope)) {
        this.setState("connected", { revision: envelope.revision, cursor: envelope.cursor });
      }
      const subscription = this.events.get(envelope.subscriptionId);
      if (subscription === undefined) return;
      // A resync notice reports a hole in history, not the end of the stream.
      // Withholding live events past it left subscriptions permanently deaf:
      // the workspace refreshed once and then never saw another change, so a
      // terminal created afterwards never appeared, while the connection still
      // reported itself connected. Consumers reconcile by revision.
			const event: ClientEvent =
				body.byteLength === 0 ? envelope : { ...envelope, body };
      if (subscription.listeners.size === 0) {
        if (subscription.buffered.length >= MAX_PRE_LISTENER_EVENTS) {
          subscription.overflow = new ClientError("resync_required", "subscription received too many events before a listener was attached", { retryable: true });
          subscription.buffered.length = 0;
        } else {
				subscription.buffered.push(event);
        }
        return;
      }
			for (const listener of [...subscription.listeners]) {
				// A listener may unsubscribe, remove another listener or close
				// the client; now that a throw no longer ends the loop, skip
				// whatever was removed during this dispatch.
				if (this.events.get(envelope.subscriptionId) !== subscription || !subscription.listeners.has(listener)) break;
				this.notify(listener, event, { kind: "event", subscriptionId: envelope.subscriptionId });
			}
      diagnostic?.("client.complete.event");
    }
    if (envelope.type === "event_resync") {
      const subscription = this.events.get(envelope.subscriptionId);
      if (subscription === undefined) return;
      // Each notice is a distinct hole. Ignoring later ones because an earlier
      // one was seen leaves the consumer unaware that it is stale again.
      this.setState("connected", { revision: envelope.revision, cursor: envelope.cursor, stale: true });
      const resync = { subscriptionId: envelope.subscriptionId, revision: envelope.revision, cursor: envelope.cursor, ...(envelope.snapshot === undefined ? {} : { snapshot: envelope.snapshot }) };
      subscription.resync = resync;
      subscription.buffered.length = 0;
      for (const listener of [...subscription.resyncListeners]) {
        if (this.events.get(envelope.subscriptionId) !== subscription) break;
        if (!subscription.resyncListeners.has(listener)) continue;
        this.notify(listener, resync, { kind: "resync", subscriptionId: envelope.subscriptionId });
      }
    }
  }

  private failDisconnected(cause: unknown): void {
    const error = new ClientDisconnectedError("transport disconnected", cause);
    // The application protocol owns its ByteTransport. If its reader ends while
    // the client is live, terminalize that transport before publishing stale so
    // recovery cannot mistake an open underlying WebRTC lane for a live client.
    // Explicit disposal racing this path observes the same close promise.
    void this.closeTransport({
      code: "unavailable",
      message: "application protocol reader ended unexpectedly",
      cause,
    }).catch(() => undefined);
    this.requestAdmission.clear();
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
    this.handshake?.reject(error);
    this.handshake = undefined;
		this.events.clear();
		this.setState("stale", { error, stale: true });
  }

  private setState(state: ConnectionState, patch: Partial<ConnectionSnapshot> = {}): void {
    const previous = this.current;
    this.current = { ...previous, ...patch, state, ...(state === "connected" && patch.stale === undefined ? { stale: false } : {}) };
    if (previous.state === this.current.state && previous.revision === this.current.revision && previous.cursor === this.current.cursor && previous.error === this.current.error) return;
    const change: ConnectionStateChange = { previous, current: this.current };
    for (const listener of this.listeners) this.notify(listener, change, { kind: "state" });
  }

  /** Listener code belongs to the caller. A throw from it is that caller's bug,
   * not a transport failure: reaching readLoop's catch would disconnect the
   * client, reject every pending request and drop every subscription. Report
   * it and keep notifying the rest. */
  private notify<T>(listener: (value: T) => void, value: T, context: ClientListenerErrorContext): void {
    try {
      listener(value);
    } catch (error) {
      const report = this.options.onListenerError;
      if (report !== undefined) {
        try {
          report(error, context);
          return;
        } catch (reportFailure) {
          console.error("[terminay-client] onListenerError failed", reportFailure);
        }
      }
      console.error(`[terminay-client] ${context.kind} listener failed`, context, error);
    }
  }
}

export type { ReconnectOptions };

function isTransientTerminalEvent(envelope: Extract<Envelope, { readonly type: "event" }>): boolean {
  if (envelope.event !== "terminal" || typeof envelope.payload !== "object" || envelope.payload === null || Array.isArray(envelope.payload)) return false;
  const type = (envelope.payload as Readonly<Record<string, unknown>>).type;
  return type === "output" || type === "resync_required";
}
