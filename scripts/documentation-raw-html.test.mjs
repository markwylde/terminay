import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { build } from 'esbuild';

/**
 * The Document view parses Markdown as MDX, where `<!-- … -->`, `<!DOCTYPE>`,
 * CDATA and `<? … ?>` are not JSX and used to fail the whole document with
 * "Unexpected character `!` (U+0021) before name". These tests run Markdown
 * through the editor's real plugin list, headlessly, and check that such
 * markup opens and is written back exactly as it was read.
 */
let cleanup;
let roundTrip;
after(async () => {
	await cleanup?.();
});

async function load() {
	if (roundTrip) return roundTrip;
	const directory = await mkdtemp(join(tmpdir(), 'terminay-raw-html-'));
	cleanup = () => rm(directory, { recursive: true, force: true });
	const outfile = join(directory, 'round-trip.mjs');
	await build({
		entryPoints: ['scripts/fixtures/documentation-editor-round-trip.tsx'],
		outfile,
		bundle: true,
		format: 'esm',
		platform: 'node',
		jsx: 'automatic',
		logLevel: 'silent',
		loader: { '.css': 'empty', '.svg': 'empty' },
		banner: {
			js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
		},
	});
	({ roundTrip } = await import(outfile));
	return roundTrip;
}

const documents = {
	'a block comment': '# Product\n\n<!-- a comment -->\n\nBody text.\n',
	'an inline comment': 'Some <!-- inline --> text.\n',
	'a comment in a list item': '* item <!-- note -->\n* other\n',
	'a multi-line comment': '<!--\nmulti\nline\n-->\n\n# Heading\n',
	'an indented comment': '   <!-- indented -->\n\nText.\n',
	'a comment in a quote': '> <!-- quoted -->\n>\n> Quoted text.\n',
	'a comment in a heading': '# Title <!-- anchor -->\n',
	'a comment in a table cell':
		'| a            | b |\n| ------------ | - |\n| x <!-- c --> | y |\n',
	'a comment holding a script': '<!-- <script>alert(1)</script> -->\n\nText.\n',
	'a doctype declaration': '<!DOCTYPE html>\n\nText.\n',
	'a CDATA section': '<![CDATA[ x < y ]]>\n\nText.\n',
	'a processing instruction': '<?xml version="1.0"?>\n\nText.\n',
};

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('raw HTML markup opens without a parser error and is saved unchanged', async () => {
	const run = await load();
	for (const [name, markdown] of Object.entries(documents)) {
		let saved;
		assert.doesNotThrow(() => {
			saved = run(markdown);
		}, `${name} should open`);
		assert.equal(saved.trimEnd(), markdown.trimEnd(), `${name} round-trips`);
	}
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('a comment next to a block keeps its bytes; only the blank line between them is added', async () => {
	const run = await load();
	assert.equal(
		run('<!-- markdownlint-disable MD033 -->\n# Title\n').trimEnd(),
		'<!-- markdownlint-disable MD033 -->\n\n# Title',
	);
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('invalid markup inside a paragraph opens as text', async () => {
	const run = await load();
	for (const markdown of ['Text <!-- never closed\n', 'a <! b and a <? c\n']) {
		let saved;
		assert.doesNotThrow(() => {
			saved = run(markdown);
		}, markdown);
		assert.match(saved, /never closed|b and a/u);
	}
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('a comment in code stays code', async () => {
	const run = await load();
	for (const markdown of [
		'```html\n<!-- in a fence -->\n```\n',
		'Use `<!-- x -->` to hide text.\n',
	]) {
		assert.equal(run(markdown).trimEnd(), markdown.trimEnd());
	}
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('the raw HTML plugin runs ahead of the JSX parser', async () => {
	const plugins = await readFile(
		'src/components/file-viewer/documentationEditorPlugins.tsx',
		'utf8',
	);
	const list = plugins.slice(plugins.indexOf('createDocumentationEditorPlugins ='));
	assert.ok(list.indexOf('jsxPlugin()') < list.indexOf('rawHtmlPlugin()'));
	assert.notEqual(list.indexOf('rawHtmlPlugin()'), -1);
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('a comment that looks like a tag or an autolink is saved unchanged', async () => {
	const run = await load();
	for (const markdown of [
		'Line <!-- <br> --> here.\n',
		'<!-- see <https://example.com> -->\n\nText.\n',
		'<!--\n<img src="a.png">\n<me@example.com>\n-->\n\nText.\n',
	]) {
		assert.equal(run(markdown).trimEnd(), markdown.trimEnd());
	}
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('HTML tags MDX accepts keep their rich JSX editing', async () => {
	const run = await load();
	assert.equal(
		run('<details>\n<summary>More</summary>\n\nBody\n\n</details>\n').trimEnd(),
		'<details>\n  <summary>More</summary>\n\n  Body\n</details>',
	);
	assert.equal(run('a <kbd>Ctrl</kbd> b\n').trimEnd(), 'a <kbd>Ctrl</kbd> b');
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('a comment straight after a tag keeps its block as raw markup', async () => {
	const run = await load();
	for (const markdown of [
		'<p align="center"><!-- logo -->Hello</p>\n\nAfter.\n',
		'<div align="center"><!-- badge --></div>\n',
		'<a id="top"></a><!-- anchor -->\n',
		'<img src="a.png" /><!-- comment -->\n',
		'<p align="center">\n  <img src="a.png" /> <!-- logo -->\n</p>\n\n# Next\n',
		'<p align="center"><!-- logo -->\n  <img src="a.png" />\n</p>\n\n# Next\n',
	]) {
		let saved;
		assert.doesNotThrow(() => {
			saved = run(markdown);
		}, markdown);
		assert.equal(saved.trimEnd(), markdown.trimEnd());
	}
	// A tag block without such markup stays rich JSX.
	assert.equal(
		run('<div align="center">\n\n**bold**\n\n</div>\n').trimEnd(),
		'<div align="center">\n  **bold**\n</div>',
	);
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('a line starting with markup CommonMark rejects is kept as raw markup', async () => {
	const run = await load();
	for (const markdown of [
		'<!- generated ->\n\nText.\n',
		'<![if !IE]>\n\nText.\n',
		'<! x\n\nText.\n',
	]) {
		let saved;
		assert.doesNotThrow(() => {
			saved = run(markdown);
		}, markdown);
		assert.equal(saved.trimEnd(), markdown.trimEnd());
	}
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('a comment inside formatting keeps the formatting around it', async () => {
	const run = await load();
	for (const markdown of [
		'*a <!-- c --> b*\n',
		'**bold <!-- c --> text**\n',
		'~~gone <!-- c --> too~~\n',
		'A <u>under <!-- c --> lined</u> B.\n',
		'A <span>x<!-- c -->y</span> B.\n',
	]) {
		assert.equal(run(markdown).trimEnd(), markdown.trimEnd(), markdown);
	}
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('an unclosed opener in a paragraph does not stop later lines opening', async () => {
	const run = await load();
	for (const markdown of [
		'Text <!-- never closed\n\nLater <br>\n',
		'Text <!--> <br>\n',
		'> ```php\n> <?php echo 1;\n> ```\n\nLater <br>\n',
	]) {
		assert.doesNotThrow(() => run(markdown), markdown);
	}
});
