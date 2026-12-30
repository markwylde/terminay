import { realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, sep } from 'node:path';
import type { AuthScope, JsonValue } from '@terminay/protocol';
import { scopeAllows } from '../auth.js';
import type { GitService } from '../gitService/service.js';
import type {
	BinaryQueryHandlerResult,
	CommandRequest,
	QueryHandler,
	QueryRequest,
} from '../types.js';
import {
	type FolderScopeResolver,
	folderIdField,
	resolveFolderScope,
} from './folderScope.js';
import type { CanonicalProjectPathResolver } from './pathResolver.js';
import { FileServiceError } from './types.js';
import { type SparseFileSaveRequest, saveSparseFile } from './sparseSave.js';

/** Application-protocol operation names for the file viewer's Git diff,
 * mutation revision and sparse save. */
export const FILE_GIT_OPERATIONS = Object.freeze({
	gitDiff: 'file.get-git-diff',
	mutationRevision: 'file.mutation-revision',
	saveSparse: 'file.save-sparse',
} as const);

interface FileGitProjectContext {
	readonly projectId: string;
	readonly resolver: CanonicalProjectPathResolver;
}

export interface FileGitDiffDiagnostic {
	readonly path: string;
	readonly state: string;
	readonly bounded: boolean;
	readonly hunks: number;
}

export interface ServerFileGitAdapterOptions {
	/** Each open project's canonical resolver, keyed by project id. */
	readonly projects: ReadonlyMap<string, FileGitProjectContext>;
	/** Resolves a folder's root for one operation (ADR-0050). */
	readonly folderScope?: FolderScopeResolver<FileGitProjectContext>;
	readonly git: Pick<GitService, 'diff' | 'worktrees'>;
	/** The privileged sparse writer: the shared one unless a host overrides
	 * it. Every host offers `file.save-sparse` (ADR-0192). */
	readonly saveSparseFile?: (
		request: SparseFileSaveRequest,
	) => Promise<unknown>;
	readonly onDiffResult?: (diagnostic: FileGitDiffDiagnostic) => void;
}

interface FileRequestScope {
	readonly resolver: CanonicalProjectPathResolver;
	readonly root: string;
	/** Present when the request named a folder in a known worktree. */
	readonly worktreeId?: string;
}

/**
 * The file viewer's Git diff projection, mutation-revision query and sparse
 * save, served the same way by every server host (ADR-0192). Each request
 * names its project, is authorized against the connection's scope and project
 * claim, and is contained in that project's canonical root or the named
 * folder's server-resolved root.
 */
export class ServerFileGitAdapter {
	constructor(private readonly options: ServerFileGitAdapterOptions) {}

	operations(): {
		readonly queries: Readonly<Record<string, QueryHandler>>;
		readonly commands: Readonly<
			Record<string, (request: CommandRequest) => Promise<JsonValue>>
		>;
	} {
		return {
			queries: {
				[FILE_GIT_OPERATIONS.gitDiff]: (request) => this.getFileDiff(request),
				[FILE_GIT_OPERATIONS.mutationRevision]: (request) =>
					this.getMutationRevision(request),
			},
			commands: {
				[FILE_GIT_OPERATIONS.saveSparse]: (request) => this.saveSparse(request),
			},
		};
	}

