import { storageFailure } from '../storageFailure.js';
import type { AuthScope, JsonValue } from '@terminay/protocol';
import { scopeAllows } from '../auth.js';
import type { CommandRequest, QueryRequest } from '../types.js';
import { FileSession } from './fileSession.js';
import {
	type FolderScopeResolver,
	folderIdField,
	resolveFolderScope,
} from './folderScope.js';
import { CanonicalProjectPathResolver } from './pathResolver.js';
import type {
	ExpectedDiskState,
	FileMutationResult,
	FileReadRange,
	FileSessionMetadata,
	FileSessionOptions,
	FileSessionState,
	FileSessionStorage,
	ReloadOptions,
} from './types.js';
import { FileServiceError } from './types.js';

/** Stable application-protocol operation names for the server-owned file contract. */
export const FILE_OPERATIONS = Object.freeze({
	open: 'files.open',
	metadata: 'files.metadata',
	readRange: 'files.read-range',
	readText: 'files.read-text',
	edit: 'files.edit',
	save: 'files.save',
	reload: 'files.reload',
	keepLocal: 'files.keep-local',
	close: 'files.close',
} as const);

export interface FileProjectContext {
	readonly projectId: string;
	readonly resolver: CanonicalProjectPathResolver;
	readonly storage: FileSessionStorage;
}

export interface FileAuthorization {
	/** This assertion must come from the authenticated transport, not payload. */
	readonly serverId: string;
	readonly projectId?: string;
	readonly sessionId?: string;
	readonly clientId?: string;
	readonly scope: AuthScope;
}

export interface FileAdapterOptions {
	readonly serverId: string;
	readonly projects:
		| ReadonlyMap<string, FileProjectContext>
		| Readonly<Record<string, FileProjectContext>>;
	readonly maxSessions?: number;
	readonly maxDraftBytes?: number;
	readonly maxRangeBytes?: number;
	readonly authorizeProject?: (
		authorization: FileAuthorization,
		projectId: string,
	) => boolean;
	/** The resolver and storage for one folder of a project, resolved by the
	 * server for one operation (ADR-0050). Absent means files may not be opened
	 * in a folder. */
	readonly folderScope?: FolderScopeResolver<FileProjectContext>;
	readonly generateSessionId?: (
		projectId: string,
		canonicalPath: string,
	) => string;
}

export interface FileOpenRequest {
	readonly authorization: FileAuthorization;
	readonly projectId?: string;
	/** A folder of the project whose root the path is relative to. */
	readonly folderId?: string;
	/** Relative to the project or folder root; absolute paths are never accepted. */
	readonly path: string;
}

export interface FileOpenResult {
	readonly serverId: string;
	readonly projectId: string;
	/** Present when the session is bound to a folder's root, which is then the
	 * root `relativePath` is relative to. */
	readonly folderId?: string;
	readonly sessionId: string;
	readonly relativePath: string;
	readonly metadata: FileSessionMetadata;
}

export interface FileSessionRequest {
	readonly authorization: FileAuthorization;
	readonly sessionId: string;
}

export interface FileReadRangeRequest extends FileSessionRequest {
	readonly offset: number;
	readonly length: number;
	readonly signal?: AbortSignal;
}

export interface FileTextRange extends FileReadRange {
	readonly text: string;
	readonly invalidEncoding: boolean;
}

export interface FileEditRequest extends FileSessionRequest {
	readonly bytes: Uint8Array;
	readonly expectedDraftRevision?: number;
}

export interface FileSaveRequest extends FileSessionRequest {
	readonly expectedDiskRevision?: number;
	readonly expectedDraftRevision?: number;
	/** The disk state the client's draft is based on. */
	readonly expectedDiskState?: ExpectedDiskState;
}

/** A canonical file-watch event as the server's file observations report it. */
export interface FileSessionWatchEvent {
	readonly serverId: string;
	readonly projectId: string;
	readonly folderId?: string;
	readonly resource: string;
	readonly kind: string;
	readonly relatedResource?: string;
}

