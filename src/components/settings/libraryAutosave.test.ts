import assert from 'node:assert/strict';
import test from 'node:test';
import {
	hasUnsavedLibraries,
	holdLibrary,
	libraryKey,
	releaseLibrary,
	retainedLibrary,
} from './retainedLibraries.ts';
import { AUTOSAVE_IDLE_MS, LibraryAutosave, rebaseContent } from './libraryAutosave.ts';

type Item = { id: string; category: string; text: string; serverId?: string };
type State = { revision: number; items: Item[]; categories: string[] };

const item = (id: string, text = id, category = ''): Item => ({ id, category, text });
const state = (revision: number, items: Item[], categories: string[] = []): State => ({ revision, items, categories });
const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

function manualTimers() {
	const pending = new Map<number, { callback: () => void; ms: number }>();
	let next = 1;
	return {
		pending,
		setTimeout: (callback: () => void, ms: number) => {
			pending.set(next, { callback, ms });
			return next++;
		},
		clearTimeout: (id: unknown) => void pending.delete(id as number),
		delays: () => [...pending.values()].map(({ ms }) => ms),
		fire: () => {
			for (const [id, { callback }] of [...pending]) {
				pending.delete(id);
				callback();
			}
		},
	};
}

/** A server that checks revisions, whose answers the test can hold back. */
function setup(start: State) {
	const server = { state: start, sent: [] as State[], loads: 0, failure: undefined as Error | undefined };
	let gate: Promise<void> | undefined;
	let open = () => {};
	const timers = manualTimers();
	const store = new LibraryAutosave<State, Item>(
		{
			contentOf: ({ items, categories }) => ({ items, categories }),
			fingerprint: (value) => JSON.stringify([value.id, value.category, value.text]),
			problems: (value) => (value.text === '' ? [`${value.id} needs text.`] : []),
			send: async (content, expectedRevision) => {
				server.sent.push(state(expectedRevision, [...content.items], [...content.categories]));
				await gate;
				if (server.failure !== undefined) throw server.failure;
				if (expectedRevision !== server.state.revision) throw new Error('stale');
				server.state = state(
					expectedRevision + 1,
					// The server trims and gives ids, as the real ones do.
					content.items.map((value) => ({ ...value, text: value.text.trim(), serverId: `server-${value.id}` })),
					[...content.categories],
				);
				return server.state;
			},
			load: async () => {
				server.loads += 1;
				return server.state;
			},
			isStale: (error) => (error as Error).message === 'stale',
			describeError: (error) => (error as Error).message,
			acknowledge: (value, _sent, saved) => ({ ...value, serverId: saved.serverId }),
		},
		timers,
	);
	store.receive(start);
	return {
		server,
		store,
		timers,
		hold: () => {
			gate = new Promise((resolve) => {
				open = resolve;
			});
		},
		release: async () => {
			gate = undefined;
			open();
			await turn();
		},
		type: (id: string, text: string, when: 'now' | 'idle' | 'leave' = 'idle') =>
			store.edit(
				(draft) => ({ ...draft, items: draft.items.map((value) => (value.id === id ? { ...value, text } : value)) }),
				when,
			),
		texts: () => store.snapshot().draft.items.map(({ text }) => text),
	};
}

// @covers macros: Macros save as they change
test('typed text saves a second after the last key, and a change saves at once', async () => {
	const { store, server, timers, type } = setup(state(1, [item('a')]));
	assert.equal(store.snapshot().status, 'saved');
	type('a', 'x');
	type('a', 'xy');
	assert.equal(store.snapshot().status, 'saving');
	assert.deepEqual(timers.delays(), [AUTOSAVE_IDLE_MS], 'each key starts the second again');
	timers.fire();
	await turn();
	assert.deepEqual(server.state.items.map(({ text }) => text), ['xy']);
	assert.equal(store.snapshot().status, 'saved');

	type('a', 'z', 'now');
	type('a', 'zz', 'idle');
	assert.deepEqual(timers.delays(), [0], 'typing does not put off a change already due');
});

