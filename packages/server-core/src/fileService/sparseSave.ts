import { randomUUID } from 'node:crypto';
import { lstat, open, realpath, rename, rm, stat } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, sep } from 'node:path';
import {
	applyPermissionBits,
	keptPermissionBits,
	TEMPORARY_FILE_MODE,
} from './atomicFileWrite.js';
import { FileServiceError } from './types.js';

const COPY_CHUNK_BYTES = 64 * 1024;
const MAX_SPARSE_FILE_EDITS = 10_000;
const MAX_SPARSE_FILE_EDIT_BYTES = 1024 * 1024;
const MAX_SPARSE_FILE_INSERTED_BYTES = 8 * 1024 * 1024;

export interface SparseFileEdit {
	readonly dataBase64: string;
	readonly end: number;
	readonly start: number;
}

/** A sparse save (`file.save-sparse`): sorted byte-range edits to one file,
 * guarded by the revision the client last read. Both paths are absolute. */
export interface SparseFileSaveRequest {
	readonly edits: readonly SparseFileEdit[];
	readonly expectedIno: number;
	readonly expectedMtimeMs: number;
	readonly expectedSize: number;
	readonly path: string;
	readonly projectRoot: string;
}

export interface SparseFileSaveResult {
	readonly byteLength: number;
	readonly path: string;
	readonly savedAt: string;
	readonly size: number;
}

interface FileStats {
	readonly dev: number;
	readonly gid: number;
	readonly ino: number;
	readonly mode: number;
	readonly mtimeMs: number;
	readonly size: number;
	isFile(): boolean;
}

interface ScopedFile {
	readonly canonicalPath: string;
	readonly stats: FileStats;
}

/**
 * The bounded sparse save every server host serves: applies sorted byte-range
 * edits to a project file through a temporary file and an atomic rename of its
 * canonical path. The file must still have the revision the client read, and
 * must lie inside the canonical project root.
 */
