import { useSyncExternalStore } from 'react';

/** Whether Chat shows bots' Terminay action rows: a per-device choice, shown by default. */
const STORAGE_KEY = 'terminay.bots.tool-calls-shown.v1';
const listeners = new Set<() => void>();

export function toolCallsShown(): boolean {
	try {
		return globalThis.localStorage?.getItem(STORAGE_KEY) !== 'false';
	} catch {
		return true;
	}
}

export function setToolCallsShown(shown: boolean): void {
	try {
		if (shown) globalThis.localStorage?.removeItem(STORAGE_KEY);
		else globalThis.localStorage?.setItem(STORAGE_KEY, 'false');
	} catch {
		/* A device that cannot remember still toggles for this run. */
	}
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	const onStorage = (event: StorageEvent) => {
		if (event.key === STORAGE_KEY) listener();
	};
	globalThis.addEventListener?.('storage', onStorage);
	return () => {
		listeners.delete(listener);
		globalThis.removeEventListener?.('storage', onStorage);
	};
}

export function useToolCallsShown(): boolean {
	return useSyncExternalStore(subscribe, toolCallsShown, () => true);
}