/** The server's file observations, as `ServerFileObservationAdapter` offers them. */
export interface FileSessionWatchSource {
	observe(listener: (event: FileSessionWatchEvent) => void): () => void;
}

export interface FileReloadRequest extends FileSessionRequest {
	readonly confirm?: boolean;
	readonly expectedDiskRevision?: number;
	readonly expectedDraftRevision?: number;
}

export interface FileCloseRequest extends FileSessionRequest {
	readonly confirmDirty?: boolean;
}

export interface FileOperationHandlers {
	readonly queries: Readonly<
		Record<string, (request: QueryRequest) => JsonValue | Promise<JsonValue>>
	>;
	readonly commands: Readonly<
		Record<string, (request: CommandRequest) => JsonValue | Promise<JsonValue>>
	>;
}

interface SessionRecord {
	readonly sessionId: string;
	readonly serverId: string;
	readonly projectId: string;
	/** The folder the session was opened in. Its root is resolved again for
	 * every later operation; the client never re-sends it. */
	readonly folderId?: string;
	readonly relativePath: string;
	readonly canonicalPath: string;
	readonly context: FileProjectContext;
	readonly session: FileSession;
	/** Every folder and relative path this session was opened under. One file
	 * reached through a symlink or another folder shares the session, and a
	 * watch event naming any of them reaches it. */
	readonly openedAs: Set<string>;
}

/**
 * Authorization/application boundary for server-owned file sessions.
 *
 * The adapter deliberately keeps canonical resolution and storage together in
 * a project context. Every operation re-resolves the stored relative path and
 * rejects a changed canonical identity, so a stale panel cannot follow a
 * rename, symlink, or cross-project alias into a new file.
 */
export class ServerFileAdapter {
	readonly serverId: string;
	private readonly options: FileAdapterOptions;
	private readonly sessions = new Map<string, SessionRecord>();
	private readonly sessionsByPath = new Map<string, string>();
	/** Releases per project, so an open that resolved across a release of
	 * its project registers nothing (ADR-0205). */
	private readonly projectReleases = new Map<string, number>();
	private readonly maxSessions: number;
	private readonly maxDraftBytes: number | undefined;
	private readonly maxRangeBytes: number | undefined;
	private sessionCounter = 0;

	constructor(options: FileAdapterOptions) {
		if (typeof options?.serverId !== 'string' || !validId(options.serverId))
			throw new TypeError('file server id is invalid');
		if (
			options.projects === undefined ||
			typeof options.projects !== 'object' ||
			options.projects === null
		)
			throw new TypeError('file projects are required');
		this.serverId = options.serverId;
		this.options = options;
		this.maxSessions = positive(options.maxSessions ?? 1024, 'maxSessions');
		this.maxDraftBytes = optionalPositive(
			options.maxDraftBytes,
			'maxDraftBytes',
		);
		this.maxRangeBytes = optionalPositive(
			options.maxRangeBytes,
			'maxRangeBytes',
		);
	}

	get size(): number {
		return this.sessions.size;
	}

