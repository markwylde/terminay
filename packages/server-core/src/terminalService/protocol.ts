import {
	type JsonValue,
	TERMINAL_OPEN_PATH_OPERATIONS,
	type TerminalBracketedPasteChunk,
} from '@terminay/protocol';
import {
	checkpointCatchupBytes,
	DEFAULT_MAX_TERMINAL_UNCONFIRMED_BYTES,
} from '../outboundDelivery.js';
import { recordStreamDiagnostic } from '../streamDiagnostics.js';
import type {
	CommandRequest,
	OperationRegistries,
	OrderedEventJournalLike,
	QueryRequest,
} from '../types.js';
import { type TerminalAttachment, TerminalServiceAdapter } from './adapter.js';
import {
	TERMINAL_MATERIALIZE_CLIPBOARD_IMAGE_OPERATION,
	writeClipboardImage,
} from './clipboardImage.js';
import { TerminalServiceError } from './errors.js';
import { resolveSelectedPath } from './openPath.js';
import type { TerminalPathGrantRegistry } from './pathGrants.js';
import {
	MAX_TERMINAL_FILE_DROP_PART_BYTES,
	TERMINAL_FILE_DROP_OPERATIONS,
	TerminalFileDrops,
} from './fileDrop.js';
import {
	type TerminalInputSource,
	TerminalInputSourceAdapter,
} from './inputSources.js';
import {
	launcherCommandLine,
	launcherPromptShellProblem,
	normaliseLauncherPrompt,
	type TerminalLauncherRegistry,
} from './launchers.js';
import type { TerminalCommandDefaultRegistry } from './commandDefaults.js';
import type { TerminalLaunchResolver } from './launchResolver.js';
import type {
	TerminalPresentationCheckpointAuthority,
	TerminalPresentationCheckpointMetadata,
	TerminalPresentationCheckpointTailEvent,
} from './presentationCheckpoint.js';
import {
	TerminalPresentationLeaseAuthority,
	type TerminalPresentationLeaseState,
} from './presentationLease.js';
import { type BeforeTerminalSpawn, TerminalService } from './service.js';
import type {
	TerminalAuthorization,
	TerminalEvent,
	TerminalIdentity,
	TerminalSessionSnapshot,
} from './types.js';

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const MAX_INPUT_BYTES = 1024 * 1024;
// Terminal replay is base64-encoded in the command-result header. Keep the raw
// replay below half of the default 64 KiB header budget so the envelope and
// metadata cannot turn a valid attach into a protocol-limit failure.
const MAX_INITIAL_REPLAY_BYTES = 32 * 1024;
// node-pty commonly reports one kernel read as many small callbacks. Keep a
// live frame below half the default header limit so the base64 fallback for a
// legacy client remains a valid protocol envelope as well.
const MAX_LIVE_OUTPUT_BODY_BYTES = 32 * 1024;
const TERMINAL_EVENT = 'terminal';
export const TERMINAL_PRESENTATION_CHECKPOINT_OPERATION =
	'terminal.presentation-checkpoint';
const INITIAL_PRESENTATION_RESERVATION_MS = 10_000;

export interface TerminalOperationRegistryOptions {
	readonly service: TerminalService;
	/** Canonical privileged launch boundary. Hosts without profiles may omit it
	 * only for compatibility tests and must provide fully trusted create data. */
	readonly launchResolver?: TerminalLaunchResolver;
	/** @internal Explicit escape hatch for low-level PTY protocol tests only. */
	readonly allowUnresolvedTestSessions?: boolean;
	readonly attachments?: TerminalServiceAdapter;
	readonly inputSources?: TerminalInputSourceAdapter;
	readonly presentations?: TerminalPresentationLeaseAuthority;
	/** Optional bounded, server-owned fresh-emulator recovery authority. */
	readonly checkpoints?: TerminalPresentationCheckpointAuthority;
	/** The journal must also be installed on the transport's server core. */
	readonly eventJournal: OrderedEventJournalLike;
	/** Presentation-lane unconfirmed-bytes bound. Catch-up is half of this. */
	readonly maxTerminalUnconfirmedBytes?: number;
	/** Reconcile a newly-created PTY with other server-owned authorities before
	 * its identity is returned to the client. */
	readonly onSessionCreated?: (snapshot: TerminalSessionSnapshot) => void;
	/** Server-owned work at the PTY creation boundary, with optional rollback. */
	readonly beforeSessionSpawn?: (
		launch: Parameters<BeforeTerminalSpawn>[0],
	) => (() => void) | undefined;
	/** Refuse a creation before any PTY is spawned, for example when the
	 * target project is at a server-owned terminal limit. Throws to refuse. */
	readonly beforeSessionCreate?: (
		request: CommandRequest,
		projectId: string,
	) => void;
	/** Remember, until `onSessionCreated` reads it, which folder of its project
	 * a terminal about to be spawned belongs in. `undefined` forgets it. */
	readonly placeSession?: (
		sessionId: string,
		folderId: string | undefined,
	) => void;
	/** Whether a project's terminals are withheld from this connection (for
	 * example the automation space for a client without `automations.v1`).
	 * A hidden project's sessions are never listed, attached, or controlled. */
	readonly isProjectHidden?: (
		request: CommandRequest | QueryRequest,
		projectId: string,
	) => boolean;
	/**
	 * Whether an exited session is still retained for viewing — for example a
	 * kept automation run terminal whose panel stays open until a person
	 * closes it. Only such a session accepts a `readOnly` attach, which
	 * replays its bounded retained output and its exit and never controls it.
	 */
	readonly retainsExitedSession?: (identity: TerminalIdentity) => boolean;
	/** Server-owned clipboard scratch directory. Defaults to `terminay-clipboard` under the per-account scratch root. */
	readonly clipboardScratchDirectory?: string;
	/** Server-owned file drop scratch directory (ADR-0113). Defaults to
	 * `terminay-drops` under the per-account scratch root. */
	readonly fileDropDirectory?: string;
	/**
	 * The launchers this server offers (ADR-0073). Without it a create that
	 * names a launcher is refused and the launcher list is empty.
	 */
	readonly launchers?: Pick<TerminalLauncherRegistry, 'list' | 'target'>;
	/**
	 * The terminal command defaults this server applies (ADR-0081). A launcher
	 * types the flags of the default whose command is its program's file name.
	 */
	readonly commandDefaults?: Pick<
		TerminalCommandDefaultRegistry,
		'argsForExecutable' | 'commandEnvironmentForExecutable'
	>;
	/** Remember, until `onSessionCreated` reads it, the default name a terminal
	 * about to be spawned starts with. `undefined` forgets it. */
	readonly nameSession?: (sessionId: string, title: string | undefined) => void;
	/**
	 * The server's terminal-path read grants (ADR-0160). With it the registry
	 * serves `terminal.open-path` and `terminal.open-path-release`; without it
	 * neither is registered.
	 */
	readonly pathGrants?: TerminalPathGrantRegistry;
	/**
	 * The canonical root a selected path is "inside" for a terminal panel: the
	 * root of the folder the panel belongs to, or the project's root without a
	 * folder. Null when there is none. A file outside it is opened through a
	 * grant.
	 */
	readonly openPathRoot?: (
		projectId: string,
		folderId: string | undefined,
		signal?: AbortSignal,
	) => Promise<string | null>;
	/** The server account's home directory, for `~`. Defaults to the OS's. */
	readonly homeDirectory?: string;
}

/** Spawn a resolved terminal, telling the host first which folder its panel
 * belongs in. A spawn that fails leaves no placement behind. */
async function createPlacedSession(
	options: TerminalOperationRegistryOptions,
	launch: Parameters<TerminalService['createResolvedSession']>[0],
	folderId: string | undefined,
	beforeSpawn?: BeforeTerminalSpawn,
): ReturnType<TerminalService['createResolvedSession']> {
	if (folderId === undefined)
		return options.service.createResolvedSession(launch, beforeSpawn);
	options.placeSession?.(launch.identity.sessionId, folderId);
	try {
		return await options.service.createResolvedSession(launch, beforeSpawn);
	} catch (error) {
		options.placeSession?.(launch.identity.sessionId, undefined);
		throw error;
	}
}

export interface TerminalOperationRegistry {
	readonly operations: OperationRegistries;
	/**
	 * Detach the protocol attachments owned by one connection without touching
	 * the PTY. Another live connection authenticated by the same client keeps
	 * its own attachments, leases, and checkpoints.
	 */
	readonly closeConnection: (connectionId: string) => void;
	/**
	 * End everything bound to an identity retired by a move to another project:
	 * attachments (each is told its stream closed), the presentation lease,
	 * checkpoint pins, resize ownership, and any initial-presentation
	 * reservation. The PTY is never affected. Call before the terminal service
	 * itself is re-homed.
	 */
	readonly retireIdentity: (retired: TerminalIdentity) => void;
	/** Stop publishing obsolete raw output for one congested presentation. */
	readonly suppressOutput: (attachmentId: string, connectionId: string) => void;
	/** The client holding one session's interactive presentation lease now. */
	readonly presentationHolder: (
		identity: Pick<TerminalIdentity, 'projectId' | 'sessionId'>,
	) =>
		| {
				readonly clientId: string;
				readonly attachmentId: string;
				/** The connection that made the attachment holding the lease. */
				readonly connectionId?: string;
		  }
		| undefined;
	/**
	 * E2E only: a client with no attachment takes one session's presentation
	 * lease, as another device taking control would, or releases it. Every
	 * attachment hears it as an ordinary presentation event. Reached only
	 * through the embedded server's TERMINAY_TEST seam.
	 */
	readonly changePresentationForTest: (
		identity: Pick<TerminalIdentity, 'projectId' | 'sessionId'>,
		change: 'takeover' | 'release',
		holder: { readonly clientId: string; readonly attachmentId: string },
	) => void;
}

interface ProtocolAttachment {
	readonly clientId: string;
	/** The exact connection that created this attachment and owns its lifetime. */
	readonly connectionId: string;
	readonly identity: TerminalIdentity;
	readonly attachment: TerminalAttachment;
	readonly canWrite: boolean;
	outputSuppressed: boolean;
	/** Drop a not-yet-published live-output batch on attachment teardown. */
	readonly discardPendingOutput: () => void;
	/** Suppress the attachment-closed notification for a teardown the client
	 * already knows about: its own `terminal.detach`, or its own connection
	 * closing. Every other detach must remain observable. */
	readonly suppressCloseNotification: () => void;
}

