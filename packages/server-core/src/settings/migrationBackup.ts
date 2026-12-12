import { createHash, randomUUID } from 'node:crypto';
import * as fsp from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

/**
 * The backup a settings migration leaves beside the settings file, so every
 * migration keeps a rollback point and not only the first.
 *
 * A backup is named by the schema version and revision of the source it
 * holds, is never overwritten, and stands for a migration only when it holds
 * exactly that migration's source. A different source that carries the same
 * schema version and revision is kept beside it under a name that adds a
 * digest of its bytes. Every write is flushed and published atomically
 * (ADR-0088), and any read or write that fails stops the migration rather than
 * letting it replace the settings without a backup (ADR-0173).
 */

const PREFIX = '.pre-migration.';
const DIGEST_HEX_LENGTH = 16;
const DIRECTORY_FLUSH = process.platform !== 'win32';

/** A non-negative safe integer as digits, or `none`: nothing from the source
 * other than digits ever reaches the file name. */
function nameComponent(value: unknown): string {
	return Number.isSafeInteger(value) && (value as number) >= 0
		? String(value)
		: 'none';
}

function field(source: unknown, key: string): unknown {
	return typeof source === 'object' && source !== null && !Array.isArray(source)
		? (source as Record<string, unknown>)[key]
		: undefined;
}

/** `<settings file>.pre-migration.schema-<S>.revision-<R>.json`. */
export function settingsMigrationBackupPath(
	settingsPath: string,
	source: unknown,
): string {
	const schema = nameComponent(field(source, 'schemaVersion'));
	const revision = nameComponent(field(source, 'revision'));
	return `${settingsPath}${PREFIX}schema-${schema}.revision-${revision}.json`;
}

function digestPath(backupPath: string, bytes: Uint8Array): string {
	const digest = createHash('sha256')
		.update(bytes)
		.digest('hex')
		.slice(0, DIGEST_HEX_LENGTH);
	return `${backupPath.slice(0, -'.json'.length)}.${digest}.json`;
}

function serialize(source: unknown): Buffer {
	const text = JSON.stringify(source);
	if (text === undefined)
		throw new Error('settings migration source cannot be serialized');
	return Buffer.from(text, 'utf8');
}

async function flushDirectory(directory: string): Promise<void> {
	if (!DIRECTORY_FLUSH) return;
	try {
		const handle = await fsp.open(directory, 'r');
		try {
			await handle.sync();
		} finally {
			await handle.close();
		}
	} catch {
		/* some filesystems refuse a directory flush; the file itself is durable */
	}
}

/** Create `path` holding `bytes`, flushed. A write that fails after the file
 * was created removes it again, so no partial file is left under that name. */
async function writeFlushed(path: string, bytes: Uint8Array): Promise<void> {
	const handle = await fsp.open(path, 'wx', 0o600);
	try {
		await handle.writeFile(bytes);
		await handle.sync();
	} catch (error) {
		await handle.close().catch(() => undefined);
		await removeQuietly(path);
		throw error;
	}
	await handle.close();
}

/** Best-effort cleanup: a failure here never hides the outcome it follows. */
async function removeQuietly(path: string): Promise<void> {
	try {
		await fsp.rm(path, { force: true });
	} catch {
		/* left for the next start to ignore; the backup's outcome stands */
	}
}

/** Create `target` holding `bytes`, or report that it already exists. The
 * target never appears partly written: the bytes are flushed to a temporary
 * file first and then linked into place, which fails if the target exists. */
async function createExclusively(
	target: string,
	bytes: Uint8Array,
): Promise<'created' | 'exists'> {
	const temporary = join(
		dirname(target),
		`.${basename(target)}.${randomUUID()}.tmp`,
	);
	try {
		await writeFlushed(temporary, bytes);
		try {
			await fsp.link(temporary, target);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'EEXIST') return 'exists';
			// No hard links here (filesystems report that with many different
			// codes): an exclusive create, flushed before return. A real failure
			// to write the backup is reported by this write instead.
			try {
				await writeFlushed(target, bytes);
			} catch (fallbackError) {
				if ((fallbackError as NodeJS.ErrnoException).code === 'EEXIST')
					return 'exists';
				throw fallbackError;
			}
		}
		await flushDirectory(dirname(target));
		return 'created';
	} finally {
		await removeQuietly(temporary);
	}
}

function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
	if (left.byteLength !== right.byteLength) return false;
	for (let index = 0; index < left.byteLength; index += 1)
		if (left[index] !== right[index]) return false;
	return true;
}

/** Write `bytes` to `target` unless it already holds exactly them. Returns
 * whether the target now holds them; a read of an existing target that fails
 * is thrown, never taken to mean "different". */
async function backUpTo(target: string, bytes: Buffer): Promise<boolean> {
	if ((await createExclusively(target, bytes)) === 'created') return true;
	const existing = await fsp.readFile(target);
	return sameBytes(existing, bytes);
}

/**
 * Durably keep `source` as the backup of the migration about to replace the
 * settings at `settingsPath`, and return the path that holds it. Throws when
 * the backup cannot be written or an existing one cannot be read, so the
 * caller does not commit a migration without a rollback point.
 */
export async function writeSettingsMigrationBackup(
	settingsPath: string,
	source: unknown,
): Promise<string> {
	const bytes = serialize(source);
	const backupPath = settingsMigrationBackupPath(settingsPath, source);
	await fsp.mkdir(dirname(backupPath), { recursive: true, mode: 0o700 });
	if (await backUpTo(backupPath, bytes)) return backupPath;
	// The name is taken by a different source with the same schema version and
	// revision: keep both, this one under a name derived from its bytes.
	const sibling = digestPath(backupPath, bytes);
	if (await backUpTo(sibling, bytes)) return sibling;
	throw new Error(
		`settings migration backup ${sibling} does not hold the content its name was derived from`,
	);
}
