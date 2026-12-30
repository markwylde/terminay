import {
	isTerminalPathQuoting,
	type TerminalPathQuoting,
	terminalPathQuotingForShell,
} from '@terminay/protocol';
import { recordStreamDiagnostic } from '../streamDiagnostics.js';
import { BoundedChunkQueue } from './boundedChunkQueue.js';
import { TerminalServiceError } from './errors.js';
import type { TerminalResolvedLaunch } from './launchResolver.js';
import { shellLaunchArgs } from './powershellLocation.js';
import type { TerminalPresentationCheckpointAuthority } from './presentationCheckpoint.js';
import type {
	PtyDataListener,
	PtyExit,
	PtyFactory,
	PtyForegroundProcess,
	PtyProcess,
	PtySpawnOptions,
	TerminalAdoptOptions,
	TerminalAuthorization,
	TerminalRestoreEndedOptions,
	TerminalCloseReason,
	TerminalCreateOptions,
	TerminalDimensions,
	TerminalEvent,
	TerminalEventListener,
	TerminalExitEvent,
	TerminalExitMetadata,
	TerminalExitReason,
	TerminalForegroundObservation,
	TerminalIdentity,
	TerminalInactivityHold,
	TerminalInactivityOptions,
	TerminalInactivityTimer,
	TerminalOutputEvent,
	TerminalPresentationRead,
	TerminalPresentationReadOptions,
	TerminalRetainedOutputRead,
	TerminalRetainedOutputReadOptions,
	TerminalServiceLimits,
	TerminalServiceOptions,
	TerminalSessionLifecycle,
	TerminalSessionSnapshot,
	TerminalSessionStatus,
	TerminalShutdownOptions,
	TerminalSubscriptionOptions,
	Unsubscribe,
} from './types.js';
import { TERMINAL_CLOSE_OBSERVATION_TIMEOUT_MS } from './types.js';

export type BeforeTerminalSpawn = (
	launch: Pick<TerminalResolvedLaunch, 'identity' | 'cwd' | 'shellPath' | 'cols' | 'rows'>,
) => void;

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const DEFAULT_MAX_SESSIONS = 256;
const DEFAULT_MAX_INPUT_BYTES = 64 * 1024;
const DEFAULT_MAX_OUTPUT_CHUNK_BYTES = 64 * 1024;
const CHECKPOINT_PAUSE_BYTES = 256 * 1024;
/** How long a fresh presentation waits for the checkpoint drain to catch up. */
const CHECKPOINT_SETTLE_DEADLINE_MS = 250;
/** How long a fresh presentation waits for an adopted session's retained
 * output. That output is finite, so unlike a terminal that never falls silent
 * it is worth waiting out: pinning part-way through it presents an old screen
 * that a quiet program never repaints. */
const ADOPTION_SETTLE_DEADLINE_MS = 10_000;
const CHECKPOINT_RESUME_BYTES = 128 * 1024;
const DEFAULT_MAX_REPLAY_BYTES = 1024 * 1024;
const DEFAULT_MAX_QUEUED_OUTPUT_BYTES = 256 * 1024;
const DEFAULT_MAX_SUBSCRIBERS = 32;
const DEFAULT_MAX_COLS = 1_000;
const DEFAULT_MAX_ROWS = 1_000;

interface NormalizedLimits {
	readonly maxSessions: number;
	readonly maxInputBytes: number;
	readonly maxOutputChunkBytes: number;
	readonly maxReplayBytes: number;
	readonly maxQueuedOutputBytes: number;
	readonly maxSubscribersPerSession: number;
	readonly maxCols: number;
	readonly maxRows: number;
}

interface ReplayChunk {
	readonly position: number;
	readonly nextPosition: number;
	readonly bytes: Uint8Array;
}

interface CheckpointOutputChunk {
	readonly position: number;
	readonly bytes: Uint8Array;
	readonly replyProcess: PtyProcess | undefined;
}

interface MutableSession {
	presentationSeedThrough?: number;
	readonly degraded?: 'tmp-unusable';
	/** Replaced, never edited, when the terminal's panel moves project. */
	identity: TerminalIdentity;
	readonly cwd: string;
	readonly createdAt: number;
	readonly dimensions: { cols: number; rows: number };
	/** The columns and rows most recently requested by a resize, whether or
	 * not the PTY has applied them yet. The same-size check compares here so a
	 * request that reverses an in-flight resize is still delivered. */
	resizeTarget: { cols: number; rows: number };
	/** Resizes requested but not yet settled at the PTY. When the last one
	 * settles, `resizeTarget` falls back to the applied `dimensions`, so a
	 * rejected resize (or one overtaken by a newer request) cannot leave the
	 * target pointing at a size the PTY never took. */
	resizePending: number;
	readonly launch?: TerminalSessionSnapshot['launch'];
	readonly pathQuoting?: TerminalPathQuoting;
	readonly replay: BoundedChunkQueue<ReplayChunk>;
	readonly subscribers: Set<TerminalSubscription>;
	readonly inactivityWaiters: Set<InactivityWaiter>;
	status: TerminalSessionStatus;
	outputPosition: number;
	replayFrom: number;
	process?: PtyProcess;
	pid?: number;
	exit?: TerminalExitMetadata;
	pendingExitReason?: TerminalExitReason;
	lastForeground?: PtyForegroundProcess;
	dataUnsubscribe?: Unsubscribe;
	exitUnsubscribe?: Unsubscribe;
	foregroundProcessUnsubscribe?: Unsubscribe;
	checkpointPendingBytes: number;
	checkpointPaused: boolean;
	checkpointDraining: boolean;
	/** Set while the checkpoint authority is still working through the output a
	 * session holder retained for this adopted session, which ends at `through`. */
	adoptionReplay?: {
		readonly through: number;
		readonly done: Promise<void>;
		readonly finish: () => void;
	};
	readonly checkpointQueue: CheckpointOutputChunk[];
	readonly checkpointDrainWaiters: Set<() => void>;
	/** True while an adopted session's holder delivers its retained output. */
	deliveringRetained?: boolean;
}

interface InactivityWaiter {
	readonly durationMs: number;
	readonly signal: AbortSignal | undefined;
	readonly resolve: () => void;
	readonly reject: (reason: unknown) => void;
	timer: unknown;
	abortListener?: () => void;
	settled: boolean;
}

/**
 * A detachable, resumable terminal stream.
 *
 * A subscription with `onEvent` is push based.  A subscription without a
 * listener is pull based and retains bounded output until `drain`/`ack` is
 * called.  In both cases the session (and PTY) outlives this object.
 */
export class TerminalSubscription {
	readonly subscriptionId: string;
	readonly sessionId: string;
	readonly serverId: string;
	readonly projectId: string;
	readonly initialEvents: readonly TerminalEvent[];
	/** Alias for consumers that call the initial replay `replay`. */
	readonly replay: readonly TerminalEvent[];

	private readonly service: TerminalService;
	private readonly session: MutableSession;
	private readonly listener: TerminalEventListener | undefined;
	private readonly maxQueuedBytes: number;
	private queue: TerminalEvent[] = [];
	private queuedBytesValue = 0;
	private cursorValue: number;
	private closedValue = false;
	private closeReasonValue: TerminalCloseReason | undefined;

	constructor(
		service: TerminalService,
		session: MutableSession,
		subscriptionId: string,
		options: TerminalSubscriptionOptions,
		initialEvents: readonly TerminalEvent[],
		initialCursor: number,
		maxQueuedBytes: number,
	) {
		this.service = service;
		this.session = session;
		this.subscriptionId = subscriptionId;
		this.sessionId = session.identity.sessionId;
		this.serverId = session.identity.serverId;
		this.projectId = session.identity.projectId;
		this.initialEvents = initialEvents.map(copyEvent);
		this.replay = this.initialEvents;
		this.listener = options.onEvent;
		this.maxQueuedBytes = maxQueuedBytes;
		this.cursorValue = initialCursor;
		if (this.listener === undefined) {
			for (const event of this.initialEvents) this.enqueue(event);
		} else {
			for (const event of this.initialEvents) this.deliver(event);
		}
	}

	get closed(): boolean {
		return this.closedValue;
	}
	get closeReason(): TerminalCloseReason | undefined {
		return this.closeReasonValue;
	}
	get queuedBytes(): number {
		return this.queuedBytesValue;
	}
	get position(): number {
		return this.cursorValue;
	}
	get cursor(): number {
		return this.cursorValue;
	}

	/** Return and acknowledge all currently queued events. */
	drain(): readonly TerminalEvent[] {
		const events = this.queue.map(copyEvent);
		this.queue = [];
		this.queuedBytesValue = 0;
		const last = [...events]
			.reverse()
			.find((event): event is TerminalOutputEvent => event.type === 'output');
		if (last !== undefined)
			this.cursorValue = Math.max(this.cursorValue, last.nextPosition);
		return events;
	}

	poll(): readonly TerminalEvent[] {
		return this.drain();
	}

	/** Acknowledge an output position without requiring a transport shape. */
	ack(position: number): void {
		validatePosition(position);
		if (position < this.cursorValue) return;
		if (position > this.session.outputPosition)
			throw new TerminalServiceError(
				'invalid_position',
				'acknowledged position is ahead of terminal output',
				{ expected: this.session.outputPosition, actual: position },
			);
		this.cursorValue = position;
		this.queue = this.queue.filter(
			(event) => event.type !== 'output' || event.nextPosition > position,
		);
		this.queuedBytesValue = this.queue.reduce(
			(sum, event) => sum + eventBytes(event),
			0,
		);
	}

	close(reason: TerminalCloseReason = 'client'): void {
		if (this.closedValue) return;
		this.closedValue = true;
		this.closeReasonValue = reason;
		this.session.subscribers.delete(this);
		this.queue = [];
		this.queuedBytesValue = 0;
		this.service.emitSubscriptionClosed(this, reason);
	}

	/** @internal */
	deliverEvent(event: TerminalEvent): void {
		if (this.closedValue) return;
		if (this.listener !== undefined) this.deliver(event);
		else this.enqueue(event);
	}

	/** @internal */
	closeForOverflow(): void {
		if (this.closedValue) return;
		const event = skipEvent(this.session, this.cursorValue);
		recordStreamDiagnostic('pty', 'subscription_overflow', {
			sessionId: this.session.identity.sessionId,
			projectId: this.session.identity.projectId,
			cursor: this.cursorValue,
			outputPosition: this.session.outputPosition,
		});
		this.closedValue = true;
		this.closeReasonValue = 'skip';
		this.session.subscribers.delete(this);
		this.queue = this.listener === undefined ? [event] : [];
		this.queuedBytesValue = 0;
		if (this.listener !== undefined) {
			try {
				this.listener(copyEvent(event));
			} catch {
				/* observer cannot affect PTY supervision */
			}
		}
		this.service.emitSubscriptionClosed(this, 'skip');
	}

	private deliver(event: TerminalEvent): void {
		// A listener cannot be allowed to break PTY supervision, but it also must
		// not be able to fail invisibly: a stream fault swallowed here is
		// indistinguishable from an idle terminal for the rest of its life.
		try {
			this.listener?.(copyEvent(event));
		} catch (cause) {
			this.service.reportListenerFault(this, cause);
		}
		if (event.type === 'output')
			this.cursorValue = Math.max(this.cursorValue, event.nextPosition);
	}

	private enqueue(event: TerminalEvent): void {
		const bytes = eventBytes(event);
		if (bytes > 0 && this.queuedBytesValue + bytes > this.maxQueuedBytes) {
			this.closeForOverflow();
			return;
		}
		this.queue.push(copyEvent(event));
		this.queuedBytesValue += bytes;
	}
}

/**
 * Server-owned PTY/session authority.  No method uses a renderer, window, or
 * transport id as process ownership.  All public requests can carry an exact
 * server/project/session authorization assertion; omitted authorization is
 * reserved for trusted in-process service composition (for example a host
 * shutdown hook).
 */
