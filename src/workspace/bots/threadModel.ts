/** Thread helpers for bot Chat. */
import type { BotMessagesClient } from '@terminay/client-core';
import type {
	BotMessage,
	BotMessageDetail,
	BotProfile,
	BotThreadSummary,
	TranscriptItem,
} from '@terminay/protocol';
import { isBotImageMime } from '@terminay/protocol';
import type { BotActionItem } from './botActions';
import { attachmentImagesMarkdown } from './botMarkdown.ts';

/** A message with its whole text, read in as many slices as it takes. */
/** Whether a refusal says the message is gone, not that the read failed.
 * The code does not survive the preload bridge, so the refusal's own words
 * ("Message not found", "Thread not found") count too. */
export function isNotFound(error: unknown): boolean {
	if (typeof error !== 'object' || error === null) return false;
	const { code, message } = error as { code?: unknown; message?: unknown };
	return (
		code === 'not_found' ||
		(typeof message === 'string' &&
			/\b(message|thread) not found\b/i.test(message))
	);
}

/** Full messages for a page; one deleted since the page was listed is left
 * out rather than failing the page. */
export async function fullMessages(
	client: Pick<BotMessagesClient, 'get'>,
	botId: string,
	ids: readonly string[],
): Promise<BotMessage[]> {
	const got = await Promise.all(
		ids.map((id) =>
			fullMessage(client, botId, id).catch((error: unknown) => {
				if (isNotFound(error)) return null;
				throw error;
			}),
		),
	);
	return got.filter((m): m is BotMessage => m !== null);
}

export async function fullMessage(
	client: Pick<BotMessagesClient, 'get'>,
	botId: string,
	id: string,
): Promise<BotMessage> {
	let part: BotMessageDetail = await client.get(botId, id);
	let text = part.text;
	let next = part.nextCursor;
	while (next) {
		part = await client.get(botId, id, next);
		text += part.text;
		next = part.nextCursor;
	}
	return { ...part.message, text };
}

/** How Chat shows a message: the user's with its files, the bot's as Markdown with its images. */
export function messageItem(
	message: BotMessage,
): TranscriptItem | BotActionItem {
	if (message.activity !== undefined)
		return {
			kind: 'action',
			key: message.id,
			text: message.text,
			at: message.createdAt,
			activity: message.activity,
		};
	return message.author === 'user'
		? {
				kind: 'user',
				key: message.id,
				text: message.text,
				attachments: message.attachments,
			}
		: {
				kind: 'agent',
				key: message.id,
				text: [
					message.text,
					attachmentImagesMarkdown(
						message.attachments.filter((a) => isBotImageMime(a.mime)),
					),
				]
					.filter(Boolean)
					.join('\n\n'),
				...(message.mdxRevision === undefined
					? {}
					: { mdxRevision: message.mdxRevision }),
				attachments: message.attachments.filter((a) => !isBotImageMime(a.mime)),
			};
}

/** The IDs of the user messages a banner action posted. */
export function bannerOrigins(
	messages: readonly Pick<BotMessage, 'id' | 'author' | 'origin'>[],
): ReadonlySet<string> {
	return new Set(
		messages
			.filter((m) => m.author === 'user' && m.origin?.kind === 'banner')
			.map((m) => m.id),
	);
}

/** Most faces a reply bar shows. */
export const REPLY_FACE_LIMIT = 4;

/** One face on a reply bar: the user, or a bot by its ID. */
export type ReplyFace =
	| Readonly<{ kind: 'user' }>
	| Readonly<{ kind: 'bot'; botId: string }>;

/**
 * Who a reply bar shows, most recent first: each bot that replied, by its own
 * ID, and the user. A summary without `replyBots` names only the log's bot.
 */
