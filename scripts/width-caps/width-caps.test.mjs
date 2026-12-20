import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { scan, scannedFiles, widthCaps } from './width-caps.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));

// @covers design-system: Content fills its pane
test('no source caps a width', () => {
	const files = scannedFiles(root);
	for (const known of ['src/App.css', 'packages/design-system/src/styles.css', 'packages/design-system/kitchen-sink/public/guide.html', 'server.html'])
		assert.ok(files.includes(known), `${known} is not scanned`);
	const problems = scan(root);
	assert.equal(problems.length, 0, `${problems.length} width caps:\n${problems.join('\n')}`);
});

// @covers design-system: Content fills its pane
test('each way of writing a cap is found, and named with its line', () => {
	for (const cap of [
		'.a { max-width: 640px; }',
		'.a { max-width: 100%; }',
		'.a{max-inline-size:40ch}',
		'@media (max-width: 599px) { .a { color: red; } }',
		'@container tds-page (max-width: 599px) { .a { color: red; } }',
		'<div style="max-width: 640px"></div>',
		'const a = <div style={{ padding: 4, maxWidth: 420 }} />;',
		"element.style.maxWidth = '4px';",
		"element.style.setProperty('max-width', '4px');",
		'<p className="p-4 max-w-prose">',
		'<p className="max-w-[640px]">',
		'.a { width: min(640px, 100%); }',
		'.a { width: min(640px, calc(100vw - 40px)); }',
		'.a { width: clamp(200px, 50%, 640px); }',
		'.a { inline-size: fit-content(640px); }',
		'.a { width: min(var(--cap), 100%); }',
		'.a { width: min(100%, calc(70vh * 2)); }',
		"const a = <div style={{ width: 'min(640px, 100%)' }} />;",
		"const box = { maxWidth: '640px' };",
		'const a = <div style={{ color: `${c}`, maxWidth: 420 }} />;',
		'const s: CSSProperties = { maxWidth: 640 };',
		'.a { flex: 0 1 min(640px, 100%); }',
		'.a { --w: min(640px, 100%); width: var(--w); }',
		'.a { background: url(//example.com/a.png); max-width: 4px; }',
	])
		assert.equal(widthCaps(`\n${cap}`).map(({ line }) => line).join(), '2', cap);
});

// @covers design-system: Content fills its pane
test('a width, a smallest width, a range query and prose are not caps', () => {
	for (const fine of [
		'.a { width: 100%; min-width: 120px; max-height: 40vh; }',
		'@media (width <= 599px) { .a { width: 440px; } }',
		'.a { grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr)); }',
		'/* max-width: 640px is banned. */',
		'// max-width: 640px is banned.',
		'.a { --gap: min(40px, 10%); gap: var(--gap); }',
		'const limits = { maxWidth: 3840, maxHeight: 2160 };',
		'<p>Never write <code>max-width</code>.</p>',
	])
		assert.deepEqual(widthCaps(fine), [], fine);
});

// @covers pull-request-ci: A width cap fails CI
test('tests and scripts are scanned as well as the app', () => {
	const files = scannedFiles(fileURLToPath(new URL('../..', import.meta.url)));
	for (const path of ['src/App.css', 'e2e/bots.spec.ts', 'scripts/bots-ui.test.mjs'])
		assert.ok(files.includes(path), path);
});