interface PendingTerminalOutput {
	readonly event: Extract<TerminalEvent, { readonly type: 'output' }>;
	readonly chunks: Uint8Array[];
	byteLength: number;
}

interface InitialPresentationReservation {
	readonly clientId: string;
	readonly connectionId: string;
	readonly identity: TerminalIdentity;
	readonly timeout: ReturnType<typeof setTimeout>;
}

/**
 * Bind the transport-neutral terminal client contract to server-core.
 *
 * The registry is deliberately independent of HTTP, WebRTC, Electron, and
 * xterm. A transport supplies an authenticated RequestContext and shares the
 * same OrderedEventJournal with ServerConnection. Terminal output is scoped
 * by authenticated client id and published live without consuming the generic
 * retained history; terminal replay and checkpoints own byte-stream recovery.
 */
export function createTerminalOperationRegistry(
	options: TerminalOperationRegistryOptions,
): TerminalOperationRegistry {
	if (!(options.service instanceof TerminalService))
		throw new TypeError('terminal service is required');
	const attachments =
		options.attachments ?? new TerminalServiceAdapter(options.service);
	const inputSources =
		options.inputSources ?? new TerminalInputSourceAdapter(options.service);
	const maxCheckpointCatchupBytes = checkpointCatchupBytes(
		options.maxTerminalUnconfirmedBytes ??
			DEFAULT_MAX_TERMINAL_UNCONFIRMED_BYTES,
	);

	const protocolAttachments = new Map<string, ProtocolAttachment>();
	const fileDrops = new TerminalFileDrops(
		options.fileDropDirectory === undefined
			? {}
			: { directory: options.fileDropDirectory },
	);
	const byClientSession = new Map<string, string>();
	const initialPresentationReservations = new Map<
		string,
		InitialPresentationReservation
	>();
	const presentations =
		options.presentations ??
		new TerminalPresentationLeaseAuthority({
			onChanged: (state, action) => publishPresentationState(state, action),
		});

	const routesQueryReplies = options.checkpoints !== undefined;
	if (routesQueryReplies) {
		options.service.routeTerminalQueryReplies((identity) => {
			const holder = presentations.state(identity).holder;
			if (holder === undefined) return;
			const entry = protocolAttachments.get(holder.attachmentId);
			if (
				entry?.canWrite &&
				entry.clientId === holder.clientId &&
				!entry.attachment.closed &&
				!entry.outputSuppressed
			)
				return holder.attachmentId;
		});
	}

	const commands = {
		'terminal.create': (request: CommandRequest) => create(request),
		'terminal.attach': (request: CommandRequest) => attach(request),
		'terminal.resume': (request: CommandRequest) => attach(request),
		'terminal.ack': (request: CommandRequest) => acknowledge(request),
		'terminal.input': (request: CommandRequest) => input(request),
		'terminal.resize': (request: CommandRequest) => resize(request),
		'terminal.presentation': (request: CommandRequest) => presentation(request),
		'terminal.kill': (request: CommandRequest) => kill(request),
		'terminal.detach': (request: CommandRequest) => detach(request),
		[TERMINAL_MATERIALIZE_CLIPBOARD_IMAGE_OPERATION]: (
			request: CommandRequest,
		) => materializeClipboardImage(request),
		[TERMINAL_FILE_DROP_OPERATIONS.begin]: (request: CommandRequest) =>
			beginFileDrop(request),
		[TERMINAL_FILE_DROP_OPERATIONS.part]: (request: CommandRequest) =>
			fileDropPart(request),
		[TERMINAL_FILE_DROP_OPERATIONS.finish]: (request: CommandRequest) =>
			finishFileDrop(request),
		[TERMINAL_FILE_DROP_OPERATIONS.cancel]: (request: CommandRequest) =>
			cancelFileDrop(request),
		...(options.pathGrants === undefined
			? {}
			: {
					[TERMINAL_OPEN_PATH_OPERATIONS.open]: (request: CommandRequest) =>
						openPath(request),
					[TERMINAL_OPEN_PATH_OPERATIONS.release]: (
						request: CommandRequest,
					) => releasePath(request),
				}),
	};
	const queries = {
		'terminal.list': (request: QueryRequest) => list(request),
		'terminal.launchers': async () => ({
			launchers: ((await options.launchers?.list()) ?? []).map((launcher) => ({
				...launcher,
			})),
		}),
		'terminal.cwd': (request: QueryRequest) => currentCwd(request),
		'terminal.wait-inactivity': (request: QueryRequest) =>
			waitForInactivity(request),
		[TERMINAL_PRESENTATION_CHECKPOINT_OPERATION]: (request: QueryRequest) =>
			checkpoint(request),
	};

	return {
		operations: {
			queries,
			commands,
			policies: {
				'terminal.list': { scope: 'read' },
				'terminal.launchers': { scope: 'read' },
				'terminal.cwd': { scope: 'read' },
				'terminal.wait-inactivity': { scope: 'read' },
				[TERMINAL_PRESENTATION_CHECKPOINT_OPERATION]: { scope: 'read' },
				'terminal.create': { scope: 'write' },
				'terminal.attach': { scope: 'read' },
				'terminal.resume': { scope: 'read' },
				'terminal.ack': { scope: 'read' },
				'terminal.input': { scope: 'write' },
				'terminal.resize': { scope: 'write' },
				'terminal.presentation': { scope: 'write' },
				'terminal.kill': { scope: 'write' },
				'terminal.detach': { scope: 'read' },
				[TERMINAL_MATERIALIZE_CLIPBOARD_IMAGE_OPERATION]: { scope: 'write' },
				[TERMINAL_FILE_DROP_OPERATIONS.begin]: { scope: 'write' },
				[TERMINAL_FILE_DROP_OPERATIONS.part]: { scope: 'write' },
				[TERMINAL_FILE_DROP_OPERATIONS.finish]: { scope: 'write' },
				[TERMINAL_FILE_DROP_OPERATIONS.cancel]: { scope: 'write' },
				...(options.pathGrants === undefined
					? {}
					: {
							[TERMINAL_OPEN_PATH_OPERATIONS.open]: { scope: 'write' as const },
							[TERMINAL_OPEN_PATH_OPERATIONS.release]: {
								scope: 'read' as const,
							},
						}),
			},
		},
		presentationHolder: (identity) => {
			const holder = presentations.state({
				serverId: options.service.serverId,
				projectId: identity.projectId,
				sessionId: identity.sessionId,
			}).holder;
			return holder === undefined
				? undefined
				: {
						clientId: holder.clientId,
						attachmentId: holder.attachmentId,
						...(protocolAttachments.get(holder.attachmentId) === undefined
							? {}
							: {
									connectionId: protocolAttachments.get(holder.attachmentId)
										?.connectionId as string,
								}),
					};
		},
		changePresentationForTest: (identity, change, holder) => {
			const lease = {
				serverId: options.service.serverId,
				projectId: identity.projectId,
				sessionId: identity.sessionId,
				clientId: holder.clientId,
				attachmentId: holder.attachmentId,
			};
			if (change === 'takeover')
				presentations.change('takeover', lease, { leaseMs: 60_000 });
			else presentations.releaseAttachment(lease);
		},
		closeConnection: (connectionId) => {
			fileDrops.closeConnection(connectionId);
			options.pathGrants?.releaseConnection(connectionId);
			const released: ProtocolAttachment[] = [];
			for (const [id, value] of protocolAttachments) {
				if (value.connectionId !== connectionId) continue;
				released.push(value);
				value.discardPendingOutput();
				// The owning connection is gone; there is nobody left to notify.
				value.suppressCloseNotification();
				attachments.detach(id);
				protocolAttachments.delete(id);
				if (
					byClientSession.get(sessionKey(value.clientId, value.identity)) === id
				)
					byClientSession.delete(sessionKey(value.clientId, value.identity));
			}
			// A disconnected connection must not keep the viewport lease alive until
			// its timeout. Every release below is attachment-scoped: a second live
			// connection authenticated by the same client keeps its own lease,
			// checkpoints, and input authority, and the server-owned PTY is never
			// affected by either.
			for (const value of released) {
				const scope = {
					...value.identity,
					clientId: value.clientId,
					attachmentId: value.attachment.attachmentId,
				};
				presentations.releaseAttachment(scope);
				options.checkpoints?.releaseAttachment(scope);
			}
			// Input authority is client-scoped rather than attachment-scoped, so it
			// may be released only once this client has no attachment left on that
			// exact session through any other connection.
			for (const value of released) {
				if (hasClientAttachment(value.clientId, value.identity)) continue;
				inputSources.releaseClient(value.identity, value.clientId);
			}
			// A checkpoint prepared but never bound to an attachment is client-owned.
			// Release it only once this client holds no attachment at all, so a live
			// replacement connection keeps its own pending recovery.
			for (const clientId of new Set(released.map((value) => value.clientId))) {
				if (hasAnyClientAttachment(clientId)) continue;
				options.checkpoints?.releaseClient(clientId);
			}
			for (const reservation of [...initialPresentationReservations.values()]) {
				if (reservation.connectionId === connectionId)
					releaseInitialPresentationReservation(reservation.identity, true);
			}
		},
		retireIdentity: (retired) => {
			// Grants a moved terminal issued end with its old identity (ADR-0043).
			options.pathGrants?.releaseSession(retired.projectId, retired.sessionId);
			const released: ProtocolAttachment[] = [];
			for (const [id, value] of protocolAttachments) {
				if (!sameIdentity(value.identity, retired)) continue;
				released.push(value);
				protocolAttachments.delete(id);
				const key = sessionKey(value.clientId, value.identity);
				if (byClientSession.get(key) === id) byClientSession.delete(key);
			}
			releaseInitialPresentationReservation(retired, false);
			presentations.releaseSession(retired);
			inputSources.releaseSession(retired);
			for (const value of released)
				options.checkpoints?.releaseAttachment({
					...value.identity,
					clientId: value.clientId,
					attachmentId: value.attachment.attachmentId,
				});
			// The attachment's own close path tells its client the stream ended.
			attachments.closeSession(retired);
		},
		suppressOutput: (attachmentId, connectionId) => {
			const value = protocolAttachments.get(attachmentId);
			if (value?.connectionId === connectionId) {
				value.discardPendingOutput();
				value.outputSuppressed = true;
			}
		},
	};

	async function currentCwd(request: QueryRequest): Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		if (
			typeof payload.projectId !== 'string' ||
			typeof payload.sessionId !== 'string' ||
			!ID_PATTERN.test(payload.projectId) ||
			!ID_PATTERN.test(payload.sessionId)
		) {
			throw new TerminalServiceError(
				'invalid_identity',
				'terminal identity is invalid',
			);
		}
		const identity: TerminalIdentity = {
			serverId: options.service.serverId,
			projectId: payload.projectId,
			sessionId: payload.sessionId,
		};
		assertProjectClaim(request, identity.projectId);
		return {
			...identity,
			...(await options.service.currentCwd(
				identity,
				authorize(identity, request, 'read'),
			)),
		};
	}

	async function waitForInactivity(request: QueryRequest): Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		if (
			typeof payload.projectId !== 'string' ||
			typeof payload.sessionId !== 'string' ||
			!ID_PATTERN.test(payload.projectId) ||
			!ID_PATTERN.test(payload.sessionId)
		) {
			throw new TerminalServiceError(
				'invalid_identity',
				'terminal identity is invalid',
			);
		}
		const identity: TerminalIdentity = {
			serverId: options.service.serverId,
			projectId: payload.projectId,
			sessionId: payload.sessionId,
		};
		const durationMs = payload.durationMs;
		if (
			!Number.isSafeInteger(durationMs) ||
			(durationMs as number) < 0 ||
			(durationMs as number) > 24 * 60 * 60 * 1_000
		) {
			throw new RangeError('terminal inactivity duration is invalid');
		}
		await options.service.waitForInactivity(identity, durationMs as number, {
			authorization: authorize(identity, request, 'read'),
			signal: request.context.signal,
		});
		return { ...identity, inactive: true };
	}

	function checkpoint(request: QueryRequest): {
		readonly result: JsonValue;
		readonly body: Uint8Array;
	} {
		if (options.checkpoints === undefined) {
			throw new TerminalServiceError(
				'service_shutdown',
				'terminal checkpoint recovery is unavailable',
			);
		}
		const payload = objectPayload(request.envelope.payload);
		const identity = parseIdentity(payload.identity, options.service.serverId);
		const clientId = assertClient(request.context.clientId, payload.clientId);
		const attachmentId = payload.attachmentId;
		const checkpointId = payload.checkpointId;
		if (
			typeof attachmentId !== 'string' ||
			!ID_PATTERN.test(attachmentId) ||
			typeof checkpointId !== 'string' ||
			!ID_PATTERN.test(checkpointId)
		) {
			throw new TerminalServiceError(
				'invalid_identity',
				'terminal checkpoint identity is invalid',
			);
		}
		authorize(identity, request, 'read');
		// The immutable checkpoint pin is the authority for this short binary
		// handoff. Do not re-authorize it through protocolAttachments: a renderer
		// can replace a panel after terminal.attach has bound the pin but before
		// this query is dispatched, and that mutable registry may already describe
		// the replacement attachment. fetch() validates the complete bound scope
		// (server, project, session, client, attachment, and unpredictable pin id)
		// before returning or consuming any bytes.
		const value = options.checkpoints.fetch({
			...identity,
			clientId,
			attachmentId,
			checkpointId,
		});
		const body = checkpointBody(value.state, value.tail);
		if (
			body.byteLength !== value.byteLength ||
			value.state.byteLength !== value.stateByteLength
		) {
			throw new TerminalServiceError(
				'output_too_large',
				'terminal checkpoint body is invalid',
			);
		}
		return {
			result: {
				...checkpointPayload(value),
				tail: checkpointTailPayload(value.tail),
				allowQueryReply: false,
			},
			body,
		};
	}

	async function create(request: CommandRequest): Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		if (
			request.context.authScope !== 'write' &&
			request.context.authScope !== 'admin'
		) {
			throw new TerminalServiceError(
				'forbidden',
				'terminal creation requires write access',
			);
		}
		const projectId = payload.projectId;
		if (typeof projectId !== 'string' || !ID_PATTERN.test(projectId)) {
			throw new TerminalServiceError(
				'invalid_identity',
				'project id is invalid',
			);
		}
		assertProjectClaim(request, projectId);
		options.beforeSessionCreate?.(request, projectId);
		const cwd = payload.cwd;
		if (
			cwd !== undefined &&
			(typeof cwd !== 'string' || cwd.length === 0 || cwd.length > 4_096)
		) {
			throw new TerminalServiceError(
				'invalid_identity',
				'terminal cwd is invalid',
			);
		}
		const profileId = optionalId(payload.profileId, 'shell profile id');
		const launcherId =
			payload.launcherId === undefined
				? undefined
				: launcherIdOf(payload.launcherId);
		const launcher =
			launcherId === undefined
				? undefined
				: await options.launchers?.target(launcherId);
		if (launcherId !== undefined && launcher === undefined)
			throw new TerminalServiceError(
				'launcher_unavailable',
				'terminal launcher is not available',
			);
		// An initial prompt is text for one quoted argument of a launcher that
		// declares it takes one (ADR-0105); it is never kept with the terminal.
		let prompt: string | undefined;
		if (payload.prompt !== undefined) {
			if (launcher === undefined)
				throw new TerminalServiceError(
					'invalid_identity',
					'a prompt needs a launcher',
				);
			if (launcher.initialPrompt !== 'positional')
				throw new TerminalServiceError(
					'invalid_identity',
					`${launcher.displayName} does not take a prompt`,
				);
			const checked = normaliseLauncherPrompt(payload.prompt);
			if ('problem' in checked)
				throw new TerminalServiceError('invalid_identity', checked.problem);
			prompt = checked.prompt;
		}
		const activePanelId = optionalId(payload.activePanelId, 'active panel id');
		const folderId = optionalId(payload.folderId, 'folder id');
		const cols =
			payload.cols === undefined ? 80 : positiveDimension(payload.cols, 'cols');
		const rows =
			payload.rows === undefined ? 24 : positiveDimension(payload.rows, 'rows');
		if (
			options.launchResolver === undefined &&
			options.allowUnresolvedTestSessions !== true
		) {
			throw new TerminalServiceError(
				'service_shutdown',
				'canonical terminal launch resolution is unavailable',
			);
		}
		const resolved =
			options.launchResolver === undefined
				? undefined
				: await options.launchResolver.resolve({
						identity: options.service.allocateIdentity(projectId),
						...(profileId === undefined
							? {}
							: { explicitProfileId: profileId }),
						...(cwd === undefined ? {} : { explicitCwd: cwd }),
						...(activePanelId === undefined ? {} : { activePanelId }),
						...(folderId === undefined ? {} : { folderId }),
						cols,
						rows,
					});
		if (launcher !== undefined && resolved === undefined)
			throw new TerminalServiceError(
				'launcher_unavailable',
				'terminal launcher needs canonical launch resolution',
			);
		if (prompt !== undefined && resolved !== undefined) {
			const problem = launcherPromptShellProblem(resolved.shellPath);
			if (problem !== undefined)
				throw new TerminalServiceError('invalid_identity', problem);
		}
		if (launcher !== undefined && resolved !== undefined)
			options.nameSession?.(resolved.identity.sessionId, launcher.displayName);
		let rollbackSpawn: (() => void) | undefined;
		const beforeSpawn: BeforeTerminalSpawn = (launch) => {
			try {
				rollbackSpawn = options.beforeSessionSpawn?.(launch);
			} catch {
				// An optional observer cannot prevent the PTY from starting.
			}
		};
		const abandonSpawn = () => {
			try {
				rollbackSpawn?.();
			} catch {
				// Preserve the original creation error.
			}
		};
		let session: Awaited<ReturnType<TerminalService['createSession']>>;
		try {
			session =
				resolved === undefined
					? await options.service.createSession({
							projectId,
							...(cwd === undefined ? {} : { cwd }),
							cols,
							rows,
						}, beforeSpawn)
					: await createPlacedSession(options, resolved, folderId, beforeSpawn);
		} catch (error) {
			abandonSpawn();
			if (resolved !== undefined)
				options.nameSession?.(resolved.identity.sessionId, undefined);
			throw error;
		}
		const snapshot = session.snapshot();
		reserveInitialPresentation(
			snapshot,
			request.context.clientId,
			request.context.connectionId,
		);
		try {
			options.onSessionCreated?.(snapshot);
		} catch (error) {
			abandonSpawn();
			releaseInitialPresentationReservation(snapshot, false);
			await options.service.kill(snapshot);
			throw error;
		} finally {
			options.nameSession?.(snapshot.sessionId, undefined);
		}
		// The shell reads the line once it is up; the PTY holds it until then.
		// It goes to the shell, never to the program it starts (ADR-0073).
		if (launcher !== undefined && resolved !== undefined)
			await inputSources.write({
				identity: {
					serverId: snapshot.serverId,
					projectId: snapshot.projectId,
					sessionId: snapshot.sessionId,
				},
				clientId: request.context.clientId,
				source: 'launcher',
				data: launcherCommandLine(
					launcher.executable,
					resolved.shellPath,
					options.commandDefaults?.argsForExecutable(launcher.executable) ?? [],
					prompt,
					// A value the terminal already has is the user's and stays.
					Object.fromEntries(
						Object.entries(
							options.commandDefaults?.commandEnvironmentForExecutable(
								launcher.executable,
							) ?? {},
						).filter(([name]) => resolved.env[name] === undefined),
					),
				),
			});
		return {
			serverId: snapshot.serverId,
			projectId: snapshot.projectId,
			sessionId: snapshot.sessionId,
			cwd: snapshot.cwd,
			status: snapshot.status,
			createdAt: snapshot.createdAt,
			outputPosition: snapshot.outputPosition,
			replayFrom: snapshot.replayFrom,
			dimensions: { ...snapshot.dimensions },
			...(snapshot.launch === undefined
				? {}
				: { launch: { ...snapshot.launch } }),
			...(snapshot.pathQuoting === undefined
				? {}
				: { pathQuoting: snapshot.pathQuoting }),
			...(snapshot.pid === undefined ? {} : { pid: snapshot.pid }),
		};
	}

	function optionalId(value: unknown, name: string): string | undefined {
		if (value === undefined) return undefined;
		if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
			throw new TerminalServiceError('invalid_identity', `${name} is invalid`);
		}
		return value;
	}

	function assertProjectVisible(
		request: QueryRequest | CommandRequest,
		projectId: string,
	): void {
		if (options.isProjectHidden?.(request, projectId) === true)
			throw new TerminalServiceError(
				'session_not_found',
				'terminal project was not found',
			);
	}

	function authorize(
		identity: TerminalIdentity,
		request: CommandRequest | QueryRequest,
		required: 'read' | 'write',
	): TerminalAuthorization {
		const authorization = authorizationFor(identity, request, required);
		assertProjectVisible(request, identity.projectId);
		return authorization;
	}

	function assertProjectClaim(
		request: QueryRequest | CommandRequest,
		projectId: string,
	): void {
		assertProjectVisible(request, projectId);
		const claims = request.context.claims;
		const claimedProjectId =
			typeof claims === 'object' &&
			claims !== null &&
			!Array.isArray(claims) &&
			typeof claims.projectId === 'string'
				? claims.projectId
				: undefined;
		if (claimedProjectId !== undefined && claimedProjectId !== projectId) {
			throw new TerminalServiceError(
				'forbidden',
				'terminal project is outside the authenticated project boundary',
			);
		}
		if (
			request.envelope.operation === 'terminal.create' &&
			typeof claims === 'object' &&
			claims !== null &&
			!Array.isArray(claims) &&
			typeof claims.sessionId === 'string'
		) {
			throw new TerminalServiceError(
				'forbidden',
				'session-scoped authorization cannot create another terminal',
			);
		}
	}

	async function attach(request: CommandRequest): Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		const identity = parseIdentity(payload.identity, options.service.serverId);
		const clientId = assertClient(request.context.clientId, payload.clientId);
		if (payload.readOnly === true)
			return attachExited(request, payload, identity, clientId);
		const requestedFromPosition = position(payload.fromPosition ?? 0);
		const freshPresentation = payload.freshPresentation === true;
		if (freshPresentation && requestedFromPosition !== 0)
			throw new TerminalServiceError(
				'invalid_position',
				'a fresh terminal presentation must start at position zero',
			);
		const requestedInitialReplayBytes =
			payload.maxInitialReplayBytes === undefined
				? undefined
				: position(payload.maxInitialReplayBytes);
		const maxInitialReplayBytes =
			requestedInitialReplayBytes === undefined
				? MAX_INITIAL_REPLAY_BYTES
				: Math.min(requestedInitialReplayBytes, MAX_INITIAL_REPLAY_BYTES);
		const authorization = authorize(identity, request, 'read');
		const snapshot = options.service.getSession(identity);
		// A blank xterm needs canonical emulator state, not an arbitrary suffix of
		// its PTY transcript. A parser-safe checkpoint supplies serialized state C
		// and a raw C→H tail through a binary query; the stream itself begins at H.
		// Pin the checkpoint only once the authority has caught up with the PTY.
		// Preparing while its drain is still behind yields a checkpoint that is
		// stale by however much output is queued, so a fresh display would paint
		// an old screen and then need a gap to reach live output.
		if (freshPresentation && options.checkpoints !== undefined) {
			await options.service.settlePresentation(identity);
		}
		const preparedCheckpoint =
			freshPresentation && options.checkpoints !== undefined
				? await options.checkpoints.prepare(identity, { clientId })
				: undefined;
		// A fresh emulator is valid only when the complete bounded transcript from
		// position zero is available. Reconnecting emulators may resume from their
		// exact rendered position, but only when the output since then fits the
		// same bound: the replay travels inside this command's reply, and a reply
		// larger than the protocol carries fails every time it is asked for again.
		// Never manufacture an arbitrary byte suffix; refuse, and the display
		// recovers onto a fresh presentation from the live head.
		const presentationUnavailable =
			preparedCheckpoint === undefined &&
			snapshot !== undefined &&
			(requestedFromPosition < snapshot.replayFrom ||
				snapshot.outputPosition - requestedFromPosition > maxInitialReplayBytes);
		// The service throttles how fast it feeds the checkpoint authority, so
		// under sustained output a prepared checkpoint's head H can sit far behind
		// the live head. Replaying H->live through the presentation lane is what
		// makes recovery re-congest immediately and never converge, so when that
		// catch-up is larger than a lane can carry, the stream starts at the live
		// head and the discarded range is stated as an ordered skip instead.
		const liveHead = options.service.getSession(identity)?.outputPosition;
		const checkpointCatchUp =
			preparedCheckpoint === undefined || liveHead === undefined
				? 0
				: Math.max(0, liveHead - preparedCheckpoint.headPosition);
		const skipCheckpointCatchUp = checkpointCatchUp > maxCheckpointCatchupBytes;
		const fromPosition =
			preparedCheckpoint !== undefined
				? skipCheckpointCatchUp && liveHead !== undefined
					? liveHead
					: preparedCheckpoint.headPosition
				: presentationUnavailable && snapshot !== undefined
					? snapshot.outputPosition
					: requestedFromPosition;
		const key = sessionKey(clientId, identity);
		const priorId = byClientSession.get(key);
		const prior =
			priorId !== undefined ? protocolAttachments.get(priorId) : undefined;
		const currentHolder = presentations.state(identity).holder;
		const priorHeldLease =
			prior !== undefined &&
			currentHolder !== undefined &&
			currentHolder.clientId === clientId &&
			currentHolder.attachmentId === prior.attachment.attachmentId;
		if (priorId !== undefined) {
			// Replacing this client's attachment must not drop a live lease. Release
			// would leave the session unowned until acquire below, and another
			// client's renewal could steal control during congestion recovery.
			if (prior !== undefined && !priorHeldLease)
				presentations.releaseAttachment({
					...prior.identity,
					clientId: prior.clientId,
					attachmentId: prior.attachment.attachmentId,
				});
			if (prior !== undefined)
				options.checkpoints?.releaseAttachment({
					...prior.identity,
					clientId: prior.clientId,
					attachmentId: prior.attachment.attachmentId,
				});
			if (prior !== undefined) prior.discardPendingOutput();
			// This attach is the replacement the client asked for, so the eviction
			// needs no notification when the same connection owns both. A different
			// live connection's attachment is being taken over and must be told.
			if (
				prior !== undefined &&
				prior.connectionId === request.context.connectionId
			)
				prior.suppressCloseNotification();
			attachments.detach(priorId);
			protocolAttachments.delete(priorId);
		}
		let attachmentId: string | undefined;
		let checkpointPublishing = preparedCheckpoint === undefined;
		const queuedCheckpointEvents: TerminalEvent[] = [];
		// Ordered ahead of every live event so the client learns the boundary
		// before it sees output that would otherwise look like a gap.
		if (
			skipCheckpointCatchUp &&
			preparedCheckpoint !== undefined &&
			liveHead !== undefined
		) {
			queuedCheckpointEvents.push(
				Object.freeze({
					type: 'skip',
					...identity,
					fromPosition: preparedCheckpoint.headPosition,
					toPosition: liveHead,
					reason: 'hydration',
				}),
			);
		}
		let pendingOutput: PendingTerminalOutput | undefined;
		let pendingOutputTimer: ReturnType<typeof setTimeout> | undefined;
		let notifyOnClose = true;
		/** End of the last output this attachment published. */
		let publishedPosition: number | undefined;
		const discardPendingOutput = (): void => {
			if (pendingOutputTimer !== undefined) clearTimeout(pendingOutputTimer);
			pendingOutputTimer = undefined;
			pendingOutput = undefined;
		};
		const publishOutput = (
			event: Extract<TerminalEvent, { readonly type: 'output' }>,
		): void => {
			if (attachmentId === undefined) return;
			if (protocolAttachments.get(attachmentId)?.outputSuppressed === true)
				return;
			publishedPosition = event.nextPosition;
			options.eventJournal.publishTransient(
				TERMINAL_EVENT,
				terminalOutputMetadataPayload(event, attachmentId, clientId, routesQueryReplies),
				event.bytes,
			);
		};
		const flushPendingOutput = (): void => {
			if (pendingOutputTimer !== undefined) clearTimeout(pendingOutputTimer);
			pendingOutputTimer = undefined;
			const pending = pendingOutput;
			pendingOutput = undefined;
			if (pending === undefined) return;
			const bytes =
				pending.chunks.length === 1
					? (pending.chunks[0] ??
						concatenateOutputChunks(pending.chunks, pending.byteLength))
					: concatenateOutputChunks(pending.chunks, pending.byteLength);
			publishOutput(Object.freeze({ ...pending.event, bytes, data: bytes }));
		};
		const queueOutput = (
			event: Extract<TerminalEvent, { readonly type: 'output' }>,
		): void => {
			if (
				attachmentId === undefined ||
				protocolAttachments.get(attachmentId)?.outputSuppressed === true
			)
				return;
			const current = pendingOutput;
			if (
				current !== undefined &&
				(current.event.nextPosition !== event.position ||
					current.event.replay !== event.replay ||
					current.event.replyAttachment !== event.replyAttachment ||
					current.byteLength + event.bytes.byteLength >
						MAX_LIVE_OUTPUT_BODY_BYTES)
			)
				flushPendingOutput();
			if (pendingOutput === undefined) {
				// Preserve an unusually large source callback intact. The cap limits
				// batching; it must not manufacture a byte split in terminal output.
				if (event.bytes.byteLength > MAX_LIVE_OUTPUT_BODY_BYTES) {
					publishOutput(event);
					return;
				}
				pendingOutput = {
					event,
					chunks: [event.bytes],
					byteLength: event.bytes.byteLength,
				};
			} else {
				pendingOutput.chunks.push(event.bytes);
				pendingOutput.byteLength += event.bytes.byteLength;
				pendingOutput = {
					...pendingOutput,
					event: Object.freeze({
						...pendingOutput.event,
						nextPosition: event.nextPosition,
					}),
				};
			}
			if (pendingOutputTimer === undefined)
				pendingOutputTimer = setTimeout(flushPendingOutput, 0);
		};
		const publishTerminalEvent = (event: TerminalEvent): void => {
			if (event.type === 'output') {
				queueOutput(event);
				return;
			}
			// A terminal exit is ordered after its preceding output, even when that
			// output arrived in the same PTY turn.
			flushPendingOutput();
			if (attachmentId === undefined) return;
			const payload = terminalEventPayload(event, attachmentId, clientId, routesQueryReplies);
			options.eventJournal.append(TERMINAL_EVENT, payload);
		};
		let attachment: TerminalAttachment;
		try {
			attachment = attachments.attach(
				{ clientId, identity, authorization, fromPosition },
				{
					onEvent: (event) => {
						// The adapter synchronously emits retained replay while allocating its
						// opaque attachment id. For checkpoint recovery, retain that exact
						// sequence until the pin is bound, then append it before any later
						// live event. This gives a subscriber one contiguous H→live stream.
						if (!checkpointPublishing) {
							queuedCheckpointEvents.push(event);
							return;
						}
						publishTerminalEvent(event);
					},
					// A stream that ends while its connection is still open must say so.
					// Without this the client keeps a painted checkpoint mounted and waits
					// forever for output that can no longer arrive. The client reacts to
					// this exactly as it reacts to congestion: re-attach from a fresh
					// checkpoint, which also retires the superseded delivery lane.
					onClose: () => {
						if (!notifyOnClose || attachmentId === undefined) return;
						discardPendingOutput();
						const head =
							options.service.getSession(identity)?.outputPosition ?? 0;
						recordStreamDiagnostic('attach', 'stream_closed', {
							clientId,
							projectId: identity.projectId,
							sessionId: identity.sessionId,
							attachmentId,
							fromPosition: publishedPosition ?? head,
							toPosition: head,
						});
						options.eventJournal.append(TERMINAL_EVENT, {
							clientId,
							attachmentId,
							type: 'skip',
							...identity,
							fromPosition: publishedPosition ?? head,
							toPosition: head,
							reason: 'attachment_closed',
						});
					},
				},
			);
		} catch (error) {
			if (preparedCheckpoint !== undefined)
				options.checkpoints?.release(preparedCheckpoint.checkpointId, {
					...identity,
					clientId,
				});
			throw error;
		}
		attachmentId = attachment.attachmentId;
		// The one record that ties a panel to a shell: which client, which project
		// and session, which attachment id the delivery lane will be keyed by, and
		// where in the byte stream this display is starting from.
		recordStreamDiagnostic('attach', 'attached', {
			connectionId: request.context.connectionId,
			clientId,
			projectId: identity.projectId,
			sessionId: identity.sessionId,
			attachmentId,
			replacedAttachmentId: priorId,
			freshPresentation,
			fromPosition,
			requestedFromPosition,
			liveHead,
			checkpointHead: preparedCheckpoint?.headPosition,
			checkpointCatchUp,
			skipCheckpointCatchUp,
			presentationUnavailable,
		});
		let checkpoint: TerminalPresentationCheckpointMetadata | undefined;
		if (preparedCheckpoint !== undefined) {
			try {
				checkpoint = options.checkpoints!.bind(
					preparedCheckpoint.checkpointId,
					{
						...identity,
						clientId,
						attachmentId: attachment.attachmentId,
					},
				);
				checkpointPublishing = true;
				for (const event of queuedCheckpointEvents) publishTerminalEvent(event);
				queuedCheckpointEvents.length = 0;
			} catch (error) {
				discardPendingOutput();
				attachments.detach(attachment);
				options.checkpoints?.release(preparedCheckpoint.checkpointId, {
					...identity,
					clientId,
				});
				throw error;
			}
		}
		const canWrite =
			request.context.authScope === 'write' ||
			request.context.authScope === 'admin';
		protocolAttachments.set(attachment.attachmentId, {
			clientId,
			connectionId: request.context.connectionId,
			identity,
			attachment,
			canWrite,
			outputSuppressed: false,
			discardPendingOutput,
			suppressCloseNotification: () => {
				notifyOnClose = false;
			},
		});
		byClientSession.set(key, attachment.attachmentId);
		// The first write-authorized surface is the natural presentation owner.
		// `acquire` is deliberately non-stealing, so a later attachment remains an
		// observer when another exact attachment already holds the lease. A holder
		// whose attachment is already gone (discarded renderer document) is not a
		// live controller and must not block the replacement surface.
		if (canWrite) {
			if (priorHeldLease) {
				presentations.change('takeover', {
					...identity,
					clientId,
					attachmentId: attachment.attachmentId,
				});
				releaseInitialPresentationReservation(identity, false);
			} else {
				const state = presentations.state(identity);
				const staleHolder =
					state.holder !== undefined &&
					!protocolAttachments.has(state.holder.attachmentId)
						? state.holder
						: undefined;
				if (staleHolder !== undefined) {
					presentations.releaseAttachment({
						...identity,
						clientId: staleHolder.clientId,
						attachmentId: staleHolder.attachmentId,
					});
				}
				const next = presentations.state(identity);
				const reservation = initialPresentationReservations.get(
					identityKey(identity),
				);
				if (
					next.holder === undefined &&
					(reservation === undefined || reservation.clientId === clientId)
				) {
					presentations.change('acquire', {
						...identity,
						clientId,
						attachmentId: attachment.attachmentId,
					});
					releaseInitialPresentationReservation(identity, false);
				}
			}
		}
		return {
			attachmentId: attachment.attachmentId,
			// The superseded attachment owns a delivery lane on the connection that
			// created it. Naming it here lets that connection retire the lane, so a
			// lane that congested before the replacement cannot leak or mute the
			// replacement's own scheduler state.
			...(priorId === undefined ? {} : { replacedAttachmentId: priorId }),
			fromPosition:
				checkpoint?.headPosition ?? attachment.snapshot().fromPosition,
			position: checkpoint?.headPosition ?? attachment.snapshot().fromPosition,
			events: [
				...(snapshot === undefined
					? []
					: [
							dimensionsPayload(
								identity,
								attachment.attachmentId,
								clientId,
								snapshot.dimensions.cols,
								snapshot.dimensions.rows,
							),
						]),
				...(checkpoint !== undefined
					? []
					: presentationUnavailable && snapshot !== undefined
						? [
								{
									clientId,
									attachmentId: attachment.attachmentId,
									type: 'presentation_unavailable',
									...identity,
									requestedFromPosition,
									replayFrom: snapshot.replayFrom,
									outputPosition: snapshot.outputPosition,
								},
							]
						: compactInitialEvents(attachment.initialEvents).map((event) =>
								terminalEventPayload(event, attachment.attachmentId, clientId, routesQueryReplies),
							)),
			],
			...(checkpoint === undefined
				? {}
				: { checkpoint: checkpointPayload(checkpoint) }),
			presentation: presentationPayload(
				presentations.state(identity),
				clientId,
				attachment.attachmentId,
			),
			// ADR-0116: the panel says so; input is unaffected.
			...(snapshot?.degraded === undefined
				? {}
				: { degraded: snapshot.degraded }),
			// ADR-0190: how the panel quotes a path it inserts.
			...(snapshot?.pathQuoting === undefined
				? {}
				: { pathQuoting: snapshot.pathQuoting }),
		};
	}

	/**
	 * A read-only view of an exited session the host still retains (a kept
	 * automation run terminal). It replays at most the newest
	 * MAX_INITIAL_REPLAY_BYTES of retained output, stating anything older as a
	 * hydration skip, followed by the exit. It holds no presentation lease, no
	 * checkpoint, and no write authority; a running or unretained session is
	 * refused, so every other attach keeps its rules.
	 */
	function attachExited(
		request: CommandRequest,
		payload: Readonly<Record<string, JsonValue>>,
		identity: TerminalIdentity,
		clientId: string,
	): JsonValue {
		if (payload.freshPresentation === true)
			throw new TerminalServiceError(
				'invalid_position',
				'a read-only attach replays retained output, not a fresh presentation',
			);
		const authorization = authorize(identity, request, 'read');
		const snapshot = options.service.getSession(identity);
		if (snapshot === undefined)
			throw new TerminalServiceError(
				'session_not_found',
				'terminal session not found',
			);
		if (snapshot.status === 'running')
			throw new TerminalServiceError(
				'forbidden',
				'a read-only attach is only for an exited terminal',
			);
		if (options.retainsExitedSession?.(identity) !== true)
			throw new TerminalServiceError(
				'session_exited',
				'terminal session has exited',
				{ sessionId: identity.sessionId },
			);
		const fromPosition = Math.max(
			snapshot.replayFrom,
			snapshot.outputPosition - MAX_INITIAL_REPLAY_BYTES,
		);
		const key = sessionKey(clientId, identity);
		const priorId = byClientSession.get(key);
		const prior =
			priorId === undefined ? undefined : protocolAttachments.get(priorId);
		if (priorId !== undefined) {
			if (prior !== undefined) {
				prior.discardPendingOutput();
				if (prior.connectionId === request.context.connectionId)
					prior.suppressCloseNotification();
				presentations.releaseAttachment({
					...prior.identity,
					clientId: prior.clientId,
					attachmentId: prior.attachment.attachmentId,
				});
				options.checkpoints?.releaseAttachment({
					...prior.identity,
					clientId: prior.clientId,
					attachmentId: prior.attachment.attachmentId,
				});
			}
			attachments.detach(priorId);
			protocolAttachments.delete(priorId);
		}
		// An exited PTY emits nothing further, so the sink has nothing to
		// publish: the replay and the exit travel in this result.
		const attachment = attachments.attach(
			{ clientId, identity, authorization, fromPosition },
			{ onEvent: () => undefined },
		);
		protocolAttachments.set(attachment.attachmentId, {
			clientId,
			connectionId: request.context.connectionId,
			identity,
			attachment,
			canWrite: false,
			outputSuppressed: false,
			discardPendingOutput: () => undefined,
			suppressCloseNotification: () => undefined,
		});
		byClientSession.set(key, attachment.attachmentId);
		recordStreamDiagnostic('attach', 'attached', {
			connectionId: request.context.connectionId,
			clientId,
			projectId: identity.projectId,
			sessionId: identity.sessionId,
			attachmentId: attachment.attachmentId,
			replacedAttachmentId: priorId,
			readOnly: true,
			fromPosition,
		});
		return {
			attachmentId: attachment.attachmentId,
			...(priorId === undefined ? {} : { replacedAttachmentId: priorId }),
			readOnly: true,
			fromPosition: 0,
			position: snapshot.outputPosition,
			events: [
				dimensionsPayload(
					identity,
					attachment.attachmentId,
					clientId,
					snapshot.dimensions.cols,
					snapshot.dimensions.rows,
				),
				...(fromPosition === 0
					? []
					: [
							{
								clientId,
								attachmentId: attachment.attachmentId,
								type: 'skip',
								...identity,
								fromPosition: 0,
								toPosition: fromPosition,
								reason: 'hydration',
							},
						]),
				...compactInitialEvents(attachment.initialEvents).map((event) =>
					terminalEventPayload(event, attachment.attachmentId, clientId, routesQueryReplies),
				),
			],
			presentation: presentationPayload(
				presentations.state(identity),
				clientId,
				attachment.attachmentId,
			),
		};
	}

	async function acknowledge(request: CommandRequest): Promise<JsonValue> {
		const value = attachmentFor(request, 'read');
		const positionValue = position(
			objectPayload(request.envelope.payload).position ?? -1,
		);
		value.attachment.ack(positionValue);
		return {
			attachmentId: value.attachment.attachmentId,
			position: positionValue,
		};
	}

	async function input(request: CommandRequest): Promise<JsonValue> {
		const value = attachmentFor(request, 'write');
		const payload = objectPayload(request.envelope.payload);
		const bytes = decodeBase64(payload.dataBase64);
		const source = parseSource(payload.source ?? 'remote');
		if (source === 'macro' || source === 'dictation' || source === 'mcp') {
			throw new TerminalServiceError(
				'forbidden',
				'server-authorized terminal sources cannot use a presentation attachment',
				{ reason: 'source_boundary' },
			);
		}
		presentations.assertHolder({
			...value.identity,
			clientId: value.clientId,
			attachmentId: value.attachment.attachmentId,
		});
		const authorization = authorize(value.identity, request, 'write');
		const bracketedPaste = parseBracketedPaste(payload.bracketedPaste);
		const result = await inputSources.write({
			identity: value.identity,
			clientId: value.clientId,
			source,
			data: bytes,
			authorization,
			...(bracketedPaste === undefined ? {} : { bracketedPaste }),
			...(payload.sequence === undefined
				? {}
				: { sequence: position(payload.sequence) }),
		});
		return {
			attachmentId: value.attachment.attachmentId,
			bytes: result.bytes,
			queuedBytes: result.queuedBytes,
		};
	}

	async function resize(request: CommandRequest): Promise<JsonValue> {
		const value = attachmentFor(request, 'write');
		const payload = objectPayload(request.envelope.payload);
		const cols = positiveDimension(payload.cols, 'cols');
		const rows = positiveDimension(payload.rows, 'rows');
		const lease = presentations.assertHolder({
			...value.identity,
			clientId: value.clientId,
			attachmentId: value.attachment.attachmentId,
		});
		const result = await inputSources.resize({
			identity: value.identity,
			clientId: value.clientId,
			source: parseSource(payload.source ?? 'remote'),
			viewport:
				payload.viewport === 'narrow' || payload.viewport === 'mobile'
					? payload.viewport
					: 'wide',
			mode: 'claim',
			cols,
			rows,
			authorization: authorize(value.identity, request, 'write'),
		});
		const accepted = result.ownership;
		if (accepted === undefined)
			throw new TerminalServiceError(
				'forbidden',
				'terminal resize ownership was not established',
				{ reason: 'resize_owner' },
			);
		publishDimensions(value.identity, accepted.cols, accepted.rows);
		return {
			attachmentId: value.attachment.attachmentId,
			cols: accepted.cols,
			rows: accepted.rows,
			presentation: presentationPayload(
				lease,
				value.clientId,
				value.attachment.attachmentId,
			),
			leaseExpiresAt: accepted.leaseExpiresAt,
		};
	}

	function presentation(request: CommandRequest): JsonValue {
		const value = attachmentFor(request, 'write');
		const payload = objectPayload(request.envelope.payload);
		const mode = payload.mode;
		if (
			mode !== 'acquire' &&
			mode !== 'renew' &&
			mode !== 'takeover' &&
			mode !== 'release' &&
			mode !== 'revoke'
		) {
			throw new TerminalServiceError(
				'invalid_identity',
				'terminal presentation lease mode is invalid',
			);
		}
		const previous = presentations.state(value.identity);
		const state = presentations.change(
			mode,
			{
				...value.identity,
				clientId: value.clientId,
				attachmentId: value.attachment.attachmentId,
			},
			{
				...(payload.leaseMs === undefined
					? {}
					: { leaseMs: position(payload.leaseMs) }),
				admin: request.context.authScope === 'admin',
			},
		);
		if (mode === 'acquire' || mode === 'takeover' || mode === 'revoke') {
			releaseInitialPresentationReservation(value.identity, false);
		}
		if (
			mode === 'takeover' &&
			previous.holder !== undefined &&
			previous.holder.clientId !== value.clientId
		) {
			inputSources.releaseClient(value.identity, previous.holder.clientId);
		}
		// Presentation state has its own `revision` field. Keep it inside the
		// command-handler result envelope so the dispatcher cannot mistake that
		// domain revision for its transport-level revision metadata.
		return {
			result: presentationPayload(
				state,
				value.clientId,
				value.attachment.attachmentId,
			),
		};
	}

	async function kill(request: CommandRequest): Promise<JsonValue> {
		const value = attachmentFor(request, 'write');
		const signal = objectPayload(request.envelope.payload).signal;
		if (
			signal !== undefined &&
			typeof signal !== 'string' &&
			typeof signal !== 'number'
		)
			throw new TerminalServiceError(
				'invalid_identity',
				'terminal signal is invalid',
			);
		await options.service.kill(
			value.identity,
			authorize(value.identity, request, 'write'),
			signal as number | string | undefined,
		);
		releaseInitialPresentationReservation(value.identity, false);
		return { attachmentId: value.attachment.attachmentId, killed: true };
	}

	async function detach(request: CommandRequest): Promise<JsonValue> {
		const value = attachmentFor(request, 'read');
		value.discardPendingOutput();
		value.suppressCloseNotification();
		attachments.detach(value.attachment);
		protocolAttachments.delete(value.attachment.attachmentId);
		const key = sessionKey(value.clientId, value.identity);
		if (byClientSession.get(key) === value.attachment.attachmentId)
			byClientSession.delete(key);
		presentations.releaseAttachment({
			...value.identity,
			clientId: value.clientId,
			attachmentId: value.attachment.attachmentId,
		});
		options.checkpoints?.releaseAttachment({
			...value.identity,
			clientId: value.clientId,
			attachmentId: value.attachment.attachmentId,
		});
		// A detach is the normal panel lifecycle boundary (tab close, server
		// switch, or renderer replacement), not merely an output subscription
		// change. Leaving its resize lease behind makes the next authenticated
		// client appear to be competing with a client that has already left.
		// Releasing the lease never affects the PTY itself.
		inputSources.releaseClient(value.identity, value.clientId);
		return { attachmentId: value.attachment.attachmentId, detached: true };
	}

	async function materializeClipboardImage(
		request: CommandRequest,
	): Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		for (const key of Object.keys(payload)) {
			if (key !== 'identity' && key !== 'mimeType')
				throw new TerminalServiceError(
					'invalid_identity',
					'clipboard image payload contains an unsupported field',
				);
		}
		writableSession(request, payload.identity);
		if (typeof payload.mimeType !== 'string')
			throw new TerminalServiceError(
				'invalid_bytes',
				'clipboard image type is not supported',
			);
		const path = await writeClipboardImage({
			bytes: request.body,
			mimeType: payload.mimeType,
			...(options.clipboardScratchDirectory === undefined
				? {}
				: { directory: options.clipboardScratchDirectory }),
		});
		return { path };
	}

	/** The live session a request may write to: the clipboard image rule. */
	function writableSession(
		request: CommandRequest,
		identityValue: JsonValue | undefined,
	): TerminalIdentity {
		const identity = parseIdentity(identityValue, options.service.serverId);
		authorize(identity, request, 'write');
		assertProjectClaim(request, identity.projectId);
		const session = options.service.getSession(identity);
		if (
			session === undefined ||
			session.projectId !== identity.projectId ||
			session.serverId !== identity.serverId
		)
			throw new TerminalServiceError(
				'session_not_found',
				'terminal session was not found',
				{
					serverId: identity.serverId,
					projectId: identity.projectId,
					sessionId: identity.sessionId,
				},
			);
		return identity;
	}

	/**
	 * Resolve text selected in a terminal to a file on this server
	 * (ADR-0160). The request needs what typing into the terminal needs: write
	 * scope, the project, and a running session. A file inside the panel's
	 * folder is answered with its path; any other readable file with a grant.
	 */
	async function openPath(request: CommandRequest): Promise<JsonValue> {
		const grants = options.pathGrants;
		if (grants === undefined)
			throw new TerminalServiceError(
				'forbidden',
				'this server does not open selected paths',
			);
		const payload = objectPayload(request.envelope.payload);
		for (const key of Object.keys(payload)) {
			if (key !== 'identity' && key !== 'text' && key !== 'folderId')
				throw new TerminalServiceError(
					'invalid_identity',
					'open path payload contains an unsupported field',
				);
		}
		const identity = writableSession(request, payload.identity);
		const session = options.service.getSession(identity);
		if (session?.status !== 'running')
			throw new TerminalServiceError(
				'session_exited',
				'The terminal has ended.',
				{
					serverId: identity.serverId,
					projectId: identity.projectId,
					sessionId: identity.sessionId,
				},
			);
		const folderId = optionalId(payload.folderId, 'folderId');
		if (typeof payload.text !== 'string')
			throw new TerminalServiceError(
				'open_path_invalid',
				'The selection is not a file path.',
			);
		const { cwd } = await options.service.currentCwd(
			identity,
			authorize(identity, request, 'write'),
		);
		const canonicalPath = await resolveSelectedPath({
			text: payload.text,
			cwd,
			...(options.homeDirectory === undefined
				? {}
				: { home: options.homeDirectory }),
		});
		const root = await options
			.openPathRoot?.(identity.projectId, folderId, request.context.signal)
			.catch(() => null);
		if (root !== undefined && root !== null && isInsideRoot(root, canonicalPath))
			return { kind: 'folder', path: canonicalPath };
		// The terminal may have ended or moved project, or the connection
		// closed, while the path resolved: a grant is issued only to a terminal
		// that is still running here, so its release hooks cover it.
		if (
			request.context.signal?.aborted === true ||
			options.service.getSession(identity)?.status !== 'running'
		)
			throw new TerminalServiceError(
				'session_exited',
				'The terminal has ended.',
				{
					serverId: identity.serverId,
					projectId: identity.projectId,
					sessionId: identity.sessionId,
				},
			);
		const grant = grants.issue({
			projectId: identity.projectId,
			sessionId: identity.sessionId,
			owner: {
				clientId: request.context.clientId,
				connectionId: request.context.connectionId,
			},
			canonicalPath,
		});
		return { kind: 'grant', grantId: grant.grantId, path: canonicalPath };
	}

	function releasePath(request: CommandRequest): JsonValue {
		const payload = objectPayload(request.envelope.payload);
		if (
			typeof payload.projectId !== 'string' ||
			!ID_PATTERN.test(payload.projectId) ||
			typeof payload.grantId !== 'string' ||
			payload.grantId.length === 0 ||
			payload.grantId.length > 128
		)
			throw new TerminalServiceError(
				'invalid_identity',
				'open path release payload is invalid',
			);
		assertProjectClaim(request, payload.projectId);
		const released =
			options.pathGrants?.release(
				{
					clientId: request.context.clientId,
					connectionId: request.context.connectionId,
				},
				payload.projectId,
				payload.grantId,
			) ?? false;
		return { released };
	}

	function fileDropOwner(request: CommandRequest) {
		return {
			clientId: request.context.clientId,
			connectionId: request.context.connectionId,
		};
	}

	async function beginFileDrop(request: CommandRequest): Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		const identity = writableSession(request, payload.identity);
		const uploadId = await fileDrops.begin(
			fileDropOwner(request),
			identity,
			payload.files,
		);
		return { uploadId };
	}

	async function fileDropPart(request: CommandRequest): Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		if (request.body.byteLength > MAX_TERMINAL_FILE_DROP_PART_BYTES)
			throw new TerminalServiceError(
				'invalid_bytes',
				'file drop part is too large',
				{ max: MAX_TERMINAL_FILE_DROP_PART_BYTES },
			);
		const owner = fileDropOwner(request);
		// The session must still accept writes from this client for every part.
		const upload = fileDrops.owned(owner, payload.uploadId);
		writableSession(request, identityJson(upload.identity));
		const received = await fileDrops.part(
			owner,
			payload.uploadId,
			payload.file,
			payload.offset,
			request.body,
		);
		return { received };
	}

	async function finishFileDrop(request: CommandRequest): Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		const owner = fileDropOwner(request);
		const upload = fileDrops.owned(owner, payload.uploadId);
		writableSession(request, identityJson(upload.identity));
		const paths = await fileDrops.finish(owner, payload.uploadId);
		return { paths: [...paths] };
	}

	async function cancelFileDrop(request: CommandRequest): Promise<JsonValue> {
		const payload = objectPayload(request.envelope.payload);
		await fileDrops.cancel(fileDropOwner(request), payload.uploadId);
		return { cancelled: true };
	}

	function list(request: QueryRequest): JsonValue {
		if (request.context.authScope === 'none')
			throw new TerminalServiceError(
				'forbidden',
				'terminal listing requires read access',
			);
		const projectId = objectPayload(request.envelope.payload).projectId;
		if (typeof projectId !== 'string' || !ID_PATTERN.test(projectId))
			throw new TerminalServiceError(
				'invalid_identity',
				'project id is invalid',
			);
		assertProjectClaim(request, projectId);
		const claims = request.context.claims;
		const claimedSessionId =
			typeof claims === 'object' &&
			claims !== null &&
			!Array.isArray(claims) &&
			typeof claims.sessionId === 'string'
				? claims.sessionId
				: undefined;
		return {
			serverId: options.service.serverId,
			projectId,
			sessions: options.service
				.listSessions()
				.filter(
					(session) =>
						session.projectId === projectId &&
						(claimedSessionId === undefined ||
							session.sessionId === claimedSessionId),
				)
				.map((session) => ({
					serverId: session.serverId,
					projectId: session.projectId,
					sessionId: session.sessionId,
					cwd: session.cwd,
					status: session.status,
					createdAt: session.createdAt,
					outputPosition: session.outputPosition,
					replayFrom: session.replayFrom,
					dimensions: { ...session.dimensions },
					...(session.launch === undefined
						? {}
						: { launch: { ...session.launch } }),
					...(session.pathQuoting === undefined
						? {}
						: { pathQuoting: session.pathQuoting }),
					...(session.pid === undefined ? {} : { pid: session.pid }),
					...(session.exit === undefined ? {} : { exit: { ...session.exit } }),
					...(session.degraded === undefined
						? {}
						: { degraded: session.degraded }),
				})),
		};
	}

	function reserveInitialPresentation(
		identity: TerminalIdentity,
		clientId: string,
		connectionId: string,
	): void {
		releaseInitialPresentationReservation(identity, false);
		const timeout = setTimeout(
			() => releaseInitialPresentationReservation(identity, true),
			INITIAL_PRESENTATION_RESERVATION_MS,
		);
		timeout.unref?.();
		initialPresentationReservations.set(identityKey(identity), {
			clientId,
			connectionId,
			identity: { ...identity },
			timeout,
		});
	}

	function releaseInitialPresentationReservation(
		identity: TerminalIdentity,
		electFallback: boolean,
	): void {
		const key = identityKey(identity);
		const reservation = initialPresentationReservations.get(key);
		if (reservation === undefined) return;
		clearTimeout(reservation.timeout);
		initialPresentationReservations.delete(key);
		if (!electFallback || presentations.state(identity).holder !== undefined)
			return;
		const fallback = [...protocolAttachments.values()].find(
			(candidate) =>
				candidate.canWrite && identityKey(candidate.identity) === key,
		);
		if (fallback !== undefined) {
			presentations.change('acquire', {
				...fallback.identity,
				clientId: fallback.clientId,
				attachmentId: fallback.attachment.attachmentId,
			});
		}
	}

	/** Does this client still hold an attachment on that session, through any
	 * connection? Client-scoped authority survives while one of them is live. */
	function hasClientAttachment(
		clientId: string,
		identity: TerminalIdentity,
	): boolean {
		for (const value of protocolAttachments.values()) {
			if (value.clientId === clientId && sameIdentity(value.identity, identity))
				return true;
		}
		return false;
	}

	function hasAnyClientAttachment(clientId: string): boolean {
		for (const value of protocolAttachments.values()) {
			if (value.clientId === clientId) return true;
		}
		return false;
	}

	function attachmentFor(
		request: CommandRequest,
		required: 'read' | 'write',
	): ProtocolAttachment {
		const payload = objectPayload(request.envelope.payload);
		const attachmentId = payload.attachmentId;
		if (typeof attachmentId !== 'string')
			throw new TerminalServiceError(
				'invalid_identity',
				'terminal attachment id is invalid',
			);
		const value = protocolAttachments.get(attachmentId);
		if (value === undefined)
			throw new TerminalServiceError(
				'session_not_found',
				'terminal attachment is unavailable',
			);
		const clientId = assertClient(request.context.clientId, payload.clientId);
		if (
			value.clientId !== clientId ||
			!sameIdentity(
				value.identity,
				parseIdentity(payload.identity, options.service.serverId),
			)
		)
			throw new TerminalServiceError(
				'forbidden',
				'terminal attachment identity mismatch',
			);
		authorize(value.identity, request, required);
		return value;
	}

	function publishPresentationState(
		state: TerminalPresentationLeaseState,
		action: string,
	): void {
		for (const value of protocolAttachments.values()) {
			if (!sameIdentity(value.identity, state)) continue;
			options.eventJournal.append(TERMINAL_EVENT, {
				clientId: value.clientId,
				attachmentId: value.attachment.attachmentId,
				type: 'presentation',
				action,
				...presentationPayload(
					state,
					value.clientId,
					value.attachment.attachmentId,
				),
			});
		}
	}

	function publishDimensions(
		identity: TerminalIdentity,
		cols: number,
		rows: number,
	): void {
		for (const value of protocolAttachments.values()) {
			if (!sameIdentity(value.identity, identity)) continue;
			options.eventJournal.append(
				TERMINAL_EVENT,
				dimensionsPayload(
					identity,
					value.attachment.attachmentId,
					value.clientId,
					cols,
					rows,
				),
			);
		}
	}
}