export function replyFaces(
	summary: Pick<BotThreadSummary, 'authors'> &
		Partial<Pick<BotThreadSummary, 'replyBots'>>,
	ownBotId: string,
): ReplyFace[] {
	const botIds =
		summary.replyBots ?? (summary.authors.includes('bot') ? [ownBotId] : []);
	const bots: ReplyFace[] = botIds.map((botId) => ({ kind: 'bot', botId }));
	const faces: ReplyFace[] = !summary.authors.includes('user')
		? bots
		: summary.authors[0] === 'user'
			? [{ kind: 'user' }, ...bots]
			: [...bots, { kind: 'user' }];
	// Only this bot's actions are recorded in its log.
	if (!faces.length) return [{ kind: 'bot', botId: ownBotId }];
	return faces.slice(0, REPLY_FACE_LIMIT);
}

/** "1 reply", "3 replies". */
export function replyCountLabel(count: number): string {
	return `${count} ${count === 1 ? 'reply' : 'replies'}`;
}

/** "1 action", "5 actions". */
export function actionCountLabel(count: number): string {
	return `${count} ${count === 1 ? 'action' : 'actions'}`;
}

/** "3 replies · 5 actions"; a thread with neither has no replies yet. */
export function threadCountLabel(replies: number, actions: number): string {
	const parts = [
		...(replies ? [replyCountLabel(replies)] : []),
		...(actions ? [actionCountLabel(actions)] : []),
	];
	return parts.length ? parts.join(' · ') : 'No replies yet';
}

/**
 * A root's summary as Chat shows it: without its actions while tool calls are
 * hidden, and nothing at all when that leaves the thread empty.
 */
export function shownThread(
	summary: BotThreadSummary | undefined,
	showActions: boolean,
): BotThreadSummary | undefined {
	if (!summary) return undefined;
	const { actions, ...replies } = summary;
	if (showActions && actions) return summary;
	return summary.replyCount ? replies : undefined;
}

/** What happened last in a thread, and when. */
export function threadLatest(
	summary: Pick<BotThreadSummary, 'lastReplyAt' | 'actions'>,
): { kind: 'reply' | 'action'; at: number } | undefined {
	const { lastReplyAt, actions } = summary;
	if (actions && (lastReplyAt === null || actions.lastAt > lastReplyAt))
		return { kind: 'action', at: actions.lastAt };
	return lastReplyAt === null ? undefined : { kind: 'reply', at: lastReplyAt };
}

/**
 * A root's text as one line for a stuck unread-thread pin: Markdown marks
 * dropped and whitespace collapsed. CSS cuts it with an ellipsis. A root with
 * no text names what it carries instead.
 */
export function pinExcerpt(
	text: string,
	attachments: readonly { mime: string }[] = [],
): string {
	const line = text
		.replace(/```[^\n]*\n?/g, ' ')
		.replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
		.replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*+]\s+|\d+[.)]\s+)/gm, '')
		.replace(/\*\*|__|~~|`/g, '')
		.replace(/(^|[\s(])[*_](\S(?:.*?\S)?)[*_](?=[\s).,!?:;]|$)/gm, '$1$2')
		.replace(/\s+/g, ' ')
		.trim();
	if (line) return line;
	if (attachments.length === 0) return '';
	const images = attachments.filter((a) => isBotImageMime(a.mime)).length;
	if (images === attachments.length)
		return images === 1 ? 'Image' : `${images} images`;
	return attachments.length === 1 ? 'File' : `${attachments.length} files`;
}

/** A thread is new to this device when its latest bot reply is past the read position. */
export function threadIsNew(
	summary: Pick<BotThreadSummary, 'lastBotReplySequence'> | undefined,
	readThrough: number | undefined,
): boolean {
	return (
		readThrough !== undefined &&
		summary?.lastBotReplySequence != null &&
		summary.lastBotReplySequence > readThrough
	);
}

/**
 * Whether a thread's latest action is past the read position. This marks the
 * reply bar's action count only: the thread itself is new for its replies.
 */
export function threadActionsNew(
	summary: Pick<BotThreadSummary, 'actions'> | undefined,
	readThrough: number | undefined,
): boolean {
	return (
		readThrough !== undefined &&
		summary?.actions !== undefined &&
		summary.actions.lastSequence > readThrough
	);
}

