// Prints the slowest tests from a Playwright JSON report into the job log.
// Reporting never affects the shard's result: a missing or unreadable report
// prints a note and exits 0.
import { readFile } from "node:fs/promises";

/** Flatten a Playwright JSON report into one row per test attempt set. */
export function collectTestTimings(report) {
	const rows = [];
	// `keyTitles` leaves out the file's own suite, as the shard planner's
	// timing key does.
	const visit = (suite, titles, keyTitles) => {
		const path = suite.title ? [...titles, suite.title] : titles;
		for (const spec of suite.specs ?? []) {
			for (const test of spec.tests ?? []) {
				const results = test.results ?? [];
				const duration = results.reduce((total, result) => total + (result.duration ?? 0), 0);
				rows.push({
					key: JSON.stringify([spec.file, ...keyTitles, spec.title]),
					title: [...path, spec.title].filter(Boolean).join(" › "),
					file: spec.file,
					line: spec.line,
					duration,
					attempts: results.length,
					status: results.at(-1)?.status ?? "skipped",
				});
			}
		}
		for (const child of suite.suites ?? []) visit(child, path, [...keyTitles, child.title]);
	};
	for (const suite of report.suites ?? []) visit(suite, [], []);
	return rows;
}

export function formatSlowestTests(rows, limit = 15) {
	const sorted = [...rows].sort((a, b) => b.duration - a.duration);
	const total = rows.reduce((sum, row) => sum + row.duration, 0);
	const lines = [
		`Slowest ${Math.min(limit, sorted.length)} of ${rows.length} tests (${(total / 1000).toFixed(1)}s of test time):`,
	];
	for (const row of sorted.slice(0, limit)) {
		const retried = row.attempts > 1 ? ` (${row.attempts} attempts, ${row.status})` : "";
		lines.push(`  ${(row.duration / 1000).toFixed(1).padStart(6)}s  ${row.title}${retried}`);
	}
	return lines.join("\n");
}

/**
 * One machine-readable line per test run, which the duration snapshot is
 * refreshed from (scripts/update-e2e-duration-snapshot.mjs --timing-lines).
 */
export function formatTimingLines(rows) {
	return rows
		.filter((row) => row.attempts === 1)
		.map((row) => `E2E_TIMING ${JSON.stringify({ key: row.key, ms: Math.round(row.duration), status: row.status })}`)
		.join("\n");
}

/**
 * Lists every test that failed in any attempt or repetition, with how many of
 * its runs failed, so a repeated run names each flaky test once.
 */
export function formatFailedTests(rows) {
	const runs = new Map();
	for (const row of rows) {
		const key = `${row.file}:${row.line} › ${row.title}`;
		const entry = runs.get(key) ?? { runs: 0, failed: 0 };
		entry.runs += 1;
		if (row.status !== "passed" && row.status !== "skipped") entry.failed += 1;
		runs.set(key, entry);
	}
	const failed = [...runs].filter(([, entry]) => entry.failed > 0);
	if (failed.length === 0) return "";
	return [
		`Failed tests (${failed.length}):`,
		...failed.map(([title, entry]) => `  ${entry.failed} of ${entry.runs} runs failed  ${title}`),
	].join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const file = process.argv[2] ?? "test-results/e2e-timings.json";
	try {
		const report = JSON.parse(await readFile(file, "utf8"));
		const rows = collectTestTimings(report);
		process.stdout.write(`${formatSlowestTests(rows)}\n`);
		const lines = formatTimingLines(rows);
		if (lines) process.stdout.write(`${lines}\n`);
		const failed = formatFailedTests(rows);
		if (failed) process.stdout.write(`${failed}\n`);
	} catch (error) {
		process.stdout.write(`No E2E timing report at ${file}: ${error.message}\n`);
	}
}
