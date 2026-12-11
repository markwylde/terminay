/**
 * Decides whether the user's live gesture was made inside one preview frame.
 *
 * The preview's script is untrusted, so it cannot say that a person clicked.
 * The workspace's own `navigator.userActivation` is set by a gesture anywhere
 * in Terminay, including the click that opened the file. A gesture inside a
 * child frame activates the workspace too, but its events are delivered only
 * to the frame. So when the workspace is active, has seen none of its own
 * activating input for as long as activation lasts, and the preview frame has
 * focus, the gesture was made in that frame (ADR-0197). Times are monotonic
 * (`performance.now()`), as activation expiry is.
 */

/**
 * How long a gesture is treated as live: browsers keep transient activation
 * for 5 seconds, plus a margin. One gesture authorises at most one action, so
 * this is also the least time between two honoured requests.
 */
export const PREVIEW_GESTURE_WINDOW_MS = 6000;

/** The events that give a document transient user activation. */
export const ACTIVATING_EVENTS = Object.freeze([
	'keydown',
	'mousedown',
	'pointerdown',
	'pointerup',
	'touchend',
] as const);

export function previewGestureInFrame(input: {
	readonly hostActive: boolean;
	readonly frameFocused: boolean;
	readonly now: number;
	readonly lastHostInputAt: number;
}): boolean {
	return (
		input.hostActive &&
		input.frameFocused &&
		input.now - input.lastHostInputAt >= PREVIEW_GESTURE_WINDOW_MS
	);
}

interface GestureTarget {
	addEventListener(
		type: string,
		listener: (event: {
			readonly isTrusted: boolean;
			readonly type?: string;
		}) => void,
		options: { readonly capture: true; readonly passive: true },
	): void;
	removeEventListener(
		type: string,
		listener: (event: {
			readonly isTrusted: boolean;
			readonly type?: string;
		}) => void,
		options: { readonly capture: true },
	): void;
}

/**
 * Records when the workspace document last received activating input of its
 * own. Returns a reader of that time and a function that stops watching.
 */
export function watchHostInput(
	target: GestureTarget,
	now: () => number = () => performance.now(),
): {
	readonly lastInputAt: () => number;
	readonly lastKeyAt: () => number;
	readonly stop: () => void;
} {
	// Watching starts with no history, so treat it as having just seen input:
	// a request in the first moments after the preview mounts is refused.
	let lastInputAt = now();
	let lastKeyAt = Number.NEGATIVE_INFINITY;
	const listener = (event: { readonly isTrusted: boolean; readonly type?: string }) => {
		if (!event.isTrusted) return;
		lastInputAt = now();
		if (event.type === 'keydown') lastKeyAt = lastInputAt;
	};
	for (const type of ACTIVATING_EVENTS)
		target.addEventListener(type, listener, { capture: true, passive: true });
	return {
		lastInputAt: () => lastInputAt,
		lastKeyAt: () => lastKeyAt,
		stop: () => {
			for (const type of ACTIVATING_EVENTS)
				target.removeEventListener(type, listener, { capture: true });
		},
	};
}

/** How recently a workspace key press may have moved focus into the frame. */
export const PREVIEW_KEY_FOCUS_MS = 1000;

/**
 * Whether focus entering the preview frame was the user's doing: a click with
 * the pointer over the frame, or a recent key press in the workspace such as
 * Tab. Otherwise the page took focus itself, and the workspace takes it back
 * so that keys meant for it do not become a gesture in the preview.
 */
export function previewFocusWasInvited(input: {
	readonly pointerOverFrame: boolean;
	readonly now: number;
	readonly lastHostKeyAt: number;
}): boolean {
	return (
		input.pointerOverFrame || input.now - input.lastHostKeyAt <= PREVIEW_KEY_FOCUS_MS
	);
}
