import {
	type JsonValue,
	type TerminalBracketedPasteChunk,
	type TerminalPathQuoting,
	terminalPathQuotingOrPosix,
} from '@terminay/protocol';
import {
	recordTerminalStreamDiagnostic,
	recordVerboseTerminalStreamDiagnostic,
	registerTerminalStreamStateProvider,
} from './streamDiagnostics.js';
import type {
	ClientBinaryQueryResult,
	ClientCommandResult,
	ClientEvent,
	ClientSubscription,
	CommandOptions,
	QueryOptions,
	SubscriptionOptions,
} from './types.js';

/** The attachment-scoped binary query used to hydrate a genuinely new xterm. */
export const TERMINAL_PRESENTATION_CHECKPOINT_OPERATION = 'terminal.presentation-checkpoint';

/** Bounded binary command that writes a clipboard image into server scratch. */
export const TERMINAL_MATERIALIZE_CLIPBOARD_IMAGE_OPERATION =
	'terminal.materialize-clipboard-image';

/** Files dropped on a terminal, streamed to its server's scratch (ADR-0113). */
export const TERMINAL_FILE_DROP_OPERATIONS = Object.freeze({
	begin: 'terminal.drop-begin',
	part: 'terminal.drop-part',
	finish: 'terminal.drop-finish',
	cancel: 'terminal.drop-cancel',
} as const);
/** The capability a server advertises when it accepts terminal file drops. */
export const TERMINAL_FILE_DROP_CAPABILITY = 'terminal-file-drop.v1' as const;
/** A selected path, resolved by the terminal's server and opened in a tab
 * (ADR-0160). */
export const TERMINAL_OPEN_PATH_OPERATIONS = Object.freeze({
	open: 'terminal.open-path',
	release: 'terminal.open-path-release',
} as const);
/** The capability a server advertises when it resolves selected paths. */
export const TERMINAL_OPEN_PATH_CAPABILITY = 'terminal-open-path.v1' as const;
export const MAX_TERMINAL_OPEN_PATH_TEXT = 4096;

/** Where a selected path led: a file of the panel's own folder, or any other
 * readable file through a read-only, single-file grant. */
export type TerminalOpenPathResult =
	| { readonly kind: 'folder'; readonly path: string }
	| { readonly kind: 'grant'; readonly grantId: string; readonly path: string };

/** A selected path the server would not open, with its reason. */
export class TerminalOpenPathError extends Error {
	constructor(
		readonly code: string,
		message: string,
	) {
		super(message);
		this.name = 'TerminalOpenPathError';
	}
}

export const MAX_TERMINAL_FILE_DROP_FILES = 64;
export const MAX_TERMINAL_FILE_DROP_PART_BYTES = 1024 * 1024;

/** A file offered to a terminal drop: a name for the server to keep, and its size. */
export interface TerminalDroppedFile {
	readonly name: string;
	readonly size: number;
}

export interface TerminalFileDropOptions {
	readonly signal?: AbortSignal;
	/** Called after each part is acknowledged, with the bytes the server has taken so far. */
	readonly onProgress?: (sentBytes: number, totalBytes: number) => void;
}

/**
 * A bounded amount of raw PTY output may arrive after an attachment is
 * subscribed but before its binary checkpoint has been written to xterm.
 * Keep that client-side handoff bounded even when a transport ignores its own
 * queue limits. The server enforces the matching authoritative limit.
 */
export const MAX_TERMINAL_HYDRATION_QUEUE_BYTES = 4 * 1024 * 1024;

/**
 * Rendering acknowledgements are cumulative. Briefly collecting adjacent
 * xterm writes prevents a fast local renderer from turning every PTY frame
 * into its own reliable command while still advancing server flow control
 * within one frame at normal display rates.
 */
export const TERMINAL_ACKNOWLEDGEMENT_INTERVAL_MS = 16;

/**
 * How long the client waits on the replies that stand between a terminal and
 * its next attachment. Each of these used to wait forever, so one lost reply
 * froze a terminal and made every Retry on that client a no-op until the
 * window was reloaded (#879).
 */
export interface TerminalClientTimings {
	/** A coalesced rendering acknowledgement with no reply fails after this. */
	readonly acknowledgementDeadlineMs: number;
	/** A re-attach waits at most this long for the replaced attachment's
	 * acknowledgement flush and detach, answered or not, before it asks the
	 * server. The server retires the replaced attachment on attach anyway. */
	readonly priorOperationWaitMs: number;
	/** Injected so tests can stand in for a suspended client. */
	readonly now?: () => number;
}

export const DEFAULT_TERMINAL_CLIENT_TIMINGS: TerminalClientTimings =
	Object.freeze({
		acknowledgementDeadlineMs: 30_000,
		priorOperationWaitMs: 2_000,
	});

/** A deadline timer this late fired across a suspension of the client. */
const SUSPENSION_LATENESS_MS = 1_000;

/** Raised when a terminal acknowledgement got no reply within its deadline. */
export class TerminalAcknowledgementTimeoutError extends Error {
	constructor() {
		super('The terminal stopped responding. Retry to reconnect.');
		this.name = 'TerminalAcknowledgementTimeoutError';
	}
}

/** The exact server/project/session identity carried by every terminal call. */
export interface TerminalClientIdentity {
	readonly serverId: string;
	readonly projectId: string;
	readonly sessionId: string;
}

export interface TerminalClientAuthorization extends TerminalClientIdentity {
	readonly clientId?: string;
	readonly scope?: 'none' | 'read' | 'write' | 'admin';
}

export interface TerminalClientAttachRequest extends TerminalClientIdentity {
	readonly clientId: string;
	readonly authorization?: TerminalClientAuthorization;
	/** Last byte position observed by this client. Defaults to zero. */
	readonly fromPosition?: number;
	/**
	 * Upper bound for retained output included in the synchronous attach
	 * response. Live output still streams normally after attachment.
	 */
	readonly maxInitialReplayBytes?: number;
	/** True only when attaching a newly-created blank emulator. It forces a
	 * complete position-zero presentation instead of using reconnect state. */
	readonly freshPresentation?: boolean;
	/** View an exited terminal the server still retains (a kept automation
	 * run terminal): its bounded retained output and its exit, replayed in
	 * the attach result. Never controls the terminal; a running or
	 * unretained terminal is refused. */
	readonly readOnly?: boolean;
}

export interface TerminalClientCreateRequest {
	readonly projectId: string;
	/** One-off server-owned profile selection. No executable or environment is
	 * accepted at this boundary. */
	readonly profileId?: string;
	/** Authoritative panel identity used by the server cwd policy. */
	readonly activePanelId?: string;
	/** The folder of the project the terminal is created in. Absent means the
	 * project's General folder. A folder is named by id only; the server
	 * decides the directory a linked folder starts a terminal in. */
	readonly folderId?: string;
	/** A launcher the server lists in `terminal.launchers`. The server decides
	 * what it starts; the client names it by id only (ADR-0073). */
	readonly launcherId?: string;
	/** Text for the launcher to start with, as one argument; only for a
	 * launcher listed with `initialPrompt` (ADR-0105). */
	readonly prompt?: string;
	readonly cwd?: string;
	readonly cols?: number;
	readonly rows?: number;
}

export interface TerminalClientSession extends TerminalClientIdentity {
	readonly cwd: string;
	readonly launch?: Readonly<{
		profileId: string;
		profileRevision: number;
		profileName: string;
		targetSummary: string;
		workspaceRevision: number;
		settingsRevision: number;
		icon?: string;
		color?: string;
	}>;
	readonly status: 'running' | 'exited' | 'interrupted';
	readonly createdAt: number;
	readonly outputPosition: number;
	readonly replayFrom: number;
	readonly dimensions: TerminalDimensions;
	readonly pid?: number;
	readonly degraded?: TerminalSessionDegradation;
	/** How the session's shell reads a quoted path (ADR-0190); read a missing
	 * or unknown value as POSIX. */
	readonly pathQuoting?: string;
}

export interface TerminalClientListResult {
	readonly serverId: string;
	readonly projectId: string;
	readonly sessions: readonly TerminalClientSession[];
}

/** JSON event representation used by the application protocol. */
export type TerminalWireEvent =
	| TerminalWireOutputEvent
	| TerminalWireExitEvent
	| TerminalWireSkipEvent
	| TerminalWireDimensionsEvent
	| TerminalWirePresentationEvent
	| TerminalWirePresentationUnavailableEvent;

export interface TerminalPresentationState extends TerminalClientIdentity {
	readonly revision: number;
	readonly role: 'controller' | 'read_only';
	readonly holder?: Readonly<{ clientId: string; attachmentId: string; leaseExpiresAt: number }>;
}

export interface TerminalWirePresentationEvent extends TerminalPresentationState { readonly type: 'presentation'; readonly action?: string; }
export interface TerminalWireDimensionsEvent extends TerminalClientIdentity {
	readonly type: 'dimensions';
	readonly cols: number;
	readonly rows: number;
}
export interface TerminalWirePresentationUnavailableEvent extends TerminalClientIdentity {
	readonly type: 'presentation_unavailable';
	readonly requestedFromPosition: number;
	readonly replayFrom: number;
	readonly outputPosition: number;
}

/** Metadata is intentionally small enough for an attach command header. The
 * serialized terminal state is returned only as the binary body of
 * `terminal.presentation-checkpoint`. */
export interface TerminalPresentationCheckpointMetadata extends TerminalClientIdentity {
	readonly checkpointId: string;
	/** Parser-safe raw PTY position represented by the serialized xterm state. */
	readonly position: number;
	/** The attachment begins here after replaying the binary parser tail. */
	readonly headPosition: number;
	/** Geometry at the parser-safe serialized state position. */
	readonly checkpointDimensions: TerminalDimensions;
	readonly dimensions: TerminalDimensions;
	readonly formatVersion: number;
	readonly stateByteLength: number;
	readonly tailByteLength: number;
	readonly byteLength: number;
	readonly expiresAt: number;
}

export interface TerminalWireOutputEvent extends TerminalClientIdentity {
	readonly type: 'output';
	readonly position: number;
	readonly nextPosition: number;
	readonly replay?: boolean;
	readonly allowQueryReply?: boolean;
	/** Base64 bytes when the event has no binary frame body. */
	readonly bytes?: string;
}

export interface TerminalWireExitEvent extends TerminalClientIdentity {
	readonly type: 'exit';
	readonly exitCode: number;
	readonly signal: number | null;
	readonly reason?: string;
	readonly at?: number;
}

