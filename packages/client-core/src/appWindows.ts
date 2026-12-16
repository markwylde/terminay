import type { JsonValue } from "@terminay/protocol";
import type { CommandOptions, QueryOptions } from "./types.js";
import type { BinaryQueryTransport } from "./queryCommand.js";

/** Feature capability a server advertises when it serves app windows. */
export const APP_WINDOWS_CAPABILITY = "app-windows.v1" as const;

export const APP_WINDOW_OPERATIONS = Object.freeze({
  list: "app-windows.list",
  content: "app-windows.content",
  setState: "app-windows.set-state",
  close: "app-windows.close",
  message: "app-windows.message",
  messageBegin: "app-windows.message-begin",
  messagePart: "app-windows.message-part",
  messageFinish: "app-windows.message-finish",
  messageCancel: "app-windows.message-cancel",
  context: "app-windows.context",
  viewRequest: "app-windows.view-request",
  viewResponse: "app-windows.view-response",
  mirrorStatus: "app-windows.mirror.status",
  mirrorWatch: "app-windows.mirror.watch",
  mirrorUnwatch: "app-windows.mirror.unwatch",
  mirrorPublish: "app-windows.mirror.publish",
  mirrorResync: "app-windows.mirror.resync",
} as const);

export const APP_WINDOW_EVENTS = Object.freeze({
  changed: "app-windows.changed",
  mirrorData: "app-windows.mirror.data",
  mirrorWanted: "app-windows.mirror.wanted",
} as const);

/**
 * One ranged read of a window's content (ADR-0213). A window's document and data have no size limit; they are read
 * as parts of at most this many bytes, one at a time, so the rest of the connection keeps flowing.
 */
export const MAX_APP_WINDOW_CONTENT_PART_BYTES = 256 * 1024;
/** Times a load starts again because the window's content changed under it, before it gives up. */
const MAX_CONTENT_RESTARTS = 3;

export interface AppWindowLoadOptions {
  readonly signal?: AbortSignal;
  /** Called after each part arrives, with the bytes read so far and the content's total size. */
  readonly onProgress?: (receivedBytes: number, totalBytes: number) => void;
}

/** What a client may need of a window without its document: the policy a view or a mirror runs under. */
export interface AppWindowPolicy {
  readonly window: AppWindow;
  readonly csp?: AppWindowCsp;
  readonly permissions?: Readonly<Record<string, JsonValue>>;
}

/** Feature capability of a server and client that carry files on a window message. */
export const APP_WINDOW_ATTACHMENTS_CAPABILITY = "app-window-attachments.v1" as const;
/** Files one message may carry. */
export const MAX_APP_WINDOW_ATTACHMENTS = 16;
/** One part of a file. A file has no size limit; a part does. */
export const MAX_APP_WINDOW_ATTACHMENT_PART_BYTES = 256 * 1024;
/** An offered name, as a view states it. */
export const MAX_APP_WINDOW_ATTACHMENT_NAME_CHARS = 255;

/** A file a person attaches to a window message: a name to show people, and its size. */
export interface AppWindowAttachment {
  readonly name: string;
  readonly size: number;
}

export interface AppWindowAttachmentSendOptions {
  readonly signal?: AbortSignal;
  /** Called after each part is acknowledged, with the bytes the server has taken so far. */
  readonly onProgress?: (sentBytes: number, totalBytes: number) => void;
}

/** Feature capability of a server and client that mirror a view to the clients not controlling its terminal. */
export const APP_WINDOW_MIRROR_CAPABILITY = "app-window-mirror.v1" as const;

export type AppWindowMirrorKind = "snapshot" | "events" | "unavailable";
export type AppWindowMirrorUnavailableReason = "too-large" | "too-busy";