function dimensionsPayload(
	identity: TerminalIdentity,
	attachmentId: string,
	clientId: string,
	cols: number,
	rows: number,
): Record<string, JsonValue> {
	return {
		...identity,
		attachmentId,
		clientId,
		type: 'dimensions',
		cols,
		rows,
	};
}

function presentationPayload(
	state: TerminalPresentationLeaseState,
	clientId: string,
	attachmentId: string,
): Record<string, JsonValue> {
	return {
		serverId: state.serverId,
		projectId: state.projectId,
		sessionId: state.sessionId,
		revision: state.revision,
		role:
			state.holder?.clientId === clientId &&
			state.holder.attachmentId === attachmentId
				? 'controller'
				: 'read_only',
		...(state.holder === undefined ? {} : { holder: { ...state.holder } }),
	};
}

/** Metadata is attachment-safe but deliberately excludes client/attachment
 * identifiers from the response body. The query request reasserts that exact
 * scope before the authority releases its single-use binary bytes. */
function checkpointPayload(
	value: TerminalPresentationCheckpointMetadata,
): Record<string, JsonValue> {
	return {
		checkpointId: value.checkpointId,
		serverId: value.serverId,
		projectId: value.projectId,
		sessionId: value.sessionId,
		position: value.position,
		headPosition: value.headPosition,
		checkpointDimensions: {
			cols: value.checkpointDimensions.cols,
			rows: value.checkpointDimensions.rows,
		},
		dimensions: { cols: value.dimensions.cols, rows: value.dimensions.rows },
		formatVersion: value.formatVersion,
		stateByteLength: value.stateByteLength,
		tailByteLength: value.tailByteLength,
		byteLength: value.byteLength,
		expiresAt: value.expiresAt,
	};
}

