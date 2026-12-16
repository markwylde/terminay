import { homedir } from 'node:os';
import nodePath from 'node:path';
import type {
	TerminalPathGrantOwner,
	TerminalPathGrantRegistry,
} from '../terminalService/pathGrants.js';
import {
	NODE_SELECTED_PATH_FILESYSTEM,
	readableFilePath,
	type SelectedPathFilesystem,
} from '../terminalService/openPath.js';

/** Why `open_file` will not open a path. */
export type OpenFileRefusalCode = 'not_found' | 'out_of_scope';

export class OpenFileRefusal extends Error {
	constructor(
		readonly code: OpenFileRefusalCode,
		message: string,
	) {
		super(message);
		this.name = 'OpenFileRefusal';
	}
}

/** One message for every file that cannot load: missing, unreadable, a
 * folder. An agent is never told which (ADR-0212). */
export const OPEN_FILE_NOT_FOUND = 'No readable file exists at that path.';

export const OPEN_FILE_NEEDS_WRITE =
	'The window you are talking from cannot open files outside the project.';

/** What the agent's window is asked to open. */
export interface OpenFileTarget {
	/** The absolute path the window opens: the file under the root as the
	 * workspace records it, or the canonical path of a file read through a
	 * grant. */
	readonly path: string;
	readonly grantId?: string;
}

export interface ResolveOpenFileOptions {
	readonly projectId: string;
	/** The path the agent named. */
	readonly path: string;
	/** The project's root as the workspace records it; `null` for none. */
	readonly projectRoot: string | null;
	/** The window connection the tab opens on. */
	readonly owner: TerminalPathGrantOwner;
	/** Whether that connection holds write scope. */
	readonly ownerCanWrite: boolean;
	/** The caller's session key: a terminal, a chat or a bot. */
	readonly sessionId: string;
	readonly grants?: Pick<TerminalPathGrantRegistry, 'issue'>;
	readonly home?: string;
	readonly platform?: NodeJS.Platform;
	readonly fs?: SelectedPathFilesystem;
}

/**
 * Decide how `open_file` opens a path (ADR-0212): the readable regular file
 * it names, as a project file when its canonical path is inside the project's
 * canonical root, or else through a single-file read grant (ADR-0160) for a
 * window that may hold one. Every file that cannot load is the same
 * `not_found`.
 */
export async function resolveOpenFile(
	options: ResolveOpenFileOptions,
): Promise<OpenFileTarget> {
	const platform = options.platform ?? process.platform;
	const path = platform === 'win32' ? nodePath.win32 : nodePath.posix;
	const fs = options.fs ?? NODE_SELECTED_PATH_FILESYSTEM;
	const notFound = () => new OpenFileRefusal('not_found', OPEN_FILE_NOT_FOUND);
	// The path as given: a file name may begin or end with a space.
	const requested = options.path;
	if (requested.length === 0 || /[\0\r\n]/u.test(requested)) throw notFound();

	const root =
		options.projectRoot === null || options.projectRoot.length === 0
			? null
			: options.projectRoot;
	const expanded = expandHome(requested, options.home ?? homedir(), platform);
	if (expanded === undefined) throw notFound();
	let absolute: string;
	if (path.isAbsolute(expanded)) absolute = expanded;
	else if (root === null) throw notFound();
	else absolute = path.resolve(root, expanded);

	let canonical: string;
	try {
		canonical = await readableFilePath(absolute, fs);
	} catch {
		throw notFound();
	}

	const canonicalRoot =
		root === null ? null : await fs.realpath(root).catch(() => null);
	if (
		root !== null &&
		canonicalRoot !== null &&
		isInside(path, canonicalRoot, canonical)
	)
		// The file under the root as the window records it, so a symlinked or
		// aliased root (`/var` and `/private/var`) still places it, and a
		// relative path never means a file under another folder's root.
		return { path: path.join(root, path.relative(canonicalRoot, canonical)) };

	if (options.grants === undefined) throw notFound();
	if (!options.ownerCanWrite)
		throw new OpenFileRefusal('out_of_scope', OPEN_FILE_NEEDS_WRITE);
	const grant = options.grants.issue({
		projectId: options.projectId,
		owner: options.owner,
		canonicalPath: canonical,
		sessionId: options.sessionId,
	});
	return { path: canonical, grantId: grant.grantId };
}

function expandHome(
	candidate: string,
	home: string,
	platform: NodeJS.Platform,
): string | undefined {
	if (!candidate.startsWith('~')) return candidate;
	if (candidate === '~') return home;
	const separator = candidate[1];
	if (separator === '/' || (platform === 'win32' && separator === '\\'))
		return `${home}${candidate.slice(1)}`;
	// `~user/…` names another account's home; it is not resolved.
	return undefined;
}

function isInside(
	path: typeof nodePath.posix,
	root: string,
	candidate: string,
): boolean {
	const relative = path.relative(root, candidate);
	return (
		relative.length > 0 &&
		relative !== '..' &&
		!relative.startsWith(`..${path.sep}`) &&
		!path.isAbsolute(relative)
	);
}