export interface TerminalWireSkipEvent extends TerminalClientIdentity {
	readonly type: 'skip';
	readonly fromPosition: number;
	readonly toPosition: number;
	readonly reason: TerminalSkipReason;
}

export type TerminalSkipReason = 'congestion' | 'attachment_closed' | 'hydration';

export interface TerminalStreamOutputEvent extends TerminalClientIdentity {
	readonly type: 'output';
	readonly position: number;
	readonly nextPosition: number;
	readonly bytes: Uint8Array;
	readonly replay: boolean;
	/** Absent when the server leaves query routing to the renderer's lease. */
	readonly allowQueryReply?: boolean;
}

export interface TerminalStreamExitEvent extends TerminalClientIdentity {
	readonly type: 'exit';
	readonly exitCode: number;
	readonly signal: number | null;
	readonly reason?: string;
	readonly at?: number;
}

/**
 * A byte range this attachment will never receive, stated by the server in the
 * same ordered stream as the bytes it replaces. The client advances past it
 * rather than treating it as a fault: the display then re-hydrates from a
 * fresh checkpoint.
 */
export interface TerminalStreamSkipEvent extends TerminalClientIdentity {
	readonly type: 'skip';
	readonly fromPosition: number;
	readonly toPosition: number;
	readonly reason: TerminalSkipReason;
}

/**
 * Local-only event placed before retained output for a fresh display. Its
 * bytes restore xterm state but are not PTY output and must never be
 * acknowledged as such.
 */
export interface TerminalStreamCheckpointEvent
	extends TerminalPresentationCheckpointMetadata {
	readonly type: 'checkpoint';
	readonly bytes: Uint8Array;
}

export interface TerminalStreamCheckpointResizeEvent extends TerminalClientIdentity {
	readonly type: 'checkpoint_resize';
	readonly position: number;
	readonly dimensions: TerminalDimensions;
}

export type TerminalStreamEvent =
	| TerminalStreamCheckpointEvent
	| TerminalStreamCheckpointResizeEvent
	| TerminalStreamOutputEvent
	| TerminalStreamExitEvent
	| TerminalStreamSkipEvent
	| TerminalWireDimensionsEvent
	| TerminalWirePresentationEvent
	| TerminalWirePresentationUnavailableEvent;

export interface TerminalAttachResult {
	readonly attachmentId: string;
	readonly fromPosition: number;
	readonly position: number;
	readonly events?: readonly TerminalWireEvent[];
	readonly presentation: TerminalPresentationState;
	/** Present only for a fresh attachment backed by a pinned checkpoint. */
	readonly checkpoint?: TerminalPresentationCheckpointMetadata;
	/** The session's temporary directory is no longer usable (ADR-0116). */
	readonly degraded?: TerminalSessionDegradation;
	/** How the session's shell reads a quoted path (ADR-0190). A client reads
	 * a missing or unknown value as POSIX. */
	readonly pathQuoting?: string;
}

/** Why a running session is shown as impaired. Nothing acts on it. */
export type TerminalSessionDegradation = 'tmp-unusable';

export interface TerminalClientTransport {
	readonly query?: <T extends JsonValue = JsonValue>(
		operation: string,
		payload?: JsonValue,
		options?: CommandOptions,
	) => Promise<{ readonly result?: T }>;
	readonly queryWithBody?: <T extends JsonValue = JsonValue>(
		operation: string,
		payload?: JsonValue,
		options?: QueryOptions,
	) => Promise<ClientBinaryQueryResult<T> | { readonly result: T; readonly body: Uint8Array }>;
	readonly command: <T extends JsonValue = JsonValue>(
		operation: string,
		payload?: JsonValue,
		options?: CommandOptions,
	) => Promise<ClientCommandResult<T> | T>;
	readonly commandWithBody?: <T extends JsonValue = JsonValue>(
		operation: string,
		payload?: JsonValue,
		body?: Uint8Array<ArrayBuffer>,
		options?: CommandOptions,
	) => Promise<ClientCommandResult<T> | T>;
	readonly subscribe: <T = JsonValue>(
		event: string | undefined,
		options?: SubscriptionOptions,
	) => Promise<ClientSubscription<T>>;
}

export interface TerminalInputWriteOptions extends CommandOptions {
	readonly bracketedPaste?: TerminalBracketedPasteChunk;
}

export interface TerminalClientAttachment {
	readonly attachmentId: string;
	readonly identity: TerminalClientIdentity;
	readonly initialEvents: readonly TerminalStreamEvent[];
	readonly position: number;
	readonly closed: boolean;
	readonly presentation: TerminalPresentationState;
	/** The server says this session's temporary directory is unusable. */
	readonly degraded?: TerminalSessionDegradation;
	/** How to quote a path inserted into this session (ADR-0190): `posix`
	 * when the server named none, or one this client does not know. */
	readonly pathQuoting: TerminalPathQuoting;
	readonly onEvent: (
		listener: (event: TerminalStreamEvent) => void,
	) => () => void;
	readonly ack: (position: number, options?: CommandOptions) => Promise<void>;
	/** Send input through the exact attachment/session authorization boundary. */
	readonly write: (
		data: Uint8Array | string,
		options?: TerminalInputWriteOptions,
	) => Promise<void>;
	/** Resize only the session represented by this attachment. */
	readonly resize: (
		dimensions: TerminalDimensions,
		options?: CommandOptions,
	) => Promise<void>;
	readonly changePresentation: (mode: 'acquire' | 'renew' | 'takeover' | 'release', options?: CommandOptions) => Promise<TerminalPresentationState>;
	/** Request termination of the attached session. */
	readonly kill: (
		signal?: number | string,
		options?: CommandOptions,
	) => Promise<void>;
	readonly detach: (options?: CommandOptions) => Promise<void>;
}

export interface TerminalDimensions {
	readonly cols: number;
	readonly rows: number;
}

interface MutableAttachment {
	readonly id: string;
	readonly identity: TerminalClientIdentity;
	readonly clientId: string;
	readonly listeners: Set<(event: TerminalStreamEvent) => void>;
	readonly subscription: ClientSubscription<TerminalWireEvent>;
	unsubscribeEvent: () => void;
	readonly initialEvents: TerminalStreamEvent[];
	position: number;
	presentation: TerminalPresentationState;
	readonly degraded: TerminalSessionDegradation | undefined;
	readonly pathQuoting: TerminalPathQuoting;
	closed: boolean;
	detached: Promise<void> | undefined;
	acknowledgedPosition: number;
	pendingAcknowledgementPosition: number;
	acknowledgementTimer: ReturnType<typeof setTimeout> | undefined;
	acknowledgementInFlight: Promise<void> | undefined;
	readonly acknowledgementWaiters: Array<{
		position: number;
		readonly resolve: () => void;
		readonly reject: (error: unknown) => void;
	}>;
}

/**
 * Transport-neutral terminal client contract.
 *
 * A local socket, browser transport, and remote WebRTC transport all expose
 * the same command/subscription surface to this class. Each attachment resumes from
 * the position the display confirmed or a fresh checkpoint. No cursor from a
 * retired attachment substitutes for what the current display rendered.
 */
export class TerminayTerminalClient {
	private readonly attachments = new Map<string, MutableAttachment>();
	private readonly openingAttachments = new Map<string, Promise<void>>();
	private readonly timings: TerminalClientTimings;

	constructor(
		private readonly transport: TerminalClientTransport,
		timings: Partial<TerminalClientTimings> = {},
	) {
		this.timings = { ...DEFAULT_TERMINAL_CLIENT_TIMINGS, ...timings };
		// Live attachment state, read at snapshot time. For a frozen terminal the
		// decisive question is whether this display still believes it is attached
		// and how far behind its acknowledged position has fallen.
		registerTerminalStreamStateProvider('attachments', () =>
			[...this.attachments.values()].map((attachment) => ({
				attachmentId: attachment.id,
				projectId: attachment.identity.projectId,
				sessionId: attachment.identity.sessionId,
				clientId: attachment.clientId,
				closed: attachment.closed,
				detaching: attachment.detached !== undefined,
				role: attachment.presentation.role,
				position: attachment.position,
				acknowledgedPosition: attachment.acknowledgedPosition,
				pendingAcknowledgementPosition:
					attachment.pendingAcknowledgementPosition,
			})),
		);
	}

	async create(
		request: TerminalClientCreateRequest,
		options: CommandOptions = {},
	): Promise<TerminalClientSession> {
		if (
			typeof request.projectId !== 'string' ||
			request.projectId.length === 0 ||
			hasInvalidIdentityCharacters(request.projectId)
		)
			throw new TypeError('terminal projectId is invalid');
		if (
			request.cwd !== undefined &&
			(typeof request.cwd !== 'string' ||
				request.cwd.length === 0 ||
				request.cwd.length > 4_096)
		)
			throw new TypeError('terminal cwd is invalid');
		for (const [name, value] of [
			['profileId', request.profileId],
			['activePanelId', request.activePanelId],
			['folderId', request.folderId],
			['launcherId', request.launcherId],
		] as const) {
			if (
				value !== undefined &&
				(typeof value !== 'string' ||
					value.length === 0 ||
					hasInvalidIdentityCharacters(value))
			)
				throw new TypeError(`terminal ${name} is invalid`);
		}
		const dimensions =
			request.cols === undefined && request.rows === undefined
				? undefined
				: validateDimensions({
						cols: request.cols ?? 80,
						rows: request.rows ?? 24,
					});
		const result = await this.invoke<TerminalClientSession>(
			'terminal.create',
			{
				projectId: request.projectId,
				...(request.profileId === undefined
					? {}
					: { profileId: request.profileId }),
				...(request.activePanelId === undefined
					? {}
					: { activePanelId: request.activePanelId }),
				...(request.folderId === undefined
					? {}
					: { folderId: request.folderId }),
				...(request.launcherId === undefined
					? {}
					: { launcherId: request.launcherId }),
				...(request.prompt === undefined ? {} : { prompt: request.prompt }),
				...(request.cwd === undefined ? {} : { cwd: request.cwd }),
				...(dimensions === undefined ? {} : dimensions),
			},
			options,
		);
		validateCreatedSession(result);
		return Object.freeze({ ...result, dimensions: { ...result.dimensions } });
	}

