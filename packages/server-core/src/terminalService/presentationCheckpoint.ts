import {
	decodePresentationRecovery,
	encodePresentationRecovery,
	type TerminalPresentationRecovery,
} from './presentationRecovery.js';
import { createRequire } from 'node:module';
import { installCheckpointColorReports } from './checkpointColorReports.js';
import { serializeCheckpointMouseModes } from './checkpointMouseModes.js';
import type {
	TerminalDimensions,
	TerminalIdentity,
	TerminalPresentationFormat,
	TerminalPresentationRead,
	TerminalPresentationReadOptions,
} from './types.js';

// Both xterm packages currently publish CommonJS runtime entries while their
// declarations describe named exports.  `require` keeps Node ESM hosts from
// relying on synthetic named-export detection.
const require = createRequire(import.meta.url);
const { Terminal } =
	require('@xterm/headless') as typeof import('@xterm/headless');
const { SerializeAddon } =
	require('@xterm/addon-serialize') as typeof import('@xterm/addon-serialize');
type HeadlessTerminal = import('@xterm/headless').Terminal;
type TerminalSerializeAddon = import('@xterm/addon-serialize').SerializeAddon;

/** The xterm SerializeAddon format carried by checkpoint state bytes. */
export const TERMINAL_PRESENTATION_CHECKPOINT_FORMAT_VERSION = 1;

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const DEFAULT_MAX_SESSIONS = 256;
const DEFAULT_MAX_COLS = 1_000;
const DEFAULT_MAX_ROWS = 1_000;
const DEFAULT_MAX_SCROLLBACK = 1_000;
const DEFAULT_MAX_OUTPUT_CHUNK_BYTES = 64 * 1024;
const DEFAULT_MAX_QUEUED_BYTES = 1024 * 1024;
const DEFAULT_MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024;
const DEFAULT_MAX_TAIL_BYTES = 1024 * 1024;
const DEFAULT_MAX_TAIL_EVENTS = 4_096;
const DEFAULT_CHECKPOINT_INTERVAL_BYTES = 64 * 1024;
const DEFAULT_CHECKPOINT_INTERVAL_MS = 5_000;
const DEFAULT_MAX_PINS_PER_SESSION = 8;
const DEFAULT_MAX_PINNED_BYTES_PER_SESSION = 8 * 1024 * 1024;
const DEFAULT_MAX_PIN_LIFETIME_MS = 60_000;
const MAX_PIN_TOMBSTONES = 256;

export type TerminalPresentationCheckpointErrorCode =
	| 'checkpoint_unavailable'
	| 'checkpoint_not_found'
	| 'checkpoint_forbidden'
	| 'checkpoint_expired'
	| 'checkpoint_consumed'
	| 'checkpoint_limit'
	| 'checkpoint_invalid';

/** A bounded fresh-display failure. It never represents a PTY failure. */
export class TerminalPresentationCheckpointError extends Error {
	readonly code: TerminalPresentationCheckpointErrorCode;
	constructor(code: TerminalPresentationCheckpointErrorCode, message: string) {
		super(message);
		this.name = 'TerminalPresentationCheckpointError';
		this.code = code;
	}
}

export interface TerminalPresentationCheckpointLimits {
	readonly maxSessions?: number;
	readonly maxCols?: number;
	readonly maxRows?: number;
	readonly maxScrollback?: number;
	readonly maxOutputChunkBytes?: number;
	/** PTY bytes awaiting headless xterm parsing. */
	readonly maxQueuedBytes?: number;
	readonly maxSnapshotBytes?: number;
	/** Raw output retained since the latest parser-safe snapshot. */
	readonly maxTailBytes?: number;
	/** Includes zero-byte resize transitions retained after a snapshot. */
	readonly maxTailEvents?: number;
	readonly checkpointIntervalBytes?: number;
	readonly checkpointIntervalMs?: number;
	readonly maxPinsPerSession?: number;
	readonly maxPinnedBytesPerSession?: number;
	readonly maxPinLifetimeMs?: number;
}

export interface TerminalPresentationCheckpointAuthorityOptions
	extends TerminalPresentationCheckpointLimits {
	readonly now?: () => number;
	readonly generateCheckpointId?: () => string;
}

export interface TerminalPresentationCheckpointPrepared
	extends TerminalIdentity {
	readonly checkpointId: string;
	readonly clientId: string;
	/** Parser-safe position of the serialized state. */
	readonly position: number;
	/** Current stream head where the new attachment must begin. */
	readonly headPosition: number;
	/** Geometry in which `state` must be restored before applying the tail. */
	readonly checkpointDimensions: TerminalDimensions;
	/** Geometry after the ordered tail has completed. */
	readonly dimensions: TerminalDimensions;
	readonly formatVersion: typeof TERMINAL_PRESENTATION_CHECKPOINT_FORMAT_VERSION;
	readonly stateByteLength: number;
	readonly tailByteLength: number;
	readonly byteLength: number;
	readonly expiresAt: number;
}

export interface TerminalPresentationCheckpointScope extends TerminalIdentity {
	readonly clientId: string;
	readonly attachmentId: string;
}

export interface TerminalPresentationCheckpointMetadata
	extends TerminalPresentationCheckpointPrepared {
	readonly attachmentId: string;
}

/** The tail has protocol-independent semantic ordering, including resize. */
export type TerminalPresentationCheckpointTailEvent =
	| Readonly<{
			readonly type: 'output';
			readonly position: number;
			readonly nextPosition: number;
			readonly bytes: Uint8Array;
	  }>
	| Readonly<{
			readonly type: 'resize';
			readonly position: number;
			readonly dimensions: TerminalDimensions;
	  }>;

export interface TerminalPresentationCheckpoint
	extends TerminalPresentationCheckpointMetadata {
	readonly state: Uint8Array;
	readonly tail: readonly TerminalPresentationCheckpointTailEvent[];
}

export interface TerminalPresentationCheckpointSessionSnapshot
	extends TerminalIdentity {
	readonly dimensions: TerminalDimensions;
	readonly outputPosition: number;
	readonly checkpointPosition: number;
	readonly queuedBytes: number;
	readonly tailBytes: number;
	readonly pins: number;
	readonly pinnedBytes: number;
	readonly unavailable: boolean;
}

