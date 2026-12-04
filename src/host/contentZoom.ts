import { useSyncExternalStore } from 'react';
import { resolveTerminalZoomScale } from '../components/terminalZoomInteraction.ts';
import { subscribeTerminalZoom } from './nativeEvents.ts';

/**
 * Content zoom (ADR-0169): the app-wide View › Zoom level, published once per
 * window as the `--content-zoom` scale on the root element. Content text opts
 * in with `calc(<size> * var(--content-zoom, 1))`; chrome never does.
 */
export const CONTENT_ZOOM_PROPERTY = '--content-zoom';

type ZoomSource = (listener: (zoomLevel: number) => void) => () => void;
type StyleTarget = {
	style: {
		setProperty(name: string, value: string): void;
		removeProperty(name: string): void;
	};
};

let level = 0;
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;

function apply(target: StyleTarget, next: number): void {
	level = Number.isFinite(next) ? next : 0;
	// The variable is written before anyone is told, so a layout effect that
	// runs on the new level measures text at the new size.
	target.style.setProperty(
		CONTENT_ZOOM_PROPERTY,
		String(resolveTerminalZoomScale(level)),
	);
	for (const listener of listeners) listener();
}

/** Starts publishing the zoom level for this window. Idempotent; returns a stop. */
export function startContentZoom(
	source: ZoomSource = subscribeTerminalZoom,
	target: StyleTarget = document.documentElement,
): () => void {
	if (stop) return stop;
	const unsubscribe = source((next) => apply(target, next));
	const current = () => {
		unsubscribe();
		if (stop !== current) return;
		stop = undefined;
		// Nothing publishes the level any more: back to the design size.
		level = 0;
		target.style.removeProperty(CONTENT_ZOOM_PROPERTY);
		for (const listener of listeners) listener();
	};
	stop = current;
	return current;
}

export function getContentZoomLevel(): number {
	return level;
}

/** Calls `listener` after each published change. */
export function subscribeContentZoom(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** The current content zoom level, for code that must react to it in JavaScript. */
export function useContentZoomLevel(): number {
	return useSyncExternalStore(
		subscribeContentZoom,
		getContentZoomLevel,
		() => 0,
	);
}