export class TerminalService {
	readonly serverId: string;
	readonly limits: Readonly<NormalizedLimits>;

	private readonly ptyFactory: PtyFactory;
	private readonly defaultEnvironment:
		| Readonly<Record<string, string | undefined>>
		| undefined;
	private readonly resolveDefaultShell: TerminalServiceOptions['resolveDefaultShell'];
	private readonly now: () => number;
	private readonly generateSessionIdHook:
		| ((projectId: string) => string)
		| undefined;
	private readonly eventListener: TerminalEventListener | undefined;
	private readonly sessionLifecycle: TerminalSessionLifecycle | undefined;
	private readonly inactivityTimer: TerminalInactivityTimer;
	private readonly presentationSettleTimer: TerminalInactivityTimer;
	private readonly inactivityHold: TerminalInactivityHold | undefined;
	private inactivityHoldUnsubscribe: (() => void) | undefined;
	private readonly presentationCheckpoints:
		| TerminalPresentationCheckpointAuthority
		| undefined;
	private readonly sessionsById = new Map<string, MutableSession>();
	private readonly listeners = new Set<TerminalEventListener>();
	private readonly inputListeners = new Set<
		(identity: TerminalIdentity, bytes: Uint8Array) => void
	>();
	private readonly inputWriteListeners = new Set<
		(identity: TerminalIdentity, bytes: Uint8Array) => void
	>();
	private readonly releaseListeners = new Set<
		(identity: TerminalIdentity) => void
	>();
	private readonly resizeListeners = new Set<
		(identity: TerminalIdentity, dimensions: TerminalDimensions) => void
	>();
	private queryReplyController?: (identity: TerminalIdentity) => string | undefined;
	private sessionCounter = 0;
	private subscriptionCounter = 0;
	private stopping = false;
	/** Sessions whose process is still starting, by id. Each promise settles
	 * once the process has landed and been attached or ended, so a terminal
	 * still starting holds its place and shutdown can wait for it (#735). */
	private readonly spawning = new Map<string, Promise<void>>();

	constructor(options: TerminalServiceOptions);
	constructor(
		serverId: string,
		ptyFactory: PtyFactory,
		limits?: TerminalServiceLimits,
	);
	constructor(
		optionsOrServerId: TerminalServiceOptions | string,
		factory?: PtyFactory,
		limits: TerminalServiceLimits = {},
	) {
		const options: TerminalServiceOptions =
			typeof optionsOrServerId === 'string'
				? {
						serverId: optionsOrServerId,
						ptyFactory: factory as PtyFactory,
						...limits,
					}
				: optionsOrServerId;
		assertId(options.serverId, 'serverId');
		if (
			!options.ptyFactory ||
			(typeof options.ptyFactory !== 'function' &&
				typeof options.ptyFactory.spawn !== 'function')
		)
			throw new TypeError('ptyFactory must provide spawn');
		this.serverId = options.serverId;
		this.ptyFactory = options.ptyFactory;
		this.defaultEnvironment = options.defaultEnvironment;
		this.resolveDefaultShell = options.resolveDefaultShell;
		this.now = options.now ?? (() => Date.now());
		this.generateSessionIdHook = options.generateSessionId;
		this.eventListener = options.onEvent;
		this.sessionLifecycle = options.sessionLifecycle;
		this.inactivityTimer = options.inactivityTimer ?? defaultInactivityTimer;
		this.presentationSettleTimer =
			options.presentationSettleTimer ?? defaultPresentationSettleTimer;
		this.inactivityHold = options.inactivityHold;
		this.inactivityHoldUnsubscribe = this.inactivityHold?.subscribe(
			(sessionId) => this.inactivityHoldChanged(sessionId),
		);
		this.presentationCheckpoints = options.presentationCheckpoints;
		this.limits = Object.freeze(normalizeLimits(options));
		if (this.eventListener !== undefined)
			this.listeners.add(this.eventListener);
	}

	get size(): number {
		return this.sessionsById.size;
	}
	get stopped(): boolean {
		return this.stopping;
	}

	/** The protocol supplies the exact attachment eligible to answer live output. */
	routeTerminalQueryReplies(
		controller: (identity: TerminalIdentity) => string | undefined,
	): void {
		this.queryReplyController = controller;
	}