/**
 * The latest action in the threads of these roots, for this device's read
 * position. Never acknowledged to the server: an action can be later than a
 * bot's reply in a thread this view has not loaded. `floor` as below.
 */
export function actionsThrough(
	messages: readonly Pick<BotMessage, 'sequence' | 'thread'>[],
	floor?: number,
): number {
	return messages.reduce(
		(most, m) =>
			floor === undefined || m.sequence >= floor
				? Math.max(most, m.thread?.actions?.lastSequence ?? 0)
				: most,
		0,
	);
}

/**
 * The latest sequence a view has observed: its messages and their roots'
 * latest replies. Roots older than `floor` (the oldest message of the view's
 * first page) arrived by scrolling back, which acknowledges nothing, so only
 * their own sequence counts.
 */
export function observedThrough(
	messages: readonly Pick<BotMessage, 'sequence' | 'thread'>[],
	floor?: number,
): number | undefined {
	let latest: number | undefined;
	for (const m of messages) {
		const replies =
			floor === undefined || m.sequence >= floor
				? (m.thread?.lastReplySequence ?? 0)
				: 0;
		const at = Math.max(m.sequence, replies);
		if (latest === undefined || at > latest) latest = at;
	}
	return latest;
}

/**
 * User messages whose start failed and still need a warning, oldest first.
 * A failure stays visible until it is dismissed or a later user message in
 * the same list has started an execution.
 */
export function visibleStartFailures<
	T extends Pick<BotMessage, 'author' | 'dispatch'>,
>(ordered: readonly T[]): T[] {
	let laterStarted = false;
	const shown: T[] = [];
	for (let i = ordered.length - 1; i >= 0; i--) {
		const m = ordered[i]!;
		if (m.author !== 'user') continue;
		if (m.dispatch?.state === 'started') laterStarted = true;
		else if (
			m.dispatch?.state === 'failed' &&
			!m.dispatch.dismissed &&
			!laterStarted
		)
			shown.unshift(m);
	}
	return shown;
}

/** The Delete label for a message: a root with replies deletes them too. */
export function deleteLabel(
	message: Pick<BotMessage, 'threadId' | 'thread'>,
): string {
	return !message.threadId && message.thread?.replyCount
		? 'Delete message and replies'
		: 'Delete message';
}

/** How a post by another bot (bot-mentions) names its author. */
export type GuestAuthor = Pick<
	BotProfile,
	'name' | 'colour' | 'avatar' | 'avatarStyle'
>;

/**
 * The posting bot of a guest post, by its current profile. Before the bot
 * list has loaded it is "Bot"; once loaded, a bot missing from it is
 * "Deleted bot". The name is never stored with the post.
 */
export function guestAuthor(
	botId: string,
	bots: readonly BotProfile[] | undefined,
): GuestAuthor {
	const found = bots?.find((b) => b.id === botId);
	if (found) return found;
	return {
		name: bots === undefined ? 'Bot' : 'Deleted bot',
		colour: '',
		avatar: '?',
		avatarStyle: 'character',
	};
}

/** Bot names for IDs, with the same placeholders as a guest author. */
export function botNames(
	ids: readonly string[],
	bots: readonly BotProfile[] | undefined,
): string[] {
	return ids.map((id) => guestAuthor(id, bots).name);
}

/** "Terminay is waiting to answer", "Terminay and Pip are waiting to answer". */
export function waitingLabel(names: readonly string[]): string | undefined {
	if (!names.length) return undefined;
	const list =
		names.length === 1
			? names[0]
			: `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
	return `${list} ${names.length === 1 ? 'is' : 'are'} waiting to answer`;
}

/** What Chat shows about a message beyond its text (bot-mentions). */
export type MessageMeta = Pick<
	BotMessage,
	'authorBotId' | 'mentions' | 'handOver'
> &
	/** The stored text and attachments, before images join the text as Markdown. */
	Partial<Pick<BotMessage, 'text' | 'attachments'>>;
