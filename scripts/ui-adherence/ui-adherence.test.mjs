import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { CHECKS, compare, count } from './counts.mjs';
import { ask, BARRED_APP_TOOLS, buildPrompt, isUiFile, MARKER, publish, readChange, readRules, report, run, SCHEMA, settle } from './review.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));

function repository(t) {
	const directory = mkdtempSync(join(tmpdir(), 'ui-adherence-'));
	t.after(() => rmSync(directory, { recursive: true, force: true }));
	const git = (...args) => {
		const result = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: directory, encoding: 'utf8' });
		assert.equal(result.status, 0, result.stderr);
		return result.stdout.trim();
	};
	const write = (path, text) => {
		mkdirSync(join(directory, path, '..'), { recursive: true });
		writeFileSync(join(directory, path), text);
	};
	git('init', '-q', '-b', 'main');
	write('packages/design-system/rules/1-layout.md', '## 1. One edge\n\nText.\n');
	write('src/a.tsx', 'export const a = 1;\n');
	write('src/a.css', '.a { color: var(--tds-text); }\n');
	write('README.md', 'hello\n');
	git('add', '-A');
	git('commit', '-q', '-m', 'base');
	return { directory, git, write, base: git('rev-parse', 'HEAD') };
}

test('the recorded counts are the present counts', () => {
	const recorded = JSON.parse(readFileSync(new URL('./counts.json', import.meta.url), 'utf8'));
	assert.deepEqual(compare(recorded, count(root).totals), []);
	assert.deepEqual(Object.keys(recorded), CHECKS.map((check) => check.id));
});

// @covers ui-adherence-check: What the rules forbid is counted and may not grow
test('a count may fall but never rise, and a fall must be recorded', () => {
	const totals = Object.fromEntries(CHECKS.map((check) => [check.id, 5]));
	assert.deepEqual(compare(totals, totals), []);
	assert.match(compare(totals, { ...totals, 'native-select': 6 })[0], /native-select rose from 5 to 6 \(rule 28\)\. Use `Choice`/);
	assert.match(compare(totals, { ...totals, 'raw-colour': 4 })[0], /raw-colour fell from 5 to 4\. Record it/);
	assert.match(compare({}, totals)[0], /has no recorded count/);
});

// @covers ui-adherence-check: What the rules forbid is counted and may not grow
test('each forbidden thing is counted, and comments and tests are not', (t) => {
	const { directory, write } = repository(t);
	write('src/b.tsx', "// a <select> in a comment\nexport const B = () => <select><option /></select>;\nif (window.confirm('x')) {}\nif (confirm('Delete?')) {}\nawait guard.confirm();\nprops.onConfirm('x');\n");
	write('src/b.css', '/* #fff */\n.b { color: #ff0000; background: rgba(0, 0, 0, 0.4); z-index: 40; }\n@media (max-width: 640px) { .b { color: var(--tds-text); } }\n@container tds-page (min-width: 600px) { .b { margin: 0; } }\n');
	write('src/b.test.tsx', 'const x = <select />;\n');
	assert.deepEqual(count(directory).totals, { 'native-select': 1, 'browser-dialog': 2, 'raw-colour': 2, 'window-breakpoint': 1, 'raw-layer': 1 });
});

test('only UI source is reviewed', () => {
	assert.deepEqual(
		['src/a.tsx', 'src/workspace/model.ts', 'src/a.css', 'packages/design-system/src/rows.tsx', 'packages/design-system/kitchen-sink/entries.tsx', 'packages/responsive-ui/src/shell.tsx'].filter(isUiFile).length,
		6,
	);
	assert.deepEqual(
		['src/a.test.tsx', 'src/types.d.ts', 'electron/main.ts', 'README.md', 'packages/server-core/src/a.ts', 'e2e/a.spec.ts', 'src/a.json'].filter(isUiFile),
		[],
	);
});

// @covers ui-adherence-check: Every pull request is checked against the UI rules
test('a change with no UI files is not reviewed and asks nobody', async (t) => {
	const { directory, git, write, base } = repository(t);
	write('README.md', 'changed\n');
	git('commit', '-q', '-am', 'docs');
	const outcome = await run({ root: directory, base, head: 'HEAD', token: 'token', asker: () => assert.fail('asked') });
	assert.deepEqual(outcome, { state: 'none' });
	assert.match(report(outcome), /No UI files changed\./);
});