// @covers macros: Macros save as they change
// @covers terminal-workflows: Workflow templates save as they change
test('a script or prompt waits until it is left', async () => {
	const { store, server, timers, type } = setup(state(1, [item('a')]));
	type('a', 'half', 'leave');
	assert.equal(store.snapshot().status, 'editing');
	assert.equal(timers.pending.size, 0);
	store.commit();
	await turn();
	assert.equal(server.state.items[0]?.text, 'half');
	assert.equal(store.snapshot().status, 'saved');
});

// @covers macros: Macros save as they change
test('text typed during a save stays, and is saved only when due', async () => {
	const { store, server, hold, release, type, texts } = setup(state(1, [item('a'), item('b')]));
	hold();
	type('a', 'first ');
	store.commit();
	type('b', 'prompt', 'leave');
	assert.equal(server.sent.length, 1);
	await release();
	assert.deepEqual(texts(), ['first ', 'prompt'], 'the answer, trimmed, replaced nothing');
	assert.equal(store.snapshot().draft.items[0]?.serverId, 'server-a');
	assert.equal(server.sent.length, 1, 'text not due yet was not sent');
	assert.equal(store.snapshot().status, 'editing');

	hold();
	store.commit();
	type('a', 'second');
	store.commit();
	await release();
	assert.equal(server.sent.length, 3, 'a save asked for during another follows it');
	assert.deepEqual(server.state.items.map(({ text }) => text), ['second', 'prompt']);
	assert.equal(store.snapshot().isDirty, false);
});

// @covers macros: A macro that cannot be saved keeps its edits
test('an item that cannot be saved is held back, and the others still save', async () => {
	const { store, server, type, texts } = setup(state(1, [item('a', 'a', 'Old'), item('b')], ['Old']));
	type('a', '');
	type('b', 'fine');
	store.edit(
		(draft) => ({
			categories: ['New'],
			items: [...draft.items.map((value) => (value.category === 'Old' ? { ...value, category: 'New' } : value)), item('c', '')],
		}),
		'now',
	);
	store.commit();
	await turn();
	assert.deepEqual(
		server.state.items.map(({ id, text, category }) => [id, text, category]),
		[['a', 'a', 'New'], ['b', 'fine', '']],
		'the held item goes as last saved, in its category of now; a new one is left out',
	);
	assert.deepEqual(texts(), ['', 'fine', '']);
	assert.equal(store.snapshot().status, 'failed');
	assert.deepEqual(store.snapshot().problems, ['a needs text.', 'c needs text.']);
	assert.deepEqual([...store.snapshot().unsavedIds], ['a', 'c']);

	const sent = server.sent.length;
	store.commit();
	await turn();
	assert.equal(server.sent.length, sent, 'with nothing else to save, nothing is sent');

	type('a', 'mended');
	type('c', 'new');
	assert.equal(await store.flush(), true);
	assert.deepEqual(server.state.items.map(({ text }) => text), ['mended', 'fine', 'new']);
	assert.deepEqual(store.snapshot().problems, []);
});

// @covers macros: A macro that cannot be saved keeps its edits
test('a refused save keeps the edits and waits for Try again', async () => {
	const { store, server, type, texts } = setup(state(1, [item('a')]));
	server.failure = new Error('The server said no.');
	type('a', 'kept');
	store.commit();
	await turn();
	assert.equal(store.snapshot().refusal, 'The server said no.');
	assert.equal(store.snapshot().status, 'failed');
	assert.deepEqual([...store.snapshot().unsavedIds], ['a']);
	store.commit();
	await turn();
	assert.equal(server.sent.length, 1, 'leaving a field does not send it again');
	assert.equal(await store.flush(), false);
	assert.deepEqual(texts(), ['kept']);

	server.failure = undefined;
	store.retry();
	await turn();
	assert.equal(server.state.items[0]?.text, 'kept');
	assert.equal(store.snapshot().refusal, undefined);
});

// @covers macros: Macro edits made on two clients are merged
// @covers terminal-workflows: A workflow template that cannot be saved keeps its edits
test('a change made elsewhere and one made here are both stored', async () => {
	const { store, server, type, texts } = setup(state(1, [item('a'), item('b'), item('c')]));
	type('a', 'mine', 'leave');
	server.state = state(2, [item('b', 'theirs'), item('a'), item('d')]);
	store.receive(server.state);
	assert.deepEqual(texts(), ['theirs', 'mine', 'd'], 'c was deleted there and not edited here');
	store.commit();
	await turn();
	assert.deepEqual(server.state.items.map(({ text }) => text), ['theirs', 'mine', 'd']);
});

