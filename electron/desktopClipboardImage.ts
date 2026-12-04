import { randomUUID } from 'node:crypto';
import {
	lstat,
	mkdir,
	open,
	readdir,
	rmdir,
	stat,
	unlink,
} from 'node:fs/promises';
import path from 'node:path';
import {
	ensureScratchDirectory,
	UnsafeScratchDirectoryError,
} from '../packages/server-core/src/scratchDirectory.ts';

/**
 * Where Desktop keeps the PNGs it makes from an image-only clipboard so a
 * Local terminal can be handed a path (ADR-0164).
 *
 * The folder lives in Desktop's own data directory, never the shared system
 * temporary directory, and is checked before every write: created `0700`,
 * refused if it is a link, not a directory, another account's, or reachable by
 * group or other, and its parent must not be writable by anyone else. Each
 * image is created exclusively with mode `0600`, and images older than a day
 * are swept away.
 */

export const DESKTOP_CLIPBOARD_DIRECTORY_NAME = 'clipboard-images';
export const DESKTOP_CLIPBOARD_IMAGE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const IMAGE_NAME =
	/^clipboard-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.png$/;

export interface DesktopClipboardImageOptions {
	readonly platform?: NodeJS.Platform;
	readonly uid?: number;
	/** Milliseconds since the epoch the sweep measures age from. */
	readonly now?: number;
	/** Deletes one swept image. Tests replace it to make a deletion fail. */
	readonly removeFile?: (filePath: string) => Promise<void>;
}

function currentUid(): number | undefined {
	return typeof process.getuid === 'function' ? process.getuid() : undefined;
}

export function desktopClipboardDirectory(dataDirectory: string): string {
	return path.join(dataDirectory, DESKTOP_CLIPBOARD_DIRECTORY_NAME);
}

/** Why the data directory may not hold clipboard images, or null if it may. */
async function dataDirectoryProblem(
	dataDirectory: string,
	platform: NodeJS.Platform,
	uid: number | undefined,
): Promise<string | null> {
	// Followed on purpose: a data directory the owner linked elsewhere is
	// fine, so long as where it leads is theirs and closed to other writers.
	const info = await stat(dataDirectory);
	if (!info.isDirectory()) return 'it is not a directory';
	if (platform === 'win32') return null;
	if (uid !== undefined && info.uid !== uid)
		return 'it belongs to another account';
	if ((info.mode & 0o022) !== 0) return 'other accounts can write to it';
	return null;
}

/** Why the clipboard directory may not be used, or null if it may. Read-only. */
async function clipboardDirectoryProblem(
	directory: string,
	platform: NodeJS.Platform,
	uid: number | undefined,
): Promise<string | null> {
	const info = await lstat(directory);
	if (info.isSymbolicLink()) return 'it is a symbolic link';
	if (!info.isDirectory()) return 'it is not a directory';
	if (platform === 'win32') return null;
	if (uid !== undefined && info.uid !== uid)
		return 'it belongs to another account';
	if ((info.mode & 0o077) !== 0) return 'other accounts can reach it';
	return null;
}

/**
 * Deletes clipboard images last modified more than a day ago. It never makes
 * the folder, never follows or removes a link, touches nothing in a folder a
 * write would refuse, and never throws: a sweep must not cost a paste.
 * Resolves to the number of images deleted.
 */
export async function sweepDesktopClipboardImages(
	dataDirectory: string,
	options: DesktopClipboardImageOptions = {},
): Promise<number> {
	const platform = options.platform ?? process.platform;
	const uid = options.uid ?? currentUid();
	const now = options.now ?? Date.now();
	const removeFile = options.removeFile ?? unlink;
	const directory = desktopClipboardDirectory(dataDirectory);
	try {
		if ((await dataDirectoryProblem(dataDirectory, platform, uid)) !== null)
			return 0;
		if ((await clipboardDirectoryProblem(directory, platform, uid)) !== null)
			return 0;
		const names = await readdir(directory);
		let deleted = 0;
		for (const name of names) {
			if (!IMAGE_NAME.test(name)) continue;
			const filePath = path.join(directory, name);
			try {
				const info = await lstat(filePath);
				if (!info.isFile()) continue;
				if (now - info.mtimeMs <= DESKTOP_CLIPBOARD_IMAGE_MAX_AGE_MS) continue;
				await removeFile(filePath);
				deleted += 1;
			} catch {
				// Gone already, or not ours to delete: leave it.
			}
		}
		return deleted;
	} catch {
		return 0;
	}
}

/**
 * Writes an image-only clipboard item where only this account can read it and
 * returns the path a Local terminal is handed. Throws
 * `UnsafeScratchDirectoryError` rather than write anywhere another account
 * could reach.
 */
export async function writeDesktopClipboardImage(
	imageBytes: Uint8Array,
	dataDirectory: string,
	options: DesktopClipboardImageOptions = {},
): Promise<string> {
	const platform = options.platform ?? process.platform;
	const uid = options.uid ?? currentUid();
	await mkdir(dataDirectory, { recursive: true, mode: 0o700 });
	const problem = await dataDirectoryProblem(dataDirectory, platform, uid);
	if (problem !== null)
		throw new UnsafeScratchDirectoryError(dataDirectory, problem);
	const directory = desktopClipboardDirectory(dataDirectory);
	await ensureScratchDirectory(directory, { platform, uid });
	await sweepDesktopClipboardImages(dataDirectory, options);
	const filePath = path.join(directory, `clipboard-${randomUUID()}.png`);
	// Created, never opened: with O_EXCL a name that already exists, a link
	// included, is refused rather than written through.
	const file = await open(filePath, 'wx', 0o600);
	try {
		await file.writeFile(imageBytes);
	} catch (error) {
		await file.close().catch(() => undefined);
		await unlink(filePath).catch(() => undefined);
		throw error;
	}
	await file.close();
	return filePath;
}

/** The shared folder Desktop used to write clipboard images into. */
export const LEGACY_DESKTOP_CLIPBOARD_DIRECTORY_NAME = 'terminay-clipboard';

/**
 * Removes the clipboard images an earlier Desktop left in the shared
 * temporary folder, where other accounts can read them. Only a real folder
 * this account owns is entered, and only regular files this account owns and
 * named as Desktop named them are deleted; a link is removed as a link at
 * most, never followed. The folder goes too once it is empty. Never throws.
 */
export async function removeLegacyDesktopClipboardImages(
	temporaryDirectory: string,
	options: Pick<DesktopClipboardImageOptions, 'platform' | 'uid'> = {},
): Promise<number> {
	const platform = options.platform ?? process.platform;
	const uid = options.uid ?? currentUid();
	const directory = path.join(
		temporaryDirectory,
		LEGACY_DESKTOP_CLIPBOARD_DIRECTORY_NAME,
	);
	try {
		const info = await lstat(directory);
		if (info.isSymbolicLink() || !info.isDirectory()) return 0;
		if (platform !== 'win32' && uid !== undefined && info.uid !== uid) return 0;
		let deleted = 0;
		for (const name of await readdir(directory)) {
			if (!IMAGE_NAME.test(name)) continue;
			const filePath = path.join(directory, name);
			try {
				const entry = await lstat(filePath);
				if (!entry.isFile()) continue;
				if (platform !== 'win32' && uid !== undefined && entry.uid !== uid)
					continue;
				await unlink(filePath);
				deleted += 1;
			} catch {
				// Gone already, or not ours to delete: leave it.
			}
		}
		await rmdir(directory).catch(() => undefined);
		return deleted;
	} catch {
		return 0;
	}
}
