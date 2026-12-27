import { randomUUID } from 'node:crypto';
import type { FileHandle } from 'node:fs/promises';
import {
	chmod,
	mkdir,
	open,
	readlink,
	realpath,
	rename,
	stat,
	unlink,
} from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, sep } from 'node:path';

const DEFAULT_CONFIG_MODE = 0o600;
const MAX_LINKS = 40;

/**
 * The file a write to `path` lands in: what its symbolic links resolve to, so
 * that the rename replaces that file and never a link. A link whose target does
 * not exist resolves to that target.
 */
async function resolveWriteTarget(path: string): Promise<string> {
	try {
		return await realpath(path);
	} catch (cause) {
		if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') {
			throw cause;
		}
	}

	let current = path;
	for (let followed = 0; followed < MAX_LINKS; followed += 1) {
		let link: string;
		try {
			link = await readlink(current);
		} catch (cause) {
			const { code } = cause as NodeJS.ErrnoException;
			// Nothing there, or no longer a link.
			if (code === 'ENOENT' || code === 'EINVAL') {
				return current;
			}
			throw cause;
		}
		// Not normalised: `..` after a linked folder is the filesystem's to resolve.
		current = isAbsolute(link)
			? link
			: `${await realpath(dirname(current))}/${link}`;
	}
	throw new Error(`Too many symbolic links: ${path}`);
}

/**
 * Atomically replace a provider config from a temporary file in the same
 * directory. Existing permissions are copied to the replacement. A symbolic
 * link stays in place and the file it resolves to is replaced.
 */
export async function atomicWriteConfig(
	path: string,
	content: string,
): Promise<void> {
	const resolved = await resolveWriteTarget(path);
	const parent = dirname(resolved);
	// A dangling link may keep a `..`. Whatever it steps back out of must already
	// exist: creating it would make the link reach a file that was never read.
	const segments = parent.split(sep);
	const lastUp = segments.lastIndexOf('..');
	if (lastUp !== -1) {
		await realpath(segments.slice(0, lastUp + 1).join(sep));
	}
	await mkdir(parent, { recursive: true });
	// Canonical before any `join`, which would drop a linked folder before `..`.
	const directory = await realpath(parent);
	const target = join(directory, basename(resolved));

	let mode = DEFAULT_CONFIG_MODE;
	try {
		const details = await stat(target);
		if (!details.isFile()) {
			throw new Error(`${path} is not a regular file; refusing to replace it.`);
		}
		mode = details.mode & 0o7777;
	} catch (cause) {
		if ((cause as NodeJS.ErrnoException).code !== 'ENOENT') {
			throw cause;
		}
	}

	const temporaryPath = join(
		directory,
		`.${basename(target)}.${randomUUID()}.tmp`,
	);
	let handle: FileHandle | undefined;
	try {
		handle = await open(temporaryPath, 'wx', mode);
		await handle.writeFile(content, 'utf8');
		await handle.sync();
		await handle.close();
		handle = undefined;

		// An explicit chmod avoids the process umask changing an existing file's
		// permissions when its replacement is created.
		await chmod(temporaryPath, mode);
		await rename(temporaryPath, target);
	} catch (cause) {
		await handle?.close().catch(() => undefined);
		await unlink(temporaryPath).catch(() => undefined);
		throw cause;
	}
}
