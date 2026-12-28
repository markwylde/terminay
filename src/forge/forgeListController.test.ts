import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
class ForgeSupersededError extends Error {
	constructor() {
		super('superseded');
		this.name = 'ForgeSupersededError';
	}
}
import { FORGE_FOCUS_REFRESH_MS, ForgeListController, type ForgeListState } from './forgeListController.ts';

type Request = { scope: string; fresh?: boolean; cursor?: string };

function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: unknown) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}

const page = (numbers: number[], nextCursor?: string) => ({
	items: numbers.map((number) => ({
		sourceId: 's',
		item: {
			reference: { kind: 'pullRequest', origin: 'https://x', owner: 'o', name: 'r', number },
			title: `#${number}`,
			updatedAt: '2026-11-01T00:00:00Z',
		},
		worktrees: [],
	})),
	sources: [],
	...(nextCursor === undefined ? {} : { nextCursor }),
});

function harness(now = () => 0) {
	const calls: Array<{ request: Request; key: string; answer: ReturnType<typeof deferred<unknown>> }> = [];
	const states: ForgeListState[] = [];
	const controller = new ForgeListController<Request>(
		(request, key) => {
			const answer = deferred<unknown>();
			calls.push({ request, key, answer });
			return answer.promise;
		},
		'view',
		(state) => states.push(state),
		now,
	);
	return { controller, calls, states };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

test('nothing is asked while idle, however long it waits', async () => {
	mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'] });
	try {
		const { controller, calls } = harness(() => Date.now());
		controller.setRequest({ scope: 'reviewRequested' });
		assert.equal(calls.length, 0, 'hidden: nothing asked');
		controller.setVisible(true);
		assert.equal(calls.length, 1, 'shown: asked once');
		calls[0]?.answer.resolve(page([1]));
		mock.timers.tick(60 * 60_000);
		assert.equal(calls.length, 1, 'an hour idle: no timer asked again');
	} finally {
		mock.timers.reset();
	}
});

test('a late answer for a replaced scope is ignored', async () => {
	const { controller, calls } = harness();
	controller.setVisible(true);
	controller.setRequest({ scope: 'reviewRequested' });
	controller.setRequest({ scope: 'authored' });
	assert.equal(calls.length, 2);
	calls[1]?.answer.resolve(page([2]));
	await flush();
	calls[0]?.answer.resolve(page([1]));
	await flush();
	assert.deepEqual(
		controller.current.items.map((entry) => entry.item.reference.number),
		[2],
	);
	// A superseded rejection says nothing either.
	controller.setRequest({ scope: 'involved' });
	controller.setRequest({ scope: 'all' });
	calls[2]?.answer.reject(new ForgeSupersededError());
	await flush();
	assert.equal(controller.current.error, undefined);
});

test('focus asks again only once the answer is a minute old', async () => {
	let clock = 1_000;
	const { controller, calls } = harness(() => clock);
	controller.setRequest({ scope: 'all' });
	controller.setVisible(true);
	calls[0]?.answer.resolve(page([1]));
	await flush();
	clock += FORGE_FOCUS_REFRESH_MS - 1;
	controller.focus();
	assert.equal(calls.length, 1);
	clock += 1;
	controller.focus();
	assert.equal(calls.length, 2);
});

test('a change while hidden is asked for when next shown, and Refresh is fresh', async () => {
	const { controller, calls } = harness();
	controller.setRequest({ scope: 'all' });
	controller.setVisible(true);
	calls[0]?.answer.resolve(page([1]));
	await flush();
	controller.setVisible(false);
	controller.changed();
	assert.equal(calls.length, 1);
	controller.setVisible(true);
	assert.equal(calls.length, 2);
	controller.setVisible(false);
	controller.setVisible(true);
	assert.equal(calls.length, 2, 'shown again with nothing changed: not asked');
	controller.refresh();
	assert.equal(calls[2]?.request.fresh, true);
});

test('Load more appends the next page', async () => {
	const { controller, calls } = harness();
	controller.setRequest({ scope: 'all' });
	controller.setVisible(true);
	calls[0]?.answer.resolve(page([1, 2], 'c1'));
	await flush();
	controller.loadMore();
	assert.equal(calls[1]?.request.cursor, 'c1');
	calls[1]?.answer.resolve(page([3]));
	await flush();
	assert.deepEqual(controller.current.items.map((entry) => entry.item.reference.number), [1, 2, 3]);
	assert.equal(controller.current.nextCursor, undefined);
});

// @covers pull-requests-and-issues: A failed refresh keeps the loaded pull requests and issues
test('a refresh that fails keeps the loaded items and says when they are from', async () => {
	let clock = 1_000;
	const { controller, calls, states } = harness(() => clock);
	controller.setRequest({ scope: 'reviewRequested' });
	controller.setVisible(true);
	calls[0]?.answer.resolve(page([1, 2]));
	await flush();
	assert.equal(states.at(-1)?.staleSince, undefined);

	clock = 9_000;
	controller.refresh();
	calls[1]?.answer.reject(new Error('offline'));
	await flush();
	const failed = states.at(-1);
	assert.deepEqual(failed?.items.map((entry) => entry.item.reference.number), [1, 2]);
	assert.equal(failed?.error, 'offline');
	assert.equal(failed?.staleSince, 1_000, 'the time of the load that is on show');

	// A second failure does not move the time forward.
	clock = 12_000;
	controller.refresh();
	calls[2]?.answer.reject(new Error('offline'));
	await flush();
	assert.equal(states.at(-1)?.staleSince, 1_000);

	// A refresh that works shows the new answer and is no longer stale.
	clock = 15_000;
	controller.refresh();
	calls[3]?.answer.resolve(page([3]));
	await flush();
	const fresh = states.at(-1);
	assert.deepEqual(fresh?.items.map((entry) => entry.item.reference.number), [3]);
	assert.equal(fresh?.staleSince, undefined);
	assert.equal(fresh?.error, undefined);
	assert.equal(fresh?.fetchedAt, 15_000);
});

// @covers pull-requests-and-issues: A failed refresh keeps the loaded pull requests and issues
test('a source that fails on refresh keeps the items it answered before', async () => {
	let clock = 1_000;
	const { controller, calls, states } = harness(() => clock);
	controller.setRequest({ scope: 'reviewRequested' });
	controller.setVisible(true);
	calls[0]?.answer.resolve(page([1, 2]));
	await flush();

	clock = 9_000;
	controller.refresh();
	calls[1]?.answer.resolve({ items: [], sources: [{ sourceId: 's', state: 'failed', error: 'did not answer' }] });
	await flush();
	const kept = states.at(-1);
	assert.deepEqual(kept?.items.map((entry) => entry.item.reference.number), [1, 2]);
	assert.equal(kept?.staleSince, 1_000);
	assert.equal(kept?.sources[0]?.state, 'failed');

	clock = 12_000;
	controller.refresh();
	calls[2]?.answer.resolve({ items: [], sources: [{ sourceId: 's', state: 'ok' }] });
	await flush();
	assert.deepEqual(states.at(-1)?.items, [], 'the source answered: its items are what it says');
	assert.equal(states.at(-1)?.staleSince, undefined);
});

// @covers pull-requests-and-issues: A failed refresh keeps the loaded pull requests and issues
test('a failed first load, or a failure after a new query, has nothing to keep', async () => {
	const { controller, calls, states } = harness(() => 5);
	controller.setRequest({ scope: 'reviewRequested' });
	controller.setVisible(true);
	calls[0]?.answer.reject(new Error('offline'));
	await flush();
	assert.deepEqual(states.at(-1)?.items, []);
	assert.equal(states.at(-1)?.staleSince, undefined);

	controller.refresh();
	calls[1]?.answer.resolve(page([1]));
	await flush();
	controller.setRequest({ scope: 'authored' });
	calls[2]?.answer.resolve({ items: [], sources: [{ sourceId: 's', state: 'failed' }] });
	await flush();
	assert.deepEqual(states.at(-1)?.items, [], 'another query never shows the last query’s items');
	assert.equal(states.at(-1)?.staleSince, undefined);
});

// @covers pull-requests-and-issues: A failed refresh keeps the loaded pull requests and issues
test('one failed account of a source keeps only its own items', async () => {
	const item = (origin: string, number: number) => {
		const entry = page([number]).items[0]!;
		return { ...entry, item: { ...entry.item, reference: { ...entry.item.reference, origin } } };
	};
	const outcome = (origin: string, state: 'ok' | 'failed') => ({ sourceId: 's', origin, state });
	const { controller, calls } = harness();
	const shown = () => controller.current.items.map(({ item }) => `${item.reference.origin}#${item.reference.number}`);
	controller.setRequest({ scope: 'all' });
	controller.setVisible(true);
	calls[0]?.answer.resolve({
		items: [item('https://a', 1), item('https://b', 2)],
		sources: [outcome('https://a', 'ok'), outcome('https://b', 'ok')],
	});
	await flush();

	controller.refresh();
	calls[1]?.answer.resolve({
		items: [item('https://a', 1)],
		sources: [outcome('https://a', 'ok'), outcome('https://b', 'failed')],
	});
	await flush();
	assert.deepEqual(shown(), ['https://a#1', 'https://b#2']);

	// The healthy account's item was closed: it goes.
	controller.refresh();
	calls[2]?.answer.resolve({
		items: [],
		sources: [outcome('https://a', 'ok'), outcome('https://b', 'failed')],
	});
	await flush();
	assert.deepEqual(shown(), ['https://b#2']);

	// The source could not say which accounts it has: all of it stays.
	controller.refresh();
	calls[3]?.answer.resolve({
		items: [item('https://a', 3), item('https://b', 2)],
		sources: [outcome('https://a', 'ok'), outcome('https://b', 'ok')],
	});
	await flush();
	controller.refresh();
	calls[4]?.answer.resolve({ items: [], sources: [outcome('', 'failed')] });
	await flush();
	assert.deepEqual(shown(), ['https://a#3', 'https://b#2']);

	// Another source's items are not kept along with them.
	const other = { ...item('https://c', 4), sourceId: 't' };
	controller.refresh();
	calls[5]?.answer.resolve({ items: [other], sources: [outcome('', 'failed')] });
	await flush();
	controller.refresh();
	calls[6]?.answer.resolve({ items: [], sources: [outcome('', 'failed'), { sourceId: 't', state: 'ok' }] });
	await flush();
	assert.deepEqual(shown(), ['https://a#3', 'https://b#2']);
});

// @covers pull-requests-and-issues: A failed refresh keeps the loaded pull requests and issues
test('an account that answers part of a page and then fails lists each item once', async () => {
	const { controller, calls } = harness();
	controller.setRequest({ scope: 'all' });
	controller.setVisible(true);
	calls[0]?.answer.resolve(page([1, 2]));
	await flush();
	controller.refresh();
	calls[1]?.answer.resolve({ ...page([1]), sources: [{ sourceId: 's', origin: 'https://x', state: 'failed' }] });
	await flush();
	assert.deepEqual(controller.current.items.map((entry) => entry.item.reference.number), [1, 2]);
});

// @covers pull-requests-and-issues: A failed refresh keeps the loaded pull requests and issues
test('kept items are never reported as having no account', async () => {
	const { controller, calls } = harness();
	controller.setRequest({ scope: 'all' });
	controller.setVisible(true);
	calls[0]?.answer.resolve(page([1]));
	await flush();
	controller.refresh();
	calls[1]?.answer.resolve({ items: [], sources: [{ sourceId: 's', origin: '', state: 'failed' }], noAccounts: true });
	await flush();
	assert.equal(controller.current.items.length, 1);
	assert.equal(controller.current.noAccounts, false);
});
