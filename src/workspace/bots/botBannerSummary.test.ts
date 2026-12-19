import assert from 'node:assert/strict';
import test from 'node:test';
import {
	type SummaryPart,
	summaryParts,
	summaryText,
} from './botBannerSummary.ts';
import { fakeParser } from './fakeHtmlParser.ts';

const parts = (summary: string): SummaryPart[] => summaryParts(summary, fakeParser);

// @covers bot-banner: The summary is formatted text, not a page
test('a tone is kept on a span and drawn in the workspace colour', () => {
	assert.deepEqual(parts('<b>07:42</b> · <span data-tone="good">on time</span>'), [
		{ tag: 'b', children: ['07:42'] },
		' · ',
		{ tag: 'span', tone: 'good', children: ['on time'] },
	]);
	for (const tone of ['good', 'warn', 'bad', 'info', 'muted'])
		assert.deepEqual(parts(`<span data-tone="${tone}">x</span>`), [
			{ tag: 'span', tone, children: ['x'] },
		]);
});

// @covers bot-banner: The summary is formatted text, not a page
test('an unknown tone and every other attribute are dropped', () => {
	assert.deepEqual(
		parts('<span data-tone="red" style="color:red" class="x" onclick="alert(1)">x</span>'),
		[{ tag: 'span', children: ['x'] }],
	);
	assert.deepEqual(parts('<b style="font-size:90px" title="t">x</b>'), [{ tag: 'b', children: ['x'] }]);
	// A tone belongs to a span only.
	assert.deepEqual(parts('<b data-tone="good">x</b>'), [{ tag: 'b', children: ['x'] }]);
});

// @covers bot-banner: The summary is formatted text, not a page
test('an image with a script becomes its text, which is nothing', () => {
	assert.deepEqual(parts('Next <img src=x onerror=alert(1)> train'), ['Next train']);
	assert.deepEqual(parts('<img src=x onerror=alert(1)>'), []);
});

test('other elements become their text; allowed ones inside them do not survive', () => {
	assert.deepEqual(parts('<a href="https://example.com"><b>Link</b></a> and <div>block</div>'), [
		'Link and block',
	]);
	assert.deepEqual(parts('<script>alert(1)</script>'), ['alert(1)']);
	assert.deepEqual(
		parts('<i>a</i><em>b</em><code>c</code><s>d</s><small>e</small><strong>f</strong>').map(
			(part) => (typeof part === 'string' ? part : part.tag),
		),
		['i', 'em', 'code', 's', 'small', 'strong'],
	);
});

// @covers bot-banner: The summary is formatted text, not a page
test('whitespace and line breaks collapse to single spaces on one line', () => {
	assert.deepEqual(parts('  Weekly\n\nshop <b> due </b>\tin<br>3 days  '), [
		'Weekly shop ',
		{ tag: 'b', children: ['due '] },
		'in 3 days',
	]);
	assert.equal(summaryText(parts('a\n<b>b</b>\nc')), 'a b c');
});
