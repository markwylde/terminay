import { useEffect, useRef, useState } from 'react';

/**
 * `value`, passed on at most once per `intervalMs`: a change after a quiet
 * interval passes at once, and changes inside one pass together when it is
 * up, so the last change always lands.
 */
export function useThrottledValue<T>(value: T, intervalMs: number): T {
	const [passed, setPassed] = useState(value);
	const passedAt = useRef(Number.NEGATIVE_INFINITY);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	const latest = useRef(value);
	latest.current = value;
	useEffect(() => {
		if (Object.is(value, passed)) return;
		const wait = passedAt.current + intervalMs - Date.now();
		if (wait <= 0) {
			clearTimeout(timer.current);
			timer.current = undefined;
			passedAt.current = Date.now();
			setPassed(value);
			return;
		}
		timer.current ??= setTimeout(() => {
			timer.current = undefined;
			passedAt.current = Date.now();
			setPassed(latest.current);
		}, wait);
	}, [value, passed, intervalMs]);
	useEffect(
		() => () => {
			clearTimeout(timer.current);
			timer.current = undefined;
		},
		[],
	);
	return passed;
}
