import {
	BOT_MENTION_LIMIT,
	type BotMentionCandidate,
	findBotMentions,
} from '@terminay/protocol';

export type MentionCandidate = BotMentionCandidate;
export interface ParsedMentions {
	/** Mentioned bots in the order first written, at most the limit. */
	readonly mentions: readonly string[];
	/** Distinct bots written past the limit, in order. */
	readonly overflow: readonly string[];
}

/**
 * The bots a user's post mentions (bot-mentions), by the shared rules of
 * `findBotMentions`. Each bot counts once; the host and unknown names are text.
 */
export function parseMentions(
	text: string,
	bots: readonly MentionCandidate[],
	hostId: string,
): ParsedMentions {
	const found = [
		...new Set(findBotMentions(text, bots, hostId).map((span) => span.id)),
	];
	return {
		mentions: found.slice(0, BOT_MENTION_LIMIT),
		overflow: found.slice(BOT_MENTION_LIMIT),
	};
}
