import { useEffect, useRef } from 'react';

/** How often a server change may re-read a bot panel. */
export const LIVE_READ_MS = 1_000;

/**
 * A read out this long no longer holds server changes back: the next one
 * starts a fresh read, and the stuck read's answer is dropped if it comes.
 */
export const STUCK_READ_MS = 10_000;

export type LiveReads = {
	/** Read at once, for a change the user made; any read out is superseded. */
	now(): void;
	/**
	 * The server changed: read at once after a quiet interval, otherwise once
	 * the interval is up and any read out has answered.
	 */
	changed(): void;
	/** Stop: no read starts, and no answer is delivered. */
	dispose(): void;
};

/**
 * Reads for a panel that the server's revision keeps moving (ADR-0209). Only
 * the newest read started delivers its answer or error, so an older read
 * never replaces a newer one. While a read is out a server change waits for
 * it, then reads once more, so a slow server is never overlapped and the
 * last change always shows. A read that never answers holds changes back
 * for at most `stuckMs`.
 */
export function liveReads<T>(
	read: () => Promise<T>,
	answer: (value: T) => void,
	fail: (cause: unknown) => void,
	intervalMs = LIVE_READ_MS,
	stuckMs = STUCK_READ_MS,
): LiveReads {
	let sequence = 0;
	let startedAt = Number.NEGATIVE_INFINITY;
	let out = false;
	let dirty = false;
	let disposed = false;
	let trailing: ReturnType<typeof setTimeout> | undefined;

	const schedule = () => {
		if (trailing !== undefined) return;
		trailing = setTimeout(
			() => {
				trailing = undefined;
				start();
			},
			// Clamped, so a clock stepping back never holds the read off.
			Math.min(intervalMs, Math.max(0, startedAt + intervalMs - Date.now())),
		);
	};

	function start() {
		if (disposed) return;
		clearTimeout(trailing);
		trailing = undefined;
		dirty = false;
		out = true;
		startedAt = Date.now();
		const mine = ++sequence;
		const settle = () => {
			if (mine !== sequence || disposed) return false;
			out = false;
			if (dirty) {
				dirty = false;
				schedule();
			}
			return true;
		};
		let reading: Promise<T>;
		try {
			reading = read();
		} catch (cause) {
			reading = Promise.reject(cause);
		}
		reading.then(
			(value) => {
				if (settle()) answer(value);
			},
			(cause: unknown) => {
				if (settle()) fail(cause);
			},
		);
	}

	return {
		now: start,
		changed() {
			if (disposed) return;
			if (out && Date.now() - startedAt < stuckMs) {
				dirty = true;
				return;
			}
			if (out) {
				start();
				return;
			}
			if (Date.now() - startedAt >= intervalMs && trailing === undefined)
				start();
			else schedule();
		},
		dispose() {
			disposed = true;
			clearTimeout(trailing);
			trailing = undefined;
		},
	};
}

/**
 * `liveReads` for a component: a new `read` (its inputs changed) reads at
 * once, a new `revision` is a server change. Returns `now`, for an action
 * the user took. `answer` and `fail` may change on every render.
 */
export function useLiveReads<T>(
	read: () => Promise<T>,
	answer: (value: T) => void,
	fail: (cause: unknown) => void,
	revision: unknown,
): () => void {
	const latest = useRef({ read, answer, fail });
	latest.current = { read, answer, fail };
	const reads = useRef<LiveReads>(undefined);
	useEffect(() => {
		const made = liveReads(
			() => latest.current.read(),
			(value: T) => latest.current.answer(value),
			(cause) => latest.current.fail(cause),
		);
		reads.current = made;
		return () => {
			made.dispose();
			if (reads.current === made) reads.current = undefined;
		};
	}, []);
	const seen = useRef(revision);
	const latestRevision = useRef(revision);
	latestRevision.current = revision;
	// New inputs read at once; that read covers a server change that came
	// with them.
	useEffect(() => {
		seen.current = latestRevision.current;
		reads.current?.now();
	}, [read]);
	useEffect(() => {
		if (Object.is(seen.current, revision)) return;
		seen.current = revision;
		reads.current?.changed();
	}, [revision]);
	const now = useRef(() => reads.current?.now());
	return now.current;
}
