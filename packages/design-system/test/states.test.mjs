import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Banner, LostStrip } from '../dist/states.js';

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

// @covers design-system: A banner can open what it tells of
test('a banner that opens something is a button and not a live region', () => {
	const opens = (props) => renderToStaticMarkup(createElement(Banner, { title: 'Bot image ready', onPress: () => {}, ...props }));
	assert.doesNotMatch(opens({}), /role=/u);
	assert.match(opens({ role: 'status' }), /role="status"/u);
	assert.match(opens({}), /<button[^>]*>Bot image ready<\/button>/u);
	assert.match(renderToStaticMarkup(createElement(Banner, { title: 'Offline' })), /role="status"/u);
});

// @covers design-system: A banner that opens something can be dismissed
test('Dismiss comes after the words, and only when asked for', () => {
	const props = { title: 'Bot image ready', onPress: () => {} };
	const markup = renderToStaticMarkup(
		createElement(Banner, {
			...props,
			pressData: { 'data-open': '' },
			onDismiss: () => {},
			dismissData: { 'data-dismiss': '' },
		}),
	);
	assert.match(markup, /<button[^>]*data-open=""[^>]*>Bot image ready</u);
	assert.match(markup, /<button[^>]*data-dismiss=""[^>]*aria-label="Dismiss"/u);
	assert.ok(markup.indexOf('aria-label="Dismiss"') > markup.indexOf('Bot image ready</button>'));
	assert.ok(markup.indexOf('tds-end-next') > markup.indexOf('aria-label="Dismiss"'));
	assert.doesNotMatch(renderToStaticMarkup(createElement(Banner, props)), /Dismiss/u);
});
