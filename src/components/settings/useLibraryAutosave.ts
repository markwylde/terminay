import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
	type LibraryAdapter,
	LibraryAutosave,
	type LibraryItem,
	type LibrarySnapshot,
	type LibraryStatus,
} from './libraryAutosave';
import { holdLibrary, releaseLibrary, retainedLibrary } from './retainedLibraries';

/** A server's library: how to save it, and how to hear that it changed. */
export interface LibrarySource<State extends { readonly revision: number }, Item extends LibraryItem>
	extends LibraryAdapter<State, Item> {
	subscribe(listener: (state: State) => void): () => void;
}

const EMPTY: LibrarySnapshot<never, never> = Object.freeze({
	state: undefined,
	draft: { items: [], categories: [] },
	status: 'saved',
	isDirty: false,
	unsavedIds: new Set<string>(),
	problems: [],
	refusal: undefined,
});

/** What the page header says, in the words of every other Settings page. */
export const LIBRARY_STATUS_TEXT: Readonly<Record<LibraryStatus, string>> = Object.freeze({
	saved: 'Saved',
	saving: 'Saving…',
	editing: 'Not saved yet',
	failed: 'Not saved',
});

/**
 * Text blocks edited as one, such as a macro's script. Moving between them is
 * not leaving the field.
 */
export const AUTOSAVE_GROUP = 'data-autosave-group';

const TYPED_INPUTS: ReadonlySet<string> = new Set(['text', 'number']);

/** Whether the caret is in a field, so what it holds may be half typed. */
function isTypingInField(): boolean {
	const active = document.activeElement;
	return (
		active instanceof HTMLTextAreaElement ||
		(active instanceof HTMLInputElement && TYPED_INPUTS.has(active.type))
	);
}

/** Whether the person is typing inside an autosave group right now. */
export function isTypingInGroup(): boolean {
	const active = document.activeElement;
	return (
		(active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) &&
		active.closest(`[${AUTOSAVE_GROUP}]`) !== null
	);
}

/**
 * The library of one server, saved as it is edited. `key` names the library
 * and its server: the store lives as long as the key, and each new connection's
 * source is put under it. With no source, while the server is out of reach,
 * what is held waits. Another key is another store; what was waiting goes to
 * the old one.
 */
export function useLibraryAutosave<
	State extends { readonly revision: number },
	Item extends LibraryItem,
>(key: string, source: LibrarySource<State, Item> | undefined, reachable: boolean, active: boolean) {
	const held = useRef<{ key: string; store: LibraryAutosave<State, Item> } | undefined>(undefined);
	if (held.current?.key !== key) {
		const kept = retainedLibrary<LibraryAutosave<State, Item>>(key);
		held.current = kept === undefined ? undefined : { key, store: kept };
	}
	if (held.current === undefined && source !== undefined)
		held.current = { key, store: new LibraryAutosave<State, Item>(source) };
	const store = held.current?.store;
	// Before anything sends: the store speaks through the connection of now.
	useLayoutEffect(() => {
		if (source !== undefined) store?.rebind(source);
	}, [source, store]);
	const [failure, setFailure] = useState<{ store: unknown; error: Error } | null>(null);
	const snapshot = useSyncExternalStore<LibrarySnapshot<State, Item>>(
		store?.subscribe ?? noSubscription,
		store?.snapshot ?? emptySnapshot,
	);

	useEffect(() => {
		if (source === undefined || store === undefined || !reachable) return undefined;
		let disposed = false;
		const receive = (state: State) => {
			if (disposed) return;
			store.receive(state);
			setFailure(null);
		};
		let unsubscribe: (() => void) | undefined;
		try {
			unsubscribe = source.subscribe(receive);
		} catch {
			// Without subscriptions the first read is all there is.
		}
		source.load().then(
			(state) => {
				receive(state);
				// A script, prompt or choice the caret is still in waits until it is left.
				if (!disposed) store.resume(!isTypingInField());
			},
			(cause: unknown) => {
				// A change that already arrived leaves the library current.
				if (disposed || store.snapshot().state !== undefined) return;
				setFailure({ store, error: cause instanceof Error ? cause : new Error(String(cause)) });
			},
		);
		return () => {
			disposed = true;
			unsubscribe?.();
		};
	}, [source, store, reachable]);

	// Leaving the server, or Settings, sends what was waiting; what that does
	// not store is kept for when the editor is back.
	useEffect(() => {
		if (store === undefined) return undefined;
		holdLibrary(key, store);
		return () => {
			store.commit();
			releaseLibrary(key, store);
		};
	}, [key, store]);

	useEffect(() => {
		if (store === undefined || !active) return undefined;
		const onFocusOut = (event: FocusEvent) => {
			const group = event.target instanceof Element ? event.target.closest(`[${AUTOSAVE_GROUP}]`) : null;
			if (group !== null && event.relatedTarget instanceof Node && group.contains(event.relatedTarget)) return;
			store.commit();
		};
		const onKeyDown = (event: KeyboardEvent) => {
			if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 's') {
				event.preventDefault();
				store.saveNow();
			}
		};
		document.addEventListener('focusout', onFocusOut);
		window.addEventListener('keydown', onKeyDown);
		return () => {
			document.removeEventListener('focusout', onFocusOut);
			window.removeEventListener('keydown', onKeyDown);
			// Another category shows: its fields are gone with no focus to lose.
			store.commit();
		};
	}, [store, active]);

	return {
		store,
		snapshot,
		loadError: failure !== null && failure.store === store ? failure.error : null,
	};
}

const noSubscription = () => () => {};
const emptySnapshot = () => EMPTY;