// @covers macros: Macro edits made on two clients are merged
test('a stale save is made again on the newer state, without text typed since', async () => {
	const { store, server, hold, release, type } = setup(state(1, [item('a'), item('b')]));
	server.state = state(5, [item('a'), item('b', 'theirs')]);
	hold();
	type('a', 'mine');
	store.commit();
	type('a', 'mine and a half', 'leave');
	await release();
	assert.equal(server.loads, 1);
	assert.deepEqual(server.state.items.map(({ text }) => text), ['mine', 'theirs']);
	assert.equal(store.snapshot().refusal, undefined);
	assert.equal(store.snapshot().draft.items[0]?.text, 'mine and a half');
	assert.equal(store.snapshot().status, 'editing');
});

test('a library that keeps changing is given up on after three attempts', async () => {
	const { store, server, type } = setup(state(1, [item('a')]));
	server.failure = new Error('stale');
	type('a', 'mine');
	assert.equal(await store.flush(), false);
	assert.equal(server.sent.length, 3);
	assert.equal(store.snapshot().refusal, 'stale');
});

test('the event of its own save changes nothing, before or after the answer', async () => {
	const { store, server, hold, release, type, texts } = setup(state(1, [item('a')]));
	hold();
	type('a', 'saved ');
	store.commit();
	store.receive(state(2, [item('a', 'saved')]));
	type('a', 'saved and more', 'leave');
	await release();
	store.receive(state(2, [item('a', 'saved')]));
	assert.deepEqual(texts(), ['saved and more']);
	assert.equal(server.sent.length, 1);
});

test('someone else’s change during a save is merged once it is answered', async () => {
	const { store, hold, release, type, texts } = setup(state(1, [item('a'), item('b')]));
	hold();
	type('a', 'mine');
	store.commit();
	store.receive(state(3, [item('a', 'mine'), item('b', 'theirs')]));
	assert.deepEqual(texts(), ['mine', 'b']);
	await release();
	assert.deepEqual(texts(), ['mine', 'theirs']);
	assert.equal(store.snapshot().isDirty, false);
});

test('discard gives up only what was not saved, and replace takes the new library', async () => {
	const { store, type, texts } = setup(state(1, [item('a')]));
	type('a', '');
	store.commit();
	store.discard();
	assert.deepEqual(texts(), ['a']);
	assert.equal(store.snapshot().status, 'saved');
	type('a', 'waiting');
	await store.replace(async () => state(7, [item('starter')]));
	assert.deepEqual(texts(), ['starter']);
	assert.equal(store.snapshot().isDirty, false);
});

test('merging keeps order, additions, deletions and categories from both sides', () => {
	const print = (value: Item) => JSON.stringify(value);
	const base = { items: [item('a', 'a', 'Ops'), item('b'), item('c')], categories: ['Ops'] };
	const merged = rebaseContent(
		base,
		// Here: c first, b deleted, a edited, x added after a.
		{ items: [item('c'), item('a', 'edited', 'Ops'), item('x')], categories: ['Ops', 'Mine'] },
		// There: Ops renamed, y added after b.
		{ items: [item('a', 'a', 'Work'), item('b'), item('y'), item('c')], categories: ['Work'] },
		print,
	);
	assert.deepEqual(merged.items.map(({ id }) => id).filter((id) => id !== 'y'), ['c', 'a', 'x']);
	assert.ok(merged.items.some(({ id }) => id === 'y'));
	assert.deepEqual(merged.items.find(({ id }) => id === 'a'), item('a', 'edited', 'Work'));
	assert.deepEqual([...merged.categories].sort(), ['Mine', 'Work']);
});

// @covers macros: Macros save as they change
test('a save that follows another leaves out a script typed since it was asked for', async () => {
	const { store, server, hold, release, type } = setup(state(1, [item('a'), item('b')]));
	hold();
	type('a', 'first');
	store.commit();
	type('a', 'second');
	// The field is left for the script, which is then half typed.
	store.commit();
	type('b', 'half a scr', 'leave');
	await release();
	assert.deepEqual(server.state.items.map(({ text }) => text), ['second', 'b']);
	assert.equal(store.snapshot().status, 'editing');
	assert.equal(store.snapshot().draft.items[1]?.text, 'half a scr');
	assert.equal(await store.flush(), true);
	assert.equal(server.state.items[1]?.text, 'half a scr');
});

