/**
 * Whether a software keyboard is up, read from the visual viewport.
 *
 * A web page is never told about the keyboard directly. What it can see is
 * the visual viewport getting shorter than it has been at this width: a drop
 * of more than 150px is a keyboard rather than a toolbar. A width change of
 * more than 80px is a rotation, so the tallest height seen starts again.
 *
 * The terminal's accessory row and a bottom compact chrome row both answer to
 * this one signal. Its baseline lives in this module rather than in each
 * component, so a terminal panel mounted while the keyboard is already up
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
		isVisible: tallestHeight - viewport.height > KEYBOARD_MIN_HEIGHT,
	};
}

let baseline = EMPTY_SOFTWARE_KEYBOARD_BASELINE;
let isVisible = false;
const listeners = new Set<() => void>();

function update(viewport: VisualViewport): void {
	const next = measureSoftwareKeyboard(baseline, viewport);
	baseline = next.baseline;
	if (next.isVisible === isVisible) return;
	isVisible = next.isVisible;
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
	const viewport = typeof window === 'undefined' ? null : window.visualViewport;
	listeners.add(listener);
	if (viewport === null) return () => listeners.delete(listener);
	const onChange = () => update(viewport);
	if (listeners.size === 1) update(viewport);
	viewport.addEventListener('resize', onChange);
	viewport.addEventListener('scroll', onChange);
	return () => {
		listeners.delete(listener);
		viewport.removeEventListener('resize', onChange);
		viewport.removeEventListener('scroll', onChange);
	};
}

function snapshot(): boolean {
	return isVisible;
}

export function useSoftwareKeyboardVisible(): boolean {
	return useSyncExternalStore(subscribe, snapshot, () => false);
}
