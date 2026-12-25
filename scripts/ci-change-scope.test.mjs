import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
	classifyChangedPaths,
	decideChangeScope,
	combineStatuses,
	giteaStatusReader,
	repositoryGit,
	addedActiveChanges,
} from './ci-change-scope.mjs';

function repository(t) {
	const dir = mkdtempSync(join(tmpdir(), 'ci-change-scope-'));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const git = (...args) => execFileSync('git', args, {
		cwd: dir,
		encoding: 'utf8',
		env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' },
	}).trim();
	git('init', '-q', '-b', 'main');
	const commit = (files, message) => {
		for (const [path, text] of Object.entries(files)) {
			mkdirSync(dirname(join(dir, path)), { recursive: true });
			writeFileSync(join(dir, path), text);
		}
		git('add', '-A');
		git('commit', '-q', '-m', message);
		return git('rev-parse', 'HEAD');
	};
	return { dir, git, commit, ops: repositoryGit(dir) };
}

const green = async () => ({ state: 'success', total: 3 });

// @covers pull-request-ci: CI decides whether a change touches code
test('mixed, empty and docs-only path lists', () => {
	assert.deepEqual(classifyChangedPaths([]).code, true);
	assert.equal(classifyChangedPaths(['docs/a.md', 'openspec/specs/x/spec.md', 'README.md']).code, false);
	const mixed = classifyChangedPaths(['docs/a.md', 'src/App.tsx']);
	assert.equal(mixed.code, true);
	assert.match(mixed.reason, /src\/App\.tsx/u);
	assert.match(classifyChangedPaths(Array.from({ length: 7 }, (_, i) => `src/${i}.ts`)).reason, /and 2 more/u);
});

test('added active changes are new directories only, never archived or edited ones', () => {
	const entry = (status, path) => ({ status, path });
	assert.deepEqual(addedActiveChanges([
		entry('A', 'openspec/changes/b-change/tasks.md'),
		entry('A', 'openspec/changes/a-change/specs/x/spec.md'),
		entry('A', 'openspec/changes/b-change/design.md'),
		entry('M', 'openspec/changes/stale-change/tasks.md'),
		entry('A', 'openspec/changes/stale-change/notes.md'),
		entry('A', 'openspec/changes/archive/2026-01-01-old/tasks.md'),
		entry('A', 'openspec/specs/x/spec.md'),
		entry('A', 'src/openspec/changes/fake/x.md'),
	]), ['a-change', 'b-change']);
});

test('runbooks that tests assert on count as code', () => {
	assert.equal(classifyChangedPaths(['docs/operations/standalone-server.md']).code, true);
	assert.equal(classifyChangedPaths(['docs/security/release-integrity.md']).code, true);
	assert.equal(classifyChangedPaths(['docs/product-overview.md']).code, false);
});

test('a pull request is compared from its merge base, so later base commits do not count', async (t) => {
	const repo = repository(t);
	repo.commit({ 'src/a.ts': '1', 'docs/a.md': '1' }, 'root');
	repo.git('checkout', '-q', '-b', 'feature');
	repo.commit({ 'openspec/changes/new-thing/proposal.md': 'x', 'docs/a.md': '2' }, 'docs');
	const head = repo.git('rev-parse', 'HEAD');
	repo.git('checkout', '-q', 'main');
	const base = repo.commit({ 'src/a.ts': '2' }, 'code lands on main after the branch point');

	const docsOnly = await decideChangeScope({ event: 'pull_request', baseSha: base, headSha: head, git: repo.ops, fetchStatus: green });
	assert.equal(docsOnly.code, false, docsOnly.reason);
	assert.deepEqual(docsOnly.openspecChanges, ['new-thing']);

	repo.git('checkout', '-q', 'feature');
	repo.commit({ 'openspec/changes/new-thing/tasks.md': 'x' }, 'more of the new change');
	const extended = await decideChangeScope({ event: 'pull_request', baseSha: base, headSha: repo.git('rev-parse', 'HEAD'), git: repo.ops, fetchStatus: green });
	assert.deepEqual(extended.openspecChanges, ['new-thing']);
	repo.git('checkout', '-q', 'main');

	repo.git('checkout', '-q', 'feature');
	const codeHead = repo.commit({ 'scripts/x.mjs': 'x' }, 'code');
	const code = await decideChangeScope({ event: 'pull_request', baseSha: base, headSha: codeHead, git: repo.ops, fetchStatus: green });
	assert.equal(code.code, true);
	assert.match(code.reason, /scripts\/x\.mjs/u);
});

