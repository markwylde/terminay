import { execFile } from 'node:child_process';
import {
	chmod,
	lstat,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	readlink,
	rename,
	rm,
	symlink,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';

import type { ReleaseTree } from './layout.js';
import { stagedName } from './layout.js';
import {
	ARCHIVE_MANIFEST,
	type ArchiveManifest,
	type ExpectedRelease,
	validateUnpackedArchive,
} from './manifest.js';
import type { ReleaseChannel } from './resolve.js';

/**
 * Laying a verified archive down on disk, and switching between versions
 * without ever pointing `current` at something incomplete.
 *
 * Unpack, verify, then rename: the new version is fully present and hashed
 * before anything references it, and the reference itself changes in a single
 * atomic step. An interrupt at any point leaves `current` pointing at a
 * complete version — either the old one or the new one, never a half-built
 * directory.
 */

const execFileAsync = promisify(execFile);

export interface InstalledVersion {
	readonly directory: string;
	readonly name: string;
	readonly manifest: ArchiveManifest;
}

/**
 * The archive contains a single top-level directory. It is extracted into a
 * scratch directory first so a failed or partial unpack never appears under
 * `versions/`, where the next command would treat it as installed.
 */
export async function installArchive(options: {
	readonly layout: ReleaseTree;
	readonly archivePath: string;
	readonly channel: ReleaseChannel;
	readonly expected?: ExpectedRelease;
	/** Tests only: stands in for `rename` when moving directories into place. */
	readonly rename?: (from: string, to: string) => Promise<void>;
}): Promise<InstalledVersion> {
	const { layout, archivePath } = options;
	const move = options.rename ?? rename;
	await mkdir(layout.versionsDirectory, { recursive: true, mode: 0o755 });
	const scratch = await mkdtemp(join(layout.versionsDirectory, '.staging-'));
	let keepScratch = false;
	try {
		await execFileAsync('tar', ['-xzf', archivePath, '-C', scratch], {
			maxBuffer: 8 * 1024 * 1024,
		});
		const entries = await readdir(scratch, { withFileTypes: true });
		const roots = entries.filter((entry) => entry.isDirectory());
		if (roots.length !== 1 || entries.length !== roots.length) {
			throw new Error(
				'the server archive does not contain exactly one top-level directory',
			);
		}
		const unpacked = join(scratch, (roots[0] as { name: string }).name);
		const manifest = await validateUnpackedArchive(
			unpacked,
			options.expected ?? {},
		);
		const name = stagedName(
			options.channel,
			manifest.version,
			manifest.revision,
		);
		const directory = join(layout.versionsDirectory, name);
		// `directory` may be what `current` names and a server runs from, so it
		// is never deleted in place. An intact copy of this very build is kept.
		if (await isSameIntactBuild(directory, unpacked, manifest))
			return Object.freeze({ directory, name, manifest });
		await chmod(unpacked, 0o755);
		const existing = await lstat(directory).catch(() => undefined);
		if (existing === undefined) {
			await move(unpacked, directory);
			return Object.freeze({ directory, name, manifest });
		}
		// Anything else there is moved aside, not deleted: the gap is two
		// renames rather than a recursive delete, and the old copy can go back
		// if the new one cannot take its place. Scratch's cleanup deletes it.
		const displaced = `${unpacked}.displaced`;
		await move(directory, displaced);
		try {
			await move(unpacked, directory);
		} catch (error) {
			try {
				await move(displaced, directory);
			} catch (restoreError) {
				// The displaced copy is now the only one: keep it where it is.
				keepScratch = true;
				throw new AggregateError(
					[error, restoreError],
					`could not move ${name} into place, nor put the previous copy back; it is at ${displaced}`,
				);
			}
			throw error;
		}
		return Object.freeze({ directory, name, manifest });
	} finally {
		if (!keepScratch) await rm(scratch, { recursive: true, force: true });
	}
}

/**
 * Whether `directory` already holds exactly the build just unpacked: a real
 * `0755` directory with the same manifest byte for byte, every listed file
 * matching it with the owner read and execute bits it records (a lost execute
 * bit is damage; the group and other bits a umask adds or strips are not, as
 * a fresh unpack under that umask would differ the same way), and nothing
 * else in the tree: no unlisted file and no symbolic link at any depth.
 */
async function isSameIntactBuild(
	directory: string,
	unpacked: string,
	manifest: ArchiveManifest,
): Promise<boolean> {
	const info = await lstat(directory).catch(() => undefined);
	if (info === undefined || !info.isDirectory()) return false;
	if ((info.mode & 0o777) !== 0o755) return false;
	const [installed, fresh] = await Promise.all([
		readFile(join(directory, ARCHIVE_MANIFEST)).catch(() => undefined),
		readFile(join(unpacked, ARCHIVE_MANIFEST)),
	]);
	if (installed === undefined || !installed.equals(fresh)) return false;
	const listed = new Map(
		manifest.files.map((file) => [file.path, Number.parseInt(file.mode, 8)]),
	);
	if (!(await holdsOnlyListedFiles(directory, '', listed))) return false;
	try {
		await validateUnpackedArchive(directory);
	} catch {
		return false;
	}
	for (const [path, recorded] of listed) {
		const kept = (await lstat(join(directory, path))).mode;
		if ((kept & recorded & 0o500) !== (recorded & 0o500)) return false;
	}
	return true;
}

/** Walks without following links: directories, listed files and the manifest only. */
async function holdsOnlyListedFiles(
	root: string,
	relative: string,
	listed: ReadonlyMap<string, number>,
): Promise<boolean> {
	const entries = await readdir(join(root, relative), {
		withFileTypes: true,
	}).catch(() => undefined);
	if (entries === undefined) return false;
	for (const entry of entries) {
		const path = relative === '' ? entry.name : `${relative}/${entry.name}`;
		if (entry.isDirectory()) {
			if (!(await holdsOnlyListedFiles(root, path, listed))) return false;
		} else if (!entry.isFile()) {
			return false;
		} else if (!listed.has(path) && path !== ARCHIVE_MANIFEST) {
			return false;
		}
	}
	return true;
}

/** Point `current` at a version. Written beside the link, then renamed over it. */
export async function activate(
	layout: ReleaseTree,
	versionName: string,
): Promise<void> {
	const target = join(layout.versionsDirectory, versionName);
	const info = await lstat(target).catch(() => undefined);
	if (info === undefined || !info.isDirectory())
		throw new Error(`cannot activate ${versionName}: it is not installed`);
	await mkdir(dirname(layout.currentLink), { recursive: true, mode: 0o755 });
	const temporary = `${layout.currentLink}.tmp`;
	await rm(temporary, { force: true });
	// Relative, so the tree can be relocated and inspected without the link
	// dangling in a way that hides which version was active.
	await symlink(join('versions', versionName), temporary);
	await rename(temporary, layout.currentLink);
}

export async function activeVersion(
	layout: ReleaseTree,
): Promise<string | undefined> {
	const target = await readlink(layout.currentLink).catch(() => undefined);
	return target === undefined ? undefined : basename(target);
}

/** Roll back to a version known to have run. Identical to activation. */
export async function rollback(
	layout: ReleaseTree,
	versionName: string,
): Promise<void> {
	await activate(layout, versionName);
}

export async function installedVersions(
	layout: ReleaseTree,
): Promise<readonly string[]> {
	const entries = await readdir(layout.versionsDirectory, {
		withFileTypes: true,
	}).catch(() => []);
	return entries
		.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
		.map((entry) => entry.name)
		.sort();
}

/**
 * Keep the active version and one previous, so a bad upgrade always has
 * something proven to fall back to and disk use stays bounded.
 */
export async function retain(
	layout: ReleaseTree,
	keep: readonly string[],
): Promise<readonly string[]> {
	const kept = new Set(keep.filter((name) => name.length > 0));
	const removed: string[] = [];
	for (const name of await installedVersions(layout)) {
		if (kept.has(name)) continue;
		await rm(join(layout.versionsDirectory, name), {
			recursive: true,
			force: true,
		});
		removed.push(name);
	}
	return removed;
}
