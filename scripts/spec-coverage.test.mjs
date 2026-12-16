import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { main } from './spec-coverage.mjs';

function repo(t, { specs, files = {}, gaps }) {
	const root = mkdtempSync(join(tmpdir(), 'spec-coverage-'));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	for (const [capability, titles] of Object.entries(specs)) {
		mkdirSync(join(root, 'openspec', 'specs', capability), { recursive: true });
		writeFileSync(
			join(root, 'openspec', 'specs', capability, 'spec.md'),
			`# ${capability}\n\n## Requirements\n\n${titles.map((title) => `### Requirement: ${title}\n\nText.\n\n#### Scenario: x\n\n- **WHEN** a\n- **THEN** b\n`).join('\n')}`,
		);
	}
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(join(root, path, '..'), { recursive: true });
		writeFileSync(join(root, path), text);
	}
	if (gaps) writeFileSync(join(root, 'openspec', 'coverage-gaps.json'), JSON.stringify(gaps));
	return root;
}

function run(root, args = []) {
	let text = '';
	const status = main(args, root, { write: (chunk) => (text += chunk) });
	return { status, text };
}

const specs = { bots: ['Bot creation', 'Bot deletion'] };

// @covers pull-request-ci: Every requirement names its tests or is a listed gap
test('a declared requirement counts as covered and a listed one as a gap', (t) => {
	const root = repo(t, {
		specs,
		files: { 'e2e/bots.spec.ts': "// @covers bots: Bot creation\ntest('x', () => {});\n" },
		gaps: { bots: ['Bot deletion'] },
	});
	const { status, text } = run(root);
	assert.equal(status, 0, text);
	assert.match(text, /1 \/ 2 +bots/u);
});

// @covers pull-request-ci: Every requirement names its tests or is a listed gap
test('a block-comment declaration counts', (t) => {
	const root = repo(t, {
		specs,
		files: { 'scripts/x.test.mjs': '/* @covers bots: Bot creation */\n/** @covers bots: Bot deletion */\n' },
		gaps: {},
	});
	assert.equal(run(root).status, 0);
});

// @covers pull-request-ci: Every requirement names its tests or is a listed gap
test('a declaration of an unknown requirement or capability fails and names its file', (t) => {
	const root = repo(t, {
		specs,
		files: { 'src/a.test.ts': '// @covers bots: Bot creaton\n// @covers robots: Bot creation\n' },
		gaps: { bots: ['Bot creation', 'Bot deletion'] },
	});
	const { status, text } = run(root);
	assert.equal(status, 1);
	assert.match(text, /src\/a\.test\.ts:1: @covers names unknown requirement "bots: Bot creaton"/u);
	assert.match(text, /src\/a\.test\.ts:2: @covers names unknown capability "robots"/u);
});

// @covers pull-request-ci: Every requirement names its tests or is a listed gap
test('an uncovered requirement that is not listed fails', (t) => {
	const root = repo(t, { specs, files: { 'e2e/bots.spec.ts': '// @covers bots: Bot creation\n' }, gaps: {} });
	const { status, text } = run(root);
	assert.equal(status, 1);
	assert.match(text, /"bots: Bot deletion" has no test that declares it and is not in coverage-gaps\.json/u);
});

// @covers pull-request-ci: The coverage gap list only shrinks
test('a listed gap that a test now covers fails until it is removed', (t) => {
	const root = repo(t, {
		specs,
		files: { 'e2e/bots.spec.ts': '// @covers bots: Bot creation\n' },
		gaps: { bots: ['Bot creation', 'Bot deletion'] },
	});
	const { status, text } = run(root);
	assert.equal(status, 1);
	assert.match(text, /lists "bots: Bot creation", which a test now covers: remove it/u);
});

// @covers pull-request-ci: The coverage gap list only shrinks
test('a gap entry for a requirement or capability that does not exist fails', (t) => {
	const root = repo(t, { specs, gaps: { bots: ['Bot creation', 'Bot deletion', 'Gone'], gone: ['X'] } });
	const { status, text } = run(root);
	assert.equal(status, 1);
	assert.match(text, /lists unknown requirement "bots: Gone"/u);
	assert.match(text, /lists unknown capability "gone"/u);
});

// @covers pull-request-ci: Every requirement names its tests or is a listed gap
test('declarations outside test files do not count', (t) => {
	const root = repo(t, { specs, files: { 'src/bots.ts': '// @covers bots: Bot creation\n' }, gaps: { bots: ['Bot deletion'] } });
	assert.equal(run(root).status, 1);
});

test('--write-gaps lists exactly the uncovered requirements', (t) => {
	const root = repo(t, { specs, files: { 'e2e/bots.spec.ts': '// @covers bots: Bot creation\n' } });
	assert.equal(run(root, ['--write-gaps']).status, 0);
	assert.deepEqual(JSON.parse(readFileSync(join(root, 'openspec', 'coverage-gaps.json'), 'utf8')), { bots: ['Bot deletion'] });
	assert.equal(run(root).status, 0);
});

// @covers pull-request-ci: Every requirement names its tests or is a listed gap
test('only a comment line declares: a string that contains a tag does not', (t) => {
	const root = repo(t, {
		specs,
		files: { 'scripts/x.test.mjs': "const fixture = '// @covers bots: Bot creation';\n * @covers bots: Bot deletion\n" },
		gaps: { bots: ['Bot creation'] },
	});
	const { status, text } = run(root);
	assert.equal(status, 0, text);
});

// @covers pull-request-ci: The coverage gap list only shrinks
test('a capability may not list more gaps than the base did', async () => {
	const { growthErrors } = await import('./spec-coverage.mjs');
	const base = { alpha: ['One', 'Two'] };
	assert.deepEqual(growthErrors({ alpha: ['One'] }, base), []);
	// A rename keeps the count.
	assert.deepEqual(growthErrors({ alpha: ['One', 'Second'] }, base), []);
	const [grown] = growthErrors({ alpha: ['One', 'Two', 'Three'] }, base);
	assert.match(grown, /"alpha", more than the base's 2: give "Three" a test instead/u);
	assert.match(growthErrors({ beta: ['New'] }, base)[0], /"beta", more than the base's 0/u);
});
