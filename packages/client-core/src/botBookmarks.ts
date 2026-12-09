import {
	BOT_BOOKMARK_EVENT,
	type BotBookmark,
	type BotBookmarkList,
	botBookmark,
	BOT_BOOKMARK_OPERATIONS as op,
} from '@terminay/protocol';
import type { BotTransport } from './bots.js';

function record(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new TypeError('Invalid bookmark response');
	return value as Record<string, unknown>;
}

/**
 * The user's bookmarks of bot messages (bot-bookmarks), for servers that
 * advertise `bots.bookmarks.v1`. A malformed item is dropped, never shown.
 */
export class BotBookmarksClient {
	constructor(private readonly transport: BotTransport) {}
	/** One bot's bookmarks, or every bot's when no bot is named. */
	async list(botId?: string): Promise<BotBookmarkList> {
		const r = record(
			await this.transport.query(op.list, botId === undefined ? {} : { botId }),
		);
		if (!Array.isArray(r.items)) throw new TypeError('Invalid bookmark list');
		return {
			items: r.items
				.map(botBookmark)
				.filter((b): b is BotBookmark => b !== undefined),
			truncated: r.truncated === true,
		};
	}
	/** Bookmark a message, or rename its bookmark; '' leaves it unnamed. */
	async set(
		botId: string,
		messageId: string,
		name: string,
	): Promise<BotBookmark | undefined> {
		return botBookmark(
			await this.transport.command(op.set, { botId, messageId, name }),
		);
	}
	async remove(botId: string, messageId: string): Promise<void> {
		await this.transport.command(op.remove, { botId, messageId });
	}
	/**
	 * Call `listener` with the bot whose bookmarks changed, or with no bot on
	 * a resync, when every list should be read again.
	 */
	watch(listener: (botId?: string) => void): () => void {
		return this.transport.subscribe(
			BOT_BOOKMARK_EVENT,
			(value) => {
				// A malformed event still prompts a read of every list.
				const botId =
					value && typeof value === 'object'
						? (value as Record<string, unknown>).botId
						: undefined;
				listener(typeof botId === 'string' ? botId : undefined);
			},
			() => listener(),
		);
	}
}
