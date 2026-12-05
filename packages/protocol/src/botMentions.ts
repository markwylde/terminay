/**
 * How `@mentions` are found in a user's post (bot-mentions). The server, the
 * composer and the transcript share these rules, so what is highlighted is
 * what is handed over.
 */

/** A character an `@` may follow: whitespace or an opening bracket. */
const BEFORE = /[\s([{]/u;
/** A character a mentioned name may be followed by. */
const AFTER = /[\s.,;:!?)\]}'"]/u;

export interface BotMentionCandidate {
	readonly id: string;
	readonly name: string;
}

/** One mention: the bot and where `@Name` sits in the text. */
export interface BotMentionSpan {
	readonly id: string;
	/** The `@`. */
	readonly start: number;
	/** Just past the name. */
	readonly end: number;
}

/**
 * Every `@Name` in `text`: `@` at the start or after whitespace or `([{`, then
 * a candidate's full name compared case-insensitively, then the end,
 * whitespace or `.,;:!?)]}'"`. The longest matching name wins. `hostId`'s own
 * name, and names of no candidate, are text. Repeats are all returned.
 */
export function findBotMentions(
	text: string,
	bots: readonly BotMentionCandidate[],
	hostId?: string,
): BotMentionSpan[] {
	const named = bots
		.filter((bot) => bot.name.length > 0)
		.map((bot) => ({ id: bot.id, name: bot.name.toLocaleLowerCase() }))
		.sort((a, b) => b.name.length - a.name.length);
	const spans: BotMentionSpan[] = [];
	for (let at = text.indexOf('@'); at !== -1; at = text.indexOf('@', at + 1)) {
		if (at > 0 && !BEFORE.test(text[at - 1]!)) continue;
		// Compared on the original text, so positions stay its own even where
		// lower-casing would change a string's length.
		const match = named.find((bot) => {
			const end = at + 1 + bot.name.length;
			return (
				text.slice(at + 1, end).toLocaleLowerCase() === bot.name &&
				(end === text.length || AFTER.test(text[end]!))
			);
		});
		if (!match || match.id === hostId) continue;
		const end = at + 1 + match.name.length;
		spans.push({ id: match.id, start: at, end });
		at = end - 1;
	}
	return spans;
}
