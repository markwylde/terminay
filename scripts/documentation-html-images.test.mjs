import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { build } from 'esbuild';

/**
 * READMEs size and place images with raw `<img>` tags. The Document view must
 * open each one as an image, with the attributes it was written with, and
 * save the tag exactly as it was written. These tests run Markdown through
 * the editor's real plugin list, headlessly.
 */
let cleanup;
let editor;
after(async () => {
	await cleanup?.();
});

async function load() {
	if (editor) return editor;
	const directory = await mkdtemp(join(tmpdir(), 'terminay-html-images-'));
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
	editor = await import(outfile);
	return editor;
}

/** Every image node in a serialized Lexical tree, in document order. */
function images(node, found = []) {
	if (node.type === 'image' || node.type === 'terminay-html-image')
		found.push({
			src: node.src,
			altText: node.altText,
			width: node.width,
			height: node.height,
		});
	for (const child of node.children ?? []) images(child, found);
	return found;
}

const documents = {
	'a self-closing tag on its own line':
		'# Shots\n\n<img src="docs/screenshot.png" width="400" />\n\nAfter.\n',
	'an open tag on its own line':
		'<img src="./images/logo.png" alt="Logo" width="120" height="40">\n\nAfter.\n',
	'an absolute https source':
		'<img src="https://example.com/badge.svg" alt="Badge" />\n',
	'a tag inside a paragraph':
		'Built with <img src="icons/heart.svg" alt="love" height="12"> by us.\n',
	'two tags on one line':
		'<img src="a.png" alt="A" /> <img src="b.png" alt="B" />\n',
	'single quotes, unquoted values and spacing':
		"<img  src='a b.png'   width=40 alt='A' >\n",
	'other attributes kept as written':
		'<img src="a.png" align="right" class="hero" data-x="1" />\n',
	'an uppercase tag': '<IMG SRC="a.png" ALT="A">\n',
	'a tag over several lines': '<img\n  src="a.png"\n  width=40\n/>\n\nAfter.\n',
	'a tag inside bold text': '**bold <img src="a.png"> text**\n',
	'a tag inside emphasis': '*a <img src="a.png" alt="A"> b*\n',
	'a tag inside a link': '[<img src="badge.svg" alt="Badge">](https://example.com)\n',
	'an indented tag': '  <img src="a.png">\n',
	'a tag between paragraphs': 'Before.\n\n<img src="a.png" alt="A">\n\nAfter.\n',
};

// @covers documentation-sidebar-and-editor: HTML images in Markdown open as images
test('an HTML image tag opens as an image with its attributes', async () => {
	const { imported } = await load();
	assert.deepEqual(
		images(imported('<img src="docs/screenshot.png" width="400" />\n')),
		[{ src: 'docs/screenshot.png', altText: '', width: 400, height: undefined }],
	);
	assert.deepEqual(
		images(
			imported(
				'Text <img src="https://example.com/a.png" alt="A" width="20" height="10"> more.\n',
			),
		),
		[{ src: 'https://example.com/a.png', altText: 'A', width: 20, height: 10 }],
	);
	assert.deepEqual(
		images(imported('<p align="center">\n  <img src="logo.png" alt="Logo" />\n</p>\n')),
		[{ src: 'logo.png', altText: 'Logo', width: undefined, height: undefined }],
	);
	for (const [name, markdown] of Object.entries(documents))
		assert.equal(images(imported(markdown)).length, markdown.match(/<img/giu).length, name);
});

// @covers documentation-sidebar-and-editor: HTML images in Markdown save as written
test('an HTML image tag is saved exactly as it was written', async () => {
	const { roundTrip } = await load();
	for (const [name, markdown] of Object.entries(documents)) {
		let saved;
		assert.doesNotThrow(() => {
			saved = roundTrip(markdown);
		}, `${name} should save`);
		assert.equal(saved.trimEnd(), markdown.trimEnd(), `${name} round-trips`);
	}
});

// @covers documentation-sidebar-and-editor: HTML images in Markdown save as written
test('a tag on the line after text opens and keeps its text', async () => {
	const { imported, roundTrip } = await load();
	const tag = '<img src="a.png" width=40>';
	const markdown = `Intro line\n${tag}\n`;
	assert.equal(images(imported(markdown)).length, 1);
	const saved = roundTrip(markdown);
	assert.ok(saved.includes(tag), saved);
	assert.ok(saved.includes('Intro line'), saved);
});

// @covers documentation-sidebar-and-editor: HTML images in Markdown save as written
test('an HTML image tag inside an HTML block keeps its text', async () => {
	const { roundTrip } = await load();
	const tag = '<img src="docs/logo.png" width="200" alt="Logo">';
	const saved = roundTrip(`<p align="center">\n  ${tag}\n</p>\n\n# Next\n`);
	assert.ok(saved.includes(tag), saved);
});

// @covers documentation-sidebar-and-editor: HTML images in Markdown open as images
test('an HTML image tag in a line of other tags opens as an image and keeps its attributes', async () => {
	const { imported, roundTrip } = await load();
	for (const markdown of [
		'<p align="center"><img src="logo.png" alt="Logo"></p>\n',
		'<a href="https://example.com"><img src=badge.svg alt=Badge></a>\n',
		'<a href="https://example.com"><img src="a.png" width=40 /></a>\n',
	]) {
		assert.equal(images(imported(markdown)).length, 1, markdown);
		assert.doesNotThrow(() => roundTrip(markdown), markdown);
	}
	// The element around it is reflowed as JSX; the image keeps its attributes.
	assert.match(
		roundTrip('<a href="https://example.com"><img src="a.png" width=40 /></a>\n'),
		/<img src="a\.png" width="40" \/>/u,
	);
});

// @covers documentation-sidebar-and-editor: HTML images in Markdown open as images
test('an MDX expression in an img tag stays JSX', async () => {
	const { imported } = await load();
	const tree = imported('<img src={logo} width={400} />\n');
	const html = [];
	(function walk(node) {
		if (node.type === 'terminay-html-image') html.push(node);
		for (const child of node.children ?? []) walk(child);
	})(tree);
	assert.deepEqual(html, []);
});

// @covers documentation-sidebar-and-editor: HTML images in Markdown save as written
test('a resized or edited image rewrites only what changed in its tag', async () => {
	const { rewriteImgTag } = await load();
	const read = { src: 'a.png', altText: 'A', title: undefined, width: 40, height: undefined };
	const tag = "<img  src='a.png' width=40 alt=\"A\" class=hero>";
	assert.equal(rewriteImgTag(tag, read, read), tag);
	assert.equal(
		rewriteImgTag(tag, read, { ...read, width: 80, height: 30 }),
		"<img  src='a.png' width=\"80\" alt=\"A\" class=hero height=\"30\">",
	);
	assert.equal(
		rewriteImgTag('<img src="a.png" alt="A" />', read, { ...read, altText: '' }),
		'<img src="a.png" />',
	);
	// The image dialog saves an absent title as an empty one.
	assert.equal(rewriteImgTag('<img src="a.png">', read, { ...read, title: '' }), '<img src="a.png">');
});

// @covers documentation-sidebar-and-editor: HTML images in Markdown save as written
test('an HTML image tag in code stays code', async () => {
	const { imported, roundTrip } = await load();
	for (const markdown of [
		'```html\n<img src="a.png">\n```\n',
		'Use `<img src="a.png">` for sizing.\n',
	]) {
		assert.deepEqual(images(imported(markdown)), [], markdown);
		assert.equal(roundTrip(markdown).trimEnd(), markdown.trimEnd());
	}
});