	async open(request: FileOpenRequest): Promise<FileOpenResult> {
		const projectId = request.projectId ?? request.authorization.projectId;
		if (projectId === undefined) throw invalidRequest('projectId is required');
		const authorization = this.requireProject(
			request.authorization,
			projectId,
			'read',
		);
		const relativePath = normalizeRelative(request.path);
		const releases = this.projectReleases.get(projectId) ?? 0;
		// The project is authorized above. A folder only chooses which of the
		// project's roots the file is opened in; the server resolves it.
		const context =
			request.folderId === undefined
				? this.project(projectId)
				: await this.folder(projectId, request.folderId);
		const canonicalPath = await context.resolver.resolve(relativePath, {
			requireFile: true,
		});
		this.refuseReleased(projectId, releases);
		const pathKey = `${projectId}\u0000${canonicalPath}`;
		const existingId = this.sessionsByPath.get(pathKey);
		if (existingId !== undefined) {
			const existing = this.sessions.get(existingId);
			if (existing !== undefined) {
				this.requireSession(authorization, existing, existing.sessionId);
				// A session already open in this same folder is checked against the
				// root just resolved, so one open never resolves a folder twice.
				await this.assertCanonical(
					existing,
					existing.folderId === request.folderId ? context : undefined,
				);
				this.refuseReleased(projectId, releases);
				// Evicted while that check ran: never put an ended session back;
				// open afresh below.
				if (this.sessions.get(existing.sessionId) === existing) {
					existing.openedAs.add(openedAsKey(request.folderId, relativePath));
					this.touch(existing);
					return this.openResult(existing);
				}
			} else if (this.sessionsByPath.get(pathKey) === existingId)
				this.sessionsByPath.delete(pathKey);
		}
		const metadata =
			context.storage.stat === undefined
				? undefined
				: await context.storage.stat(canonicalPath);
		const sessionOptions: FileSessionOptions = {
			...(metadata === undefined ? {} : { initialMetadata: metadata }),
			...(this.maxDraftBytes === undefined
				? {}
				: { maxDraftBytes: this.maxDraftBytes }),
			...(this.maxRangeBytes === undefined
				? {}
				: { maxRangeBytes: this.maxRangeBytes }),
		};
		this.refuseReleased(projectId, releases);
		// Another open of the same file finished first: share its session.
		const concurrent = this.sessions.get(this.sessionsByPath.get(pathKey) ?? '');
		if (concurrent !== undefined) {
			this.requireSession(authorization, concurrent, concurrent.sessionId);
			concurrent.openedAs.add(openedAsKey(request.folderId, relativePath));
			this.touch(concurrent);
			return this.openResult(concurrent);
		}
		// The slot is taken only after the last await, so concurrent opens never
		// overshoot the limit.
		if (this.sessions.size >= this.maxSessions) this.evictIdleSession();
		const session = new FileSession(
			canonicalPath,
			context.storage,
			sessionOptions,
		);
		const sessionId = this.makeSessionId(projectId, canonicalPath);
		const record: SessionRecord = {
			sessionId,
			serverId: this.serverId,
			projectId,
			...(request.folderId === undefined ? {} : { folderId: request.folderId }),
			relativePath,
			canonicalPath,
			context,
			session,
			openedAs: new Set([openedAsKey(request.folderId, relativePath)]),
		};
		this.sessions.set(sessionId, record);
		this.sessionsByPath.set(pathKey, sessionId);
		return this.openResult(record);
	}

	async metadata(request: FileSessionRequest): Promise<FileSessionMetadata> {
		const record = this.authorizedSession(request, 'read');
		await this.assertCanonical(record);
		return record.session.metadata();
	}

	readRange(request: FileReadRangeRequest): Promise<FileReadRange> {
		const record = this.authorizedSession(request, 'read');
		return this.assertCanonical(record).then(() =>
			record.session.readRange(request.offset, request.length, request.signal),
		);
	}

	async readText(request: FileReadRangeRequest): Promise<FileTextRange> {
		const range = await this.readRange(request);
		let text: string;
		let invalidEncoding = false;
		try {
			text = new TextDecoder('utf-8', { fatal: true }).decode(range.bytes);
		} catch {
			text = new TextDecoder('utf-8').decode(range.bytes);
			invalidEncoding = true;
		}
		return Object.freeze({ ...range, text, invalidEncoding });
	}

	async edit(
		request: FileEditRequest,
	): Promise<FileMutationResult<FileSessionState>> {
		const record = this.authorizedSession(request, 'write');
		await this.assertCanonical(record);
		return endedAsMissing(
			record.session.applyDraft(request.bytes, {
				expectedDraftRevision: request.expectedDraftRevision,
			}),
		);
	}

	save(
		request: FileSaveRequest,
	): Promise<FileMutationResult<FileSessionState>> {
		const record = this.authorizedSession(request, 'write');
		return this.assertCanonical(record).then(async () =>
			endedAsMissing(await record.session.save({
				expectedDiskRevision: request.expectedDiskRevision,
				expectedDraftRevision: request.expectedDraftRevision,
				...(request.expectedDiskState === undefined
					? {}
					: { expectedDiskState: request.expectedDiskState }),
			})),
		);
	}