	onEvent(listener: TerminalEventListener): Unsubscribe {
		if (typeof listener !== 'function')
			throw new TypeError('terminal event listener must be a function');
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Observe each session this service lets go, by `releaseSession` or by
	 * the bound on ended sessions. Detaching at shutdown releases nothing. */
	onRelease(listener: (identity: TerminalIdentity) => void): Unsubscribe {
		if (typeof listener !== 'function')
			throw new TypeError('terminal release listener must be a function');
		this.releaseListeners.add(listener);
		return () => this.releaseListeners.delete(listener);
	}

	/**
	 * Let an ended session go: its retained output and exit are dropped, its
	 * remaining subscriptions close, and it can no longer be read, written or
	 * subscribed to. A running or unknown session is left as it is.
	 */
	releaseSession(sessionId: string): boolean {
		const mutable = this.sessionsById.get(sessionId);
		if (mutable === undefined || mutable.status === 'running') return false;
		this.sessionsById.delete(sessionId);
		for (const subscription of [...mutable.subscribers])
			subscription.close('service_shutdown');
		mutable.subscribers.clear();
		this.notifyReleased(mutable.identity);
		return true;
	}

	private notifyReleased(identity: TerminalIdentity): void {
		for (const listener of [...this.releaseListeners]) {
			try {
				listener(identity);
			} catch {
				// Release observers cannot keep a session alive.
			}
		}
	}

	onInput(
		listener: (identity: TerminalIdentity, bytes: Uint8Array) => void,
	): Unsubscribe {
		if (typeof listener !== 'function')
			throw new TypeError('terminal input listener must be a function');
		this.inputListeners.add(listener);
		return () => this.inputListeners.delete(listener);
	}

	/** Observe authorized input just before it is written to the PTY, so an
	 * observer sees it ahead of any output the write provokes. Unlike onInput,
	 * a write that then fails has still been reported. */
	onInputWrite(
		listener: (identity: TerminalIdentity, bytes: Uint8Array) => void,
	): Unsubscribe {
		if (typeof listener !== 'function')
			throw new TypeError('terminal input listener must be a function');
		this.inputWriteListeners.add(listener);
		return () => this.inputWriteListeners.delete(listener);
	}

	/** Observe each changed size this service applies to a PTY. A same-size
	 * request reaches neither the PTY nor these listeners. */
	onResize(
		listener: (
			identity: TerminalIdentity,
			dimensions: TerminalDimensions,
		) => void,
	): Unsubscribe {
		if (typeof listener !== 'function')
			throw new TypeError('terminal resize listener must be a function');
		this.resizeListeners.add(listener);
		return () => this.resizeListeners.delete(listener);
	}

	/** Observe one exact session's current foreground process. Snapshots never
	 * call this; destructive close protection does, with a named deadline. */
	async observeForegroundProcess(
		session: string | TerminalIdentity,
		authorization?: TerminalAuthorization,
		timeoutMs = TERMINAL_CLOSE_OBSERVATION_TIMEOUT_MS,
		signal?: AbortSignal,
	): Promise<TerminalForegroundObservation> {
		const mutable = this.requireSession(session);
		this.authorize(mutable, authorization, 'read');
		const { sessionId, projectId } = mutable.identity;
		const lastBusy =
			mutable.lastForeground === undefined
				? false
				: !mutable.lastForeground.shellForeground;
		const result = (
			observation: TerminalForegroundObservation['observation'],
			foregroundBusy: boolean,
			observationError?: TerminalForegroundObservation['observationError'],
		): TerminalForegroundObservation =>
			Object.freeze({
				sessionId,
				projectId,
				observation,
				foregroundBusy,
				...(observationError === undefined ? {} : { observationError }),
			});
		if (mutable.status !== 'running') return result('available', false);
		if (mutable.process?.refreshForegroundProcess === undefined) {
			return result('limited', lastBusy, 'unavailable');
		}
		const controller = new AbortController();
		const onOuterAbort = (): void => {
			controller.abort(
				signal?.reason ?? new Error('foreground observation aborted'),
			);
		};
		if (signal?.aborted) return result('limited', lastBusy, 'failed');
		signal?.addEventListener('abort', onOuterAbort, { once: true });
		let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
		try {
			// Arm the deadline before host inspection so a synchronous probe cannot
			// starve the timer callback.
			const timeoutPromise = new Promise<never>((_resolve, reject) => {
				timer = globalThis.setTimeout(() => {
					const error = new Error('foreground observation timeout');
					reject(error);
					controller.abort(error);
				}, timeoutMs);
			});
			timeoutPromise.catch(() => undefined);
			const refreshPromise = Promise.resolve(
				mutable.process.refreshForegroundProcess(controller.signal),
			);
			refreshPromise.catch(() => undefined);
			await Promise.race([refreshPromise, timeoutPromise]);
			return observationFromLastForeground(
				mutable.lastForeground,
				lastBusy,
				result,
			);
		} catch (error) {
			return result(
				'limited',
				busyFromLastForeground(mutable.lastForeground, lastBusy),
				error instanceof Error &&
					error.message === 'foreground observation timeout'
					? 'timeout'
					: 'failed',
			);
		} finally {
			if (timer !== undefined) globalThis.clearTimeout(timer);
			signal?.removeEventListener('abort', onOuterAbort);
		}
	}

	/** Observe every running session in one project. Sibling projects are excluded. */
	async observeProjectForegroundProcesses(
		projectId: string,
		authorization?: TerminalAuthorization,
		timeoutMs = TERMINAL_CLOSE_OBSERVATION_TIMEOUT_MS,
		signal?: AbortSignal,
	): Promise<readonly TerminalForegroundObservation[]> {
		assertId(projectId, 'projectId');
		const sessions = [...this.sessionsById.values()].filter(
			(session) =>
				session.status === 'running' &&
				session.identity.projectId === projectId,
		);
		return Object.freeze(
			await Promise.all(
				sessions.map((session) =>
					this.observeForegroundProcess(
						session.identity,
						authorization === undefined
							? undefined
							: { ...authorization, sessionId: undefined },
						timeoutMs,
						signal,
					),
				),
			),
		);
	}

	/**
	 * Bind a live session to the project its panel was moved to.
	 *
	 * The identity under the old project is retired and a new one takes its
	 * place for the same PTY, output, and position. Every subscription made
	 * under the retired identity ends; holders subscribe again under the new
	 * one. Returns the retired identity, or `undefined` when this service holds
	 * no such session or it already belongs to that project.
	 */
	rehomeSession(
		sessionId: string,
		targetProjectId: string,
	): TerminalIdentity | undefined {
		assertId(sessionId, 'sessionId');
		assertId(targetProjectId, 'projectId');
		const mutable = this.sessionsById.get(sessionId);
		if (mutable === undefined) return undefined;
		const retired = mutable.identity;
		if (retired.projectId === targetProjectId) return undefined;
		const identity = Object.freeze({ ...retired, projectId: targetProjectId });
		for (const subscription of [...mutable.subscribers])
			subscription.close('service_shutdown');
		this.presentationCheckpoints?.rehomeSession(retired, identity);
		mutable.identity = identity;
		return retired;
	}

	getSession(
		session: string | TerminalIdentity,
	): TerminalSessionSnapshot | undefined {
		const sessionId = typeof session === 'string' ? session : session.sessionId;
		const value = this.sessionsById.get(sessionId);
		return value === undefined ? undefined : snapshotOf(value);
	}

	session(
		session: string | TerminalIdentity,
	): TerminalSessionSnapshot | undefined {
		return this.getSession(session);
	}

	listSessions(): readonly TerminalSessionSnapshot[] {
		return [...this.sessionsById.values()].map(snapshotOf);
	}
	sessions(): readonly TerminalSessionSnapshot[] {
		return this.listSessions();
	}

	/** Allocate a bounded identity before canonical launch resolution. The
	 * eventual createResolvedSession call still performs the authoritative
	 * duplicate/session-limit checks immediately before spawn. */
	allocateIdentity(
		projectId: string,
		requestedSessionId?: string,
	): TerminalIdentity {
		assertId(projectId, 'projectId');
		const sessionId = requestedSessionId ?? this.nextSessionId(projectId);
		assertId(sessionId, 'sessionId');
		return Object.freeze({ serverId: this.serverId, projectId, sessionId });
	}

	async currentCwd(
		session: string | TerminalIdentity,
		authorization?: TerminalAuthorization,
		timeoutMs = 5_000,
	): Promise<import('./types.js').TerminalCurrentCwd> {
		const mutable = this.requireSession(session);
		this.authorize(mutable, authorization, 'read');
		if (mutable.process?.getCwd === undefined) {
			return {
				cwd: mutable.cwd,
				source: 'spawn',
				observationError: 'unavailable',
			};
		}
		try {
			const controller = new AbortController();
			let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
			const observed = await Promise.race([
				Promise.resolve(mutable.process.getCwd(controller.signal)).finally(
					() => {
						if (timer !== undefined) globalThis.clearTimeout(timer);
					},
				),
				new Promise<never>((_resolve, reject) => {
					timer = globalThis.setTimeout(() => {
						reject(new Error('cwd observation timeout'));
						controller.abort(new Error('cwd observation timeout'));
					}, timeoutMs);
				}),
			]);
			return typeof observed === 'string' &&
				observed.length > 0 &&
				observed.length <= 4_096
				? { cwd: observed, source: 'observed' }
				: { cwd: mutable.cwd, source: 'spawn', observationError: 'failed' };
		} catch (error) {
			return {
				cwd: mutable.cwd,
				source: 'spawn',
				observationError:
					error instanceof Error && error.message === 'cwd observation timeout'
						? 'timeout'
						: 'failed',
			};
		}
	}

	/**
	 * @internal Low-level unresolved spawn retained for TerminalService unit tests
	 * and explicitly opted-in legacy test compositions. Production hosts and
	 * protocol routes must resolve a TerminalResolvedLaunch and call
	 * createResolvedSession instead.
	 */
	async createSession(
		options: TerminalCreateOptions,
		beforeSpawn?: BeforeTerminalSpawn,
	): Promise<TerminalSessionHandle> {
		if (this.stopping)
			throw new TerminalServiceError(
				'service_shutdown',
				'terminal service is shutting down',
			);
		if (options.serverId !== undefined && options.serverId !== this.serverId)
			throw new TerminalServiceError(
				'forbidden',
				'terminal belongs to another server',
				{ serverId: this.serverId, actual: options.serverId },
			);
		assertId(options.projectId, 'projectId');
		const sessionId =
			options.sessionId ?? this.nextSessionId(options.projectId);
		assertId(sessionId, 'sessionId');
		if (this.sessionIdInUse(sessionId))
			throw new TerminalServiceError(
				'session_exists',
				'terminal session already exists',
				{ sessionId },
			);
		if (this.occupiedSessionCount() >= this.limits.maxSessions)
			throw new TerminalServiceError(
				'session_limit',
				'terminal session limit reached',
				{ max: this.limits.maxSessions },
			);
		const dimensions = validateDimensions(
			{ cols: options.cols, rows: options.rows },
			this.limits,
		);
		const createdAt = options.createdAt ?? this.now();
		if (!Number.isSafeInteger(createdAt) || createdAt < 0)
			throw new TypeError('createdAt must be a non-negative safe integer');
		const identity: TerminalIdentity = Object.freeze({
			serverId: this.serverId,
			projectId: options.projectId,
			sessionId,
		});
		const defaultShellOptions =
			options.shellPath === undefined
				? (this.resolveDefaultShell?.() ?? { shellPath: defaultShell() })
				: undefined;
		const shellPath = options.shellPath ?? defaultShellOptions?.shellPath;
		if (typeof shellPath !== 'string' || shellPath.trim().length === 0)
			throw new TypeError('default shell path is invalid');
		const lifecycleEnvironment =
			this.sessionLifecycle?.prepareTerminalSession(identity);
		const cwd = options.cwd ?? '.';
		const mutable: MutableSession = {
			identity,
			cwd,
			createdAt,
			dimensions: { ...dimensions },
			resizeTarget: { ...dimensions },
			resizePending: 0,
			pathQuoting: terminalPathQuotingForShell(
				shellPath,
				options.args ?? defaultShellOptions?.args ?? [],
			),
			replay: this.createReplay(),
			subscribers: new Set(),
			inactivityWaiters: new Set(),
			checkpointPendingBytes: 0,
			checkpointPaused: false,
			checkpointDraining: false,
			checkpointQueue: [],
			checkpointDrainWaiters: new Set(),
			status: 'running',
			outputPosition: 0,
			replayFrom: 0,
		};
		this.sessionsById.set(sessionId, mutable);
		this.startPresentationCheckpoint(mutable);
		const spawnOptions: PtySpawnOptions = {
			projectId: identity.projectId,
			sessionId,
			shellPath,
			shell: shellPath,
			args: shellLaunchArgs(
				shellPath,
				options.args ?? defaultShellOptions?.args ?? [],
				process.platform,
			),
			cwd,
			...(this.defaultEnvironment === undefined &&
			options.env === undefined &&
			lifecycleEnvironment === undefined
				? {}
				: {
						env: {
							...(this.defaultEnvironment ?? {}),
							...(options.env ?? {}),
							...(lifecycleEnvironment ?? {}),
						},
					}),
			...(options.name === undefined ? {} : { name: options.name }),
			...dimensions,
		};
		const release = this.reserveSpawn(sessionId);
		let shutDownWhileStarting = false;
		try {
			beforeSpawn?.({ identity, cwd, shellPath, ...dimensions });
			const process = await spawn(this.ptyFactory, spawnOptions);
			if (this.stopping || mutable.status !== 'running') {
				// Shutdown or a close ended this session while its process was
				// starting. Nothing will supervise the process, so end it now.
				await endLandedProcess(process);
				shutDownWhileStarting = this.stopping;
			} else {
				mutable.process = process;
				if (
					typeof process.pid === 'number' &&
					Number.isSafeInteger(process.pid) &&
					process.pid > 0
				) {
					mutable.pid = process.pid;
					recordStreamDiagnostic('pty', 'shell_started', {
						projectId: identity.projectId,
						sessionId: identity.sessionId,
						pid: process.pid,
					});
					try {
						this.sessionLifecycle?.terminalStarted?.(identity, process.pid);
					} catch {
						/* observers cannot fail PTY creation */
					}
				}
				this.attachProcess(mutable, process);
			}
		} catch (error) {
			if (this.stopping) {
				shutDownWhileStarting = true;
			} else {
				const message =
					error instanceof Error ? error.message : 'PTY spawn failed';
				this.finish(
					mutable,
					{ exitCode: 1, signal: null },
					'spawn_error',
					this.now(),
					message,
				);
			}
		} finally {
			release();
		}
		if (shutDownWhileStarting) {
			// An ending shutdown already finished this session. A detaching one
			// let it go without ending it, so what was prepared for it goes now.
			if (mutable.status === 'running') {
				try {
					this.sessionLifecycle?.terminalExited(identity, { exitCode: 1 });
				} catch {
					/* lifecycle cleanup cannot replace the shutdown error */
				}
				this.notifyReleased(identity);
			}
			throw shutdownError(identity);
		}
		return new TerminalSessionHandle(this, mutable);
	}

	/** Spawn an already-resolved immutable launch snapshot. This is the only
	 * creation entry point used by production protocol and host composition;
	 * shell/profile/cwd policy deliberately lives in TerminalLaunchResolver. */
	async createResolvedSession(
		launch: TerminalResolvedLaunch,
		beforeSpawn?: BeforeTerminalSpawn,
	): Promise<TerminalSessionHandle> {
		if (this.stopping)
			throw new TerminalServiceError(
				'service_shutdown',
				'terminal service is shutting down',
			);
		if (launch.identity.serverId !== this.serverId)
			throw new TerminalServiceError(
				'forbidden',
				'terminal belongs to another server',
			);
		assertId(launch.identity.projectId, 'projectId');
		assertId(launch.identity.sessionId, 'sessionId');
		if (this.sessionIdInUse(launch.identity.sessionId))
			throw new TerminalServiceError(
				'session_exists',
				'terminal session already exists',
				{ sessionId: launch.identity.sessionId },
			);
		if (this.occupiedSessionCount() >= this.limits.maxSessions)
			throw new TerminalServiceError(
				'session_limit',
				'terminal session limit reached',
				{ max: this.limits.maxSessions },
			);
		const dimensions = validateDimensions(launch, this.limits);
		if (!Number.isSafeInteger(launch.createdAt) || launch.createdAt < 0)
			throw new TypeError('createdAt must be a non-negative safe integer');
		if (
			typeof launch.shellPath !== 'string' ||
			launch.shellPath.trim().length === 0
		)
			throw new TypeError('resolved shell path is invalid');
		if (typeof launch.cwd !== 'string' || launch.cwd.length === 0)
			throw new TypeError('resolved terminal cwd is invalid');
		const identity = Object.freeze({ ...launch.identity });
		// ADR-0190: classified from what is spawned, so every creation route,
		// including a rewritten automation launch, reports its own shell.
		const pathQuoting = terminalPathQuotingForShell(
			launch.shellPath,
			launch.args,
		);
		const lifecycleEnvironment =
			this.sessionLifecycle?.prepareTerminalSession(identity);
		const mutable: MutableSession = {
			identity,
			cwd: launch.cwd,
			createdAt: launch.createdAt,
			dimensions: { ...dimensions },
			resizeTarget: { ...dimensions },
			resizePending: 0,
			launch: Object.freeze({
				profileId: launch.profile.id,
				profileRevision: launch.profile.revision,
				profileName: launch.profile.name,
				targetSummary: launch.profile.targetSummary,
				...(launch.profile.icon === undefined
					? {}
					: { icon: launch.profile.icon }),
				...(launch.profile.color === undefined
					? {}
					: { color: launch.profile.color }),
				workspaceRevision: launch.workspaceRevision,
				settingsRevision: launch.settingsRevision,
				pathQuoting,
			}),
			pathQuoting,
			replay: this.createReplay(),
			subscribers: new Set(),
			inactivityWaiters: new Set(),
			checkpointPendingBytes: 0,
			checkpointPaused: false,
			checkpointDraining: false,
			checkpointQueue: [],
			checkpointDrainWaiters: new Set(),
			status: 'running',
			outputPosition: 0,
			replayFrom: 0,
		};
		const spawnOptions: PtySpawnOptions = {
			projectId: launch.identity.projectId,
			sessionId: launch.identity.sessionId,
			shellPath: launch.shellPath,
			shell: launch.shellPath,
			args: shellLaunchArgs(launch.shellPath, launch.args, process.platform),
			cwd: launch.cwd,
			env: { ...launch.env, ...(lifecycleEnvironment ?? {}) },
			...dimensions,
		};
		// The place is held from here until the process has been attached or
		// ended, so overlapping creates and shutdown both see it (#735).
		const release = this.reserveSpawn(identity.sessionId);
		let landedAfterShutdown = false;
		try {
			beforeSpawn?.(launch);
			const process = await spawn(this.ptyFactory, spawnOptions);
			mutable.process = process;
			if (this.stopping) {
				// Shutdown began while the process was starting and could not see
				// it. Roll it back below rather than leave a PTY nothing will end.
				landedAfterShutdown = true;
				throw new Error('terminal service shut down during spawn');
			}
			if (
				typeof process.pid === 'number' &&
				Number.isSafeInteger(process.pid) &&
				process.pid > 0
			) {
				mutable.pid = process.pid;
				recordStreamDiagnostic('pty', 'shell_started', {
					projectId: identity.projectId,
					sessionId: identity.sessionId,
					pid: process.pid,
				});
				try {
					this.sessionLifecycle?.terminalStarted?.(identity, process.pid);
				} catch {
					/* observers cannot fail PTY creation */
				}
			}
			this.sessionsById.set(identity.sessionId, mutable);
			this.startPresentationCheckpoint(mutable);
			this.attachProcess(mutable, process);
			return new TerminalSessionHandle(this, mutable);
		} catch (error) {
			// Development diagnostics are intentionally bounded to the same causal
			// breadcrumb exposed to protocol clients. This makes an otherwise opaque
			// remote PTY creation failure actionable without printing provider output.
			if (!landedAfterShutdown)
				console.error(
					'[terminay-terminal-spawn]',
					boundedSpawnFailureReason(error),
				);
			this.sessionsById.delete(identity.sessionId);
			const process = mutable.process;
			if (process !== undefined) {
				try {
					await process.kill();
				} catch {
					/* best-effort rollback */
				}
				try {
					await process.dispose?.();
				} catch {
					/* best-effort rollback */
				}
			}
			try {
				this.sessionLifecycle?.terminalExited(identity, { exitCode: 1 });
			} catch {
				/* lifecycle cleanup cannot replace the bounded spawn error */
			}
			// What was prepared for the session is let go with it.
			this.notifyReleased(identity);
			if (landedAfterShutdown) throw shutdownError(identity);
			throw new TerminalServiceError(
				'spawn_failed',
				'The terminal process could not be started.',
				{
					serverId: identity.serverId,
					projectId: identity.projectId,
					sessionId: identity.sessionId,
					// The renderer keeps the user-facing message generic, but the bounded
					// provider failure is essential to distinguish an SSH transport
					// failure from an invalid extension response in diagnostics/protocol
					// clients. Do not retain a stack or unbounded provider output here.
					reason: boundedSpawnFailureReason(error),
				},
				{ cause: error },
			);
		} finally {
			release();
		}
	}

	/**
	 * Take over a process that a session holder kept running across a server
	 * restart. Nothing is spawned and nothing is written to the shell. The
	 * process delivers its retained output first, which rebuilds this server's
	 * replay ring and presentation checkpoint from `outputPosition` onwards.
	 */
	adoptSession(options: TerminalAdoptOptions): TerminalSessionHandle {
		if (this.stopping)
			throw new TerminalServiceError(
				'service_shutdown',
				'terminal service is shutting down',
			);
		const identity = Object.freeze({ ...options.identity });
		if (identity.serverId !== this.serverId)
			throw new TerminalServiceError(
				'forbidden',
				'terminal belongs to another server',
			);
		assertId(identity.projectId, 'projectId');
		assertId(identity.sessionId, 'sessionId');
		if (this.sessionIdInUse(identity.sessionId))
			throw new TerminalServiceError(
				'session_exists',
				'terminal session already exists',
				{ sessionId: identity.sessionId },
			);
		if (this.occupiedSessionCount() >= this.limits.maxSessions)
			throw new TerminalServiceError(
				'session_limit',
				'terminal session limit reached',
				{ max: this.limits.maxSessions },
			);
		const dimensions = validateDimensions(options, this.limits);
		validatePosition(options.outputPosition);
		if (!Number.isSafeInteger(options.createdAt) || options.createdAt < 0)
			throw new TypeError('createdAt must be a non-negative safe integer');
		// Re-register the session with its lifecycle observers. The environment
		// this returns was given to the shell when it was spawned and is not
		// applied again.
		try {
			this.sessionLifecycle?.prepareTerminalSession(identity);
		} catch {
			/* observers cannot fail an adoption */
		}
		const mutable: MutableSession = {
			identity,
			cwd: options.cwd,
			createdAt: options.createdAt,
			dimensions: { ...dimensions },
			resizeTarget: { ...dimensions },
			resizePending: 0,
			...(options.launch === undefined ? {} : { launch: options.launch }),
			...withPathQuoting(options.pathQuoting ?? options.launch?.pathQuoting),
			replay: this.createReplay(),
			subscribers: new Set(),
			inactivityWaiters: new Set(),
			checkpointPendingBytes: 0,
			checkpointPaused: false,
			checkpointDraining: false,
			checkpointQueue: [],
			checkpointDrainWaiters: new Set(),
			status: 'running',
			outputPosition: options.outputPosition,
			replayFrom: options.outputPosition,
			process: options.process,
			...(options.degraded === undefined ? {} : { degraded: options.degraded }),
		};
		const pid = options.process.pid;
		if (typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0) {
			mutable.pid = pid;
			recordStreamDiagnostic('pty', 'shell_adopted', {
				projectId: identity.projectId,
				sessionId: identity.sessionId,
				pid,
			});
			try {
				this.sessionLifecycle?.terminalStarted?.(identity, pid);
			} catch {
				/* observers cannot fail an adoption */
			}
		}
		this.sessionsById.set(identity.sessionId, mutable);
		if (
			options.presentationRecovery !== undefined &&
			this.presentationCheckpoints !== undefined
		) {
			this.presentationCheckpoints.restoreSession(
				identity,
				options.presentationRecovery,
			);
			mutable.presentationSeedThrough =
				options.presentationRecovery.headPosition;
		} else {
			this.startPresentationCheckpoint(mutable);
			if (options.presentationError !== undefined)
				this.presentationCheckpoints?.invalidateSession(identity);
		}
		// The holder delivers what it retained as soon as a listener attaches
		// (SessionHolderClient.attach), so that output is marked retained.
		mutable.deliveringRetained = true;
		try {
			this.attachProcess(mutable, options.process);
		} finally {
			mutable.deliveringRetained = false;
		}
		// The process has just delivered everything the holder retained. Until
		// the checkpoint authority has taken it all in, no checkpoint shows the
		// screen the session was left on.
		if (
			mutable.status === 'running' &&
			(mutable.checkpointDraining || mutable.checkpointQueue.length !== 0)
		) {
			let finish = (): void => undefined;
			const done = new Promise<void>((resolve) => {
				finish = resolve;
			});
			mutable.adoptionReplay = {
				through: mutable.outputPosition,
				done,
				finish,
			};
		}
		return new TerminalSessionHandle(this, mutable);
	}

	/**
	 * Register a session that ended while no server was attached, seeded with
	 * the output it ended with. It is presented exactly like a terminal that
	 * exited under this server: subscribers get its retained output and then its
	 * exit. Nothing is published to observers, because nothing happened now.
	 */
	restoreEndedSession(
		options: TerminalRestoreEndedOptions,
	): TerminalSessionHandle {
		const identity = Object.freeze({ ...options.identity });
		if (identity.serverId !== this.serverId)
			throw new TerminalServiceError(
				'forbidden',
				'terminal belongs to another server',
			);
		assertId(identity.projectId, 'projectId');
		assertId(identity.sessionId, 'sessionId');
		if (this.sessionIdInUse(identity.sessionId))
			throw new TerminalServiceError(
				'session_exists',
				'terminal session already exists',
				{ sessionId: identity.sessionId },
			);
		const dimensions = validateDimensions(options, this.limits);
		validatePosition(options.outputPosition);
		const replay = this.createReplay();
		let position = options.outputPosition;
		// Keep only what this server would have retained had it been watching.
		const retained = options.bytes.subarray(
			Math.max(0, options.bytes.byteLength - this.limits.maxReplayBytes),
		);
		position += options.bytes.byteLength - retained.byteLength;
		const replayFrom = position;
		for (
			let offset = 0;
			offset < retained.byteLength;
			offset += this.limits.maxOutputChunkBytes
		) {
			const bytes = copyBytes(
				retained.subarray(offset, offset + this.limits.maxOutputChunkBytes),
			);
			const nextPosition = checkedPositionAdd(position, bytes.byteLength);
			replay.push({ position, nextPosition, bytes });
			position = nextPosition;
		}
		const interrupted = options.status === 'interrupted';
		const mutable: MutableSession = {
			identity,
			cwd: options.cwd,
			createdAt: options.createdAt,
			dimensions: { ...dimensions },
			resizeTarget: { ...dimensions },
			resizePending: 0,
			...(options.launch === undefined ? {} : { launch: options.launch }),
			...withPathQuoting(options.launch?.pathQuoting),
			replay,
			subscribers: new Set(),
			inactivityWaiters: new Set(),
			checkpointPendingBytes: 0,
			checkpointPaused: false,
			checkpointDraining: false,
			checkpointQueue: [],
			checkpointDrainWaiters: new Set(),
			status: options.status,
			outputPosition: position,
			replayFrom,
			exit: Object.freeze({
				...normalizeExit({
					exitCode: options.exitCode ?? (interrupted ? 130 : 1),
					signal: options.signal ?? null,
				}),
				reason: interrupted ? 'interrupted' : 'exit',
				at: options.endedAt,
			}),
		};
		this.sessionsById.set(identity.sessionId, mutable);
		return new TerminalSessionHandle(this, mutable);
	}

	/** @internal Alias for the unresolved test-only creation seam. */
	create(options: TerminalCreateOptions): Promise<TerminalSessionHandle> {
		return this.createSession(options);
	}

	subscribe(
		session: string | TerminalIdentity,
		options: TerminalSubscriptionOptions = {},
	): TerminalSubscription {
		const mutable = this.requireSession(session);
		this.authorize(mutable, options.authorization, 'read');
		if (mutable.subscribers.size >= this.limits.maxSubscribersPerSession)
			throw new TerminalServiceError(
				'subscriber_limit',
				'terminal subscriber limit reached',
				{ max: this.limits.maxSubscribersPerSession },
			);
		const from = options.fromPosition ?? 0;
		validatePosition(from);
		if (from > mutable.outputPosition)
			throw new TerminalServiceError(
				'invalid_position',
				'subscription position is ahead of terminal output',
				{ expected: mutable.outputPosition, actual: from },
			);
		if (from < mutable.replayFrom)
			throw new TerminalServiceError(
				'replay_gap',
				'requested terminal output is no longer retained',
				{
					fromPosition: from,
					replayFrom: mutable.replayFrom,
					outputPosition: mutable.outputPosition,
				},
			);
		const initial: TerminalEvent[] = [];
		for (const chunk of mutable.replay) {
			if (chunk.nextPosition <= from) continue;
			initial.push(
				outputEvent(mutable, chunk, Math.max(from, chunk.position), true),
			);
		}
		if (mutable.exit !== undefined) initial.push(exitEvent(mutable));
		const subscription = new TerminalSubscription(
			this,
			mutable,
			this.nextSubscriptionId(mutable.identity.sessionId),
			options,
			initial,
			from,
			options.maxQueuedBytes ?? this.limits.maxQueuedOutputBytes,
		);
		// An oversized initial replay can close a pull subscription before it is
		// registered. Do not retain that closed object against the subscriber
		// limit or deliver future PTY events to it.
		if (!subscription.closed) mutable.subscribers.add(subscription);
		return subscription;
	}

	attach(
		session: string | TerminalIdentity,
		options: TerminalSubscriptionOptions = {},
	): TerminalSubscription {
		return this.subscribe(session, options);
	}

	/**
	 * Read an exact bounded slice of the server-owned replay ring. Unlike a
	 * subscription this deliberately permits a stale cursor: it reports the
	 * loss and resumes at replayFrom so cursor-based callers can recover in one
	 * round trip. Returned bytes are copied and are never decoded here.
	 */
	readRetainedOutput(
		session: string | TerminalIdentity,
		options: TerminalRetainedOutputReadOptions,
	): TerminalRetainedOutputRead {
		const mutable = this.requireSession(session);
		this.authorize(mutable, options.authorization, 'read');
		const maxBytes = boundedReadBytes(
			options.maxBytes,
			this.limits.maxReplayBytes,
		);
		const requestedFromPosition = options.fromPosition ?? mutable.replayFrom;
		validatePosition(requestedFromPosition);
		if (requestedFromPosition > mutable.outputPosition) {
			throw new TerminalServiceError(
				'invalid_position',
				'requested terminal output is ahead of the stream',
				{
					expected: mutable.outputPosition,
					actual: requestedFromPosition,
				},
			);
		}
		const historyLost = requestedFromPosition < mutable.replayFrom;
		const fromPosition = historyLost
			? mutable.replayFrom
			: requestedFromPosition;
		const bytes = readReplayBytes(mutable.replay, fromPosition, maxBytes);
		const nextPosition = checkedPositionAdd(fromPosition, bytes.byteLength);
		return Object.freeze({
			...mutable.identity,
			requestedFromPosition,
			fromPosition,
			nextPosition,
			replayFrom: mutable.replayFrom,
			outputPosition: mutable.outputPosition,
			historyLost,
			droppedBytes: historyLost
				? mutable.replayFrom - requestedFromPosition
				: 0,
			hasMore: nextPosition < mutable.outputPosition,
			bytes,
		});
	}

	/**
	 * Let the checkpoint authority catch up with the PTY.
	 *
	 * Output reaches that authority through a bounded drain, so under sustained
	 * load it trails the live head by up to the pause threshold. A checkpoint
	 * prepared without waiting is that far out of date, which makes every
	 * "fresh" presentation hydrate a stale screen and then need a gap to reach
	 * live. Callers that are about to pin a checkpoint wait for this first.
	 */
	settlePresentation(
		session: string | TerminalIdentity,
		deadlineMs?: number,
	): Promise<void> {
		const waitMs = deadlineMs ?? CHECKPOINT_SETTLE_DEADLINE_MS;
		if (this.presentationCheckpoints === undefined) return Promise.resolve();
		const sessionId = typeof session === 'string' ? session : session.sessionId;
		const mutable =
			typeof sessionId === 'string'
				? this.sessionsById.get(sessionId)
				: undefined;
		if (mutable === undefined) return Promise.resolve();
		// A terminal that never falls silent must not be able to stall an attach.
		// Waiting is an optimisation that removes the common hydration gap; when
		// it cannot be had in time, the caller still has a bounded skip.
		const replay = mutable.adoptionReplay;
		if (replay !== undefined && deadlineMs === undefined)
			return new Promise<void>((resolve) => {
				const timer = this.presentationSettleTimer.setTimeout(
					resolve,
					ADOPTION_SETTLE_DEADLINE_MS,
				);
				void replay.done.then(() => {
					this.presentationSettleTimer.clearTimeout(timer);
					resolve();
				});
			}).then(() => this.settlePresentation(mutable.identity, waitMs));
		return new Promise((resolve) => {
			let done = false;
			const finish = (): void => {
				if (done) return;
				done = true;
				resolve();
			};
			const timer = this.presentationSettleTimer.setTimeout(finish, waitMs);
			void this.waitForPresentationDrain(mutable).then(() => {
				this.presentationSettleTimer.clearTimeout(timer);
				finish();
			});
		});
	}

	/** Read a bounded text or ANSI snapshot from the canonical presentation emulator. */
	readPresentation(
		session: string | TerminalIdentity,
		options: TerminalPresentationReadOptions,
	): Promise<TerminalPresentationRead> {
		const mutable = this.requireSession(session);
		this.authorize(mutable, options.authorization, 'read');
		if (this.presentationCheckpoints === undefined) {
			throw new TerminalServiceError(
				'presentation_unavailable',
				'canonical terminal presentation is unavailable',
			);
		}
		return this.waitForPresentationDrain(mutable).then(() =>
			this.presentationCheckpoints!.readPresentation(mutable.identity, options),
		);
	}

	/**
	 * Whether the foreground program has enabled bracketed paste. Unknown state
	 * reads as off: plain input works everywhere, while markers a program never
	 * asked for arrive as literal text.
	 */
	async bracketedPasteMode(
		session: string | TerminalIdentity,
		authorization?: TerminalAuthorization,
	): Promise<boolean> {
		const mutable = this.requireSession(session);
		this.authorize(mutable, authorization, 'read');
		if (this.presentationCheckpoints === undefined) return false;
		await this.settlePresentation(mutable.identity);
		try {
			return await this.presentationCheckpoints.bracketedPasteMode(
				mutable.identity,
			);
		} catch {
			return false;
		}
	}

	async input(
		session: string | TerminalIdentity,
		data: Uint8Array | string,
		authorization?: TerminalAuthorization,
	): Promise<void> {
		const mutable = this.requireLiveSession(session);
		this.authorize(mutable, authorization, 'write');
		const bytes = toBytes(data);
		if (bytes.byteLength > this.limits.maxInputBytes)
			throw new TerminalServiceError(
				'input_too_large',
				'terminal input exceeds the configured limit',
				{ max: this.limits.maxInputBytes, actual: bytes.byteLength },
			);
		if (mutable.process === undefined)
			throw new TerminalServiceError(
				'session_exited',
				'terminal process is unavailable',
			);
		if (bytes.byteLength > 0)
			for (const listener of this.inputWriteListeners) {
				try {
					listener({ ...mutable.identity }, copyBytes(bytes));
				} catch {
					// Observers cannot reject input the service has authorized.
				}
			}
		await mutable.process.write(copyBytes(bytes));
		if (bytes.byteLength > 0) {
			for (const listener of this.inputListeners) {
				try {
					listener({ ...mutable.identity }, copyBytes(bytes));
				} catch {
					// Observers cannot retroactively reject accepted PTY input.
				}
			}
			try {
				this.sessionLifecycle?.terminalInput?.(mutable.identity);
			} catch {
				// Observers cannot retroactively reject input already accepted by the PTY.
			}
		}
	}

	write(
		session: string | TerminalIdentity,
		data: Uint8Array | string,
		authorization?: TerminalAuthorization,
	): Promise<void> {
		return this.input(session, data, authorization);
	}

	/**
	 * Server-internal: answer a terminal query a program sent, as a terminal
	 * emulator does. Not part of the application protocol. The reply is not
	 * user input, so input listeners and the session lifecycle are not told.
	 * A session without a live process is skipped silently.
	 */
	async answerTerminalQuery(
		identity: TerminalIdentity,
		reply: Uint8Array,
	): Promise<void> {
		const mutable = this.sessionsById.get(identity.sessionId);
		if (mutable === undefined || mutable.status !== 'running') return;
		this.assertIdentity(mutable, identity);
		if (
			mutable.process === undefined ||
			reply.byteLength === 0 ||
			reply.byteLength > this.limits.maxInputBytes
		)
			return;
		await mutable.process.write(copyBytes(reply));
	}

	/**
	 * Resolve after a session has produced no non-empty PTY output for the
	 * requested period and nothing holds it open. Input, resize, focus, and
	 * client attachment do not count as activity. Terminal exit resolves
	 * outstanding waits immediately.
	 */
	waitForInactivity(
		session: string | TerminalIdentity,
		durationMs: number,
		options: TerminalInactivityOptions = {},
	): Promise<void> {
		const mutable = this.requireLiveSession(session);
		this.authorize(mutable, options.authorization, 'read');
		if (!Number.isFinite(durationMs) || durationMs < 0) {
			return Promise.reject(
				new RangeError('durationMs must be a finite non-negative number'),
			);
		}
		if (options.signal?.aborted === true)
			return Promise.reject(abortReason(options.signal));
		if (durationMs === 0) return Promise.resolve();

		return new Promise<void>((resolve, reject) => {
			const signal = options.signal;
			const waiter: InactivityWaiter = {
				durationMs,
				signal,
				resolve,
				reject,
				timer: undefined,
				settled: false,
			};
			if (signal !== undefined) {
				waiter.abortListener = () =>
					this.rejectInactivityWaiter(mutable, waiter, abortReason(signal));
				signal.addEventListener('abort', waiter.abortListener, { once: true });
			}
			mutable.inactivityWaiters.add(waiter);
			try {
				this.armInactivityWaiter(mutable, waiter);
			} catch (error) {
				this.rejectInactivityWaiter(mutable, waiter, error);
			}
		});
	}

	async resize(
		session: string | TerminalIdentity,
		dimensions: TerminalDimensions,
		authorization?: TerminalAuthorization,
	): Promise<void> {
		const mutable = this.requireLiveSession(session);
		this.authorize(mutable, authorization, 'write');
		const next = validateDimensions(dimensions, this.limits);
		if (mutable.process === undefined)
			throw new TerminalServiceError(
				'session_exited',
				'terminal process is unavailable',
			);
		// A POSIX kernel drops a same-size TIOCSWINSZ, but Windows ConPTY repaints
		// the whole screen for it. Focus and controller claims re-send the current
		// size, so that repaint would read as raw-output activity. Compare against
		// the latest requested size, not the last one the PTY has finished
		// applying: the PTY call may still be in flight, and a request that
		// reverses it must still be delivered.
		if (
			next.cols === mutable.resizeTarget.cols &&
			next.rows === mutable.resizeTarget.rows
		)
			return;
		mutable.resizeTarget = { ...next };
		mutable.resizePending += 1;
		// Heard before the PTY is resized: the redraw that answers the resize
		// can arrive before this call returns, and must already be known as one.
		for (const listener of this.resizeListeners) {
			try {
				listener({ ...mutable.identity }, { ...next });
			} catch {
				// An observer cannot interfere with the PTY.
			}
		}
		try {
			await mutable.process.resize(next);
			mutable.dimensions.cols = next.cols;
			mutable.dimensions.rows = next.rows;
			this.observePresentationResize(mutable, next);
		} finally {
			// Once nothing is in flight, the target is whatever the PTY last
			// applied, so a rejected or overtaken resize cannot be mistaken for
			// the current size by the next same-size check.
			mutable.resizePending -= 1;
			if (mutable.resizePending === 0)
				mutable.resizeTarget = { ...mutable.dimensions };
		}
	}

	async kill(
		session: string | TerminalIdentity,
		authorization?: TerminalAuthorization,
		signal?: number | string,
	): Promise<void> {
		let mutable: MutableSession;
		try {
			mutable = this.requireSession(session);
		} catch (error) {
			if (
				error instanceof TerminalServiceError &&
				error.code === 'session_not_found'
			)
				return;
			throw error;
		}
		this.authorize(mutable, authorization, 'write');
		if (mutable.status !== 'running') return;
		mutable.pendingExitReason = 'killed';
		if (mutable.process === undefined) {
			this.finish(mutable, { exitCode: 0, signal: null }, 'killed', this.now());
			return;
		}
		try {
			await mutable.process.kill(signal);
		} catch (error) {
			mutable.pendingExitReason = undefined;
			throw error;
		}
	}

	terminate(
		session: string | TerminalIdentity,
		authorization?: TerminalAuthorization,
		signal?: number | string,
	): Promise<void> {
		return this.kill(session, authorization, signal);
	}

	async interrupt(
		session: string | TerminalIdentity,
		authorization?: TerminalAuthorization,
		at = this.now(),
	): Promise<void> {
		const mutable = this.requireLiveSession(session);
		this.authorize(mutable, authorization, 'write');
		mutable.pendingExitReason = 'interrupted';
		try {
			await mutable.process?.kill('SIGTERM');
		} finally {
			this.finish(mutable, { exitCode: 130, signal: 15 }, 'interrupted', at);
		}
	}

	/**
	 * End all live sessions once.  Client disconnects never call this method;
	 * only explicit lifecycle/shutdown code should do so.
	 */
	async shutdown(
		options: TerminalShutdownOptions = {},
	): Promise<readonly TerminalExitEvent[]> {
		if (this.stopping && this.sessionsById.size === 0) return [];
		this.stopping = true;
		this.inactivityHoldUnsubscribe?.();
		this.inactivityHoldUnsubscribe = undefined;
		if (options.detach === true) {
			this.detachAll();
			return [];
		}
		const reason = options.reason ?? 'shutdown';
		const at = options.at ?? this.now();
		const before = new Set(
			[...this.sessionsById.values()].filter(
				(session) => session.status === 'running',
			),
		);
		// Processes still starting end themselves when they land, because
		// `stopping` is set. Wait briefly, alongside ending the running ones, so
		// that one landing now is ended before the host goes away.
		const landed = this.waitForSpawns(
			options.spawnWaitMs ?? DEFAULT_SHUTDOWN_SPAWN_WAIT_MS,
		);
		await Promise.all([
			landed,
			...[...before].map(async (mutable) => {
				mutable.pendingExitReason = reason;
				try {
					await mutable.process?.kill(options.signal ?? 'SIGTERM');
				} catch {
					/* still publish one interruption for a process that cannot be reattached */
				}
				this.finish(
					mutable,
					{ exitCode: reason === 'shutdown' ? 143 : 130, signal: 15 },
					reason,
					at,
				);
			}),
		]);
		return [...before].flatMap((session) =>
			session.exit === undefined ? [] : [exitEvent(session)],
		);
	}

	/**
	 * Let go of every session without ending it. No signal is sent, no exit is
	 * recorded or published, and lifecycle observers are not told a terminal
	 * exited, because none did: a session holder still has the process and the
	 * next server will adopt it.
	 */
	private detachAll(): void {
		for (const mutable of this.sessionsById.values()) {
			for (const waiter of [...mutable.inactivityWaiters])
				this.resolveInactivityWaiter(mutable, waiter);
			mutable.dataUnsubscribe?.();
			mutable.exitUnsubscribe?.();
			mutable.foregroundProcessUnsubscribe?.();
			mutable.checkpointQueue.length = 0;
			mutable.checkpointPendingBytes = 0;
			for (const resolve of mutable.checkpointDrainWaiters) resolve();
			mutable.checkpointDrainWaiters.clear();
			this.finishAdoptionReplay(mutable);
			this.presentationCheckpoints?.closeSession(mutable.identity);
			for (const subscription of [...mutable.subscribers])
				subscription.close('service_shutdown');
			try {
				const disposeResult = mutable.process?.dispose?.();
				if (disposeResult !== undefined)
					void Promise.resolve(disposeResult).catch(() => undefined);
			} catch {
				/* disposal only stops this server observing the process */
			}
			mutable.process = undefined;
		}
		this.sessionsById.clear();
	}

	/** Mark live sessions interrupted when a server process is being replaced. */
	markInterrupted(at = this.now()): readonly TerminalExitEvent[] {
		const result: TerminalExitEvent[] = [];
		for (const mutable of this.sessionsById.values()) {
			if (mutable.status !== 'running') continue;
			mutable.pendingExitReason = 'interrupted';
			try {
				void mutable.process?.kill('SIGTERM');
			} catch {
				/* best effort */
			}
			this.finish(mutable, { exitCode: 130, signal: 15 }, 'interrupted', at);
			if (mutable.exit !== undefined) result.push(exitEvent(mutable));
		}
		return result;
	}

	interruptAll(at = this.now()): readonly TerminalExitEvent[] {
		return this.markInterrupted(at);
	}

	/** @internal */
	/** @internal Observable by design; see `deliver`. */
	reportListenerFault(
		subscription: TerminalSubscription,
		cause: unknown,
	): void {
		const detail = {
			sessionId: subscription.sessionId,
			position: subscription.position,
			message: cause instanceof Error ? cause.message : String(cause),
		};
		recordStreamDiagnostic('pty', 'listener_fault', detail);
		console.warn('[terminay-terminal] subscription listener fault', detail);
	}

	emitSubscriptionClosed(
		_subscription: TerminalSubscription,
		_reason: TerminalCloseReason,
	): void {
		// Kept as a hook point for a transport adapter; closure itself is local to
		// the subscription and intentionally does not affect PTY lifetime.
	}

	private attachProcess(mutable: MutableSession, process: PtyProcess): void {
		const onData: PtyDataListener = (value) => {
			try {
				this.appendOutput(mutable, toBytes(value));
			} catch {
				// Output cannot be rejected by a PTY.  If an adapter violates the
				// byte contract, terminate that session and expose a bounded error.
				this.finish(
					mutable,
					{ exitCode: 1, signal: null },
					'spawn_error',
					this.now(),
				);
			}
		};
		const onExit = (exit: PtyExit) => {
			const reason = mutable.pendingExitReason ?? 'exit';
			mutable.pendingExitReason = undefined;
			this.finish(mutable, normalizeExit(exit), reason, this.now());
		};
		const onForegroundProcess = (event: PtyForegroundProcess) => {
			if (mutable.status !== 'running') return;
			mutable.lastForeground = event;
			try {
				this.sessionLifecycle?.foregroundProcessChanged?.(
					mutable.identity,
					event,
				);
			} catch {
				// Lifecycle observers cannot change PTY supervision or output.
			}
		};
		mutable.dataUnsubscribe = normalizeUnsubscribe(process.onData(onData));
		mutable.exitUnsubscribe = normalizeUnsubscribe(process.onExit(onExit));
		if (process.onForegroundProcess !== undefined) {
			mutable.foregroundProcessUnsubscribe = normalizeUnsubscribe(
				process.onForegroundProcess(onForegroundProcess),
			);
		}
	}

	/** The replay evicts whole chunks, so a retained position is always a chunk
	 * boundary and never exceeds the bound. */
	private createReplay(): BoundedChunkQueue<ReplayChunk> {
		return new BoundedChunkQueue<ReplayChunk>(
			this.limits.maxReplayBytes,
			'within-bound',
		);
	}

	private appendOutput(mutable: MutableSession, bytes: Uint8Array): void {
		if (bytes.byteLength === 0 || mutable.status !== 'running') return;
		this.resetInactivityWaiters(mutable);
		// Split, rather than truncate, so every PTY byte is retained and every
		// stream frame remains bounded for WebRTC/local transports.
		for (
			let offset = 0;
			offset < bytes.byteLength;
			offset += this.limits.maxOutputChunkBytes
		) {
			const chunkBytes = copyBytes(
				bytes.slice(
					offset,
					Math.min(bytes.byteLength, offset + this.limits.maxOutputChunkBytes),
				),
			);
			const position = mutable.outputPosition;
			const nextPosition = checkedPositionAdd(position, chunkBytes.byteLength);
			const chunk: ReplayChunk = { position, nextPosition, bytes: chunkBytes };
			mutable.outputPosition = nextPosition;
			mutable.replay.push(chunk);
			mutable.replayFrom =
				mutable.replay.first?.position ?? mutable.outputPosition;
			const retained = mutable.deliveringRetained === true;
			const controller = this.queryReplyController;
			const replyAttachment = retained ? undefined : controller?.(mutable.identity);
			const event = outputEvent(mutable, chunk, position, false, retained, replyAttachment);
			// Raw history already represented by the host seed stays raw; it must
			// not reset the restored emulator by being interpreted twice.
			const seedThrough = mutable.presentationSeedThrough ?? 0;
			if (nextPosition > seedThrough) {
				const skip = Math.max(0, seedThrough - position);
				this.observePresentationOutput(
					mutable,
					position + skip,
					chunkBytes.subarray(skip),
					!retained && controller !== undefined && replyAttachment === undefined
						? mutable.process
						: undefined,
				);
			}
			this.emit(event);
			for (const subscription of [...mutable.subscribers])
				subscription.deliverEvent(event);
		}
	}

	/** Checkpoint supervision is intentionally observational. A bounded
	 * presentation failure cannot delay output, terminate a PTY, or disturb an
	 * already-attached display. */
	private startPresentationCheckpoint(mutable: MutableSession): void {
		try {
			this.presentationCheckpoints?.createSession(
				mutable.identity,
				mutable.dimensions,
				mutable.outputPosition,
			);
		} catch {
			// The checkpoint authority exposes its own precise fresh-display error.
		}
	}

	private observePresentationOutput(
		mutable: MutableSession,
		position: number,
		bytes: Uint8Array,
		replyProcess: PtyProcess | undefined,
	): void {
		if (this.presentationCheckpoints === undefined) return;
		mutable.checkpointQueue.push({ position, bytes, replyProcess });
		mutable.checkpointPendingBytes += bytes.byteLength;
		if (
			!mutable.checkpointPaused &&
			mutable.checkpointPendingBytes >= CHECKPOINT_PAUSE_BYTES &&
			mutable.process?.pause !== undefined &&
			mutable.process.resume !== undefined
		) {
			try {
				mutable.process.pause();
				mutable.checkpointPaused = true;
			} catch {
				// PTY exit wins over checkpoint backpressure.
			}
		}
		this.drainPresentationOutput(mutable);
	}

	/** Admit at most one output chunk to the checkpoint parser at a time. The
	 * service queue absorbs the remainder of a large PTY callback after pausing
	 * its source, so the authority's own bounded queue can never be flooded. */
	private drainPresentationOutput(mutable: MutableSession): void {
		if (mutable.checkpointDraining || mutable.status !== 'running') return;
		const chunk = mutable.checkpointQueue.shift();
		if (chunk === undefined) {
			this.resolvePresentationDrainWaiters(mutable);
			return;
		}
		mutable.checkpointDraining = true;
		let pending: Promise<void>;
		try {
			pending = this.presentationCheckpoints!.ingestOutput(
				mutable.identity,
				chunk.position,
				chunk.bytes,
				chunk.replyProcess === undefined ? undefined : (reply) => {
					// Parsing is asynchronous. A retired process must never answer
					// through a later process occupying the same terminal identity.
					if (mutable.process !== chunk.replyProcess ||
						this.sessionsById.get(mutable.identity.sessionId) !== mutable)
						return;
					void this.answerTerminalQuery(mutable.identity, toBytes(reply)).catch(() => {});
				},
			);
		} catch {
			pending = Promise.resolve();
		}
		void pending
			.catch(() => undefined)
			.finally(() => {
				mutable.checkpointDraining = false;
				if (
					mutable.adoptionReplay !== undefined &&
					chunk.position + chunk.bytes.byteLength >=
						mutable.adoptionReplay.through
				)
					this.finishAdoptionReplay(mutable);
				mutable.checkpointPendingBytes = Math.max(
					0,
					mutable.checkpointPendingBytes - chunk.bytes.byteLength,
				);
				if (
					mutable.checkpointPaused &&
					mutable.checkpointPendingBytes <= CHECKPOINT_RESUME_BYTES
				) {
					mutable.checkpointPaused = false;
					try {
						mutable.process?.resume?.();
					} catch {
						/* PTY exit wins. */
					}
				}
				this.drainPresentationOutput(mutable);
			});
	}

	private finishAdoptionReplay(mutable: MutableSession): void {
		const replay = mutable.adoptionReplay;
		mutable.adoptionReplay = undefined;
		replay?.finish();
	}

	private waitForPresentationDrain(mutable: MutableSession): Promise<void> {
		if (!mutable.checkpointDraining && mutable.checkpointQueue.length === 0)
			return Promise.resolve();
		return new Promise((resolve) =>
			mutable.checkpointDrainWaiters.add(resolve),
		);
	}

	private resolvePresentationDrainWaiters(mutable: MutableSession): void {
		if (mutable.checkpointDraining || mutable.checkpointQueue.length !== 0)
			return;
		for (const resolve of mutable.checkpointDrainWaiters) resolve();
		mutable.checkpointDrainWaiters.clear();
	}

	private observePresentationResize(
		mutable: MutableSession,
		dimensions: TerminalDimensions,
	): void {
		try {
			void this.presentationCheckpoints
				?.ingestResize(mutable.identity, dimensions)
				.catch(() => undefined);
		} catch {
			// A third-party checkpoint observer cannot interfere with the PTY.
		}
	}

	private finish(
		mutable: MutableSession,
		rawExit: PtyExit,
		reason: TerminalExitReason,
		at: number,
		_spawnMessage?: string,
	): void {
		if (mutable.exit !== undefined) return;
		const metadata: TerminalExitMetadata = Object.freeze({
			...normalizeExit(rawExit),
			reason,
			at,
		});
		mutable.exit = metadata;
		mutable.status =
			reason === 'interrupted' || reason === 'shutdown'
				? 'interrupted'
				: 'exited';
		mutable.pendingExitReason = undefined;
		for (const waiter of [...mutable.inactivityWaiters])
			this.resolveInactivityWaiter(mutable, waiter);
		mutable.dataUnsubscribe?.();
		mutable.exitUnsubscribe?.();
		mutable.foregroundProcessUnsubscribe?.();
		mutable.checkpointQueue.length = 0;
		mutable.checkpointPendingBytes = 0;
		this.finishAdoptionReplay(mutable);
		for (const resolve of mutable.checkpointDrainWaiters) resolve();
		mutable.checkpointDrainWaiters.clear();
		this.presentationCheckpoints?.closeSession(mutable.identity);
		try {
			const disposeResult = mutable.process?.dispose?.();
			if (disposeResult !== undefined)
				void Promise.resolve(disposeResult).catch(() => undefined);
		} catch {
			// Disposal is best effort after the authoritative exit event.
		}
		const event = exitEvent(mutable);
		try {
			this.sessionLifecycle?.terminalExited(mutable.identity, {
				exitCode: metadata.exitCode,
				...(metadata.signal === null
					? {}
					: { signal: String(metadata.signal) }),
			});
		} catch {
			// Lifecycle observers cannot change the authoritative terminal exit.
		}
		this.emit(event);
		for (const subscription of [...mutable.subscribers])
			subscription.deliverEvent(event);
		this.boundEndedSessions();
	}

	private sessionIdInUse(sessionId: string): boolean {
		return this.sessionsById.has(sessionId) || this.spawning.has(sessionId);
	}

	/** Running sessions plus those still starting that are not yet registered;
	 * this is what the session limit counts. */
	private occupiedSessionCount(): number {
		let occupied = this.runningSessionCount();
		for (const sessionId of this.spawning.keys())
			if (!this.sessionsById.has(sessionId)) occupied += 1;
		return occupied;
	}

	/** Hold a session's place while its process starts. The returned function
	 * gives the place back and must run once the process has been attached or
	 * ended. */
	private reserveSpawn(sessionId: string): () => void {
		let settle: () => void = () => undefined;
		const settled = new Promise<void>((resolve) => {
			settle = resolve;
		});
		this.spawning.set(sessionId, settled);
		return () => {
			if (this.spawning.get(sessionId) === settled)
				this.spawning.delete(sessionId);
			settle();
		};
	}

	private async waitForSpawns(limitMs: number): Promise<void> {
		if (this.spawning.size === 0) return;
		const bound =
			Number.isFinite(limitMs) && limitMs >= 0
				? limitMs
				: DEFAULT_SHUTDOWN_SPAWN_WAIT_MS;
		let timer: ReturnType<typeof setTimeout> | undefined;
		try {
			await Promise.race([
				Promise.all([...this.spawning.values()]),
				new Promise<void>((resolve) => {
					timer = setTimeout(resolve, bound);
				}),
			]);
		} finally {
			if (timer !== undefined) clearTimeout(timer);
		}
	}

	private runningSessionCount(): number {
		let running = 0;
		for (const session of this.sessionsById.values())
			if (session.status === 'running') running += 1;
		return running;
	}

	/** Keep at most `maxSessions` ended sessions, letting go of the one that
	 * ended longest ago first. */
	private boundEndedSessions(): void {
		const ended = [...this.sessionsById.values()].filter(
			(session) => session.status !== 'running',
		);
		const excess = ended.length - this.limits.maxSessions;
		if (excess <= 0) return;
		ended.sort((a, b) => (a.exit?.at ?? 0) - (b.exit?.at ?? 0));
		for (const session of ended.slice(0, excess))
			this.releaseSession(session.identity.sessionId);
	}

	private requireSession(session: string | TerminalIdentity): MutableSession {
		const sessionId = typeof session === 'string' ? session : session.sessionId;
		if (typeof sessionId !== 'string')
			throw new TerminalServiceError(
				'invalid_identity',
				'session id is invalid',
			);
		const value = this.sessionsById.get(sessionId);
		if (value === undefined)
			throw new TerminalServiceError(
				'session_not_found',
				'terminal session not found',
				{ sessionId },
			);
		if (typeof session !== 'string') this.assertIdentity(value, session);
		return value;
	}

	private requireLiveSession(
		session: string | TerminalIdentity,
	): MutableSession {
		const mutable = this.requireSession(session);
		if (mutable.status === 'exited')
			throw new TerminalServiceError(
				'session_exited',
				'terminal session has exited',
				{ sessionId: mutable.identity.sessionId },
			);
		if (mutable.status === 'interrupted')
			throw new TerminalServiceError(
				'session_interrupted',
				'terminal session was interrupted',
				{ sessionId: mutable.identity.sessionId },
			);
		return mutable;
	}

	private assertIdentity(
		mutable: MutableSession,
		identity: TerminalIdentity,
	): void {
		if (
			identity.serverId !== mutable.identity.serverId ||
			identity.projectId !== mutable.identity.projectId ||
			identity.sessionId !== mutable.identity.sessionId
		)
			throw new TerminalServiceError(
				'forbidden',
				'terminal identity is outside its server/project/session boundary',
				{
					serverId: mutable.identity.serverId,
					projectId: mutable.identity.projectId,
					sessionId: mutable.identity.sessionId,
				},
			);
	}

	private authorize(
		mutable: MutableSession,
		authorization: TerminalAuthorization | undefined,
		required: 'read' | 'write',
	): void {
		if (authorization === undefined) return;
		if (
			authorization.serverId !== mutable.identity.serverId ||
			authorization.projectId !== mutable.identity.projectId ||
			(authorization.sessionId !== undefined &&
				authorization.sessionId !== mutable.identity.sessionId)
		)
			throw new TerminalServiceError(
				'forbidden',
				'terminal authorization is outside its server/project/session boundary',
				{
					serverId: mutable.identity.serverId,
					projectId: mutable.identity.projectId,
					sessionId: mutable.identity.sessionId,
				},
			);
		const scope = authorization.scope ?? 'read';
		if (
			required === 'read'
				? scope === 'none'
				: scope !== 'write' && scope !== 'admin'
		)
			throw new TerminalServiceError(
				'forbidden',
				'terminal operation is not authorized for this client',
				{ reason: required },
			);
	}

	private emit(event: TerminalEvent): void {
		for (const listener of this.listeners) {
			try {
				listener(copyEvent(event));
			} catch {
				/* observers cannot affect the PTY */
			}
		}
	}

	private resetInactivityWaiters(mutable: MutableSession): void {
		for (const waiter of [...mutable.inactivityWaiters]) {
			if (waiter.settled) continue;
			this.clearInactivityTimer(waiter);
			try {
				this.armInactivityWaiter(mutable, waiter);
			} catch (error) {
				this.rejectInactivityWaiter(mutable, waiter, error);
			}
		}
	}

	private armInactivityWaiter(
		mutable: MutableSession,
		waiter: InactivityWaiter,
	): void {
		if (
			waiter.settled ||
			mutable.status !== 'running' ||
			!mutable.inactivityWaiters.has(waiter)
		)
			return;
		waiter.timer = this.inactivityTimer.setTimeout(() => {
			waiter.timer = undefined;
			// A held waiter stays outstanding with no timer until its hold changes.
			if (this.inactivityHeld(mutable)) return;
			this.resolveInactivityWaiter(mutable, waiter);
		}, waiter.durationMs);
	}

	private inactivityHeld(mutable: MutableSession): boolean {
		try {
			return this.inactivityHold?.isHeld(mutable.identity) === true;
		} catch {
			// A faulty hold source cannot keep a quiet terminal waiting.
			return false;
		}
	}

	/** Start the quiet period again for waiters whose hold has been released. */
	private inactivityHoldChanged(sessionId: string): void {
		const mutable = this.sessionsById.get(sessionId);
		if (mutable === undefined || this.inactivityHeld(mutable)) return;
		for (const waiter of [...mutable.inactivityWaiters]) {
			if (waiter.settled || waiter.timer !== undefined) continue;
			try {
				this.armInactivityWaiter(mutable, waiter);
			} catch (error) {
				this.rejectInactivityWaiter(mutable, waiter, error);
			}
		}
	}

	private resolveInactivityWaiter(
		mutable: MutableSession,
		waiter: InactivityWaiter,
	): void {
		if (!this.disposeInactivityWaiter(mutable, waiter)) return;
		waiter.resolve();
	}

	private rejectInactivityWaiter(
		mutable: MutableSession,
		waiter: InactivityWaiter,
		reason: unknown,
	): void {
		if (!this.disposeInactivityWaiter(mutable, waiter)) return;
		waiter.reject(reason);
	}

	private disposeInactivityWaiter(
		mutable: MutableSession,
		waiter: InactivityWaiter,
	): boolean {
		if (waiter.settled) return false;
		waiter.settled = true;
		this.clearInactivityTimer(waiter);
		if (waiter.signal !== undefined && waiter.abortListener !== undefined) {
			waiter.signal.removeEventListener('abort', waiter.abortListener);
			waiter.abortListener = undefined;
		}
		mutable.inactivityWaiters.delete(waiter);
		return true;
	}

	private clearInactivityTimer(waiter: InactivityWaiter): void {
		if (waiter.timer === undefined) return;
		this.inactivityTimer.clearTimeout(waiter.timer);
		waiter.timer = undefined;
	}

	private nextSessionId(projectId: string): string {
		if (this.generateSessionIdHook !== undefined) {
			const value = this.generateSessionIdHook(projectId);
			assertId(value, 'sessionId');
			return value;
		}
		do {
			this.sessionCounter += 1;
		} while (
			this.sessionIdInUse(`${this.serverId}:session:${this.sessionCounter}`)
		);
		return `${this.serverId}:session:${this.sessionCounter}`;
	}

	private nextSubscriptionId(sessionId: string): string {
		this.subscriptionCounter += 1;
		const prefix = `${this.serverId}:subscription:`;
		return `${prefix}${this.subscriptionCounter}:${sessionId}`.slice(0, 128);
	}
}

/**
 * Keep a small causal breadcrumb for terminal diagnostics. Remote providers
 * intentionally wrap their implementation errors at the routing boundary;
 * retaining only the bounded error names/messages here lets the owner tell a
 * rejected PTY from a failed dependency call without serialising a stack or
 * provider payload.
 */
function boundedSpawnFailureReason(error: unknown): string {
	const parts: string[] = [];
	let current: unknown = error;
	for (let depth = 0; depth < 4 && current instanceof Error; depth += 1) {
		parts.push(`${current.name}: ${current.message.replace(/[\r\n]/gu, ' ')}`);
		current = current.cause;
	}
	return (parts.length === 0 ? 'spawn' : parts.join(' <- ')).slice(0, 512);
}

/** Session-scoped façade useful to application services and tests. */
export class TerminalSessionHandle {
	private readonly service: TerminalService;
	private readonly session: MutableSession;

