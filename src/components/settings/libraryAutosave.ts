/**
 * A server-owned library (macros, workflow templates) that saves as it is
 * edited (rule 33). The whole library is sent in one revisioned command, one
 * at a time, and the server's answer never replaces what is being typed.
 * Free of React, so it is tested with its own timers.
 */

export interface LibraryItem {
	readonly id: string;
	readonly category: string;
}

export interface LibraryContent<Item extends LibraryItem> {
	readonly items: readonly Item[];
	readonly categories: readonly string[];
}

/**
 * When an edit saves: at once, after a second without typing, or only when
 * its field is left (scripts and prompts, which must not run half typed).
 */
export type SaveWhen = 'now' | 'idle' | 'leave';

export type LibraryStatus = 'saved' | 'saving' | 'editing' | 'failed';

export interface LibraryAdapter<
	State extends { readonly revision: number },
	Item extends LibraryItem,
> {
	contentOf(state: State): LibraryContent<Item>;
	/** Equal for two versions of an item that need no save between them. */
	fingerprint(item: Item): string;
	/** Why an item cannot be saved; empty when it can. */
	problems(item: Item): readonly string[];
	send(content: LibraryContent<Item>, expectedRevision: number): Promise<State>;
	load(): Promise<State>;
	isStale(error: unknown): boolean;
	describeError(error: unknown): string;
	/** Takes from a saved item what only the server decides, such as new ids. */
	acknowledge(item: Item, sent: Item, saved: Item): Item;
}

/** Replaces the whole library through the connection in use when it runs. */
export type LibraryCommand<
	State extends { readonly revision: number },
	Item extends LibraryItem,
> = (adapter: LibraryAdapter<State, Item>) => Promise<State>;

export interface LibrarySnapshot<State, Item extends LibraryItem> {
	/** The newest state the server is known to hold; undefined until it arrives. */
	readonly state: State | undefined;
	readonly draft: LibraryContent<Item>;
	readonly status: LibraryStatus;
	readonly isDirty: boolean;
	/** Items whose changes could not be saved. */
	readonly unsavedIds: ReadonlySet<string>;
	/** Why, one sentence each. */
	readonly problems: readonly string[];
	/** Why the server did not store the last save; it can be tried again. */
	readonly refusal: string | undefined;
}

