/**
 * When the viewer asks the desktop to take its size: only while there is a
 * size worth taking. A hidden or collapsed element has none, and noVNC would
 * ask for it all the same, then not ask again once refused.
 */

/** Fewest pixels each way a desktop can have. The server refuses less. */
export const SMALLEST_DESKTOP_SIDE = 32;

export interface FollowedElement {
	getBoundingClientRect(): Readonly<{ width: number; height: number }>;
}

/** The noVNC surface this drives. Setting it true asks for the size at once. */
export interface ResizingRfb {
	resizeSession: boolean;
	/**
	 * noVNC's own ask (1.7). It also asks outside any resize: on the reply to
	 * the last ask, and after its rate limit. Either can land after the
	 * element is hidden but before the observer says so, so the element is
	 * measured again at each ask.
	 */
	_requestRemoteResize?: () => void;
}

export interface SizeFollower {
	/** Start driving `rfb`, following the element when `wanted`. */
	attach(rfb: ResizingRfb, wanted: boolean): void;
	/** Whether the desktop should follow the element at all. */
	want(wanted: boolean): void;
	stop(): void;
}

/**
 * Follow `element`. Create it before noVNC: observers are told of a change in
 * the order they were made, and this one must act before noVNC asks.
 */
export function followElementSize(
	element: FollowedElement,
	observe: (measure: () => void) => () => void,
): SizeFollower {
	let rfb: ResizingRfb | undefined;
	let wanted = false;
	const apply = () => {
		if (rfb === undefined) return;
		const { width, height } = element.getBoundingClientRect();
		const follow =
			wanted &&
			width >= SMALLEST_DESKTOP_SIDE &&
			height >= SMALLEST_DESKTOP_SIDE;
		if (rfb.resizeSession !== follow) rfb.resizeSession = follow;
	};
	const unobserve = observe(apply);
	return {
		attach(next, want) {
			rfb = next;
			wanted = want;
			const ask = next._requestRemoteResize;
			if (ask !== undefined)
				next._requestRemoteResize = () => {
					if (rfb === next) apply();
					// Turning it on above has already asked; this one is then a no-op.
					if (next.resizeSession) ask.call(next);
				};
			apply();
		},
		want(next) {
			wanted = next;
			apply();
		},
		stop() {
			unobserve();
			rfb = undefined;
		},
	};
}