	reload(
		request: FileReloadRequest,
	): Promise<FileMutationResult<FileSessionState>> {
		const record = this.authorizedSession(request, 'write');
		const options: ReloadOptions = {
			confirm: request.confirm,
			expectedDiskRevision: request.expectedDiskRevision,
			expectedDraftRevision: request.expectedDraftRevision,
		};
		return this.assertCanonical(record).then(async () =>
			endedAsMissing(await record.session.reload(options)),
		);
	}

	async keepLocal(
		request: FileSessionRequest,
	): Promise<FileMutationResult<FileSessionState>> {
		const record = this.authorizedSession(request, 'write');
		await this.assertCanonical(record);
		return endedAsMissing(record.session.keepLocal());
	}

	async close(
		request: FileCloseRequest,
	): Promise<FileMutationResult<FileSessionState>> {
		const record = this.authorizedSession(request, 'write');
		await this.assertCanonical(record);
		if (record.session.dirty && request.confirmDirty !== true)
			return {
				ok: false,
				error: new FileServiceError(
					'save_precondition',
					'dirty file requires explicit close confirmation',
				),
			};
		if (record.session.dirty) {
			const reloaded = await record.session.reload({ confirm: true });
			if (!reloaded.ok) return reloaded;
		}
		const closed = record.session.close();
		if (closed.ok) this.remove(record);
		return closed;
	}

	/**
	 * Let the server's file watches drive open sessions. An event reaches only a
	 * session of this server and project that was opened under the folder and
	 * relative path it names; the session restats and applies a real difference
	 * as an external change.
	 * Returns the unsubscribe the host calls on shutdown.
	 */
	observeWatchEvents(source: FileSessionWatchSource): () => void {
		return source.observe((event) => {
			if (event.serverId !== this.serverId) return;
			if (event.kind === 'unavailable' || event.kind === 'resync') return;
			const named = [openedAsKey(event.folderId, event.resource)];
			// Desktop reports a directory watch's entry beside the directory.
			if (event.relatedResource !== undefined && event.relatedResource !== '')
				named.push(
					openedAsKey(
						event.folderId,
						event.resource === ''
							? event.relatedResource
							: `${event.resource}/${event.relatedResource}`,
					),
				);
			for (const record of this.sessions.values()) {
				if (record.projectId !== event.projectId) continue;
				if (!named.some((key) => record.openedAs.has(key))) continue;
				void record.session.refreshFromDisk().catch(() => undefined);
			}
		});
	}

	/**
	 * End every file session of a released project, folder sessions and unsaved
	 * drafts included (ADR-0205). A disposed session refuses every operation,
	 * so a save still checking the disk writes nothing; one whose write is
	 * already with storage completes.
	 */
	releaseProject(projectId: string): void {
		this.projectReleases.set(
			projectId,
			(this.projectReleases.get(projectId) ?? 0) + 1,
		);
		for (const record of [...this.sessions.values()]) {
			if (record.projectId !== projectId) continue;
			record.session.dispose();
			this.remove(record);
		}
	}

	/** Client disconnects do not discard server-owned dirty drafts. */
	disconnect(): readonly FileOpenResult[] {
		return [...this.sessions.values()].map((record) => this.openResult(record));
	}

	operations(): FileOperationHandlers {
		return {
			queries: {
				[FILE_OPERATIONS.open]: (request) =>
					asJson(this.open(this.openRequest(request))),
				[FILE_OPERATIONS.metadata]: async (request) =>
					asJson(await this.metadata(this.sessionRequest(request))),
				[FILE_OPERATIONS.readRange]: async (request) =>
					asJson(
						serializeRange(await this.readRange(this.rangeRequest(request))),
					),
				[FILE_OPERATIONS.readText]: async (request) =>
					asJson(
						serializeText(await this.readText(this.rangeRequest(request))),
					),
			},
			commands: {
				[FILE_OPERATIONS.edit]: async (request) =>
					serializeMutation(await this.edit(this.editRequest(request))),
				[FILE_OPERATIONS.save]: async (request) =>
					serializeSave(await this.save(this.saveRequest(request))),
				[FILE_OPERATIONS.reload]: async (request) =>
					serializeMutation(await this.reload(this.reloadRequest(request))),
				[FILE_OPERATIONS.keepLocal]: async (request) =>
					serializeMutation(await this.keepLocal(this.sessionRequest(request))),
				[FILE_OPERATIONS.close]: async (request) =>
					serializeMutation(await this.close(this.closeRequest(request))),
			},
		};
	}