test('a rename out of a code path counts as code', async (t) => {
	const repo = repository(t);
	const base = repo.commit({ 'src/notes.md': 'x', 'docs/index.md': 'x' }, 'root');
	repo.git('mv', 'src/notes.md', 'docs/notes.md');
	repo.git('commit', '-q', '-m', 'move');
	const head = repo.git('rev-parse', 'HEAD');
	const decision = await decideChangeScope({ event: 'pull_request', baseSha: base, headSha: head, git: repo.ops, fetchStatus: green });
	assert.equal(decision.code, true, decision.reason);
});

test('a pull request whose base is not in the clone counts as code', async (t) => {
	const repo = repository(t);
	const head = repo.commit({ 'docs/a.md': '1' }, 'root');
	const decision = await decideChangeScope({ event: 'pull_request', baseSha: 'f'.repeat(40), headSha: head, git: repo.ops, fetchStatus: green });
	assert.equal(decision.code, true);
	assert.match(decision.reason, /could not be computed/u);
});

test('a push compares with the commit before it, and skips only after a green commit', async (t) => {
	const repo = repository(t);
	const before = repo.commit({ 'src/a.ts': '1' }, 'code');
	const head = repo.commit({ 'openspec/specs/x/spec.md': 'x', 'AGENTS.md': 'x' }, 'docs');
	const push = (fetchStatus) => decideChangeScope({ event: 'push', beforeSha: before, headSha: head, git: repo.ops, fetchStatus });

	const asked = [];
	const skipped = await push(async (sha) => { asked.push(sha); return { state: 'success', total: 30 }; });
	assert.equal(skipped.code, false, skipped.reason);
	assert.deepEqual(asked, [before]);

	for (const state of ['pending', 'failure', 'error', 'unknown']) {
		const decision = await push(async () => ({ state, total: 30 }));
		assert.equal(decision.code, true, state);
		assert.match(decision.reason, new RegExp(state, 'u'));
	}
	const unreadable = await push(async () => { throw new Error('HTTP 403'); });
	assert.equal(unreadable.code, true);
	assert.match(unreadable.reason, /HTTP 403/u);
});

// @covers pull-request-ci: A docs-only push to main follows a verified commit
test('a push looks past commits CI never ran for to the last verified one', async (t) => {
	const repo = repository(t);
	const verified = repo.commit({ 'src/a.ts': '1' }, 'verified code');
	const widget = repo.commit({ 'docs/spec-progress.svg': '<svg/>', 'README.md': 'x' }, 'widget, no CI run');
	const head = repo.commit({ 'openspec/specs/x/spec.md': 'x' }, 'docs');
	const statuses = new Map([[verified, { state: 'success', total: 30 }], [widget, { state: 'pending', total: 0 }]]);
	const asked = [];
	const decision = await decideChangeScope({
		event: 'push', beforeSha: widget, headSha: head, git: repo.ops,
		fetchStatus: async (sha) => { asked.push(sha); return statuses.get(sha); },
	});
	assert.equal(decision.code, false, decision.reason);
	assert.deepEqual(asked, [widget, verified]);
	assert.match(decision.reason, new RegExp(`green commit ${verified}`, 'u'));
});