function checkpointTailPayload(
	events: readonly TerminalPresentationCheckpointTailEvent[],
): JsonValue[] {
	return events.map((event): JsonValue => {
		if (event.type === 'output') {
			return {
				type: 'output',
				position: event.position,
				nextPosition: event.nextPosition,
				byteLength: event.bytes.byteLength,
			};
		}
		return {
			type: 'resize',
			position: event.position,
			dimensions: { cols: event.dimensions.cols, rows: event.dimensions.rows },
		};
	});
}

function checkpointBody(
	state: Uint8Array,
	events: readonly TerminalPresentationCheckpointTailEvent[],
): Uint8Array {
	const tailBytes = events.reduce(
		(total, event) =>
			total + (event.type === 'output' ? event.bytes.byteLength : 0),
		0,
	);
	const body = new Uint8Array(state.byteLength + tailBytes);
	body.set(state);
	let offset = state.byteLength;
	for (const event of events) {
		if (event.type !== 'output') continue;
		body.set(event.bytes, offset);
		offset += event.bytes.byteLength;
	}
	return body;
}

function authorizationFor(
	identity: TerminalIdentity,
	request: CommandRequest | QueryRequest,
	required: 'read' | 'write',
): TerminalAuthorization {
	const scope = request.context.authScope;
	const allowed =
		required === 'read'
			? scope !== 'none'
			: scope === 'write' || scope === 'admin';
	if (!allowed)
		throw new TerminalServiceError(
			'forbidden',
			'terminal operation is not authorized',
		);
	const claims = request.context.claims;
	if (typeof claims === 'object' && claims !== null && !Array.isArray(claims)) {
		if (
			typeof claims.projectId === 'string' &&
			claims.projectId !== identity.projectId
		) {
			throw new TerminalServiceError(
				'forbidden',
				'terminal project is outside the authenticated project boundary',
			);
		}
		if (
			typeof claims.sessionId === 'string' &&
			claims.sessionId !== identity.sessionId
		) {
			throw new TerminalServiceError(
				'forbidden',
				'terminal session is outside the authenticated session boundary',
			);
		}
	}
	return {
		...identity,
		clientId: request.context.clientId,
		scope: scope === 'admin' ? 'admin' : scope === 'write' ? 'write' : 'read',
	};
}

