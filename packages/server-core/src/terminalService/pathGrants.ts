import { randomBytes } from 'node:crypto';
import nodePath from 'node:path';
import { FileServiceError } from '../fileService/types.js';
import {
	NODE_SELECTED_PATH_FILESYSTEM,
	type SelectedPathFilesystem,
} from './openPath.js';

/** How many grants one connection may hold before the oldest is evicted. */
export const MAX_TERMINAL_PATH_GRANTS_PER_CONNECTION = 64;

const GRANT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

export interface TerminalPathGrantOwner {
	readonly clientId: string;
	readonly connectionId: string;
}

/** A read-only grant for exactly one canonical regular file (ADR-0160). */
export interface TerminalPathGrant {
	readonly grantId: string;
	readonly serverId: string;
	readonly projectId: string;
	readonly clientId: string;
	readonly connectionId: string;
	/** The terminal session the path was selected in. */
	readonly sessionId: string;
	readonly canonicalPath: string;
}

/** A grant that passed its checks for one operation. */
export interface AuthorizedTerminalPathGrant {
	readonly grant: TerminalPathGrant;
	/** The canonical directory the granted file is in, as the root its one
	 * read runs in. */
	readonly directory: string;
	/** The only request path the grant admits: the file's own name. */
	readonly name: string;
}

/** A grant that does not authorise the request: a path-escape refusal,
 * exactly as a path outside the project is refused. */
function refused(message: string): FileServiceError {
	return new FileServiceError('path_escape', message);
}

export interface TerminalPathGrantRegistryOptions {
	readonly serverId: string;
	readonly maxPerConnection?: number;
	readonly fs?: SelectedPathFilesystem;
	readonly platform?: NodeJS.Platform;
	/** Grant ids; random by default. */
	readonly createId?: () => string;
}

/**
 * The server's terminal-path read grants (ADR-0160). It is in memory only:
 * a grant ends with the connection it was issued to, its project, or the
 * terminal identity that issued it, and never outlives the server.
 */
export class TerminalPathGrantRegistry {
	readonly serverId: string;
	private readonly grants = new Map<string, TerminalPathGrant>();
	private readonly listeners = new Set<(grant: TerminalPathGrant) => void>();
	private readonly maxPerConnection: number;
	private readonly fs: SelectedPathFilesystem;
	private readonly path: typeof nodePath.posix;
	private readonly createId: () => string;

	constructor(options: TerminalPathGrantRegistryOptions) {
		this.serverId = options.serverId;
		this.maxPerConnection =
			options.maxPerConnection ?? MAX_TERMINAL_PATH_GRANTS_PER_CONNECTION;
		if (
			!Number.isSafeInteger(this.maxPerConnection) ||
			this.maxPerConnection < 1
		)
			throw new RangeError('maxPerConnection must be a positive integer');
		this.fs = options.fs ?? NODE_SELECTED_PATH_FILESYSTEM;
		this.path =
			(options.platform ?? process.platform) === 'win32'
				? nodePath.win32
				: nodePath.posix;
		this.createId =
			options.createId ??
			(() => `grant-${randomBytes(16).toString('base64url')}`);
	}

	/** Issue a grant for a canonical file, or return the one this connection
	 * already holds for it in that project. */
	issue(request: {
		readonly projectId: string;
		readonly sessionId: string;
		readonly owner: TerminalPathGrantOwner;
		readonly canonicalPath: string;
	}): TerminalPathGrant {
		for (const existing of this.grants.values()) {
			if (
				existing.connectionId === request.owner.connectionId &&
				existing.clientId === request.owner.clientId &&
				existing.projectId === request.projectId &&
				existing.canonicalPath === request.canonicalPath
			) {
				// Refresh its place so the most recently opened is evicted last.
				this.grants.delete(existing.grantId);
				this.grants.set(existing.grantId, existing);
				return existing;
			}
		}
		const held = [...this.grants.values()].filter(
			(grant) => grant.connectionId === request.owner.connectionId,
		);
		for (const oldest of held.slice(
			0,
			Math.max(0, held.length - this.maxPerConnection + 1),
		))
			this.drop(oldest.grantId);
		let grantId = this.createId();
		while (this.grants.has(grantId)) grantId = this.createId();
		const grant: TerminalPathGrant = Object.freeze({
			grantId,
			serverId: this.serverId,
			projectId: request.projectId,
			clientId: request.owner.clientId,
			connectionId: request.owner.connectionId,
			sessionId: request.sessionId,
			canonicalPath: request.canonicalPath,
		});
		this.grants.set(grantId, grant);
		return grant;
	}

