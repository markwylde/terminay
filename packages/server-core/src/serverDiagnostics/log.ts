import * as fsp from 'node:fs/promises';
import { join } from 'node:path';

/**
 * The server's diagnostics log (ADR-0224): JSON Lines in a folder the server
 * owns. Size and age are both bounded and checked as records are written, so
 * the log needs no timer (ADR-0028). A failed write is dropped: nothing in the
 * product waits on, or fails with, this file.
 */

export const SERVER_DIAGNOSTICS_MAX_FILE_BYTES = 2 * 1024 * 1024;
export const SERVER_DIAGNOSTICS_MAX_FILES = 5;
export const SERVER_DIAGNOSTICS_MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** A file spans at most this long, so whole files can expire by age. */
export const SERVER_DIAGNOSTICS_MAX_FILE_SPAN_MS = 60 * 60 * 1000;
/** Records waiting for the disk. Past this, new ones are dropped. */
const MAX_PENDING = 500;

const FILE = /^server-diagnostics-v1-(\d{13})-(\d{4})\.jsonl$/u;

export interface ServerDiagnosticsLogOptions {
	readonly directory: string;
	readonly now?: () => number;
	readonly maxFileBytes?: number;
	readonly maxFiles?: number;
	readonly maxAgeMs?: number;
}

type OpenFile = { path: string; bytes: number; openedAt: number };

export class ServerDiagnosticsLog {
	readonly directory: string;
	private readonly now: () => number;
	private readonly maxFileBytes: number;
	private readonly maxFiles: number;
	private readonly maxAgeMs: number;
	private current: OpenFile | undefined;
	private sequence = 0;
	private pending = 0;
	private work: Promise<void> = Promise.resolve();

	constructor(options: ServerDiagnosticsLogOptions) {
		this.directory = options.directory;
		this.now = options.now ?? Date.now;
		this.maxFileBytes = options.maxFileBytes ?? SERVER_DIAGNOSTICS_MAX_FILE_BYTES;
		this.maxFiles = Math.max(1, options.maxFiles ?? SERVER_DIAGNOSTICS_MAX_FILES);
		this.maxAgeMs = options.maxAgeMs ?? SERVER_DIAGNOSTICS_MAX_AGE_MS;
	}

	/** Queue one record. Never throws and never waits for the disk. */
	write(event: string, fields: Readonly<Record<string, unknown>>): void {
		if (this.pending >= MAX_PENDING) return;
		const at = this.now();
		const line = `${JSON.stringify({ v: 1, at: new Date(at).toISOString(), event, ...fields })}\n`;
		this.pending += 1;
		this.enqueue(async () => {
			try {
				await this.append(line, at);
			} finally {
				this.pending -= 1;
			}
		});
	}

	/** Remove files past their age, as when the server starts. */
	prune(): Promise<void> {
		return this.enqueue(() => this.removeExpired(this.now()));
	}

	/** Delete every file this log wrote, and nothing else in the folder. */
	clear(): Promise<void> {
		return this.enqueue(async () => {
			this.current = undefined;
			for (const file of await this.files())
				await fsp.rm(join(this.directory, file.name), { force: true });
		});
	}

	/** Resolves once every queued record has been written or dropped. */
	flush(): Promise<void> {
		return this.work;
	}

	private enqueue(task: () => Promise<void>): Promise<void> {
		this.work = this.work.then(task).catch(() => {
			// A folder that cannot be written loses diagnostics, nothing else.
			// Starting a new file next time recovers from one that was removed.
			this.current = undefined;
		});
		return this.work;
	}

	private async append(line: string, at: number): Promise<void> {
		const bytes = Buffer.byteLength(line);
		const open = this.current;
		if (
			open === undefined ||
			open.bytes + bytes > this.maxFileBytes ||
			at - open.openedAt >= SERVER_DIAGNOSTICS_MAX_FILE_SPAN_MS ||
			at < open.openedAt
		)
			this.current = await this.startFile(at);
		const file = this.current as OpenFile;
		await fsp.appendFile(file.path, line, { encoding: 'utf8', mode: 0o600 });
		file.bytes += bytes;
	}

	private async startFile(at: number): Promise<OpenFile> {
		await fsp.mkdir(this.directory, { recursive: true, mode: 0o700 });
		this.sequence = (this.sequence + 1) % 10_000;
		const name = `server-diagnostics-v1-${String(at).padStart(13, '0')}-${String(this.sequence).padStart(4, '0')}.jsonl`;
		// Room is made for the new file first, so the bound is never passed.
		await this.removeExpired(at, this.maxFiles - 1);
		return { path: join(this.directory, name), bytes: 0, openedAt: at };
	}

	private async removeExpired(at: number, keep = this.maxFiles): Promise<void> {
		const files = await this.files();
		const excess = Math.max(0, files.length - keep);
		for (const [index, file] of files.entries()) {
			const expired =
				at - file.startedAt >= this.maxAgeMs - SERVER_DIAGNOSTICS_MAX_FILE_SPAN_MS;
			if (index < excess || expired)
				await fsp.rm(join(this.directory, file.name), { force: true });
		}
	}

	/** This log's files, oldest first. */
	private async files(): Promise<Array<{ name: string; startedAt: number }>> {
		const names = await fsp.readdir(this.directory).catch(() => [] as string[]);
		return names
			.flatMap((name) => {
				const match = FILE.exec(name);
				return match === null ? [] : [{ name, startedAt: Number(match[1]) }];
			})
			.sort((a, b) => a.startedAt - b.startedAt || a.name.localeCompare(b.name));
	}
}