/** One recorded batch of a view. `data` is opaque: only a mirror document reads it. */
export interface AppWindowMirrorBatch {
  /** Counts the snapshots a view has sent; a batch belongs to the snapshot of its epoch. */
  readonly epoch: number;
  /** Position within the epoch; its snapshot is 0. */
  readonly seq: number;
  readonly kind: AppWindowMirrorKind;
  readonly data: string;
  /** On a snapshot: how many consecutive batches, from sequence 0, carry it. Absent means one. */
  readonly parts?: number;
  readonly reason?: AppWindowMirrorUnavailableReason;
}

/** A batch as a watching client receives it. */
export interface AppWindowMirrorData extends AppWindowMirrorBatch {
  readonly windowId: string;
  readonly terminalSessionId: string;
  readonly contentRevision: number;
}

/** One message of a snapshot. A snapshot of any size is sent as a run of these. */
export const MAX_APP_WINDOW_MIRROR_PART_BYTES = 512 * 1024;
/** One batch of changes. */
export const MAX_APP_WINDOW_MIRROR_BATCH_BYTES = 256 * 1024;
/** One part of a snapshot, in characters, so the parts joined in memory have a ceiling. */
export const MAX_APP_WINDOW_MIRROR_PART_CHARS = 128 * 1024;
/** A snapshot of more parts than this is a runaway, not a view. */
export const MAX_APP_WINDOW_MIRROR_SNAPSHOT_PARTS = 128;

export type AppWindowState = "open" | "minimised";

export type AppWindowSource =
  | { readonly kind: "agent" }
  | { readonly kind: "mcp-app"; readonly server: string; readonly tool: string; readonly resourceUri: string };

/** Origins an MCP App's UI resource declares it needs. */
export interface AppWindowCsp {
  readonly connectDomains?: readonly string[];
  readonly resourceDomains?: readonly string[];
  readonly frameDomains?: readonly string[];
  readonly baseUriDomains?: readonly string[];
}

/** A window a terminal owns. The server holds the record; the client that controls the terminal runs its view. */
export interface AppWindow {
  readonly id: string;
  readonly terminalSessionId: string;
  readonly projectId: string;
  readonly title: string;
  readonly source: AppWindowSource;
  readonly state: AppWindowState;
  /** Changes whenever the document, tool result, or cancellation changes. */
  readonly contentRevision: number;
  readonly createdAt: number;
}

/** Everything a view needs to start. */
export interface AppWindowContent {
  readonly window: AppWindow;
  readonly html: string;
  /** What an agent-authored document reads as `window.terminay.data`. */
  readonly data?: JsonValue;
  readonly csp?: AppWindowCsp;
  readonly permissions?: Readonly<Record<string, JsonValue>>;
  readonly tool?: JsonValue;
  readonly toolInput?: JsonValue;
  readonly toolResult?: JsonValue;
  readonly toolCancelled?: string;
}

export interface AppWindowEventTransport extends BinaryQueryTransport {
  readonly subscribe: (event: string, listener: (payload: JsonValue) => void, onResync?: () => void) => () => void;
  /** Needed only for the view mirror, whose recordings travel as bytes. */
  readonly commandWithBody?: <T extends JsonValue = JsonValue>(operation: string, payload: JsonValue | undefined, body: Uint8Array, options?: CommandOptions) => Promise<T>;
  readonly subscribeWithBody?: (event: string, listener: (payload: JsonValue, body: Uint8Array) => void, onResync?: () => void) => () => void;
}

const MAX_TITLE = 256;
const MAX_ID = 128;
const MAX_DOMAINS = 64;
const MAX_DOMAIN_CHARS = 2048;
/** Text a view may send as a message or as model context. */
export const MAX_APP_WINDOW_TEXT_BYTES = 16 * 1024;

/** Shared facade over the server's app windows. */
export class AppWindowClient {
  constructor(private readonly transport: AppWindowEventTransport) {}

  /** Every window the server holds, oldest first. */
  async list(options: QueryOptions = {}): Promise<readonly AppWindow[]> {
    const result = await this.transport.query<JsonValue>(APP_WINDOW_OPERATIONS.list, {}, options);
    if (!isRecord(result) || !Array.isArray(result.windows)) throw new TypeError("app windows response is invalid");
    return Object.freeze(result.windows.map(validateWindow));
  }