	/** Read the server-owned session projection for one project.  Renderers use
	 * this instead of asking an Electron host for a terminal cwd or status. */
	async list(
		projectId: string,
		options: CommandOptions = {},
	): Promise<TerminalClientListResult> {
		if (
			typeof projectId !== 'string' ||
			projectId.length === 0 ||
			hasInvalidIdentityCharacters(projectId)
		) {
			throw new TypeError('terminal projectId is invalid');
		}
		if (this.transport.query === undefined)
			throw new Error('terminal listing is unavailable on this transport');
		const response = await this.transport.query<JsonValue>(
			'terminal.list',
			{ projectId },
			options,
		);
		const result = response.result;
		if (typeof result !== 'object' || result === null || Array.isArray(result))
			throw new TypeError('terminal list result is invalid');
		const value = result as Record<string, unknown>;
		if (
			typeof value.serverId !== 'string' ||
			value.projectId !== projectId ||
			!Array.isArray(value.sessions)
		) {
			throw new TypeError('terminal list result is invalid');
		}
		const sessions = value.sessions.map((session) => {
			validateCreatedSession(session as TerminalClientSession);
			const candidate = session as TerminalClientSession;
			if (
				candidate.serverId !== value.serverId ||
				candidate.projectId !== projectId
			)
				throw new TypeError('terminal list session identity is invalid');
			return Object.freeze({
				...candidate,
				dimensions: { ...candidate.dimensions },
			});
		});
		return Object.freeze({ serverId: value.serverId, projectId, sessions });
	}

	async currentCwd(
		projectId: string,
		sessionId: string,
		options: CommandOptions = {},
	): Promise<{
		readonly serverId: string;
		readonly projectId: string;
		readonly sessionId: string;
		readonly cwd: string;
		readonly source: 'observed' | 'spawn';
		readonly observationError?: 'unavailable' | 'failed' | 'timeout';
	}> {
		if (
			typeof projectId !== 'string' ||
			!projectId ||
			hasInvalidIdentityCharacters(projectId) ||
			typeof sessionId !== 'string' ||
			!sessionId ||
			hasInvalidIdentityCharacters(sessionId)
		) {
			throw new TypeError('terminal identity is invalid');
		}
		if (this.transport.query === undefined)
			throw new Error(
				'terminal cwd observation is unavailable on this transport',
			);
		const response = await this.transport.query<JsonValue>(
			'terminal.cwd',
			{ projectId, sessionId },
			options,
		);
		const value = response.result as Record<string, unknown>;
		if (
			typeof value !== 'object' ||
			value === null ||
			value.projectId !== projectId ||
			value.sessionId !== sessionId ||
			typeof value.serverId !== 'string' ||
			typeof value.cwd !== 'string' ||
			(value.source !== 'observed' && value.source !== 'spawn') ||
			(value.observationError !== undefined &&
				!['unavailable', 'failed', 'timeout'].includes(
					String(value.observationError),
				))
		) {
			throw new TypeError('terminal cwd result is invalid');
		}
		return Object.freeze(value) as ReturnType<
			TerminayTerminalClient['currentCwd']
		> extends Promise<infer T>
			? T
			: never;
	}

	/** Wait on the server-owned PTY activity clock. Cancellation propagates
	 * through the query signal and never relies on an Electron lifecycle host. */
	async waitForInactivity(
		projectId: string,
		sessionId: string,
		durationMs: number,
		options: CommandOptions = {},
	): Promise<void> {
		if (
			typeof projectId !== 'string' ||
			projectId.length === 0 ||
			hasInvalidIdentityCharacters(projectId) ||
			typeof sessionId !== 'string' ||
			sessionId.length === 0 ||
			hasInvalidIdentityCharacters(sessionId)
		) {
			throw new TypeError('terminal inactivity identity is invalid');
		}
		if (
			!Number.isSafeInteger(durationMs) ||
			durationMs < 0 ||
			durationMs > 24 * 60 * 60 * 1_000
		)
			throw new RangeError('terminal inactivity duration is invalid');
		if (this.transport.query === undefined)
			throw new Error(
				'terminal inactivity wait is unavailable on this transport',
			);
		const response = await this.transport.query<JsonValue>(
			'terminal.wait-inactivity',
			{ projectId, sessionId, durationMs },
			options,
		);
		const value = response.result;
		if (
			typeof value !== 'object' ||
			value === null ||
			Array.isArray(value) ||
			(value as Record<string, unknown>).projectId !== projectId ||
			(value as Record<string, unknown>).sessionId !== sessionId ||
			(value as Record<string, unknown>).inactive !== true
		) {
			throw new TypeError('terminal inactivity result is invalid');
		}
	}

	async attach(
		request: TerminalClientAttachRequest,
	): Promise<TerminalClientAttachment> {
		return this.open('terminal.attach', request);
	}

	async resume(
		request: TerminalClientAttachRequest,
	): Promise<TerminalClientAttachment> {
		return this.open('terminal.resume', request);
	}

	async detach(
		attachment: TerminalClientAttachment,
		options: CommandOptions = {},
	): Promise<void> {
		const mutable = [...this.attachments.values()].find(
			(candidate) => candidate.id === attachment.attachmentId,
		);
		if (mutable === undefined) return;
		await this.detachMutable(mutable, options);
	}

	private async open(
		operation: 'terminal.attach' | 'terminal.resume',
		request: TerminalClientAttachRequest,
	): Promise<TerminalClientAttachment> {
		validateIdentity(request);
		validateClientId(request.clientId);
		validateAuthorizationForIdentity(request.authorization, request);
		const key = clientSessionKey(request.clientId, request);
		const preceding = this.openingAttachments.get(key) ?? Promise.resolve();
		const opening = preceding
			.catch(() => undefined)
			.then(() => this.openAttachment(operation, request, key));
		const settled = opening.then(
			() => undefined,
			() => undefined,
		);
		this.openingAttachments.set(key, settled);
		try {
			return await opening;
		} finally {
			if (this.openingAttachments.get(key) === settled) {
				this.openingAttachments.delete(key);
			}
		}
	}

