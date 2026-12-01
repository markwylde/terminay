/**
 * Removals that offer Undo (rule 32, ADR-0158).
 *
 * A removal is held in this window: the thing leaves its list at once, and
 * the server is told only when the Undo toast is gone. Undo therefore sends
 * nothing; it lets go of the hold and the thing is back, with its history.
 *
 * The list that shows the thing hosts the toast, because the place the
 * removal was asked from (a detail tab) usually closes with it. With no host
 * on screen there is no way back to offer, so `hold` refuses and the caller
 * asks first, as before.
 */

export type HeldRemoval = Readonly<{
	/** Which list hosts the toast: `automations:<serverId>`. */
	scope: string;
	/** The thing, unique within its scope. */
	key: string;
	/** What the toast says: `Nightly build deleted.` */
	text: string;
	/** Tells the server. Runs once, when the way back is gone. */
	commit: () => Promise<unknown>;
	/** What a failed commit is called: `Nightly build was not deleted`. */
	failedTitle: string;
}>;

export type RemovalFailure = Readonly<{ title: string; detail: string }>;

type Entry = HeldRemoval & { claimed: boolean };

export type UndoableRemovals = ReturnType<typeof createUndoableRemovals>;

export function createUndoableRemovals() {
	const entries = new Map<string, Entry>();
	const hosts = new Map<string, number>();
	const failures = new Map<string, RemovalFailure>();
	const listeners = new Set<() => void>();
	const hostWaiters = new Set<(scope: string) => void>();
	const removedListeners = new Set<(scope: string, key: string) => void>();
	let snapshot: readonly Entry[] = [];
	let failureSnapshot: ReadonlyMap<string, RemovalFailure> = new Map();

	const id = (scope: string, key: string) => `${scope}\u0000${key}`;
	const publish = () => {
		snapshot = [...entries.values()];
		failureSnapshot = new Map(failures);
		for (const listener of listeners) listener();
	};

	const finish = async (scope: string, key: string): Promise<void> => {
		const entry = entries.get(id(scope, key));
		if (!entry) return;
		// The entry stays held while the server answers, so the row does not
		// flash back between the toast leaving and the list refreshing.
		try {
			await entry.commit();
			failures.delete(scope);
			// Told before the hold is let go, so a list can keep the row out
			// until its own data has caught up.
			for (const listener of removedListeners) listener(scope, key);
		} catch (error) {
			failures.set(scope, {
				title: entry.failedTitle,
				detail: error instanceof Error ? error.message : String(error),
			});
		}
		if (entries.get(id(scope, key)) === entry) entries.delete(id(scope, key));
		publish();
	};

	return {
		subscribe(listener: () => void): () => void {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		/** Hears each removal the server accepted, just before its hold is let go. */
		onRemoved(listener: (scope: string, key: string) => void): () => void {
			removedListeners.add(listener);
			return () => removedListeners.delete(listener);
		},
		/** Every removal still held, in the order it was asked for. */
		held: (): readonly HeldRemoval[] => snapshot,
		failures: (): ReadonlyMap<string, RemovalFailure> => failureSnapshot,
		canHold: (scope: string): boolean => (hosts.get(scope) ?? 0) > 0,
		/** Takes the thing out of its list. False when no list can offer Undo. */
		hold(removal: HeldRemoval): boolean {
			if ((hosts.get(removal.scope) ?? 0) === 0) return false;
			if (entries.has(id(removal.scope, removal.key))) return true;
			entries.set(id(removal.scope, removal.key), { ...removal, claimed: false });
			failures.delete(removal.scope);
			publish();
			return true;
		},
		/** A host took the removal into its toast. */
		claim(scope: string, key: string): void {
			const entry = entries.get(id(scope, key));
			if (entry) entry.claimed = true;
		},
		unclaimed: (scope: string): readonly HeldRemoval[] =>
			snapshot.filter((entry) => entry.scope === scope && !entry.claimed),
		/** Undo: nothing was sent, so there is nothing to take back. */
		undo(scope: string, key: string): void {
			if (entries.delete(id(scope, key))) publish();
		},
		finish,
		clearFailure(scope: string): void {
			if (failures.delete(scope)) publish();
		},
		/** Waits, briefly, for a list that was just asked for to come on screen. */
		whenHosted(scope: string, patience = 1_000): Promise<boolean> {
			if ((hosts.get(scope) ?? 0) > 0) return Promise.resolve(true);
			return new Promise((resolve) => {
				const settle = (hosted: boolean) => {
					clearTimeout(timer);
					hostWaiters.delete(waiter);
					resolve(hosted);
				};
				const waiter = (hostedScope: string) => {
					if (hostedScope === scope) settle(true);
				};
				const timer = setTimeout(() => settle(false), patience);
				hostWaiters.add(waiter);
			});
		},
		/**
		 * A list came on screen, or left. A removal already in a toast is finished
		 * by that toast, which may outlive the list on its page; one that never
		 * reached a toast has no way back, so leaving finishes it.
		 */
		host(scope: string): () => void {
			hosts.set(scope, (hosts.get(scope) ?? 0) + 1);
			for (const waiter of [...hostWaiters]) waiter(scope);
			return () => {
				const left = (hosts.get(scope) ?? 1) - 1;
				hosts.set(scope, left);
				if (left > 0) return;
				for (const entry of [...entries.values()]) {
					if (entry.scope === scope && !entry.claimed) void finish(entry.scope, entry.key);
				}
			};
		},
		/** The window is going away: tell the server now. */
		finishAll(): void {
			for (const entry of [...entries.values()]) void finish(entry.scope, entry.key);
		},
	};
}

export const undoableRemovals = createUndoableRemovals();

/**
 * Removes with a way back where a list can offer one, and asks first where
 * none can. `ask` is the shared confirmation, already holding its question.
 */
export async function removeWithUndo(
	removal: HeldRemoval,
	ask: () => Promise<boolean>,
	removals: UndoableRemovals = undoableRemovals,
): Promise<'held' | 'removed' | 'cancelled'> {
	if (removals.hold(removal)) return 'held';
	if (!(await ask())) return 'cancelled';
	await removal.commit();
	return 'removed';
}

if (typeof window !== 'undefined') {
	window.addEventListener('pagehide', () => undoableRemovals.finishAll());
}
