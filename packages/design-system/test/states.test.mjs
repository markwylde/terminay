import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { LostStrip } from '../dist/states.js';

const text = (markup) => markup.replace(/<[^>]+>/gu, '').replace(/\s+/gu, ' ').trim();

test('the lost strip says since when and that it is reconnecting', () => {
	const markup = renderToStaticMarkup(createElement(LostStrip, { since: '12:04' }));
	assert.match(markup, /class="tds-lost" role="status"/u);
	assert.equal(text(markup), 'Offline since 12:04. Reconnecting.');
	assert.doesNotMatch(markup, /<button/u, 'no action is drawn when none helps');
});

// @covers design-system: The lost strip can add a detail, and a clock time is written one way
test('the lost strip adds why the last try failed, and offers Try now', () => {
	const markup = renderToStaticMarkup(
		createElement(LostStrip, { since: '12:04', detail: 'The server did not answer.', onRetry: () => {} }),
	);
	assert.equal(text(markup), 'Offline since 12:04. Reconnecting. The server did not answer.Try now');
	assert.match(markup, /<button[^>]*>.*Try now.*<\/button>/u);
});