  /** The document and tool data a view starts from. */
  async content(windowId: string, options: QueryOptions = {}): Promise<AppWindowContent> {
    return this.load(windowId, options.signal === undefined ? {} : { signal: options.signal });
  }

  /**
   * The document and tool data a view starts from, read in parts of one content revision. A part of one revision is
   * never joined to another: if the window changes during the load, it starts again. A server that answers with the
   * whole content at once is read as it is.
   */
  async load(windowId: string, options: AppWindowLoadOptions = {}): Promise<AppWindowContent> {
    const id = boundedId(windowId);
    for (let restarts = 0; ; restarts += 1) {
      try {
        return await this.loadOnce(id, options);
      } catch (error) {
        if (!isConflict(error) || restarts >= MAX_CONTENT_RESTARTS || options.signal?.aborted === true) throw error;
      }
    }
  }

  /** A window's policy, without its document or data. */
  async policy(windowId: string, options: QueryOptions = {}): Promise<AppWindowPolicy> {
    const query = options.signal === undefined ? {} : { signal: options.signal };
    // A server without ranged reads answers with the whole content; only its result is read.
    const { result } = await this.transport.queryWithBody<JsonValue>(APP_WINDOW_OPERATIONS.content, { windowId: boundedId(windowId), offset: 0, length: 0 }, query);
    if (!isRecord(result)) throw new TypeError("app window content is invalid");
    return Object.freeze({
      window: validateWindow(result.window),
      ...(result.csp === undefined ? {} : { csp: validateCsp(result.csp) }),
      ...(isRecord(result.permissions) ? { permissions: result.permissions } : {}),
    });
  }

  private async loadOnce(id: string, options: AppWindowLoadOptions): Promise<AppWindowContent> {
    const { signal, onProgress } = options;
    const query = signal === undefined ? {} : { signal };
    signal?.throwIfAborted();
    const part = (offset: number, revision?: number) =>
      this.transport.queryWithBody<JsonValue>(APP_WINDOW_OPERATIONS.content, { windowId: id, offset, length: MAX_APP_WINDOW_CONTENT_PART_BYTES, ...(revision === undefined ? {} : { revision }) }, query);
    const first = await part(0);
    signal?.throwIfAborted();
    if (!isRecord(first.result)) throw new TypeError("app window content is invalid");
    // A server without ranged reads sends the whole content and no size.
    if (first.result.total === undefined) {
      onProgress?.(first.body.byteLength, first.body.byteLength);
      return contentOf(first.result, first.body);
    }
    const total = first.result.total;
    const revision = first.result.revision;
    if (!isCount(total) || !isCount(revision)) throw new TypeError("app window content is invalid");
    const bytes = new Uint8Array(total);
    let received = 0;
    const take = (result: JsonValue, body: Uint8Array): void => {
      // Every part is the next bytes of the same revision, as many as were asked for or as remain.
      if (!isRecord(result) || result.total !== total || result.revision !== revision || body.byteLength !== Math.min(MAX_APP_WINDOW_CONTENT_PART_BYTES, total - received))
        throw new TypeError("app window content part is invalid");
      bytes.set(body, received);
      received += body.byteLength;
      onProgress?.(received, total);
    };
    take(first.result, first.body);
    while (received < total) {
      signal?.throwIfAborted();
      const next = await part(received, revision);
      signal?.throwIfAborted();
      take(next.result, next.body);
    }
    return contentOf(first.result, bytes);
  }

  async setState(windowId: string, state: AppWindowState, options: CommandOptions = {}): Promise<void> {
    if (state !== "open" && state !== "minimised") throw new TypeError("app window state is invalid");
    await this.transport.command(APP_WINDOW_OPERATIONS.setState, { windowId: boundedId(windowId), state }, options);
  }