interface Limits {
	readonly maxSessions: number;
	readonly maxCols: number;
	readonly maxRows: number;
	readonly maxScrollback: number;
	readonly maxOutputChunkBytes: number;
	readonly maxQueuedBytes: number;
	readonly maxSnapshotBytes: number;
	readonly maxTailBytes: number;
	readonly maxTailEvents: number;
	readonly checkpointIntervalBytes: number;
	readonly checkpointIntervalMs: number;
	readonly maxPinsPerSession: number;
	readonly maxPinnedBytesPerSession: number;
	readonly maxPinLifetimeMs: number;
}

interface MutablePin extends TerminalPresentationCheckpointPrepared {
	readonly state: Uint8Array;
	readonly tail: readonly TerminalPresentationCheckpointTailEvent[];
	attachmentId?: string;
	consumed: boolean;
}

interface TailRecord {
	readonly sequence: number;
	readonly event: TerminalPresentationCheckpointTailEvent;
	readonly byteLength: number;
}

interface OversizedCheckpoint {
	readonly position: number;
	readonly at: number;
}

interface MutableSession {
	identity: TerminalIdentity;
	readonly terminal: HeadlessTerminal;
	readonly serializer: TerminalSerializeAddon;
	/** Keeps UTF-8 code points intact when PTY callbacks split their bytes. */
	readonly decoder: TextDecoder;
	readonly pins: Map<string, MutablePin>;
	dimensions: TerminalDimensions;
	outputPosition: number;
	processedPosition: number;
	checkpointPosition: number;
	checkpointDimensions: TerminalDimensions;
	checkpointState: Uint8Array;
	tail: TailRecord[];
	tailBytes: number;
	nextTailSequence: number;
	processedTailSequence: number;
	/** Highest admitted event omitted after a tail limit was crossed. */
	unretainedThroughSequence: number;
	queuedBytes: number;
	pinnedBytes: number;
	unavailable: boolean;
	/** Whether new pins must wait for a later safe state after tail overflow. */
	tailOverflowed: boolean;
	/**
	 * Where a checkpoint was last skipped because even the screen alone did not
	 * fit its size limit. Retrying waits for more output or time.
	 */
	oversizedAt: OversizedCheckpoint | undefined;
	lastCheckpointAt: number;
	safeScanner: SafeBoundaryScanner;
	reply?: (data: string) => void;
	queue: Promise<void>;
}

/**
 * Server-owned canonical xterm state. Only a live writer can supply a
 * reply sink for its current parse. Snapshot restoration and other consumers
 * leave that sink unset.
 */
export class TerminalPresentationCheckpointAuthority {
	readonly limits: Readonly<Limits>;

	private readonly now: () => number;
	private readonly generateCheckpointIdHook: (() => string) | undefined;
	private readonly sessions = new Map<string, MutableSession>();
	private readonly expiredCheckpointIds = new Set<string>();
	private readonly consumedCheckpointIds = new Set<string>();
	private checkpointCounter = 0;

	constructor(options: TerminalPresentationCheckpointAuthorityOptions = {}) {
		this.limits = Object.freeze(normalizeLimits(options));
		this.now = options.now ?? (() => Date.now());
		this.generateCheckpointIdHook = options.generateCheckpointId;
	}

	get size(): number {
		return this.sessions.size;
	}

	/** `startPosition` is the output position of the first byte this emulator
	 * will be fed. It is non-zero only for a session adopted from a session
	 * holder, whose retained output no longer starts at the beginning. */
	createSession(
		identity: TerminalIdentity,
		dimensions: TerminalDimensions,
		startPosition = 0,
	): void {
		validateIdentity(identity);
		validateDimensions(dimensions, this.limits);
		validatePosition(startPosition);
		const key = sessionKey(identity);
		const existing = this.sessions.get(key);
		if (existing !== undefined) {
			if (sameDimensions(existing.dimensions, dimensions)) return;
			throw error(
				'checkpoint_invalid',
				'terminal checkpoint session already exists with different dimensions',
			);
		}
		if (this.sessions.size >= this.limits.maxSessions)
			throw error(
				'checkpoint_limit',
				'terminal checkpoint session limit reached',
			);
		// SerializeAddon reads xterm's proposed buffer API.
		const terminal = new Terminal({
			cols: dimensions.cols,
			rows: dimensions.rows,
			scrollback: this.limits.maxScrollback,
			allowProposedApi: true,
		});
		const serializer = new SerializeAddon();
		terminal.loadAddon(serializer);
		const initial = new TextEncoder().encode(
			serializer.serialize({ scrollback: this.limits.maxScrollback }) +
				serializeCheckpointMouseModes(terminal),
		);
		if (initial.byteLength > this.limits.maxSnapshotBytes)
			throw error(
				'checkpoint_limit',
				'initial terminal checkpoint exceeds its serialized size limit',
			);
		const session: MutableSession = {
			identity: Object.freeze({ ...identity }),
			terminal,
			serializer,
			decoder: new TextDecoder(),
			pins: new Map(),
			dimensions: Object.freeze({ ...dimensions }),
			outputPosition: startPosition,
			processedPosition: startPosition,
			checkpointPosition: startPosition,
			checkpointDimensions: Object.freeze({ ...dimensions }),
			checkpointState: initial,
			tail: [],
			tailBytes: 0,
			nextTailSequence: 0,
			processedTailSequence: 0,
			unretainedThroughSequence: 0,
			queuedBytes: 0,
			pinnedBytes: 0,
			unavailable: false,
			tailOverflowed: false,
			oversizedAt: undefined,
			lastCheckpointAt: this.now(),
			safeScanner: new SafeBoundaryScanner(),
			queue: Promise.resolve(),
		};
		terminal.onData((data) => session.reply?.(data));
		installCheckpointColorReports(terminal, (data) => session.reply?.(data));
		this.sessions.set(key, session);
	}

	/** Install a trusted host snapshot without inventing raw output bytes. */
	restoreSession(
		identity: TerminalIdentity,
		recovery: TerminalPresentationRecovery,
	): void {
		const value = decodePresentationRecovery(
			encodePresentationRecovery(recovery),
			identity.sessionId,
		);
		this.createSession(identity, value.checkpointDimensions, value.position);
		const session = this.requireSession(identity);
		// The raw decoder and safe-boundary scanner start at C, not at the
		// beginning of the serialized restoration stream.
		void this.enqueue(session, async () => {
			if (value.state.byteLength > this.limits.maxSnapshotBytes)
				throw error(
					'checkpoint_limit',
					'recovered terminal state exceeds its limit',
				);
			await writeTerminal(
				session.terminal,
				new TextDecoder('utf-8', { fatal: true }).decode(value.state),
			);
			session.checkpointState = new Uint8Array(value.state);
		}).catch(() => {});
		for (const event of value.tail) {
			if (event.type === 'output')
				void this.ingestOutput(identity, event.position, event.bytes).catch(
					() => {},
				);
			else void this.ingestResize(identity, event.dimensions).catch(() => {});
		}
	}