function parseBracketedPaste(value: JsonValue | undefined): TerminalBracketedPasteChunk | undefined {
	if (value === undefined) return undefined;
	const { id, phase } = objectPayload(value);
	if (
		typeof id !== 'string' ||
		id.length > 36 ||
		!ID_PATTERN.test(id) ||
		(phase !== 'start' && phase !== 'continue' && phase !== 'end' && phase !== 'cancel')
	) {
		throw new TerminalServiceError('invalid_bytes', 'invalid bracketed paste metadata');
	}
	return { id, phase };
}

function objectPayload(value: JsonValue): Readonly<Record<string, JsonValue>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? value
		: {};
}

function assertClient(
	contextClientId: string,
	payloadClientId: JsonValue | undefined,
): string {
	if (
		typeof payloadClientId !== 'string' ||
		payloadClientId !== contextClientId ||
		!ID_PATTERN.test(payloadClientId)
	)
		throw new TerminalServiceError(
			'forbidden',
			'terminal client identity mismatch',
		);
	return payloadClientId;
}

function identityJson(identity: TerminalIdentity): JsonValue {
	return {
		serverId: identity.serverId,
		projectId: identity.projectId,
		sessionId: identity.sessionId,
	};
}

/** Whether a canonical path is the root or below it. */
function isInsideRoot(root: string, candidate: string): boolean {
	const windows = /^[A-Za-z]:[\\/]/u.test(root) || root.startsWith('\\\\');
	const separator = windows ? '\\' : '/';
	// Windows paths compare without case: realpath keeps the drive letter's
	// case as it was asked, so `c:\repo` and `C:\repo` are one folder.
	const fold = (value: string) => (windows ? value.toLowerCase() : value);
	const base = fold(root);
	const target = fold(candidate);
	const prefix = base.endsWith(separator) ? base : `${base}${separator}`;
	return target === base || target.startsWith(prefix);
}

