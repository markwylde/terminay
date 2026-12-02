import { FileCatalog, type FileCatalogStorage } from './catalog.js';
import type { FileCatalogProjectContext } from './catalogAdapter.js';
import type { FileContentProjectContext } from './contentAdapter.js';
import {
	type FileContentStorage,
	FileContentStreamService,
} from './contentStream.js';
import { CanonicalProjectPathResolver } from './pathResolver.js';
import { FileServiceError } from './types.js';
import type { TerminalPathGrantRegistry } from '../terminalService/pathGrants.js';

/**
 * Supplies a file adapter's context for one terminal-path read grant
 * (ADR-0160): services rooted at the granted file's directory, after the grant
 * was checked for this server, project and connection, and for this request's
 * path. Absent means the adapter refuses every grant.
 */
export type GrantScopeResolver<Context extends { readonly projectId: string }> =
	(request: {
		readonly projectId: string;
		readonly grantId: string;
		readonly owner: {
			readonly clientId?: string;
			readonly connectionId?: string;
		};
		readonly path: string;
		readonly signal?: AbortSignal;
	}) => Promise<Context>;

/** Resolve a request's grant to its context, failing closed. The caller has
 * already authorized the project. */
export async function resolveGrantScope<
	Context extends { readonly projectId: string },
>(
	resolver: GrantScopeResolver<Context> | undefined,
	request: Parameters<GrantScopeResolver<Context>>[0] & {
		readonly folderId?: string;
	},
): Promise<Context> {
	if (resolver === undefined)
		throw new FileServiceError(
			'path_escape',
			'this operation does not accept a file grant',
		);
	if (request.folderId !== undefined)
		throw new FileServiceError(
			'path_escape',
			'a request names either a folder or a file grant, not both',
		);
	const context = await resolver(request);
	if (context.projectId !== request.projectId)
		throw new FileServiceError('path_escape', 'the file grant is not valid');
	return context;
}

/** Refuse a request that carries a grant, for an operation that never
 * accepts one. */
export function refuseGrant(payload: unknown): void {
	if (
		typeof payload === 'object' &&
		payload !== null &&
		!Array.isArray(payload) &&
		(payload as Record<string, unknown>).grantId !== undefined
	)
		throw new FileServiceError(
			'path_escape',
			'this operation does not accept a file grant',
		);
}

/**
 * The grant scopes of the content adapter and of the catalog's preview
 * metadata, built from one grant registry and the storage the project
 * services use. A grant's services are rooted at the granted file's directory
 * and kept until the grant ends; the registry checks the grant and the request
 * path on every call, so the services never answer for another file.
 */
export function createTerminalPathGrantScopes(options: {
	readonly grants: Pick<TerminalPathGrantRegistry, 'authorize' | 'onRelease'>;
	readonly storage: FileContentStorage & FileCatalogStorage;
}): {
	readonly content: GrantScopeResolver<FileContentProjectContext>;
	readonly catalog: GrantScopeResolver<FileCatalogProjectContext>;
	readonly dispose: () => void;
} {
	const kept = new Map<
		string,
		{
			readonly directory: string;
			content?: FileContentStreamService;
			catalog?: FileCatalog;
		}
	>();
	const unsubscribe = options.grants.onRelease((grant) =>
		kept.delete(grant.grantId),
	);
	const entry = async (
		request: Parameters<GrantScopeResolver<{ projectId: string }>>[0],
	) => {
		const authorized = await options.grants.authorize({
			projectId: request.projectId,
			grantId: request.grantId,
			owner: request.owner,
			path: request.path,
		});
		let value = kept.get(request.grantId);
		if (value === undefined || value.directory !== authorized.directory) {
			value = { directory: authorized.directory };
			kept.set(request.grantId, value);
		}
		return value;
	};
	return {
		content: async (request) => {
			const value = await entry(request);
			value.content ??= new FileContentStreamService(
				new CanonicalProjectPathResolver(value.directory, options.storage),
				options.storage,
			);
			return { projectId: request.projectId, content: value.content };
		},
		catalog: async (request) => {
			const value = await entry(request);
			value.catalog ??= new FileCatalog(
				new CanonicalProjectPathResolver(value.directory, options.storage),
				options.storage,
			);
			return { projectId: request.projectId, catalog: value.catalog };
		},
		dispose: () => {
			unsubscribe();
			kept.clear();
		},
	};
}
