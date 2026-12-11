import assert from 'node:assert/strict';
import test from 'node:test';
import { workflowPullRequest } from './workflowPullRequestModel.ts';

/** What Home says beside a workflow about its folder's pull request (#1093). */

const URL = 'https://forge.test/acme/app/pulls/285';
const pr = (state: 'open' | 'draft' | 'merged' | 'closed', extra: { mergeable?: boolean } = {}) => ({
	number: 285,
	title: 'Login lockout',
	url: URL,
	state,
	...extra,
});
const checks = (failed: number, passed: number, pending: number, skipped = 0) => ({
	failed,
	passed,
	pending,
	skipped,
	total: failed + passed + pending + skipped,
});

test('an open pull request with failing checks', () => {
	const view = workflowPullRequest({ pullRequest: pr('open'), checks: checks(2, 12, 2) });
	assert.ok(view);
	assert.equal(view.chip, 'PR #285');
	assert.equal(view.state, undefined, 'open says no state');
	assert.equal(view.url, URL);
	assert.deepEqual(
		{ count: view.checks?.count, word: view.checks?.word, tone: view.checks?.tone },
		{ count: 2, word: 'failed', tone: 'failed' },
	);
	assert.equal(view.checks?.label, 'Checks: 2 failed, 12 passed, 2 pending');
	assert.equal(view.words, 'PR #285 · 2 failed');
	assert.equal(view.linkName, 'Pull request #285, open: Login lockout. Open in browser');
});

test('running checks', () => {
	const view = workflowPullRequest({ pullRequest: pr('open'), checks: checks(0, 9, 3) });
	assert.equal(view?.words, 'PR #285 · 3 running');
	assert.equal(view?.checks?.tone, 'pending');
});

test('draft, merged and closed say their state', () => {
	for (const state of ['draft', 'merged', 'closed'] as const) {
		const view = workflowPullRequest({ pullRequest: pr(state), checks: checks(0, 4, 0) });
		assert.equal(view?.state, state);
		assert.equal(view?.words, `PR #285 ${state} · 4 passed`);
		assert.match(view?.linkName ?? '', new RegExp(`#285, ${state}:`));
	}
});

test('skipped checks are counted in the label beside the rest', () => {
	const view = workflowPullRequest({ pullRequest: pr('open'), checks: checks(1, 5, 0, 2) });
	assert.equal(view?.checks?.label, 'Checks: 1 failed, 5 passed, 0 pending, 2 skipped');
});

test('a merge conflict is in the tooltip', () => {
	const view = workflowPullRequest({ pullRequest: pr('open', { mergeable: false }) });
	assert.equal(view?.tooltip, '#285 Login lockout\nopen\nHas merge conflicts');
	assert.equal(view?.words, 'PR #285');
});

test('checks without a pull request show nothing', () => {
	assert.equal(workflowPullRequest({ checks: checks(1, 2, 0) }), undefined);
});

test('all-skipped and zero-total checks show only the pull request', () => {
	assert.equal(workflowPullRequest({ pullRequest: pr('open'), checks: checks(0, 0, 0, 4) })?.checks, undefined);
	assert.equal(workflowPullRequest({ pullRequest: pr('open'), checks: checks(0, 0, 0) })?.words, 'PR #285');
});

test('no facts, no pull request', () => {
	assert.equal(workflowPullRequest(undefined), undefined);
	assert.equal(workflowPullRequest({}), undefined);
});