	/** A failed host recovery must not become a successful default screen. */
	invalidateSession(identity: TerminalIdentity): void {
		this.requireSession(identity).unavailable = true;
	}

	/** Admit exact PTY bytes in raw-byte order. Callers may deliberately not await it. */
	ingestOutput(
		identity: TerminalIdentity,
		position: number,
		bytes: Uint8Array,
		reply?: (data: string) => void,
	): Promise<void> {
		const session = this.requireSession(identity);
		validatePosition(position);
		if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0)
			throw error(
				'checkpoint_invalid',
				'terminal checkpoint output bytes are invalid',
			);
		if (bytes.byteLength > this.limits.maxOutputChunkBytes)
			return this.fail(
				session,
				error(
					'checkpoint_limit',
					'terminal checkpoint output chunk exceeds its limit',
				),
			);
		if (session.unavailable)
			return Promise.reject(
				error(
					'checkpoint_unavailable',
					'terminal checkpoint state is unavailable',
				),
			);
		if (position !== session.outputPosition)
			return this.fail(
				session,
				error(
					'checkpoint_unavailable',
					'terminal checkpoint output position is not contiguous',
				),
			);
		if (session.queuedBytes + bytes.byteLength > this.limits.maxQueuedBytes)
			return this.fail(
				session,
				error(
					'checkpoint_limit',
					'terminal checkpoint parser backlog exceeds its limit',
				),
			);
		const copy = new Uint8Array(bytes);
		const nextPosition = checkedAdd(position, copy.byteLength);
		session.outputPosition = nextPosition;
		session.queuedBytes += copy.byteLength;
		const sequence = this.appendTail(
			session,
			Object.freeze({ type: 'output', position, nextPosition, bytes: copy }),
			copy.byteLength,
		);
		return this.enqueue(session, async () => {
			try {
				session.safeScanner.ingest(copy);
				session.reply = reply;
				await writeTerminal(
					session.terminal,
					session.decoder.decode(copy, { stream: true }),
				);
				session.processedPosition = nextPosition;
				session.processedTailSequence = sequence;
				if (session.safeScanner.safe && this.shouldCheckpoint(session))
					this.snapshot(session, sequence);
			} finally {
				session.reply = undefined;
				session.queuedBytes -= copy.byteLength;
			}
		});
	}

	/** Preserve resize order at the current raw output position. */
	ingestResize(
		identity: TerminalIdentity,
		dimensions: TerminalDimensions,
	): Promise<void> {
		const session = this.requireSession(identity);
		validateDimensions(dimensions, this.limits);
		if (session.unavailable)
			return Promise.reject(
				error(
					'checkpoint_unavailable',
					'terminal checkpoint state is unavailable',
				),
			);
		const next = Object.freeze({ ...dimensions });
		const sequence = this.appendTail(
			session,
			Object.freeze({
				type: 'resize',
				position: session.outputPosition,
				dimensions: next,
			}),
			0,
		);
		return this.enqueue(session, () => {
			session.terminal.resize(next.cols, next.rows);
			session.dimensions = next;
			session.processedTailSequence = sequence;
			if (session.safeScanner.safe && this.shouldCheckpoint(session))
				this.snapshot(session, sequence);
		});
	}

	/**
	 * Pin immutable state at a parser-safe C plus ordered C→H tail. `position`
	 * is C; a protocol attachment must subscribe from `headPosition` H, hydrate
	 * the state then tail, and only then drain live output.
	 */
	async prepare(
		identity: TerminalIdentity,
		options: { readonly clientId: string },
	): Promise<TerminalPresentationCheckpointPrepared> {
		const session = this.requireSession(identity);
		validateId(options.clientId, 'clientId');
		this.cleanupExpiredSession(session);
		if (session.unavailable)
			throw error(
				'checkpoint_unavailable',
				'terminal checkpoint state is unavailable',
			);
		if (session.pins.size >= this.limits.maxPinsPerSession)
			throw error('checkpoint_limit', 'terminal checkpoint pin limit reached');
		await session.queue;
		if (session.unavailable)
			throw error(
				'checkpoint_unavailable',
				'terminal checkpoint state is unavailable',
			);
		// If the current parser is safe, serialize at H now. This keeps ordinary
		// fresh attaches tiny. An unsafe H instead uses the last known-safe C.
		if (session.safeScanner.safe)
			this.snapshot(session, session.processedTailSequence);
		if (session.tailOverflowed)
			throw error(
				'checkpoint_unavailable',
				'terminal checkpoint tail exceeds its recovery limit',
			);
		const state = new Uint8Array(session.checkpointState);
		const tail = cloneTail(session.tail.map((record) => record.event));
		const tailBytes = tail.reduce(
			(sum, event) =>
				sum + (event.type === 'output' ? event.bytes.byteLength : 0),
			0,
		);
		const byteLength = checkedAdd(state.byteLength, tailBytes);
		if (session.pinnedBytes + byteLength > this.limits.maxPinnedBytesPerSession)
			throw error(
				'checkpoint_limit',
				'terminal checkpoint pinned bytes exceed their limit',
			);
		const pin: MutablePin = {
			checkpointId: this.nextCheckpointId(),
			...session.identity,
			clientId: options.clientId,
			position: session.checkpointPosition,
			headPosition: session.outputPosition,
			checkpointDimensions: Object.freeze({ ...session.checkpointDimensions }),
			// A tail may include ordered resizes; final dimensions make the intended
			// post-hydration geometry explicit while the tail preserves transitions.
			dimensions: Object.freeze({ ...session.dimensions }),
			formatVersion: TERMINAL_PRESENTATION_CHECKPOINT_FORMAT_VERSION,
			stateByteLength: state.byteLength,
			tailByteLength: tailBytes,
			byteLength,
			expiresAt: checkedAdd(this.now(), this.limits.maxPinLifetimeMs),
			state,
			tail,
			consumed: false,
		};
		session.pins.set(pin.checkpointId, pin);
		session.pinnedBytes += pin.byteLength;
		return preparedMetadata(pin);
	}

	bind(
		checkpointId: string,
		scope: TerminalPresentationCheckpointScope,
	): TerminalPresentationCheckpointMetadata {
		const pin = this.requirePin(checkpointId, scope, false, true);
		if (
			pin.attachmentId !== undefined &&
			pin.attachmentId !== scope.attachmentId
		)
			throw error(
				'checkpoint_forbidden',
				'terminal checkpoint belongs to another attachment',
			);
		pin.attachmentId = scope.attachmentId;
		return metadata(pin);
	}

	async pin(
		scope: TerminalPresentationCheckpointScope,
	): Promise<TerminalPresentationCheckpointMetadata> {
		const prepared = await this.prepare(scope, { clientId: scope.clientId });
		return this.bind(prepared.checkpointId, scope);
	}

	read(
		scope: TerminalPresentationCheckpointScope & {
			readonly checkpointId: string;
		},
	): TerminalPresentationCheckpoint {
		const pin = this.requirePin(scope.checkpointId, scope, true);
		return Object.freeze({
			...metadata(pin),
			state: new Uint8Array(pin.state),
			tail: cloneTail(pin.tail),
		});
	}

	fetch(
		scope: TerminalPresentationCheckpointScope & {
			readonly checkpointId: string;
		},
	): TerminalPresentationCheckpoint {
		const value = this.read(scope);
		const session = this.requireSession(scope);
		const pin = session.pins.get(scope.checkpointId);
		if (pin === undefined)
			throw error('checkpoint_not_found', 'terminal checkpoint is unavailable');
		pin.consumed = true;
		this.rememberTombstone(this.consumedCheckpointIds, pin.checkpointId);
		this.release(scope.checkpointId, scope);
		return value;
	}

	release(
		checkpointId: string,
		scope?: Partial<TerminalPresentationCheckpointScope>,
	): void {
		if (typeof checkpointId !== 'string' || checkpointId.length === 0) return;
		for (const session of this.sessions.values()) {
			const pin = session.pins.get(checkpointId);
			if (pin === undefined) continue;
			if (scope !== undefined && !matchesScope(pin, scope, false))
				throw error(
					'checkpoint_forbidden',
					'terminal checkpoint is outside its attachment boundary',
				);
			session.pins.delete(checkpointId);
			session.pinnedBytes -= pin.byteLength;
			return;
		}
	}

	releaseAttachment(scope: TerminalPresentationCheckpointScope): void {
		for (const session of this.sessions.values()) {
			if (!sameIdentity(session.identity, scope)) continue;
			for (const pin of [...session.pins.values()])
				if (
					pin.clientId === scope.clientId &&
					pin.attachmentId === scope.attachmentId
				)
					this.release(pin.checkpointId, scope);
		}
	}

	releaseClient(clientId: string): void {
		for (const session of this.sessions.values())
			for (const pin of [...session.pins.values()])
				if (pin.clientId === clientId) this.release(pin.checkpointId);
	}

	cleanupExpired(): void {
		for (const session of this.sessions.values())
			this.cleanupExpiredSession(session);
	}

	closeSession(identity: TerminalIdentity): void {
		const session = this.sessions.get(sessionKey(identity));
		if (session === undefined) return;
		this.sessions.delete(sessionKey(identity));
		session.pins.clear();
		session.terminal.dispose();
		session.serializer.dispose();
	}

	/**
	 * Carry a terminal's canonical emulator to the identity it was moved to.
	 *
	 * The emulator is the terminal's own scrollback and goes with it. Pins are
	 * one-use credentials bound to the retired identity and end with it.
	 */
	rehomeSession(retired: TerminalIdentity, identity: TerminalIdentity): void {
		validateIdentity(identity);
		const session = this.sessions.get(sessionKey(retired));
		if (session === undefined) return;
		if (this.sessions.has(sessionKey(identity)))
			throw error(
				'checkpoint_invalid',
				'terminal checkpoint session already exists for that identity',
			);
		this.sessions.delete(sessionKey(retired));
		session.pins.clear();
		session.pinnedBytes = 0;
		session.identity = Object.freeze({ ...identity });
		this.sessions.set(sessionKey(identity), session);
	}

	close(): void {
		for (const session of [...this.sessions.values()])
			this.closeSession(session.identity);
	}

	session(
		identity: TerminalIdentity,
	): TerminalPresentationCheckpointSessionSnapshot | undefined {
		const session = this.sessions.get(sessionKey(identity));
		if (session === undefined) return undefined;
		this.cleanupExpiredSession(session);
		return Object.freeze({
			...session.identity,
			dimensions: Object.freeze({ ...session.dimensions }),
			outputPosition: session.outputPosition,
			checkpointPosition: session.checkpointPosition,
			queuedBytes: session.queuedBytes,
			tailBytes: session.tailBytes,
			pins: session.pins.size,
			pinnedBytes: session.pinnedBytes,
			unavailable: session.unavailable || session.tailOverflowed,
		});
	}

	/**
	 * Whether the foreground program has enabled bracketed paste (DECSET 2004)
	 * in the output admitted so far.
	 */
	async bracketedPasteMode(identity: TerminalIdentity): Promise<boolean> {
		const session = this.requireSession(identity);
		await session.queue;
		if (session.unavailable)
			throw error(
				'checkpoint_unavailable',
				'terminal checkpoint state is unavailable',
			);
		return session.terminal.modes.bracketedPasteMode;
	}

	/**
	 * Return the current parser-safe emulator state without minting a display
	 * checkpoint or granting an input path. This is intentionally a snapshot of
	 * the canonical emulator, not a replay of a caller-selected raw cursor.
	 */
	async readPresentation(
		identity: TerminalIdentity,
		options: TerminalPresentationReadOptions,
	): Promise<TerminalPresentationRead> {
		const session = this.requireSession(identity);
		const maxBytes =
			options.format === 'text' && options.maxBytes === undefined
				? Number.POSITIVE_INFINITY
				: positive(options.maxBytes, 'maxBytes');
		const maxRows =
			options.maxRows === undefined
				? this.limits.maxScrollback + session.dimensions.rows
				: positive(options.maxRows, 'maxRows');
		const format: TerminalPresentationFormat = options.format ?? 'text';
		if (format !== 'text' && format !== 'ansi')
			throw error(
				'checkpoint_invalid',
				'terminal presentation format is invalid',
			);
		// Queue failures are retained as unavailable state, so inspect that state
		// after draining rather than leaking an internal parser exception.
		await session.queue;
		if (session.unavailable)
			throw error(
				'checkpoint_unavailable',
				'terminal checkpoint state is unavailable',
			);
		if (format === 'ansi') {
			return Object.freeze({
				...session.identity,
				format,
				dimensions: Object.freeze({ ...session.dimensions }),
				position: session.processedPosition,
				outputPosition: session.outputPosition,
				...boundedAnsiPresentation(session, maxBytes, maxRows),
			});
		}
		const rows = presentationRows(session.terminal);
		const permitted = options.maxRows === undefined ? rows : rows.slice(-maxRows);
		const selected =
			maxBytes === Number.POSITIVE_INFINITY
				? { rows: permitted, droppedRows: 0, truncated: false }
				: boundedRows(permitted, maxBytes);
		const truncated = selected.truncated || permitted.length !== rows.length;
		return Object.freeze({
			...session.identity,
			format,
			dimensions: Object.freeze({ ...session.dimensions }),
			position: session.processedPosition,
			outputPosition: session.outputPosition,
			truncated,
			droppedBytes: truncated
				? byteLength(rows.join('\n')) - byteLength(selected.rows.join('\n'))
				: 0,
			droppedRows: rows.length - permitted.length + selected.droppedRows,
			rows: Object.freeze(selected.rows),
		});
	}

	private appendTail(
		session: MutableSession,
		event: TerminalPresentationCheckpointTailEvent,
		bytes: number,
	): number {
		const sequence = ++session.nextTailSequence;
		// Once a tail overflows, the emulator continues consuming output but this
		// authority retains no more tail memory. A later safe boundary snapshots
		// the complete emulator state and restores recoverability.
		if (
			!session.tailOverflowed &&
			session.tail.length < this.limits.maxTailEvents &&
			session.tailBytes + bytes <= this.limits.maxTailBytes
		) {
			session.tail.push({ sequence, event, byteLength: bytes });
			session.tailBytes += bytes;
		} else {
			session.tailOverflowed = true;
			session.unretainedThroughSequence = sequence;
		}
		return sequence;
	}

	/**
	 * After a screen too large to serialize, wait for another checkpoint
	 * interval of output or time before trying again. Resizes and fresh
	 * attaches wait too, so neither can repeat the failed work on demand.
	 */
	private oversizedBackoff(session: MutableSession): boolean {
		const oversized = session.oversizedAt;
		return (
			oversized !== undefined &&
			session.processedPosition - oversized.position <
				this.limits.checkpointIntervalBytes &&
			this.now() - oversized.at < this.limits.checkpointIntervalMs
		);
	}

	private shouldCheckpoint(session: MutableSession): boolean {
		if (this.oversizedBackoff(session)) return false;
		return (
			session.tailOverflowed ||
			session.tailBytes >= this.limits.checkpointIntervalBytes ||
			this.now() - session.lastCheckpointAt >= this.limits.checkpointIntervalMs
		);
	}

	private snapshot(session: MutableSession, throughSequence: number): void {
		if (!session.safeScanner.safe) return;
		if (this.oversizedBackoff(session)) return;
		const state = this.serializeWithinLimit(session);
		if (state === undefined) {
			// Even the screen alone does not fit. Keep the previous checkpoint and
			// tail; a later state that fits replaces it.
			session.oversizedAt = Object.freeze({
				position: session.processedPosition,
				at: this.now(),
			});
			return;
		}
		session.oversizedAt = undefined;
		session.checkpointState = state;
		session.checkpointPosition = session.processedPosition;
		session.checkpointDimensions = Object.freeze({ ...session.dimensions });
		session.tail = session.tail.filter(
			(record) => record.sequence > throughSequence,
		);
		session.tailBytes = session.tail.reduce(
			(sum, record) => sum + record.byteLength,
			0,
		);
		if (session.unretainedThroughSequence <= throughSequence)
			session.unretainedThroughSequence = 0;
		session.tailOverflowed =
			session.unretainedThroughSequence > throughSequence ||
			session.tailBytes > this.limits.maxTailBytes ||
			session.tail.length > this.limits.maxTailEvents;
		session.lastCheckpointAt = this.now();
	}

	/**
	 * Serialize the emulator within the snapshot limit. Scrollback is bounded by
	 * lines, so colourful output can exceed the byte limit; give up the oldest
	 * scrollback rather than the session. At most four serializations, each no
	 * larger than the first, keep checkpoint work proportional; a retry after
	 * a miss adds one screen-only probe.
	 */
	private serializeWithinLimit(
		session: MutableSession,
	): Uint8Array | undefined {
		const limit = this.limits.maxSnapshotBytes;
		const encode = (scrollback: number): Uint8Array =>
			new TextEncoder().encode(
				session.serializer.serialize({ scrollback }) +
					serializeCheckpointMouseModes(session.terminal),
			);
		// After a miss, probe the screen alone first: a screen that still does not
		// fit then costs one serialization, not four.
		if (session.oversizedAt !== undefined && encode(0).byteLength > limit)
			return undefined;
		const retained = Math.min(
			this.limits.maxScrollback,
			session.terminal.buffer.normal.baseY,
		);
		let state = encode(retained);
		if (state.byteLength <= limit) return state;
		if (retained === 0) return undefined;
		let scrollback = Math.min(
			retained - 1,
			Math.floor(((retained * limit) / state.byteLength) * 0.9),
		);
		for (let attempt = 0; attempt < 2 && scrollback > 0; attempt += 1) {
			state = encode(scrollback);
			if (state.byteLength <= limit) return state;
			scrollback = Math.floor(scrollback / 2);
		}
		state = encode(0);
		return state.byteLength <= limit ? state : undefined;
	}

	private requireSession(identity: TerminalIdentity): MutableSession {
		validateIdentity(identity);
		const session = this.sessions.get(sessionKey(identity));
		if (session === undefined)
			throw error(
				'checkpoint_not_found',
				'terminal checkpoint session is unavailable',
			);
		return session;
	}

	private requirePin(
		checkpointId: string,
		scope: TerminalPresentationCheckpointScope,
		requireBound: boolean,
		ignoreAttachment = false,
	): MutablePin {
		validateId(checkpointId, 'checkpointId');
		validateScope(scope);
		const session = this.requireSession(scope);
		this.cleanupExpiredSession(session);
		const pin = session.pins.get(checkpointId);
		if (pin === undefined) {
			if (this.expiredCheckpointIds.has(checkpointId))
				throw error('checkpoint_expired', 'terminal checkpoint expired');
			if (this.consumedCheckpointIds.has(checkpointId))
				throw error(
					'checkpoint_consumed',
					'terminal checkpoint was already consumed',
				);
			throw error('checkpoint_not_found', 'terminal checkpoint is unavailable');
		}
		if (pin.consumed)
			throw error(
				'checkpoint_consumed',
				'terminal checkpoint was already consumed',
			);
		if (!matchesScope(pin, scope, requireBound, ignoreAttachment))
			throw error(
				'checkpoint_forbidden',
				'terminal checkpoint is outside its attachment boundary',
			);
		return pin;
	}

	private enqueue(
		session: MutableSession,
		action: () => void | Promise<void>,
	): Promise<void> {
		const result = session.queue.then(async () => {
			if (session.unavailable)
				throw error(
					'checkpoint_unavailable',
					'terminal checkpoint state is unavailable',
				);
			await action();
		});
		session.queue = result.catch(() => {
			session.unavailable = true;
		});
		return result;
	}

	private fail(
		session: MutableSession,
		reason: TerminalPresentationCheckpointError,
	): Promise<never> {
		session.unavailable = true;
		return Promise.reject(reason);
	}

	private cleanupExpiredSession(session: MutableSession): void {
		const now = this.now();
		for (const pin of [...session.pins.values()]) {
			if (pin.expiresAt <= now) {
				this.rememberTombstone(this.expiredCheckpointIds, pin.checkpointId);
				this.release(pin.checkpointId);
			}
		}
	}

	private rememberTombstone(
		tombstones: Set<string>,
		checkpointId: string,
	): void {
		if (
			!tombstones.has(checkpointId) &&
			tombstones.size >= MAX_PIN_TOMBSTONES
		) {
			const oldest = tombstones.values().next().value as string | undefined;
			if (oldest !== undefined) tombstones.delete(oldest);
		}
		tombstones.add(checkpointId);
	}

	private nextCheckpointId(): string {
		const id =
			this.generateCheckpointIdHook?.() ??
			`terminal-checkpoint:${++this.checkpointCounter}`;
		validateId(id, 'checkpointId');
		for (const session of this.sessions.values())
			if (session.pins.has(id))
				throw error(
					'checkpoint_invalid',
					'terminal checkpoint id already exists',
				);
		return id;
	}
}

