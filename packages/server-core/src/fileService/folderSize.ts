import type { FileCatalogStorage } from './catalog.js';
import type { CanonicalProjectPathResolver } from './pathResolver.js';
import { FileServiceError } from './types.js';

/**
 * The most directories one `files.folder-size` job lists before it fails.
 * Every server host uses this one bound (ADR-0192).
 */
export const MAX_FOLDER_SIZE_DIRECTORIES = 50_000;

export interface FolderSizeCounters {
	readonly bytes: number;
	readonly files: number;
	readonly directories: number;
}

/**
 * The canonical path a watch or folder-size request observes: the root itself
 * for `''`, otherwise the request resolved through the project's or linked
 * folder's resolver. A target outside that root, through a symlink anywhere in
 * its path, throws `path_escape` before any filesystem call is made on it.
 */
export function resolveObservationTarget(
	resolver: CanonicalProjectPathResolver,
	resource: string,
): Promise<string> {
	return resource === '' ? resolver.root() : resolver.resolve(resource);
}

/**
 * Size a project-relative target without leaving its root: the target is
 * resolved canonically, symlinks beneath it are never followed or counted, and
 * the walk fails once it has listed more than `maxDirectories` directories.
 */
export async function calculateFolderSize(input: {
	readonly resolver: CanonicalProjectPathResolver;
	readonly storage: Pick<FileCatalogStorage, 'readDirectory' | 'lstat'>;
	readonly resource: string;
	readonly signal: AbortSignal;
	readonly progress: (value: FolderSizeCounters) => void;
	readonly maxDirectories?: number;
}): Promise<FolderSizeCounters> {
	const { resolver, storage, resource, signal, progress } = input;
	const maxDirectories = input.maxDirectories ?? MAX_FOLDER_SIZE_DIRECTORIES;
	const lstat = storage.lstat;
	if (lstat === undefined)
		throw new TypeError('folder-size storage must provide lstat');
	const root = await resolveObservationTarget(resolver, resource);
	signal.throwIfAborted();
	const rootStat = await lstat(root);
	if (rootStat.isFile === true) {
		const result = { bytes: rootStat.size ?? 0, files: 1, directories: 0 };
		progress(result);
		return result;
	}
	if (rootStat.isDirectory !== true)
		throw new FileServiceError(
			'not_directory',
			'folder-size target is not a directory',
		);
	const stack = [root];
	let bytes = 0;
	let files = 0;
	let directories = 0;
	while (stack.length > 0) {
		signal.throwIfAborted();
		if (directories >= maxDirectories)
			throw new RangeError('folder-size directory limit reached');
		const current = stack.pop() as string;
		const entries = await storage.readDirectory(current, signal);
		directories += 1;
		for (const entry of entries) {
			signal.throwIfAborted();
			if (entry.isSymbolicLink === true) continue;
			const child = joinChild(current, entry.name);
			if (entry.isDirectory === true && entry.isSymbolicLink === false) {
				stack.push(child);
				continue;
			}
			const childStat = await lstat(child);
			if (childStat.isSymbolicLink === true) continue;
			if (childStat.isDirectory === true) stack.push(child);
			else if (childStat.isFile === true) {
				files += 1;
				bytes += childStat.size ?? 0;
			}
		}
		progress({ bytes, files, directories });
	}
	return { bytes, files, directories };
}

/** A directory entry's name is one segment; the parent is already canonical. */
function joinChild(parent: string, name: string): string {
	if (name.length === 0 || name === '.' || name === '..' || /[\\/]/u.test(name))
		throw new FileServiceError('invalid_path', 'directory entry is invalid');
	const separator = parent.includes('\\') && !parent.includes('/') ? '\\' : '/';
	return parent.endsWith(separator)
		? `${parent}${name}`
		: `${parent}${separator}${name}`;
}
