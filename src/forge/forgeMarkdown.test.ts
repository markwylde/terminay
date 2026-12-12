import assert from 'node:assert/strict';
import test from 'node:test';
import {
	canonicalForgeUrl,
	forgeMarkdownImages,
	renderForgeMarkdown,
} from './forgeMarkdown.ts';

const repository = {
	origin: 'https://git.example.net',
	owner: 'acme',
	name: 'app',
};
const ATTACHMENT = 'https://git.example.net/acme/app/attachments/943b';
const render = (text: string, images?: Map<string, string | null>) =>
	renderForgeMarkdown(text, repository, images);

// @covers pull-requests-and-issues: Item body and comments are Markdown
test('Markdown renders as headings, emphasis, lists, code, and tables', () => {
	const html = render(
		'## Steps\n\n**Issues** and ~~old~~\n\n- one\n- `two`\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```\ncode\n```',
	);
	assert.match(html, /<h2>Steps<\/h2>/u);
	assert.match(html, /<strong>Issues<\/strong>/u);
	assert.match(html, /<s>old<\/s>/u);
	assert.match(html, /<li><code>two<\/code><\/li>/u);
	assert.match(html, /<table>/u);
	assert.match(html, /<pre><code>code\n<\/code><\/pre>/u);
});

test('a script, a style, and other tags never reach the markup; their text does', () => {
	const html = render(
		'<script>alert(1)</script>\n\n<div onclick="x()"><b>bold</b> text</div>\n\nok <span style="color:red">inline</span>',
	);
	assert.doesNotMatch(html, /<script|<div|<b>|<span style|onclick/u);
	assert.match(html, /alert\(1\)/u);
	assert.match(html, /bold text/u);
	assert.match(html, /ok inline/u);
});

// @covers pull-requests-and-issues: Item body and comments are Markdown
test('an HTML comment is hidden', () => {
	const html = render(
		'<!-- Describe the bug -->\nThe bug.\n\nInline <!-- note --> end',
	);
	assert.doesNotMatch(html, /Describe the bug|note|&lt;!--/u);
	assert.match(html, /The bug\./u);
});

// @covers pull-requests-and-issues: Links in an item body
test('a javascript: or http: link is text, a relative link resolves against the repository', () => {
	const html = render(
		'[click](javascript:alert(1)) [plain](http://plain.example/) [log.zip](attachments/7c1) https://example.com/x',
	);
	assert.doesNotMatch(html, /href="javascript|href="http:/u);
	assert.match(
		html,
		/<a href="https:\/\/git.example.net\/acme\/app\/attachments\/7c1">log.zip<\/a>/u,
	);
	assert.match(html, /plain/u);
	assert.match(
		html,
		/<a href="https:\/\/example.com\/x">https:\/\/example.com\/x<\/a>/u,
	);
});

// @covers pull-requests-and-issues: Image size from the tag
test('a Gitea attachment tag shows the loaded image at its whole-number size, or says why not', () => {
	const tag =
		'<img width="1648" height="100%;x" alt="shot.png" src="attachments/943b">';
	assert.deepEqual(forgeMarkdownImages([tag], repository), [ATTACHMENT]);
	const loaded = render(
		tag,
		new Map([[canonicalForgeUrl(ATTACHMENT), 'blob:terminay/1']]),
	);
	assert.match(
		loaded,
		/<img src="blob:terminay\/1" alt="shot.png" width="1648" class="forge-md__image"/u,
	);
	assert.doesNotMatch(loaded, /height=/u);
	assert.match(render(tag), /Loading image: shot.png/u);
	assert.match(
		render(tag, new Map([[canonicalForgeUrl(ATTACHMENT), null]])),
		/Image unavailable: shot.png/u,
	);
	assert.doesNotMatch(
		render(
			tag,
			new Map([[canonicalForgeUrl(ATTACHMENT), 'https://evil.example/x']]),
		),
		/<img/u,
	);
});

// @covers pull-requests-and-issues: Item body and comments are Markdown
test('a tag wrapped around an image keeps only the image, and Markdown after an image line still renders', () => {
	const body =
		'<p align="center"><img src="attachments/9f" alt="logo"></p>\n**Expected**';
	const html = render(body);
	assert.doesNotMatch(html, /&lt;p|<p align/u);
	assert.match(html, /Loading image: logo/u);
	assert.match(html, /<strong>Expected<\/strong>/u);
	assert.deepEqual(forgeMarkdownImages([body], repository), [
		'https://git.example.net/acme/app/attachments/9f',
	]);
});

// @covers pull-requests-and-issues: Images in an item body
test('an image on another origin is a link and is never loaded', () => {
	const body =
		'![chart](https://images.example.org/c.png) ![local](/acme/app/attachments/c0)';
	assert.deepEqual(forgeMarkdownImages([body], repository), [
		'https://git.example.net/acme/app/attachments/c0',
	]);
	assert.match(
		render(body),
		/<a href="https:\/\/images.example.org\/c.png" class="forge-md__image-link">chart<\/a>/u,
	);
});

test('text that only looks like HTML is shown as text', () => {
	const html = render('<?php echo 1; ?>\n\n<3 hearts');
	assert.match(html, /&lt;\?php echo 1; \?&gt;/u);
	assert.match(html, /&lt;3 hearts/u);
});

test('an image tag written inside alt text cannot break out of the attribute', () => {
	const loaded = new Map(
		['1', '2'].map((id) => [
			canonicalForgeUrl(`https://git.example.net/acme/app/attachments/${id}`),
			`blob:terminay/${id}`,
		]),
	);
	const html = render(
		'<p>![<img src="attachments/1" alt="x">](attachments/2)</p>',
		loaded,
	);
	assert.doesNotMatch(html, /alt="[^"]*</u);
	assert.equal((html.match(/<img/gu) ?? []).length, 1);
});

test('tags written as code inside an HTML block stay code and load nothing', () => {
	const body = '<details>\n<summary>Repro</summary>\nUse `<img src="attachments/1">` and `<div>` here\n</details>';
	const html = render(body);
	assert.match(html, /<code>&lt;img src=&quot;attachments\/1&quot;&gt;<\/code>/u);
	assert.match(html, /<code>&lt;div&gt;<\/code>/u);
	assert.deepEqual(forgeMarkdownImages([body], repository), []);
	assert.match(html, /Repro/u);
});

// @covers pull-requests-and-issues: Images in an item body
test('an image that could not be loaded links to where it lives', () => {
	const html = render('![CI](/acme/app/actions/badge.svg)', new Map([[canonicalForgeUrl('https://git.example.net/acme/app/actions/badge.svg'), null]]));
	assert.match(html, /<a href="https:\/\/git.example.net\/acme\/app\/actions\/badge.svg" class="forge-md__image-note"[^>]*>Image unavailable: CI<\/a>/u);
});
