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

type ObservationStorage = Pick<
	FileCatalogStorage,
	'readDirectory' | 'lstat' | 'realpath'
>;

/**
 * The canonical path a watch or folder-size request observes: the root itself
 * for `''`, otherwise the request resolved through the project's or linked
 * folder's resolver. A target outside that root, through a symlink anywhere in
 * its path, throws `path_escape` before any filesystem call is made on it.
 */
export function resolveObservationTarget(
	resolver: CanonicalProjectPathResolver,
	resource: string,
	canonicalRoot?: string,
): Promise<string> {
	if (resource === '')
		return canonicalRoot === undefined
			? resolver.root()
			: Promise.resolve(canonicalRoot);
	return resolver.resolve(
		resource,
		canonicalRoot === undefined ? {} : { canonicalRoot },
	);
}

/**
 * The directory a host may hand to `fs.watch`, which follows links, and the
 * file within it when the target is a file. The target is resolved inside the
 * root, must not have become a symlink, and the directory must still
 * canonicalize to itself inside the root immediately before it is returned.
 */
export async function resolveWatchTarget(input: {
	readonly resolver: CanonicalProjectPathResolver;
	readonly storage: Pick<ObservationStorage, 'lstat' | 'realpath'>;
	readonly resource: string;
	readonly signal: AbortSignal;
}): Promise<{ readonly directory: string; readonly fileName?: string }> {
	const { resolver, storage, resource, signal } = input;
	const lstat = requireLstat(storage);
	signal.throwIfAborted();
	const canonicalRoot = await resolver.root();
	const target = await resolveObservationTarget(
		resolver,
		resource,
		canonicalRoot,
	);
	const targetStat = await lstat(target);
	if (targetStat.isSymbolicLink === true)
		throw escaped('watch target changed while the watch started');
	const separator = separatorOf(canonicalRoot);
	const isDirectory = targetStat.isDirectory === true;
	const directory = isDirectory ? target : parentOf(target, separator);
	if (
		!contains(canonicalRoot, directory, separator) ||
		(await storage.realpath(directory)) !== directory
	)
		throw escaped('watched directory changed while the watch started');
	signal.throwIfAborted();
	return isDirectory
		? { directory }
		: {
				directory,
				fileName: target.slice(directory.length).replace(/^[\\/]+/u, ''),
			};
}

/**
 * Size a project-relative target without leaving its root: the target is
 * resolved canonically, symlinks beneath it are never followed or counted, a
 * queued directory is listed only while it still canonicalizes to itself
 * inside the root, and the walk fails once it would list more than
 * `maxDirectories` directories.
 */
export async function calculateFolderSize(input: {
	readonly resolver: CanonicalProjectPathResolver;
	readonly storage: ObservationStorage;
	readonly resource: string;
	readonly signal: AbortSignal;
	readonly progress: (value: FolderSizeCounters) => void;
	readonly maxDirectories?: number;
}): Promise<FolderSizeCounters> {
	const { resolver, storage, resource, signal, progress } = input;
	const maxDirectories = input.maxDirectories ?? MAX_FOLDER_SIZE_DIRECTORIES;
	if (!Number.isSafeInteger(maxDirectories) || maxDirectories <= 0)
		throw new RangeError('maxDirectories must be a positive safe integer');
	const lstat = requireLstat(storage);
	signal.throwIfAborted();
	// One root canonicalization for the whole job (ADR-0020).
	const canonicalRoot = await resolver.root();
	const separator = separatorOf(canonicalRoot);
	const root = await resolveObservationTarget(
		resolver,
		resource,
		canonicalRoot,
	);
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
	const stillContained = async (directory: string): Promise<boolean> => {
		try {
			const now = await storage.realpath(directory);
			return now === directory && contains(canonicalRoot, now, separator);
		} catch {
			return false;
		}
	};
	const stack = [root];
	let bytes = 0;
	let files = 0;
	let directories = 0;
	while (stack.length > 0) {
		signal.throwIfAborted();
		const current = stack.pop() as string;
		// A queued directory may have been replaced, removed, or put under a
		// symlink since it was listed: list it only while it still
		// canonicalizes to itself inside the root.
		if (current !== root && !(await stillContained(current))) continue;
		if (directories >= maxDirectories)
			throw new RangeError('folder-size directory limit reached');
		const entries = await storage.readDirectory(current, signal);
		directories += 1;
		for (const entry of entries) {
			signal.throwIfAborted();
			if (entry.isSymbolicLink === true) continue;
			const child = joinChild(current, entry.name, separator);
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

function requireLstat(
	storage: Pick<ObservationStorage, 'lstat'>,
): NonNullable<ObservationStorage['lstat']> {
	if (storage.lstat === undefined)
		throw new TypeError('observation storage must provide lstat');
	return storage.lstat;
}

function escaped(message: string): FileServiceError {
	return new FileServiceError('path_escape', message);
}

/** The separator of the host's own canonical paths, decided from the root
 * alone: on POSIX a backslash is an ordinary filename character. */
function separatorOf(canonicalRoot: string): '/' | '\\' {
	return /^[A-Za-z]:[\\/]/u.test(canonicalRoot) ||
		canonicalRoot.startsWith('\\\\')
		? '\\'
		: '/';
}

function contains(root: string, path: string, separator: string): boolean {
	if (path === root) return true;
	const prefix = root.endsWith(separator) ? root : `${root}${separator}`;
	return path.startsWith(prefix);
}

function parentOf(path: string, separator: string): string {
	const index = path.lastIndexOf(separator);
	if (index <= 0) return separator === '/' ? '/' : path;
	const parent = path.slice(0, index);
	// `C:` alone is drive-relative; keep the drive root's separator.
	return /^[A-Za-z]:$/u.test(parent) ? `${parent}${separator}` : parent;
}

/** A directory entry's name is one segment of its canonical parent. */
function joinChild(parent: string, name: string, separator: string): string {
	if (
		name.length === 0 ||
		name === '.' ||
		name === '..' ||
		name.includes('/') ||
		(separator === '\\' && name.includes('\\'))
	)
		throw new FileServiceError('invalid_path', 'directory entry is invalid');
	return parent.endsWith(separator)
		? `${parent}${name}`
		: `${parent}${separator}${name}`;
}