	private project(projectId: string): FileProjectContext {
		return this.usable(
			projectId,
			typeof (this.options.projects as ReadonlyMap<string, FileProjectContext>)
				.get === 'function'
				? (
						this.options.projects as ReadonlyMap<string, FileProjectContext>
					).get(projectId)
				: (
						this.options.projects as Readonly<
							Record<string, FileProjectContext>
						>
					)[projectId],
		);
	}

	private async folder(
		projectId: string,
		folderId: string,
	): Promise<FileProjectContext> {
		return this.usable(
			projectId,
			await resolveFolderScope(this.options.folderScope, projectId, folderId),
		);
	}

	private usable(
		projectId: string,
		project: FileProjectContext | undefined,
	): FileProjectContext {
		if (project === undefined || project.projectId !== projectId)
			throw new FileServiceError('path_escape', 'project is not authorized');
		if (!(project.resolver instanceof CanonicalProjectPathResolver))
			throw new TypeError('project resolver is invalid');
		if (typeof project.storage.atomicWrite !== 'function')
			throw new TypeError('project storage cannot save files');
		return project;
	}

	private requireProject(
		authorization: FileAuthorization,
		projectId: string,
		required: AuthScope,
	): FileAuthorization {
		this.requireServer(authorization);
		if (!scopeAllows(authorization.scope, required))
			throw new FileServiceError(
				'path_escape',
				`file operation requires ${required} scope`,
			);
		if (
			authorization.projectId === undefined &&
			authorization.scope !== 'admin'
		)
			throw new FileServiceError(
				'path_escape',
				'file project identity is missing',
			);
		if (
			authorization.projectId !== undefined &&
			authorization.projectId !== projectId
		)
			throw new FileServiceError(
				'path_escape',
				'file is outside the authorized project',
			);
		if (this.options.authorizeProject?.(authorization, projectId) === false)
			throw new FileServiceError(
				'path_escape',
				'file is outside the authorized project',
			);
		return authorization;
	}

	private requireServer(authorization: FileAuthorization): void {
		if (authorization.serverId !== this.serverId)
			throw new FileServiceError(
				'path_escape',
				'file belongs to another server',
			);
	}

	private authorizedSession(
		request: FileSessionRequest,
		required: AuthScope,
	): SessionRecord {
		this.requireServer(request.authorization);
		if (!scopeAllows(request.authorization.scope, required))
			throw new FileServiceError(
				'path_escape',
				`file operation requires ${required} scope`,
			);
		const record = this.sessions.get(request.sessionId);
		if (record === undefined)
			throw new FileServiceError('path_missing', 'file session not found', {
				canonical: request.sessionId,
			});
		this.requireProject(request.authorization, record.projectId, required);
		this.requireSession(request.authorization, record, request.sessionId);
		this.touch(record);
		return record;
	}

	private requireSession(
		authorization: FileAuthorization,
		record: SessionRecord,
		sessionId: string,
	): void {
		if (
			record.serverId !== this.serverId ||
			(authorization.projectId === undefined &&
				authorization.scope !== 'admin') ||
			(authorization.projectId !== undefined &&
				record.projectId !== authorization.projectId)
		)
			throw new FileServiceError(
				'path_escape',
				'file session identity mismatch',
			);
		if (
			authorization.sessionId !== undefined &&
			authorization.sessionId !== sessionId
		)
			throw new FileServiceError(
				'path_escape',
				'file session identity mismatch',
			);
	}

