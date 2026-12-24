#!/usr/bin/env node
// Runs the Playwright suite under Xvfb, as the E2E container's entrypoint does.
//
// A `--shard=K/N` argument is replaced by a list of the tests dealt to shard K
// (see e2e-shard-test-list.mjs). Every shard computes the same deal from the
// same image, so the lists are disjoint and cover the suite. If the deal
// cannot be computed, the argument is passed through and Playwright shards the
// suite itself: slower, never incomplete.
//
// `--part=suite` and `--part=exclusive` are the two halves of a run that is not
// sharded: everything that may run side by side, with TERMINAY_E2E_WORKERS
// workers, and what must have its container to itself.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, freemem, loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';
import { sharesSetup, SUITE_PARTS, shardTestLists, suitePartLists } from './e2e-shard-test-list.mjs';
import { SHARD_WORKERS, shardWorkerPolicy } from './e2e-worker-policy.mjs';

const args = process.argv.slice(2);
let isolateWorkerDisplays = false;

// How loaded the shared runner host was, beside the times it explains.
const hostLoad = () =>
	`${availableParallelism()} CPUs, load ${loadavg()[0].toFixed(1)}, ${(freemem() / 2 ** 30).toFixed(1)} GiB available`;
console.log(`E2E host before: ${hostLoad()}`);
process.once('exit', () => console.log(`E2E host after: ${hostLoad()}`));

// Load counts waiting as well as work. The kernel's pressure totals say what
// was waited for, and steal is time the machine under this one took back.
const read = (path) => {
	try {
		return readFileSync(path, 'utf8');
	} catch {
		return ''; // Not Linux, or not measured by this kernel.
	}
};
const weight = read('/sys/fs/cgroup/cpu.weight').trim();
if (weight) console.log('E2E CPU weight (cgroup v2):', weight);
const waited = () => ({
	at: Date.now(),
	...Object.fromEntries(
		['cpu', 'io', 'memory'].map((resource) => [
			resource,
			Number(/^some .*total=(\d+)/mu.exec(read(`/proc/pressure/${resource}`))?.[1] ?? Number.NaN),
		]),
	),
	ticks: (/^cpu +(.*)$/mu.exec(read('/proc/stat'))?.[1] ?? '').split(' ').map(Number),
	own: Number(/^usage_usec (\d+)/mu.exec(read('/sys/fs/cgroup/cpu.stat'))?.[1] ?? Number.NaN) / 1e6,
});
const began = waited();
process.once('exit', () => {
	const ended = waited();
	const stalled = ['cpu', 'io', 'memory'].map(
		(resource) => `${resource} ${((ended[resource] - began[resource]) / (ended.at - began.at) / 10).toFixed(0)}%`,
	);
	// user nice system idle iowait irq softirq steal
	const ticks = ended.ticks.slice(0, 8).map((value, index) => value - began.ticks[index]);
	const total = ticks.reduce((sum, value) => sum + value, 0);
	const share = (index) => `${((100 * ticks[index]) / total).toFixed(0)}%`;
	console.log(
		`E2E host waits: something stalled on ${stalled.join(', ')} of the time; CPU idle ${share(3)}, iowait ${share(4)}, steal ${share(7)}`,
	);
	// A tick is 10ms. What the host spent beyond this container is other jobs.
	const busy = (total - ticks[3] - ticks[4]) / 100;
	console.log(
		`E2E CPU: this container used ${(ended.own - began.own).toFixed(0)}s of the ${busy.toFixed(0)}s the host spent, of ${(total / 100).toFixed(0)}s it had`,
	);
});

/** The suite as Playwright lists it. The image holds the complete listing, made
 * from the same files; a filtered run lists for itself. */
function suiteListing(filters) {
	if (filters.length === 0 && existsSync('.e2e-listing.json'))
		return readFileSync('.e2e-listing.json', 'utf8');
	const listing = spawnSync(
		'npx',
		['playwright', 'test', '--list', '--reporter=json', ...filters],
		{ encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120_000 },
	);
	if (listing.status !== 0)
		throw new Error(`listing the suite failed:\n${listing.stderr}`);
	return listing.stdout;
}
/** The suite's report, and whether a spec's tests must stay together. */
function readSuite(filters) {
	const output = suiteListing(filters);
	const report = JSON.parse(output.slice(output.indexOf('{')));
	const sources = new Map();
	const keepsTogether = (file) => {
		if (!sources.has(file))
			sources.set(file, sharesSetup(readFileSync(join(report.config.rootDir, file), 'utf8')));
		return sources.get(file);
	};
	return { report, keepsTogether };
}