/** Conservative byte lexer: true means no incomplete UTF-8 or VT string/control sequence is pending. */
class SafeBoundaryScanner {
	private state: 'ground' | 'escape' | 'csi' | 'string' | 'stringEscape' =
		'ground';
	private utf8Remaining = 0;
	/** SerializeAddon does not restore an OSC 8 hyperlink that remains open. */
	private hyperlinkOpen = false;
	private osc = false;
	private oscCode = '';
	private oscSemicolons = 0;
	private oscHasUri = false;

	get safe(): boolean {
		return (
			this.state === 'ground' && this.utf8Remaining === 0 && !this.hyperlinkOpen
		);
	}

	ingest(bytes: Uint8Array): void {
		for (const byte of bytes) this.consume(byte);
	}

	private consume(byte: number): void {
		if (this.state === 'string') {
			if (byte === 0x07 || byte === 0x9c) {
				this.finishString();
				return;
			}
			if (byte === 0x1b) {
				this.state = 'stringEscape';
				return;
			}
			this.consumeStringByte(byte);
			return;
		}
		if (this.state === 'stringEscape') {
			if (byte === 0x5c) this.finishString();
			else {
				this.state = 'string';
				this.consumeStringByte(byte);
			}
			return;
		}
		if (this.state === 'csi') {
			if (byte === 0x18 || byte === 0x1a) {
				this.state = 'ground';
				return;
			}
			if (byte === 0x1b) {
				this.state = 'escape';
				return;
			}
			if (byte >= 0x40 && byte <= 0x7e) this.state = 'ground';
			return;
		}
		if (this.state === 'escape') {
			if (byte === 0x5b) {
				this.state = 'csi';
				return;
			}
			if (byte === 0x5d) {
				this.startString(true);
				return;
			}
			if (byte === 0x50 || byte === 0x58 || byte === 0x5e || byte === 0x5f) {
				this.startString(false);
				return;
			}
			if (byte === 0x1b) return;
			if (byte >= 0x30 && byte <= 0x7e) this.state = 'ground';
			return;
		}
		// Ground state. Incomplete UTF-8 is unsafe even though xterm may retain
		// decoder state internally; C0/C1 terminal controls reset UTF-8 handling.
		if (this.utf8Remaining > 0) {
			if (byte >= 0x80 && byte <= 0xbf) {
				this.utf8Remaining -= 1;
				return;
			}
			this.utf8Remaining = 0;
			this.consume(byte);
			return;
		}
		if (byte === 0x1b) {
			this.state = 'escape';
			return;
		}
		if (byte === 0x9b) {
			this.state = 'csi';
			return;
		}
		if (byte === 0x9d) {
			this.startString(true);
			return;
		}
		if (byte === 0x90 || byte === 0x98 || byte === 0x9e || byte === 0x9f) {
			this.startString(false);
			return;
		}
		if (byte >= 0xc2 && byte <= 0xdf) this.utf8Remaining = 1;
		else if (byte >= 0xe0 && byte <= 0xef) this.utf8Remaining = 2;
		else if (byte >= 0xf0 && byte <= 0xf4) this.utf8Remaining = 3;
	}