// @covers pull-request-ci: A docs-only push to main follows a verified commit
test('an unverified code commit behind status-less commits makes the push code', async (t) => {
	const repo = repository(t);
	const green0 = repo.commit({ 'src/a.ts': '0' }, 'green');
	const cancelledCode = repo.commit({ 'src/a.ts': '1' }, 'code whose run was cancelled');
	const widget = repo.commit({ 'docs/spec-progress.svg': '<svg/>' }, 'widget');
	const head = repo.commit({ 'docs/a.md': 'x' }, 'docs');
	const statuses = new Map([
		[green0, { state: 'success', total: 30 }],
		[cancelledCode, { state: 'failure', total: 30 }],
		[widget, { state: 'pending', total: 0 }],
	]);
	const decision = await decideChangeScope({ event: 'push', beforeSha: widget, headSha: head, git: repo.ops, fetchStatus: async (sha) => statuses.get(sha) });
	assert.equal(decision.code, true);
	assert.match(decision.reason, /failure/u);

	// Even when a status-less commit hides code, the diff from the green commit catches it.
	const statuses2 = new Map([[green0, { state: 'success', total: 30 }]]);
	const hidden = await decideChangeScope({
		event: 'push', beforeSha: widget, headSha: head, git: repo.ops,
		fetchStatus: async (sha) => statuses2.get(sha) ?? { state: 'pending', total: 0 },
	});
	assert.equal(hidden.code, true);
	assert.match(hidden.reason, /src\/a\.ts/u);
});

test('a push with no verified commit in reach counts as code', async (t) => {
	const repo = repository(t);
	const before = repo.commit({ 'docs/a.md': '1' }, 'one');
	const head = repo.commit({ 'docs/a.md': '2' }, 'two');
	const decision = await decideChangeScope({ event: 'push', beforeSha: before, headSha: head, git: repo.ops, fetchStatus: async () => ({ state: 'pending', total: 0 }) });
	assert.equal(decision.code, true);
	assert.match(decision.reason, /no commit in the last/u);
});

test('a code push runs everything without asking for a status', async (t) => {
	const repo = repository(t);
	const before = repo.commit({ 'docs/a.md': '1' }, 'docs');
	const head = repo.commit({ 'package.json': '{}' }, 'code');
	const decision = await decideChangeScope({
		event: 'push', beforeSha: before, headSha: head, git: repo.ops,
		fetchStatus: async () => assert.fail('a code push needs no status'),
	});
	assert.equal(decision.code, true);
});

test('a new branch, a force push and an unknown event count as code', async (t) => {
	const repo = repository(t);
	const first = repo.commit({ 'docs/a.md': '1' }, 'one');
	repo.git('checkout', '-q', '-b', 'other');
	const sibling = repo.commit({ 'docs/b.md': '1' }, 'sibling');
	repo.git('checkout', '-q', 'main');
	const head = repo.commit({ 'docs/c.md': '1' }, 'two');
	assert.ok(first && sibling);

	const zero = await decideChangeScope({ event: 'push', beforeSha: '0'.repeat(40), headSha: head, git: repo.ops, fetchStatus: green });
	assert.equal(zero.code, true);
	assert.match(zero.reason, /new branch/u);

	const forced = await decideChangeScope({ event: 'push', beforeSha: sibling, headSha: head, git: repo.ops, fetchStatus: green });
	assert.equal(forced.code, true);
	assert.match(forced.reason, /force push/u);

	for (const event of ['workflow_dispatch', undefined, '']) {
		const decision = await decideChangeScope({ event, baseSha: first, headSha: head, git: repo.ops, fetchStatus: green });
		assert.equal(decision.code, true, String(event));
	}
	const missing = await decideChangeScope({ event: 'pull_request', baseSha: '', headSha: head, git: repo.ops, fetchStatus: green });
	assert.equal(missing.code, true);
});

// @covers pull-request-ci: CI decides whether a change touches code
test('an empty change counts as code', async (t) => {
	const repo = repository(t);
	const head = repo.commit({ 'docs/a.md': '1' }, 'one');
	const decision = await decideChangeScope({ event: 'pull_request', baseSha: head, headSha: head, git: repo.ops, fetchStatus: green });
	assert.equal(decision.code, true);
	assert.match(decision.reason, /no changed paths/u);
});

