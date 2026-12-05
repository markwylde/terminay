import { BOT_MENTION_LIMIT } from '@terminay/protocol';

/** A character an `@` may follow: whitespace or an opening bracket. */
const BEFORE = /[\s([{]/u;
/** A character a mentioned name may be followed by. */
const AFTER = /[\s.,;:!?)\]}'"]/u;

export interface MentionCandidate {
	readonly id: string;
	readonly name: string;
}
export interface ParsedMentions {
	/** Mentioned bots in the order first written, at most the limit. */
	readonly mentions: readonly string[];
	/** Distinct bots written past the limit, in order. */
	readonly overflow: readonly string[];
}

/**
 * The bots a user's post mentions (bot-mentions): `@` at the start or after
 * whitespace or `([{`, then a bot's full name compared case-insensitively,
 * then the end, whitespace or `.,;:!?)]}'"`. The longest matching name wins.
 * The host and unknown names are text.
 */
export function parseMentions(
	text: string,
	bots: readonly MentionCandidate[],
	hostId: string,
): ParsedMentions {
	const named = bots
		.map((bot) => ({ id: bot.id, lower: bot.name.toLocaleLowerCase() }))
		.filter((bot) => bot.lower.length > 0)
		.sort((a, b) => b.lower.length - a.lower.length);
	const lower = text.toLocaleLowerCase();
	const found: string[] = [];
	// Lower-casing can change length for a few scripts; compare on the
	// lowered text throughout, and only use positions within it.
	for (
		let at = lower.indexOf('@');
		at !== -1;
		at = lower.indexOf('@', at + 1)
	) {
		if (at > 0 && !BEFORE.test(lower[at - 1]!)) continue;
		const rest = lower.slice(at + 1);
		const match = named.find(
			(bot) =>
				rest.startsWith(bot.lower) &&
				(rest.length === bot.lower.length ||
					AFTER.test(rest[bot.lower.length]!)),
		);
		if (!match || match.id === hostId || found.includes(match.id)) continue;
		found.push(match.id);
	}
	return {
		mentions: found.slice(0, BOT_MENTION_LIMIT),
		overflow: found.slice(BOT_MENTION_LIMIT),
	};
}