	private startString(osc: boolean): void {
		this.state = 'string';
		this.osc = osc;
		this.oscCode = '';
		this.oscSemicolons = 0;
		this.oscHasUri = false;
	}

	private consumeStringByte(byte: number): void {
		if (!this.osc) return;
		if (this.oscSemicolons === 0) {
			if (byte === 0x3b) this.oscSemicolons = 1;
			else if (this.oscCode.length < 8 && byte >= 0x30 && byte <= 0x39)
				this.oscCode += String.fromCharCode(byte);
			return;
		}
		if (this.oscSemicolons === 1) {
			if (byte === 0x3b) this.oscSemicolons = 2;
			return;
		}
		if (byte !== 0x3b || this.oscHasUri) this.oscHasUri = true;
	}

	private finishString(): void {
		if (this.osc && this.oscCode === '8' && this.oscSemicolons >= 2) {
			this.hyperlinkOpen = this.oscHasUri;
		}
		this.state = 'ground';
		this.osc = false;
	}
}

function writeTerminal(
	terminal: HeadlessTerminal,
	data: string | Uint8Array,
): Promise<void> {
	return new Promise((resolve, reject) => {
		try {
			terminal.write(data, resolve);
		} catch (cause) {
			reject(cause);
		}
	});
}

function boundedAnsiPresentation(
	{ terminal, serializer }: MutableSession,
	maxBytes: number,
	maxRows: number,
): {
	readonly ansi: string;
	readonly truncated: boolean;
	readonly droppedBytes: number;
	readonly droppedRows: number;
} {
	const availableScrollback = Math.max(
		0,
		terminal.buffer.normal.length - terminal.rows,
	);
	const full = serializer.serialize({ scrollback: availableScrollback });
	let keptScrollback = Math.min(
		availableScrollback,
		Math.max(0, maxRows - terminal.rows),
	);
	let ansi =
		keptScrollback === availableScrollback
			? full
			: serializer.serialize({ scrollback: keptScrollback });
	let droppedScreenRows = 0;

	if (byteLength(ansi) > maxBytes) {
		if (keptScrollback > 0) ansi = serializer.serialize({ scrollback: 0 });
		let high = keptScrollback - 1;
		keptScrollback = 0;
		if (byteLength(ansi) > maxBytes) {
			const fragment = ansiScreenFragment(terminal, maxBytes);
			ansi = fragment.ansi;
			droppedScreenRows = fragment.droppedRows;
		} else {
			// Keep the longest fitting suffix we probe. Serializing from a new
			// starting row can change style setup bytes, so measure each candidate.
			let low = 1;
			while (low <= high) {
				const scrollback = Math.floor((low + high) / 2);
				const candidate = serializer.serialize({ scrollback });
				if (byteLength(candidate) <= maxBytes) {
					ansi = candidate;
					keptScrollback = scrollback;
					low = scrollback + 1;
				} else {
					high = scrollback - 1;
				}
			}
		}
	}

	const droppedBytes = Math.max(0, byteLength(full) - byteLength(ansi));
	const droppedRows = availableScrollback - keptScrollback + droppedScreenRows;
	return {
		ansi,
		droppedBytes,
		droppedRows,
		truncated: droppedBytes > 0 || droppedRows > 0,
	};
}

