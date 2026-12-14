import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareMarkdownForMdx } from './documentationMarkdownCompat.ts';

test('self-closes HTML void elements so MDX parsing accepts them', () => {
	assert.equal(prepareMarkdownForMdx('a<br>b<BR >c'), 'a<br />b<BR />c');
	assert.equal(prepareMarkdownForMdx('<hr>'), '<hr />');
});

// @covers documentation-sidebar-and-editor: HTML images in Markdown open as images
test('leaves an img tag as written, except in a line MDX reads as JSX', () => {
	for (const markdown of [
		'<img src="a.svg" alt="A" width="720">',
		'Made with <img src="a.svg"> by us <br />',
		"<img src='a.svg' width=40> <IMG SRC=b.png>",
		'<a href="x">link</a> and <img src="a.svg">',
	])
		assert.equal(prepareMarkdownForMdx(markdown), markdown);
	assert.equal(
		prepareMarkdownForMdx('<p align="center"><img src="a.svg"></p>'),
		'<p align="center"><img src="a.svg" /></p>',
	);
	assert.equal(
		prepareMarkdownForMdx('  <a href="x"><img src="a.svg" width=4></a>'),
		'  <a href="x"><img src="a.svg" width="4" /></a>',
	);
	assert.equal(
		prepareMarkdownForMdx('<a href="x"><img src=a.svg width=4/></a>'),
		'<a href="x"><img src="a.svg" width="4"/></a>',
	);
});

test('leaves closed tags, lookalike names, and code untouched', () => {
	const untouched = [
		'<img src="a.svg" />',
		'<br/>',
		'<brand>',
		'`<img src="a.svg">`',
		'```html\n<img src="a.svg">\n```',
		'~~~~\n<br>\n~~~\n<hr>\n~~~~',
	];
	for (const markdown of untouched)
		assert.equal(prepareMarkdownForMdx(markdown), markdown);
});

test('resumes after a closed fence', () => {
	assert.equal(
		prepareMarkdownForMdx('```\n<br>\n```\n<br>'),
		'```\n<br>\n```\n<br />',
	);
});

test('rewrites autolinks as inline links so MDX parsing accepts them', () => {
	assert.equal(
		prepareMarkdownForMdx('Open <http://localhost:8080> and sign in:'),
		'Open [http://localhost:8080](<http://localhost:8080>) and sign in:',
	);
	assert.equal(
		prepareMarkdownForMdx('Mail <me@example.com>.'),
		'Mail [me@example.com](<mailto:me@example.com>).',
	);
	assert.equal(
		prepareMarkdownForMdx('<https://a.dev/x_y*z>'),
		'[https://a.dev/x\\_y\\*z](<https://a.dev/x_y*z>)',
	);
});

test('leaves autolink lookalikes in code and JSX tags untouched', () => {
	for (const markdown of [
		'`<http://localhost:8080>`',
		'```\n<http://localhost:8080>\n```',
		'<div>text</div>',
		'<a href="x">y</a>',
	]) {
		assert.equal(prepareMarkdownForMdx(markdown), markdown);
	}
});

// @covers documentation-sidebar-and-editor: Raw HTML markup in Markdown opens and round-trips
test('leaves the inside of comments and other raw markup untouched', () => {
	for (const markdown of [
		'Line <!-- <br> --> here.',
		'<!-- see <https://example.com> -->',
		'<!--\n<img src="a.png">\n<me@example.com>\n-->',
		'<![CDATA[ <br> ]]>',
		'<?pi <br> ?>',
		'<!DOCTYPE html>',
		"<!-- don't `break` <br> -->",
	])
		assert.equal(prepareMarkdownForMdx(markdown), markdown);
});

test('rewrites again after raw markup closes', () => {
	assert.equal(
		prepareMarkdownForMdx('<!-- <br> --> <br>'),
		'<!-- <br> --> <br />',
	);
	assert.equal(
		prepareMarkdownForMdx('<!--\n<br>\n--> <br>\n<br>'),
		'<!--\n<br>\n--> <br />\n<br />',
	);
});

test('a comment opener inside code does not hide what follows', () => {
	assert.equal(
		prepareMarkdownForMdx('Use `<!--` here.\n<br>'),
		'Use `<!--` here.\n<br />',
	);
});

test('an unclosed opener inside a paragraph does not hide later lines', () => {
	assert.equal(
		prepareMarkdownForMdx('Text <!-- never closed\n\nLater <br>'),
		'Text <!-- never closed\n\nLater <br />',
	);
	assert.equal(
		prepareMarkdownForMdx('the <? operator <br>\n\n<hr>'),
		'the <? operator <br />\n\n<hr />',
	);
	assert.equal(
		prepareMarkdownForMdx('> ```php\n> <?php echo 1;\n> ```\n\nLater <br>'),
		'> ```php\n> <?php echo 1;\n> ```\n\nLater <br />',
	);
});

test('an unclosed opener that starts a line runs to its closer', () => {
	assert.equal(
		prepareMarkdownForMdx('<!--\n<br>\n\n<br>\n-->\n<br>'),
		'<!--\n<br>\n\n<br>\n-->\n<br />',
	);
});

test('empty comments close where CommonMark closes them', () => {
	assert.equal(prepareMarkdownForMdx('Text <!--> <br>'), 'Text <!--> <br />');
	assert.equal(prepareMarkdownForMdx('<!---> <br>'), '<!---> <br />');
});