	/** True when `promise` settles within `ms`; false once `ms` has passed. */
	private settlesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
		return new Promise((resolve) => {
			const cancel = this.startDeadline(ms, () => resolve(false));
			promise.then(
				() => {
					cancel();
					resolve(true);
				},
				() => {
					cancel();
					resolve(true);
				},
			);
		});
	}

	/**
	 * A deadline that counts only time this client was running (ADR-0041). A
	 * timer that fires well after it was due found the client suspended; it
	 * re-arms so the peer gets a fresh deadline rather than being blamed for
	 * the sleep. Detecting that adds no timer.
	 */
	private startDeadline(ms: number, onExpire: () => void): () => void {
		const now = this.timings.now ?? (() => Date.now());
		let armedAt = now();
		let timer: ReturnType<typeof setTimeout>;
		const fire = () => {
			const lateBy = now() - armedAt - ms;
			if (lateBy > SUSPENSION_LATENESS_MS) {
				armedAt = now();
				timer = setTimeout(fire, ms);
				return;
			}
			onExpire();
		};
		timer = setTimeout(fire, ms);
		return () => clearTimeout(timer);
	}

	/** Complete the attach, subscription, and optional binary hydration as one
	 * same-session critical section. A replacement attach must not invalidate
	 * the prior attachment's one-use checkpoint while it is still in flight. */
	private async openAttachment(
		operation: 'terminal.attach' | 'terminal.resume',
		request: TerminalClientAttachRequest,
		key: string,
	): Promise<TerminalClientAttachment> {
		const prior = this.attachments.get(key);
		// A prior attachment the server has already ended — its terminal moved to
		// another project and back, or the server restarted — cannot be detached,
		// and has nothing left to release. It must not stop this display opening.
		// The server retires the prior attachment when this one attaches, so a
		// lost reply to its cleanup must not stop this display opening either.
		if (
			prior !== undefined &&
			!(await this.settlesWithin(
				this.detachMutable(prior),
				this.timings.priorOperationWaitMs,
			))
		)
			recordTerminalStreamDiagnostic('prior_operation_abandoned', {
				operation: 'detach',
				attachmentId: prior.id,
				sessionId: prior.identity.sessionId,
				waitedMs: this.timings.priorOperationWaitMs,
			});
		// A reconnect states the position it actually rendered, or asks for a
		// fresh presentation. There is deliberately no remembered watermark to
		// fall back on: resuming from a cursor this display never reached is
		// precisely the gap it has no way to detect.
		if (request.freshPresentation === true && request.fromPosition !== undefined && request.fromPosition !== 0) throw new TypeError('a fresh terminal presentation must start at position zero');
		const fromPosition = request.freshPresentation === true ? 0 : request.fromPosition ?? 0;
		validatePosition(fromPosition);
		// Establish the identity-scoped journal subscription before allocating the
		// opaque attachment. PTY output can begin as soon as terminal.attach runs;
		// subscribing afterwards leaves an unobservable command-result handoff in
		// which live-only terminal bytes can be lost. Events for the prior opaque
		// attachment are harmless here: the exact attachment id returned below is
		// still checked before strict byte-stream decoding.
		const subscription = await this.transport.subscribe<TerminalWireEvent>(
			'terminal',
			{
				payload: {
					clientId: request.clientId,
					serverId: request.serverId,
					projectId: request.projectId,
					sessionId: request.sessionId,
				},
			},
		);
		const pendingSubscriptionEvents: ClientEvent<TerminalWireEvent>[] = [];
		let pendingSubscriptionBytes = 0;
		let pendingSubscriptionFailure: Error | undefined;
		let receiveSubscriptionEvent = (
			event: ClientEvent<TerminalWireEvent>,
		): void => {
			pendingSubscriptionBytes += pendingOutputByteLength(
				event,
				request,
				request.clientId,
			);
			if (pendingSubscriptionBytes > MAX_TERMINAL_HYDRATION_QUEUE_BYTES) {
				pendingSubscriptionFailure = new Error(
					'terminal attach handoff queue exceeded its byte limit',
				);
				return;
			}
			pendingSubscriptionEvents.push(event);
		};
		const unsubscribeEvent = subscription.onEvent((event) => {
			receiveSubscriptionEvent(event);
		});
		let result: TerminalAttachResult;
		try {
			result = await this.invoke<TerminalAttachResult>(operation, {
				clientId: request.clientId,
				identity: identityPayload(request),
				...(request.authorization === undefined
					? {}
					: { authorization: authorizationPayload(request.authorization) }),
				fromPosition,
				...(request.freshPresentation === true
					? { freshPresentation: true }
					: {}),
				...(request.maxInitialReplayBytes === undefined
					? {}
					: { maxInitialReplayBytes: request.maxInitialReplayBytes }),
				...(request.readOnly === true ? { readOnly: true } : {}),
			} as { readonly [key: string]: JsonValue });
		} catch (error) {
			unsubscribeEvent();
			await subscription.unsubscribe().catch(() => undefined);
			throw error;
		}
		validateAttachResult(result);
		const checkpoint = result.checkpoint === undefined
			? undefined
			: validateCheckpointMetadata(result.checkpoint, request);
		if (
			result.fromPosition < fromPosition ||
			result.position < result.fromPosition
		)
			throw new TypeError('terminal attach result position regressed');
		if (checkpoint !== undefined) {
			// The server must attach at the checkpoint boundary and send all tail
			// bytes through the exact attachment event subscription. Advancing the
			// cursor here would silently discard the checkpoint/live handoff.
			if (
				request.freshPresentation !== true ||
				result.fromPosition !== checkpoint.headPosition ||
				result.position !== checkpoint.headPosition
			)
				throw new TypeError('terminal checkpoint attachment boundary is invalid');
		}

		const initialEvents: TerminalStreamEvent[] = [];
		// The server may advance the display cursor to honor its bounded initial
		// replay budget. Decode replay relative to that authoritative boundary,
		// while retaining the independently tracked reconnect high-water mark.
		let position = checkpoint?.headPosition ?? result.fromPosition;
		let skipped = false;
		let hydrationBytes = 0;
		for (const wireEvent of result.events ?? []) {
			const event = tryDecodeEvent(wireEvent, request, undefined);
			if (event === undefined) continue;
			if (classifyEvent(event, position) === 'duplicate') continue;
			if (event.type === 'output') position = event.nextPosition;
			if (event.type === 'skip') {
				// The server states what it discarded. Advance past it rather than
				// trusting result.position, which is the producer head and not
				// output this display has rendered.
				skipped = true;
				position = Math.max(position, event.toPosition);
			}
			initialEvents.push(event);
			if (checkpoint !== undefined && event.type === 'output') {
				hydrationBytes += event.bytes.byteLength;
				assertHydrationQueueBytes(hydrationBytes);
			}
		}
		if (!skipped && checkpoint === undefined)
			position = Math.max(position, result.position);

		const mutable: MutableAttachment = {
			id: result.attachmentId,
			identity: copyIdentity(request),
			clientId: request.clientId,
			listeners: new Set(),
			subscription,
			unsubscribeEvent,
			initialEvents: initialEvents.map(copyEvent),
			position,
			presentation: copyPresentation(result.presentation ?? { ...copyIdentity(request), revision: 0, role: 'read_only' }),
			degraded: result.degraded,
			pathQuoting: terminalPathQuotingOrPosix(result.pathQuoting),
			closed: false,
			detached: undefined,
			acknowledgedPosition: result.fromPosition,
			pendingAcknowledgementPosition: result.fromPosition,
			acknowledgementTimer: undefined,
			acknowledgementInFlight: undefined,
			acknowledgementWaiters: [],
		};
		recordTerminalStreamDiagnostic('attached', {
			attachmentId: mutable.id,
			projectId: mutable.identity.projectId,
			sessionId: mutable.identity.sessionId,
			clientId: mutable.clientId,
			role: mutable.presentation.role,
			fromPosition: result.fromPosition,
			position,
			serverPosition: result.position,
			checkpointHead: checkpoint?.headPosition,
			hydrationSkipped: skipped,
			initialEvents: initialEvents.length,
		});
		let hydrationFailure: Error | undefined;
		const processSubscriptionEvent = (
			event: ClientEvent<TerminalWireEvent>,
		): void => {
			if (mutable.closed) return;
			if (!eventBelongsToAttachment(event.payload, mutable)) return;
			const decoded = tryDecodeEvent(
				event.payload,
				mutable.identity,
				event.body,
			);
			if (decoded === undefined) return;
			const verdict = classifyEvent(decoded, mutable.position);
			if (verdict === 'duplicate') return;
			// A gap in live output means the server advanced the stream without
			// saying so. That is a server fault, but it must never be the end of
			// this terminal: state the loss locally so the display recovers the
			// same way it recovers from congestion, and make it visible.
			const streamEvent: TerminalStreamEvent =
				verdict === 'gap'
					? reportStreamGap(mutable, decoded as TerminalStreamOutputEvent)
					: decoded;
			if (streamEvent.type === 'output') {
				mutable.position = streamEvent.nextPosition;
				recordVerboseTerminalStreamDiagnostic('output', () => ({
					attachmentId: mutable.id,
					position: streamEvent.position,
					nextPosition: streamEvent.nextPosition,
					bytes: streamEvent.bytes.byteLength,
				}));
			}
			if (streamEvent.type === 'skip') {
				// Whether this skip is recoverable decides whether the panel
				// re-attaches or sits still, so both facts belong in one record.
				recordTerminalStreamDiagnostic('skip', {
					attachmentId: mutable.id,
					sessionId: mutable.identity.sessionId,
					reason: streamEvent.reason,
					fromPosition: streamEvent.fromPosition,
					toPosition: streamEvent.toPosition,
					recoverable: isRecoverableSkip(streamEvent),
				});
				mutable.position = Math.max(mutable.position, streamEvent.toPosition);
				// A skip invalidates any rendered-but-unconfirmed tail. Collapse a
				// queued cumulative acknowledgement to the retained safe boundary so
				// detach cannot publish a position the server has superseded.
				mutable.pendingAcknowledgementPosition = Math.min(
					mutable.pendingAcknowledgementPosition,
					streamEvent.fromPosition,
				);
				for (const waiter of mutable.acknowledgementWaiters) {
					waiter.position = Math.min(waiter.position, streamEvent.fromPosition);
				}
			}
			const decodedEvent = streamEvent;
			if (decodedEvent.type === 'presentation') mutable.presentation = copyPresentation(decodedEvent);
			if (mutable.listeners.size === 0) {
				// The transport subscription is necessarily live before open() can
				// return its attachment. Preserve that handoff window as replayable
				// initial events so fast shell output cannot disappear.
				if (checkpoint !== undefined && decodedEvent.type === 'output') {
					hydrationBytes += decodedEvent.bytes.byteLength;
					try {
						assertHydrationQueueBytes(hydrationBytes);
					} catch (error) {
						hydrationFailure = error instanceof Error ? error : new Error('terminal hydration queue overflowed');
						return;
					}
				}
				mutable.initialEvents.push(copyEvent(decodedEvent));
			} else {
				for (const listener of mutable.listeners) listener(copyEvent(decodedEvent));
			}
		};
		receiveSubscriptionEvent = processSubscriptionEvent;
		for (const event of pendingSubscriptionEvents.splice(0)) {
			processSubscriptionEvent(event);
		}
		this.attachments.set(key, mutable);
		if (pendingSubscriptionFailure !== undefined) {
			await this.detachMutable(mutable).catch(() => undefined);
			throw pendingSubscriptionFailure;
		}
		if (checkpoint !== undefined) {
			try {
				const hydrated = await this.fetchCheckpoint(request, mutable, checkpoint);
				if (hydrationFailure !== undefined) throw hydrationFailure;
				mutable.initialEvents.unshift(...hydrated);
			} catch (error) {
				await this.detachMutable(mutable).catch(() => undefined);
				throw error;
			}
		}
		return new AttachmentView(this, mutable);
	}

	private async fetchCheckpoint(
		request: TerminalClientAttachRequest,
		mutable: MutableAttachment,
		checkpoint: TerminalPresentationCheckpointMetadata,
	): Promise<readonly TerminalStreamEvent[]> {
		if (typeof this.transport.queryWithBody !== 'function') {
			throw new Error('terminal checkpoint hydration requires binary query support');
		}
		const response = await this.transport.queryWithBody<JsonValue>(
			TERMINAL_PRESENTATION_CHECKPOINT_OPERATION,
			{
				clientId: request.clientId,
				attachmentId: mutable.id,
				checkpointId: checkpoint.checkpointId,
				identity: identityPayload(request),
				...(request.authorization === undefined
					? {}
					: { authorization: authorizationPayload(request.authorization) }),
			},
		);
		const result = 'envelope' in response ? response.envelope.result : response.result;
		if (result === undefined) {
			throw new TypeError('terminal checkpoint response is missing metadata');
		}
		const returned = validateCheckpointMetadata(result, request);
		if (
			returned.checkpointId !== checkpoint.checkpointId ||
			returned.position !== checkpoint.position ||
			returned.headPosition !== checkpoint.headPosition ||
			returned.formatVersion !== checkpoint.formatVersion ||
			returned.stateByteLength !== checkpoint.stateByteLength ||
			returned.tailByteLength !== checkpoint.tailByteLength ||
			returned.byteLength !== checkpoint.byteLength ||
			returned.checkpointDimensions.cols !== checkpoint.checkpointDimensions.cols ||
			returned.checkpointDimensions.rows !== checkpoint.checkpointDimensions.rows ||
			returned.dimensions.cols !== checkpoint.dimensions.cols ||
			returned.dimensions.rows !== checkpoint.dimensions.rows
		) {
			throw new TypeError('terminal checkpoint response does not match its attachment pin');
		}
		if (
			!(response.body instanceof Uint8Array) ||
			response.body.byteLength !== checkpoint.byteLength
		) {
			throw new TypeError('terminal checkpoint body length is invalid');
		}
		const snapshot = response.body.slice(0, checkpoint.stateByteLength);
		const restored: TerminalStreamCheckpointEvent = Object.freeze({
			...checkpoint,
			type: 'checkpoint',
			bytes: snapshot,
		});
		return Object.freeze([
			restored,
			...decodeCheckpointTail(
				result,
				checkpoint,
				response.body.slice(checkpoint.stateByteLength),
			),
		]);
	}

	private async detachMutable(
		mutable: MutableAttachment,
		options: CommandOptions = {},
	): Promise<void> {
		if (mutable.detached !== undefined) return mutable.detached;
		mutable.detached = (async () => {
			// Detach supersedes delivery progress. Pending callers already receive
			// an acknowledgement failure; cleanup must still release the attachment.
			// A lost acknowledgement reply must not hold the detach open.
			if (
				!(await this.settlesWithin(
					this.flushAcknowledgement(mutable),
					this.timings.priorOperationWaitMs,
				))
			)
				recordTerminalStreamDiagnostic('prior_operation_abandoned', {
					operation: 'acknowledgement_flush',
					attachmentId: mutable.id,
					sessionId: mutable.identity.sessionId,
					waitedMs: this.timings.priorOperationWaitMs,
				});
			recordTerminalStreamDiagnostic('detached', {
				attachmentId: mutable.id,
				sessionId: mutable.identity.sessionId,
				position: mutable.position,
				acknowledgedPosition: mutable.acknowledgedPosition,
			});
			mutable.closed = true;
			mutable.unsubscribeEvent();
			try {
				await mutable.subscription.unsubscribe();
			} finally {
				// A late detach of a replaced attachment must not remove the
				// attachment that replaced it.
				const key = clientSessionKey(mutable.clientId, mutable.identity);
				if (this.attachments.get(key) === mutable) this.attachments.delete(key);
				await this.invokeVoid(
					'terminal.detach',
					{
						attachmentId: mutable.id,
						clientId: mutable.clientId,
						identity: identityPayload(mutable.identity),
					},
					options,
				);
			}
		})();
		return mutable.detached;
	}

	async acknowledge(
		mutable: MutableAttachment,
		position: number,
		options: CommandOptions = {},
	): Promise<void> {
		if (mutable.closed) throw new Error('terminal attachment is closed');
		validatePosition(position);
		if (position > mutable.position)
			throw new RangeError(
				'terminal acknowledgement is ahead of the observed output',
			);
		if (position <= mutable.acknowledgedPosition) return;

		// Caller-specific cancellation, deadlines, revisions, and command ids
		// cannot safely be shared with another caller. Preserve those semantics
		// while coalescing the panel's normal acknowledgement path.
		if (hasCommandOptions(options)) {
			await this.flushAcknowledgement(mutable);
			if (position <= mutable.acknowledgedPosition) return;
			await this.sendAcknowledgement(mutable, position, options);
			mutable.acknowledgedPosition = Math.max(
				mutable.acknowledgedPosition,
				position,
			);
			return;
		}

		mutable.pendingAcknowledgementPosition = Math.max(
			mutable.pendingAcknowledgementPosition,
			position,
		);
		const completed = new Promise<void>((resolve, reject) => {
			mutable.acknowledgementWaiters.push({ position, resolve, reject });
		});
		if (
			mutable.acknowledgementTimer === undefined &&
			mutable.acknowledgementInFlight === undefined
		) {
			mutable.acknowledgementTimer = setTimeout(() => {
				mutable.acknowledgementTimer = undefined;
				void this.flushAcknowledgement(mutable).catch(() => undefined);
			}, TERMINAL_ACKNOWLEDGEMENT_INTERVAL_MS);
		}
		return completed;
	}

	private async flushAcknowledgement(mutable: MutableAttachment): Promise<void> {
		if (mutable.acknowledgementTimer !== undefined) {
			clearTimeout(mutable.acknowledgementTimer);
			mutable.acknowledgementTimer = undefined;
		}
		if (mutable.acknowledgementInFlight !== undefined) {
			return mutable.acknowledgementInFlight;
		}
		this.resolveAcknowledgementWaiters(mutable);
		const draining = (async () => {
			while (
				mutable.pendingAcknowledgementPosition > mutable.acknowledgedPosition
			) {
				const position = mutable.pendingAcknowledgementPosition;
				try {
					await this.sendAcknowledgementWithDeadline(mutable, position);
					mutable.acknowledgedPosition = Math.max(
						mutable.acknowledgedPosition,
						position,
					);
					this.resolveAcknowledgementWaiters(mutable);
				} catch (error) {
					const waiters = mutable.acknowledgementWaiters.splice(0);
					mutable.pendingAcknowledgementPosition = mutable.acknowledgedPosition;
					for (const waiter of waiters) waiter.reject(error);
					throw error;
				}
			}
		})();
		mutable.acknowledgementInFlight = draining;
		try {
			await draining;
		} finally {
			if (mutable.acknowledgementInFlight === draining) {
				mutable.acknowledgementInFlight = undefined;
			}
		}
	}

	private resolveAcknowledgementWaiters(mutable: MutableAttachment): void {
		for (let index = mutable.acknowledgementWaiters.length - 1; index >= 0; index -= 1) {
			const waiter = mutable.acknowledgementWaiters[index];
			if (waiter !== undefined && waiter.position <= mutable.acknowledgedPosition) {
				mutable.acknowledgementWaiters.splice(index, 1);
				waiter.resolve();
			}
		}
	}

	/**
	 * The server widens this terminal's stream only on acknowledgement, so one
	 * that is never answered leaves the stream stopped. The deadline is far
	 * beyond a healthy round trip, including time queued behind large uploads
	 * on the same connection. Fail it at the deadline
	 * (whether or not the transport honours the abort) so the panel shows a
	 * retryable error instead of a terminal that silently stops.
	 */
	private sendAcknowledgementWithDeadline(
		mutable: MutableAttachment,
		position: number,
	): Promise<void> {
		const abort = new AbortController();
		return new Promise<void>((resolve, reject) => {
			const cancel = this.startDeadline(
				this.timings.acknowledgementDeadlineMs,
				() => {
					recordTerminalStreamDiagnostic('acknowledgement_timed_out', {
						attachmentId: mutable.id,
						sessionId: mutable.identity.sessionId,
						position,
						deadlineMs: this.timings.acknowledgementDeadlineMs,
					});
					const error = new TerminalAcknowledgementTimeoutError();
					abort.abort(error);
					reject(error);
				},
			);
			this.sendAcknowledgement(mutable, position, { signal: abort.signal }).then(
				() => {
					cancel();
					resolve();
				},
				(error: unknown) => {
					cancel();
					reject(error);
				},
			);
		});
	}

	private sendAcknowledgement(
		mutable: MutableAttachment,
		position: number,
		options: CommandOptions,
	): Promise<void> {
		return this.invokeVoid(
			'terminal.ack',
			{
				attachmentId: mutable.id,
				clientId: mutable.clientId,
				identity: identityPayload(mutable.identity),
				position,
			},
			options,
		);
	}

	async materializeClipboardImage(
		input: {
			readonly identity: TerminalClientIdentity;
			readonly mimeType: string;
			readonly bytes: Uint8Array;
		},
		options: CommandOptions = {},
	): Promise<string> {
		const commandWithBody = this.transport.commandWithBody;
		if (typeof commandWithBody !== 'function') {
			throw new Error(
				'the connected server transport does not support clipboard image upload',
			);
		}
		if (!(input.bytes instanceof Uint8Array) || input.bytes.byteLength === 0)
			throw new TypeError('clipboard image bytes are invalid');
		// Invoke through the transport so a class-based client (TerminayClient,
		// QueryCommandClient) keeps its receiver. An unbound call throws inside the
		// transport and reaches the user only as a failed clipboard image upload.
		const response = await commandWithBody.call(
			this.transport,
			TERMINAL_MATERIALIZE_CLIPBOARD_IMAGE_OPERATION,
			{
				identity: identityPayload(input.identity),
				mimeType: input.mimeType,
			},
			Uint8Array.from(input.bytes),
			options,
		);
		if (isCommandEnvelope(response) && response.ok === false) {
			const detail =
				typeof response.error?.message === 'string' &&
				response.error.message.length > 0
					? `: ${response.error.message}`
					: '';
			throw new Error(
				`terminal operation ${TERMINAL_MATERIALIZE_CLIPBOARD_IMAGE_OPERATION} failed${detail}`,
			);
		}
		const result = isCommandEnvelope(response) ? response.result : response;
		if (
			typeof result !== 'object' ||
			result === null ||
			typeof (result as { path?: unknown }).path !== 'string' ||
			(result as { path: string }).path.length === 0
		)
			throw new Error('clipboard image upload returned no path');
		return (result as { path: string }).path;
	}

	/**
	 * Copy dropped files to the terminal's server and return their server paths,
	 * in order. Each file goes in parts, the next read only once the last is
	 * acknowledged, so nothing here holds a whole file. On any failure or abort
	 * the server is told to remove what arrived.
	 */
	async uploadDroppedFiles(
		identity: TerminalClientIdentity,
		files: readonly TerminalDroppedFile[],
		readPart: (
			file: number,
			offset: number,
			length: number,
		) => Promise<Uint8Array>,
		options: TerminalFileDropOptions = {},
	): Promise<readonly string[]> {
		const commandWithBody = this.transport.commandWithBody;
		if (typeof commandWithBody !== 'function')
			throw new Error(
				'the connected server transport does not support file drops',
			);
		if (
			files.length === 0 ||
			files.length > MAX_TERMINAL_FILE_DROP_FILES ||
			files.some(
				(file) =>
					typeof file.name !== 'string' ||
					file.name.length === 0 ||
					!Number.isSafeInteger(file.size) ||
					file.size < 0,
			)
		)
			throw new TypeError('dropped files are invalid');
		const signal = options.signal;
		const command = signal === undefined ? {} : { signal };
		signal?.throwIfAborted();
		const begun = await this.invoke<JsonValue>(
			TERMINAL_FILE_DROP_OPERATIONS.begin,
			{
				identity: identityPayload(identity),
				files: files.map(({ name, size }) => ({ name, size })),
			},
			command,
		);
		const uploadId =
			typeof begun === 'object' && begun !== null && !Array.isArray(begun)
				? (begun as { uploadId?: unknown }).uploadId
				: undefined;
		if (typeof uploadId !== 'string' || uploadId.length === 0)
			throw new Error('file drop upload returned no upload id');
		const total = files.reduce((sum, file) => sum + file.size, 0);
		let sent = 0;
		try {
			for (const [file, { size }] of files.entries()) {
				for (let offset = 0; offset < size; ) {
					signal?.throwIfAborted();
					const part = await readPart(
						file,
						offset,
						Math.min(MAX_TERMINAL_FILE_DROP_PART_BYTES, size - offset),
					);
					if (
						!(part instanceof Uint8Array) ||
						part.byteLength === 0 ||
						part.byteLength > MAX_TERMINAL_FILE_DROP_PART_BYTES ||
						offset + part.byteLength > size
					)
						throw new Error('the dropped file changed while it was being read');
					signal?.throwIfAborted();
					const response = await commandWithBody.call(
						this.transport,
						TERMINAL_FILE_DROP_OPERATIONS.part,
						{ uploadId, file, offset },
						Uint8Array.from(part),
						command,
					);
					throwIfCommandFailed(TERMINAL_FILE_DROP_OPERATIONS.part, response);
					offset += part.byteLength;
					sent += part.byteLength;
					options.onProgress?.(sent, total);
				}
			}
			signal?.throwIfAborted();
			const finished = await this.invoke<JsonValue>(
				TERMINAL_FILE_DROP_OPERATIONS.finish,
				{ uploadId },
				command,
			);
			const paths =
				typeof finished === 'object' &&
				finished !== null &&
				!Array.isArray(finished)
					? (finished as { paths?: unknown }).paths
					: undefined;
			if (
				!Array.isArray(paths) ||
				paths.length !== files.length ||
				paths.some((path) => typeof path !== 'string' || path.length === 0)
			)
				throw new Error('file drop upload returned no paths');
			return paths as string[];
		} catch (error) {
			// Best effort and unsignalled: the reason for stopping is often that `signal` aborted.
			await this.transport
				.command(TERMINAL_FILE_DROP_OPERATIONS.cancel, { uploadId })
				.catch(() => undefined);
			throw error;
		}
	}

	async write(
		mutable: MutableAttachment,
		data: Uint8Array | string,
		options: TerminalInputWriteOptions = {},
	): Promise<void> {
		if (mutable.closed) throw new Error('terminal attachment is closed');
		const bytes = encodeInput(data);
		const { bracketedPaste, ...commandOptions } = options;
		await this.invokeVoid(
			'terminal.input',
			{
				attachmentId: mutable.id,
				clientId: mutable.clientId,
				identity: identityPayload(mutable.identity),
				dataBase64: encodeBase64(bytes),
				...(bracketedPaste === undefined
					? {}
					: { bracketedPaste: { id: bracketedPaste.id, phase: bracketedPaste.phase } }),
			},
			commandOptions,
		);
	}

	async resize(
		mutable: MutableAttachment,
		dimensions: TerminalDimensions,
		options: CommandOptions = {},
	): Promise<void> {
		if (mutable.closed) throw new Error('terminal attachment is closed');
		const normalized = validateDimensions(dimensions);
		await this.invokeVoid(
			'terminal.resize',
			{
				attachmentId: mutable.id,
				clientId: mutable.clientId,
				identity: identityPayload(mutable.identity),
				...normalized,
			},
			options,
		);
	}

	async changePresentation(mutable: MutableAttachment, mode: 'acquire' | 'renew' | 'takeover' | 'release', options: CommandOptions = {}): Promise<TerminalPresentationState> {
		if (mutable.closed) throw new Error('terminal attachment is closed');
		const state = await this.invoke<TerminalPresentationState>('terminal.presentation', {
			attachmentId: mutable.id,
			clientId: mutable.clientId,
			identity: identityPayload(mutable.identity),
			mode,
		}, options);
		validatePresentation(state, mutable.identity);
		mutable.presentation = copyPresentation(state);
		return mutable.presentation;
	}

	async kill(
		mutable: MutableAttachment,
		signal?: number | string,
		options: CommandOptions = {},
	): Promise<void> {
		if (mutable.closed) throw new Error('terminal attachment is closed');
		if (
			signal !== undefined &&
			((typeof signal !== 'number' && typeof signal !== 'string') ||
				(typeof signal === 'string' &&
					(signal.length === 0 || signal.length > 32)) ||
				(typeof signal === 'number' && !Number.isSafeInteger(signal)))
		)
			throw new TypeError('terminal signal is invalid');
		await this.invokeVoid(
			'terminal.kill',
			{
				attachmentId: mutable.id,
				clientId: mutable.clientId,
				identity: identityPayload(mutable.identity),
				...(signal === undefined ? {} : { signal }),
			},
			options,
		);
	}

	/** Ask the terminal's own server to resolve a selected path. The client
	 * sends only the text; the server resolves it against the session's working
	 * directory and decides how it may be opened. */
	async openPath(
		input: {
			readonly identity: TerminalClientIdentity;
			readonly text: string;
			readonly folderId?: string;
		},
		options: CommandOptions = {},
	): Promise<TerminalOpenPathResult> {
		if (
			typeof input.text !== 'string' ||
			input.text.length === 0 ||
			input.text.length > MAX_TERMINAL_OPEN_PATH_TEXT ||
			input.text.includes('\0')
		)
			throw new TerminalOpenPathError('open_path_invalid', 'That selection is not a path.');
		let response: unknown;
		try {
			response = await this.transport.command<JsonValue>(
				TERMINAL_OPEN_PATH_OPERATIONS.open,
				{
					identity: identityPayload(input.identity),
					text: input.text,
					...(input.folderId === undefined ? {} : { folderId: input.folderId }),
				},
				options,
			);
		} catch (error) {
			throw openPathError(error);
		}
		if (isCommandEnvelope(response) && response.ok === false)
			throw openPathError(response.error);
		const result = isCommandEnvelope(response) ? response.result : response;
		return validateOpenPathResult(result);
	}

	/** Give back a grant once its tab has closed. Unknown grants are ignored. */
	async releasePath(
		input: { readonly projectId: string; readonly grantId: string },
		options: CommandOptions = {},
	): Promise<void> {
		await this.invokeVoid(
			TERMINAL_OPEN_PATH_OPERATIONS.release,
			{ projectId: input.projectId, grantId: input.grantId },
			options,
		);
	}

	private async invoke<T>(
		operation: string,
		payload: JsonValue,
		options: CommandOptions = {},
	): Promise<T> {
		const response = await this.transport.command<JsonValue>(
			operation,
			payload,
			options,
		);
		if (isCommandEnvelope(response)) {
			throwIfCommandFailed(operation, response);
			if (response.result === undefined)
				throw new Error(`terminal operation ${operation} returned no result`);
			return response.result as T;
		}
		return response as T;
	}

	private async invokeVoid(
		operation: string,
		payload: JsonValue,
		options: CommandOptions = {},
	): Promise<void> {
		const response = await this.transport.command<JsonValue>(
			operation,
			payload,
			options,
		);
		if (isCommandEnvelope(response) && response.ok === false) {
			const detail =
				typeof response.error?.message === 'string' &&
				response.error.message.length > 0
					? `: ${response.error.message}`
					: '';
			throw new Error(`terminal operation ${operation} failed${detail}`);
		}
	}
}

