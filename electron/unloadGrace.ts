/** A native window that may refuse to unload while it saves. */
export interface UnloadGraceWindow {
	isDestroyed(): boolean;
	close(): void;
}

export interface UnloadGraceTimers {
	setTimeout(callback: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
	now(): number;
}

/** How long a closing window may go on saving before the person is asked. */
export const UNLOAD_GRACE_MS = 1_000;
export const UNLOAD_GRACE_RETRY_MS = 50;

const systemTimers: UnloadGraceTimers = {
	setTimeout: (callback, ms) => setTimeout(callback, ms),
	clearTimeout: (handle) =>
		clearTimeout(handle as ReturnType<typeof setTimeout>),
	now: () => Date.now(),
};

export interface UnloadGrace<Window extends UnloadGraceWindow> {
	/** Call on the window's `close` event, which comes before its unload. */
	closing(window: Window): void;
	/**
	 * Call when the window refused to unload. True when the close is tried
	 * again shortly, so nothing should be asked yet; false when it is time to
	 * ask. A refused reload or navigation is never retried as a close.
	 */
	refused(window: Window): boolean;
	/** Call once the window has closed. */
	closed(window: Window): void;
}

/**
 * Settings saves as it is edited, and refuses to unload while a save is under
 * way. Asking at once would be wrong and would stop the save: the question
 * blocks the main process, where the local server stores it. So a close is
 * tried again for a moment first.
 */
export function createUnloadGrace<Window extends UnloadGraceWindow>(
	timers: UnloadGraceTimers = systemTimers,
): UnloadGrace<Window> {
	const closing = new Set<Window>();
	const waiting = new Map<Window, { since: number; timer: unknown }>();
	const forget = (window: Window): void => {
		const wait = waiting.get(window);
		if (wait !== undefined) timers.clearTimeout(wait.timer);
		waiting.delete(window);
	};
	return {
		closing(window) {
			closing.add(window);
		},
		refused(window) {
			const since = waiting.get(window)?.since ?? timers.now();
			// Whatever is decided here, a close tried earlier is not tried again.
			forget(window);
			if (!closing.delete(window)) return false;
			if (timers.now() - since >= UNLOAD_GRACE_MS) return false;
			const timer = timers.setTimeout(() => {
				if (!window.isDestroyed()) window.close();
			}, UNLOAD_GRACE_RETRY_MS);
			waiting.set(window, { since, timer });
			return true;
		},
		closed(window) {
			closing.delete(window);
			forget(window);
		},
	};
}