function ansiScreenFragment(
	terminal: HeadlessTerminal,
	maxBytes: number,
): { readonly ansi: string; readonly droppedRows: number } {
	const rows = presentationRows(terminal, terminal.buffer.active.baseY);
	const selected: string[] = [];
	let remaining = maxBytes;
	for (let index = rows.length - 1; index >= 0; index -= 1) {
		const row = rows[index]!;
		const bytes = byteLength(row) + (selected.length > 0 ? 2 : 0);
		if (bytes > remaining) break;
		selected.push(row);
		remaining -= bytes;
	}

	const newest = rows.at(-1);
	if (selected.length === 0 && newest !== undefined) {
		const bytes = new TextEncoder().encode(newest);
		let start = bytes.length - maxBytes;
		// Advance past UTF-8 continuation bytes to keep the newest whole characters.
		while (start < bytes.length && (bytes[start]! & 0xc0) === 0x80) start += 1;
		if (start < bytes.length) {
			selected.push(
				new TextDecoder('utf-8', { ignoreBOM: true }).decode(
					bytes.subarray(start),
				),
			);
		}
	}
	return {
		ansi: selected.reverse().join('\r\n'),
		droppedRows: rows.length - selected.length,
	};
}

function presentationRows(terminal: HeadlessTerminal, start = 0): string[] {
	const buffer = terminal.buffer.active;
	const rows: string[] = [];
	// xterm stores every cell in the active scrollback buffer. trimRight avoids
	// exposing its unused column padding as agent context while preserving empty
	// visual rows and wrapping as individual rows.
	for (let index = start; index < buffer.length; index += 1) {
		rows.push(buffer.getLine(index)?.translateToString(true) ?? '');
	}
	// The active buffer includes unused rows below the cursor. They carry no
	// terminal output and would make a small newest-row read return blanks.
	while (rows.at(-1) === '') rows.pop();
	return rows;
}