const GRANT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

function validateOpenPathResult(value: unknown): TerminalOpenPathResult {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw new TypeError('open path response is invalid');
	const record = value as Record<string, unknown>;
	const path = record.path;
	if (typeof path !== 'string' || path.length === 0 || path.length > 4096 || path.includes('\0'))
		throw new TypeError('open path response path is invalid');
	if (record.kind === 'folder') return Object.freeze({ kind: 'folder', path });
	if (
		record.kind === 'grant' &&
		typeof record.grantId === 'string' &&
		GRANT_ID_PATTERN.test(record.grantId)
	)
		return Object.freeze({ kind: 'grant', grantId: record.grantId, path });
	throw new TypeError('open path response is invalid');
}

function openPathError(error: unknown): TerminalOpenPathError {
	if (error instanceof TerminalOpenPathError) return error;
	const record = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : {};
	// The server's precise reason rides in details; code is the generic class.
	const details =
		typeof record.details === 'object' && record.details !== null
			? (record.details as Record<string, unknown>)
			: {};
	const reason = typeof details.reason === 'string' && details.reason.startsWith('open_path_') ? details.reason : undefined;
	const code = reason ?? (typeof record.code === 'string' ? record.code : 'open_path_failed');
	const message =
		typeof record.message === 'string' && record.message.length > 0
			? record.message
			: 'The file could not be opened.';
	return new TerminalOpenPathError(code, message);
}

