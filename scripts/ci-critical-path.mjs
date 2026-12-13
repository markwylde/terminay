#!/usr/bin/env node
// Reports how long this pull-request run would take with a runner free for
// every job: the longest chain of `needs:` through ci.yml, summing each job's
// execution time. Time spent queued for a runner is left out; that is runner
// capacity, not the suite. It warns when the chain reaches the budget and
// never fails the run.
//
//   CI_TOKEN, GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID
//   node scripts/ci-critical-path.mjs [.gitea/workflows/ci.yml]
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const BUDGET_SECONDS = 300;
const PAGE_SIZE = 50;

/**
 * Each top-level job of a workflow: its key, its display-name pattern and
 * the keys it needs. Reads only the shapes ci.yml uses: `name:` and `needs:`
 * as a single key, a flow list or a block list, two spaces under the job.
 */
export function workflowJobs(text) {
	const jobs = new Map();
	const lines = text.split('\n');
	const start = lines.findIndex((line) => /^jobs:\s*$/u.test(line));
	if (start === -1) throw new Error('the workflow has no jobs');
	let current = null;
	let listing = false;
	for (const line of lines.slice(start + 1)) {
		if (/^\S/u.test(line)) break;
		const key = line.match(/^ {2}([\w-]+):\s*$/u);
		if (key) {
			current = { key: key[1], name: key[1], needs: [] };
			jobs.set(current.key, current);
			listing = false;
			continue;
		}
		if (!current) continue;
		const name = line.match(/^ {4}name:\s*(.+?)\s*$/u);
		if (name) {
			current.name = name[1].replace(/^(['"])(.*)\1$/u, '$2');
			listing = false;
			continue;
		}
		const needs = line.match(/^ {4}needs:\s*(.*?)\s*$/u);
		if (needs) {
			const value = needs[1];
			if (value.startsWith('[')) current.needs = value.slice(1, -1).split(',').map((item) => item.trim()).filter(Boolean);
			else if (value) current.needs = [value];
			listing = !value;
			continue;
		}
		const item = listing && line.match(/^ {6}-\s*([\w-]+)\s*$/u);
		if (item) {
			current.needs.push(item[1]);
			continue;
		}
		if (/^ {4}\S/u.test(line)) listing = false;
	}
	return [...jobs.values()];
}

/** Whether a run's job name is an instance of a workflow job's name. */
function matches(pattern, name) {
	const parts = pattern.split(/\$\{\{[^}]*\}\}/u).map((part) => part.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'));
	return new RegExp(`^${parts.join('.+?')}(?: \\(.*\\))?$`, 'u').test(name);
}

const seconds = (job) => {
	const start = Date.parse(job.started_at ?? '');
	const end = Date.parse(job.completed_at ?? '');
	return Number.isFinite(start) && Number.isFinite(end) && end >= start ? (end - start) / 1000 : 0;
};

/**
 * The longest chain of execution through the workflow's `needs:`. A matrix
 * job counts as its slowest instance. Jobs that did not run count as zero.
 */
export function criticalPath(workflow, runJobs, { exclude = [] } = {}) {
	const byKey = new Map();
	for (const job of workflow) {
		if (exclude.includes(job.key)) continue;
		const instances = runJobs.filter((run) => matches(job.name, run.name));
		const slowest = instances.reduce((best, run) => (seconds(run) > seconds(best ?? {}) ? run : best), null);
		byKey.set(job.key, { ...job, seconds: slowest ? seconds(slowest) : 0, slowest: slowest?.name ?? null });
	}
	const memo = new Map();
	const visit = (key, trail = []) => {
		if (trail.includes(key)) throw new Error(`needs: cycle through ${[...trail, key].join(' -> ')}`);
		if (memo.has(key)) return memo.get(key);
		const job = byKey.get(key);
		if (!job) return { seconds: 0, chain: [] };
		let before = { seconds: 0, chain: [] };
		for (const parent of job.needs) {
			const path = visit(parent, [...trail, key]);
			if (path.seconds > before.seconds) before = path;
		}
		const path = {
			seconds: before.seconds + job.seconds,
			chain: [...before.chain, { job: job.slowest ?? job.name, seconds: Math.round(job.seconds) }],
		};
		memo.set(key, path);
		return path;
	};
	let longest = { seconds: 0, chain: [] };
	for (const key of byKey.keys()) {
		const path = visit(key);
		if (path.seconds > longest.seconds) longest = path;
	}
	return { seconds: Math.round(longest.seconds), chain: longest.chain };
}

/** The report's lines; a `::warning::` line when the path reaches the budget. */
export function formatReport(path, budget = BUDGET_SECONDS) {
	const lines = [`Critical path with a free runner for every job: ${path.seconds}s (budget ${budget}s)`];
	for (const step of path.chain) lines.push(`  ${String(step.seconds).padStart(4)}s  ${step.job}`);
	if (path.seconds >= budget)
		lines.push(`::warning::The critical path took ${path.seconds}s, over the ${budget}s budget: ${path.chain.map((step) => step.job).join(' -> ')}`);
	return lines.join('\n');
}

async function runJobs({ serverUrl, repository, runId, token, fetchImpl = fetch }) {
	const base = `${serverUrl.replace(/\/+$/u, '')}/api/v1/repos/${repository}/actions/runs/${runId}/jobs`;
	const jobs = [];
	for (let page = 1; page <= 20; page += 1) {
		const response = await fetchImpl(`${base}?limit=${PAGE_SIZE}&page=${page}`, {
			headers: { accept: 'application/json', ...(token ? { authorization: `token ${token}` } : {}) },
			signal: AbortSignal.timeout(15_000),
		});
		if (!response.ok) throw new Error(`HTTP ${response.status} reading the run's jobs`);
		const batch = (await response.json())?.jobs ?? [];
		jobs.push(...batch);
		if (batch.length < PAGE_SIZE) return jobs;
	}
	throw new Error('more than 1000 jobs');
}

export async function main(args, env = process.env, out = process.stdout) {
	const workflow = workflowJobs(readFileSync(args[0] ?? '.gitea/workflows/ci.yml', 'utf8'));
	try {
		const jobs = await runJobs({
			serverUrl: env.GITHUB_SERVER_URL,
			repository: env.GITHUB_REPOSITORY,
			runId: env.GITHUB_RUN_ID,
			token: env.CI_TOKEN,
		});
		// The report waits on every other job, so it is never on their path.
		out.write(`${formatReport(criticalPath(workflow, jobs, { exclude: ['critical-path'] }))}\n`);
	} catch (error) {
		out.write(`::warning::The critical path could not be measured: ${error.message}\n`);
	}
	return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = await main(process.argv.slice(2));