  async close(windowId: string, options: CommandOptions = {}): Promise<void> {
    await this.transport.command(APP_WINDOW_OPERATIONS.close, { windowId: boundedId(windowId) }, options);
  }

  /** Type a view's message into the terminal that owns the window. Only the client controlling that terminal may. */
  async sendMessage(windowId: string, text: string, options: CommandOptions = {}): Promise<void> {
    await this.transport.command(APP_WINDOW_OPERATIONS.message, { windowId: boundedId(windowId), text: boundedText(text) }, options);
  }

  /**
   * Send a view's message with files. The server is asked first, for the whole message; then each file goes in
   * parts, the next one read only when the last was acknowledged, so nothing here ever holds a whole file. If
   * anything fails or `signal` aborts, the server is told to drop what arrived and nothing is typed.
   */
  async sendMessageWithAttachments(
    windowId: string,
    text: string,
    attachments: readonly AppWindowAttachment[],
    readPart: (file: number, offset: number, length: number) => Promise<Uint8Array>,
    options: AppWindowAttachmentSendOptions = {},
  ): Promise<void> {
    const commandWithBody = this.transport.commandWithBody;
    if (typeof commandWithBody !== "function") throw new Error("attachments are unavailable on this transport");
    const id = boundedId(windowId);
    const files = validateAttachments(attachments);
    // With a file to send the text may be empty: the file is the message.
    const body = text === "" ? "" : boundedText(text);
    const signal = options.signal;
    const command = signal === undefined ? {} : { signal };
    signal?.throwIfAborted();
    const begun = await this.transport.command<JsonValue>(APP_WINDOW_OPERATIONS.messageBegin, { windowId: id, text: body, attachments: files.map(({ name, size }) => ({ name, size })) }, command);
    if (!isRecord(begun) || typeof begun.uploadId !== "string") throw new TypeError("app window upload is invalid");
    const uploadId = boundedId(begun.uploadId);
    const total = files.reduce((sum, file) => sum + file.size, 0);
    let sent = 0;
    try {
      for (const [file, { size }] of files.entries()) {
        for (let offset = 0; offset < size; ) {
          signal?.throwIfAborted();
          const part = await readPart(file, offset, Math.min(MAX_APP_WINDOW_ATTACHMENT_PART_BYTES, size - offset));
          if (!(part instanceof Uint8Array) || part.byteLength === 0 || part.byteLength > MAX_APP_WINDOW_ATTACHMENT_PART_BYTES || offset + part.byteLength > size)
            throw new TypeError("attachment part is invalid");
          signal?.throwIfAborted();
          await commandWithBody.call(this.transport, APP_WINDOW_OPERATIONS.messagePart, { windowId: id, uploadId, file, offset }, part, command);
          offset += part.byteLength;
          sent += part.byteLength;
          options.onProgress?.(sent, total);
        }
      }
      signal?.throwIfAborted();
      await this.transport.command(APP_WINDOW_OPERATIONS.messageFinish, { windowId: id, uploadId }, command);
    } catch (error) {
      // Best effort and unsignalled: the reason for stopping is often that `signal` aborted.
      await this.transport.command(APP_WINDOW_OPERATIONS.messageCancel, { windowId: id, uploadId }).catch(() => undefined);
      throw error;
    }
  }

  /** Leave text for the model, delivered once with the next tool result from the owning terminal. */
  async updateContext(windowId: string, text: string, options: CommandOptions = {}): Promise<void> {
    await this.transport.command(APP_WINDOW_OPERATIONS.context, { windowId: boundedId(windowId), text: boundedText(text) }, options);
  }