export interface AutosaveTimers {
	setTimeout(callback: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

export const AUTOSAVE_IDLE_MS = 1_000;
const MAX_STALE_RETRIES = 3;

const systemTimers: AutosaveTimers = {
	setTimeout: (callback, ms) => setTimeout(callback, ms),
	clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const sameList = (left: readonly string[], right: readonly string[]) =>
	left.length === right.length && left.every((value, index) => value === right[index]);

/** Whether two lists put what they share in a different order. */
function reordered(base: readonly string[], mine: readonly string[]): boolean {
	const inBase = new Set(base);
	const inMine = new Set(mine);
	return !sameList(
		base.filter((id) => inMine.has(id)),
		mine.filter((id) => inBase.has(id)),
	);
}

/** Puts `id` back after the nearest entry that came before it in `order`. */
function insertInOrder(
	list: readonly string[],
	order: readonly string[],
	id: string,
): string[] {
	const next = [...list];
	for (let at = order.indexOf(id) - 1; at >= 0; at -= 1) {
		const found = next.indexOf(order[at] as string);
		if (found !== -1) {
			next.splice(found + 1, 0, id);
			return next;
		}
	}
	next.unshift(id);
	return next;
}

/** Three-way merge of a list of names; `edited` ones outlive a removal there. */
function mergeOrder(
	base: readonly string[],
	mine: readonly string[],
	theirs: readonly string[],
	edited: (id: string) => boolean,
): string[] {
	const inBase = new Set(base);
	const inMine = new Set(mine);
	const inTheirs = new Set(theirs);
	const survives = (id: string) =>
		inMine.has(id)
			? inTheirs.has(id) || !inBase.has(id) || edited(id)
			: !inBase.has(id);
	const [first, second] = reordered(base, mine) ? [mine, theirs] : [theirs, mine];
	let merged = first.filter(survives);
	for (const id of second)
		if (survives(id) && !merged.includes(id)) merged = insertInOrder(merged, second, id);
	return merged;
}

/**
 * Moves edits made on `base` onto `theirs`, item by item: one changed here
 * keeps this version, and any other is the server's.
 */
export function rebaseContent<Item extends LibraryItem>(
	base: LibraryContent<Item>,
	mine: LibraryContent<Item>,
	theirs: LibraryContent<Item>,
	fingerprint: (item: Item) => string,
): LibraryContent<Item> {
	const ids = (content: LibraryContent<Item>) => content.items.map((item) => item.id);
	const byId = (content: LibraryContent<Item>) =>
		new Map(content.items.map((item) => [item.id, item]));
	const baseItems = byId(base);
	const mineItems = byId(mine);
	const theirItems = byId(theirs);
	const edited = (id: string) => {
		const item = mineItems.get(id);
		const before = baseItems.get(id);
		return item !== undefined && (before === undefined || fingerprint(item) !== fingerprint(before));
	};
	const categories = mergeOrder(base.categories, mine.categories, theirs.categories, () => false);
	const items = mergeOrder(ids(base), ids(mine), ids(theirs), edited).flatMap((id) => {
		const mineItem = mineItems.get(id);
		const theirItem = theirItems.get(id);
		// The same content keeps this copy, so an open editor is not redrawn.
		const same =
			mineItem !== undefined &&
			theirItem !== undefined &&
			fingerprint(mineItem) === fingerprint(theirItem);
		let item = edited(id) || same ? mineItem : (theirItem ?? mineItem);
		if (item === undefined) return [];
		// Edited here, but moved only there: take the move.
		if (item === mineItem && theirItem && baseItems.get(id)?.category === item.category)
			item = { ...item, category: theirItem.category };
		// Its category may have been renamed or removed on the other side.
		return [
			item.category === '' || categories.includes(item.category)
				? item
				: { ...item, category: '' },
		];
	});
	return { items, categories };
}

export class LibraryAutosave<
	State extends { readonly revision: number },
	Item extends LibraryItem,
> {
	private state: State | undefined;
	/** What the server holds, as it was typed here. */
	private base: LibraryContent<Item> = { items: [], categories: [] };
	private draft: LibraryContent<Item> = this.base;
	private timer: unknown;
	private due: 'now' | 'idle' | undefined;
	private inFlight: Promise<void> | undefined;
	/**
	 * What to save once the save under way is answered: the draft as it was
	 * when that was asked for, so text typed since still waits until it is due.
	 */
	private next: LibraryContent<Item> | undefined;
	/** State that arrived during a save, kept until its answer is known. */
	private arrived: State | undefined;
	/** Items kept back from the last save because they cannot be saved. */
	private held: ReadonlySet<string> = new Set();
	/**
	 * What the draft was given up for, while the save under way may still
	 * change what the server holds.
	 */
	private discardedTo: LibraryContent<Item> | undefined;
	private refusal: string | undefined;
	/** What the refused save was sending: less than the draft, if typed since. */
	private refused: LibraryContent<Item> | undefined;
	/** The refused command, when it was not a save of the draft. */
	private refusedCommand: LibraryCommand<State, Item> | undefined;
	private readonly listeners = new Set<() => void>();
	private current: LibrarySnapshot<State, Item>;

	private adapter: LibraryAdapter<State, Item>;
	private readonly timers: AutosaveTimers;

	constructor(
		adapter: LibraryAdapter<State, Item>,
		timers: AutosaveTimers = systemTimers,
	) {
		this.adapter = adapter;
		this.timers = timers;
		this.current = this.describe();
	}

	readonly subscribe = (listener: () => void): (() => void) => {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	};

	readonly snapshot = (): LibrarySnapshot<State, Item> => this.current;

	/** The same server over a new connection: everything held stays. */
	rebind(adapter: LibraryAdapter<State, Item>): void {
		this.adapter = adapter;
	}

	/** The server's library arrived, or changed there. */
	receive(state: State): void {
		if (this.state !== undefined && state.revision <= this.state.revision) return;
		if (this.inFlight !== undefined) {
			if (this.arrived === undefined || state.revision > this.arrived.revision)
				this.arrived = state;
			return;
		}
		this.rebase(state);
		this.publish();
	}

	edit(update: (draft: LibraryContent<Item>) => LibraryContent<Item>, when: SaveWhen): void {
		if (this.state === undefined) return;
		const next = update(this.draft);
		if (next === this.draft) return;
		this.draft = next;
		this.clearRefusal();
		if (when === 'now') this.schedule('now');
		else if (when === 'idle' && this.due !== 'now') this.schedule('idle');
		this.publish();
	}

	/** Saves what is waiting. A refused save is not repeated until something changes. */
	readonly commit = (): void => {
		if (this.refusal === undefined) this.start();
	};

	/** Try again: makes the refused save, or runs the refused command, once more. */
	readonly retry = (): void => {
		const command = this.refusedCommand;
		this.clearRefusal();
		if (command === undefined) this.start();
		else void this.replace(command);
	};

	/** The person asked to save: sends what is waiting, and what was refused. */
	readonly saveNow = (): void => {
		this.commit();
		this.resume();
	};

	/**
	 * The server can be reached again: sends edits it did not receive. With
	 * `waiting`, also sends those still waiting for their field to be left;
	 * without it, only what was already being saved.
	 */
	resume(waiting = false): void {
		if (this.refusedCommand !== undefined) return;
		if (waiting) {
			if (this.refusal !== undefined) this.retry();
			else this.start();
		} else if (this.refused !== undefined && this.inFlight === undefined) {
			const { refused } = this;
			this.clearRefusal();
			this.send(refused);
		}
	}

	/** Saves what is waiting and resolves whether everything is now saved. */
	async flush(): Promise<boolean> {
		// Leaving must not run a refused reset: only Try again does.
		this.clearRefusal();
		this.start();
		while (this.inFlight !== undefined) await this.inFlight;
		return !this.current.isDirty;
	}

	/** Gives up what could not be saved. */
	discard(): void {
		this.unschedule();
		this.next = undefined;
		this.draft = this.base;
		if (this.inFlight !== undefined) this.discardedTo = this.base;
		this.held = new Set();
		this.clearRefusal();
		this.publish();
	}

	/** Runs a command that replaces the whole library, such as a reset. */
	async replace(command: LibraryCommand<State, Item>): Promise<void> {
		this.unschedule();
		this.next = undefined;
		while (this.inFlight !== undefined) await this.inFlight;
		this.clearRefusal();
		await this.track(async () => {
			try {
				const state = await command(this.adapter);
				this.state = state;
				this.base = this.adapter.contentOf(state);
				this.draft = this.base;
				this.held = new Set();
			} catch (error) {
				this.refusal = this.adapter.describeError(error);
				this.refusedCommand = command;
			}
		});
	}

	private clearRefusal(): void {
		this.refusal = undefined;
		this.refused = undefined;
		this.refusedCommand = undefined;
	}

	private schedule(due: 'now' | 'idle'): void {
		this.unschedule();
		this.due = due;
		this.timer = this.timers.setTimeout(this.commit, due === 'now' ? 0 : AUTOSAVE_IDLE_MS);
	}

	private unschedule(): void {
		if (this.due !== undefined) this.timers.clearTimeout(this.timer);
		this.due = undefined;
	}

	private start(): void {
		this.unschedule();
		if (this.state === undefined) return;
		if (this.inFlight !== undefined) {
			this.next = this.draft;
			return;
		}
		this.send(this.draft);
	}

	private send(wanted: LibraryContent<Item>): void {
		const content = this.sendable(wanted);
		if (this.same(content, this.base)) {
			this.publish();
			return;
		}
		void this.track(() => this.save(content));
	}

	/** Runs one request at a time, then whatever came up during it. */
	private track(run: () => Promise<void>): Promise<void> {
		const done = run().finally(() => {
			this.inFlight = undefined;
			const { arrived } = this;
			this.arrived = undefined;
			this.discardedTo = undefined;
			if (arrived !== undefined && arrived.revision > (this.state?.revision ?? -1))
				this.rebase(arrived);
			const { next } = this;
			this.next = undefined;
			if (next !== undefined && this.refusal === undefined) this.send(next);
			this.publish();
		});
		this.inFlight = done;
		this.publish();
		return done;
	}

	private async save(first: LibraryContent<Item>): Promise<void> {
		let content = first;
		for (let attempt = 1; ; attempt += 1) {
			const adapter = this.adapter;
			try {
				const saved = await adapter.send(content, this.state?.revision ?? 0);
				this.accept(content, saved);
				return;
			} catch (error) {
				// Given up already: there is nothing left to say or to try.
				if (this.discardedTo !== undefined) return;
				try {
					// The connection was replaced under it: ask again on the new one.
					if (this.adapter !== adapter) {
						// Not one of the attempts at a library that keeps changing.
						attempt -= 1;
						continue;
					}
					if (!adapter.isStale(error) || attempt >= MAX_STALE_RETRIES) throw error;
					const latest = await this.adapter.load();
					// Only what was being sent: text typed since is not due yet.
					content = rebaseContent(
						this.base,
						content,
						this.adapter.contentOf(latest),
						this.adapter.fingerprint,
					);
					this.rebase(latest);
				} catch (failure) {
					// Given up already: there is nothing left to say or to try.
					if (this.discardedTo !== undefined) return;
					if (this.adapter !== adapter) {
						attempt -= 1;
						continue;
					}
					this.refusal = this.adapter.describeError(failure);
					this.refused = content;
					return;
				}
			}
		}
	}

	private accept(sent: LibraryContent<Item>, state: State): void {
		const sentItems = new Map(sent.items.map((item) => [item.id, item]));
		const savedItems = new Map(
			this.adapter.contentOf(state).items.map((item) => [item.id, item]),
		);
		const acknowledge = (item: Item): Item => {
			const was = sentItems.get(item.id);
			const saved = savedItems.get(item.id);
			return was === undefined || saved === undefined
				? item
				: this.adapter.acknowledge(item, was, saved);
		};
		this.state = state;
		this.base = { items: sent.items.map(acknowledge), categories: sent.categories };
		if (this.discardedTo !== undefined) {
			// The save went through after its edits were given up. Taking what it
			// stored keeps the next save from undoing it unasked.
			const settle = (content: LibraryContent<Item>) =>
				rebaseContent(
					this.discardedTo ?? content,
					content,
					this.base,
					this.adapter.fingerprint,
				);
			this.draft = settle(this.draft);
			if (this.next !== undefined) this.next = settle(this.next);
			return;
		}
		this.draft = { ...this.draft, items: this.draft.items.map(acknowledge) };
		if (this.next !== undefined)
			this.next = { ...this.next, items: this.next.items.map(acknowledge) };
	}

	private rebase(state: State): void {
		const theirs = this.adapter.contentOf(state);
		this.draft =
			this.state === undefined
				? theirs
				: rebaseContent(this.base, this.draft, theirs, this.adapter.fingerprint);
		if (this.next !== undefined)
			this.next = rebaseContent(this.base, this.next, theirs, this.adapter.fingerprint);
		if (this.refused !== undefined)
			this.refused = rebaseContent(this.base, this.refused, theirs, this.adapter.fingerprint);
		this.state = state;
		this.base = theirs;
	}

	/**
	 * What is wanted, with each item that cannot be saved as it was last saved, so
	 * it does not stop the others; one never saved is left out.
	 */
	private sendable(wanted: LibraryContent<Item>): LibraryContent<Item> {
		const saved = new Map(this.base.items.map((item) => [item.id, item]));
		const held = new Set<string>();
		const items = wanted.items.flatMap((item) => {
			const before = saved.get(item.id);
			if (before !== undefined && this.sameItem(item, before)) return [before];
			if (this.adapter.problems(item).length === 0) return [item];
			held.add(item.id);
			// In its category of now: the one it had may be gone.
			return before === undefined ? [] : [{ ...before, category: item.category }];
		});
		this.held = held;
		return { items, categories: wanted.categories };
	}

	private sameItem(left: Item, right: Item): boolean {
		return left === right || this.adapter.fingerprint(left) === this.adapter.fingerprint(right);
	}

	private same(left: LibraryContent<Item>, right: LibraryContent<Item>): boolean {
		return (
			sameList(left.categories, right.categories) &&
			left.items.length === right.items.length &&
			left.items.every((item, index) => {
				const other = right.items[index];
				return other !== undefined && item.id === other.id && this.sameItem(item, other);
			})
		);
	}

	private describe(): LibrarySnapshot<State, Item> {
		// A save under way may hold a change that was since undone here, so it
		// is not done with until it is answered.
		const isDirty = this.inFlight !== undefined || !this.same(this.draft, this.base);
		const saved = new Map(this.base.items.map((item) => [item.id, item]));
		const unsavedIds = new Set<string>();
		const problems: string[] = [];
		for (const item of this.draft.items) {
			// As it is now: one put right since it was held back has no problem.
			const reasons = this.held.has(item.id) ? this.adapter.problems(item) : [];
			if (reasons.length === 0 && this.refusal === undefined) continue;
			const before = saved.get(item.id);
			if (before !== undefined && this.sameItem(item, before)) continue;
			unsavedIds.add(item.id);
			problems.push(...reasons);
		}
		const status: LibraryStatus =
			this.inFlight !== undefined || (isDirty && this.due !== undefined)
				? 'saving'
				: this.refusal !== undefined || problems.length > 0
					? 'failed'
					: isDirty
						? 'editing'
						: 'saved';
		return {
			state: this.state,
			draft: this.draft,
			status,
			isDirty,
			unsavedIds,
			problems,
			refusal: this.refusal,
		};
	}

	private publish(): void {
		this.current = this.describe();
		for (const listener of [...this.listeners]) listener();
	}
}