// @covers settings-shortcuts-and-desktop-integration: Leaving a server or closing Settings saves first
test('a change undone while it is being saved is not done with until the undoing is saved', async () => {
	const { store, server, hold, release, type } = setup(state(1, [item('a')]));
	hold();
	type('a', 'on');
	store.commit();
	type('a', 'a', 'now');
	store.commit();
	assert.equal(store.snapshot().isDirty, true, 'closing now would leave the undone value stored');
	await release();
	await store.flush();
	assert.equal(server.state.items[0]?.text, 'a');
	assert.equal(store.snapshot().isDirty, false);
});

test('Try again runs a refused reset again, and leaving does not', async () => {
	const { store, texts } = setup(state(1, [item('a')]));
	let runs = 0;
	const reset = async () => {
		runs += 1;
		if (runs === 1) throw new Error('unreachable');
		return state(2, [item('starter')]);
	};
	await store.replace(reset);
	assert.equal(store.snapshot().refusal, 'unreachable');
	store.resume();
	assert.equal(runs, 1);
	store.retry();
	await turn();
	assert.equal(runs, 2);
	assert.deepEqual(texts(), ['starter']);

	runs = 0;
	await store.replace(reset);
	assert.equal(await store.flush(), true);
	assert.equal(runs, 1);
});

// @covers settings-shortcuts-and-desktop-integration: Leaving a server or closing Settings saves first
test('a save answered after its edits were discarded is kept, not undone', async () => {
	const { store, server, hold, release, type, texts } = setup(state(1, [item('a'), item('b')]));
	hold();
	type('a', 'slow');
	store.commit();
	store.discard();
	type('b', 'typed since', 'leave');
	await release();
	assert.deepEqual(texts(), ['slow', 'typed since']);
	store.commit();
	await turn();
	assert.deepEqual(server.state.items.map(({ text }) => text), ['slow', 'typed since']);

	hold();
	server.failure = new Error('no');
	type('a', 'given up');
	store.commit();
	store.discard();
	await release();
	assert.equal(store.snapshot().refusal, undefined);
	assert.equal(store.snapshot().isDirty, false);
});

// @covers macros: Macros save as they change
test('the save shortcut sends a refused save again, but never a refused reset', async () => {
	const { store, server, type } = setup(state(1, [item('a')]));
	server.failure = new Error('no');
	type('a', 'kept');
	store.saveNow();
	await turn();
	server.failure = undefined;
	store.saveNow();
	await turn();
	assert.equal(server.state.items[0]?.text, 'kept');

	let runs = 0;
	await store.replace(async () => {
		runs += 1;
		throw new Error('no');
	});
	store.saveNow();
	await turn();
	assert.equal(runs, 1);
});

test('a problem put right is no longer stated, even before it is saved', async () => {
	const { store, type } = setup(state(1, [item('a')]));
	type('a', '');
	store.commit();
	assert.deepEqual(store.snapshot().problems, ['a needs text.']);
	type('a', 'put right');
	assert.deepEqual(store.snapshot().problems, []);
	assert.equal(store.snapshot().unsavedIds.size, 0);
});

function replaceable() {
	const store = { state: state(1, [item('a')]) };
	const sent: string[] = [];
	const connection = (name: string, send?: () => Promise<State>) => ({
		contentOf: ({ items, categories }: State) => ({ items, categories }),
		fingerprint: (value: Item) => value.text,
		problems: () => [],
		send: async (content: { items: readonly Item[] }) => {
			sent.push(name);
			if (send !== undefined) return send();
			store.state = state(store.state.revision + 1, [...content.items]);
			return store.state;
		},
		load: async () => store.state,
		isStale: () => false,
		describeError: (error: unknown) => (error as Error).message,
		acknowledge: (value: Item) => value,
	});
	return { store, sent, connection };
}
const retype = (draft: { items: readonly Item[]; categories: readonly string[] }) => ({
	...draft,
	items: [item('a', 'typed')],
});

