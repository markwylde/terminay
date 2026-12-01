import assert from 'node:assert/strict';
import test from 'node:test';
import { staleNotice } from './staleContent.ts';

const NOON = Date.UTC(2026, 11, 1, 12, 4);

test('a stale notice names the content, when it was loaded, and why it is stale', () => {
	assert.deepEqual(
		staleNotice({
			what: 'pull requests',
			loadedAt: NOON,
			now: NOON + 5 * 60_000,
			reason: 'forge.example did not answer',
			timeZone: 'UTC',
		}),
		{
			title: 'These pull requests may be out of date',
			detail: 'Last loaded at 12:04. forge.example did not answer.',
		},
	);
});

test('a stale notice without a reason says only when the content is from', () => {
	assert.equal(
		staleNotice({ what: 'bots', loadedAt: NOON, now: NOON, timeZone: 'UTC' }).detail,
		'Last loaded at 12:04.',
	);
});

test('a reason that already ends its sentence is not given a second full stop', () => {
	assert.equal(
		staleNotice({ what: 'bots', loadedAt: NOON, now: NOON, reason: 'The server is busy.', timeZone: 'UTC' }).detail,
		'Last loaded at 12:04. The server is busy.',
	);
});

test('a load time a little ahead of this device is not written as the future', () => {
	assert.equal(
		staleNotice({ what: 'runs', loadedAt: NOON + 30_000, now: NOON, timeZone: 'UTC' }).detail,
		'Last loaded at 12:04.',
	);
});

test('a load from days ago says how long ago, in the past form', () => {
	assert.equal(
		staleNotice({ what: 'bots', loadedAt: NOON, now: NOON + 3 * 24 * 60 * 60_000, timeZone: 'UTC' }).detail,
		'Last loaded 3d ago.',
	);
});