test('the status reader reads every page and combines the statuses itself', async () => {
	// Gitea's own combined state covers only the first page, so a failure on
	// page two must still count.
	const contexts = Array.from({ length: 52 }, (_, index) => ({ context: `job ${index}`, status: index === 51 ? 'failure' : 'skipped' }));
	const calls = [];
	const read = giteaStatusReader({
		serverUrl: 'https://git.example.invalid/',
		repository: 'owner/repo',
		token: 'secret',
		fetchImpl: async (url, init) => {
			calls.push({ url, authorization: init.headers.authorization });
			const page = Number(new URL(url).searchParams.get('page'));
			return { ok: true, json: async () => ({ state: 'success', total_count: 50, statuses: contexts.slice((page - 1) * 50, page * 50) }) };
		},
	});
	assert.deepEqual(await read('abc1234'), { state: 'failure', total: 52 });
	assert.deepEqual(calls, [1, 2].map((page) => ({
		url: `https://git.example.invalid/api/v1/repos/owner/repo/commits/abc1234/status?limit=50&page=${page}`,
		authorization: 'token secret',
	})));

	const failing = giteaStatusReader({ serverUrl: 'https://x.invalid', repository: 'o/r', fetchImpl: async () => ({ ok: false, status: 404 }) });
	await assert.rejects(failing('abc1234'), /HTTP 404/u);
	const malformed = giteaStatusReader({ serverUrl: 'https://x.invalid', repository: 'o/r', fetchImpl: async () => ({ ok: true, json: async () => ({ state: 'success' }) }) });
	await assert.rejects(malformed('abc1234'), /no statuses/u);
	// Gitea answers `statuses: null` for a commit CI never ran on (the
	// spec-progress widget commit): that is zero statuses, not an error.
	const unverified = giteaStatusReader({ serverUrl: 'https://x.invalid', repository: 'o/r', fetchImpl: async () => ({ ok: true, json: async () => ({ state: 'pending', total_count: 0, statuses: null }) }) });
	assert.deepEqual(await unverified('abc1234'), { state: 'pending', total: 0 });
	await assert.rejects(giteaStatusReader({ serverUrl: '', repository: 'o/r' })('abc1234'), /unknown/u);
});

test('statuses combine to success only when every check passed or was skipped', () => {
	const of = (...states) => combineStatuses(states.map((status) => ({ status })));
	assert.equal(of('success', 'skipped'), 'success');
	assert.equal(of('success', 'pending'), 'pending');
	assert.equal(of('success', 'warning'), 'pending');
	assert.equal(of('skipped', 'error'), 'failure');
	assert.equal(of('pending', 'failure'), 'failure');
	assert.equal(of(), 'pending');
});

test('the command writes its decision to the step outputs, and says code when it cannot tell', (t) => {
	const repo = repository(t);
	const base = repo.commit({ 'src/a.ts': '1' }, 'root');
	const head = repo.commit({ 'openspec/changes/live/proposal.md': 'x', 'openspec/changes/gone/proposal.md': 'x' }, 'docs');
	repo.git('rm', '-q', '-r', 'openspec/changes/gone');
	const output = join(repo.dir, 'github-output');
	writeFileSync(output, '');
	const script = fileURLToPath(new URL('./ci-change-scope.mjs', import.meta.url));
	const run = (env) => execFileSync(process.execPath, [script], {
		cwd: repo.dir,
		encoding: 'utf8',
		env: { PATH: process.env.PATH, GITHUB_OUTPUT: output, ...env },
	});

	const log = run({ CI_EVENT_NAME: 'pull_request', CI_BASE_SHA: base, CI_HEAD_SHA: head });
	assert.match(log, /^code=false: /mu);
	assert.equal(readFileSync(output, 'utf8'), 'code=false\nopenspec-changes=live\n');

	writeFileSync(output, '');
	run({ CI_EVENT_NAME: 'push', CI_BEFORE_SHA: '', CI_HEAD_SHA: head });
	assert.equal(readFileSync(output, 'utf8'), 'code=true\nopenspec-changes=\n');
});