	private async assertCanonical(
		record: SessionRecord,
		resolved?: FileProjectContext,
	): Promise<void> {
		// A folder's root is confirmed for every operation, not remembered from
		// open (ADR-0050): a worktree removed or replaced since then fails here
		// instead of being written through the session's stale resolver.
		const context =
			record.folderId === undefined
				? record.context
				: (resolved ?? (await this.folder(record.projectId, record.folderId)));
		const canonical = await context.resolver.resolve(record.relativePath, {
			requireFile: true,
		});
		if (canonical !== record.canonicalPath)
			throw new FileServiceError(
				'revision_conflict',
				'file canonical identity changed',
				{ canonical: record.canonicalPath },
			);
	}

	private openResult(record: SessionRecord): FileOpenResult {
		return Object.freeze({
			serverId: record.serverId,
			projectId: record.projectId,
			...(record.folderId === undefined ? {} : { folderId: record.folderId }),
			sessionId: record.sessionId,
			relativePath: record.relativePath,
			metadata: Object.freeze(record.session.metadata()),
		});
	}

	private makeSessionId(projectId: string, canonicalPath: string): string {
		const generated =
			this.options.generateSessionId?.(projectId, canonicalPath) ??
			`file-${(++this.sessionCounter).toString(36)}`;
		if (!validId(generated) || this.sessions.has(generated))
			throw new FileServiceError(
				'path_missing',
				'file session id is unavailable',
			);
		return generated;
	}

	/** The project was released while an open of it resolved: its context is
	 * gone, so the open reads no further and registers nothing (ADR-0205). */
	private refuseReleased(projectId: string, releasesAtStart: number): void {
		if ((this.projectReleases.get(projectId) ?? 0) !== releasesAtStart)
			throw new FileServiceError('path_missing', 'file project was released');
	}

	/** Keep the session map in use order: the oldest entry is the least
	 * recently used session. */
	private touch(record: SessionRecord): void {
		this.sessions.delete(record.sessionId);
		this.sessions.set(record.sessionId, record);
	}

	/**
	 * Free one slot by ending the least recently used session without an
	 * unsaved draft (ADR-0205). Only when every session holds a draft is the
	 * open refused. A save in flight keeps its session dirty until it lands.
	 */
	private evictIdleSession(): void {
		for (const record of this.sessions.values()) {
			if (record.session.dirty) continue;
			if (!record.session.close().ok) continue;
			this.remove(record);
			return;
		}
		throw new FileServiceError(
			'draft_too_large',
			'file session limit reached',
			{ max: this.maxSessions },
		);
	}

	private remove(record: SessionRecord): void {
		this.sessions.delete(record.sessionId);
		const pathKey = `${record.projectId}\u0000${record.canonicalPath}`;
		if (this.sessionsByPath.get(pathKey) === record.sessionId)
			this.sessionsByPath.delete(pathKey);
	}

	private openRequest(request: QueryRequest): FileOpenRequest {
		const payload = objectPayload(request.envelope.payload);
		return {
			authorization: this.authorization(request),
			path: stringField(payload, 'path'),
			...(optionalString(payload.projectId) === undefined
				? {}
				: { projectId: optionalString(payload.projectId) }),
			...folderIdField(payload.folderId),
		};
	}

