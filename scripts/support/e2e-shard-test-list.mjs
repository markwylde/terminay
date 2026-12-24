import { SHARD_WORKERS, shardWorkerPolicy } from './e2e-worker-policy.mjs';

// Deals the E2E suite out to shards.
//
// Playwright's own `--shard` cuts the ordered test list into contiguous
// slices. Slow tests sit together in a few spec files, so some slices carried
// three times the test time of others and the slowest set the length of the
// whole run. Recorded durations let the longest independent units go first;
// each is assigned by predicted completion time for its worker capacity.
//
// A spec whose tests share setup stays whole: one that starts something in
// `beforeAll`, or that declares itself one group. Splitting it would repeat
// the setup in every shard, or break tests that rely on running in order.

//
// A test without timing evidence falls back to ten seconds. `@heavy` counts
// for several: one that packages the application
// or waits for a real minute boundary takes as long as a handful of ordinary
// tests, and its shard should be dealt that many fewer.

const TITLE_SEPARATOR = ' › ';
/** How many ordinary tests a `@heavy` one stands for when shards are filled. */
export const HEAVY_TEST_WEIGHT = 6;

/** Conservative estimate for a new ordinary test, including app startup. */
export const DEFAULT_TEST_DURATION_MS = 10_000;

/** Unambiguous identity shared by the snapshot producer and shard planner. */
export function timingKey(test) {
	return JSON.stringify([test.file, ...test.titles]);
}

/** Every test in a `playwright test --list --reporter=json` report, in order. */
export function listedTests(report, durations) {
	const tests = [];
	const visit = (suite, titles) => {
		for (const spec of suite.specs ?? [])
			tests.push({
				file: spec.file,
				titles: [...titles, spec.title],
				// The JSON reporter writes tags without their `@`.
				weight: (spec.tags ?? []).some((tag) => tag.replace(/^@/u, '') === 'heavy')
					? HEAVY_TEST_WEIGHT
					: 1,
			});
		for (const child of suite.suites ?? [])
			visit(child, [...titles, child.title]);
	};
	// A file's own suite is titled with its path, which is not part of a
	// test's title path.
	for (const fileSuite of report.suites ?? []) visit(fileSuite, []);
	if (durations) {
		for (const test of tests) {
			const measured = durations[timingKey(test)];
			test.weight = Number.isFinite(measured) && measured > 0
				? measured
				: test.weight * DEFAULT_TEST_DURATION_MS;
		}
	}
	return tests;
}