function boundedRows(
	rows: readonly string[],
	maxBytes: number,
): {
	readonly rows: string[];
	readonly droppedRows: number;
	readonly truncated: boolean;
} {
	const selected: string[] = [];
	let bytes = 0;
	let truncated = false;
	for (let index = rows.length - 1; index >= 0; index -= 1) {
		const separatorBytes = selected.length === 0 ? 0 : 1;
		const available = maxBytes - bytes - separatorBytes;
		if (available < 0) {
			truncated = true;
			break;
		}
		const bounded = truncateUtf8(rows[index]!, available);
		if (
			bounded.value.length === 0 &&
			rows[index]!.length > 0 &&
			available === 0
		) {
			truncated = true;
			break;
		}
		selected.unshift(bounded.value);
		bytes += separatorBytes + byteLength(bounded.value);
		if (bounded.droppedBytes > 0) {
			truncated = true;
			break;
		}
	}
	const droppedRows = rows.length - selected.length;
	return {
		rows: selected,
		droppedRows,
		truncated: truncated || droppedRows > 0,
	};
}

function truncateUtf8(
	value: string,
	maxBytes: number,
): { readonly value: string; readonly droppedBytes: number } {
	const total = byteLength(value);
	if (total <= maxBytes) return { value, droppedBytes: 0 };
	let bytes = 0;
	let end = 0;
	for (const character of value) {
		const characterBytes = byteLength(character);
		if (bytes + characterBytes > maxBytes) break;
		bytes += characterBytes;
		end += character.length;
	}
	return { value: value.slice(0, end), droppedBytes: total - bytes };
}

