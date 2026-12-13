import assert from 'node:assert/strict';
import test from 'node:test';
import { ScheduleEngine } from '../dist/index.js';

/**
 * Regression coverage for #764: catching up after a long outage must not run
 * an Intl call per missed occurrence. The schedule engine's cron paths used to
 * enumerate every missed occurrence with `nextOccurrence`, so a per-minute
 * schedule asleep for a day produced millions of `Intl.DateTimeFormat`
 * lookups and blocked the event loop for seconds.
 *
 * The tests count `Intl.DateTimeFormat.prototype.formatToParts` calls, which is
 * exactly the Intl work `nextOccurrence` performs, and require the catch-up cost
 * to stay bounded and not to scale with the number of missed occurrences.
 */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const at = Date.parse;

function fixedClock(now) {
	return {
		clock: {
			now: () => now,
			setTimeout: () => 0,
			clearTimeout: () => {},
		},
	};
}

function countingSource(initial) {
	let definitions = structuredClone(initial);
	const listeners = new Set();
	const missed = [];
	const due = [];
	const emit = () => {
		for (const listener of listeners) listener();
	};
	const update = (id, patch) => {
		definitions = definitions.map((definition) =>
			definition.id === id ? { ...definition, ...patch } : definition,
		);
	};
	return {
		missed,
		due,
		schedules: () => definitions,
		subscribe(listener) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		async markEvaluated(id, through) {
			update(id, { evaluatedThrough: through });
		},
		async recordMissed(id, count, latest) {
			missed.push({ id, count, latest });
		},
		async onDue(id, firedAt) {
			due.push({ id, firedAt });
		},
		async disableOnce(id) {
			update(id, { enabled: false });
			emit();
		},
	};
}

const perMinute = (evaluatedThrough) => ({
	id: 'per-minute',
	enabled: true,
	schedule: { kind: 'cron', cron: '* * * * *' },
	evaluatedThrough,
});

/** Count Intl.DateTimeFormat.formatToParts calls made while `operation` runs. */
async function countingIntl(operation) {
	let calls = 0;
	const original = Intl.DateTimeFormat.prototype.formatToParts;
	Intl.DateTimeFormat.prototype.formatToParts = function (...args) {
		calls += 1;
		return original.apply(this, args);
	};
	try {
		const result = await operation();
		return { calls, result };
	} finally {
		Intl.DateTimeFormat.prototype.formatToParts = original;
	}
}

// @covers automations: Missed schedules are skipped and reported
test('catching up a per-minute cron after a long outage stays bounded and does not scale with missed runs', async () => {
	const now = at('2026-12-01T00:00:00Z');

	async function catchUp(outageDays, withRecoverMissed) {
		const source = countingSource([perMinute(now - outageDays * DAY)]);
		if (withRecoverMissed)
			source.recoverMissed = async (id, _after, through) =>
				source.missed.push({ id, count: 1, latest: through });
		const { clock } = fixedClock(now);
		const engine = new ScheduleEngine({ clock, timeZone: 'UTC' });
		const { calls } = await countingIntl(() =>
			engine.registerSource('source', source),
		);
		engine.stop();
		return { calls, missed: source.missed };
	}

	// A source that handles its own recovery (bots) needs only existence, so
	// its catch-up is essentially free.
	const bot = await catchUp(1, true);
	assert.ok(bot.missed.length > 0, 'the missed occurrences were not reported');
	assert.ok(
		bot.calls < 50_000,
		`recoverMissed catch-up made ${bot.calls} Intl calls; it must not enumerate occurrences`,
	);

	// A source that records the count still has to bound its work.
	const short = await catchUp(1, false);
	const long = await catchUp(8, false);
	assert.equal(short.missed[0].latest, now);
	assert.equal(long.missed[0].latest, now);
	assert.ok(short.missed[0].count > 0 && short.missed[0].count <= 1_000_000);
	assert.ok(
		short.calls < 100_000,
		`a one-day catch-up made ${short.calls} Intl calls; it must be bounded`,
	);
	assert.ok(
		long.calls < short.calls * 2,
		`an eight-day catch-up made ${long.calls} Intl calls against ${short.calls} for one day; cost must not grow with the outage`,
	);
});