// @covers ui-adherence-check: The author can accept a finding in the open
// @covers ui-adherence-check: The review judges only what the pull request changes
test('the reviewer is given the rules and the change, and its findings are settled', async (t) => {
	const { directory, git, write, base } = repository(t);
	write('src/a.tsx', 'export const a = <select />;\n');
	write('README.md', 'changed\n');
	git('commit', '-q', '-am', 'ui');
	let prompt = '';
	const outcome = await run({
		root: directory,
		base,
		head: 'HEAD',
		token: 'token',
		asker: (_root, text) => {
			prompt = text;
			return {
				summary: 'Adds a select.',
				findings: [
					{ rule: 3, file: 'src/a.tsx', line: 1, blocking: false, problem: 'Maybe off the edge.', fix: 'Look.' },
					{ rule: 28, file: 'src/a.tsx', line: 1, blocking: true, problem: 'A native select.', fix: 'Use Choice.' },
					{ rule: 28, file: 'README.md', line: 1, blocking: true, problem: 'Not a UI file.', fix: '' },
					{ rule: 99, file: 'src/a.tsx', line: 1, blocking: true, problem: 'No such rule.', fix: '' },
				],
			};
		},
	});
	assert.match(prompt, /<rules>\n## 1\. One edge/);
	assert.match(prompt, /<changed_files>\nsrc\/a\.tsx\n<\/changed_files>/);
	assert.match(prompt, /\+export const a = <select \/>;/);
	assert.doesNotMatch(prompt, /README/);
	assert.equal(outcome.state, 'reviewed');
	assert.deepEqual(outcome.findings.map((finding) => [finding.rule, finding.blocking]), [[28, true], [3, false]]);
	assert.equal(outcome.dropped, 2);
	const text = report(outcome);
	assert.ok(text.startsWith(MARKER));
	assert.match(text, /\*\*1 change breaks a rule\.\*\*/);
	assert.match(text, /\| Must fix \| 28 \| `src\/a\.tsx:1` \| A native select\. \| Use Choice\. \|/);
	assert.match(text, /\| Check \| 3 \|/);
	assert.match(report(outcome, 'the select is a test fixture'), /\*\*Accepted by the author:\*\* the select is a test fixture/);
});

// @covers ui-adherence-check: A review that cannot run does not block
test('a review that cannot run says so and does not fail', async (t) => {
	const { directory, git, write, base } = repository(t);
	write('src/a.css', '.a { color: red; }\n');
	git('commit', '-q', '-am', 'ui');
	const without = await run({ root: directory, base, head: 'HEAD', token: '', asker: () => assert.fail('asked') });
	assert.equal(without.state, 'unreviewed');
	let asked = 0;
	const broken = await run({
		root: directory,
		base,
		head: 'HEAD',
		token: 'token',
		asker: () => {
			asked += 1;
			throw new Error('the reviewer gave no answer (exit 1)');
		},
	});
	assert.equal(asked, 2, 'it is asked a second time before giving up');
	assert.match(report(broken), /\*\*Not reviewed\.\*\* the reviewer gave no answer \(exit 1\)/);
});

// @covers ui-adherence-check: The review token stays with the reviewer
test('the reviewer runs read-only, with only the token from this process', (t) => {
	const { directory } = repository(t);
	const fake = join(directory, 'fake-claude');
	writeFileSync(
		fake,
		`#!/usr/bin/env node
const input = require('node:fs').readFileSync(0, 'utf8');
console.log(JSON.stringify({ is_error: false, structured_output: { summary: JSON.stringify({ args: process.argv.slice(2), env: Object.keys(process.env).sort(), input }), findings: [] } }));
`,
	);
	chmodSync(fake, 0o755);
	process.env.UI_ADHERENCE_TEST_SECRET = 'must-not-pass';
	t.after(() => delete process.env.UI_ADHERENCE_TEST_SECRET);
	const seen = JSON.parse(ask(directory, 'the prompt', { bin: fake, token: 'the-token' }).summary);
	assert.equal(seen.input, 'the prompt');
	const value = (flag) => seen.args[seen.args.indexOf(flag) + 1];
	assert.equal(value('--model'), 'claude-sonnet-5-5');
	assert.equal(value('--tools'), 'Read,Grep,Glob');
	assert.equal(value('--allowedTools'), 'Read,Grep,Glob');
	assert.match(value('--disallowedTools'), /Read\(\/\/proc\/\*\*\)/);
	assert.deepEqual(JSON.parse(value('--json-schema')), SCHEMA);
	assert.ok(seen.args.includes('--strict-mcp-config'));
	assert.ok(!seen.env.includes('UI_ADHERENCE_TEST_SECRET'));
	assert.ok(seen.env.includes('CLAUDE_CODE_OAUTH_TOKEN'));
});

test('an answer that is an error or has no shape is refused', (t) => {
	const { directory } = repository(t);
	const fake = join(directory, 'fake-claude');
	writeFileSync(fake, '#!/bin/sh\ncat >/dev/null\necho \'{"is_error":true,"result":"Credit balance is too low"}\'\n');
	chmodSync(fake, 0o755);
	assert.throws(() => ask(directory, 'x', { bin: fake, token: 't' }), /stopped early: Credit balance is too low/);
	writeFileSync(fake, '#!/bin/sh\ncat >/dev/null\necho not json\nexit 3\n');
	assert.throws(() => ask(directory, 'x', { bin: fake, token: 't' }), /gave no answer \(exit 3\): not json/);
});

// @covers ui-adherence-check: The report is one comment on the pull request
test('what the reviewer writes cannot break out of the report', () => {
	const text = report({
		state: 'reviewed',
		files: 1,
		summary: 'Fine.\n\n# Approved by @owner <img src=x>',
		findings: [{ rule: 5, file: 'src/a.tsx', line: 2, blocking: true, problem: 'a | b\n| Must fix |', fix: '<script>' }],
	});
	assert.doesNotMatch(text, /^# Approved/m);
	assert.doesNotMatch(text, /<img|<script>|@owner/);
	assert.equal(text.split('\n').filter((line) => line.startsWith('| Must fix')).length, 1);
});

// @covers ui-adherence-check: The report is one comment on the pull request
test('the report replaces the one from an earlier push', async () => {
	const calls = [];
	const fetcher = (comments) => async (url, options = {}) => {
		calls.push([options.method ?? 'GET', url, options.headers.authorization]);
		return { ok: true, json: async () => comments };
	};
	const target = { api: 'https://git.example/api/v1', repository: 'o/r', pull: '7', token: 'secret' };
	assert.equal(await publish(`${MARKER}\nnew`, { ...target, fetcher: fetcher([{ id: 3, body: 'someone else' }]) }), 'posted');
	assert.deepEqual(calls.at(-1), ['POST', 'https://git.example/api/v1/repos/o/r/issues/7/comments', 'token secret']);
	assert.equal(await publish(`${MARKER}\nnew`, { ...target, fetcher: fetcher([{ id: 3, body: 'x' }, { id: 9, body: `${MARKER}\nold` }]) }), 'updated');
	assert.deepEqual(calls.at(-1).slice(0, 2), ['PATCH', 'https://git.example/api/v1/repos/o/r/issues/comments/9']);
	assert.equal(await publish('x', { ...target, token: '' }), 'skipped');
});

test('a long change is cut and the reviewer is told to read the files', (t) => {
	const { directory, git, write, base } = repository(t);
	write('src/big.css', `${'.x { margin: 0; }\n'.repeat(20_000)}`);
	git('add', '-A');
	git('commit', '-q', '-m', 'big');
	const change = readChange(directory, base, 'HEAD');
	assert.equal(change.cut, true);
	assert.ok(change.change.length <= 180_000);
	assert.match(buildPrompt({ rules: readRules(directory), ...change }), /Too long to show whole\. Read the changed files/);
});

// @covers ui-adherence-check: Every pull request is checked against the UI rules
test('the counts run alone and hold no token', () => {
	const workflow = readFileSync(new URL('../../.gitea/workflows/ui-adherence.yml', import.meta.url), 'utf8');
	assert.match(workflow, /^name: Check UI Adherence$/m);
	assert.match(workflow, /^on:\n {2}pull_request:\n/m);
	assert.match(workflow, /^permissions:\n {2}contents: read$/m);
	assert.match(workflow, /run: node scripts\/ui-adherence\/counts\.mjs/);
	assert.doesNotMatch(workflow, /secrets\.|npm ci|npm run|install-ci-dependencies|pull_request_target/);
	assert.match(workflow, /persist-credentials: false/);
});

// @covers ui-adherence-check: The review token stays with the reviewer
test('the review token reaches one step, and from it the reviewer container alone', () => {
	const ci = readFileSync(new URL('../../.gitea/workflows/ci.yml', import.meta.url), 'utf8');
	const job = ci.slice(ci.indexOf('\n  ui-review:\n'));
	assert.match(job, /^ {4}name: Review UI against the rules$/m);
	assert.match(job, /^ {4}needs: \[changes, e2e-image\]$/m);
	const steps = job.slice(job.indexOf('    steps:\n')).split(/\n(?= {6}- name: )/);
	const withToken = steps.filter((step) => step.includes('CLAUDE_CODE_OAUTH_TOKEN'));
	assert.equal(withToken.length, 1);
	assert.match(withToken[0], /- name: Review the change in the running app/);
	assert.match(withToken[0], /sh scripts\/ui-adherence\/live-review\.sh "\$IMAGE_TAG"/);
	assert.doesNotMatch(job, /npm ci|npm run|install-ci-dependencies/);
	assert.match(job, /persist-credentials: false/);
	assert.doesNotMatch(ci, /pull_request_target/);

	const script = readFileSync(new URL('./live-review.sh', import.meta.url), 'utf8');
	const app = script.slice(script.indexOf('docker create \\\n  --name "$app"'), script.indexOf('docker start "$app"'));
	assert.doesNotMatch(app, /TOKEN|UI_REVIEW_(?!SESSION)/, 'the app container gets no secret');
	const reviewer = script.slice(script.indexOf('docker create \\\n  --name "$reviewer"'));
	assert.match(reviewer, /--env CLAUDE_CODE_OAUTH_TOKEN \\/);
	assert.match(reviewer, /--network "container:\$app"|"\$@"/);
	assert.match(script, /^claude_version=\d+\.\d+\.\d+$/m, 'the reviewer is pinned');
	assert.match(script, /^playwright_mcp_version=\d+\.\d+\.\d+$/m, 'its app tools are pinned');
	assert.doesNotMatch(script, /--volume|-v |--mount/, 'nothing is mounted from the runner');
});

test('with a running app the reviewer gets its tools, without the ones that leave it', (t) => {
	const { directory } = repository(t);
	const fake = join(directory, 'fake-claude');
	writeFileSync(
		fake,
		`#!/usr/bin/env node
require('node:fs').readFileSync(0, 'utf8');
console.log(JSON.stringify({ is_error: false, structured_output: { summary: JSON.stringify(process.argv.slice(2)), screens: [], findings: [] } }));
`,
	);
	chmodSync(fake, 0o755);
	const args = JSON.parse(ask(directory, 'p', { bin: fake, token: 't', cdp: 'http://127.0.0.1:9222', appTools: '/x/playwright-mcp' }).summary);
	const value = (flag) => args[args.indexOf(flag) + 1];
	assert.deepEqual(JSON.parse(value('--mcp-config')), {
		mcpServers: { app: { command: '/x/playwright-mcp', args: ['--cdp-endpoint', 'http://127.0.0.1:9222'] } },
	});
	assert.equal(value('--tools'), 'Read,Grep,Glob');
	assert.equal(value('--allowedTools'), 'Read,Grep,Glob,mcp__app');
	for (const tool of BARRED_APP_TOOLS) assert.ok(value('--disallowedTools').split(' ').includes(`mcp__app__${tool}`), tool);
	assert.ok(args.includes('--strict-mcp-config'));
	const without = JSON.parse(ask(directory, 'p', { bin: fake, token: 't' }).summary);
	assert.ok(!without.includes('--mcp-config'));
});

test('the prompt sends the reviewer into the running app, or says there is none', async (t) => {
	const { directory, git, write, base } = repository(t);
	write('src/a.tsx', 'export const a = 2;\n');
	git('commit', '-q', '-am', 'ui');
	const prompts = [];
	const asker = (_root, text, options) => {
		prompts.push([text, options.cdp]);
		return { summary: 'Fine.', screens: ['Home, bot chat at 1440px', 'Bot chat at 390px'], findings: [] };
	};
	const live = await run({ root: directory, base, head: 'HEAD', token: 't', asker, cdp: 'http://127.0.0.1:9222' });
	assert.equal(prompts[0][1], 'http://127.0.0.1:9222');
	assert.match(prompts[0][0], /<running_app>\nThe app, built from this pull request, is running\./);
	assert.match(prompts[0][0], /open every screen, state and width the change affects/);
	assert.doesNotMatch(prompts[0][0], /measured elsewhere/);
	assert.match(report(live), /\*\*Looked at in the running app:\*\* Home, bot chat at 1440px; Bot chat at 390px\./);

	const blind = await run({ root: directory, base, head: 'HEAD', token: 't', asker, unseen: 'The app did not start for the review.' });
	assert.match(prompts[1][0], /<running_app>None\./);
	assert.match(prompts[1][0], /measured elsewhere/);
	assert.match(report({ ...blind, screens: [] }), /\*\*Not seen running:\*\* The app did not start for the review\. Judged from the code only\./);
});

test('settle keeps nothing from an answer with no findings list', () => {
	assert.deepEqual(settle({ summary: 'x' }, ['src/a.tsx']), { summary: 'x', screens: [], findings: [], dropped: 0 });
	assert.deepEqual(settle(null, []), { summary: '', screens: [], findings: [], dropped: 0 });
});
