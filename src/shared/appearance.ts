import { useSyncExternalStore } from 'react';
import type { AppearanceSetting } from '../types/settings';

/**
 * The app's appearance (ADR-0226). The device setting says Dark, Light or
 * System; this module resolves it to `dark` or `light`, writes the answer to
 * `<html data-tds-theme>` (which picks the design system's token set), and
 * tells JavaScript surfaces such as terminals and editors. System follows
 * `prefers-color-scheme` and changes with it. On Desktop, Electron sets
 * `nativeTheme.themeSource` from the same setting, so before settings reach a
 * window the media query already gives the user's choice.
 */
export type ResolvedAppearance = 'dark' | 'light';

export const APPEARANCE_ATTRIBUTE = 'data-tds-theme';
const LIGHT_QUERY = '(prefers-color-scheme: light)';

export function resolveAppearance(
	setting: AppearanceSetting | undefined,
	systemPrefersLight: boolean,
): ResolvedAppearance {
	if (setting === 'light' || setting === 'dark') return setting;
	if (setting === 'system') return systemPrefersLight ? 'light' : 'dark';
	return 'dark';
}

type MediaQuery = {
	readonly matches: boolean;
	addEventListener(type: 'change', listener: () => void): void;
	removeEventListener(type: 'change', listener: () => void): void;
};

type AppearanceEnvironment = {
	readonly matchMedia?: (query: string) => MediaQuery;
	readonly root?: { setAttribute(name: string, value: string): void };
};

const listeners = new Set<() => void>();
/** Documents beside the window's own, such as popped-out panels. */
const extraRoots = new Set<{ setAttribute(name: string, value: string): void }>();
let setting: AppearanceSetting | undefined;
let resolved: ResolvedAppearance | undefined;
let query: MediaQuery | undefined;
let environment: AppearanceEnvironment | undefined;

function defaultEnvironment(): AppearanceEnvironment {
	if (typeof window === 'undefined') return {};
	return {
		matchMedia:
			typeof window.matchMedia === 'function'
				? (text) => window.matchMedia(text)
				: undefined,
		root: document.documentElement,
	};
}

function env(): AppearanceEnvironment {
	environment ??= defaultEnvironment();
	return environment;
}

function systemPrefersLight(): boolean {
	return query?.matches ?? false;
}

function publish(): void {
	const next = resolveAppearance(setting, systemPrefersLight());
	const root = env().root;
	root?.setAttribute(APPEARANCE_ATTRIBUTE, next);
	for (const extra of extraRoots) extra.setAttribute(APPEARANCE_ATTRIBUTE, next);
	if (next === resolved) return;
	resolved = next;
	for (const listener of listeners) listener();
}

function ensureQuery(): void {
	if (query !== undefined) return;
	const match = env().matchMedia;
	if (match === undefined) return;
	query = match(LIGHT_QUERY);
	// The listener stays for the window's life: System must follow the OS
	// whenever it is chosen, and a change is cheap to ignore otherwise.
	query.addEventListener('change', publish);
}

/**
 * Apply the device's appearance setting to this window. Safe to call on every
 * settings change; `undefined` means settings have not arrived yet, which
 * follows the system (on Desktop, the user's choice through nativeTheme).
 */
export function syncAppearance(next: AppearanceSetting | undefined): void {
	ensureQuery();
	setting = next ?? 'system';
	publish();
}

/** The appearance this window shows now. */
export function getResolvedAppearance(): ResolvedAppearance {
	if (resolved === undefined) {
		ensureQuery();
		return resolveAppearance(setting ?? 'system', systemPrefersLight());
	}
	return resolved;
}

export function subscribeAppearance(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

/** The appearance this window shows, for code that draws in JavaScript. */
export function useResolvedAppearance(): ResolvedAppearance {
	return useSyncExternalStore(
		subscribeAppearance,
		getResolvedAppearance,
		() => 'dark',
	);
}

/**
 * Keep another document's root (a popped-out panel) on this window's
 * appearance. Returns a stop.
 */
export function followAppearance(root: {
	setAttribute(name: string, value: string): void;
}): () => void {
	extraRoots.add(root);
	root.setAttribute(APPEARANCE_ATTRIBUTE, getResolvedAppearance());
	return () => extraRoots.delete(root);
}

/** Test seam: start again in a fake window. */
export function resetAppearanceForTests(next?: AppearanceEnvironment): void {
	query?.removeEventListener('change', publish);
	query = undefined;
	setting = undefined;
	resolved = undefined;
	environment = next;
	listeners.clear();
	extraRoots.clear();
}

const popoutStops = new Map<string, () => void>();

/**
 * Options for a popped-out dockview group: its window keeps this window's
 * appearance while it is open.
 */
export const popoutAppearance = {
	onDidOpen(event: { id: string; window: Window }): void {
		popoutStops.get(event.id)?.();
		popoutStops.set(event.id, followAppearance(event.window.document.documentElement));
	},
	onWillClose(event: { id: string }): void {
		popoutStops.get(event.id)?.();
		popoutStops.delete(event.id);
	},
};