	private sessionRequest(
		request: QueryRequest | CommandRequest,
	): FileSessionRequest {
		return {
			authorization: this.authorization(request),
			sessionId: stringField(
				objectPayload(request.envelope.payload),
				'sessionId',
			),
		};
	}
	private rangeRequest(request: QueryRequest): FileReadRangeRequest {
		const payload = objectPayload(request.envelope.payload);
		return {
			authorization: this.authorization(request),
			sessionId: stringField(payload, 'sessionId'),
			offset: uintField(payload, 'offset'),
			length: uintField(payload, 'length'),
			signal: request.context.signal,
		};
	}
	private editRequest(request: CommandRequest): FileEditRequest {
		const payload = objectPayload(request.envelope.payload);
		// The draft travels in the body (ADR-0193); naming it twice is ambiguous.
		if (request.body.byteLength > 0 && payload.text !== undefined)
			throw invalidRequest('draft text must not be in both payload and body');
		return {
			authorization: this.authorization(request),
			sessionId: stringField(payload, 'sessionId'),
			bytes:
				request.body.byteLength > 0
					? new Uint8Array(request.body)
					: textBytes(typeof payload.text === 'string' ? payload.text : ''),
			...(optionalUInt(payload.expectedDraftRevision) === undefined
				? {}
				: {
						expectedDraftRevision: optionalUInt(payload.expectedDraftRevision),
					}),
		};
	}
	private saveRequest(request: CommandRequest): FileSaveRequest {
		const payload = objectPayload(request.envelope.payload);
		return {
			authorization: this.authorization(request),
			sessionId: stringField(payload, 'sessionId'),
			...(optionalUInt(payload.expectedDiskRevision) === undefined
				? {}
				: { expectedDiskRevision: optionalUInt(payload.expectedDiskRevision) }),
			...(optionalUInt(payload.expectedDraftRevision) === undefined
				? {}
				: {
						expectedDraftRevision: optionalUInt(payload.expectedDraftRevision),
					}),
			...(payload.expectedDiskState === undefined
				? {}
				: { expectedDiskState: diskStateField(payload.expectedDiskState) }),
		};
	}
	private reloadRequest(request: CommandRequest): FileReloadRequest {
		const payload = objectPayload(request.envelope.payload);
		return {
			authorization: this.authorization(request),
			sessionId: stringField(payload, 'sessionId'),
			...(typeof payload.confirm === 'boolean'
				? { confirm: payload.confirm }
				: {}),
			...(optionalUInt(payload.expectedDiskRevision) === undefined
				? {}
				: { expectedDiskRevision: optionalUInt(payload.expectedDiskRevision) }),
			...(optionalUInt(payload.expectedDraftRevision) === undefined
				? {}
				: {
						expectedDraftRevision: optionalUInt(payload.expectedDraftRevision),
					}),
		};
	}
	private closeRequest(request: CommandRequest): FileCloseRequest {
		const payload = objectPayload(request.envelope.payload);
		return {
			authorization: this.authorization(request),
			sessionId: stringField(payload, 'sessionId'),
			...(typeof payload.confirmDirty === 'boolean'
				? { confirmDirty: payload.confirmDirty }
				: {}),
		};
	}
	private authorization(
		request: QueryRequest | CommandRequest,
	): FileAuthorization {
		return {
			serverId: this.serverId,
			clientId: request.context.clientId,
			scope: request.context.authScope,
			...(claimsProject(request.context.claims) === undefined
				? {}
				: { projectId: claimsProject(request.context.claims) }),
			...(claimsSession(request.context.claims) === undefined
				? {}
				: { sessionId: claimsSession(request.context.claims) }),
		};
	}
}

