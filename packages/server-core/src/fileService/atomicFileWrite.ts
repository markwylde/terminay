import { randomBytes } from 'node:crypto';
import { chmod, open, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/** Permission bits a replacement keeps: read, write and execute for owner,
 * group and other. setuid, setgid and sticky are never carried. */
const PERMISSION_BITS = 0o777;
/** A new file's mode before the umask, as for any newly created file. */
const NEW_FILE_MODE = 0o666;
/** An unfinished replacement is readable and writable by its owner only. */
export const TEMPORARY_FILE_MODE = 0o600;
/** `chmod` errors from a filesystem that cannot hold the mode asked for. On a
 * file this process has just created, EPERM means exactly that: FAT and exFAT
 * refuse any mode their mount options do not allow. */
const MODE_UNSUPPORTED = new Set(['ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EPERM']);

export interface AtomicFileWriteOptions {
	readonly signal?: AbortSignal | undefined;
	/** The exact permissions the written file gets, whatever the target had.
	 * Omitted, an existing target keeps its permission bits and a new file
	 * gets the default mode for this process's umask. */
	readonly mode?: number | undefined;
}

/**
 * A temporary path beside `destination` whose name never depends on the
 * destination's: `.terminay-<24 hex>.tmp`, 38 bytes, so any name the
 * filesystem accepts can be replaced (ADR-0204).
 */
export function atomicTemporaryPath(destination: string): string {
	return join(
		dirname(destination),
		`.terminay-${randomBytes(12).toString('hex')}.tmp`,
	);
}

/**
 * Replace or create `destination` with `bytes` atomically: write a temporary
 * file beside it, flush it, and rename it over the destination. An existing
 * destination keeps its permission bits, set with `fchmod` so the umask cannot
 * clear them; the temporary file is owner-only until then (ADR-0204).
 */
export async function writeFileAtomically(
	destination: string,
	bytes: Uint8Array,
	options: AtomicFileWriteOptions = {},
): Promise<void> {
	const { signal } = options;
	signal?.throwIfAborted();
	const existing = await existingFileOf(destination);
	const fixedMode =
		options.mode === undefined ? undefined : options.mode & PERMISSION_BITS;
	const keepsMode = fixedMode !== undefined || existing !== undefined;
	signal?.throwIfAborted();
	const temporary = atomicTemporaryPath(destination);
	// A new file with no fixed mode is created as any new file is: its
	// temporary file already has its final, umask-filtered permissions.
	const handle = await open(
		temporary,
		'wx',
		keepsMode ? TEMPORARY_FILE_MODE : NEW_FILE_MODE,
	);
	let pending: typeof handle | undefined = handle;
	try {
		signal?.throwIfAborted();
		await handle.writeFile(bytes);
		if (fixedMode !== undefined) await applyPermissionBits(handle, fixedMode);
		else if (existing !== undefined)
			await applyPermissionBits(
				handle,
				keptPermissionBits(existing.mode, existing.gid, (await handle.stat()).gid),
			);
		await handle.sync();
		pending = undefined;
		await handle.close();
		signal?.throwIfAborted();
		await rename(temporary, destination);
	} catch (error) {
		// Close before removing: Windows cannot remove an open file.
		await pending?.close().catch(() => undefined);
		// A read-only temporary file cannot be removed on Windows.
		await chmod(temporary, TEMPORARY_FILE_MODE).catch(() => undefined);
		await rm(temporary, { force: true }).catch(() => undefined);
		throw error;
	}
}

/** The destination's mode and group, or undefined when it does not exist.
 * Any other stat failure, and a destination that is not a regular file, fail
 * before anything is written. */
async function existingFileOf(
	path: string,
): Promise<{ readonly mode: number; readonly gid: number } | undefined> {
	let stats: Awaited<ReturnType<typeof stat>>;
	try {
		stats = await stat(path);
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
		throw error;
	}
	if (!stats.isFile()) {
		throw Object.assign(
			new Error(
				`${stats.isDirectory() ? 'EISDIR: illegal operation on a directory' : 'EINVAL: not a regular file'}, write '${path}'`,
			),
			{ code: stats.isDirectory() ? 'EISDIR' : 'EINVAL', path },
		);
	}
	return { mode: Number(stats.mode), gid: Number(stats.gid) };
}

/**
 * The permission bits a replacement of a file with `mode` and group `gid` gets
 * when the replacement's group is `newGid`. The replacement is a new file
 * owned by this process's user and group. When that group differs, its
 * members are people the old file gave only the "other" bits, so the group
 * bits are capped at those; no one gains access by the save (ADR-0204).
 */
export function keptPermissionBits(
	mode: number,
	gid: number,
	newGid: number,
): number {
	const bits = mode & PERMISSION_BITS;
	if (gid === newGid) return bits;
	const other = bits & 0o007;
	return (bits & 0o707) | (bits & (other << 3));
}

/** Give an open file exactly `mode`'s permission bits, past the umask. A
 * filesystem that cannot hold POSIX modes is left as it is. */
export async function applyPermissionBits(
	handle: { chmod(mode: number): Promise<void> },
	mode: number,
): Promise<void> {
	try {
		await handle.chmod(mode & PERMISSION_BITS);
	} catch (error) {
		if (!MODE_UNSUPPORTED.has((error as NodeJS.ErrnoException).code ?? ''))
			throw error;
	}
}
