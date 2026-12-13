import assert from 'node:assert/strict';
import test from 'node:test';
import { previewExternalUrl, previewLinkToOpen } from './htmlPreviewLinks.ts';

const request = (url: unknown) => ({ jsonrpc: '2.0', id: 'x', method: 'ui/open-link', params: { url } });
const using = { now: 10_000, userActive: true };

test('a web link the user activated is opened', () => {
	const state = { lastOpenedAt: 0 };
	assert.equal(previewLinkToOpen(request('https://example.com/a?b=1#c'), state, using), 'https://example.com/a?b=1#c');
	assert.equal(state.lastOpenedAt, 10_000);
	assert.equal(previewLinkToOpen(request('http://example.com'), { lastOpenedAt: 0 }, using), 'http://example.com/');
});

// @covers file-viewer: External links in an HTML preview
test('a request made while nobody is using the page is refused', () => {
	const state = { lastOpenedAt: 0 };
	assert.equal(previewLinkToOpen(request('https://example.com'), state, { now: 10_000, userActive: false }), undefined);
	assert.equal(state.lastOpenedAt, 0);
});

// @covers file-viewer: External links in an HTML preview
test('only credential-free http and https links pass', () => {
	for (const url of [
		'https://user:secret@example.com/',
		'https://user@example.com/',
		'file:///etc/passwd',
		'javascript:alert(1)',
		'data:text/html,<p>x',
		'terminay://open',
		'/relative/page.html',
		'page.html',
		'',
		`https://example.com/${'a'.repeat(5000)}`,
		42,
		undefined,
	])
		assert.equal(previewLinkToOpen(request(url), { lastOpenedAt: 0 }, using), undefined, String(url).slice(0, 40));
});

test('anything that is not an open-link request is ignored', () => {
	const state = { lastOpenedAt: 0 };
	for (const message of [null, 'ui/open-link', 7, {}, { method: 'ui/message', params: { url: 'https://example.com' } }, { method: 'ui/open-link' }, { method: 'ui/open-link', params: null }])
		assert.equal(previewLinkToOpen(message, state, using), undefined);
});

test('a page cannot open one link after another', () => {
	const state = { lastOpenedAt: 0 };
	assert.equal(previewLinkToOpen(request('https://example.com/1'), state, using), 'https://example.com/1');
	assert.equal(previewLinkToOpen(request('https://example.com/2'), state, { now: 10_500, userActive: true }), undefined);
	assert.equal(previewLinkToOpen(request('https://example.com/3'), state, { now: 11_001, userActive: true }), 'https://example.com/3');
});

test('previewExternalUrl applies the same checks to a bare URL', () => {
	const state = { lastOpenedAt: 0 };
	assert.equal(previewExternalUrl('https://example.com/x', state, using), 'https://example.com/x');
	for (const url of ['https://u:p@example.com/', 'file:///etc/passwd', 'http://[bad', `https://example.com/${'a'.repeat(5000)}`, 7])
		assert.equal(previewExternalUrl(url, { lastOpenedAt: 0 }, using), undefined);
	assert.equal(previewExternalUrl('https://example.com/y', state, { now: 10_999, userActive: true }), undefined);
	assert.equal(previewExternalUrl('https://example.com/z', { lastOpenedAt: 0 }, { now: 10_000, userActive: false }), undefined);
});

test('a caller can ask for a longer interval but never a shorter one', () => {
	const state = { lastOpenedAt: 0 };
	assert.equal(previewExternalUrl('https://example.com/1', state, { ...using, minIntervalMs: 6_000 }), 'https://example.com/1');
	assert.equal(previewExternalUrl('https://example.com/2', state, { now: 15_999, userActive: true, minIntervalMs: 6_000 }), undefined);
	assert.equal(previewExternalUrl('https://example.com/3', state, { now: 16_000, userActive: true, minIntervalMs: 6_000 }), 'https://example.com/3');
	assert.equal(previewExternalUrl('https://example.com/4', state, { now: 16_500, userActive: true, minIntervalMs: 0 }), undefined);
});