function throwIfCommandFailed(operation: string, response: unknown): void {
	if (!isCommandEnvelope(response) || response.ok !== false) return;
	const detail =
		typeof response.error?.message === 'string' &&
		response.error.message.length > 0
			? `: ${response.error.message}`
			: '';
	throw new Error(`terminal operation ${operation} failed${detail}`);
}

class AttachmentView implements TerminalClientAttachment {
	constructor(
		private readonly owner: TerminayTerminalClient,
		private readonly mutable: MutableAttachment,
	) {}
	get attachmentId(): string {
		return this.mutable.id;
	}
	get identity(): TerminalClientIdentity {
		return this.mutable.identity;
	}
	get initialEvents(): readonly TerminalStreamEvent[] {
		return this.mutable.initialEvents;
	}
	get position(): number {
		return this.mutable.position;
	}
	get closed(): boolean {
		return this.mutable.closed;
	}
	get presentation(): TerminalPresentationState { return this.mutable.presentation; }
	get degraded(): TerminalSessionDegradation | undefined {
		return this.mutable.degraded;
	}
	get pathQuoting(): TerminalPathQuoting {
		return this.mutable.pathQuoting;
	}
	onEvent(listener: (event: TerminalStreamEvent) => void): () => void {
		if (typeof listener !== 'function')
			throw new TypeError('terminal event listener must be a function');
		this.mutable.listeners.add(listener);
		return () => this.mutable.listeners.delete(listener);
	}
	ack(position: number, options: CommandOptions = {}): Promise<void> {
		return this.owner.acknowledge(this.mutable, position, options);
	}
	write(
		data: Uint8Array | string,
		options: TerminalInputWriteOptions = {},
	): Promise<void> {
		return this.owner.write(this.mutable, data, options);
	}
	resize(
		dimensions: TerminalDimensions,
		options: CommandOptions = {},
	): Promise<void> {
		return this.owner.resize(this.mutable, dimensions, options);
	}
	changePresentation(mode: 'acquire' | 'renew' | 'takeover' | 'release', options: CommandOptions = {}): Promise<TerminalPresentationState> {
		return this.owner.changePresentation(this.mutable, mode, options);
	}
	kill(signal?: number | string, options: CommandOptions = {}): Promise<void> {
		return this.owner.kill(this.mutable, signal, options);
	}
	detach(options: CommandOptions = {}): Promise<void> {
		return this.owner.detach(this, options);
	}
}

function isCommandEnvelope(
	value: unknown,
): value is ClientCommandResult<JsonValue> {
	return (
		typeof value === 'object' &&
		value !== null &&
		'ok' in value &&
		'commandId' in value
	);
}

function hasCommandOptions(options: CommandOptions): boolean {
	return (
		options.commandId !== undefined ||
		options.expectedRevision !== undefined ||
		options.deadlineMs !== undefined ||
		options.signal !== undefined
	);
}

function validateAttachResult(value: TerminalAttachResult): void {
	if (
		typeof value !== 'object' ||
		value === null ||
		typeof value.attachmentId !== 'string' ||
		value.attachmentId.length === 0 ||
		!Number.isSafeInteger(value.fromPosition) ||
		!Number.isSafeInteger(value.position)
	)
		throw new TypeError('terminal attach result is invalid');
	if (value.presentation !== undefined) validatePresentation(value.presentation, undefined);
	if (value.checkpoint !== undefined) validateCheckpointMetadata(value.checkpoint, undefined);
	if (value.degraded !== undefined && value.degraded !== 'tmp-unusable')
		throw new TypeError('terminal attach degradation is invalid');
}

