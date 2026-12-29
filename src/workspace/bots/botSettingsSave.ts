/**
 * Saves a bot's settings one at a time, each on its own (rule 33). The
 * Profile and Agent tabs share one queue per bot, so a save on one tab never
 * carries a name or agent another save is still changing.
 */

import type { BotDraft, BotProfile } from '@terminay/protocol';
import type { ServerBots } from './useServerBots';

/** The newest profile each bot's saves returned, ahead of the projection. */
const lastSaved = new Map<string, BotProfile>();
/** Each bot's saves, in the order they were made. */
const queues = new Map<string, Promise<unknown>>();

/** The newer of a bot's projected profile and the one its last save returned. */
export function newestSaved(bot: BotProfile): BotProfile {
	const mine = lastSaved.get(bot.id);
	// On a tie the save's own answer wins: it is never older.
	return mine !== undefined && mine.updatedAt >= bot.updatedAt ? mine : bot;
}

/**
 * Profile text typed and not saved yet, by `<bot id>:<field>`, with why the
 * server refused it, so leaving Profile never throws it away (rule 33).
 */
export const unsavedText = new Map<
	string,
	Readonly<{ draft: string; refused: string | undefined }>
>();

/**
 * Sends one setting of a bot. The save is built when its turn comes, from
 * the newest saved profile: every save names the bot's name and agent, so
 * they are the newest known unless the patch changes them.
 */
export function saveBotSetting(
	server: Pick<ServerBots, 'client' | 'refreshBot'>,
	current: () => BotProfile,
	patch: Partial<BotDraft> | ((base: BotProfile) => Partial<BotDraft>),
): Promise<BotProfile> {
	const botId = current().id;
	const sent = (queues.get(botId) ?? Promise.resolve()).then(() => {
		const base = newestSaved(current());
		const changes = typeof patch === 'function' ? patch(base) : patch;
		return server.client
			.save({
				...changes,
				id: botId,
				name: changes.name ?? base.name,
				agentId: changes.agentId ?? base.agentId,
			})
			.then((next) => {
				const known = lastSaved.get(botId);
				if (known === undefined || next.updatedAt >= known.updatedAt)
					lastSaved.set(botId, next);
				server.refreshBot(botId);
				return next;
			});
	});
	queues.set(
		botId,
		sent.catch(() => undefined),
	);
	return sent;
}