/** Whether a spec's tests must stay in one shard. */
export function sharesSetup(source) {
	return (
		/\btest\.beforeAll\(/u.test(source) ||
		/\bdescribe\.serial\b/u.test(source) ||
		/describe\.configure\(\{\s*mode:\s*['"](?:default|serial)['"]/u.test(source)
	);
}

/**
 * The units dealt to shards, in suite order: a whole file when its tests share
 * setup, otherwise one test.
 */
export function shardUnits(tests, keepsTogether) {
	const units = [];
	const whole = new Map();
	for (const test of tests) {
		if (!keepsTogether(test.file)) {
			units.push({ line: describe(test), tests: [test] });
			continue;
		}
		let unit = whole.get(test.file);
		if (unit === undefined) {
			unit = { line: test.file, tests: [] };
			whole.set(test.file, unit);
			units.push(unit);
		}
		unit.tests.push(test);
	}
	return units;
}

/**
 * Deal units to `total` shards: each goes to the shard holding the least so
 * far, the earliest on a tie. Duration-backed plans place the longest units
 * first. Whole-file units count the sum of their test estimates; their tests
 * retain declaration order. Without estimates the original weighted deal remains.
 */
export function dealToShards(units, total, longestFirst = false) {
	if (!Number.isInteger(total) || total < 1) throw new Error('shard count must be a positive integer');
	const weight = (unit) => unit.tests.reduce((sum, test) => sum + (test.weight ?? 1), 0);
	// Stable ties retain declaration order; no machine-local timing enters the plan.
	if (longestFirst) units = [...units].sort((a, b) => weight(b) - weight(a));
	const shards = Array.from({ length: total }, () => ({ load: 0, units: [] }));
	for (const unit of units) {
		let target = shards[0];
		for (const shard of shards) if (shard.load < target.load) target = shard;
		target.units.push(unit);
		for (const test of unit.tests) target.load += test.weight ?? 1;
	}
	return shards.map((shard) => shard.units);
}

/**
 * Reserve native-mutating units in one single-worker container, then fill all
 * bins by predicted completion time instead of giving unequal capacities the
 * same amount of CPU work. Stable ties preserve declaration/shard order.
 */
export function dealToWorkerShards(units, total) {
	if (!Number.isInteger(total) || total < 1) throw new Error('shard count must be a positive integer');
	const weight = (unit) => unit.tests.reduce((sum, test) => sum + (test.weight ?? 1), 0);
	const exclusive = units.filter((unit) => shardWorkerPolicy([unit.line]).workers === 1);
	const regular = units.filter((unit) => shardWorkerPolicy([unit.line]).workers !== 1);
	const shards = Array.from({ length: total }, (_, index) => ({
		workers: index === 0 && exclusive.length ? 1 : SHARD_WORKERS, load: 0, units: [],
	}));
	for (const unit of exclusive) {
		shards[0].units.push(unit);
		shards[0].load += weight(unit);
	}
	for (const unit of [...regular].sort((a, b) => weight(b) - weight(a))) {
		let target = shards[0];
		const duration = weight(unit);
		for (const shard of shards) {
			if ((shard.load + duration) / shard.workers < (target.load + duration) / target.workers) target = shard;
		}
		target.units.push(unit);
		target.load += duration;
	}
	return shards.map((shard) => shard.units);
}

/**
 * The `--test-list` lines of every shard. Throws unless each listed test is
 * selected by exactly one shard under Playwright's own matching, so a title
 * this format cannot express fails the split rather than dropping a test.
 */
export function shardTestLists(report, keepsTogether, total, durations) {
	const tests = listedTests(report, durations);
	const units = shardUnits(tests, keepsTogether);
	const shards = durations ? dealToWorkerShards(units, total) : dealToShards(units, total);
	if (durations) {
		const wallTime = (units) => {
			const weights = units.map((unit) => unit.tests.reduce((sum, test) => sum + test.weight, 0));
			const workers = shardWorkerPolicy(units.map((unit) => unit.line)).workers;
			// Shared groups are indivisible, even when other groups run in parallel.
			return Math.max(0, ...weights, weights.reduce((sum, weight) => sum + weight, 0) / workers);
		};
		// Keep the reserved native bin first: packaging startup is exclusive and
		// cannot borrow another worker. Order the remaining bins by wall time.
		const exclusive = (units) => shardWorkerPolicy(units.map((unit) => unit.line)).workers === 1;
		shards.sort((a, b) => Number(exclusive(b)) - Number(exclusive(a)) || wallTime(b) - wallTime(a));
	}
	return exactlyOnce(tests, shards.map((units) => units.map((unit) => unit.line)));
}

/** The two containers a pull request's one E2E job runs side by side: tests
 * that rebuild shared native modules, and all the others. */
export const SUITE_PARTS = ['suite', 'exclusive'];

/** The `--test-list` lines of each part, which together are the whole suite. */
export function suitePartLists(report) {
	const tests = listedTests(report);
	// Native packaging is a file-level boundary. A file selector covers all
	// titles and projects in it without splitting setup or parsing title text.
	const lines = [...new Set(tests.map((test) => test.file))];
	const exclusive = (line) => shardWorkerPolicy([line]).workers === 1;
	const [suite, alone] = exactlyOnce(tests, [
		lines.filter((line) => !exclusive(line)),
		lines.filter(exclusive),
	]);
	return { suite, exclusive: alone };
}

function exactlyOnce(tests, lists) {
	for (const test of tests) {
		const selectedBy = lists.filter((lines) =>
			lines.some((line) => selects(line, test)),
		).length;
		if (selectedBy !== 1) {
			throw new Error(
				`${describe(test)} would run in ${selectedBy} lists, not exactly one`,
			);
		}
	}
	return lists;
}

function describe(test) {
	return [test.file, ...test.titles].join(TITLE_SEPARATOR);
}

/** Playwright's test-list matching: the file, then a prefix of the title path. */
function selects(line, test) {
	const delimiter = line.includes('›') ? '›' : '>';
	const [file, ...titles] = line.split(delimiter).map((token) => token.trim());
	return (
		file === test.file &&
		titles.length <= test.titles.length &&
		titles.every((title, index) => title === test.titles[index])
	);
}
