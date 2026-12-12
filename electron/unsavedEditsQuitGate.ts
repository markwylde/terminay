/** A window a quit closes before graceful shutdown begins. */
export interface QuitGateWindow {
	isDestroyed(): boolean;
	close(): void;
	destroy(): void;
	once(event: 'closed', listener: () => void): unknown;
	removeListener(event: 'closed', listener: () => void): unknown;
}

export interface QuitGateTimers {
	setTimeout(callback: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

/**
 * How long a window may take to close or to ask about unsaved edits, and then
 * to finish closing once its edits are discarded, before it is closed without
 * waiting. Time the person spends answering never counts.
 */
export const QUIT_GATE_WINDOW_TIMEOUT_MS = 5_000;

const systemTimers: QuitGateTimers = {
	setTimeout: (callback, ms) => setTimeout(callback, ms),
	clearTimeout: (handle) =>
		clearTimeout(handle as ReturnType<typeof setTimeout>),
};

interface PendingClose {
	question(): void;
	answer(allowed: boolean): void;
}

export interface UnsavedEditsQuitGate {
	/**
	 * Call as a window starts asking about its unsaved edits, before the
	 * question is shown, whether or not a quit is under way: a quit that
	 * arrives while it is open waits for the answer.
	 */
	recordUnloadQuestion(window: QuitGateWindow): void;
	/**
	 * Records the answer: `true` lets the window unload (Discard Changes),
	 * `false` keeps it (Keep Editing). Call it even when asking failed.
	 */
	recordUnloadAnswer(window: QuitGateWindow, allowed: boolean): void;
	/**
	 * Closes each window in turn. Resolves `true` once every one has closed, or
	 * `false` at the first the person keeps open; later windows are left alone.
	 */
	closeAll(windows: readonly QuitGateWindow[]): Promise<boolean>;
}

/**
 * Resolves unsaved edits before a quit shuts anything down. Electron reports a
 * window that refuses to close only through `will-prevent-unload`, so the host
 * passes the person's question and answer on to the gate.
 */
export function createUnsavedEditsQuitGate(options?: {
	readonly windowTimeoutMs?: number;
	readonly timers?: QuitGateTimers;
}): UnsavedEditsQuitGate {
	const timeoutMs = options?.windowTimeoutMs ?? QUIT_GATE_WINDOW_TIMEOUT_MS;
	const timers = options?.timers ?? systemTimers;
	const pending = new Map<QuitGateWindow, PendingClose>();
	/** Windows showing their unsaved-edits question right now. */
	const asking = new Set<QuitGateWindow>();

	const closeOne = (window: QuitGateWindow): Promise<boolean> =>
		new Promise<boolean>((resolve, reject) => {
			if (window.isDestroyed()) {
				resolve(true);
				return;
			}
			let timer: unknown;
			let settled = false;
			const finish = (): void => {
				settled = true;
				pending.delete(window);
				timers.clearTimeout(timer);
				window.removeListener('closed', onClosed);
			};
			const settle = (closed: boolean): void => {
				if (settled) return;
				finish();
				resolve(closed);
			};
			const onClosed = (): void => settle(true);
			// A window that does not close in time held nothing worth waiting
			// for: it never asked, or its edits were already discarded.
			const arm = (): void => {
				timers.clearTimeout(timer);
				timer = timers.setTimeout(() => {
					if (settled) return;
					if (!window.isDestroyed()) window.destroy();
					settle(true);
				}, timeoutMs);
			};
			const close = (): void => {
				arm();
				try {
					window.close();
				} catch (error) {
					if (settled) return;
					finish();
					reject(error);
					return;
				}
				if (window.isDestroyed()) settle(true);
			};
			// A question already open, from a close or reload before the quit,
			// decides this window too; the quit asks nothing more until then.
			let waitingOnEarlierQuestion = asking.has(window);
			window.once('closed', onClosed);
			pending.set(window, {
				question: () => timers.clearTimeout(timer),
				answer: (allowed) => {
					if (!allowed) {
						settle(false);
						return;
					}
					if (waitingOnEarlierQuestion) {
						// That question may have been for a reload, which leaves
						// the window open: close it now.
						waitingOnEarlierQuestion = false;
						if (!window.isDestroyed()) close();
						return;
					}
					arm();
				},
			});
			if (!waitingOnEarlierQuestion) close();
		});

	return {
		recordUnloadQuestion(window) {
			asking.add(window);
			pending.get(window)?.question();
		},
		recordUnloadAnswer(window, allowed) {
			asking.delete(window);
			pending.get(window)?.answer(allowed);
		},
		async closeAll(windows) {
			for (const window of windows) {
				if (!(await closeOne(window))) return false;
			}
			return true;
		},
	};
}
