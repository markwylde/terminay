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
	 * question is shown: the bound waits for the answer.
	 */
	recordUnloadQuestion(window: QuitGateWindow): void;
	/**
	 * Records the answer: `true` lets the window close (Discard Changes),
	 * `false` keeps it open (Keep Editing). Answers for a window the gate is not
	 * closing are ignored.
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

	const closeOne = (window: QuitGateWindow): Promise<boolean> =>
		new Promise<boolean>((resolve) => {
			if (window.isDestroyed()) {
				resolve(true);
				return;
			}
			let timer: unknown;
			let settled = false;
			const settle = (closed: boolean): void => {
				if (settled) return;
				settled = true;
				pending.delete(window);
				timers.clearTimeout(timer);
				window.removeListener('closed', onClosed);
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
			window.once('closed', onClosed);
			pending.set(window, {
				question: () => timers.clearTimeout(timer),
				answer: (allowed) => {
					if (allowed) arm();
					else settle(false);
				},
			});
			arm();
			window.close();
			// Some windows close synchronously without emitting to a late listener.
			if (window.isDestroyed()) settle(true);
		});

	return {
		recordUnloadQuestion(window) {
			pending.get(window)?.question();
		},
		recordUnloadAnswer(window, allowed) {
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