  /** Forward an MCP App view's request to the server that supplied the view. */
  async viewRequest(windowId: string, method: "tools/call" | "resources/read", params: JsonValue, options: CommandOptions = {}): Promise<JsonValue> {
    if (method !== "tools/call" && method !== "resources/read") throw new TypeError("view request method is invalid");
    if (typeof this.transport.commandWithBody !== "function") throw new Error("view requests are unavailable on this transport");
    const id = boundedId(windowId);
    // The parameters go as the body, and a large response comes back as one: neither is bounded by an envelope.
    const result = await this.transport.commandWithBody<JsonValue>(APP_WINDOW_OPERATIONS.viewRequest, { windowId: id, method }, new TextEncoder().encode(JSON.stringify(params ?? {})), options);
    if (!isRecord(result)) throw new TypeError("view response is invalid");
    if (result.response !== undefined) return result.response;
    if (typeof result.responseId !== "string") throw new TypeError("view response is invalid");
    const { body } = await this.transport.queryWithBody<JsonValue>(APP_WINDOW_OPERATIONS.viewResponse, { windowId: id, responseId: result.responseId });
    const response = parseBody(body);
    if (response === undefined) throw new TypeError("view response is invalid");
    return response;
  }

  /** Whether another client is watching this terminal's windows, so its views should be recorded. */
  async mirrorWanted(terminalSessionId: string, options: QueryOptions = {}): Promise<boolean> {
    const result = await this.transport.query<JsonValue>(APP_WINDOW_OPERATIONS.mirrorStatus, { terminalSessionId: boundedId(terminalSessionId) }, options);
    if (!isRecord(result) || typeof result.wanted !== "boolean") throw new TypeError("app window mirror status is invalid");
    return result.wanted;
  }

  /** Start receiving the recorded views of a terminal this client does not control. */
  async watchMirror(terminalSessionId: string, options: CommandOptions = {}): Promise<void> {
    await this.transport.command(APP_WINDOW_OPERATIONS.mirrorWatch, { terminalSessionId: boundedId(terminalSessionId) }, options);
  }

  async unwatchMirror(terminalSessionId: string, options: CommandOptions = {}): Promise<void> {
    await this.transport.command(APP_WINDOW_OPERATIONS.mirrorUnwatch, { terminalSessionId: boundedId(terminalSessionId) }, options);
  }

  /** Ask the controlling client for a fresh snapshot of the terminal's views. */
  async resyncMirror(terminalSessionId: string, options: CommandOptions = {}): Promise<void> {
    await this.transport.command(APP_WINDOW_OPERATIONS.mirrorResync, { terminalSessionId: boundedId(terminalSessionId) }, options);
  }

  /** Hand one recorded batch of a view to the watching clients. Only the client controlling the terminal may. */
  async publishMirror(windowId: string, batch: AppWindowMirrorBatch, options: CommandOptions = {}): Promise<void> {
    if (typeof this.transport.commandWithBody !== "function") throw new Error("app window mirror is unavailable on this transport");
    const { data, ...position } = validateMirrorBatch(batch as unknown as JsonValue);
    await this.transport.commandWithBody(APP_WINDOW_OPERATIONS.mirrorPublish, { windowId: boundedId(windowId), ...position }, new TextEncoder().encode(data), options);
  }

  /**
   * Recorded batches of the terminals this client watches. `onGap` runs when
   * the connection reports that events were dropped, so a mirror must resync.
   */
  onMirrorData(listener: (data: AppWindowMirrorData) => void, onGap?: () => void): () => void {
    if (typeof listener !== "function") throw new TypeError("app window listener is required");
    if (typeof this.transport.subscribeWithBody !== "function") throw new Error("app window mirror is unavailable on this transport");
    return this.transport.subscribeWithBody(APP_WINDOW_EVENTS.mirrorData, (payload, body) => {
      let data: AppWindowMirrorData;
      try {
        if (!isRecord(payload) || !Number.isSafeInteger(payload.contentRevision)) return;
        data = Object.freeze({
          ...validateMirrorBatch({ ...payload, data: new TextDecoder("utf-8", { fatal: false }).decode(body) }),
          windowId: boundedId(payload.windowId),
          terminalSessionId: boundedId(payload.terminalSessionId),
          contentRevision: payload.contentRevision as number,
        });
      } catch {
        // A malformed batch is dropped; the gap it leaves makes the mirror resync.
        return;
      }
      listener(data);
    }, onGap);
  }

