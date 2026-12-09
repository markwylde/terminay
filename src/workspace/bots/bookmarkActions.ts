import { BotBookmarksClient } from '@terminay/client-core';
import type { BotBookmark } from '@terminay/protocol';
import { undoableRemovals } from '../../shared/undoableRemovals';
import {
	BOOKMARK_UNDO_PLACES,
	bookmarkTitle,
	bookmarkUndoScope,
} from './bookmarksModel';
import { refusalText, type ServerBots } from './useServerBots';

/** The bookmark client of a server that keeps bookmarks, else undefined. */
export function bookmarkClient(
	server: Pick<ServerBots, 'transport' | 'bookmarksSupported'> | undefined,
): BotBookmarksClient | undefined {
	return server?.bookmarksSupported
		? new BotBookmarksClient(server.transport as never)
		: undefined;
}

/** Bookmark a message or rename its bookmark; rejects with words to show. */
export async function saveBookmark(
	serverId: string,
	client: BotBookmarksClient,
	botId: string,
	messageId: string,
	name: string,
): Promise<void> {
	// A removal still waiting on its Undo would delete this bookmark once its
	// toast goes: bookmarking the message again takes that removal back.
	for (const where of BOOKMARK_UNDO_PLACES)
		undoableRemovals.undo(bookmarkUndoScope(serverId, botId, where), messageId);
	try {
		await client.set(botId, messageId, name);
	} catch (cause) {
		throw new Error(refusalText(cause));
	}
}

/**
 * Remove a bookmark the way rule 32 asks: it leaves the view at once, a toast
 * offers Undo, and the server is told only when the toast goes.
 */
export function removeBookmarkWithUndo(
	scope: string,
	client: BotBookmarksClient,
	bookmark: BotBookmark,
): void {
	const title = bookmarkTitle(bookmark);
	const short =
		[...title].length > 40 ? `${[...title].slice(0, 39).join('')}…` : title;
	undoableRemovals.hold({
		scope,
		key: bookmark.messageId,
		text: `Bookmark “${short}” removed.`,
		failedTitle: `Bookmark “${short}” was not removed`,
		commit: async () => {
			try {
				await client.remove(bookmark.botId, bookmark.messageId);
			} catch (cause) {
				throw new Error(refusalText(cause));
			}
		},
	});
}