function objectPayload(value: unknown): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw invalidRequest('file payload must be an object');
	return value as Record<string, unknown>;
}
function stringField(value: Record<string, unknown>, key: string): string {
	const candidate = value[key];
	if (
		typeof candidate !== 'string' ||
		candidate.length === 0 ||
		candidate.length > 4096 ||
		candidate.includes('\0')
	)
		throw invalidRequest(`${key} is invalid`);
	return candidate;
}
function optionalString(value: unknown): string | undefined {
	if (value === undefined) return undefined;
	if (
		typeof value !== 'string' ||
		value.length === 0 ||
		value.length > 256 ||
		value.includes('\0')
	)
		throw invalidRequest('string field is invalid');
	return value;
}
function optionalUInt(value: unknown): number | undefined {
	if (value === undefined) return undefined;
	if (!Number.isSafeInteger(value) || (value as number) < 0)
		throw invalidRequest('revision is invalid');
	return value as number;
}
function diskStateField(value: unknown): ExpectedDiskState {
	const state = objectPayload(value);
	const { size, mtimeMs } = state;
	if (
		!Number.isSafeInteger(size) ||
		(size as number) < 0 ||
		typeof mtimeMs !== 'number' ||
		!Number.isFinite(mtimeMs) ||
		mtimeMs < 0
	)
		throw invalidRequest('expectedDiskState is invalid');
	return { size: size as number, mtimeMs };
}
function uintField(value: Record<string, unknown>, key: string): number {
	const candidate = value[key];
	if (!Number.isSafeInteger(candidate) || (candidate as number) < 0)
		throw invalidRequest(`${key} is invalid`);
	return candidate as number;
}
function normalizeRelative(value: string): string {
	if (
		typeof value !== 'string' ||
		value.length === 0 ||
		value.length > 4096 ||
		value.includes('\0') ||
		value.includes('\\') ||
		value.startsWith('/')
	)
		throw new FileServiceError('invalid_path', 'file path is invalid');
	const parts = value.split('/');
	if (parts.some((part) => part.length === 0 || part === '.' || part === '..'))
		throw new FileServiceError('invalid_path', 'file path is not canonical');
	return parts.join('/');
}
function claimsProject(value: unknown): string | undefined {
	return claimsString(value, 'projectId');
}
function claimsSession(value: unknown): string | undefined {
	return claimsString(value, 'sessionId');
}
function claimsString(value: unknown, key: string): string | undefined {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		return undefined;
	const candidate = (value as Record<string, unknown>)[key];
	return typeof candidate === 'string' && candidate.length > 0
		? candidate
		: undefined;
}
function serializeRange(range: FileReadRange): JsonValue {
	return {
		...range,
		bytes: bytesToBase64(range.bytes),
	} as unknown as JsonValue;
}
function serializeText(range: FileTextRange): JsonValue {
	return {
		...(serializeRange(range) as Record<string, unknown>),
		text: range.text,
		invalidEncoding: range.invalidEncoding,
	} as unknown as JsonValue;
}
function bytesToBase64(bytes: Uint8Array): string {
	let value = '';
	for (const byte of bytes) value += String.fromCharCode(byte);
	return btoa(value);
}
function textBytes(value: string): Uint8Array {
	return new TextEncoder().encode(value);
}
function asJson(value: unknown): JsonValue {
	return value as JsonValue;
}

/**
 * File-session mutations are transported as JSON, not as in-process Error
 * objects.  Error.message is non-enumerable, so forwarding FileServiceError
 * directly makes HTTP failures lose their message/details (and violates the
 * protocol value boundary).  Preserve the same structured rejection contract
 * for framed and local HTTP callers.
 */
function serializeMutation<T>(result: FileMutationResult<T>): JsonValue {
	if (result.ok) return { ok: true, value: asJson(result.value) };
	const { error } = result;
	return {
		ok: false,
		error: {
			code: error.code,
			message: error.message,
			...(error.details === undefined
				? {}
				: { details: asJson(error.details) }),
		},
	};
}
/** A save the storage refused fails the command, so the dispatcher names it
 * (ADR-0150). Every other outcome is a result. */
function serializeSave<T>(result: FileMutationResult<T>): JsonValue {
	if (!result.ok && storageFailure(result.error)) throw result.error;
	return serializeMutation(result);
}
/**
 * A session the server ended while an operation on it was in flight (evicted
 * or released, ADR-0205) is answered as an unknown session, so a client can
 * tell it apart from a refused mutation and open the file again.
 */
function endedAsMissing(
	result: FileMutationResult<FileSessionState>,
): FileMutationResult<FileSessionState> {
	if (!result.ok && result.error.code === 'session_closed')
		throw new FileServiceError('path_missing', 'file session not found');
	return result;
}

function invalidRequest(message: string): FileServiceError {
	return new FileServiceError('invalid_path', message);
}
function validId(value: string): boolean {
	return /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value);
}
function positive(value: number, name: string): number {
	if (!Number.isSafeInteger(value) || value <= 0)
		throw new RangeError(`${name} must be a positive safe integer`);
	return value;
}
function optionalPositive(
	value: number | undefined,
	name: string,
): number | undefined {
	return value === undefined ? undefined : positive(value, name);
}

function openedAsKey(
	folderId: string | undefined,
	relativePath: string,
): string {
	return `${folderId ?? ''}\u0000${relativePath}`;
}