function decodeCheckpointTail(
	value: JsonValue,
	checkpoint: TerminalPresentationCheckpointMetadata,
	bytes: Uint8Array,
): readonly TerminalStreamEvent[] {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		throw new TypeError('terminal checkpoint response metadata is invalid');
	}
	const { tail, allowQueryReply } = value as Record<string, unknown>;
	if (!Array.isArray(tail)) throw new TypeError('terminal checkpoint tail is invalid');
	const result: TerminalStreamEvent[] = [];
	let position = checkpoint.position;
	let offset = 0;
	for (const item of tail) {
		if (typeof item !== 'object' || item === null || Array.isArray(item)) {
			throw new TypeError('terminal checkpoint tail is invalid');
		}
		const event = item as Record<string, unknown>;
		if (event.type === 'output') {
			const eventPosition = safePosition(event.position, 'terminal checkpoint tail position');
			const nextPosition = safePosition(event.nextPosition, 'terminal checkpoint tail position');
			const byteLength = safePosition(event.byteLength, 'terminal checkpoint tail length');
			if (eventPosition !== position || nextPosition <= position || nextPosition - position !== byteLength || offset + byteLength > bytes.byteLength) {
				throw new TypeError('terminal checkpoint tail is not contiguous');
			}
			result.push(Object.freeze({
				serverId: checkpoint.serverId,
				projectId: checkpoint.projectId,
				sessionId: checkpoint.sessionId,
				type: 'output',
				position,
				nextPosition,
				bytes: bytes.slice(offset, offset + byteLength),
				replay: true,
				...(allowQueryReply === false ? { allowQueryReply } : {}),
			}));
			position = nextPosition;
			offset += byteLength;
			continue;
		}
		if (event.type === 'resize') {
			const eventPosition = safePosition(event.position, 'terminal checkpoint resize position');
			if (eventPosition !== position) throw new TypeError('terminal checkpoint resize is not ordered');
			result.push(Object.freeze({
				serverId: checkpoint.serverId,
				projectId: checkpoint.projectId,
				sessionId: checkpoint.sessionId,
				type: 'checkpoint_resize',
				position,
				dimensions: validateDimensions(event.dimensions as TerminalDimensions),
			}));
			continue;
		}
		throw new TypeError('terminal checkpoint tail event is invalid');
	}
	if (position !== checkpoint.headPosition || offset !== bytes.byteLength) {
		throw new TypeError('terminal checkpoint tail boundary is invalid');
	}
	return Object.freeze(result);
}

function validateCheckpointMetadata(
	value: unknown,
	identity: TerminalClientIdentity | undefined,
): TerminalPresentationCheckpointMetadata {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		throw new TypeError('terminal checkpoint metadata is invalid');
	}
	const candidate = value as Record<string, unknown>;
	if (
		!isBoundedIdentity(candidate.checkpointId) ||
		!Number.isSafeInteger(candidate.position) ||
		(candidate.position as number) < 0 ||
		!Number.isSafeInteger(candidate.headPosition) ||
		(candidate.headPosition as number) < (candidate.position as number) ||
		!Number.isSafeInteger(candidate.formatVersion) ||
		(candidate.formatVersion as number) <= 0 ||
		!Number.isSafeInteger(candidate.stateByteLength) ||
		(candidate.stateByteLength as number) < 0 ||
		(candidate.stateByteLength as number) > 8 * 1024 * 1024 ||
		!Number.isSafeInteger(candidate.tailByteLength) ||
		(candidate.tailByteLength as number) < 0 ||
		(candidate.tailByteLength as number) > 8 * 1024 * 1024 ||
		(candidate.tailByteLength as number) !==
			(candidate.headPosition as number) - (candidate.position as number) ||
		!Number.isSafeInteger(candidate.byteLength) ||
		(candidate.byteLength as number) !== (candidate.stateByteLength as number) + (candidate.tailByteLength as number) ||
		(candidate.byteLength as number) > 8 * 1024 * 1024 ||
		!Number.isSafeInteger(candidate.expiresAt) ||
		(candidate.expiresAt as number) <= 0
	) {
		throw new TypeError('terminal checkpoint metadata is invalid');
	}
	if (
		typeof candidate.serverId !== 'string' ||
		typeof candidate.projectId !== 'string' ||
		typeof candidate.sessionId !== 'string'
	) {
		throw new TypeError('terminal checkpoint identity is invalid');
	}
	const checkpointIdentity: TerminalClientIdentity = {
		serverId: candidate.serverId,
		projectId: candidate.projectId,
		sessionId: candidate.sessionId,
	};
	validateIdentity(checkpointIdentity);
	if (
		identity !== undefined &&
		(checkpointIdentity.serverId !== identity.serverId ||
			checkpointIdentity.projectId !== identity.projectId ||
			checkpointIdentity.sessionId !== identity.sessionId)
	) {
		throw new TypeError('terminal checkpoint identity is invalid');
	}
	const checkpointDimensions = validateDimensions(candidate.checkpointDimensions as TerminalDimensions);
	const dimensions = validateDimensions(candidate.dimensions as TerminalDimensions);
	return Object.freeze({
		serverId: checkpointIdentity.serverId,
		projectId: checkpointIdentity.projectId,
		sessionId: checkpointIdentity.sessionId,
		checkpointId: candidate.checkpointId as string,
		position: candidate.position as number,
		headPosition: candidate.headPosition as number,
		checkpointDimensions,
		dimensions,
		formatVersion: candidate.formatVersion as number,
		stateByteLength: candidate.stateByteLength as number,
		tailByteLength: candidate.tailByteLength as number,
		byteLength: candidate.byteLength as number,
		expiresAt: candidate.expiresAt as number,
	});
}

function assertHydrationQueueBytes(bytes: number): void {
	if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes > MAX_TERMINAL_HYDRATION_QUEUE_BYTES) {
		throw new RangeError('terminal hydration queue exceeds its byte limit');
	}
}

function validatePresentation(value: unknown, identity: TerminalClientIdentity | undefined): asserts value is TerminalPresentationState {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError('terminal presentation state is invalid');
	const candidate = value as Record<string, unknown>;
	if (!Number.isSafeInteger(candidate.revision) || (candidate.revision as number) < 0 || (candidate.role !== 'controller' && candidate.role !== 'read_only')) throw new TypeError('terminal presentation state is invalid');
	if (identity !== undefined && (candidate.serverId !== identity.serverId || candidate.projectId !== identity.projectId || candidate.sessionId !== identity.sessionId)) throw new TypeError('terminal presentation identity is invalid');
	if (candidate.holder !== undefined) {
		const holder = candidate.holder as Record<string, unknown>;
		if (typeof holder !== 'object' || holder === null || !isBoundedIdentity(holder.clientId) || !isBoundedIdentity(holder.attachmentId) || !Number.isSafeInteger(holder.leaseExpiresAt)) throw new TypeError('terminal presentation holder is invalid');
	}
}

function validateCreatedSession(value: TerminalClientSession): void {
	validateIdentity(value);
	if (
		typeof value.cwd !== 'string' ||
		value.cwd.length === 0 ||
		!Number.isSafeInteger(value.createdAt) ||
		!Number.isSafeInteger(value.outputPosition) ||
		!Number.isSafeInteger(value.replayFrom) ||
		(value.status !== 'running' &&
			value.status !== 'exited' &&
			value.status !== 'interrupted')
	)
		throw new TypeError('created terminal session is invalid');
	validateDimensions(value.dimensions);
	if (
		value.pid !== undefined &&
		(!Number.isSafeInteger(value.pid) || value.pid <= 0)
	)
		throw new TypeError('created terminal pid is invalid');
	if (value.degraded !== undefined && value.degraded !== 'tmp-unusable')
		throw new TypeError('terminal degradation is invalid');
	if (value.launch !== undefined) {
		const launch = value.launch;
		if (
			!isBoundedIdentity(launch.profileId) ||
			!boundedWireText(launch.profileName, 256) ||
			!boundedWireText(launch.targetSummary, 256) ||
			![launch.profileRevision, launch.workspaceRevision, launch.settingsRevision].every(
				(revision) => Number.isSafeInteger(revision) && revision >= 0,
			) ||
			(launch.icon !== undefined && !boundedWireText(launch.icon, 128)) ||
			(launch.color !== undefined && !boundedWireText(launch.color, 128))
		)
			throw new TypeError('created terminal launch metadata is invalid');
	}
}

function boundedWireText(value: unknown, maximum: number): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= maximum && !value.includes('\0');
}

function isBoundedIdentity(value: unknown): value is string {
	return typeof value === 'string' && value.length > 0 && value.length <= 128 && !hasInvalidIdentityCharacters(value);
}

function decodeEvent(
	event: TerminalWireEvent | JsonValue,
	identity: TerminalClientIdentity,
	body: Uint8Array | undefined,
): TerminalStreamEvent {
	if (typeof event !== 'object' || event === null || Array.isArray(event))
		throw new TypeError('terminal event is invalid');
	const candidate = event as Record<string, unknown>;
	if (
		candidate.serverId !== identity.serverId ||
		candidate.projectId !== identity.projectId ||
		candidate.sessionId !== identity.sessionId
	)
		throw new Error('terminal event identity mismatch');
	const type = candidate.type;
	if (type === 'output') {
		const position = safePosition(
			candidate.position,
			'terminal output position',
		);
		const nextPosition = safePosition(
			candidate.nextPosition,
			'terminal output position',
		);
		if (nextPosition <= position)
			throw new TypeError('terminal output position is invalid');
		const bytes =
			body === undefined
				? decodeBase64(
						typeof candidate.bytes === 'string' ? candidate.bytes : '',
					)
				: new Uint8Array(body);
		if (bytes.byteLength !== nextPosition - position)
			throw new TypeError('terminal output length does not match its position');
		return Object.freeze({
			...identity,
			type: 'output',
			position,
			nextPosition,
			bytes,
			replay: candidate.replay === true,
			...(typeof candidate.allowQueryReply === 'boolean'
				? { allowQueryReply: candidate.allowQueryReply }
				: {}),
		});
	}
	if (type === 'exit') {
		if (
			!Number.isSafeInteger(candidate.exitCode) ||
			(typeof candidate.signal !== 'number' && candidate.signal !== null)
		)
			throw new TypeError('terminal exit event is invalid');
		return Object.freeze({
			...identity,
			type: 'exit',
			exitCode: candidate.exitCode as number,
			signal: candidate.signal as number | null,
			...(typeof candidate.reason === 'string'
				? { reason: candidate.reason }
				: {}),
			...(typeof candidate.at === 'number' ? { at: candidate.at } : {}),
		});
	}
	if (type === 'skip') {
		const fromPosition = safePosition(
			candidate.fromPosition,
			'terminal skip position',
		);
		const toPosition = safePosition(
			candidate.toPosition,
			'terminal skip position',
		);
		const reason: TerminalSkipReason =
			candidate.reason === 'attachment_closed' || candidate.reason === 'hydration'
				? candidate.reason
				: 'congestion';
		return Object.freeze({
			...identity,
			type: 'skip',
			fromPosition,
			toPosition,
			reason,
		});
	}
	if (type === 'dimensions') {
		const dimensions = validateDimensions({ cols: candidate.cols as number, rows: candidate.rows as number });
		return Object.freeze({ ...identity, type: 'dimensions', ...dimensions });
	}
	if (type === 'presentation') {
		validatePresentation(candidate, identity);
		return Object.freeze({ ...copyPresentation(candidate as unknown as TerminalPresentationState), type: 'presentation', ...(typeof candidate.action === 'string' ? { action: candidate.action } : {}) });
	}
	if (type === 'presentation_unavailable') {
		return Object.freeze({ ...identity, type: 'presentation_unavailable', requestedFromPosition: safePosition(candidate.requestedFromPosition, 'terminal presentation position'), replayFrom: safePosition(candidate.replayFrom, 'terminal presentation position'), outputPosition: safePosition(candidate.outputPosition, 'terminal presentation position') });
	}
	throw new TypeError('unknown terminal event type');
}