	constructor(service: TerminalService, session: MutableSession) {
		this.service = service;
		this.session = session;
	}

	get identity(): TerminalIdentity {
		return this.session.identity;
	}
	get serverId(): string {
		return this.session.identity.serverId;
	}
	get projectId(): string {
		return this.session.identity.projectId;
	}
	get sessionId(): string {
		return this.session.identity.sessionId;
	}
	get status(): TerminalSessionStatus {
		return this.session.status;
	}
	get outputPosition(): number {
		return this.session.outputPosition;
	}
	get exit(): TerminalExitMetadata | undefined {
		return this.session.exit;
	}
	snapshot(): TerminalSessionSnapshot {
		return snapshotOf(this.session);
	}
	state(): TerminalSessionSnapshot {
		return this.snapshot();
	}
	subscribe(options: TerminalSubscriptionOptions = {}): TerminalSubscription {
		return this.service.subscribe(this.identity, options);
	}
	attach(options: TerminalSubscriptionOptions = {}): TerminalSubscription {
		return this.subscribe(options);
	}
	input(
		data: Uint8Array | string,
		authorization?: TerminalAuthorization,
	): Promise<void> {
		return this.service.input(this.identity, data, authorization);
	}
	write(
		data: Uint8Array | string,
		authorization?: TerminalAuthorization,
	): Promise<void> {
		return this.input(data, authorization);
	}
	resize(
		dimensions: TerminalDimensions,
		authorization?: TerminalAuthorization,
	): Promise<void> {
		return this.service.resize(this.identity, dimensions, authorization);
	}
	kill(
		authorization?: TerminalAuthorization,
		signal?: number | string,
	): Promise<void> {
		return this.service.kill(this.identity, authorization, signal);
	}
	interrupt(authorization?: TerminalAuthorization, at?: number): Promise<void> {
		return this.service.interrupt(this.identity, authorization, at);
	}
	waitForInactivity(
		durationMs: number,
		options: TerminalInactivityOptions = {},
	): Promise<void> {
		return this.service.waitForInactivity(this.identity, durationMs, options);
	}
}

function normalizeLimits(options: TerminalServiceOptions): NormalizedLimits {
	return {
		maxSessions: positiveLimit(
			options.maxSessions ?? DEFAULT_MAX_SESSIONS,
			'maxSessions',
		),
		maxInputBytes: positiveLimit(
			options.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES,
			'maxInputBytes',
		),
		maxOutputChunkBytes: positiveLimit(
			options.maxOutputChunkBytes ?? DEFAULT_MAX_OUTPUT_CHUNK_BYTES,
			'maxOutputChunkBytes',
		),
		maxReplayBytes: positiveLimit(
			options.maxReplayBytes ?? DEFAULT_MAX_REPLAY_BYTES,
			'maxReplayBytes',
		),
		maxQueuedOutputBytes: positiveLimit(
			options.maxQueuedOutputBytes ?? DEFAULT_MAX_QUEUED_OUTPUT_BYTES,
			'maxQueuedOutputBytes',
		),
		maxSubscribersPerSession: positiveLimit(
			options.maxSubscribersPerSession ?? DEFAULT_MAX_SUBSCRIBERS,
			'maxSubscribersPerSession',
		),
		maxCols: positiveLimit(options.maxCols ?? DEFAULT_MAX_COLS, 'maxCols'),
		maxRows: positiveLimit(options.maxRows ?? DEFAULT_MAX_ROWS, 'maxRows'),
	};
}

function positiveLimit(value: number, name: string): number {
	if (!Number.isSafeInteger(value) || value <= 0)
		throw new RangeError(`${name} must be a positive safe integer`);
	return value;
}

function assertId(value: string, name: string): void {
	if (typeof value !== 'string' || !ID_PATTERN.test(value))
		throw new TerminalServiceError('invalid_identity', `${name} is invalid`);
}

function validatePosition(value: number): void {
	if (!Number.isSafeInteger(value) || value < 0)
		throw new TerminalServiceError(
			'invalid_position',
			'terminal position must be a non-negative safe integer',
			{ actual: value },
		);
}

function validateDimensions(
	value: TerminalDimensions,
	limits: Pick<NormalizedLimits, 'maxCols' | 'maxRows'>,
): TerminalDimensions {
	if (
		!Number.isSafeInteger(value.cols) ||
		value.cols <= 0 ||
		value.cols > limits.maxCols ||
		!Number.isSafeInteger(value.rows) ||
		value.rows <= 0 ||
		value.rows > limits.maxRows
	)
		throw new TerminalServiceError(
			'invalid_dimensions',
			'terminal dimensions exceed the configured bounds',
			{ max: Math.max(limits.maxCols, limits.maxRows) },
		);
	return { cols: value.cols, rows: value.rows };
}

function toBytes(value: Uint8Array | string): Uint8Array {
	if (value instanceof Uint8Array) return copyBytes(value);
	if (typeof value === 'string') return new TextEncoder().encode(value);
	throw new TerminalServiceError(
		'invalid_bytes',
		'terminal bytes must be a Uint8Array or string',
	);
}

function copyBytes(value: Uint8Array): Uint8Array {
	return new Uint8Array(value);
}

function boundedReadBytes(value: number, maximum: number): number {
	if (!Number.isSafeInteger(value) || value <= 0 || value > maximum) {
		throw new TerminalServiceError(
			'invalid_bytes',
			'terminal read byte limit is invalid',
			{ max: maximum, actual: value },
		);
	}
	return value;
}

function readReplayBytes(
	replay: Iterable<ReplayChunk>,
	fromPosition: number,
	maxBytes: number,
): Uint8Array {
	const selected: Uint8Array[] = [];
	let remaining = maxBytes;
	for (const chunk of replay) {
		if (remaining === 0) break;
		if (chunk.nextPosition <= fromPosition) continue;
		const offset = Math.max(0, fromPosition - chunk.position);
		const value = chunk.bytes.slice(offset, offset + remaining);
		if (value.byteLength === 0) continue;
		selected.push(value);
		remaining -= value.byteLength;
	}
	const size = maxBytes - remaining;
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const value of selected) {
		bytes.set(value, offset);
		offset += value.byteLength;
	}
	return bytes;
}

