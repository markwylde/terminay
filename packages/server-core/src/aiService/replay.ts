import type { ProtocolId } from '@terminay/protocol';
import {
	DEFAULT_MAX_CONTEXT_BYTES,
	DEFAULT_MAX_CONTEXT_CHARS,
	stripTerminalControls,
	trimChars,
	trimUtf8,
	utf8ByteLength,
} from './bounds.js';
import type {
	TerminalReplaySnapshot,
	TerminalReplaySource,
	TerminalTarget,
} from './types.js';

const idPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export interface TerminalReplayBufferOptions {
	readonly maxBytes?: number;
	readonly maxChars?: number;
}

/** A bounded per-session replay buffer. It stores no connection, window, or
 * renderer identity. The provider-facing snapshot is normalized at read time
 * so raw control sequences can never cross the AI boundary. */
export class TerminalReplayBuffer {
	private readonly maxBytes: number;
	private readonly maxChars: number;
	private value = '';
	private wasTruncated = false;

	constructor(options: TerminalReplayBufferOptions = {}) {
		this.maxBytes = options.maxBytes ?? DEFAULT_MAX_CONTEXT_BYTES;
		this.maxChars = options.maxChars ?? DEFAULT_MAX_CONTEXT_CHARS;
		if (!Number.isSafeInteger(this.maxBytes) || this.maxBytes <= 0)
			throw new RangeError('maxBytes must be positive');
		if (!Number.isSafeInteger(this.maxChars) || this.maxChars <= 0)
			throw new RangeError('maxChars must be positive');
	}

	append(chunk: string | Uint8Array): void {
		const text =
			typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk);
		const bounded = trimUtf8(this.value + text, this.maxBytes);
		this.value = bounded.text;
		this.wasTruncated ||= bounded.truncated;
	}

	clear(): void {
		this.value = '';
		this.wasTruncated = false;
	}

	snapshot(limits: TerminalReplayBufferOptions = {}): TerminalReplaySnapshot {
		const maxBytes = limits.maxBytes ?? this.maxBytes;
		const maxChars = limits.maxChars ?? this.maxChars;
		const safe = stripTerminalControls(this.value);
		const byBytes = trimUtf8(safe, maxBytes);
		const byChars = trimChars(byBytes.text, maxChars);
		return {
			text: byChars.text,
			bytes: utf8ByteLength(byChars.text),
			truncated: this.wasTruncated || byBytes.truncated || byChars.truncated,
		};
	}

	get bytes(): number {
		return utf8ByteLength(this.value);
	}
}

/** Session-keyed collection used by the server terminal service. A replay is
 * selected by exact session ID; no focus/title/CWD matching is available. */
export class TerminalReplayRegistry implements TerminalReplaySource {
	private readonly buffers = new Map<ProtocolId, TerminalReplayBuffer>();
	private readonly maxBytes: number;
	private readonly maxChars: number;

	constructor(options: TerminalReplayBufferOptions = {}) {
		this.maxBytes = options.maxBytes ?? DEFAULT_MAX_CONTEXT_BYTES;
		this.maxChars = options.maxChars ?? DEFAULT_MAX_CONTEXT_CHARS;
	}

	register(
		sessionId: ProtocolId,
		options: TerminalReplayBufferOptions = {},
	): TerminalReplayBuffer {
		assertId(sessionId, 'sessionId');
		const existing = this.buffers.get(sessionId);
		if (existing !== undefined) return existing;
		const buffer = new TerminalReplayBuffer({
			maxBytes: options.maxBytes ?? this.maxBytes,
			maxChars: options.maxChars ?? this.maxChars,
		});
		this.buffers.set(sessionId, buffer);
		return buffer;
	}

	append(sessionId: ProtocolId, chunk: string | Uint8Array): void {
		this.register(sessionId).append(chunk);
	}

	remove(sessionId: ProtocolId): void {
		this.buffers.delete(sessionId);
	}

	read(
		target: TerminalTarget,
		limits: TerminalReplayBufferOptions,
	): TerminalReplaySnapshot {
		const buffer = this.buffers.get(target.sessionId);
		if (buffer === undefined) return { text: '', bytes: 0, truncated: false };
		return buffer.snapshot(limits);
	}
}

