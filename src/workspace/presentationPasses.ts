/**
 * When a window looks again for terminals it does not show yet.
 *
 * The server's projection says which folder each terminal is in, and a pass
 * gives each one to that folder's workspace. A workspace whose panel host does
 * not exist yet cannot take one, so a pass that leaves a terminal waiting is
 * repeated for a short while.
 *
 * That alone is a guess at how long a workspace takes to mount, and a slow
 * device outlasts it. So a workspace that becomes ready also asks for a pass.
 * The repeats stay bounded, because some terminals wait for good: their project
 * is open in another window.
 */

const RETRY_WINDOW_MS = 2_000;
const RETRY_INTERVAL_MS = 50;

export type PresentationPassHost = Readonly<{
	/** Run one pass; answers how many terminals are still waiting. */
	run: () => number;
	requestFrame: (callback: () => void) => number;
	cancelFrame: (handle: number) => void;
	setTimer: (callback: () => void, delayMs: number) => number;
	clearTimer: (handle: number) => void;
	now: () => number;
}>;

export type PresentationPasses = Readonly<{
	projectionChanged: (revision: number) => void;
	workspaceReady: () => void;
	dispose: () => void;
}>;

export function createPresentationPasses(
	host: PresentationPassHost,
): PresentationPasses {
	let disposed = false;
	let frame: number | null = null;
	let timer: number | null = null;
	let revision: number | null = null;
	let deadline = 0;

	// One pass is pending at a time. It reads the projection when it runs, so a
	// newer request replaces an older one, retries included.
	const cancel = (): void => {
		if (frame !== null) host.cancelFrame(frame);
		if (timer !== null) host.clearTimer(timer);
		frame = null;
		timer = null;
	};
	const schedule = (): void => {
		cancel();
		frame = host.requestFrame(() => {
			frame = null;
			if (disposed) return;
			const waiting = host.run();
			// The pass itself may have asked for another.
			if (disposed || frame !== null || timer !== null) return;
			if (waiting === 0 || host.now() >= deadline) return;
			timer = host.setTimer(() => {
				timer = null;
				if (!disposed) schedule();
			}, RETRY_INTERVAL_MS);
		});
	};

	return {
		projectionChanged(next) {
			if (disposed) return;
			if (next !== revision) {
				revision = next;
				deadline = host.now() + RETRY_WINDOW_MS;
			}
			schedule();
		},
		workspaceReady() {
			// Before the first projection there is nothing to present.
			if (disposed || revision === null) return;
			deadline = host.now() + RETRY_WINDOW_MS;
			schedule();
		},
		dispose() {
			disposed = true;
			cancel();
		},
	};
}