function normalizeExit(exit: PtyExit): {
	exitCode: number;
	signal: number | null;
} {
	const exitCode =
		typeof exit.exitCode === 'number' && Number.isSafeInteger(exit.exitCode)
			? exit.exitCode
			: 0;
	const signal =
		typeof exit.signal === 'number' &&
		Number.isSafeInteger(exit.signal) &&
		exit.signal > 0
			? exit.signal
			: null;
	return { exitCode, signal };
}

function outputEvent(
	session: MutableSession,
	chunk: ReplayChunk,
	position: number,
	replay: boolean,
	retained = false,
	replyAttachment?: string,
): TerminalOutputEvent {
	const start = Math.max(chunk.position, position);
	const offset = start - chunk.position;
	const bytes = copyBytes(chunk.bytes.slice(offset));
	return Object.freeze({
		type: 'output',
		...session.identity,
		position: start,
		nextPosition: chunk.nextPosition,
		bytes,
		data: bytes,
		replay,
		...(retained ? { retained: true as const } : {}),
		...(replyAttachment === undefined ? {} : { replyAttachment }),
	});
}

function exitEvent(session: MutableSession): TerminalExitEvent {
	if (session.exit === undefined)
		throw new Error('terminal exit metadata is missing');
	return Object.freeze({
		type: 'exit',
		...session.identity,
		metadata: session.exit,
		exitCode: session.exit.exitCode,
		signal: session.exit.signal,
	});
}

