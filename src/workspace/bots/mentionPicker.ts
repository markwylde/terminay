/** The composer's `@` picker and mention highlighting (bot-mentions). */
import {
	type BotMentionCandidate,
	type BotMentionSpan,
	findBotMentions,
} from '@terminay/protocol';

/** At most this many bots are offered at once. */
export const MENTION_PICKER_ROWS = 8;

/** An `@` being typed: where it is and what follows it up to the caret. */
export interface MentionQuery {
	readonly start: number;
	readonly query: string;
}

/**
 * The `@` the caret is typing a name after, if any. It must start the text or
 * follow whitespace or `([{`, as a mention does, and the text after it must
 * stay on one line. A space may be part of the query (names can have spaces);
 * the picker closes once nothing matches it.
 */
export function mentionQuery(
	text: string,
	caret: number,
): MentionQuery | undefined {
	const before = text.slice(0, caret);
	const at = before.lastIndexOf('@');
	if (at === -1) return undefined;
	if (at > 0 && !/[\s([{]/u.test(before[at - 1]!)) return undefined;
	const query = before.slice(at + 1);
	if (/[\n\r]/u.test(query) || query.length > 64) return undefined;
	return { start: at, query };
}

/**
 * The bots offered for a query, best first: names that start with it, then
 * names with a word that starts with it, then names that contain it. The host
 * itself is never offered.
 */
export function mentionMatches<T extends BotMentionCandidate>(
	bots: readonly T[],
	query: string,
	hostId: string,
): T[] {
	const q = query.toLocaleLowerCase();
	const rank = (name: string) => {
		const n = name.toLocaleLowerCase();
		if (n.startsWith(q)) return 0;
		if (n.split(/\s+/u).some((word) => word.startsWith(q))) return 1;
		if (n.includes(q)) return 2;
		return -1;
	};
	return bots
		.filter((bot) => bot.id !== hostId && bot.name.length > 0)
		.map((bot) => ({ bot, rank: rank(bot.name) }))
		.filter((entry) => entry.rank !== -1)
		.sort(
			(a, b) =>
				a.rank - b.rank ||
				a.bot.name.localeCompare(b.bot.name, undefined, {
					sensitivity: 'base',
				}),
		)
		.slice(0, MENTION_PICKER_ROWS)
		.map((entry) => entry.bot);
}

/**
 * The text with the query replaced by `@Name` and a space, and where the
 * caret goes: just after that space. A space already after the caret is
 * reused rather than doubled.
 */
export function insertMention(
	text: string,
	at: MentionQuery,
	caret: number,
	name: string,
): { text: string; caret: number } {
	const after = text.slice(caret);
	const spaced = /^\s/u.test(after) ? after : ` ${after}`;
	const head = `${text.slice(0, at.start)}@${name}`;
	return { text: head + spaced, caret: head.length + 1 };
}

/** A run of text, set apart when it is a mention. */
export interface MentionPiece {
	readonly text: string;
	readonly mention?: string;
}

/** `text` cut at its mentions, for drawing them set apart. */
export function mentionPieces(
	text: string,
	spans: readonly BotMentionSpan[],
): MentionPiece[] {
	const pieces: MentionPiece[] = [];
	let at = 0;
	for (const span of spans) {
		if (span.start > at) pieces.push({ text: text.slice(at, span.start) });
		pieces.push({ text: text.slice(span.start, span.end), mention: span.id });
		at = span.end;
	}
	if (at < text.length) pieces.push({ text: text.slice(at) });
	return pieces;
}

/**
 * The mentions to set apart in a sent message: only bots the server recorded
 * as mentioned, found by their current names. A bot deleted since, or not yet
 * loaded, stays plain text.
 */
export function sentMentionSpans(
	text: string,
	recorded: readonly string[],
	bots: readonly BotMentionCandidate[] | undefined,
): BotMentionSpan[] {
	if (!recorded.length || bots === undefined) return [];
	const ids = new Set(recorded);
	return findBotMentions(
		text,
		bots.filter((bot) => ids.has(bot.id)),
	);
}

/**
 * The mention a Backspace at `caret` should remove whole: one that ends
 * exactly at the caret. Deleting it leaves no half name behind.
 */
export function mentionBefore(
	spans: readonly BotMentionSpan[],
	caret: number,
): BotMentionSpan | undefined {
	return spans.find((span) => span.end === caret);
}