// @covers macros: Unsaved macro edits survive a reconnect
// @covers terminal-workflows: Unsaved workflow template edits survive a reconnect
test('a save unanswered when the connection is replaced is made again on the new one', async () => {
	const { store: server, sent, connection } = replaceable();
	let drop = (_error: Error) => {};
	const autosave = new LibraryAutosave<State, Item>(
		connection('old', () => new Promise<State>((_resolve, reject) => {
			drop = reject;
		})),
		manualTimers(),
	);
	autosave.receive(server.state);
	autosave.edit(retype, 'now');
	autosave.commit();
	autosave.rebind(connection('new'));
	autosave.resume();
	drop(new Error('transport closed'));
	await turn();
	assert.deepEqual(sent, ['old', 'new']);
	assert.equal(server.state.items[0]?.text, 'typed');
	assert.equal(autosave.snapshot().status, 'saved');
});

// @covers macros: Unsaved macro edits survive a reconnect
test('resuming sends text waiting to be left only when asked to', async () => {
	const { store: server, sent, connection } = replaceable();
	const autosave = new LibraryAutosave<State, Item>(connection('new'), manualTimers());
	autosave.receive(server.state);
	autosave.edit(retype, 'leave');
	autosave.resume();
	assert.deepEqual(sent, []);
	assert.equal(autosave.snapshot().status, 'editing');
	autosave.resume(true);
	await turn();
	assert.deepEqual(sent, ['new']);
	assert.equal(autosave.snapshot().status, 'saved');
});

// @covers macros: Unsaved macro edits survive a reconnect
test('a refused reset is not run by itself, and Try again uses the connection of then', async () => {
	const { store: server, connection } = replaceable();
	const resets: string[] = [];
	const reset = (name: string, fails: boolean) => ({
		...connection(name),
		reset: async () => {
			resets.push(name);
			if (fails) throw new Error('transport closed');
			return state(2, []);
		},
	});
	const autosave = new LibraryAutosave<State, Item>(reset('old', true), manualTimers());
	autosave.receive(server.state);
	const command = (adapter: unknown) => (adapter as ReturnType<typeof reset>).reset();
	await autosave.replace(command);
	autosave.rebind(reset('new', false));
	autosave.resume(true);
	assert.deepEqual(resets, ['old']);
	autosave.retry();
	await turn();
	assert.deepEqual(resets, ['old', 'new']);
	assert.equal(autosave.snapshot().status, 'saved');
});

// @covers macros: Unsaved macro edits survive a reconnect
test('a store is kept while it is used or unsaved, and reopens Settings for its server only', async () => {
	let isDirty = true;
	let changed = () => {};
	const kept = {
		snapshot: () => ({ isDirty }),
		subscribe: (listener: () => void) => {
			changed = listener;
			return () => {
				changed = () => {};
			};
		},
	};
	const key = libraryKey('macros', 'server-a');
	holdLibrary(key, kept);
	releaseLibrary(key, kept);
	assert.equal(retainedLibrary(key), kept);
	assert.equal(hasUnsavedLibraries('server-a'), true);
	assert.equal(hasUnsavedLibraries('server-b'), false);
	// The save under way when it was released is answered.
	isDirty = false;
	changed();
	assert.equal(retainedLibrary(key), undefined);
});

// @covers macros: Unsaved macro edits survive a reconnect
test('resuming under the caret sends what was being saved, not what was typed since', async () => {
	const { store: server, connection } = replaceable();
	let drop = (_error: Error) => {};
	const autosave = new LibraryAutosave<State, Item>(
		connection('old', () => new Promise<State>((_resolve, reject) => {
			drop = reject;
		})),
		manualTimers(),
	);
	autosave.receive(server.state);
	autosave.edit((draft) => ({ ...draft, items: [item('a', 'due')] }), 'now');
	autosave.commit();
	autosave.edit(retype, 'leave');
	drop(new Error('transport closed'));
	await turn();
	autosave.rebind(connection('new'));
	autosave.resume(false);
	await turn();
	assert.equal(server.state.items[0]?.text, 'due');
	assert.equal(autosave.snapshot().draft.items[0]?.text, 'typed');
	assert.equal(autosave.snapshot().status, 'editing');
});
