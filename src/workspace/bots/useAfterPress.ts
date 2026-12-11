/** Defers work until a pointer press under way has ended (#1091).
 *
 * A press outside a focused control blurs it on the way down. Anything that
 * blur changes in the layout then lands while the pointer is still down, and
 * the release can end up over something else, so the click goes to neither.
 * Work run through `afterPress` waits for the press to end, and the click it
 * makes, before it runs. */

import { useCallback, useEffect, useRef } from 'react';

type Press = {
	/** Pointers pressed in the window now. */
	readonly pointers: Set<number>;
	/** Work waiting for them all to come up. */
	readonly waiting: Set<() => void>;
};

/** Returns `afterPress(then)`: runs `then` in a later task, after any pointer
 * press in the window has ended, so that press's click is dispatched first.
 * Work still waiting when the component unmounts is dropped. */
export function useAfterPress(): (then: () => void) => void {
	const press = useRef<Press>({ pointers: new Set(), waiting: new Set() });
	const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
	const later = useCallback((then: () => void) => {
		const timer = setTimeout(() => {
			timers.current.delete(timer);
			then();
		});
		timers.current.add(timer);
	}, []);
	useEffect(() => {
		const { pointers, waiting } = press.current;
		const timerSet = timers.current;
		const settle = () => {
			if (pointers.size) return;
			const due = [...waiting];
			waiting.clear();
			for (const then of due) later(then);
		};
		const end = () => {
			pointers.clear();
			settle();
		};
		const down = (event: PointerEvent) => pointers.add(event.pointerId);
		const up = (event: PointerEvent) => {
			pointers.delete(event.pointerId);
			settle();
		};
		// A release the window never sees (over a frame, say) ends at the next
		// movement with nothing held.
		const move = (event: PointerEvent) => {
			if (event.buttons === 0 && pointers.has(event.pointerId)) {
				pointers.delete(event.pointerId);
				settle();
			}
		};
		// Capture sees every element's blur; only the window's own ends a press.
		const blur = (event: FocusEvent) => {
			if (event.target === window) end();
		};
		const listeners = [
			['pointerdown', down],
			['pointerup', up],
			['pointercancel', up],
			['pointermove', move],
			['blur', blur],
			['dragend', end],
			['contextmenu', end],
		] as const;
		for (const [type, listener] of listeners)
			window.addEventListener(type, listener as EventListener, true);
		return () => {
			for (const [type, listener] of listeners)
				window.removeEventListener(type, listener as EventListener, true);
			waiting.clear();
			pointers.clear();
			for (const timer of timerSet) clearTimeout(timer);
			timerSet.clear();
		};
	}, [later]);
	return useCallback(
		(then: () => void) => {
			const { pointers, waiting } = press.current;
			if (pointers.size) waiting.add(then);
			else later(then);
		},
		[later],
	);
}
