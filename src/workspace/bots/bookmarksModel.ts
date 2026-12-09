/**
 * Bookmarks of bot messages as the workspace shows them (bot-bookmarks).
 * Pure functions, shared by the chat, the Bookmarks place, the Command Bar and
 * the Home widget.
 */
import type { BotBookmark } from '@terminay/protocol';

export const BOT_BOOKMARKS_CAPABILITY = 'bots.bookmarks.v1';

/** Whether a connection keeps bookmarks. */
export function supportsBookmarks(
	capabilities: readonly string[] | undefined,
): boolean {
	return capabilities?.includes(BOT_BOOKMARKS_CAPABILITY) === true;
}

/** One connection's bookmarks as the workspace last read them. */
export type BookmarkConnection = Readonly<
	| { status: 'loading'; items: readonly BotBookmark[] }
	| { status: 'ready'; items: readonly BotBookmark[]; truncated: boolean }
	| { status: 'unavailable'; items: readonly BotBookmark[]; error: string }
>;

/** A bookmark with the server that keeps it. */
export type ServerBookmark = BotBookmark & Readonly<{ serverId: string }>;

/** What a bookmark is titled: its name, or its excerpt when unnamed. */
export function bookmarkTitle(
	bookmark: Pick<BotBookmark, 'name' | 'excerpt'>,
): string {
	return bookmark.name || bookmark.excerpt || 'Message';
}

/** The line under a named bookmark's title: its excerpt; none when unnamed. */
export function bookmarkExcerptLine(
	bookmark: Pick<BotBookmark, 'name' | 'excerpt'>,
): string | undefined {
	return bookmark.name && bookmark.excerpt ? bookmark.excerpt : undefined;
}

/** The bookmark mark's accessible name and tooltip. */
export function bookmarkMarkLabel(bookmark: Pick<BotBookmark, 'name'>): string {
	return bookmark.name ? `Bookmarked: ${bookmark.name}` : 'Bookmarked';
}

/** A bot's bookmarks by message id. */
export function bookmarksByMessage(
	items: readonly BotBookmark[],
	botId: string,
): ReadonlyMap<string, BotBookmark> {
	const map = new Map<string, BotBookmark>();
	for (const item of items)
		if (item.botId === botId) map.set(item.messageId, item);
	return map;
}

/** One bot's bookmarks, most recently made first, as the server ordered them. */
export function botBookmarks(
	items: readonly BotBookmark[],
	botId: string,
): readonly BotBookmark[] {
	return items.filter((item) => item.botId === botId);
}

/**
 * Every connection's bookmarks, most recently made first. Equal ids on two
 * servers stay apart because each carries its server.
 */
export function allBookmarks(
	connections: ReadonlyMap<string, BookmarkConnection>,
): readonly ServerBookmark[] {
	const all: ServerBookmark[] = [];
	for (const [serverId, connection] of connections)
		for (const item of connection.items) all.push({ ...item, serverId });
	return all.sort(
		(a, b) =>
			b.createdAt - a.createdAt ||
			(a.serverId < b.serverId ? -1 : a.serverId > b.serverId ? 1 : 0) ||
			(a.botId < b.botId ? -1 : a.botId > b.botId ? 1 : 0) ||
			(a.messageId < b.messageId ? -1 : a.messageId > b.messageId ? 1 : 0),
	);
}

/** The bookmarks the Home widget lists: the most recent across servers. */
export function recentBookmarks(
	connections: ReadonlyMap<string, BookmarkConnection>,
	count = 8,
): readonly ServerBookmark[] {
	return allBookmarks(connections).slice(0, count);
}

/** The connections whose bookmarks could not be read. */
export function unavailableBookmarkServers(
	connections: ReadonlyMap<string, BookmarkConnection>,
): readonly string[] {
	return [...connections]
		.filter(([, connection]) => connection.status === 'unavailable')
		.map(([serverId]) => serverId);
}

/** Where a bookmark removal was asked: its toast shows there (rule 32). */
export type BookmarkUndoPlace = 'chat' | 'place';

export const BOOKMARK_UNDO_PLACES: readonly BookmarkUndoPlace[] = ['chat', 'place'];

/** The Undo scope of one bot's bookmark removals asked in one place. */
export function bookmarkUndoScope(
	serverId: string,
	botId: string,
	where: BookmarkUndoPlace,
): string {
	return `bot-bookmarks\u0000${serverId}\u0000${botId}\u0000${where}`;
}

/**
 * Every connection's bookmarks less those whose removal waits on its Undo,
 * wherever it was asked, so a removed bookmark leaves every view at once.
 */
export function withoutHeldBookmarks(
	connections: ReadonlyMap<string, BookmarkConnection>,
	held: readonly Readonly<{ scope: string; key: string }>[],
): ReadonlyMap<string, BookmarkConnection> {
	const gone = new Set<string>();
	for (const removal of held) {
		const [kind, serverId, botId] = removal.scope.split('\u0000');
		if (kind === 'bot-bookmarks')
			gone.add(`${serverId}\u0000${botId}\u0000${removal.key}`);
	}
	if (gone.size === 0) return connections;
	const shown = new Map<string, BookmarkConnection>();
	for (const [serverId, connection] of connections)
		shown.set(serverId, {
			...connection,
			items: connection.items.filter(
				(b) => !gone.has(`${serverId}\u0000${b.botId}\u0000${b.messageId}`),
			),
		});
	return shown;
}
