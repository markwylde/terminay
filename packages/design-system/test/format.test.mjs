import assert from 'node:assert/strict';
import test from 'node:test';
import {
	cutPath,
	formatAgo,
	formatClock,
	formatDate,
	formatDuration,
	formatFull,
	formatSize,
	formatWhen,
} from '../dist/format.js';

const now = Date.UTC(2026, 10, 30, 12);
const utc = { now, timeZone: 'UTC' };
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// @covers design-system: Sizes and times are written one way
test('sizes use 1,024-byte units, with one decimal below ten', () => {
	assert.deepEqual(
		[0, 512, 1023, 1024, 1434, 10 * 1024, 39_845_888, 1024 ** 3 * 2.5, 9.96 * 1024].map(formatSize),
		['0 B', '512 B', '1023 B', '1 KB', '1.4 KB', '10 KB', '38 MB', '2.5 GB', '10 KB'],
	);
	assert.equal(formatSize(-1), '');
	assert.equal(formatSize(Number.NaN), '');
});

// @covers design-system: Sizes and times are written one way
test('ages are now, minutes, hours, days, then a date', () => {
	const ago = (age) => formatAgo(now - age, utc);
	assert.deepEqual(
		[30_000, 4 * MINUTE, 59 * MINUTE, 13 * HOUR, 6 * DAY, 7 * DAY, 49 * DAY].map(ago),
		['now', '4m', '59m', '13h', '6d ago', '23 Nov', '12 Oct'],
	);
	assert.equal(ago(-20_000), 'now', 'a clock a little ahead is not the future');
	assert.equal(ago(400 * DAY), '26 Oct 2025', 'another year carries its year');
});

test('coming times name the day and the clock time', () => {
	const at = (ahead) => formatWhen(now + ahead, utc);
	assert.deepEqual([6 * HOUR, DAY - 3 * HOUR, 20 * HOUR + 8 * DAY], [6 * HOUR, 21 * HOUR, 212 * HOUR]);
	assert.equal(at(6 * HOUR), 'Today 18:00');
	assert.equal(at(21 * HOUR), 'Tue 09:00');
	assert.equal(at(20 * HOUR), 'Tue 08:00');
	assert.equal(at(20 * HOUR + 7 * DAY), '8 Dec 08:00');
	assert.equal(at(60 * DAY), '29 Jan 2027 12:00');
});

test('the day is counted in the reader\'s zone', () => {
	// 23:30 UTC is already tomorrow in Tokyo.
	const late = Date.UTC(2026, 10, 30, 23, 30);
	assert.equal(formatWhen(late, { now, timeZone: 'UTC' }), 'Today 23:30');
	assert.equal(formatWhen(late, { now, timeZone: 'Asia/Tokyo' }), 'Tue 08:30');
});

test('durations have at most two units', () => {
	assert.deepEqual(
		[0, 400, 42_000, 252_000, 4_800_000, 3_600_000, 183_600_000].map(formatDuration),
		['0s', '0s', '42s', '4m 12s', '1h 20m', '1h', '2d 3h'],
	);
});

test('dates and full times', () => {
	assert.equal(formatDate(now, utc), '30 Nov');
	assert.equal(formatDate(Date.UTC(2026, 8, 3), utc), '3 Sep');
	assert.match(formatFull(now, { timeZone: 'UTC' }), /^Mon,? 30 Nov 2026,? 12:00:00/);
});

test('a path is cut at its start', () => {
	assert.equal(cutPath('/var/lib/projects/terminay/src/App.tsx', 24), '…/terminay/src/App.tsx');
	assert.equal(cutPath('src/App.tsx', 24), 'src/App.tsx');
	assert.equal(cutPath('/a/very-long-file-name-that-cannot-fit.tsx', 10), '…/very-long-file-name-that-cannot-fit.tsx');
});

test('a clock time is 24-hour, in the zone asked for', () => {
	const at = Date.UTC(2026, 10, 30, 12, 4);
	assert.equal(formatClock(at, { timeZone: 'UTC' }), '12:04');
	assert.equal(formatClock(at, { timeZone: 'Asia/Tokyo' }), '21:04');
	assert.equal(formatClock(Number.NaN), '');
});