// @covers automations: Missed schedules are skipped and reported
test('the missed count is exact up to the cap and bounded above it', async () => {
	const now = at('2026-12-01T00:00:00Z');
	async function catchUp(minutes) {
		const source = countingSource([perMinute(now - minutes * MINUTE)]);
		const { clock } = fixedClock(now);
		const engine = new ScheduleEngine({ clock, timeZone: 'UTC' });
		await engine.registerSource('source', source);
		engine.stop();
		return source.missed[0];
	}
	assert.equal((await catchUp(999)).count, 999);
	const capped = await catchUp(1001);
	assert.equal(capped.count, 1000);
	assert.equal(capped.latest, now);
});

test('a late wake past a long outage records the bound, never the bound plus the fired occurrence', async () => {
	const start = at('2026-11-01T00:00:00Z');
	// 1100 hourly misses, woken half past the hour (so not on time): the fired
	// occurrence used to be added to a capped count and record 1001.
	const now = start + 1_101 * HOUR + 30 * MINUTE;
	let current = start;
	const source = countingSource([
		{
			id: 'hourly',
			enabled: true,
			schedule: { kind: 'cron', cron: '0 * * * *' },
			evaluatedThrough: start,
		},
	]);
	const engine = new ScheduleEngine({
		clock: {
			now: () => current,
			setTimeout: () => 0,
			clearTimeout: () => {},
		},
		timeZone: 'UTC',
	});
	await engine.registerSource('source', source);
	current = now;
	await engine.wake();
	engine.stop();
	assert.equal(source.due.length, 0);
	assert.equal(source.missed.length, 1);
	assert.equal(source.missed[0].count, 1_000);
	assert.equal(source.missed[0].latest, start + 1_101 * HOUR);
});

test('a source that recovers its own misses is asked only whether anything was missed, and still fires on time', async () => {
	const start = at('2026-12-01T00:00:00Z');
	const now = start + HOUR + 1_000;
	let current = start;
	const source = countingSource([perMinute(start)]);
	const recoveries = [];
	source.recoverMissed = async (id, after, through) =>
		recoveries.push({ id, after, through });
	const engine = new ScheduleEngine({
		clock: {
			now: () => current,
			setTimeout: () => 0,
			clearTimeout: () => {},
		},
		timeZone: 'UTC',
	});
	await engine.registerSource('source', source);
	current = now;
	await engine.wake();
	engine.stop();
	assert.deepEqual(source.due, [{ id: 'per-minute', firedAt: start + HOUR }]);
	assert.equal(source.missed.length, 0);
	assert.equal(recoveries.length, 1);
	assert.equal(recoveries[0].through, start + HOUR - MINUTE);
});

test('waking just after a long outage reports the latest occurrence without walking every missed one', async () => {
	const start = at('2026-12-01T00:00:00Z');
	const now = start + DAY + 1_000; // one second past a minute boundary
	let current = start;
	const source = countingSource([perMinute(start)]);
	const engine = new ScheduleEngine({
		clock: {
			now: () => current,
			setTimeout: () => 0,
			clearTimeout: () => {},
		},
		timeZone: 'UTC',
	});
	await engine.registerSource('source', source);

	current = now;
	const { calls } = await countingIntl(() => engine.wake());
	engine.stop();

	assert.deepEqual(source.due, [{ id: 'per-minute', firedAt: start + DAY }]);
	assert.equal(source.missed[0].latest, start + DAY - MINUTE);
	assert.ok(
		calls < 100_000,
		`waking after a day made ${calls} Intl calls; it must be bounded`,
	);
});