export async function saveSparseFile(
	payload: SparseFileSaveRequest,
): Promise<SparseFileSaveResult> {
	const scoped = await resolveScopedFile(payload.path, payload.projectRoot);
	if (
		scoped.stats.ino !== payload.expectedIno ||
		scoped.stats.size !== payload.expectedSize ||
		scoped.stats.mtimeMs !== payload.expectedMtimeMs
	) {
		throw new FileServiceError(
			'save_precondition',
			'File changed on disk before the sparse draft could be saved.',
		);
	}
	if (
		!Array.isArray(payload.edits) ||
		payload.edits.length < 1 ||
		payload.edits.length > MAX_SPARSE_FILE_EDITS
	) {
		throw new FileServiceError(
			'invalid_range',
			`Sparse saves require between 1 and ${MAX_SPARSE_FILE_EDITS} edits.`,
		);
	}

	let previousEnd = 0;
	let insertedBytes = 0;
	const edits = payload.edits.map((edit, index) => {
		if (
			typeof edit !== 'object' ||
			edit === null ||
			typeof edit.dataBase64 !== 'string' ||
			!Number.isSafeInteger(edit.start) ||
			!Number.isSafeInteger(edit.end) ||
			edit.start < previousEnd ||
			edit.end < edit.start ||
			edit.end > scoped.stats.size
		) {
			throw new FileServiceError(
				'invalid_range',
				'Sparse file edits must be sorted, non-overlapping byte ranges within the file.',
			);
		}
		if (index > 0 && edit.start < (payload.edits[index - 1]?.end ?? 0)) {
			throw new FileServiceError(
				'invalid_range',
				'Sparse file edits must not overlap.',
			);
		}
		const replacement = Buffer.from(edit.dataBase64, 'base64');
		if (replacement.length > MAX_SPARSE_FILE_EDIT_BYTES) {
			throw new FileServiceError(
				'range_too_large',
				`A sparse file edit exceeds the ${MAX_SPARSE_FILE_EDIT_BYTES} byte limit.`,
			);
		}
		if (
			replacement.toString('base64').replace(/=+$/, '') !==
			edit.dataBase64.replace(/=+$/, '')
		) {
			throw new FileServiceError(
				'invalid_range',
				'Sparse file edit data is not valid base64.',
			);
		}
		insertedBytes += replacement.length;
		if (insertedBytes > MAX_SPARSE_FILE_INSERTED_BYTES) {
			throw new FileServiceError(
				'range_too_large',
				`Sparse file edits exceed the ${MAX_SPARSE_FILE_INSERTED_BYTES} byte total limit.`,
			);
		}
		previousEnd = edit.end;
		return { ...edit, replacement };
	});

	const tempPath = join(
		dirname(scoped.canonicalPath),
		`.terminay-save-${randomUUID()}.tmp`,
	);
	const source = await open(scoped.canonicalPath, 'r');
	let destination: Awaited<ReturnType<typeof open>> | null = null;

	try {
		// Owner-only while unfinished; the file's own permission bits are set
		// before the rename, past the umask (ADR-0204).
		destination = await open(tempPath, 'wx', TEMPORARY_FILE_MODE);
		const target = destination;
		let sourceOffset = 0;
		let destinationOffset = 0;

		const writeAll = async (buffer: Buffer) => {
			let written = 0;
			while (written < buffer.length) {
				const result = await target.write(
					buffer,
					written,
					buffer.length - written,
					destinationOffset + written,
				);
				if (result.bytesWritten === 0) {
					throw new FileServiceError(
						'write_failed',
						'Unable to write the sparse file temporary file.',
					);
				}
				written += result.bytesWritten;
			}
			destinationOffset += written;
		};

		const copyRange = async (end: number) => {
			const buffer = Buffer.allocUnsafe(COPY_CHUNK_BYTES);
			while (sourceOffset < end) {
				const length = Math.min(buffer.length, end - sourceOffset);
				const { bytesRead } = await source.read(
					buffer,
					0,
					length,
					sourceOffset,
				);
				if (bytesRead === 0) {
					throw new FileServiceError(
						'save_precondition',
						'File ended while applying sparse file edits.',
					);
				}
				await writeAll(buffer.subarray(0, bytesRead));
				sourceOffset += bytesRead;
			}
		};

		for (const edit of edits) {
			await copyRange(edit.start);
			sourceOffset = edit.end;
			if (edit.replacement.length > 0) {
				await writeAll(edit.replacement);
			}
		}
		await copyRange(scoped.stats.size);
		await applyPermissionBits(
			target,
			keptPermissionBits(
				scoped.stats.mode,
				scoped.stats.gid,
				(await target.stat()).gid,
			),
		);
		await target.sync();
		await target.close();
		destination = null;

		const beforeReplace = await resolveScopedFile(
			payload.path,
			payload.projectRoot,
		);
		if (
			beforeReplace.stats.dev !== scoped.stats.dev ||
			beforeReplace.stats.ino !== scoped.stats.ino ||
			beforeReplace.stats.size !== scoped.stats.size ||
			beforeReplace.stats.mtimeMs !== scoped.stats.mtimeMs
		) {
			throw new FileServiceError(
				'save_precondition',
				'File changed on disk while the sparse draft was being saved.',
			);
		}

		await rename(tempPath, scoped.canonicalPath);
	} catch (error) {
		await destination?.close().catch(() => undefined);
		await rm(tempPath, { force: true }).catch(() => undefined);
		throw error;
	} finally {
		await source.close();
	}

	// The file is replaced. Flushing its directory is best-effort: some
	// filesystems (Windows, some network mounts) refuse to open or flush a
	// directory, and the save must not report failure after it landed.
	await flushDirectory(dirname(scoped.canonicalPath));
	const savedStats = await stat(scoped.canonicalPath);
	return {
		byteLength: savedStats.size,
		path: scoped.canonicalPath,
		savedAt: new Date().toISOString(),
		size: savedStats.size,
	};
}

async function resolveScopedFile(
	rawPath: string,
	rawProjectRoot: string,
): Promise<ScopedFile> {
	if (!isAbsolute(rawPath) || !isAbsolute(rawProjectRoot))
		throw new FileServiceError(
			'invalid_path',
			'Sparse file paths must be absolute.',
		);
	const [canonicalProjectRoot, targetLinkStats] = await Promise.all([
		realpath(rawProjectRoot),
		lstat(rawPath),
	]);
	if (targetLinkStats.isSymbolicLink()) {
		throw new FileServiceError(
			'path_escape',
			'Sparse file access does not follow a file symlink.',
		);
	}
	const canonicalPath = await realpath(rawPath);
	const relativePath = relative(canonicalProjectRoot, canonicalPath);
	if (
		relativePath === '' ||
		relativePath.startsWith(`..${sep}`) ||
		relativePath === '..' ||
		isAbsolute(relativePath)
	) {
		throw new FileServiceError(
			'path_escape',
			'File is outside the canonical project scope.',
		);
	}
	const stats: FileStats = await stat(canonicalPath);
	if (!stats.isFile()) {
		throw new FileServiceError(
			'not_file',
			'Sparse file access requires a regular file.',
		);
	}
	return { canonicalPath, stats };
}

async function flushDirectory(directory: string): Promise<void> {
	try {
		const handle = await open(directory, 'r');
		try {
			await handle.sync();
		} finally {
			await handle.close();
		}
	} catch {
		/* some filesystems refuse a directory flush; the file itself is durable */
	}
}