	private async getFileDiff(
		request: QueryRequest,
	): Promise<BinaryQueryHandlerResult> {
		const payload = protocolPayload(request.envelope.payload);
		const requestedPath = protocolString(payload.path, 'file path');
		const projectId = protocolString(payload.projectId, 'project id');
		authorize(request, projectId, 'read');
		const scope = await this.requestScope(
			projectId,
			payload.folderId,
			'file diff project is unavailable',
			request.context.signal,
			{ worktree: true },
		);
		const canonicalPath = isAbsolute(requestedPath)
			? await canonical(requestedPath)
			: await scope.resolver.resolve(requestedPath, { requireFile: true });
		// In a folder the file must lie in that folder's root; otherwise in the
		// root of the project the request names. The named project decides, never
		// whichever other open project happens to contain the path.
		if (!isPathWithin(canonicalPath, scope.root))
			throw new FileServiceError(
				'path_escape',
				'file diff target is outside the connected project',
			);
		if (!(await stat(canonicalPath)).isFile())
			throw new FileServiceError('not_file', 'file diff target is not a file');
		const relativePath = relative(scope.root, canonicalPath);
		const target = { projectId, path: relativePath, checkTracking: true };
		const result = await this.options.git.diff(
			scope.worktreeId === undefined
				? target
				: { ...target, worktreeId: scope.worktreeId, pathBase: 'worktree' },
			request.context.signal,
		);
		this.options.onDiffResult?.({
			path: relativePath,
			state: result.state,
			bounded: result.bounded,
			hunks: result.hunks.length,
		});
		const value = {
			compareTarget: 'HEAD',
			gitAvailable: result.state !== 'git-unavailable',
			hasDiff: result.patch.trim().length > 0,
			hunks: result.hunks,
			isBinary: result.binary,
			// A bounded diff is still evidence that Git discovered and tracked the
			// target. Keep Diff available so the client can render its explicit
			// too-large state instead of presenting the file as untracked.
			isTracked:
				result.isTracked ??
				(result.state === 'ready' || result.state === 'command-error'),
			path: canonicalPath,
			relativePath,
			repoRoot: scope.root,
			tooLarge: result.bounded,
		};
		return {
			result: { encoding: 'json' },
			body: new TextEncoder().encode(JSON.stringify(value)),
		};
	}

	private async getMutationRevision(request: QueryRequest): Promise<JsonValue> {
		const payload = protocolPayload(request.envelope.payload);
		const projectId = protocolString(payload.projectId, 'project id');
		const path = protocolString(payload.path, 'file path');
		authorize(request, projectId, 'read');
		const scope = await this.requestScope(
			projectId,
			payload.folderId,
			'file mutation project is unavailable',
			request.context.signal,
		);
		const canonicalPath = await scope.resolver.resolve(path, {
			requireFile: true,
		});
		const value = await stat(canonicalPath);
		return { ino: value.ino, mtimeMs: value.mtimeMs, size: value.size };
	}

	private async saveSparse(request: CommandRequest): Promise<JsonValue> {
		const payload = protocolPayload(request.envelope.payload);
		// The request names its project; the server never searches open
		// projects for one whose root matches.
		const projectId = protocolString(payload.projectId, 'project id');
		authorize(request, projectId, 'write');
		const path = protocolString(payload.path, 'file path');
		const projectRoot = protocolString(payload.projectRoot, 'project root');
		if (!isAbsolute(path) || !isAbsolute(projectRoot))
			throw new FileServiceError(
				'path_escape',
				'sparse file target is outside the connected project',
			);
		// The root the client names is checked against the one the server
		// resolves for the project or folder; it never decides where the save
		// may land.
		const scope = await this.requestScope(
			projectId,
			payload.folderId,
			'sparse file project is unavailable',
			request.context.signal,
		);
		const canonicalRoot = await canonical(projectRoot);
		const canonicalPath = await canonical(path);
		if (
			!samePath(canonicalRoot, scope.root) ||
			!isPathWithin(canonicalPath, scope.root)
		)
			throw new FileServiceError(
				'path_escape',
				'sparse file target is outside the connected project',
			);
		const { projectId: _projectId, folderId: _folderId, ...save } = payload;
		// The writer checks containment again against the root the server
		// resolved, never the one the client named.
		await (this.options.saveSparseFile ?? saveSparseFile)({
			...save,
			projectRoot: scope.root,
		} as unknown as SparseFileSaveRequest);
		return null;
	}