	/** The grant a connection already holds for a canonical file in a
	 * project, if any; finding one changes nothing. */
	find(request: {
		readonly projectId: string;
		readonly owner: TerminalPathGrantOwner;
		readonly canonicalPath: string;
	}): TerminalPathGrant | undefined {
		for (const existing of this.grants.values())
			if (
				existing.connectionId === request.owner.connectionId &&
				existing.clientId === request.owner.clientId &&
				existing.projectId === request.projectId &&
				existing.canonicalPath === request.canonicalPath
			)
				return existing;
		return undefined;
	}

	/**
	 * Check a grant for one operation: it must belong to this server, the
	 * project and the requesting connection, name the request's path, and its
	 * path must still resolve to the same regular file.
	 */
	async authorize(request: {
		readonly projectId: string;
		readonly grantId: string;
		readonly owner: Partial<TerminalPathGrantOwner>;
		readonly path: string;
	}): Promise<AuthorizedTerminalPathGrant> {
		const grant = this.grants.get(request.grantId);
		if (
			grant === undefined ||
			grant.serverId !== this.serverId ||
			grant.projectId !== request.projectId ||
			grant.clientId !== request.owner.clientId ||
			grant.connectionId !== request.owner.connectionId
		)
			throw refused('the file grant is not valid');
		const name = this.path.basename(grant.canonicalPath);
		if (request.path !== name)
			throw refused('the file grant names another file');
		let current: string;
		try {
			current = await this.fs.realpath(grant.canonicalPath);
		} catch {
			throw refused('the granted file is no longer there');
		}
		let isFile = false;
		try {
			isFile = await this.fs.isFile(current);
		} catch {
			isFile = false;
		}
		if (current !== grant.canonicalPath || !isFile)
			throw refused('the granted file has been replaced');
		return { grant, directory: this.path.dirname(grant.canonicalPath), name };
	}

	/** Release one grant held by this connection. Idempotent. */
	release(
		owner: TerminalPathGrantOwner,
		projectId: string,
		grantId: string,
	): boolean {
		const grant = this.grants.get(grantId);
		if (
			grant === undefined ||
			grant.connectionId !== owner.connectionId ||
			grant.clientId !== owner.clientId ||
			grant.projectId !== projectId
		)
			return false;
		this.drop(grantId);
		return true;
	}

	releaseConnection(connectionId: string): void {
		for (const grant of [...this.grants.values()])
			if (grant.connectionId === connectionId) this.drop(grant.grantId);
	}

	releaseProject(projectId: string): void {
		for (const grant of [...this.grants.values()])
			if (grant.projectId === projectId) this.drop(grant.grantId);
	}

	/** A terminal identity was retired (moved to another project). */
	releaseSession(projectId: string, sessionId: string): void {
		for (const grant of [...this.grants.values()])
			if (grant.projectId === projectId && grant.sessionId === sessionId)
				this.drop(grant.grantId);
	}

	/** Be told when a grant ends, to drop anything kept for it. */
	onRelease(listener: (grant: TerminalPathGrant) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	get size(): number {
		return this.grants.size;
	}

	private drop(grantId: string): void {
		const grant = this.grants.get(grantId);
		if (grant === undefined) return;
		this.grants.delete(grantId);
		for (const listener of this.listeners) {
			try {
				listener(grant);
			} catch {
				// A listener must not keep a grant alive.
			}
		}
	}
}

/** Parse a request payload's optional grant id. */
export function grantIdField(value: unknown): { readonly grantId?: string } {
	if (value === undefined) return {};
	if (typeof value !== 'string' || !GRANT_ID_PATTERN.test(value))
		throw refused('file grant id is invalid');
	return { grantId: value };
}