function assertId(value: string, name: string): void {
	if (typeof value !== 'string' || !idPattern.test(value))
		throw new TypeError(`${name} is invalid`);
}

/** The part of the terminal service a replay source reads: the session's
 * position and its retained output ring, read by full identity. */
export interface TerminalRetainedOutputReader {
	getSession(
		sessionId: string,
	):
		| { readonly replayFrom: number; readonly outputPosition: number }
		| undefined;
	readRetainedOutput(
		session: {
			readonly serverId: string;
			readonly projectId: string;
			readonly sessionId: string;
		},
		options: { readonly fromPosition: number; readonly maxBytes: number },
	): { readonly bytes: Uint8Array };
}

/** The most raw output read for one context, before normalization. Control
 * sequences make raw bytes larger than the text they carry. */
export const TERMINAL_REPLAY_SOURCE_BYTES = DEFAULT_MAX_CONTEXT_BYTES * 4;

const EMPTY_REPLAY: TerminalReplaySnapshot = Object.freeze({
	text: '',
	bytes: 0,
	truncated: false,
});

/** The first offset in a window cut from the middle of a stream at which a
 * sequence or character can begin: after the first line feed or carriage
 * return, or at the first ESC, whichever comes first. A full-screen program
 * may print no line feed at all, so the cut never needs one. With none of
 * these, only leading UTF-8 continuation bytes are skipped. */
function safeStart(bytes: Uint8Array): number {
	for (let index = 0; index < bytes.byteLength; index += 1) {
		const byte = bytes[index];
		if (byte === 0x0a || byte === 0x0d) return index + 1;
		if (byte === 0x1b) return index;
	}
	let index = 0;
	while (index < bytes.byteLength && (bytes[index]! & 0xc0) === 0x80)
		index += 1;
	return index;
}

/** A replay source over the terminal service's own retained output. The read
 * names the target's server, project and session, so the terminal service
 * checks the identity again. A window that starts after the stream's first
 * byte drops its bytes up to the first safe start, so a cut escape sequence
 * or character never reaches a prompt; the rest is normalized through a private
 * `TerminalReplayBuffer`, which strips control sequences and enforces the
 * limits before any provider sees it. */
export function terminalServiceReplaySource(
	terminal: TerminalRetainedOutputReader | (() => TerminalRetainedOutputReader),
	options: { readonly sourceBytes?: number } = {},
): TerminalReplaySource {
	const resolve = typeof terminal === 'function' ? terminal : () => terminal;
	const sourceBytes = options.sourceBytes ?? TERMINAL_REPLAY_SOURCE_BYTES;
	if (!Number.isSafeInteger(sourceBytes) || sourceBytes <= 0)
		throw new RangeError('sourceBytes must be positive');
	return {
		read(target, limits) {
			const service = resolve();
			const session = service.getSession(target.sessionId);
			if (session === undefined) return EMPTY_REPLAY;
			const fromPosition = Math.max(
				session.replayFrom,
				session.outputPosition - sourceBytes,
			);
			const span = Math.max(0, session.outputPosition - fromPosition);
			// Always read, even an empty span, so the terminal service checks
			// the full identity on every request.
			let { bytes } = service.readRetainedOutput(
				{
					serverId: target.serverId,
					projectId: target.projectId,
					sessionId: target.sessionId,
				},
				{ fromPosition, maxBytes: Math.max(1, span) },
			);
			const cut = fromPosition > 0;
			if (cut) bytes = bytes.subarray(safeStart(bytes));
			if (bytes.byteLength === 0)
				return cut ? { ...EMPTY_REPLAY, truncated: true } : EMPTY_REPLAY;
			// Decoding can grow invalid bytes into U+FFFD (three bytes each),
			// so the private buffer never trims before the limits are applied.
			const replay = new TerminalReplayBuffer({
				maxBytes: bytes.byteLength * 3,
			});
			replay.append(bytes);
			const snapshot = replay.snapshot(limits);
			return cut && !snapshot.truncated
				? { ...snapshot, truncated: true }
				: snapshot;
		},
	};
}
