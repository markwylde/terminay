import assert from 'node:assert/strict';
import test from 'node:test';
import {
	BOT_BOOKMARK_EXCERPT_MAX,
	botBookmark,
	botBookmarkExcerpt,
	normalizeBotBookmarkName,
} from '../dist/index.js';

test('a bookmark name collapses whitespace and is trimmed', () => {
	assert.equal(normalizeBotBookmarkName('  Cache\nbug \t'), 'Cache bug');
	assert.equal(normalizeBotBookmarkName('   '), '');
	assert.equal(normalizeBotBookmarkName(''), '');
});

// @covers bot-bookmarks: Bookmark names
test('a bookmark name is at most 80 code points', () => {
	assert.equal(normalizeBotBookmarkName('a'.repeat(80)), 'a'.repeat(80));
	assert.equal(normalizeBotBookmarkName('a'.repeat(81)), undefined);
	// Astral characters count once each.
	assert.equal(normalizeBotBookmarkName('😀'.repeat(80)), '😀'.repeat(80));
	assert.equal(normalizeBotBookmarkName('😀'.repeat(81)), undefined);
	assert.equal(normalizeBotBookmarkName(7), undefined);
	assert.equal(normalizeBotBookmarkName('a\0b'), undefined);
});

test('an excerpt is one line, cut with an ellipsis, never inside a code point', () => {
	assert.equal(
		botBookmarkExcerpt('Build\n\nfailed  on arm64'),
		'Build failed on arm64',
	);
	const long = botBookmarkExcerpt('x'.repeat(400));
	assert.equal([...long].length, BOT_BOOKMARK_EXCERPT_MAX);
	assert.ok(long.endsWith('…'));
	const emoji = botBookmarkExcerpt('😀'.repeat(200));
	assert.equal([...emoji].length, BOT_BOOKMARK_EXCERPT_MAX);
	assert.ok(!emoji.includes('�'));
	assert.equal(botBookmarkExcerpt('y'.repeat(140)), 'y'.repeat(140));
});

test('a malformed bookmark is rejected', () => {
	const good = {
		botId: 'abcdefabcdef',
		messageId: 'a'.repeat(24),
		name: 'Cache bug',
		excerpt: 'Hello',
		author: 'bot',
		thread: false,
		postedAt: 1,
		createdAt: 2,
		updatedAt: 2,
	};
	assert.deepEqual(botBookmark(good), good);
	assert.equal(botBookmark({ ...good, name: ' padded ' }), undefined);
	assert.equal(botBookmark({ ...good, messageId: 'no pe/..' }), undefined);
	assert.equal(botBookmark({ ...good, author: 'mallory' }), undefined);
	assert.equal(botBookmark({ ...good, threadId: 12 }), undefined);
	assert.equal(botBookmark(null), undefined);
});
