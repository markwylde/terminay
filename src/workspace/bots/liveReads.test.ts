import assert from 'node:assert/strict';
import test, { mock } from 'node:test';
import { LIVE_READ_MS, liveReads, STUCK_READ_MS } from './liveReads.ts';

/** A read the test answers by hand, in any order. */
function harness() {
	const pending: {
		n: number;
		resolve: (v: number) => void;
		reject: (e: unknown) => void;
	}[] = [];
	const answers: number[] = [];
	const failures: unknown[] = [];
	let started = 0;
	const reads = liveReads<number>(
		() =>
			new Promise((resolve, reject) => {
				pending.push({ n: ++started, resolve, reject });
			}),
		(value) => answers.push(value),
		(cause) => failures.push(cause),
	);
	const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
	return {
		reads,
		pending,
		answers,
		failures,
		flush,
		started: () => started,
		/** Answers read `n` with its own number. */
		async answer(n: number) {
			pending.find((p) => p.n === n)?.resolve(n);
			await flush();
		},
	};
}

test.beforeEach(() => {
	mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 10_000_000 });
});
test.afterEach(() => mock.timers.reset());

// @covers terminay-bots: Memories keeps up with streaming sessions
// @covers bot-triggers: Triggers tab keeps up with streaming sessions
test('a server change after a quiet interval reads at once', async () => {
	const h = harness();
	h.reads.changed();
	assert.equal(h.started(), 1);
	await h.answer(1);
	assert.deepEqual(h.answers, [1]);
});

test('a burst of changes reads once more when the interval is up, with the last change', async () => {
	const h = harness();
	h.reads.now();
	await h.answer(1);
	// Twenty-five changes a second for two seconds.
	for (let i = 0; i < 50; i++) {
		mock.timers.tick(40);
		h.reads.changed();
		const last = h.pending.at(-1);
		if (last && last.n === h.started()) await h.answer(last.n);
	}
	// At most one read per interval, never one per change.
	assert.ok(
		h.started() <= 1 + Math.ceil(2_000 / LIVE_READ_MS),
		`${h.started()} reads`,
	);
	assert.ok(h.started() >= 2, 'reads while the changes keep coming');
	// The last change came while a read was out: one more read follows it.
	const before = h.started();
	mock.timers.tick(LIVE_READ_MS);
	assert.equal(h.started(), before + 1);
	await h.answer(h.started());
	const settled = h.started();
	mock.timers.tick(LIVE_READ_MS * 3);
	assert.equal(h.started(), settled, 'no read without a change');
});

test('a change while a read is out waits for it, then reads once more', async () => {
	const h = harness();
	h.reads.now();
	mock.timers.tick(3_000);
	h.reads.changed();
	h.reads.changed();
	mock.timers.tick(3_000);
	assert.equal(h.started(), 1, 'a slow read is not overlapped');
	await h.answer(1);
	// The slow read started more than an interval ago: the next reads at once.
	mock.timers.tick(0);
	assert.equal(h.started(), 2);
	await h.answer(2);
	mock.timers.tick(LIVE_READ_MS * 3);
	assert.equal(h.started(), 2, 'one read for both changes');
	assert.deepEqual(h.answers, [1, 2]);
});

test('now() reads at once and an older answer or error never replaces it', async () => {
	const h = harness();
	h.reads.now();
	h.reads.now();
	h.reads.now();
	assert.equal(h.started(), 3);
	await h.answer(3);
	await h.answer(1);
	h.pending[1]?.reject(new Error('old'));
	await h.flush();
	assert.deepEqual(h.answers, [3]);
	assert.deepEqual(h.failures, []);
});

test('the newest read delivers its error', async () => {
	const h = harness();
	h.reads.now();
	h.pending[0]?.reject(new Error('refused'));
	await h.flush();
	assert.equal((h.failures[0] as Error).message, 'refused');
	// A failed read still ends: the next change reads.
	mock.timers.tick(LIVE_READ_MS);
	h.reads.changed();
	assert.equal(h.started(), 2);
});

test('a read that throws is delivered as an error', async () => {
	const failures: unknown[] = [];
	const reads = liveReads(
		() => {
			throw new Error('thrown');
		},
		() => {},
		(cause) => failures.push(cause),
	);
	reads.now();
	await new Promise<void>((resolve) => setImmediate(resolve));
	assert.equal((failures[0] as Error).message, 'thrown');
});

test('dispose stops the trailing read and drops answers', async () => {
	const h = harness();
	h.reads.now();
	await h.answer(1);
	h.reads.changed();
	h.reads.dispose();
	mock.timers.tick(LIVE_READ_MS * 3);
	assert.equal(h.started(), 1);
	h.reads.now();
	h.reads.changed();
	assert.equal(h.started(), 1);
});

test('dispose drops the answer and the error of reads still out', async () => {
	const h = harness();
	h.reads.now();
	h.reads.now();
	h.reads.dispose();
	await h.answer(2);
	h.pending[0]?.reject(new Error('late'));
	await h.flush();
	assert.deepEqual(h.answers, []);
	assert.deepEqual(h.failures, []);
});

test('a read that never answers holds changes back for a bounded time', async () => {
	const h = harness();
	h.reads.now();
	mock.timers.tick(STUCK_READ_MS - 1);
	h.reads.changed();
	assert.equal(h.started(), 1, 'a slow read is waited for');
	mock.timers.tick(1);
	h.reads.changed();
	assert.equal(h.started(), 2, 'a stuck read is given up on');
	await h.answer(2);
	await h.answer(1);
	assert.deepEqual(h.answers, [2], "the stuck read's late answer is dropped");
});

test('a clock stepping back never holds the trailing read off', async () => {
	const h = harness();
	h.reads.now();
	await h.answer(1);
	mock.timers.setTime(Date.now() - 3_600_000);
	h.reads.changed();
	mock.timers.tick(LIVE_READ_MS);
	assert.equal(h.started(), 2);
});

test('a rejected read with a change waiting still runs the trailing read', async () => {
	const h = harness();
	h.reads.now();
	h.reads.changed();
	h.pending[0]?.reject(new Error('refused'));
	await h.flush();
	mock.timers.tick(LIVE_READ_MS);
	assert.equal(h.started(), 2);
});

test('a superseded read settling does not end the newer read', async () => {
	const h = harness();
	h.reads.now();
	h.reads.now();
	await h.answer(1);
	mock.timers.tick(LIVE_READ_MS * 2);
	h.reads.changed();
	assert.equal(h.started(), 2, 'read 2 is still out, so the change waits');
	await h.answer(2);
	mock.timers.tick(0);
	assert.equal(h.started(), 3);
});

test('now() clears a pending trailing read and a waiting change', async () => {
	const h = harness();
	h.reads.now();
	await h.answer(1);
	h.reads.changed();
	h.reads.now();
	await h.answer(2);
	mock.timers.tick(LIVE_READ_MS * 3);
	assert.equal(h.started(), 2);
});

test('changes inside the interval never push the trailing read back', async () => {
	const h = harness();
	h.reads.now();
	await h.answer(1);
	for (let i = 0; i < 9; i++) {
		mock.timers.tick(100);
		h.reads.changed();
	}
	assert.equal(h.started(), 1);
	mock.timers.tick(100);
	assert.equal(h.started(), 2, 'read when the first interval is up');
});
