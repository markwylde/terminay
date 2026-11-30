import assert from 'node:assert/strict';
import test from 'node:test';
import { serialRead } from './serialReads.ts';

test('reads for one owner run one at a time, through failures and aborts', async () => {
	const owner = {};
	let running = 0;
	let most = 0;
	const read = async (value: number) => {
		most = Math.max(most, ++running);
		await new Promise((resolve) => setTimeout(resolve, 5));
		running--;
		if (value === 2) throw new Error('failed');
		return value;
	};
	const aborted = new AbortController();
	const results = [1, 2, 3].map((n) => serialRead(owner, () => read(n)));
	const dropped = serialRead(owner, () => read(4), aborted.signal);
	const last = serialRead(owner, () => read(5));
	aborted.abort();
	assert.deepEqual(
		(await Promise.allSettled([...results, dropped, last])).map(
			(r) => r.status,
		),
		['fulfilled', 'rejected', 'fulfilled', 'rejected', 'fulfilled'],
	);
	assert.equal(most, 1);
});

test('different owners do not wait for each other', async () => {
	void serialRead({}, () => new Promise(() => {}));
	assert.equal(await serialRead({}, async () => 'read'), 'read');
});