function parseIdentity(
	value: JsonValue | undefined,
	serverId: string,
): TerminalIdentity {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw new TerminalServiceError(
			'invalid_identity',
			'terminal identity is invalid',
		);
	const candidate = value as Record<string, JsonValue>;
	if (
		candidate.serverId !== serverId ||
		typeof candidate.projectId !== 'string' ||
		typeof candidate.sessionId !== 'string' ||
		!ID_PATTERN.test(candidate.projectId) ||
		!ID_PATTERN.test(candidate.sessionId)
	)
		throw new TerminalServiceError(
			'forbidden',
			'terminal identity is outside this server',
		);
	return {
		serverId,
		projectId: candidate.projectId,
		sessionId: candidate.sessionId,
	};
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

function sessionKey(clientId: string, identity: TerminalIdentity): string {
	return `${clientId}\u0000${identity.serverId}\u0000${identity.projectId}\u0000${identity.sessionId}`;
}
function identityKey(identity: TerminalIdentity): string {
	return `${identity.serverId}\u0000${identity.projectId}\u0000${identity.sessionId}`;
}

function position(value: JsonValue): number {
	if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
		throw new TerminalServiceError(
			'invalid_position',
			'terminal position is invalid',
		);
	return value;
}

function positiveDimension(value: JsonValue | undefined, name: string): number {
	if (
		typeof value !== 'number' ||
		!Number.isSafeInteger(value) ||
		value <= 0 ||
		value > 1_000
	)
		throw new TerminalServiceError('invalid_dimensions', `${name} is invalid`);
	return value;
}

const LAUNCHER_ID_PATTERN =
	/^[a-z0-9][a-z0-9.-]{0,126}\/[a-z][a-z0-9-]{0,63}$/u;

function launcherIdOf(value: unknown): string {
	if (typeof value !== 'string' || !LAUNCHER_ID_PATTERN.test(value))
		throw new TerminalServiceError(
			'invalid_identity',
			'terminal launcher id is invalid',
		);
	return value;
}

function parseSource(value: JsonValue): TerminalInputSource {
	if (
		value === 'keyboard' ||
		value === 'paste' ||
		value === 'macro' ||
		value === 'dictation' ||
		value === 'mcp' ||
		value === 'remote'
	)
		return value;
	throw new TerminalServiceError(
		'invalid_identity',
		'terminal input source is invalid',
	);
}

function terminalEventPayload(
	event: TerminalEvent,
	attachmentId: string,
	clientId: string,
	routesQueryReplies: boolean,
): JsonValue {
	if (event.type === 'output')
		return {
			...terminalOutputMetadataPayload(event, attachmentId, clientId, routesQueryReplies),
			bytes: encodeBase64(event.bytes),
		};
	if (event.type === 'exit')
		return {
			clientId,
			attachmentId,
			type: 'exit',
			serverId: event.serverId,
			projectId: event.projectId,
			sessionId: event.sessionId,
			exitCode: event.exitCode,
			signal: event.signal,
			reason: event.metadata.reason,
			at: event.metadata.at,
		};
	return {
		clientId,
		attachmentId,
		type: 'skip',
		serverId: event.serverId,
		projectId: event.projectId,
		sessionId: event.sessionId,
		fromPosition: event.fromPosition,
		toPosition: event.toPosition,
		reason: event.reason,
	};
}

function terminalOutputMetadataPayload(
	event: Extract<TerminalEvent, { readonly type: 'output' }>,
	attachmentId: string,
	clientId: string,
	routesQueryReplies: boolean,
): Record<string, JsonValue> {
	return {
		clientId,
		attachmentId,
		type: 'output',
		serverId: event.serverId,
		projectId: event.projectId,
		sessionId: event.sessionId,
		position: event.position,
		nextPosition: event.nextPosition,
		replay: event.replay,
		...(routesQueryReplies
			? { allowQueryReply: event.replyAttachment === attachmentId }
			: {}),
	};
}

function concatenateOutputChunks(
	chunks: readonly Uint8Array[],
	byteLength: number,
): Uint8Array {
	const bytes = new Uint8Array(byteLength);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return bytes;
}

function compactInitialEvents(
	events: readonly TerminalEvent[],
): TerminalEvent[] {
	const compacted: TerminalEvent[] = [];
	for (const event of events) {
		const previous = compacted.at(-1);
		if (
			event.type !== 'output' ||
			previous?.type !== 'output' ||
			previous.nextPosition !== event.position
		) {
			compacted.push(event);
			continue;
		}
		const bytes = new Uint8Array(
			previous.bytes.byteLength + event.bytes.byteLength,
		);
		bytes.set(previous.bytes);
		bytes.set(event.bytes, previous.bytes.byteLength);
		compacted[compacted.length - 1] = Object.freeze({
			...previous,
			nextPosition: event.nextPosition,
			bytes,
			data: bytes,
			replay: previous.replay && event.replay,
		});
	}
	return compacted;
}

function encodeBase64(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

function decodeBase64(value: JsonValue | undefined): Uint8Array {
	if (
		typeof value !== 'string' ||
		value.length > Math.ceil(MAX_INPUT_BYTES / 3) * 4 ||
		value.length % 4 !== 0 ||
		!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(
			value,
		)
	)
		throw new TerminalServiceError(
			'invalid_bytes',
			'terminal input is not valid base64',
		);
	const binary = atob(value);
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index += 1)
		bytes[index] = binary.charCodeAt(index);
	if (bytes.byteLength === 0 || bytes.byteLength > MAX_INPUT_BYTES)
		throw new TerminalServiceError(
			'input_too_large',
			'terminal input exceeds the configured limit',
		);
	return bytes;
}
