/**
 * The library stores in use, and those holding edits their server has not
 * stored. A workspace mounted again renders before the old one is torn down,
 * so a store is listed for as long as an editor uses it, and after that while
 * it is unsaved. Memory only, and keyed by library and server id, so a store is
 * only ever given that server's connection.
 */

export interface RetainableLibrary {
	snapshot(): { readonly isDirty: boolean };
	subscribe(listener: () => void): () => void;
}

const LIBRARIES = ['macros', 'workflows'] as const;

export const libraryKey = (library: (typeof LIBRARIES)[number], serverId: string) => `${library}:${serverId}`;

const retained = new Map<string, RetainableLibrary>();

/** Watches a released, unsaved store until what it holds is stored. */
const watches = new Map<string, () => void>();

function unwatch(key: string): void {
	watches.get(key)?.();
	watches.delete(key);
}

export function retainedLibrary<Store extends RetainableLibrary>(key: string): Store | undefined {
	return retained.get(key) as Store | undefined;
}

export function holdLibrary(key: string, store: RetainableLibrary): void {
	unwatch(key);
	retained.set(key, store);
}

/** The editor is gone: a store with nothing unsaved is no longer needed. */
export function releaseLibrary(key: string, store: RetainableLibrary): void {
	if (retained.get(key) !== store) return;
	unwatch(key);
	const drop = () => {
		if (store.snapshot().isDirty) return false;
		unwatch(key);
		retained.delete(key);
		return true;
	};
	// A save under way may still leave nothing to keep.
	if (!drop()) watches.set(key, store.subscribe(() => void drop()));
}

/** Whether a library of this server holds edits it has not stored. */
export function hasUnsavedLibraries(serverId: string): boolean {
	return LIBRARIES.some((library) => retained.get(libraryKey(library, serverId))?.snapshot().isDirty === true);
}
