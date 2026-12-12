/**
 * Reading a bot's sessions a page at a time (ADR-0200).
 *
 * A server that offers `bots.sessions.page.v1` answers pages from its index.
 * One without it answers only whole lists, so its answer is one page with no
 * next cursor, ordered and filtered here as the server would have.
 */

import type { BotsClient } from '@terminay/client-core';
import type { BotSessionPage, BotSessionSummary } from '@terminay/protocol';
import { activeFirst, isActiveSession, isRememberSession } from './botsModel';

export const BOT_SESSION_PAGES_CAPABILITY = 'bots.sessions.page.v1';
/** Rows a page asks for. */
export const SESSION_PAGE_SIZE = 50;
/** The most rows one read asks for, the server's page limit. */
export const SESSION_READ_MAX = 200;

export type SessionPageFilter = Readonly<{
	origin?: string;
	state?: string;
	search?: string;
	triggerId?: string;
	/** Leave remember sessions out, except `include`. */
	hideRemember?: boolean;
	include?: string;
}>;

export function supportsSessionPages(
	capabilities: readonly string[] | undefined,
): boolean {
	return capabilities?.includes(BOT_SESSION_PAGES_CAPABILITY) === true;
}

export async function readSessionPage(
	client: Pick<BotsClient, 'sessionPage' | 'sessions'>,
	pagesSupported: boolean,
	botId: string,
	filter: SessionPageFilter,
	page: Readonly<{ limit: number; cursor?: string }>,
): Promise<BotSessionPage> {
	if (pagesSupported)
		return client.sessionPage(botId, filter, {
			limit: Math.min(page.limit, SESSION_READ_MAX),
			...(page.cursor === undefined ? {} : { cursor: page.cursor }),
		});
	const { hideRemember, include, ...rest } = filter;
	const all: readonly BotSessionSummary[] = await client.sessions(botId, rest);
	return {
		sessions: activeFirst(
			hideRemember
				? all.filter((s) => !isRememberSession(s) || s.id === include)
				: all,
		),
		cursor: null,
	};
}

/**
 * A bot's recent sessions: every active one and the newest ended ones, no
 * remember session, read from the first page and more only while the last
 * row read is still active.
 */
export async function readRecentSessions(
	client: Pick<BotsClient, 'sessionPage' | 'sessions'>,
	pagesSupported: boolean,
	botId: string,
	count: number,
): Promise<BotSessionSummary[]> {
	const out: BotSessionSummary[] = [];
	let cursor: string | undefined;
	for (;;) {
		const page = await readSessionPage(
			client,
			pagesSupported,
			botId,
			{ hideRemember: true },
			{ limit: cursor === undefined ? count : SESSION_PAGE_SIZE, cursor },
		);
		out.push(...page.sessions);
		const last = out.at(-1);
		if (page.cursor === null || last === undefined || !isActiveSession(last))
			return out;
		cursor = page.cursor;
	}
}

/**
 * The rows after a re-read of the first `head` rows: the new head, then the
 * rows loaded below it that the head does not now hold.
 */
export function mergeHead(
	loaded: readonly BotSessionSummary[],
	head: readonly BotSessionSummary[],
	headSize: number,
): BotSessionSummary[] {
	const ids = new Set(head.map((s) => s.id));
	return [...head, ...loaded.slice(headSize).filter((s) => !ids.has(s.id))];
}

/** Appends a further page, without repeating a row already listed. */
export function appendPage(
	loaded: readonly BotSessionSummary[],
	page: readonly BotSessionSummary[],
): BotSessionSummary[] {
	const ids = new Set(loaded.map((s) => s.id));
	return [...loaded, ...page.filter((s) => !ids.has(s.id))];
}