function writeTestList(lines) {
	const path = join(mkdtempSync(join(tmpdir(), 'terminay-e2e-list-')), 'tests.txt');
	writeFileSync(path, `${lines.join('\n')}\n`);
	return path;
}

const partAt = args.findIndex((arg) => arg.startsWith('--part='));
if (partAt !== -1) {
	const part = args[partAt].slice('--part='.length);
	if (!SUITE_PARTS.includes(part)) throw new Error(`no part ${part} of the suite`);
	// Never fall back here: the other half would not know what this one ran.
	const { report, keepsTogether } = readSuite([]);
	const lines = suitePartLists(report, keepsTogether)[part];
	const policy = shardWorkerPolicy(lines, Number(process.env.TERMINAY_E2E_WORKERS || SHARD_WORKERS));
	isolateWorkerDisplays = policy.workers > 1;
	args.splice(partAt, 1, `--test-list=${writeTestList(lines)}`, `--workers=${policy.workers}`);
	console.log(`Part ${part}: ${lines.length} entries, ${policy.workers} workers (${policy.reason})`);
}

const shardAt = args.findIndex((arg) => /^--shard=\d+\/\d+$/u.test(arg));

if (shardAt !== -1) {
	const [current, total] = args[shardAt].slice('--shard='.length).split('/').map(Number);
	const others = args.filter((_, index) => index !== shardAt);
	// Repetition applies to the run, not to the deal: every repeat of a test
	// stays in its test's shard.
	const listed = others.filter((arg) => !/^--repeat-each=\d+$/u.test(arg));
	try {
		if (current < 1 || current > total) throw new Error(`no shard ${current} of ${total}`);
		const { report, keepsTogether } = readSuite(listed);
		const snapshot = JSON.parse(readFileSync(new URL('./e2e-duration-snapshot.json', import.meta.url), 'utf8'));
		if (snapshot.version !== 1 || !snapshot.durations || typeof snapshot.durations !== 'object' || Array.isArray(snapshot.durations))
			throw new Error('invalid E2E duration snapshot');
		const lines = shardTestLists(report, keepsTogether, total, snapshot.durations)[current - 1];
		const listPath = writeTestList(lines);
		const workerAt = others.findIndex((arg) => /^--workers(?:=|$)/u.test(arg));
		const requested = workerAt === -1 ? SHARD_WORKERS : Number(others[workerAt] === '--workers' ? others[workerAt + 1] : others[workerAt].slice('--workers='.length));
		const policy = shardWorkerPolicy(lines, requested);
		isolateWorkerDisplays = policy.workers > 1;
		if (workerAt !== -1) others.splice(workerAt, others[workerAt] === '--workers' ? 2 : 1);
		args.splice(0, args.length, ...others, `--test-list=${listPath}`, `--workers=${policy.workers}`);
		process.stdout.write(`Shard workers: ${policy.workers} (${policy.reason})\n`);
		process.stdout.write(`Shard ${current} of ${total}: ${lines.length} entries dealt from the suite using recorded durations (${snapshot.source})\n`);
	} catch (error) {
		// A fallback may contain the native-packaging case. Keep its original
		// single-worker safety even when a caller requested parallel execution.
		const workerAt = args.findIndex((arg) => /^--workers(?:=|$)/u.test(arg));
		if (workerAt !== -1) args.splice(workerAt, args[workerAt] === '--workers' ? 2 : 1);
		args.push('--workers=1');
		process.stderr.write(
			`Could not deal the suite to shards; Playwright will shard it instead: ${error instanceof Error ? error.message : String(error)}\n`,
		);
	}
}

const child = spawn('xvfb-run', ['--auto-servernum', 'npx', 'playwright', 'test', ...args], {
	stdio: 'inherit',
	env: { ...process.env, TERMINAY_E2E_WORKER_DISPLAY: isolateWorkerDisplays ? '1' : '0' },
});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
	process.on(signal, () => child.kill(signal));
child.on('error', (error) => {
	process.stderr.write(`${error.message}\n`);
	process.exit(127);
});
child.on('close', (status, signal) => process.exit(status ?? (signal ? 1 : 0)));
