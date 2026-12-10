import {
	closeSync,
	mkdirSync,
	openSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** The lock database. Its contents are only ever SQLite's. */
export const USER_DATA_PROCESS_LOCK_FILE = '.terminay-process.lock.sqlite';
/** Who holds the root, for a message to a person. It decides nothing. */
export const USER_DATA_PROCESS_OWNER_FILE = '.terminay-process.lock';

const FILE_MODE = 0o600;
const SQLITE_BUSY = 5;
/** How long one attempt waits out another starter's transient lock. */
const DEFAULT_CONTENTION_WAIT_MS = 1_000;
const MAX_CONTENTION_WAIT_MS = 2 ** 31 - 1;

/** Every lease this process holds, by lock path. A `DatabaseSync` that becomes
 * unreachable is closed by the garbage collector, which would end its lock, so
 * a lease must not depend on the caller keeping its handle. It also refuses a
 * second acquire in this process at once: the one thread that could release
 * the lease would otherwise sit out the contention wait for nothing. */
const HELD = new Map<string, DatabaseSync>();

export interface UserDataProcessLock {
	readonly lockPath: string;
	release(): void;
}

export interface UserDataProcessLockOptions {
	/** Vite/Electron rebuilds start the replacement process before the previous
	 * owner has released the lock. Retry briefly so a live second instance still
	 * fails closed after the window. */
	readonly retryAttempts?: number;
	readonly retryDelayMs?: number;
	readonly sleep?: (ms: number) => void;
	/** `BEGIN EXCLUSIVE` climbs through SQLite's shared, reserved and pending
	 * locks. Starters racing for a free root each hold one of those for a
	 * moment, and an attempt that gives up on the first busy answer can be
	 * refused by another starter that is itself about to give up, so every
	 * starter is refused. Each attempt therefore lets SQLite's busy handler
	 * wait up to this long; the starter that reaches the pending lock then
	 * takes the root. A root that is really held is refused once it expires.
	 * The wait applies to every attempt of the retry window. Defaults to
	 * 1000 ms; non-finite values fall back to it. */
	readonly contentionWaitMs?: number;
}

/** Who the owner record says holds the root. Empty when it cannot be read. */
export type UserDataLockOwner = Readonly<{ pid?: number; startedAt?: string }>;

/** The root could not be locked at all, so nothing proves it is free. */
export class UserDataLockUnavailableError extends Error {
	readonly lockPath: string;

	constructor(lockPath: string, options?: ErrorOptions) {
		super('user-data root could not be locked', options);
		this.name = 'UserDataLockUnavailableError';
		this.lockPath = lockPath;
	}
}

/**
 * Exclusive lease for one Desktop user-data root, held by the kernel.
 *
 * An exclusive SQLite transaction, left open, keeps the lock for as long as
 * this process exists; the kernel drops it when the process ends, however it
 * ends, so a killed process leaves nothing to clear and a paused one is still
 * the holder (ADR-0055). Neither a file's existence nor a recorded pid decides
 * ownership, and the lock file is never removed: unlinking it would let a
 * second process lock a different inode.
 *
 * Returns undefined while another holder has the root. Throws
 * UserDataLockUnavailableError when the root cannot be locked for any other
 * reason; there is no unlocked fallback.
 */
export function acquireUserDataProcessLock(
	userDataPath: string,
	options: UserDataProcessLockOptions = {},
): UserDataProcessLock | undefined {
	if (typeof userDataPath !== 'string' || userDataPath.trim().length === 0) {
		throw new TypeError('user-data path is required');
	}
	const lockPath = path.resolve(userDataPath, USER_DATA_PROCESS_LOCK_FILE);
	try {
		mkdirSync(userDataPath, { recursive: true, mode: 0o700 });
	} catch (error) {
		throw new UserDataLockUnavailableError(lockPath, { cause: error });
	}
	const ownerPath = path.resolve(userDataPath, USER_DATA_PROCESS_OWNER_FILE);
	const attempts = Math.max(1, finiteOr(options.retryAttempts, 1));
	const delayMs = Math.max(0, finiteOr(options.retryDelayMs, 100));
	const sleep = options.sleep ?? sleepSync;
	// SQLite takes a whole number of milliseconds up to a 32-bit limit.
	const contentionWaitMs = Math.min(
		MAX_CONTENTION_WAIT_MS,
		Math.max(
			0,
			Math.ceil(finiteOr(options.contentionWaitMs, DEFAULT_CONTENTION_WAIT_MS)),
		),
	);
	for (let attempt = 0; attempt < attempts; attempt += 1) {
		const lock = HELD.has(lockPath)
			? undefined
			: tryAcquireOnce(lockPath, ownerPath, contentionWaitMs);
		if (lock !== undefined) return lock;
		if (attempt + 1 < attempts) sleep(delayMs);
	}
	return undefined;
}

/** Reads the owner record of a root, for a refusal message. */
export function readUserDataLockOwner(userDataPath: string): UserDataLockOwner {
	try {
		const parsed: unknown = JSON.parse(
			readFileSync(
				path.join(userDataPath, USER_DATA_PROCESS_OWNER_FILE),
				'utf8',
			),
		);
		if (typeof parsed !== 'object' || parsed === null) return {};
		const { pid, startedAt } = parsed as Record<string, unknown>;
		return {
			...(typeof pid === 'number' && Number.isSafeInteger(pid) && pid > 0
				? { pid }
				: {}),
			...(typeof startedAt === 'string' &&
			startedAt.length <= 64 &&
			/^[\x21-\x7e][\x20-\x7e]*$/u.test(startedAt)
				? { startedAt }
				: {}),
		};
	} catch {
		return {};
	}
}

function tryAcquireOnce(
	lockPath: string,
	ownerPath: string,
	contentionWaitMs: number,
): UserDataProcessLock | undefined {
	let database: DatabaseSync | undefined;
	try {
		// `wx` never opens a file that exists. Opening and closing one that
		// this process already has locked would drop the lock.
		try {
			closeSync(openSync(lockPath, 'wx', FILE_MODE));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
		}
		database = new DatabaseSync(lockPath, { timeout: contentionWaitMs });
		database.exec('BEGIN EXCLUSIVE');
	} catch (error) {
		try {
			database?.close();
		} catch {
			/* the original error is the one that matters */
		}
		if (isBusy(error)) return undefined;
		throw new UserDataLockUnavailableError(lockPath, { cause: error });
	}
	const held = database;
	HELD.set(lockPath, held);
	writeOwnerRecord(ownerPath);
	return {
		lockPath,
		release() {
			if (HELD.get(lockPath) !== held) return;
			// The record goes first, while the root is still ours to describe.
			try {
				rmSync(ownerPath, { force: true });
			} catch {
				/* the record decides nothing */
			}
			// Forgotten only once closed, so a failed close can be retried.
			held.close();
			HELD.delete(lockPath);
		},
	};
}

/** Best effort: the record is for people, so failing to write it keeps the
 * lock held rather than giving the root up. A record that cannot be written is
 * removed, so it is absent rather than naming an earlier holder. Only the
 * holder writes it, so one fixed temporary name is enough. */
function writeOwnerRecord(ownerPath: string): void {
	const pending = `${ownerPath}.tmp`;
	try {
		writeFileSync(
			pending,
			`${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`,
			{ encoding: 'utf8', mode: FILE_MODE },
		);
		renameSync(pending, ownerPath);
	} catch {
		try {
			rmSync(pending, { force: true });
		} catch {
			/* nothing more to do */
		}
		try {
			rmSync(ownerPath, { force: true });
		} catch {
			/* nothing more to do */
		}
	}
}

function finiteOr(value: number | undefined, fallback: number): number {
	return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function isBusy(error: unknown): boolean {
	const errcode = (error as { errcode?: unknown } | undefined)?.errcode;
	// Extended result codes keep the primary code in the low byte.
	return typeof errcode === 'number' && (errcode & 0xff) === SQLITE_BUSY;
}

function sleepSync(ms: number): void {
	if (ms <= 0) return;
	Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}
