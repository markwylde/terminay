import { isBotAudioMime, isBotImageMime, isBotVideoMime } from './botMessages.js';
/**
 * Bookmarks of bot chat messages and threads (bot-bookmarks). They are kept by
 * the server beside each bot's message log, belong to the user, and are never
 * shown to bots.
 */

/** A bookmark's name is at most this many Unicode code points. */
export const BOT_BOOKMARK_NAME_MAX = 80;
/** A bot holds at most this many bookmarks. */
export const BOT_BOOKMARKS_PER_BOT = 500;
/** A list across every bot returns at most this many bookmarks. */
export const BOT_BOOKMARK_LIST_MAX = 2000;
/** A bookmark's excerpt is at most this many code points, `…` included. */
export const BOT_BOOKMARK_EXCERPT_MAX = 140;

export const BOT_BOOKMARK_OPERATIONS = Object.freeze({
	list: 'bots.bookmarks.list',
	set: 'bots.bookmarks.set',
	remove: 'bots.bookmarks.remove',
});
/** Published with `{botId}` whenever what a bot's bookmark list shows changes. */
export const BOT_BOOKMARK_EVENT = 'bots.bookmarks.changed';

export interface BotBookmark {
	readonly botId: string;
	readonly messageId: string;
	/** The thread root, when the message is a reply. */
	readonly threadId?: string;
	/** Empty when the bookmark is unnamed. */
	readonly name: string;
	/** The message's current text, as a one-line excerpt. */
	readonly excerpt: string;
	readonly author: 'user' | 'bot';
	/** The bot that wrote the message when it is not the log's own bot. */
	readonly authorBotId?: string;
	/** A top-level message that has replies: a bookmark of its thread. */
	readonly thread: boolean;
	/** When the message was posted. */
	readonly postedAt: number;
	/** When the bookmark was made. */
	readonly createdAt: number;
	/** When the bookmark was last changed. */
	readonly updatedAt: number;
}
export interface BotBookmarkList {
	readonly items: readonly BotBookmark[];
	/** More bookmarks exist than the list carries. */
	readonly truncated: boolean;
}

/**
 * A bookmark name as the server keeps it: whitespace runs, line breaks
 * included, become one space and the ends are trimmed. Undefined when the
 * result is longer than {@link BOT_BOOKMARK_NAME_MAX} code points or the value
 * is not a string.
 */
export function normalizeBotBookmarkName(value: unknown): string | undefined {
	if (typeof value !== 'string' || value.includes('\0')) return undefined;
	const name = value.replace(/\s+/gu, ' ').trim();
	return [...name].length > BOT_BOOKMARK_NAME_MAX ? undefined : name;
}

/** What a notification or bookmark says of a post with attachments and no text. */
export const BOT_IMAGE_ONLY_EXCERPT = 'Sent an image';
export const BOT_VIDEO_ONLY_EXCERPT = 'Sent a video';
export const BOT_AUDIO_ONLY_EXCERPT = 'Sent an audio file';
export const BOT_FILE_ONLY_EXCERPT = 'Sent a file';

/** The words for a post that is only attachments, by their types. */
export function botAttachmentOnlyExcerpt(mimes: readonly string[]): string {
	if (mimes.every(isBotImageMime)) return BOT_IMAGE_ONLY_EXCERPT;
	if (mimes.every(isBotVideoMime)) return BOT_VIDEO_ONLY_EXCERPT;
	return mimes.every(isBotAudioMime) ? BOT_AUDIO_ONLY_EXCERPT : BOT_FILE_ONLY_EXCERPT;
}

/**
 * One line of a message's text: whitespace collapsed, cut to
 * {@link BOT_BOOKMARK_EXCERPT_MAX} code points with `…`.
 */
export function botBookmarkExcerpt(text: string): string {
	const line = text.replace(/\s+/gu, ' ').trim();
	const points = [...line];
	return points.length <= BOT_BOOKMARK_EXCERPT_MAX
		? line
		: `${points
				.slice(0, BOT_BOOKMARK_EXCERPT_MAX - 1)
				.join('')
				.trimEnd()}…`;
}

/** A message id: the server mints 24 hex digits; any short safe token is read. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const BOT = /^[a-z0-9]{12}$/;
function time(value: unknown): value is number {
	return Number.isSafeInteger(value) && (value as number) >= 0;
}
/** A bookmark as a server sent it, or undefined when it is malformed. */
export function botBookmark(value: unknown): BotBookmark | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		return undefined;
	const v = value as Record<string, unknown>;
	if (
		typeof v.botId !== 'string' ||
		!BOT.test(v.botId) ||
		typeof v.messageId !== 'string' ||
		!ID.test(v.messageId) ||
		(v.threadId !== undefined &&
			(typeof v.threadId !== 'string' || !ID.test(v.threadId))) ||
		typeof v.name !== 'string' ||
		normalizeBotBookmarkName(v.name) !== v.name ||
		typeof v.excerpt !== 'string' ||
		[...v.excerpt].length > BOT_BOOKMARK_EXCERPT_MAX ||
		(v.author !== 'user' && v.author !== 'bot') ||
		(v.authorBotId !== undefined &&
			(typeof v.authorBotId !== 'string' || !BOT.test(v.authorBotId))) ||
		typeof v.thread !== 'boolean' ||
		!time(v.postedAt) ||
		!time(v.createdAt) ||
		!time(v.updatedAt)
	)
		return undefined;
	return {
		botId: v.botId,
		messageId: v.messageId,
		...(v.threadId !== undefined ? { threadId: v.threadId as string } : {}),
		name: v.name,
		excerpt: v.excerpt,
		author: v.author,
		...(v.authorBotId !== undefined
			? { authorBotId: v.authorBotId as string }
			: {}),
		thread: v.thread,
		postedAt: v.postedAt as number,
		createdAt: v.createdAt as number,
		updatedAt: v.updatedAt as number,
	};
}
