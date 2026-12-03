export type TransportState = "opening" | "open" | "closing" | "closed" | "failed";
export type TransportCloseCode = "normal" | "cancelled" | "timeout" | "protocol_error" | "unauthorized" | "unavailable" | "resource" | "internal";

export interface TransportCloseReason { readonly code: TransportCloseCode; readonly message?: string; readonly cause?: unknown; }
export interface TransportSendOptions { readonly signal?: AbortSignal; }
export interface TransportCloseOptions { readonly signal?: AbortSignal; readonly timeoutMs?: number; }

/**
 * A bounded byte transport. send() only means acceptance into the local queue.
 * Adapters keep `state` synchronized with the underlying primitive. Once close
 * or failure begins, waiting, concurrent, and later sends reject and the
 * endpoint cannot be reopened; reconnect always constructs a new transport.
 */
export interface ByteTransport {
  readonly state: TransportState;
  readonly incoming: AsyncIterable<Uint8Array>;
  readonly queuedBytes: number;
  readonly bufferedBytes: number;
  open(signal?: AbortSignal): Promise<void>;
  send(frame: Uint8Array, options?: TransportSendOptions): Promise<void>;
  /** Wait until one positive, bounded frame size can be accepted. */
  waitForWritable(requiredBytes?: number, signal?: AbortSignal): Promise<void>;
  close(reason?: TransportCloseReason, options?: TransportCloseOptions): Promise<void>;
  onStateChange(listener: (state: TransportState, reason?: TransportCloseReason) => void): () => void;
}

export function abortIfSignalled(signal?: AbortSignal): void {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted", "AbortError");
}

export function validateTransportFrame(frame: Uint8Array, maxFrameBytes: number): void {
  if (!(frame instanceof Uint8Array)) throw new TypeError("transport frames must be Uint8Array");
  if (frame.byteLength === 0 || frame.byteLength > maxFrameBytes) throw new RangeError("transport frame size out of bounds");
}

/** The longest close reason, in UTF-8 bytes, that a WebSocket close frame can carry. */
export const MAX_WEBSOCKET_CLOSE_REASON_BYTES = 123;

/**
 * Cuts a WebSocket close reason to at most 123 UTF-8 bytes without splitting a
 * code point. Both the browser WebSocket API and `ws` throw on a longer reason,
 * which would leave the socket open. A lone surrogate counts as the 3-byte
 * U+FFFD it is encoded as.
 */
export function webSocketCloseReason(message: string | undefined): string | undefined {
  if (message === undefined) return undefined;
  let bytes = 0;
  let end = 0;
  for (const char of message) {
    const codePoint = char.codePointAt(0) ?? 0;
    const width = codePoint < 0x80 ? 1 : codePoint < 0x800 ? 2 : codePoint < 0x10000 ? 3 : 4;
    if (bytes + width > MAX_WEBSOCKET_CLOSE_REASON_BYTES) break;
    bytes += width;
    end += char.length;
  }
  return message.slice(0, end);
}