function byteLength(value: string): number {
	return new TextEncoder().encode(value).byteLength;
}
function preparedMetadata(
	pin: MutablePin,
): TerminalPresentationCheckpointPrepared {
	return Object.freeze({
		checkpointId: pin.checkpointId,
		serverId: pin.serverId,
		projectId: pin.projectId,
		sessionId: pin.sessionId,
		clientId: pin.clientId,
		position: pin.position,
		headPosition: pin.headPosition,
		checkpointDimensions: Object.freeze({ ...pin.checkpointDimensions }),
		dimensions: Object.freeze({ ...pin.dimensions }),
		formatVersion: pin.formatVersion,
		stateByteLength: pin.stateByteLength,
		tailByteLength: pin.tailByteLength,
		byteLength: pin.byteLength,
		expiresAt: pin.expiresAt,
	});
}
function metadata(pin: MutablePin): TerminalPresentationCheckpointMetadata {
	if (pin.attachmentId === undefined)
		throw error(
			'checkpoint_forbidden',
			'terminal checkpoint is not bound to an attachment',
		);
	return Object.freeze({
		...preparedMetadata(pin),
		attachmentId: pin.attachmentId,
	});
}
function cloneTail(
	tail: readonly TerminalPresentationCheckpointTailEvent[],
): readonly TerminalPresentationCheckpointTailEvent[] {
	return Object.freeze(
		tail.map((event) =>
			event.type === 'output'
				? Object.freeze({ ...event, bytes: new Uint8Array(event.bytes) })
				: Object.freeze({
						...event,
						dimensions: Object.freeze({ ...event.dimensions }),
					}),
		),
	);
}
function matchesScope(
	pin: MutablePin,
	scope: Partial<TerminalPresentationCheckpointScope>,
	requireBound: boolean,
	ignoreAttachment = false,
): boolean {
	if (
		(scope.serverId !== undefined && pin.serverId !== scope.serverId) ||
		(scope.projectId !== undefined && pin.projectId !== scope.projectId) ||
		(scope.sessionId !== undefined && pin.sessionId !== scope.sessionId) ||
		(scope.clientId !== undefined && pin.clientId !== scope.clientId)
	)
		return false;
	return (
		(!requireBound || pin.attachmentId !== undefined) &&
		(ignoreAttachment ||
			scope.attachmentId === undefined ||
			pin.attachmentId === scope.attachmentId)
	);
}
function sameIdentity(
	left: TerminalIdentity,
	right: TerminalIdentity,
): boolean {
	return (
		left.serverId === right.serverId &&
		left.projectId === right.projectId &&
		left.sessionId === right.sessionId
	);
}
function sessionKey(identity: TerminalIdentity): string {
	return `${identity.serverId}\u0000${identity.projectId}\u0000${identity.sessionId}`;
}
function validateScope(scope: TerminalPresentationCheckpointScope): void {
	validateIdentity(scope);
	validateId(scope.clientId, 'clientId');
	validateId(scope.attachmentId, 'attachmentId');
}
function validateIdentity(identity: TerminalIdentity): void {
	validateId(identity.serverId, 'serverId');
	validateId(identity.projectId, 'projectId');
	validateId(identity.sessionId, 'sessionId');
}
function validateId(value: string, name: string): void {
	if (typeof value !== 'string' || !ID_PATTERN.test(value))
		throw error('checkpoint_invalid', `${name} is invalid`);
}
function validatePosition(value: number): void {
	if (!Number.isSafeInteger(value) || value < 0)
		throw error(
			'checkpoint_invalid',
			'terminal checkpoint position is invalid',
		);
}
function validateDimensions(value: TerminalDimensions, limits: Limits): void {
	if (
		!Number.isSafeInteger(value?.cols) ||
		!Number.isSafeInteger(value?.rows) ||
		value.cols <= 0 ||
		value.rows <= 0 ||
		value.cols > limits.maxCols ||
		value.rows > limits.maxRows
	)
		throw error(
			'checkpoint_invalid',
			'terminal checkpoint dimensions are invalid',
		);
}
function normalizeLimits(
	options: TerminalPresentationCheckpointLimits,
): Limits {
	return {
		maxSessions: positive(
			options.maxSessions ?? DEFAULT_MAX_SESSIONS,
			'maxSessions',
		),
		maxCols: positive(options.maxCols ?? DEFAULT_MAX_COLS, 'maxCols'),
		maxRows: positive(options.maxRows ?? DEFAULT_MAX_ROWS, 'maxRows'),
		maxScrollback: nonNegative(
			options.maxScrollback ?? DEFAULT_MAX_SCROLLBACK,
			'maxScrollback',
		),
		maxOutputChunkBytes: positive(
			options.maxOutputChunkBytes ?? DEFAULT_MAX_OUTPUT_CHUNK_BYTES,
			'maxOutputChunkBytes',
		),
		maxQueuedBytes: positive(
			options.maxQueuedBytes ?? DEFAULT_MAX_QUEUED_BYTES,
			'maxQueuedBytes',
		),
		maxSnapshotBytes: positive(
			options.maxSnapshotBytes ?? DEFAULT_MAX_SNAPSHOT_BYTES,
			'maxSnapshotBytes',
		),
		maxTailBytes: positive(
			options.maxTailBytes ?? DEFAULT_MAX_TAIL_BYTES,
			'maxTailBytes',
		),
		maxTailEvents: positive(
			options.maxTailEvents ?? DEFAULT_MAX_TAIL_EVENTS,
			'maxTailEvents',
		),
		checkpointIntervalBytes: positive(
			options.checkpointIntervalBytes ?? DEFAULT_CHECKPOINT_INTERVAL_BYTES,
			'checkpointIntervalBytes',
		),
		checkpointIntervalMs: positive(
			options.checkpointIntervalMs ?? DEFAULT_CHECKPOINT_INTERVAL_MS,
			'checkpointIntervalMs',
		),
		maxPinsPerSession: positive(
			options.maxPinsPerSession ?? DEFAULT_MAX_PINS_PER_SESSION,
			'maxPinsPerSession',
		),
		maxPinnedBytesPerSession: positive(
			options.maxPinnedBytesPerSession ?? DEFAULT_MAX_PINNED_BYTES_PER_SESSION,
			'maxPinnedBytesPerSession',
		),
		maxPinLifetimeMs: positive(
			options.maxPinLifetimeMs ?? DEFAULT_MAX_PIN_LIFETIME_MS,
			'maxPinLifetimeMs',
		),
	};
}
function positive(value: number, name: string): number {
	if (!Number.isSafeInteger(value) || value <= 0)
		throw new RangeError(`${name} must be a positive safe integer`);
	return value;
}
function nonNegative(value: number, name: string): number {
	if (!Number.isSafeInteger(value) || value < 0)
		throw new RangeError(`${name} must be a non-negative safe integer`);
	return value;
}
function checkedAdd(left: number, right: number): number {
	const sum = left + right;
	if (!Number.isSafeInteger(sum))
		throw error(
			'checkpoint_limit',
			'terminal checkpoint size exceeds its limit',
		);
	return sum;
}
function sameDimensions(
	left: TerminalDimensions,
	right: TerminalDimensions,
): boolean {
	return left.cols === right.cols && left.rows === right.rows;
}
function error(
	code: TerminalPresentationCheckpointErrorCode,
	message: string,
): TerminalPresentationCheckpointError {
	return new TerminalPresentationCheckpointError(code, message);
}
