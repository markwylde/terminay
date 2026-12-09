import assert from 'node:assert/strict';
import test from 'node:test';
import type { BotBookmark } from '@terminay/protocol';
import {
	allBookmarks,
	type BookmarkConnection,
	bookmarkExcerptLine,
	bookmarkMarkLabel,
	bookmarksByMessage,
	bookmarkTitle,
	botBookmarks,
	recentBookmarks,
	supportsBookmarks,
	unavailableBookmarkServers,
} from './bookmarksModel.ts';

const mark = (over: Partial<BotBookmark>): BotBookmark => ({
	botId: 'bird00000001',
	messageId: 'a'.repeat(24),
	name: '',
	excerpt: 'Build failed on arm64',
	author: 'bot',
	thread: false,
	postedAt: 1,
	createdAt: 10,
	updatedAt: 10,
	...over,
});

test('a bookmark is titled by its name, or its excerpt when unnamed', () => {
	assert.equal(bookmarkTitle(mark({})), 'Build failed on arm64');
	assert.equal(bookmarkTitle(mark({ name: 'Cache bug' })), 'Cache bug');
	assert.equal(bookmarkExcerptLine(mark({})), undefined);
	assert.equal(
		bookmarkExcerptLine(mark({ name: 'Cache bug' })),
		'Build failed on arm64',
	);
	assert.equal(bookmarkMarkLabel(mark({})), 'Bookmarked');
	assert.equal(
		bookmarkMarkLabel(mark({ name: 'Cache bug' })),
		'Bookmarked: Cache bug',
	);
});

test('only a connection advertising the capability offers bookmarks', () => {
	assert.equal(supportsBookmarks(['bots.v1', 'bots.bookmarks.v1']), true);
	assert.equal(supportsBookmarks(['bots.v1']), false);
	assert.equal(supportsBookmarks(undefined), false);
});

test('a bot sees only its own bookmarks', () => {
	const items = [
		mark({ messageId: 'a'.repeat(24) }),
		mark({ botId: 'owl000000001', messageId: 'b'.repeat(24) }),
	];
	assert.deepEqual(
		botBookmarks(items, 'bird00000001').map((b) => b.messageId),
		['a'.repeat(24)],
	);
	assert.deepEqual(
		[...bookmarksByMessage(items, 'owl000000001').keys()],
		['b'.repeat(24)],
	);
});

test('recent bookmarks span servers, newest first, and keep equal ids apart', () => {
	const connections = new Map<string, BookmarkConnection>([
		[
			'a',
			{ status: 'ready', truncated: false, items: [mark({ createdAt: 5 })] },
		],
		[
			'b',
			{ status: 'ready', truncated: false, items: [mark({ createdAt: 9 })] },
		],
		['c', { status: 'unavailable', items: [], error: 'offline' }],
	]);
	assert.deepEqual(
		allBookmarks(connections).map((b) => b.serverId),
		['b', 'a'],
	);
	assert.equal(recentBookmarks(connections, 1).length, 1);
	assert.deepEqual(unavailableBookmarkServers(connections), ['c']);
});