function skipEvent(
	session: MutableSession,
	fromPosition: number,
): TerminalEvent {
	return Object.freeze({
		type: 'skip',
		...session.identity,
		fromPosition,
		toPosition: session.outputPosition,
		reason: 'congestion',
	});
}

/** Only a known quoting is kept: persisted launch metadata may carry one a
 * newer build wrote, and the server emits only names this build defines. */
function withPathQuoting(value: unknown): { pathQuoting?: TerminalPathQuoting } {
	return isTerminalPathQuoting(value) ? { pathQuoting: value } : {};
}

function snapshotOf(session: MutableSession): TerminalSessionSnapshot {
	return Object.freeze({
		...session.identity,
		cwd: session.cwd,
		...(session.launch === undefined ? {} : { launch: session.launch }),
		...withPathQuoting(session.pathQuoting),
		status: session.status,
		createdAt: session.createdAt,
		outputPosition: session.outputPosition,
		replayFrom: session.replayFrom,
		...(session.pid === undefined ? {} : { pid: session.pid }),
		dimensions: Object.freeze({ ...session.dimensions }),
		...(session.exit === undefined ? {} : { exit: session.exit }),
		...(session.degraded === undefined ? {} : { degraded: session.degraded }),
	});
}

function eventBytes(event: TerminalEvent): number {
	return event.type === 'output' ? event.bytes.byteLength : 0;
}
function checkedPositionAdd(position: number, amount: number): number {
	const next = position + amount;
	if (!Number.isSafeInteger(next))
		throw new TerminalServiceError(
			'output_too_large',
			'terminal output position exhausted',
		);
	return next;
}

