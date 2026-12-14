/**
 * Terminals brought to the front without taking the keys.
 *
 * A terminal panel focuses itself when it becomes the active tab, and again
 * when its workspace becomes the one on screen. Bringing a terminal forward on
 * the user's behalf, while the keys are somewhere else or its project is
 * behind, must do neither. The terminal is held for a moment, long enough for
 * those deferred focus calls to see the hold and stand down.
 */

const DEFAULT_HOLD_MS = 1_000;

const held = new Map<string, number>();

export function holdTerminalFocus(
	sessionId: string,
	now: number = Date.now(),
	ms: number = DEFAULT_HOLD_MS,
): void {
	held.set(sessionId, now + ms);
}

export function isTerminalFocusHeld(
	sessionId: string,
	now: number = Date.now(),
): boolean {
	const until = held.get(sessionId);
	if (until === undefined) return false;
	if (now < until) return true;
	held.delete(sessionId);
	return false;
}

/**
 * Whether the keys are free for a terminal to take: nothing is focused, or
 * what is focused is not something the user types into, or it is a
 * terminal's own input.
 */
export function keysAreFree(focused: Element | null): boolean {
	if (focused === null) return true;
	if (focused.classList.contains('xterm-helper-textarea')) return true;
	const tag = focused.tagName;
	if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return false;
	return !(focused as HTMLElement).isContentEditable;
}
