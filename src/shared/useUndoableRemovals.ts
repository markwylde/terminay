import { useToast } from '@terminay/design-system';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { type RemovalFailure, undoableRemovals } from './undoableRemovals.ts';

const SETTLE = 5_000;

/**
 * What a list leaves out while a removal is held, and the removal the server
 * refused, if any (rule 32).
 */
export function useHeldRemovals(scope: string | undefined): {
	held: ReadonlySet<string>;
	failure: RemovalFailure | undefined;
	clearFailure: () => void;
} {
	const all = useSyncExternalStore(undoableRemovals.subscribe, undoableRemovals.held);
	const failures = useSyncExternalStore(undoableRemovals.subscribe, undoableRemovals.failures);
	// A removal the server has just accepted stays out for a moment longer:
	// the list's own data arrives after the hold is let go.
	const [settling, setSettling] = useState<readonly string[]>([]);
	useEffect(() => {
		if (scope === undefined) return;
		const timers = new Set<ReturnType<typeof setTimeout>>();
		const stop = undoableRemovals.onRemoved((removedScope, key) => {
			if (removedScope !== scope) return;
			setSettling((keys) => [...keys, key]);
			const timer = setTimeout(() => {
				timers.delete(timer);
				setSettling((keys) => keys.filter((other) => other !== key));
			}, SETTLE);
			timers.add(timer);
		});
		return () => {
			stop();
			for (const timer of timers) clearTimeout(timer);
		};
	}, [scope]);
	const held = useMemo(
		() =>
			new Set([
				...all.filter((removal) => removal.scope === scope).map((removal) => removal.key),
				...settling,
			]),
		[all, scope, settling],
	);
	return {
		held,
		failure: scope === undefined ? undefined : failures.get(scope),
		clearFailure: () => {
			if (scope !== undefined) undoableRemovals.clearFailure(scope);
		},
	};
}

/**
 * Makes the page it is drawn in the place where removals of `scope` offer
 * Undo. Put it in the list the removed thing is shown in, under its `Page`.
 */
export function UndoToast({ scope }: { scope: string | undefined }): null {
	const toast = useToast();
	const all = useSyncExternalStore(undoableRemovals.subscribe, undoableRemovals.held);

	useEffect(() => (scope === undefined ? undefined : undoableRemovals.host(scope)), [scope]);

	// One toast at a time: a second removal takes the toast, which finishes the
	// first, because its way back has left the screen.
	useEffect(() => {
		if (scope === undefined) return;
		for (const removal of undoableRemovals.unclaimed(scope)) {
			undoableRemovals.claim(scope, removal.key);
			toast({
				text: removal.text,
				undo: () => undoableRemovals.undo(scope, removal.key),
				done: () => void undoableRemovals.finish(scope, removal.key),
			});
		}
	}, [all, scope, toast]);

	return null;
}
