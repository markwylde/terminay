import {
	assertJsonValue,
	type JsonValue,
	BOT_BOOKMARK_OPERATIONS as op,
} from '@terminay/protocol';
import type {
	CommandRequest,
	OperationRegistries,
	QueryRequest,
} from '../types.js';
import { assertBotAuthority } from './authority.js';
import type { BotService } from './service.js';
import { object, text } from './store.js';

/**
 * The user's bookmarks of bot messages (bot-bookmarks). Held to bot authority:
 * bot executions, MCP and scoped claims are refused, so no bot ever reads them.
 */
export function createBotBookmarkOperations(
	service: BotService,
): OperationRegistries {
	const payload = (r: QueryRequest | CommandRequest) => {
		assertBotAuthority(r.context);
		return object(r.envelope.payload);
	};
	const bot = (p: Record<string, unknown>) => {
		const botId = text(p.botId, 12, 'bot id');
		service.bots.get(botId);
		return botId;
	};
	const message = (p: Record<string, unknown>) =>
		text(p.messageId, 24, 'message id');
	const json = (v: unknown): JsonValue => {
		const clean = JSON.parse(JSON.stringify(v));
		assertJsonValue(clean);
		return clean;
	};
	return {
		policies: Object.fromEntries(
			Object.values(op).map((name) => [name, { scope: 'write' as const }]),
		),
		queries: {
			[op.list]: async (r) => {
				const p = payload(r);
				return json(
					service.bookmarks(p.botId === undefined ? undefined : bot(p)),
				);
			},
		},
		commands: {
			[op.set]: async (r) => {
				const p = payload(r);
				return {
					result: json(
						await service.setBookmark(
							bot(p),
							message(p),
							p.name === undefined ? '' : p.name,
						),
					),
				};
			},
			[op.remove]: async (r) => {
				const p = payload(r);
				await service.removeBookmark(bot(p), message(p));
				return { result: null };
			},
		},
	};
}
