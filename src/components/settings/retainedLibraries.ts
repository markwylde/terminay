/**
 * The library stores in use, and those holding edits their server has not
 * stored. A workspace mounted again renders before the old one is torn down,
 * so a store is listed for as long as an editor uses it, and after that while
 * it is unsaved. Memory only, and keyed by library and server id, so a store is
 * only ever given that server's connection.
 */

export interface RetainableLibrary {
	snapshot(): { readonly isDirty: boolean };
}

const LIBRARIES = ['macros', 'workflows'] as const;

export const libraryKey = (library: (typeof LIBRARIES)[number], serverId: string) => `${library}:${serverId}`;

const retained = new Map<string, RetainableLibrary>();

export function retainedLibrary<Store extends RetainableLibrary>(key: string): Store | undefined {
	return retained.get(key) as Store | undefined;
}

export function holdLibrary(key: string, store: RetainableLibrary): void {
	retained.set(key, store);
}

/** The editor is gone: a store with nothing unsaved is no longer needed. */
export function releaseLibrary(key: string, store: RetainableLibrary): void {
	if (retained.get(key) === store && !store.snapshot().isDirty) retained.delete(key);
}

/** Whether a library of this server holds edits it has not stored. */
export function hasUnsavedLibraries(serverId: string): boolean {
	return LIBRARIES.some((library) => retained.get(libraryKey(library, serverId))?.snapshot().isDirty === true);
}
