/**
 * Whether a software keyboard is up, read from the visual viewport.
 *
 * A web page is never told about the keyboard directly. What it can see is
 * the visual viewport getting shorter than it has been at this width: a drop
 * of more than 150px is a keyboard rather than a toolbar. A width change of
 * more than 80px is a rotation, so the tallest height seen starts again.
 *
 * The terminal's accessory row and a bottom compact chrome row both answer to
 * this one signal. A shorter viewport only counts while something editable
 * has focus, as a software keyboard only opens for one: a split-screen or a
 * window made shorter leaves the chrome where it is. Its baseline lives in
 * this module rather than in each component, so a terminal panel mounted while the keyboard is already up
 * agrees with the row instead of taking the shortened height as its tallest.
 */

import { useSyncExternalStore } from 'react';

const KEYBOARD_MIN_HEIGHT = 150;
const ROTATION_MIN_WIDTH_CHANGE = 80;

export type SoftwareKeyboardBaseline = Readonly<{
	tallestHeight: number;
	width: number;
}>;

export const EMPTY_SOFTWARE_KEYBOARD_BASELINE: SoftwareKeyboardBaseline = {
	tallestHeight: 0,
	width: 0,
};

/** The next baseline for a viewport measurement, and whether the keyboard is up. */
export function measureSoftwareKeyboard(
	baseline: SoftwareKeyboardBaseline,
	viewport: Readonly<{ width: number; height: number }>,
	hasEditableFocus: boolean,
): Readonly<{ baseline: SoftwareKeyboardBaseline; isVisible: boolean }> {
	const rotated =
		baseline.width !== 0 &&
		Math.abs(viewport.width - baseline.width) > ROTATION_MIN_WIDTH_CHANGE;
	const tallestHeight =
		rotated || viewport.height > baseline.tallestHeight
			? viewport.height
			: baseline.tallestHeight;
	return {
		baseline: { tallestHeight, width: viewport.width },
		isVisible:
			hasEditableFocus &&
			tallestHeight - viewport.height > KEYBOARD_MIN_HEIGHT,
	};
}

let baseline = EMPTY_SOFTWARE_KEYBOARD_BASELINE;
let isVisible = false;
const listeners = new Set<() => void>();
let stopWatching: (() => void) | null = null;

const NON_TEXT_INPUT_TYPES = new Set([
	'button',
	'checkbox',
	'color',
	'file',
	'hidden',
	'image',
	'radio',
	'range',
	'reset',
	'submit',
]);

/** Whether the focused element takes typing, so a software keyboard serves it.
 * A frame with focus counts: an app window or preview may hold the field. */
function hasEditableFocus(): boolean {
	let element = document.activeElement;
	while (element?.shadowRoot?.activeElement)
		element = element.shadowRoot.activeElement;
	if (!(element instanceof HTMLElement)) return false;
	if (element instanceof HTMLIFrameElement) return true;
	if (element.isContentEditable) return true;
	if (element instanceof HTMLTextAreaElement) return !element.readOnly;
	if (!(element instanceof HTMLInputElement)) return false;
	return !element.readOnly && !NON_TEXT_INPUT_TYPES.has(element.type);
}

function update(viewport: VisualViewport): void {
	const next = measureSoftwareKeyboard(
		baseline,
		viewport,
		hasEditableFocus(),
	);
	baseline = next.baseline;
	if (next.isVisible === isVisible) return;
	isVisible = next.isVisible;
	for (const listener of listeners) listener();
}

/** One set of listeners for every subscriber, attached while any is mounted. */
function watch(viewport: VisualViewport): () => void {
	const onChange = () => update(viewport);
	// Focus settles once the event has been dispatched.
	let pending: ReturnType<typeof setTimeout> | undefined;
	const onFocusChange = () => {
		clearTimeout(pending);
		pending = setTimeout(onChange, 0);
	};
	update(viewport);
	viewport.addEventListener('resize', onChange);
	viewport.addEventListener('scroll', onChange);
	document.addEventListener('focusin', onFocusChange);
	document.addEventListener('focusout', onFocusChange);
	return () => {
		clearTimeout(pending);
		viewport.removeEventListener('resize', onChange);
		viewport.removeEventListener('scroll', onChange);
		document.removeEventListener('focusin', onFocusChange);
		document.removeEventListener('focusout', onFocusChange);
	};
}

function subscribe(listener: () => void): () => void {
	const viewport = typeof window === 'undefined' ? null : window.visualViewport;
	listeners.add(listener);
	if (viewport != null && stopWatching === null) stopWatching = watch(viewport);
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0 && stopWatching !== null) {
			stopWatching();
			stopWatching = null;
		}
	};
}

function snapshot(): boolean {
	return isVisible;
}

export function useSoftwareKeyboardVisible(): boolean {
	return useSyncExternalStore(subscribe, snapshot, () => false);
}

/** A touch screen, the only kind with a software keyboard; the accessory row's
 * CSS uses the same query. */
const TOUCH_SCREEN_QUERY = '(hover: none) and (pointer: coarse)';

function subscribeTouchScreen(listener: () => void): () => void {
	const query = window.matchMedia?.(TOUCH_SCREEN_QUERY);
	if (query == null) return () => {};
	query.addEventListener('change', listener);
	return () => query.removeEventListener('change', listener);
}

function touchScreenSnapshot(): boolean {
	return window.matchMedia?.(TOUCH_SCREEN_QUERY).matches === true;
}

export function useTouchScreen(): boolean {
	return useSyncExternalStore(
		subscribeTouchScreen,
		touchScreenSnapshot,
		() => false,
	);
}
