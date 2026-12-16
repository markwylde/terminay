import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { criticalPath, formatReport, workflowJobs } from './ci-critical-path.mjs';

const WORKFLOW = `on: pull_request
jobs:
  changes:
    name: Detect changes
    runs-on: ubuntu-latest
  image:
    name: Build image
    needs: changes
  e2e:
    name: E2E (\${{ matrix.shard }}/3)
    needs: [changes, image]
  lint:
    name: Lint
    needs:
      - changes
    steps:
      - run: true
  critical-path:
    name: Critical path
    needs: [changes, image, e2e, lint]
`;

const job = (name, start, end) => ({
	name,
	started_at: new Date(Date.UTC(2026, 0, 1, 0, 0, start)).toISOString(),
	completed_at: new Date(Date.UTC(2026, 0, 1, 0, 0, end)).toISOString(),
});

// @covers pull-request-ci: CI reports its critical path
test('reads each job, its name pattern and what it needs, in every needs shape', () => {
	assert.deepEqual(workflowJobs(WORKFLOW), [
		{ key: 'changes', name: 'Detect changes', needs: [] },
		{ key: 'image', name: 'Build image', needs: ['changes'] },
		{ key: 'e2e', name: 'E2E (${{ matrix.shard }}/3)', needs: ['changes', 'image'] },
		{ key: 'lint', name: 'Lint', needs: ['changes'] },
		{ key: 'critical-path', name: 'Critical path', needs: ['changes', 'image', 'e2e', 'lint'] },
	]);
});

// @covers pull-request-ci: CI reports its critical path
test('the path is the longest chain of execution, a matrix counting as its slowest instance, queueing left out', () => {
	const jobs = [
		job('Detect changes', 0, 10),
		// Queued for 500s before it started: none of that counts.
		job('Build image', 510, 600),
		job('E2E (1/3)', 600, 700),
		job('E2E (2/3)', 600, 820),
		job('E2E (3/3)', 600, 650),
		job('Lint', 10, 200),
		job('Critical path', 820, 830),
	];
	const path = criticalPath(workflowJobs(WORKFLOW), jobs, { exclude: ['critical-path'] });
	assert.equal(path.seconds, 10 + 90 + 220);
	assert.deepEqual(path.chain.map((step) => step.job), ['Detect changes', 'Build image', 'E2E (2/3)']);
});

// @covers pull-request-ci: CI reports its critical path
test('reaching the budget warns, and never fails', () => {
	const under = formatReport({ seconds: 299, chain: [{ job: 'A', seconds: 299 }] });
	assert.doesNotMatch(under, /::warning::/u);
	const over = formatReport({ seconds: 300, chain: [{ job: 'A', seconds: 100 }, { job: 'B', seconds: 200 }] });
	assert.match(over, /::warning::The critical path took 300s, over the 300s budget: A -> B/u);
});

// @covers pull-request-ci: CI reports its critical path
test('ci.yml has a critical-path report that needs every other job', () => {
	const text = readFileSync(new URL('../.gitea/workflows/ci.yml', import.meta.url), 'utf8');
	const jobs = workflowJobs(text);
	const report = jobs.find((entry) => entry.key === 'critical-path');
	assert.ok(report, 'ci.yml has a critical-path job');
	assert.deepEqual(
		[...report.needs].sort(),
		jobs.map((entry) => entry.key).filter((key) => key !== 'critical-path').sort(),
	);
	const block = text.slice(text.indexOf('\n  critical-path:'));
	assert.match(block, /node scripts\/ci-critical-path\.mjs/u);
});
