import type { WorktreeProperties } from '../../types/terminay';

type WorktreeChecks = NonNullable<WorktreeProperties['checks']>;

/**
 * What a project's left column keeps while the window is open. Each folder of a
 * project draws its own column, so a column drawn anew takes up where the last
 * one stood (issue #1665). Plain mutable state: nothing is rendered from it.
 */
export type FoldersColumnMemory = Readonly<{
	/** Scroll position of each list, by what the list is. */
	scroll: Map<string, number>;
	/** The folders whose checks list the tree has open. */
	openChecks: Set<string>;
	/** What open checks lists last showed, by worktree and counts. */
	checks: Map<string, WorktreeChecks>;
}>;

export function createFoldersColumnMemory(): FoldersColumnMemory {
	return { scroll: new Map(), openChecks: new Set(), checks: new Map() };
}

/** How long a list that is still loading is waited for. */
const RESTORE_TIMEOUT_MS = 10_000;

/** The events by which a user takes a list somewhere themselves. */
const USER_EVENTS = ['wheel', 'pointerdown', 'touchstart', 'keydown'] as const;

/** Names a list by what it shows, so reordered panes keep their own place. */
function listKey(element: Element): string {
	const panel = element
		.closest('[data-folders-column-panel]')
		?.getAttribute('data-folders-column-panel');
	const pane = element
		.closest('[data-sidebar-pane-id]')
		?.getAttribute('data-sidebar-pane-id');
	// One scroller may show a list and then one of its items: each is its own.
	const content = (
		element.closest('[data-scroll-content]') ??
		element.querySelector(':scope > [data-scroll-content]')
	)?.getAttribute('data-scroll-content');
	return `${panel ?? ''}/${pane ?? ''}/${content ?? ''}/${element.classList[0] ?? ''}`;
}

/** A drawn list still too short to be where it was. */
type Waiting = Readonly<{
	key: string;
	position: number;
	giveUp: ReturnType<typeof setTimeout>;
}>;

/**
 * Puts the lists of the column at `root` where `memory` has them, whenever one
 * is drawn, and records where they go from there. A list not yet long enough is
 * put back once it is, unless the user acts first or it takes too long. Returns
 * the call that stops all of it.
 */
export function keepScrollPositions(
	root: HTMLElement,
	memory: FoldersColumnMemory,
	timeoutMs = RESTORE_TIMEOUT_MS,
): () => void {
	/** What each scroller was last seen to show. */
	const shown = new WeakMap<Element, string>();
	const waiting = new Map<Element, Waiting>();

	/** Stops waiting for a list: where it stands is its position now. */
	const settle = (element: Element) => {
		const entry = waiting.get(element);
		if (entry === undefined) return;
		clearTimeout(entry.giveUp);
		waiting.delete(element);
		if (element.isConnected) memory.scroll.set(entry.key, element.scrollTop);
	};

	const restore = () => {
		// Only elements of a remembered class, so a busy column costs little.
		const classNames = new Set(
			[...memory.scroll.keys()].map((key) =>
				key.slice(key.lastIndexOf('/') + 1),
			),
		);
		for (const className of classNames)
			for (const element of root.getElementsByClassName(className)) {
				const key = listKey(element);
				if (shown.get(element) === key) continue;
				shown.set(element, key);
				clearTimeout(waiting.get(element)?.giveUp);
				waiting.delete(element);
				const position = memory.scroll.get(key) ?? 0;
				if (position > 0)
					waiting.set(element, {
						key,
						position,
						giveUp: setTimeout(() => settle(element), timeoutMs),
					});
			}
		for (const [element, { position, giveUp }] of waiting) {
			element.scrollTop = position;
			if (
				element.isConnected &&
				Math.abs(element.scrollTop - position) >= 1
			)
				continue;
			clearTimeout(giveUp);
			waiting.delete(element);
		}
	};

	const record = (event: Event) => {
		const element = event.target as Element;
		// A list still waiting reports only where its short content left it.
		if (waiting.has(element)) return;
		const key = listKey(element);
		shown.set(element, key);
		memory.scroll.set(key, element.scrollTop);
	};
	const release = (event: Event) => {
		// Not `instanceof`: a column moved into another window has that window's nodes.
		for (
			let element = event.target as Element | null;
			element !== null && element !== root;
			element = element.parentElement
		)
			settle(element);
	};
	// Typing changes what a list holds from a field outside it: the search.
	const releasePanel = (event: Event) => {
		const panel = (event.target as Element).closest(
			'[data-folders-column-panel]',
		);
		for (const element of waiting.keys())
			if (panel?.contains(element)) settle(element);
	};

	root.addEventListener('scroll', record, true);
	root.addEventListener('input', releasePanel, true);
	for (const type of USER_EVENTS)
		root.addEventListener(type, release, { capture: true, passive: true });
	restore();
	const observer = new MutationObserver(restore);
	observer.observe(root, {
		attributes: true,
		characterData: true,
		childList: true,
		subtree: true,
	});

	return () => {
		observer.disconnect();
		for (const { giveUp } of waiting.values()) clearTimeout(giveUp);
		root.removeEventListener('scroll', record, true);
		root.removeEventListener('input', releasePanel, true);
		for (const type of USER_EVENTS)
			root.removeEventListener(type, release, true);
	};
}
