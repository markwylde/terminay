/** Defers work until the pointer press that caused it has ended (#1091).
 *
 * A press outside a focused control blurs it on the way down. Anything that
 * blur changes in the layout then lands while the pointer is still down, and
 * the release can end up over something else, so the click goes to neither.
 * Work run through `afterPress` from inside such a blur waits for that press
 * to end, and the click it makes, before it runs. Work started any other way,
 * such as by Tab, runs in the next task as before. */

import { useCallback, useEffect, useRef } from 'react';

/** The longest a press may hold work back, should its end never arrive. */
const MAX_PRESS_MS = 5_000;

/** Returns `afterPress(then)`: runs `then` in a later task, after the pointer
 * press that began in this same task (if any) has ended, so that press's
 * click is dispatched first. Work still waiting when the component unmounts
 * is dropped. */
export function useAfterPress(): (then: () => void) => void {
	/** The pointer whose press began in the current task: blur from a press
	 * happens in its `pointerdown`'s task, after the event is dispatched. */
	const starting = useRef<number | undefined>(undefined);
	const stop = useRef<() => void>(() => {});
	const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
	const later = useCallback((then: () => void, ms = 0) => {
		const timer = setTimeout(() => {
			timers.current.delete(timer);
			then();
		}, ms);
		timers.current.add(timer);
		return timer;
	}, []);
	useEffect(() => {
		const timerSet = timers.current;
		const down = (event: PointerEvent) => {
			starting.current = event.pointerId;
			later(() => {
				if (starting.current === event.pointerId) starting.current = undefined;
			});
		};
		// A press already over by the time a blur arrives has no click to wait for.
		const up = (event: PointerEvent) => {
			if (starting.current === event.pointerId) starting.current = undefined;
		};
		window.addEventListener('pointerdown', down, true);
		window.addEventListener('pointerup', up, true);
		window.addEventListener('pointercancel', up, true);
		return () => {
			window.removeEventListener('pointerdown', down, true);
			window.removeEventListener('pointerup', up, true);
			window.removeEventListener('pointercancel', up, true);
			stop.current();
			for (const timer of timerSet) clearTimeout(timer);
			timerSet.clear();
		};
	}, [later]);
	return useCallback(
		(then: () => void) => {
			const pointer = starting.current;
			// One wait at a time: newer work replaces whatever an older press held.
			stop.current();
			if (pointer === undefined) {
				later(then);
				return;
			}
			const ended = (event: Event) => {
				if (event.type === 'blur') return event.target === window;
				if (event.type === 'dragend') return true;
				const press = event as PointerEvent;
				if (press.pointerId !== pointer) return false;
				// A release the window never sees (over a frame, say) shows as the
				// next movement with nothing held.
				return press.type !== 'pointermove' || press.buttons === 0;
			};
			const types = [
				'pointerup',
				'pointercancel',
				'pointermove',
				'blur',
				'dragend',
			] as const;
			const finish = () => {
				stop.current();
				later(then);
			};
			const listener = (event: Event) => {
				if (ended(event)) finish();
			};
			for (const type of types) window.addEventListener(type, listener, true);
			const cap = later(finish, MAX_PRESS_MS);
			stop.current = () => {
				for (const type of types)
					window.removeEventListener(type, listener, true);
				clearTimeout(cap);
				timers.current.delete(cap);
				stop.current = () => {};
			};
		},
		[later],
	);
}
