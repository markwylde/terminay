/**
 * One load of a window's content, as its view shows it (ADR-0213).
 *
 * A window larger than one part arrives in parts. While it does, the person
 * sees how much has arrived and may stop it; a stopped load stays stopped, and
 * says how much arrived, until it is started again. A load that is over
 * quickly shows nothing (rule 40).
 */

export type WindowLoadState = Readonly<{
	phase: 'loading' | 'stopped';
	received: number;
	total: number;
}>;

export type WindowLoadOutcome<T> =
	| { readonly kind: 'loaded'; readonly value: T }
	| { readonly kind: 'stopped' }
	| { readonly kind: 'failed'; readonly error: unknown }
	/** The load was let go (the window closed, or a new revision replaced it). */
	| { readonly kind: 'cancelled' };

export type WindowContentRead<T> = (options: {
	readonly signal: AbortSignal;
	readonly onProgress: (received: number, total: number) => void;
}) => Promise<T>;

export interface WindowContentLoadOptions {
	/** Called whenever what the person should see changes; undefined shows nothing. */
	readonly onState: (state: WindowLoadState | undefined) => void;
	/** Content no larger than this arrives at once, and shows no progress. */
	readonly partBytes: number;
	/** How long a load runs before its progress shows. */
	readonly delayMs?: number;
	readonly now?: () => number;
	/** Run `run` after `ms`; answers how to cancel it. */
	readonly after?: (ms: number, run: () => void) => () => void;
}

export interface WindowContentLoad<T> {
	readonly done: Promise<WindowLoadOutcome<T>>;
	/** The person pressed Stop. */
	stop(): void;
	/** Let the load go without a word: nothing more is reported. */
	cancel(): void;
}

export const WINDOW_LOAD_BAR_DELAY_MS = 300;

export function startWindowContentLoad<T>(
	read: WindowContentRead<T>,
	options: WindowContentLoadOptions,
): WindowContentLoad<T> {
	const { onState, partBytes } = options;
	const delayMs = options.delayMs ?? WINDOW_LOAD_BAR_DELAY_MS;
	const now = options.now ?? (() => performance.now());
	const controller = new AbortController();
	const started = now();
	let stopped = false;
	let cancelled = false;
	let shown: WindowLoadState | undefined;
	let latest = { received: 0, total: 0 };
	// A load that stalls before its delay is over still shows its progress
	// once the delay is over, so the person can see it and stop it.
	const after =
		options.after ??
		((ms: number, run: () => void) => {
			const timer = setTimeout(run, ms);
			return () => clearTimeout(timer);
		});
	let cancelReveal: (() => void) | undefined;
	const revealLater = (): void => {
		if (cancelReveal !== undefined) return;
		cancelReveal = after(Math.max(0, delayMs - (now() - started)), () => {
			if (!finished && latest.total > partBytes && latest.received < latest.total)
				show({ phase: 'loading', ...latest });
		});
	};
	let finished = false;
	const show = (next: WindowLoadState | undefined): void => {
		if (cancelled || next === shown) return;
		shown = next;
		onState(next);
	};
	const done = (async (): Promise<WindowLoadOutcome<T>> => {
		try {
			return await settle();
		} finally {
			finished = true;
			cancelReveal?.();
		}
	})();
	async function settle(): Promise<WindowLoadOutcome<T>> {
		try {
			const value = await read({
				signal: controller.signal,
				onProgress: (received, total) => {
					latest = { received, total };
					if (total <= partBytes) return;
					if (received >= total) show(undefined);
					else if (now() - started >= delayMs)
						show({ phase: 'loading', received, total });
					else revealLater();
				},
			});
			if (cancelled) return { kind: 'cancelled' };
			show(undefined);
			return { kind: 'loaded', value };
		} catch (error) {
			if (cancelled) return { kind: 'cancelled' };
			if (stopped) {
				show({ phase: 'stopped', ...latest });
				return { kind: 'stopped' };
			}
			show(undefined);
			return { kind: 'failed', error };
		}
	}
	return {
		done,
		stop: () => {
			if (cancelled) return;
			stopped = true;
			controller.abort();
		},
		cancel: () => {
			cancelled = true;
			controller.abort();
		},
	};
}