  /** Told to the controlling client: whether to record a terminal's views, or to send a fresh snapshot. */
  onMirrorWanted(listener: (terminalSessionId: string, wanted: boolean) => void): () => void {
    if (typeof listener !== "function") throw new TypeError("app window listener is required");
    return this.transport.subscribe(APP_WINDOW_EVENTS.mirrorWanted, (payload) => {
      if (!isRecord(payload) || typeof payload.terminalSessionId !== "string" || typeof payload.wanted !== "boolean") return;
      listener(payload.terminalSessionId, payload.wanted);
    });
  }

  /** Ids only; refetch the details with `list()` and `content()`. */
  onChanged(listener: () => void): () => void {
    if (typeof listener !== "function") throw new TypeError("app window listener is required");
    if (typeof this.transport.subscribe !== "function") throw new Error("app window subscription is unavailable");
    // A notice that events were missed is as much a reason to read again as a change is.
    return this.transport.subscribe(APP_WINDOW_EVENTS.changed, () => listener(), () => listener());
  }
}

function validateMirrorBatch(value: JsonValue): AppWindowMirrorBatch {
  if (!isRecord(value) || typeof value.data !== "string") throw new TypeError("app window mirror batch is invalid");
  const { epoch, seq, kind, data, reason, parts } = value;
  if (kind !== "snapshot" && kind !== "events" && kind !== "unavailable") throw new TypeError("app window mirror batch is invalid");
  if (!Number.isSafeInteger(epoch) || (epoch as number) < 0 || !Number.isSafeInteger(seq) || (seq as number) < 0) throw new TypeError("app window mirror batch is invalid");
  if (reason !== undefined && reason !== "too-large" && reason !== "too-busy") throw new TypeError("app window mirror batch is invalid");
  if (parts !== undefined && (kind !== "snapshot" || !Number.isSafeInteger(parts) || (parts as number) < 2 || (parts as number) > MAX_APP_WINDOW_MIRROR_SNAPSHOT_PARTS)) throw new TypeError("app window mirror batch is invalid");
  const limit = kind === "snapshot" ? MAX_APP_WINDOW_MIRROR_PART_BYTES : MAX_APP_WINDOW_MIRROR_BATCH_BYTES;
  if (data.length > limit || new TextEncoder().encode(data).byteLength > limit) throw new TypeError("app window mirror batch is too large");
  if (kind === "snapshot" && data.length > MAX_APP_WINDOW_MIRROR_PART_CHARS) throw new TypeError("app window mirror batch is too large");
  return Object.freeze({ epoch: epoch as number, seq: seq as number, kind, data, ...(parts === undefined ? {} : { parts: parts as number }), ...(reason === undefined ? {} : { reason }) });
}

function validateWindow(value: JsonValue | undefined): AppWindow {
  if (!isRecord(value) || typeof value.title !== "string" || value.title.length === 0 || value.title.length > MAX_TITLE) throw new TypeError("app window is invalid");
  if (value.state !== "open" && value.state !== "minimised") throw new TypeError("app window state is invalid");
  if (!Number.isSafeInteger(value.contentRevision) || !Number.isFinite(value.createdAt)) throw new TypeError("app window is invalid");
  return Object.freeze({
    id: boundedId(value.id),
    terminalSessionId: boundedId(value.terminalSessionId),
    projectId: boundedId(value.projectId),
    title: value.title,
    source: validateSource(value.source),
    state: value.state,
    contentRevision: value.contentRevision as number,
    createdAt: value.createdAt as number,
  });
}