function copyEvent(event: TerminalEvent): TerminalEvent {
	if (event.type === 'output') {
		const bytes = copyBytes(event.bytes);
		return { ...event, bytes, data: bytes };
	}
	return { ...event };
}

function busyFromLastForeground(
	current: PtyForegroundProcess | undefined,
	lastBusy: boolean,
): boolean {
	if (
		current !== undefined &&
		current.processName.length > 0 &&
		!current.shellForeground
	)
		return true;
	return lastBusy;
}

function observationFromLastForeground(
	current: PtyForegroundProcess | undefined,
	lastBusy: boolean,
	result: (
		observation: TerminalForegroundObservation['observation'],
		foregroundBusy: boolean,
		observationError?: TerminalForegroundObservation['observationError'],
	) => TerminalForegroundObservation,
): TerminalForegroundObservation {
	if (current?.observation === 'limited') {
		return result(
			'limited',
			busyFromLastForeground(current, lastBusy),
			'failed',
		);
	}
	return result(
		'available',
		current === undefined ? false : !current.shellForeground,
	);
}

function normalizeUnsubscribe(
	value: Unsubscribe | undefined,
): Unsubscribe | undefined {
	return typeof value === 'function' ? value : undefined;
}
const defaultInactivityTimer: TerminalInactivityTimer = {
	setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
	clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};