	/**
	 * The resolver and canonical root one file request runs in: the project's
	 * own, or a folder's when the request names one. A folder's root is resolved
	 * by the server for this request alone (ADR-0050).
	 */
	private async requestScope(
		projectId: string,
		folderId: unknown,
		unavailable: string,
		signal?: AbortSignal,
		/** Whether to look up the folder's worktree id; only Git needs it. */
		need: { readonly worktree?: boolean } = {},
	): Promise<FileRequestScope> {
		if (folderId === undefined) {
			const context = this.options.projects.get(projectId);
			if (context === undefined)
				throw new FileServiceError('path_missing', unavailable);
			return {
				resolver: context.resolver,
				root: await context.resolver.root(),
			};
		}
		const field = folderIdField(folderId);
		const context = await resolveFolderScope(
			this.options.folderScope,
			projectId,
			field.folderId as string,
			signal,
		);
		if (context === undefined)
			throw new FileServiceError('path_missing', unavailable);
		const root = await context.resolver.root();
		if (need.worktree !== true) return { resolver: context.resolver, root };
		// Git addresses a worktree by its own id, found from the same listing
		// the folder's root was confirmed against.
		const listing = await this.options.git.worktrees(projectId, signal);
		const worktreeId = listing.worktrees.find((worktree) =>
			samePath(worktree.path, root),
		)?.id;
		return {
			resolver: context.resolver,
			root,
			...(worktreeId === undefined ? {} : { worktreeId }),
		};
	}
}

/** Read scope for the queries, write for the sparse save. A project claim
 * limits a connection to that project; without one only admin scope reaches a
 * project, as for the other file adapters. */
function authorize(
	request: QueryRequest | CommandRequest,
	projectId: string,
	required: AuthScope,
): void {
	// A terminal path grant reads one file and never reaches Git or a save
	// (ADR-0160), even where the composition has not refused it already.
	if (
		(request.envelope.payload as Record<string, unknown> | null)?.grantId !==
		undefined
	)
		throw new FileServiceError(
			'path_escape',
			'a terminal path grant does not reach this operation',
		);
	const scope = request.context.authScope;
	if (!scopeAllows(scope, required))
		throw new FileServiceError(
			'path_escape',
			`file operation requires ${required} scope`,
		);
	const claimed = claimsProject(request.context.claims);
	if (claimed === undefined ? scope !== 'admin' : claimed !== projectId)
		throw new FileServiceError(
			'path_escape',
			'file is outside the authorized project',
		);
}

function claimsProject(value: unknown): string | undefined {
	return typeof value === 'object' &&
		value !== null &&
		!Array.isArray(value) &&
		typeof (value as Record<string, unknown>).projectId === 'string'
		? (value as Record<string, string>).projectId
		: undefined;
}

/** A canonical path, or `path_missing` when it does not exist. */
async function canonical(path: string): Promise<string> {
	try {
		return await realpath(path);
	} catch (error) {
		if ((error as { readonly code?: unknown }).code === 'ENOENT')
			throw new FileServiceError('path_missing', 'file does not exist');
		throw error;
	}
}

/** Windows paths compare without case, as the filesystem does. */
function samePath(left: string, right: string): boolean {
	return sep === '\\'
		? left.toLowerCase() === right.toLowerCase()
		: left === right;
}

function isPathWithin(path: string, root: string): boolean {
	const candidate = sep === '\\' ? path.toLowerCase() : path;
	const base = sep === '\\' ? root.toLowerCase() : root;
	const prefix = base.endsWith(sep) ? base : `${base}${sep}`;
	return candidate === base || candidate.startsWith(prefix);
}

function protocolPayload(value: unknown): Record<string, unknown> {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw new FileServiceError(
			'invalid_path',
			'protocol payload must be an object',
		);
	return value as Record<string, unknown>;
}

function protocolString(value: unknown, label: string): string {
	if (
		typeof value !== 'string' ||
		value.length === 0 ||
		value.length > 4096 ||
		value.includes('\0')
	)
		throw new FileServiceError('invalid_path', `${label} is invalid`);
	return value;
}