function validateSource(value: JsonValue | undefined): AppWindowSource {
  if (!isRecord(value)) throw new TypeError("app window source is invalid");
  if (value.kind === "agent") return Object.freeze({ kind: "agent" });
  if (value.kind !== "mcp-app" || typeof value.server !== "string" || typeof value.tool !== "string" || typeof value.resourceUri !== "string") throw new TypeError("app window source is invalid");
  if (value.server.length > MAX_TITLE || value.tool.length > MAX_TITLE || value.resourceUri.length > MAX_DOMAIN_CHARS) throw new TypeError("app window source is invalid");
  return Object.freeze({ kind: "mcp-app", server: value.server, tool: value.tool, resourceUri: value.resourceUri });
}

function validateCsp(value: JsonValue): AppWindowCsp {
  if (!isRecord(value)) throw new TypeError("app window csp is invalid");
  const domains = (entry: JsonValue | undefined): readonly string[] | undefined => {
    if (entry === undefined) return undefined;
    if (!Array.isArray(entry) || entry.length > MAX_DOMAINS || entry.some((domain) => typeof domain !== "string" || domain.length === 0 || domain.length > MAX_DOMAIN_CHARS)) throw new TypeError("app window csp is invalid");
    return Object.freeze([...(entry as string[])]);
  };
  const csp: Record<string, readonly string[]> = {};
  for (const key of ["connectDomains", "resourceDomains", "frameDomains", "baseUriDomains"] as const) {
    const list = domains(value[key]);
    if (list !== undefined) csp[key] = list;
  }
  return Object.freeze(csp);
}

function validateAttachments(value: readonly AppWindowAttachment[]): readonly AppWindowAttachment[] {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_APP_WINDOW_ATTACHMENTS) throw new TypeError("app window attachments are invalid");
  return value.map((attachment) => {
    if (!isRecord(attachment as unknown) || typeof attachment.name !== "string" || attachment.name.length === 0 || attachment.name.length > MAX_APP_WINDOW_ATTACHMENT_NAME_CHARS || !Number.isSafeInteger(attachment.size) || attachment.size < 0)
      throw new TypeError("app window attachment is invalid");
    return { name: attachment.name, size: attachment.size };
  });
}

/** A window's content from a content answer's result and the document and tool data it carried as its body. */
function contentOf(result: Record<string, JsonValue>, body: Uint8Array): AppWindowContent {
  // The document and the tool data arrive together as the body: either may be larger than an envelope.
  const data = parseBody(body);
  if (!isRecord(data) || typeof data.html !== "string") throw new TypeError("app window content is invalid");
  return Object.freeze({
    window: validateWindow(result.window),
    html: data.html,
    ...(data.data === undefined ? {} : { data: data.data }),
    ...(result.csp === undefined ? {} : { csp: validateCsp(result.csp) }),
    ...(isRecord(result.permissions) ? { permissions: result.permissions } : {}),
    ...(data.tool === undefined ? {} : { tool: data.tool }),
    ...(data.toolInput === undefined ? {} : { toolInput: data.toolInput }),
    ...(data.toolResult === undefined ? {} : { toolResult: data.toolResult }),
    ...(typeof data.toolCancelled === "string" ? { toolCancelled: data.toolCancelled.slice(0, 1024) } : {}),
  });
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/** The window's content changed between two parts of one load. */
function isConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const { code, cause } = error as { code?: unknown; cause?: unknown };
  // A transport may wrap the server's error, keeping it as the cause.
  return code === "conflict" || (typeof cause === "object" && cause !== null && (cause as { code?: unknown }).code === "conflict");
}

function parseBody(body: Uint8Array): JsonValue | undefined {
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: false }).decode(body)) as JsonValue;
  } catch {
    return undefined;
  }
}

function boundedText(value: unknown): string {
  if (typeof value !== "string" || value.length === 0 || new TextEncoder().encode(value).byteLength > MAX_APP_WINDOW_TEXT_BYTES) throw new TypeError("app window text is invalid");
  return value;
}
function boundedId(value: unknown): string { if (typeof value !== "string" || value.length > MAX_ID || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value)) throw new TypeError("app window id is invalid"); return value; }
function isRecord(value: unknown): value is Record<string, JsonValue> { return typeof value === "object" && value !== null && !Array.isArray(value); }
