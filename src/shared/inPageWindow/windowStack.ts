/**
 * Which in-page window is on top.
 *
 * A dialog is modal: it sits above whatever opened it, and one Escape closes
 * one dialog, the topmost. A management window is not modal: the page behind
 * it stays usable, it never closes on Escape, and it comes forward when it is
 * pressed, focused, or opened again. The order lives here rather than in each
 * window's own key handler.
 */

export interface WindowStackEntry {
	readonly close: () => void;
	/** A dialog. Anything else is a window that leaves the page usable. */
	readonly modal?: boolean;
}

export interface WindowStack {
	/** Adds a window above every other; returns the function that removes it. */
	push(entry: WindowStackEntry): () => void;
	/** Brings an open window above every other window; a dialog stays above it. */
	raise(entry: WindowStackEntry): void;
	/** The window's distance from the bottom, or -1 when it is not open. */
	depthOf(entry: WindowStackEntry): number;
	top(): WindowStackEntry | null;
	subscribe(listener: () => void): () => void;
}

export function createWindowStack(): WindowStack {
	let entries: readonly WindowStackEntry[] = [];
	const listeners = new Set<() => void>();
	const changed = () => {
		for (const listener of listeners) listener();
	};
	return {
		push(entry) {
			entries = [...entries, entry];
			changed();
			return () => {
				entries = entries.filter((candidate) => candidate !== entry);
				changed();
			};
		},
		raise(entry) {
			const index = entries.indexOf(entry);
			if (index === -1) return;
			// A dialog opened over the windows keeps its place above all of them.
			const firstDialogAbove = entries.findIndex(
				(candidate, at) => at > index && candidate.modal === true,
			);
			const target =
				firstDialogAbove === -1 ? entries.length - 1 : firstDialogAbove - 1;
			if (target === index) return;
			const without = entries.filter((candidate) => candidate !== entry);
			entries = [...without.slice(0, target), entry, ...without.slice(target)];
			changed();
		},
		depthOf: (entry) => entries.indexOf(entry),
		top: () => entries.at(-1) ?? null,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
}

export const inPageWindowStack = createWindowStack();

/**
 * Escape closes the topmost dialog, unless something inside it already used
 * the key. It never closes a window that is not a dialog.
 */
export function closeTopOnEscape(
	stack: WindowStack,
	event: Pick<KeyboardEvent, 'key' | 'defaultPrevented' | 'preventDefault'>,
): boolean {
	if (event.key !== 'Escape' || event.defaultPrevented) return false;
	const top = stack.top();
	if (top === null || top.modal !== true) return false;
	event.preventDefault();
	top.close();
	return true;
}