function tryDecodeEvent(
	event: TerminalWireEvent | JsonValue,
	identity: TerminalClientIdentity,
	body: Uint8Array | undefined,
): TerminalStreamEvent | undefined {
	try {
		return decodeEvent(event, identity, body);
	} catch (error) {
		if (
			error instanceof Error &&
			error.message === 'terminal event identity mismatch'
		) {
			return undefined;
		}
		throw error;
	}
}

/**
 * Classify one event against the position this display has actually reached.
 *
 * This never throws. A gap used to raise here and be swallowed by the caller,
 * which left the terminal silent for the rest of its life on an otherwise
 * healthy connection; the caller now has to handle every verdict explicitly.
 */
/**
 * Whether a skip means this display must re-hydrate.
 *
 * A gap established while attaching is already covered by the position the
 * attachment starts from, and re-attaching reproduces the same boundary, so
 * treating it as a recovery signal makes hydration re-arm itself: the terminal
 * never paints again while its connection stays busy and healthy. Only a live
 * display that fell behind has anything to recover.
 */
export function isRecoverableSkip(event: TerminalStreamEvent): boolean {
	return event.type === 'skip' && event.reason !== 'hydration';
}

/**
 * Turn a server-side ordering fault into an explicit local skip.
 *
 * The previous behaviour raised here, and the raise was captured into a
 * variable that nothing read again once the attachment was open, so a single
 * gap silenced the terminal permanently while every layer still reported
 * healthy. Recovery must be the loud path, not the swallowed one.
 */
function reportStreamGap(
	mutable: { readonly id: string; readonly position: number },
	event: TerminalStreamOutputEvent,
): TerminalStreamSkipEvent {
	const detail = {
		attachmentId: mutable.id,
		expected: mutable.position,
		received: event.position,
	};
	recordTerminalStreamDiagnostic('stream_gap', detail);
	console.warn('[terminay-terminal] terminal output stream gap', detail);
	return Object.freeze({
		...copyIdentity(event),
		type: 'skip',
		fromPosition: mutable.position,
		toPosition: Math.max(mutable.position, event.nextPosition),
		reason: 'attachment_closed',
	});
}

function classifyEvent(
	event: TerminalStreamEvent,
	position: number,
): 'accept' | 'duplicate' | 'gap' {
	if (event.type !== 'output') return 'accept';
	if (event.nextPosition <= position) return 'duplicate';
	if (event.position !== position) return 'gap';
	return 'accept';
}

function pendingOutputByteLength(
	event: ClientEvent<TerminalWireEvent>,
	identity: TerminalClientIdentity,
	clientId: string,
): number {
	if (
		typeof event.payload !== 'object' ||
		event.payload === null ||
		Array.isArray(event.payload)
	)
		return 0;
	const candidate = event.payload as unknown as Record<string, unknown>;
	if (
		candidate.type !== 'output' ||
		candidate.clientId !== clientId ||
		candidate.serverId !== identity.serverId ||
		candidate.projectId !== identity.projectId ||
		candidate.sessionId !== identity.sessionId
	)
		return 0;
	if (event.body instanceof Uint8Array) return event.body.byteLength;
	// Counting the encoded representation deliberately overestimates decoded
	// bytes and avoids allocating attacker-controlled base64 during handoff.
	return typeof candidate.bytes === 'string' ? candidate.bytes.length : 0;
}

function eventBelongsToAttachment(
	payload: unknown,
	mutable: MutableAttachment,
): boolean {
	if (typeof payload !== 'object' || payload === null || Array.isArray(payload))
		return false;
	const candidate = payload as Record<string, unknown>;
	if (candidate.attachmentId !== mutable.id) return false;
	if (candidate.clientId !== mutable.clientId) return false;
	if (candidate.serverId !== mutable.identity.serverId) return false;
	if (candidate.projectId !== mutable.identity.projectId) return false;
	if (candidate.sessionId !== mutable.identity.sessionId) return false;
	// The journal subscription is broader than one attachment. Only an event
	// that claims this exact attachment reaches the strict terminal decoder;
	// unrelated or auxiliary journal payloads must not tear down the panel.
	return true;
}

function copyPresentation(value: TerminalPresentationState): TerminalPresentationState {
	return Object.freeze({ serverId: value.serverId, projectId: value.projectId, sessionId: value.sessionId, revision: value.revision, role: value.role, ...(value.holder === undefined ? {} : { holder: Object.freeze({ ...value.holder }) }) });
}

function copyEvent(event: TerminalStreamEvent): TerminalStreamEvent {
	return event.type === 'output' || event.type === 'checkpoint'
		? { ...event, bytes: new Uint8Array(event.bytes) }
		: { ...event };
}

function identityPayload(value: TerminalClientIdentity): {
	readonly [key: string]: JsonValue;
} {
	return {
		serverId: value.serverId,
		projectId: value.projectId,
		sessionId: value.sessionId,
	};
}

function copyIdentity(value: TerminalClientIdentity): TerminalClientIdentity {
	return {
		serverId: value.serverId,
		projectId: value.projectId,
		sessionId: value.sessionId,
	};
}

function authorizationPayload(value: TerminalClientAuthorization): {
	readonly [key: string]: JsonValue;
} {
	return {
		...identityPayload(value),
		...(value.clientId === undefined ? {} : { clientId: value.clientId }),
		...(value.scope === undefined ? {} : { scope: value.scope }),
	};
}

function clientSessionKey(
	clientId: string,
	identity: TerminalClientIdentity,
): string {
	return `${clientId}\u0000${identity.serverId}\u0000${identity.projectId}\u0000${identity.sessionId}`;
}

function validateIdentity(value: TerminalClientIdentity): void {
	for (const name of ['serverId', 'projectId', 'sessionId'] as const) {
		const part = value[name];
		if (
			typeof part !== 'string' ||
			part.length === 0 ||
			part.length > 128 ||
			hasInvalidIdentityCharacters(part)
		)
			throw new TypeError(`terminal ${name} is invalid`);
	}
}

/**
 * An attachment has one canonical server/project/session identity.  Earlier
 * compatibility callers could carry a second identity in `authorization`,
 * which made a terminal-only remote path appear to have its own authority.
 * Keep optional authorization metadata, but never serialize conflicting
 * identity fields to the server protocol.
 */
function validateAuthorizationForIdentity(
	authorization: TerminalClientAuthorization | undefined,
	identity: TerminalClientIdentity,
): void {
	if (authorization === undefined) return;
	validateIdentity(authorization);
	if (
		authorization.serverId !== identity.serverId ||
		authorization.projectId !== identity.projectId ||
		authorization.sessionId !== identity.sessionId
	) {
		throw new TypeError(
			'terminal authorization identity must match the attachment identity',
		);
	}
	if (authorization.clientId !== undefined)
		validateClientId(authorization.clientId);
	if (
		authorization.scope !== undefined &&
		authorization.scope !== 'none' &&
		authorization.scope !== 'read' &&
		authorization.scope !== 'write' &&
		authorization.scope !== 'admin'
	) {
		throw new TypeError('terminal authorization scope is invalid');
	}
}

function validateClientId(value: string): void {
	if (
		typeof value !== 'string' ||
		!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value)
	)
		throw new TypeError('terminal clientId is invalid');
}

function hasInvalidIdentityCharacters(value: string): boolean {
	for (let index = 0; index < value.length; index += 1) {
		const code = value.charCodeAt(index);
		if (code <= 0x1f || code === 0x7f) return true;
	}
	return false;
}

function validatePosition(value: number): void {
	if (!Number.isSafeInteger(value) || value < 0)
		throw new RangeError(
			'terminal position must be a non-negative safe integer',
		);
}

function validateDimensions(value: TerminalDimensions): TerminalDimensions {
	if (
		typeof value !== 'object' ||
		value === null ||
		!Number.isSafeInteger(value.cols) ||
		!Number.isSafeInteger(value.rows) ||
		value.cols < 2 ||
		value.cols > 1_000 ||
		value.rows < 1 ||
		value.rows > 1_000
	)
		throw new RangeError('terminal dimensions are invalid');
	return Object.freeze({ cols: value.cols, rows: value.rows });
}

function encodeInput(value: Uint8Array | string): Uint8Array {
	const bytes =
		typeof value === 'string' ? new TextEncoder().encode(value) : value;
	if (
		!(bytes instanceof Uint8Array) ||
		bytes.byteLength === 0 ||
		bytes.byteLength > 1_048_576
	)
		throw new RangeError('terminal input is invalid');
	return bytes.slice();
}

function encodeBase64(value: Uint8Array): string {
	let binary = '';
	for (const byte of value) binary += String.fromCharCode(byte);
	return btoa(binary);
}

function safePosition(value: unknown, message: string): number {
	if (!Number.isSafeInteger(value) || (value as number) < 0)
		throw new TypeError(`${message} is invalid`);
	return value as number;
}

function decodeBase64(value: string): Uint8Array {
	if (
		value.length % 4 !== 0 ||
		!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(
			value,
		)
	)
		throw new TypeError('terminal output bytes are not valid base64');
	const binary = atob(value);
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index += 1)
		bytes[index] = binary.charCodeAt(index);
	return bytes;
}