/** A settle deadline is a bound on an optimisation; it never holds a host's
 * event loop open. */
const defaultPresentationSettleTimer: TerminalInactivityTimer = {
	setTimeout: (callback, delayMs) => {
		const timer = setTimeout(callback, delayMs);
		timer.unref?.();
		return timer;
	},
	clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
};
function abortReason(signal: AbortSignal): unknown {
	return (
		signal.reason ?? new DOMException('The operation was aborted', 'AbortError')
	);
}
function defaultShell(): string {
	// Keep the service deterministic in non-shell hosts; adapters may ignore it
	// and server launchers can always supply an explicit shellPath.
	return 'sh';
}
/** How long an ending shutdown waits for processes still starting. Well
 * inside the server runtime's default stop budget. */
const DEFAULT_SHUTDOWN_SPAWN_WAIT_MS = 1_000;

function shutdownError(identity: TerminalIdentity): TerminalServiceError {
	return new TerminalServiceError(
		'service_shutdown',
		'terminal service is shutting down',
		{
			serverId: identity.serverId,
			projectId: identity.projectId,
			sessionId: identity.sessionId,
		},
	);
}

/** End a process that started after its session could still be supervised. */
async function endLandedProcess(process: PtyProcess): Promise<void> {
	try {
		await process.kill();
	} catch {
		/* best effort: the process may already be gone */
	}
	try {
		await process.dispose?.();
	} catch {
		/* best effort */
	}
}

async function spawn(
	factory: PtyFactory,
	options: PtySpawnOptions,
): Promise<PtyProcess> {
	const process =
		typeof factory === 'function'
			? await factory(options)
			: await factory.spawn(options);
	if (
		process === undefined ||
		typeof process.write !== 'function' ||
		typeof process.resize !== 'function' ||
		typeof process.kill !== 'function' ||
		typeof process.onData !== 'function' ||
		typeof process.onExit !== 'function'
	)
		throw new Error('PTY adapter returned an invalid process');
	return process;
}
