import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
} from 'node:fs';
import { join } from 'node:path';
import {
	BOT_BOOKMARK_LIST_MAX,
	BOT_BOOKMARKS_PER_BOT,
	BOT_MESSAGE_UPLOAD_LIMITS,
	type BotBookmark,
	type BotMessage,
	type BotMessageActivity,
	type BotMessageAttachment,
	type BotMessageDetail,
	type BotMessageOrigin,
	type BotMessagePage,
	type BotMessageSearchPage,
	type BotMessageSearchResult,
	type BotMessageSummary,
	BOT_MESSAGE_SEARCH_SNIPPET_CHARS,
	messageWords,
	type BotRuntimeEvent,
	type BotRuntimeEventPage,
	type BotThreadActions,
	type BotThreadSummary,
	botAttachmentLimit,
	botAttachmentType,
	botAttachmentOnlyExcerpt,
	botBookmarkExcerpt,
	botEnvironmentId,
	botMessageActivity,
	botMessageOrigin,
	isBotImageMime,
	normalizeBotBookmarkName,
} from '@terminay/protocol';
import {
	loadCanonicalStateSync,
	writeFileDurablySync,
} from '../durableFile.js';
import { messageMdx } from './messageMdx.js';
import { BotError, object, text } from './store.js';

/** How long an uploaded image waits for the post that references it. */
export const BOT_UPLOAD_STAGING_MS = 15 * 60 * 1000;
interface Staged {
	readonly asset: BotMessageAttachment;
	readonly expiresAt: number;
}
const PAGE_BYTES = 8192,
	STATE_BYTES = 16 * 1024 * 1024,
	MAX_EVENTS = 2000;
interface SearchCursor {
	q: string;
	asOf: number;
	last: [createdAt: number, botId: string, sequence: number] | null;
}
interface Row extends BotMessage {
	change: number;
	deleted: boolean;
	/**
	 * An action's latest repeat, as the sequence of its event. The row keeps
	 * its own `sequence` and `change`, on which open pages depend.
	 */
	readonly folded?: number;
	/** The source of the message's MDX, on its latest row only. */
	readonly mdx?: string;
}
interface State {
	version: 1;
	secret: string;
	epoch: string;
	sequence: number;
	rows: Row[];
	events: BotRuntimeEvent[];
	keys: Record<string, { hash: string; id: string }>;
	imported: boolean;
	/**
	 * Latest sequence whose bot posts are acknowledged, shared by every client.
	 * Missing in state written before acknowledgement existed; it then reads as
	 * the sequence at load, so history raises nothing.
	 */
	acknowledged?: number;
	/** When history was last cleared; nothing older may be re-posted. */
	clearedAt?: number;
	/**
	 * The user's bookmarks of messages in this log (bot-bookmarks). Never part
	 * of a runtime event or anything a bot reads. Missing means none.
	 */
	bookmarks?: StoredBookmark[];
}
/** A bookmark as kept in the state file; the rest is derived when listed. */
interface StoredBookmark {
	messageId: string;
	threadId?: string;
	name: string;
	createdAt: number;
	updatedAt: number;
}
function storedBookmark(value: unknown): StoredBookmark {
	const b = object(value);
	if (
		typeof b.messageId !== 'string' ||
		!/^[a-f0-9]{24}$/.test(b.messageId) ||
		(b.threadId !== undefined &&
			(typeof b.threadId !== 'string' || !/^[a-f0-9]{24}$/.test(b.threadId))) ||
		typeof b.name !== 'string' ||
		normalizeBotBookmarkName(b.name) !== b.name ||
		!Number.isSafeInteger(b.createdAt) ||
		(b.createdAt as number) < 0 ||
		!Number.isSafeInteger(b.updatedAt) ||
		(b.updatedAt as number) < 0
	)
		throw new Error('Invalid stored bookmark');
	return b as unknown as StoredBookmark;
}

/** One bot's unacknowledged posts, as its notification shows them. */
export interface BotUnacknowledgedPosts {
	readonly count: number;
	readonly body: string;
	readonly raisedAt: number;
	readonly throughSequence: number;
}

export {
	BOT_AUDIO_ONLY_EXCERPT,
	BOT_FILE_ONLY_EXCERPT,
	BOT_IMAGE_ONLY_EXCERPT,
	BOT_VIDEO_ONLY_EXCERPT,
} from '@terminay/protocol';
function attachmentOnlyExcerpt(
	attachments: readonly BotMessageAttachment[],
): string {
	return botAttachmentOnlyExcerpt(attachments.map((a) => a.mime));
}
const EXCERPT_CHARS = 280;
interface Cursor {
	botId: string;
	epoch: string;
	kind: string;
	filter: string;
	through: number;
	position: number;
	revision?: number;
	afterId?: string;
}
export interface MessagePageOptions {
	cursor?: string;
	limit?: number;
	search?: string;
	/** A root's ID: list that thread's replies instead of top-level messages. */
	threadId?: string;
	/** False leaves recorded Terminay actions out (briefings). */
	actions?: boolean;
	/**
	 * Excerpt bounds in UTF-8 bytes, by author. Briefings give user messages
	 * more; runtime tools keep the default 256/256.
	 */
	excerptBytes?: { readonly user: number; readonly bot: number };
	/** The page's byte budget; briefings pass their own. Default 6.5 KiB. */
	pageBytes?: number;
}
/** How many posts a bot's log holds, leaving action entries out. */
export interface BotMessageCounts {
	readonly total: number;
	readonly lastHour: number;
	readonly lastDay: number;
}
/** A Terminay action to record; `text` is its description (ADR-0134). */
export interface BotActionRecord {
	readonly text: string;
	readonly tool: string;
	readonly outcome: BotMessageActivity['outcome'];
	readonly reason?: string;
	readonly target?: BotMessageActivity['target'];
}
/** Most action entries one bot's log keeps (ADR-0134). */
export const BOT_MAX_ACTIONS = 2000;
const ACTION_TEXT_BYTES = 512,
	ACTION_REASON_BYTES = 200;
/** The longest prefix of `value` within `limit` bytes, cut on a UTF-8 boundary. */
export function utf8(value: string, limit: number): string {
	const bytes = Buffer.from(value);
	let end = Math.max(0, Math.min(bytes.length, Math.floor(limit)));
	while (end > 0 && end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end--;
	return bytes.subarray(0, end).toString('utf8');
}
/** Text around the first match of `needle` (lower case), whitespace collapsed,
 * at most BOT_MESSAGE_SEARCH_SNIPPET_CHARS long, with the match's place in it. */
export function searchSnippet(
	body: string,
	needle: string,
): { snippet: string; matchStart: number; matchLength: number } {
	const flat = body.replace(/\s+/g, ' ').trim(),
		query = needle.replace(/\s+/g, ' ').trim(),
		max = BOT_MESSAGE_SEARCH_SNIPPET_CHARS;
	// Lower-case one character at a time, remembering where each lower-cased
	// unit came from: some characters change length (İ becomes i̇).
	// `from` and `to` give the original character each lower-cased unit is in.
	let lower = '';
	const from: number[] = [];
	const to: number[] = [];
	for (let i = 0; i < flat.length; ) {
		const char = String.fromCodePoint(flat.codePointAt(i)!);
		const folded = char.toLocaleLowerCase();
		for (let unit = 0; unit < folded.length; unit++) {
			from.push(i);
			to.push(i + char.length);
		}
		lower += folded;
		i += char.length;
	}
	const found = query === '' ? -1 : lower.indexOf(query);
	const at = found === -1 ? 0 : from[found]!;
	let length = found === -1 ? 0 : to[found + query.length - 1]! - at;
	if (flat.length <= max)
		return { snippet: flat, matchStart: at, matchLength: length };
	// Some context before the match, the rest after it.
	let start = Math.max(0, Math.min(at - 40, flat.length - (max - 1)));
	if (start > 0 && start >= at) start = at;
	const lead = start > 0 ? '…' : '';
	const room = max - lead.length;
	let end = start + room;
	const tail = end < flat.length ? '…' : '';
	if (tail) end -= 1;
	// Never cut a surrogate pair.
	if (start > 0 && /[\udc00-\udfff]/.test(flat[start] ?? '')) start += 1;
	if (end < flat.length && /[\ud800-\udbff]/.test(flat[end - 1] ?? '')) end -= 1;
	const snippet = lead + flat.slice(start, end) + tail;
	const matchStart = lead.length + at - start;
	length = Math.max(0, Math.min(length, lead.length + (end - start) - matchStart));
	// A highlight cut short never ends inside a character.
	if (length > 0 && /[\ud800-\udbff]/.test(snippet[matchStart + length - 1] ?? ''))
		length -= 1;
	return { snippet, matchStart, matchLength: length };
}
function id(value: unknown): string {
	if (typeof value !== 'string' || !/^[a-f0-9]{24}$/.test(value))
		throw new BotError('validation', 'Invalid message or attachment ID');
	return value;
}
function digest(value: string): string {
	return createHmac('sha256', 'terminay-message-content')
		.update(value)
		.digest('hex');
}
const BOT_ID = /^[a-z0-9]{12}$/;
function isBotId(value: unknown): value is string {
	return typeof value === 'string' && BOT_ID.test(value);
}
/** Only a message's latest row keeps its MDX, so edits and deletes leave none behind. */
function withoutOldMdx(rows: State['rows']): State['rows'] {
	const last = new Map(rows.map((row) => [row.id, row]));
	return rows.map((row) => {
		if (row.mdx === undefined || last.get(row.id) === row) return row;
		const { mdx: _, ...rest } = row;
		return rest;
	});
}
/** Rows kept for a message its bot edits: the first and the latest ones. */
const KEPT_BOT_REVISIONS = 8;
function botIdList(value: unknown): boolean {
	return (
		Array.isArray(value) &&
		value.length <= 64 &&
		value.every(isBotId) &&
		new Set(value).size === value.length
	);
}
/** Who wrote a post beyond `author`: a guest bot, or a user's mentions. */
export interface BotPostProvenance {
	/** A bot posting in another bot's channel (ADR-0177). */
	readonly authorBotId?: string;
	/** Bots a user's post mentions, in order, and those past the limit. */
	readonly mentions?: readonly string[];
	readonly mentionsOverflow?: readonly string[];
	/** Only the server's banner action path passes one (bot-banner). */
	readonly origin?: BotMessageOrigin;
	/** Shown under a bot's own post (bot-live-messages). */
	readonly mdx?: string;
}
function parse(value: unknown): State {
	const d = object(value);
	if (
		d.version !== 1 ||
		typeof d.secret !== 'string' ||
		!Array.isArray(d.rows) ||
		!Array.isArray(d.events) ||
		typeof d.epoch !== 'string' ||
		!Number.isSafeInteger(d.sequence) ||
		(d.acknowledged !== undefined &&
			(!Number.isSafeInteger(d.acknowledged) ||
				(d.acknowledged as number) < 0)) ||
		(d.clearedAt !== undefined && !Number.isSafeInteger(d.clearedAt)) ||
		(d.bookmarks !== undefined && !Array.isArray(d.bookmarks))
	)
		throw new BotError('state_unreadable', 'Invalid bot communication state');
	// A malformed bookmark is dropped, never allowed to make the log unreadable.
	if (Array.isArray(d.bookmarks))
		d.bookmarks = d.bookmarks.filter((raw) => {
			try {
				storedBookmark(raw);
				return true;
			} catch {
				return false;
			}
		});
	for (const raw of d.rows) {
		const r = object(raw);
		id(r.id);
		botEnvironmentId(r.botId);
		// Messages once held a small piece of HTML; they show their text alone.
		delete r.widget;
		text(r.text, 65536, 'stored message', true);
		if (
			!Number.isSafeInteger(r.revision) ||
			!Number.isSafeInteger(r.sequence) ||
			!Number.isSafeInteger(r.change) ||
			!Array.isArray(r.attachments) ||
			(r.folded !== undefined && !Number.isSafeInteger(r.folded)) ||
			(r.threadId !== undefined &&
				(typeof r.threadId !== 'string' ||
					!/^[a-f0-9]{24}$/.test(r.threadId))) ||
			(r.mdx !== undefined &&
				(r.author !== 'bot' ||
					typeof r.mdx !== 'string' ||
					!Number.isSafeInteger(r.mdxRevision))) ||
			(r.activity !== undefined &&
				(r.author !== 'bot' || botMessageActivity(r.activity) === undefined)) ||
			(r.origin !== undefined &&
				(r.author !== 'user' || botMessageOrigin(r.origin) === undefined)) ||
			(r.authorBotId !== undefined &&
				(r.author !== 'bot' || !isBotId(r.authorBotId))) ||
			(r.mentions !== undefined &&
				(r.author !== 'user' || !botIdList(r.mentions))) ||
			(r.mentionsOverflow !== undefined &&
				(r.author !== 'user' || !botIdList(r.mentionsOverflow)))
		)
			throw new Error('Invalid stored message');
	}
	return d as unknown as State;
}
/** Low-frequency communication state; provider token updates never write here.
 * Atomic snapshots are bounded to 16 MiB, including revision history. */
export class BotMessageStore extends EventEmitter {
	private states = new Map<string, State>();
	/** What each bot's bookmark list last showed, to emit only on a change. */
	private bookmarkShown = new Map<string, string>();
	/** In memory: a restart drops staging, and load prunes the orphaned blobs. */
	private staging = new Map<string, Map<string, Staged>>();
	constructor(
		private readonly root: string,
		private readonly now = Date.now,
	) {
		super();
		mkdirSync(root, { recursive: true, mode: 0o700 });
	}
	private directory(botId: string): string {
		return join(this.root, botEnvironmentId(botId));
	}
	private state(botId: string): State {
		botEnvironmentId(botId);
		let s = this.states.get(botId);
		if (s) return s;
		const directory = this.directory(botId);
		mkdirSync(directory, { recursive: true, mode: 0o700 });
		const loaded = loadCanonicalStateSync(
			join(directory, 'messages.json'),
			'bot-messages',
			{ validate: parse },
		);
		s = loaded ?? {
			version: 1,
			secret: randomBytes(32).toString('hex'),
			epoch: randomBytes(16).toString('hex'),
			sequence: 0,
			rows: [],
			events: [],
			keys: {},
			imported: false,
			acknowledged: 0,
		};
		if (s.acknowledged === undefined) s.acknowledged = s.sequence;
		if (!loaded)
			writeFileDurablySync(
				join(directory, 'messages.json'),
				JSON.stringify(s),
				{ mode: 0o600 },
			);
		// A bookmark whose message is gone, which a build without bookmarks
		// can leave behind, is dropped on load without announcing anything.
		if (s.bookmarks?.length) {
			const live = new Set(this.latest(s).map((r) => r.id));
			const kept = s.bookmarks.filter((b) => live.has(b.messageId));
			if (kept.length !== s.bookmarks.length) {
				s = { ...s, bookmarks: kept };
				writeFileDurablySync(
					join(directory, 'messages.json'),
					JSON.stringify(s),
					{ keepPrevious: true, mode: 0o600 },
				);
			}
		}
		this.states.set(botId, s);
		this.bookmarkShown.set(botId, this.bookmarkSignature(botId, s));
		if (loaded) this.pruneAttachments(botId);
		return s;
	}
	private save(
		botId: string,
		next: State,
		event: 'changed' | 'acknowledged' | 'bookmarks' = 'changed',
	): void {
		// A bookmark never outlives its message: whatever removed the message
		// removes its bookmark in the same write.
		if (next.bookmarks?.length) {
			const live = new Set(this.latest(next).map((r) => r.id));
			next = {
				...next,
				bookmarks: next.bookmarks.filter((b) => live.has(b.messageId)),
			};
		}
		next = { ...next, rows: withoutOldMdx(next.rows) };
		const bytes = JSON.stringify(next);
		if (Buffer.byteLength(bytes) > STATE_BYTES)
			throw new BotError(
				'resource',
				'Bot communication storage is full; clear history before adding more',
			);
		writeFileDurablySync(join(this.directory(botId), 'messages.json'), bytes, {
			keepPrevious: true,
			mode: 0o600,
		});
		this.states.set(botId, next);
		if (event !== 'bookmarks') this.emit(event, botId);
		const shown = this.bookmarkSignature(botId, next);
		if (event === 'bookmarks' || shown !== this.bookmarkShown.get(botId)) {
			this.bookmarkShown.set(botId, shown);
			this.emit('bookmarks', botId);
		}
	}
	private change(
		s: State,
		type: string,
		subjectId: string,
		revision: number,
	): number {
		const sequence = ++s.sequence;
		s.events.push({ sequence, type, subjectId, revision, at: this.now() });
		if (s.events.length > MAX_EVENTS)
			s.events.splice(0, s.events.length - MAX_EVENTS);
		return sequence;
	}
	private latest(s: State, through = s.sequence): Row[] {
		const latest = new Map<string, Row>();
		for (const row of s.rows)
			if (row.change <= through) latest.set(row.id, row);
		return [...latest.values()]
			.filter((r) => !r.deleted)
			.sort((a, b) => b.sequence - a.sequence);
	}
	/** The current stored row of a message, never a public copy. */
	private row(s: State, messageId: string): Row {
		id(messageId);
		const row = this.latest(s).find((r) => r.id === messageId);
		if (!row) throw new BotError('not_found', 'Message not found');
		return row;
	}
	/** Every root's thread summary, derived from its replies and actions. */
	private threads(rows: readonly Row[]): Map<string, BotThreadSummary> {
		const found = new Map<string, Row[]>();
		// A recorded action in a thread is shown there but is not a reply.
		const actions = new Map<string, BotThreadActions>();
		for (const row of rows)
			if (row.threadId && row.activity !== undefined) {
				const seen = actions.get(row.threadId),
					sequence = row.folded ?? row.sequence,
					latest = seen === undefined || sequence > seen.lastSequence;
				actions.set(row.threadId, {
					count: (seen?.count ?? 0) + row.activity.count,
					lastAt: latest ? row.updatedAt : seen.lastAt,
					lastSequence: latest ? sequence : seen.lastSequence,
				});
				if (!found.has(row.threadId)) found.set(row.threadId, []);
			} else if (row.threadId) {
				const replies = found.get(row.threadId) ?? [];
				replies.push(row);
				found.set(row.threadId, replies);
			}
		const summaries = new Map<string, BotThreadSummary>();
		for (const [root, replies] of found) {
			replies.sort((a, b) => b.sequence - a.sequence);
			const authors: ('user' | 'bot')[] = [];
			const replyBots: string[] = [];
			for (const reply of replies) {
				if (!authors.includes(reply.author)) authors.push(reply.author);
				const bot =
					reply.author === 'bot' ? (reply.authorBotId ?? reply.botId) : null;
				if (bot !== null && !replyBots.includes(bot)) replyBots.push(bot);
			}
			const recorded = actions.get(root);
			summaries.set(root, {
				replyCount: replies.length,
				lastReplyAt: replies[0]?.createdAt ?? null,
				lastReplySequence: replies[0]?.sequence ?? null,
				lastBotReplySequence:
					replies.find((r) => r.author === 'bot')?.sequence ?? null,
				authors,
				replyBots,
				...(recorded ? { actions: recorded } : {}),
			});
		}
		return summaries;
	}
	private cursor(s: State, c: Cursor): string {
		const body = Buffer.from(JSON.stringify(c)).toString('base64url');
		return (
			body + '.' + createHmac('sha256', s.secret).update(body).digest('hex')
		);
	}
	private decode(
		botId: string,
		raw: string,
		kind: string,
		filter = '',
	): Cursor {
		const s = this.state(botId);
		if (typeof raw !== 'string' || raw.length > 4096)
			throw new BotError('validation', 'Invalid cursor');
		const [body, mac, ...extra] = raw.split('.');
		const expected = createHmac('sha256', s.secret)
			.update(body ?? '')
			.digest('hex');
		const a = Buffer.from(mac ?? ''),
			b = Buffer.from(expected);
		if (extra.length || a.length !== b.length || !timingSafeEqual(a, b))
			throw new BotError('validation', 'Invalid cursor');
		let c: Cursor;
		try {
			c = JSON.parse(Buffer.from(body!, 'base64url').toString());
		} catch {
			throw new BotError('validation', 'Invalid cursor');
		}
		if (
			c.botId !== botId ||
			c.epoch !== s.epoch ||
			c.kind !== kind ||
			c.filter !== filter ||
			!Number.isSafeInteger(c.through) ||
			!Number.isSafeInteger(c.position) ||
			c.position < 0 ||
			c.through > s.sequence
		)
			throw new BotError(
				'conflict',
				'Cursor expired or belongs to another query; reload history',
			);
		return c;
	}
	sequence(botId: string): number {
		return this.state(botId).sequence;
	}
	epoch(botId: string): string {
		return this.state(botId).epoch;
	}
	eventCursor(botId: string, after = this.state(botId).sequence): string {
		const s = this.state(botId);
		return this.cursor(s, {
			botId,
			epoch: s.epoch,
			kind: 'events',
			filter: '',
			through: s.sequence,
			position: after,
		});
	}
	count(botId: string): number {
		return this.latest(this.state(botId)).length;
	}
	acknowledgedSequence(botId: string): number {
		const s = this.state(botId);
		return s.acknowledged ?? s.sequence;
	}
	/**
	 * Acknowledge bot posts through the sequence a client observed. Monotonic and
	 * clamped to the current sequence; a post after it stays unacknowledged.
	 * Writes nothing when it does not advance.
	 */
	acknowledge(botId: string, throughSequence: number): number {
		if (!Number.isSafeInteger(throughSequence) || throughSequence < 0)
			throw new BotError('validation', 'Invalid sequence');
		const s = this.state(botId),
			current = s.acknowledged ?? s.sequence,
			target = Math.min(throughSequence, s.sequence);
		if (target <= current) return current;
		this.save(botId, { ...s, acknowledged: target }, 'acknowledged');
		return target;
	}
	/** The bot's posts after its acknowledged sequence, or none. */
	unacknowledged(botId: string): BotUnacknowledgedPosts | undefined {
		const s = this.state(botId),
			through = s.acknowledged ?? s.sequence,
			posts = this.latest(s).filter(
				(row) =>
					row.author === 'bot' &&
					row.activity === undefined &&
					row.sequence > through,
			);
		const latest = posts[0];
		if (latest === undefined) return undefined;
		const words = messageWords(latest.text).replace(/\s+/gu, ' ').trim();
		return {
			count: posts.length,
			body:
				words.length > 0
					? [...words].slice(0, EXCERPT_CHARS).join('')
					: attachmentOnlyExcerpt(latest.attachments),
			raisedAt: latest.createdAt,
			throughSequence: latest.sequence,
		};
	}
	post(
		botId: string,
		author: 'user' | 'bot',
		body: string,
		executionId: string | null,
		key: string,
		attachments: readonly BotMessageAttachment[] = [],
		uploads: readonly string[] = [],
		threadId?: string,
		provenance: BotPostProvenance = {},
	): BotMessage {
		text(body, 65536, 'message', true);
		if (threadId !== undefined) id(threadId);
		const { authorBotId, mentions, mentionsOverflow, origin, mdx } =
			provenance;
		if (mdx !== undefined) {
			if (author !== 'bot' || authorBotId !== undefined)
				throw new BotError(
					'validation',
					"Only a bot's post in its own channel can carry mdx",
				);
			messageMdx(mdx);
			if (!body.trim())
				throw new BotError('validation', 'A message with mdx needs text');
		}
		if (
			origin !== undefined &&
			(author !== 'user' || !botMessageOrigin(origin))
		)
			throw new BotError('validation', 'Invalid message origin');
		if (
			(authorBotId !== undefined &&
				(author !== 'bot' || !isBotId(authorBotId) || authorBotId === botId)) ||
			(mentions !== undefined && (author !== 'user' || !botIdList(mentions))) ||
			(mentionsOverflow !== undefined &&
				(author !== 'user' || !botIdList(mentionsOverflow)))
		)
			throw new BotError('validation', 'Invalid message provenance');
		if (!body.trim() && !attachments.length && !uploads.length)
			throw new BotError('validation', 'Message cannot be empty');
		text(key, 256, 'idempotency key');
		if (attachments.length + uploads.length > 4)
			throw new BotError('validation', 'At most four attachments per message');
		// Lazy expiry: a post also discards expired staged images.
		if (this.staging.has(botId)) this.pruneAttachments(botId);
		const s = this.state(botId),
			hash = digest(
				JSON.stringify({
					...(uploads.length
						? { author, body, executionId, uploads }
						: { author, body, executionId, attachments }),
					// Only a reply names a thread, so earlier keys hash as before.
					...(threadId === undefined ? {} : { threadId }),
					// Likewise only a guest post names its author bot. Mentions are
					// derived from the body, so they never change the hash.
					...(authorBotId === undefined ? {} : { authorBotId }),
					...(origin === undefined ? {} : { origin }),
					...(mdx === undefined ? {} : { mdx }),
				}),
			),
			prior = s.keys[key];
		// Replay first: a retried post succeeds even after its uploads were consumed.
		if (prior) {
			if (prior.hash !== hash)
				throw new BotError(
					'conflict',
					'Idempotency key was already used with different content',
				);
			return this.get(botId, prior.id);
		}
		// Resolved only for a new post: a replay above still succeeds after the
		// message it named was deleted. Threads are one level deep.
		let root: string | undefined;
		if (threadId !== undefined) {
			const target = this.latest(s).find((r) => r.id === threadId);
			// A recorded Terminay action is not a message to reply to.
			if (!target || target.activity !== undefined)
				throw new BotError('not_found', 'Thread not found');
			root = target.threadId ?? target.id;
		}
		if (uploads.length)
			attachments = [...attachments, ...this.staged(botId, uploads)];
		if (
			this.latest(s).filter((r) => r.activity === undefined).length >= 10000 ||
			Object.keys(s.keys).length >= 20000
		)
			throw new BotError('resource', 'Message history limit reached');
		const next = structuredClone(s),
			messageId = randomBytes(12).toString('hex'),
			change = this.change(next, 'message.posted', messageId, 1);
		const row: Row = {
			id: messageId,
			botId,
			sequence: change,
			revision: 1,
			author,
			executionId,
			createdAt: this.now(),
			updatedAt: this.now(),
			text: body,
			...(mdx === undefined ? {} : { mdx, mdxRevision: 1 }),
			attachments: [...attachments],
			...(root ? { threadId: root } : {}),
			...(authorBotId ? { authorBotId } : {}),
			...(mentions?.length ? { mentions: [...mentions] } : {}),
			...(mentionsOverflow?.length
				? { mentionsOverflow: [...mentionsOverflow] }
				: {}),
			...(origin ? { origin: botMessageOrigin(origin)! } : {}),
			...(author === 'user'
				? { dispatch: { state: 'pending' as const, executionId: null } }
				: {}),
			change,
			deleted: false,
		};
		next.rows.push(row);
		if (root)
			this.change(next, 'message.thread', root, this.row(next, root).revision);
		next.keys[key] = { hash, id: messageId };
		// A user posting has read what came before it.
		if (author === 'user') next.acknowledged = change;
		this.save(botId, next);
		// Consumed only once persisted: a failed save leaves every token usable.
		for (const token of uploads) this.staging.get(botId)?.delete(token);
		return this.public(row);
	}
	/**
	 * Record one Terminay action of an execution (ADR-0134). When the newest
	 * entry in the same place (the top level, or the thread) is the same action
	 * of the same execution, with the same text, outcome, reason and target, it
	 * is folded into that entry instead.
	 */
	recordActivity(
		botId: string,
		executionId: string | null,
		action: BotActionRecord,
		/** A thread root: record the entry in that thread. */
		threadId?: string,
	): BotMessage {
		if (threadId !== undefined) {
			id(threadId);
			const root = this.latest(this.state(botId)).find(
				(r) => r.id === threadId,
			);
			if (!root || root.threadId || root.activity !== undefined)
				throw new BotError('not_found', 'Thread not found');
		}
		const body = utf8(
			action.text.replace(/\s+/gu, ' ').trim(),
			ACTION_TEXT_BYTES,
		);
		const reason =
			action.reason === undefined
				? undefined
				: utf8(action.reason.replace(/\s+/gu, ' ').trim(), ACTION_REASON_BYTES);
		const activity = botMessageActivity({
			tool: action.tool,
			outcome: action.outcome,
			...(reason ? { reason } : {}),
			...(action.target ? { target: action.target } : {}),
			count: 1,
		});
		if (!body || activity === undefined)
			throw new BotError('validation', 'Invalid Terminay action');
		const s = this.state(botId),
			newest = this.latest(s).find((r) => r.threadId === threadId),
			same =
				newest?.activity !== undefined &&
				newest.executionId === executionId &&
				newest.text === body &&
				newest.activity.tool === activity.tool &&
				newest.activity.outcome === activity.outcome &&
				newest.activity.reason === activity.reason &&
				JSON.stringify(newest.activity.target ?? null) ===
					JSON.stringify(activity.target ?? null);
		const next = structuredClone(s);
		/** Tell readers of these roots that their thread summary changed. */
		const announce = (roots: Iterable<string>) => {
			for (const rootId of roots) {
				const root = this.latest(next).find((r) => r.id === rootId);
				if (root) this.change(next, 'message.thread', root.id, root.revision);
			}
		};
		if (same) {
			// In place: an action keeps no revision history, so repeats cost no
			// storage. It keeps its place in the log.
			const row: Row = {
				...structuredClone(newest),
				activity: {
					...activity,
					count: Math.min(newest.activity!.count + 1, 1_000_000),
				},
				revision: newest.revision + 1,
				updatedAt: this.now(),
				folded: this.change(
					next,
					'action.recorded',
					newest.id,
					newest.revision + 1,
				),
			};
			next.rows = next.rows.map((r) => (r.id === newest.id ? row : r));
			if (threadId) announce([threadId]);
			this.save(botId, next);
			return this.public(row);
		}
		const messageId = randomBytes(12).toString('hex'),
			change = this.change(next, 'action.recorded', messageId, 1);
		const row: Row = {
			id: messageId,
			botId,
			sequence: change,
			revision: 1,
			author: 'bot',
			executionId,
			createdAt: this.now(),
			updatedAt: this.now(),
			text: body,
			attachments: [],
			activity,
			...(threadId ? { threadId } : {}),
			change,
			deleted: false,
		};
		next.rows.push(row);
		// The oldest actions go first; a message is never removed for one.
		const actions = this.latest(next).filter((r) => r.activity !== undefined);
		const dropped = actions.slice(BOT_MAX_ACTIONS);
		if (dropped.length) {
			const gone = new Set(dropped.map((r) => r.id));
			next.rows = next.rows.filter((r) => !gone.has(r.id));
		}
		announce(
			new Set(
				[row, ...dropped].flatMap((r) => (r.threadId ? [r.threadId] : [])),
			),
		);
		this.save(botId, next);
		return this.public(row);
	}
	private public(row: Row, thread?: BotThreadSummary): BotMessage {
		// The MDX itself is read on its own: it does not fit a bounded answer.
		const { change: _, deleted: __, mdx: ___, folded: ____, ...message } = row;
		return structuredClone(thread ? { ...message, thread } : message);
	}
	/**
	 * The posts before a message in the same place, oldest first: the top
	 * level, or the message's thread (its root and replies). Actions are left
	 * out. Used for a remember execution's context (ADR-0152).
	 */
	before(
		botId: string,
		messageId: string,
		limit: number,
	): { readonly author: 'user' | 'bot'; readonly text: string }[] {
		const s = this.state(botId),
			message = this.row(s, messageId),
			thread = message.threadId;
		return this.latest(s)
			.filter(
				(r) =>
					r.sequence < message.sequence &&
					r.activity === undefined &&
					(thread ? r.id === thread || r.threadId === thread : !r.threadId),
			)
			.slice(0, Math.max(0, limit))
			.reverse()
			.map((r) => ({ author: r.author, text: r.text }));
	}
	/**
	 * Whether this execution posted to chat (ADR-0163): any bot message of it,
	 * deleted ones included, action entries excluded.
	 */
	hasPost(botId: string, executionId: string): boolean {
		return this.state(botId).rows.some(
			(r) =>
				r.executionId === executionId &&
				r.author === 'bot' &&
				r.activity === undefined,
		);
	}
	/**
	 * Whether another bot's reply, posted by one of these executions, is in
	 * the thread now: deleted replies and action entries do not count.
	 */
	hasGuestReply(
		botId: string,
		threadId: string,
		executionIds: readonly string[],
	): boolean {
		// Asking never creates a message log for a bot without one.
		if (!this.hasState(botId)) return false;
		return this.latest(this.state(botId)).some(
			(r) =>
				r.threadId === threadId &&
				r.authorBotId !== undefined &&
				r.activity === undefined &&
				r.executionId !== null &&
				executionIds.includes(r.executionId),
		);
	}
	/** Whether the log holds an action entry of this execution with this tool. */
	hasActivity(botId: string, executionId: string, tool: string): boolean {
		return this.latest(this.state(botId)).some(
			(r) => r.executionId === executionId && r.activity?.tool === tool,
		);
	}
	/** The source of a message's MDX, and the revision that last changed it. */
	mdx(
		botId: string,
		messageId: string,
	): { readonly source: string; readonly mdxRevision: number } {
		const { mdx, mdxRevision } = this.row(this.state(botId), messageId);
		if (mdx === undefined || mdxRevision === undefined)
			throw new BotError('not_found', 'This message has no mdx');
		return { source: mdx, mdxRevision };
	}
	get(botId: string, messageId: string): BotMessage {
		const s = this.state(botId),
			row = this.row(s, messageId);
		return this.public(
			row,
			row.threadId ? undefined : this.threads(this.latest(s)).get(row.id),
		);
	}
	edit(
		botId: string,
		messageId: string,
		revision: number,
		body: string | null,
		/** A user message's mentions of the edited text, resolved again. */
		mentions?: Pick<BotPostProvenance, 'mentions' | 'mentionsOverflow'>,
	): BotMessage | null {
		const previous = this.row(this.state(botId), messageId);
		if (previous.activity !== undefined)
			throw new BotError(
				'validation',
				'A recorded Terminay action cannot be edited or deleted',
			);
		if (previous.revision !== revision)
			throw new BotError('conflict', 'Message changed; reload before editing');
		if (body !== null) text(body, 65536, 'message');
		const next = structuredClone(this.state(botId));
		const gone: Row[] = [];
		// Deleting a root deletes its whole thread, replies first.
		if (body === null && !previous.threadId)
			for (const reply of this.latest(next).filter(
				(r) => r.threadId === messageId,
			)) {
				// An action keeps no history, so it leaves nothing behind either: the
				// cap on actions counts only live ones.
				if (reply.activity !== undefined) {
					this.change(next, 'message.deleted', reply.id, reply.revision + 1);
					next.rows = next.rows.filter((r) => r.id !== reply.id);
					continue;
				}
				gone.push(reply);
				next.rows.push({
					...reply,
					text: '',
					mdx: undefined,
					mdxRevision: undefined,
					attachments: [],
					revision: reply.revision + 1,
					updatedAt: this.now(),
					change: this.change(
						next,
						'message.deleted',
						reply.id,
						reply.revision + 1,
					),
					deleted: true,
				});
			}
		const change = this.change(
			next,
			body === null ? 'message.deleted' : 'message.edited',
			messageId,
			revision + 1,
		);
		if (
			mentions !== undefined &&
			(previous.author !== 'user' ||
				(mentions.mentions !== undefined && !botIdList(mentions.mentions)) ||
				(mentions.mentionsOverflow !== undefined &&
					!botIdList(mentions.mentionsOverflow)))
		)
			throw new BotError('validation', 'Invalid message provenance');
		const { mentions: _m, mentionsOverflow: _o, ...kept } = previous;
		const row: Row = {
			...(mentions !== undefined && body !== null ? kept : previous),
			// A deleted message keeps nothing it showed.
			...(body === null ? { mdx: undefined, mdxRevision: undefined } : {}),
			...(mentions !== undefined && body !== null
				? {
						...(mentions.mentions?.length
							? { mentions: [...mentions.mentions] }
							: {}),
						...(mentions.mentionsOverflow?.length
							? { mentionsOverflow: [...mentions.mentionsOverflow] }
							: {}),
					}
				: {}),
			text: body ?? '',
			attachments: body === null ? [] : previous.attachments,
			revision: revision + 1,
			updatedAt: this.now(),
			change,
			deleted: body === null,
		};
		next.rows.push(row);
		if (body === null && previous.threadId) {
			const root = this.latest(next).find((r) => r.id === previous.threadId);
			if (root) this.change(next, 'message.thread', root.id, root.revision);
		}
		this.save(botId, next);
		if (body === null) this.release(botId, [previous, ...gone]);
		return body === null ? null : this.get(botId, messageId);
	}
	/**
	 * A bot brings one of its own posts up to date (bot-live-messages). The
	 * message keeps its sequence, so nothing becomes unread. An edit that
	 * changes nothing succeeds whatever revision it names, so a retry is safe.
	 */
	editOwn(
		botId: string,
		messageId: string,
		revision: number,
		change: { readonly text?: string; readonly mdx?: string | null },
	): BotMessage {
		const previous = this.row(this.state(botId), messageId);
		if (
			previous.author !== 'bot' ||
			previous.activity !== undefined ||
			previous.authorBotId !== undefined
		)
			throw new BotError(
				'forbidden',
				'A bot can edit only messages it posted in its own channel',
			);
		const body = change.text ?? previous.text;
		text(body, 65536, 'message', true);
		const mdx =
			change.mdx === undefined
				? previous.mdx
				: change.mdx === null
					? undefined
					: messageMdx(change.mdx);
		if (!body.trim() && mdx !== undefined)
			throw new BotError('validation', 'A message with mdx needs text');
		if (!body.trim() && !previous.attachments.length)
			throw new BotError('validation', 'Message cannot be empty');
		if (body === previous.text && mdx === previous.mdx)
			return this.get(botId, messageId);
		if (previous.revision !== revision)
			throw new BotError(
				'conflict',
				'Message changed; read it again with chat_get before editing',
			);
		const next = structuredClone(this.state(botId));
		const { mdx: _mdx, mdxRevision, ...kept } = previous;
		next.rows.push({
			...kept,
			text: body,
			...(mdx === undefined
				? {}
				: {
						mdx,
						mdxRevision: mdx === previous.mdx ? mdxRevision : revision + 1,
					}),
			revision: revision + 1,
			updatedAt: this.now(),
			change: this.change(next, 'message.edited', messageId, revision + 1),
		});
		// The first row stays, so a page begun before these edits still finds
		// the message; between it and the latest rows, nothing is needed.
		const rows = next.rows.filter((r) => r.id === messageId);
		if (rows.length > KEPT_BOT_REVISIONS) {
			const gone = new Set(rows.slice(1, rows.length - KEPT_BOT_REVISIONS + 1));
			next.rows = next.rows.filter((r) => !gone.has(r));
		}
		this.save(botId, next);
		return this.get(botId, messageId);
	}
	/**
	 * Remove the deleted rows' files that nothing still holds. Identical bytes
	 * share one file, so a remaining row or a valid staged upload keeps it.
	 * Staging is read, not swept: expired entries stay for the next prune.
	 */
	private release(botId: string, deleted: readonly Row[]): void {
		const released = new Set(
			deleted.flatMap((r) => r.attachments).map((a) => a.id),
		);
		if (!released.size) return;
		const now = this.now();
		const used = new Set([
			...this.latest(this.state(botId))
				.flatMap((r) => r.attachments)
				.map((a) => a.id),
			...[...(this.staging.get(botId)?.values() ?? [])]
				.filter((s) => s.expiresAt > now)
				.map((s) => s.asset.id),
		]);
		for (const id of released)
			if (!used.has(id))
				rmSync(join(this.directory(botId), 'attachments', id), {
					force: true,
				});
	}
	setDispatch(
		botId: string,
		messageId: string,
		dispatch: NonNullable<BotMessage['dispatch']>,
	): void {
		const message = this.row(this.state(botId), messageId);
		const next = structuredClone(this.state(botId));
		const change = this.change(
			next,
			'message.dispatch',
			messageId,
			message.revision,
		);
		next.rows.push({ ...message, dispatch, change, deleted: false });
		this.save(botId, next);
	}
	/**
	 * Tell readers a message's derived state changed, such as who is still
	 * waiting to answer it (bot-mentions), without changing the message.
	 */
	announce(botId: string, messageId: string): void {
		const message = this.row(this.state(botId), messageId);
		const next = structuredClone(this.state(botId));
		this.change(next, 'message.dispatch', messageId, message.revision);
		this.save(botId, next);
	}
	pending(botId: string): BotMessage[] {
		return this.latest(this.state(botId))
			.filter((r) => r.author === 'user' && r.dispatch?.state === 'pending')
			.map((r) => this.public(r));
	}
	clearedAt(botId: string): number {
		return this.state(botId).clearedAt ?? 0;
	}
	clear(botId: string, at = Date.now()): void {
		const previous = this.state(botId);
		const next: State = {
			...previous,
			epoch: randomBytes(16).toString('hex'),
			rows: [],
			keys: {},
			events: [],
			imported: true,
			clearedAt: at,
			bookmarks: [],
		};
		this.change(next, 'messages.cleared', botId, 1);
		this.save(botId, next);
		this.staging.delete(botId);
		rmSync(join(this.directory(botId), 'attachments'), {
			recursive: true,
			force: true,
		});
	}
	/**
	 * Record a change that lives outside the message log, such as the bot's
	 * banner, so that clients and executions following events see it.
	 */
	recordEvent(
		botId: string,
		type: string,
		subjectId: string,
		revision: number,
	): void {
		const next = structuredClone(this.state(botId));
		this.change(next, type, subjectId, revision);
		this.save(botId, next);
	}
	removeBot(botId: string): void {
		this.states.delete(botId);
		this.staging.delete(botId);
		this.bookmarkShown.delete(botId);
		rmSync(this.directory(botId), { recursive: true, force: true });
		this.emit('removed', botId);
		this.emit('bookmarks', botId);
	}
	/** What a bot's bookmark list shows, as a string to compare. */
	private bookmarkSignature(botId: string, s: State): string {
		return s.bookmarks?.length
			? JSON.stringify(this.bookmarkItems(botId, s))
			: '';
	}
	/** A bot's bookmarks as clients see them, most recently made first. */
	private bookmarkItems(botId: string, s: State): BotBookmark[] {
		if (!s.bookmarks?.length) return [];
		const rows = this.latest(s);
		const byId = new Map(rows.map((r) => [r.id, r]));
		const threads = this.threads(rows);
		const items: BotBookmark[] = [];
		for (const b of s.bookmarks) {
			const row = byId.get(b.messageId);
			if (!row) continue;
			items.push({
				botId,
				messageId: b.messageId,
				...(row.threadId ? { threadId: row.threadId } : {}),
				name: b.name,
				excerpt: row.text.trim()
					? botBookmarkExcerpt(
							row.author === 'bot' ? messageWords(row.text) : row.text,
						)
					: row.attachments.length
						? attachmentOnlyExcerpt(row.attachments)
						: '',
				author: row.author,
				...(row.authorBotId ? { authorBotId: row.authorBotId } : {}),
				thread: !row.threadId && (threads.get(row.id)?.replyCount ?? 0) > 0,
				postedAt: row.createdAt,
				createdAt: b.createdAt,
				updatedAt: b.updatedAt,
			});
		}
		return items.sort(
			(a, b) =>
				b.createdAt - a.createdAt || (a.messageId < b.messageId ? -1 : 1),
		);
	}
	/** Whether this bot has message state on disk, without creating it. */
	hasState(botId: string): boolean {
		return (
			this.states.has(botId) ||
			existsSync(join(this.directory(botId), 'messages.json'))
		);
	}
	/** One bot's bookmarks, most recently made first. */
	bookmarks(botId: string): BotBookmark[] {
		return this.bookmarkItems(botId, this.state(botId));
	}
	/**
	 * The bookmarks of these bots, most recently made first, bounded. A bot
	 * that has never had a message is skipped without creating its state.
	 */
	allBookmarks(botIds: readonly string[]): {
		items: BotBookmark[];
		truncated: boolean;
	} {
		const all = botIds
			.filter((botId) => this.hasState(botId))
			.flatMap((botId) => this.bookmarks(botId))
			.sort(
				(a, b) =>
					b.createdAt - a.createdAt ||
					(a.botId < b.botId ? -1 : a.botId > b.botId ? 1 : 0) ||
					(a.messageId < b.messageId ? -1 : 1),
			);
		return {
			items: all.slice(0, BOT_BOOKMARK_LIST_MAX),
			truncated: all.length > BOT_BOOKMARK_LIST_MAX,
		};
	}
	/**
	 * Bookmark a message, or rename its bookmark. The name is normalised; an
	 * empty one leaves the bookmark unnamed. Refuses action entries, messages
	 * the log does not hold, invalid names and a bookmark past the limit.
	 */
	setBookmark(botId: string, messageId: string, name: unknown): BotBookmark {
		id(messageId);
		// A bot without a message log holds no message: never create one here.
		if (!this.hasState(botId))
			throw new BotError('not_found', 'Message not found');
		const s = this.state(botId);
		const row = this.row(s, messageId);
		if (row.activity !== undefined)
			throw new BotError(
				'validation',
				'A recorded Terminay action cannot be bookmarked',
			);
		const normalized = normalizeBotBookmarkName(name);
		if (normalized === undefined)
			throw new BotError(
				'validation',
				typeof name === 'string' && !name.includes('\0')
					? 'Bookmark name is too long; use at most 80 characters'
					: 'Invalid bookmark name',
			);
		const bookmarks = [...(s.bookmarks ?? [])];
		const at = this.now();
		const index = bookmarks.findIndex((b) => b.messageId === messageId);
		if (index >= 0) {
			const current = bookmarks[index]!;
			if (current.name === normalized)
				return this.bookmarks(botId).find((b) => b.messageId === messageId)!;
			bookmarks[index] = { ...current, name: normalized, updatedAt: at };
		} else {
			if (bookmarks.length >= BOT_BOOKMARKS_PER_BOT)
				throw new BotError(
					'resource',
					`This bot has reached ${BOT_BOOKMARKS_PER_BOT} bookmarks; remove one first`,
				);
			bookmarks.push({
				messageId,
				...(row.threadId ? { threadId: row.threadId } : {}),
				name: normalized,
				createdAt: at,
				updatedAt: at,
			});
		}
		this.save(botId, { ...structuredClone(s), bookmarks }, 'bookmarks');
		return this.bookmarks(botId).find((b) => b.messageId === messageId)!;
	}
	/** Remove a message's bookmark; one that does not exist changes nothing. */
	removeBookmark(botId: string, messageId: string): void {
		id(messageId);
		if (!this.hasState(botId)) return;
		const s = this.state(botId);
		if (!s.bookmarks?.some((b) => b.messageId === messageId)) return;
		this.save(
			botId,
			{
				...structuredClone(s),
				bookmarks: s.bookmarks.filter((b) => b.messageId !== messageId),
			},
			'bookmarks',
		);
	}
	/** Posts in the log, leaving action entries out: all, last hour, last day. */
	counts(botId: string, now: number): BotMessageCounts {
		const posts = this.latest(this.state(botId)).filter(
			(r) => r.activity === undefined,
		);
		return {
			total: posts.length,
			lastHour: posts.filter((r) => r.createdAt >= now - 3_600_000).length,
			lastDay: posts.filter((r) => r.createdAt >= now - 86_400_000).length,
		};
	}
	list(botId: string, options: MessagePageOptions = {}): BotMessagePage {
		return this.listPage(botId, options, this.state(botId), 'messages');
	}
	/** Inspection searches and sizes redacted originals, in its own cursor scope. */
	async listRedacted(
		botId: string,
		options: MessagePageOptions,
		redact: (value: string) => Promise<string>,
		/** The cursor scope; a cursor never crosses from one to another. */
		kind = 'inspect-messages',
	): Promise<BotMessagePage> {
		const s = this.state(botId);
		const rows = await Promise.all(
			s.rows.map(async (row) => ({
				...row,
				text: await redact(row.text),
				...(row.activity
					? {
							activity: {
								...row.activity,
								...(row.activity.reason === undefined
									? {}
									: { reason: await redact(row.activity.reason) }),
							},
						}
					: {}),
			})),
		);
		return this.listPage(botId, options, { ...s, rows }, kind);
	}
	private listPage(
		botId: string,
		options: MessagePageOptions,
		s: State,
		kind: string,
	): BotMessagePage {
		const search =
				options.search === undefined
					? ''
					: text(options.search, 256, 'search', true),
			thread =
				options.threadId === undefined ? undefined : id(options.threadId),
			posts = options.actions === false,
			limit = this.limit(options.limit),
			excerpts = options.excerptBytes ?? { user: 256, bot: 256 },
			pageBytes = Math.min(
				12 * 1024,
				Math.max(1024, options.pageBytes ?? PAGE_BYTES - 1536),
			);
		for (const bound of [excerpts.user, excerpts.bot])
			if (!Number.isSafeInteger(bound) || bound < 0 || bound > 4096)
				throw new BotError('validation', 'Excerpt bound must be 0..4096');
		if (thread !== undefined) {
			const root = this.latest(s).find((r) => r.id === thread);
			if (!root || root.threadId || root.activity !== undefined)
				throw new BotError('not_found', 'Thread not found');
		}
		// The top-level list keeps its plain filter; other scopes are prefixed so
		// a cursor never crosses from one scope to another.
		const scope =
			thread !== undefined
				? `thread:${thread}:${search}`
				: search
					? `all:${search}`
					: '';
		// Bound to whether actions are included, too.
		const filter = posts ? `posts\0${scope}` : scope;
		const c = options.cursor
			? this.decode(botId, options.cursor, kind, filter)
			: {
					botId,
					epoch: s.epoch,
					kind,
					filter,
					through: s.sequence,
					position: Number.MAX_SAFE_INTEGER,
				};
		const snapshot = this.latest(s, c.through),
			threads = this.threads(snapshot);
		const rows = snapshot.filter(
			(r) =>
				(thread !== undefined
					? r.threadId === thread
					: search !== '' || !r.threadId) &&
				(!posts || r.activity === undefined) &&
				(!search ||
					r.text.toLocaleLowerCase().includes(search.toLocaleLowerCase())),
		);
		const candidates = rows.filter((r) => r.sequence < c.position);
		const items: BotMessageSummary[] = [];
		let bytes = 0;
		for (const row of candidates) {
			const {
				text: body,
				attachments,
				...message
			} = this.public(row, row.threadId ? undefined : threads.get(row.id));
			const item = {
				...message,
				excerpt: utf8(
					row.author === 'bot' ? messageWords(body) : body,
					row.author === 'user' ? excerpts.user : excerpts.bot,
				),
				textBytes: Buffer.byteLength(body),
				attachmentCount: attachments.length,
			};
			const size = Buffer.byteLength(JSON.stringify(item));
			if (items.length >= limit || bytes + size > pageBytes) break;
			items.push(item);
			bytes += size;
		}
		const more = candidates.length > items.length;
		return {
			items,
			nextCursor:
				more && items.length
					? this.cursor(s, { ...c, position: items.at(-1)!.sequence })
					: null,
			eventsCursor: this.eventCursor(botId, c.through),
			total: rows.length,
			truncated: more,
		};
	}
	detail(
		botId: string,
		messageId: string,
		cursor?: string,
		limit = PAGE_BYTES - 2048,
	): BotMessageDetail {
		const message = this.get(botId, messageId);
		const { text: contents, ...metadata } = message;
		return {
			message: metadata,
			...this.sliceText(
				botId,
				'message',
				messageId,
				message.revision,
				contents,
				{ message: metadata },
				cursor,
				limit,
			),
		};
	}
	/** Authenticated, revision-bound text continuation shared by explicit detail tools. */
	sliceText(
		botId: string,
		kind: string,
		filter: string,
		revision: number,
		contents: string,
		metadata: unknown,
		cursor?: string,
		limit = PAGE_BYTES - 2048,
	): { text: string; nextCursor: string | null; truncated: boolean } {
		const s = this.state(botId);
		if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_BYTES - 2048)
			throw new BotError('validation', 'Detail limit must be 1..6144 bytes');
		const c = cursor
			? this.decode(botId, cursor, kind, filter)
			: {
					botId,
					epoch: s.epoch,
					kind,
					filter,
					through: s.sequence,
					position: 0,
					revision,
				};
		if (c.revision !== revision)
			throw new BotError(
				'conflict',
				'Message or trigger changed; reload detail',
			);
		const buffer = Buffer.from(contents);
		let content = utf8(buffer.subarray(c.position).toString('utf8'), limit);
		while (
			Buffer.byteLength(JSON.stringify({ metadata, text: content })) + 1024 >
				PAGE_BYTES &&
			content.length
		)
			content = utf8(content, Math.floor(Buffer.byteLength(content) / 2));
		const offset = c.position + Buffer.byteLength(content);
		if (offset === c.position && offset < buffer.length)
			throw new BotError(
				'validation',
				'Detail limit is too small for the next character',
			);
		return {
			text: content,
			nextCursor:
				offset < buffer.length
					? this.cursor(s, { ...c, position: offset })
					: null,
			truncated: offset < buffer.length,
		};
	}
	/**
	 * Read immutable text from the end towards the start. The cursor holds the
	 * end offset of the next slice; the revision is the text's byte length.
	 */
	sliceTextBackward(
		botId: string,
		kind: string,
		filter: string,
		contents: string,
		metadata: unknown,
		cursor?: string,
		limit = PAGE_BYTES - 2048,
	): { text: string; nextCursor: string | null; truncated: boolean } {
		const s = this.state(botId),
			buffer = Buffer.from(contents),
			revision = buffer.length;
		const c = cursor
			? this.decode(botId, cursor, kind, filter)
			: {
					botId,
					epoch: s.epoch,
					kind,
					filter,
					through: s.sequence,
					position: buffer.length,
					revision,
				};
		if (c.revision !== revision || c.position > buffer.length)
			throw new BotError('conflict', 'Output changed; reload it');
		const end = c.position;
		const boundary = (at: number) => {
			while (at < end && (buffer[at]! & 0xc0) === 0x80) at++;
			return at;
		};
		let start = boundary(Math.max(0, end - limit));
		let content = buffer.subarray(start, end).toString('utf8');
		while (
			Buffer.byteLength(JSON.stringify({ metadata, text: content })) + 1024 >
				PAGE_BYTES &&
			start < end
		) {
			start = boundary(start + Math.max(1, Math.floor((end - start) / 2)));
			content = buffer.subarray(start, end).toString('utf8');
		}
		if (start === end && end > 0)
			throw new BotError(
				'validation',
				'Detail limit is too small for the next character',
			);
		return {
			text: content,
			nextCursor: start > 0 ? this.cursor(s, { ...c, position: start }) : null,
			truncated: start > 0,
		};
	}
	events(botId: string, cursor?: string, limit?: number): BotRuntimeEventPage {
		const s = this.state(botId),
			count = this.limit(limit);
		let after = s.sequence;
		if (cursor) {
			try {
				after = this.decode(botId, cursor, 'events').position;
			} catch (error) {
				if (error instanceof BotError && error.code === 'conflict')
					return {
						items: [],
						nextCursor: this.eventCursor(botId),
						hasMore: false,
						gap: true,
					};
				throw error;
			}
		}
		if (after < (s.events[0]?.sequence ?? s.sequence) - 1)
			return {
				items: [],
				nextCursor: this.eventCursor(botId),
				hasMore: false,
				gap: true,
			};
		const rows = s.events.filter((e) => e.sequence > after),
			items = rows.slice(0, count);
		return {
			items: structuredClone(items),
			nextCursor: this.eventCursor(botId, items.at(-1)?.sequence ?? after),
			hasMore: rows.length > items.length,
			gap: false,
		};
	}
	async waitEvents(
		botId: string,
		cursor: string | undefined,
		limit: number | undefined,
		waitMs = 0,
		signal?: AbortSignal,
	): Promise<BotRuntimeEventPage> {
		if (!Number.isInteger(waitMs) || waitMs < 0 || waitMs > 20000)
			throw new BotError('validation', 'Event wait must be 0..20000 ms');
		signal?.throwIfAborted();
		const immediate = this.events(botId, cursor, limit);
		if (immediate.items.length || immediate.gap || !waitMs) return immediate;
		await new Promise<void>((resolve, reject) => {
			let timer: ReturnType<typeof setTimeout>;
			const done = () => {
				clearTimeout(timer);
				this.off('changed', change);
				signal?.removeEventListener('abort', abort);
				resolve();
			};
			const change = (id: string) => {
				if (id === botId) done();
			};
			const abort = () => {
				clearTimeout(timer);
				this.off('changed', change);
				reject(signal?.reason ?? new Error('aborted'));
			};
			this.on('changed', change);
			signal?.addEventListener('abort', abort, { once: true });
			timer = setTimeout(done, waitMs);
			if (signal?.aborted) abort();
			else if (this.events(botId, immediate.nextCursor, limit).items.length)
				done();
		});
		return this.events(botId, immediate.nextCursor, limit);
	}
	emitEvent(
		botId: string,
		type: string,
		subjectId: string,
		revision: number,
	): void {
		const next = structuredClone(this.state(botId));
		this.change(
			next,
			text(type, 64, 'event type'),
			text(subjectId, 64, 'event subject'),
			revision,
		);
		this.save(botId, next);
	}
	/**
	 * Search the given bots' logs at once for a client: posts only (no action
	 * entries), newest first, bounded, with a snapshot cursor bound to the
	 * search (bot-message-log; ADR-0191).
	 */
	searchAll(
		botIds: readonly string[],
		options: { search: string; cursor?: string; limit?: number },
	): BotMessageSearchPage {
		const search = text(options.search, 256, 'search').trim();
		const needle = search.toLocaleLowerCase(),
			limit = this.limit(options.limit);
		const at = options.cursor
			? this.decodeSearch(options.cursor, needle)
			: { q: needle, asOf: this.now(), last: null };
		const after = (r: { createdAt: number; botId: string; sequence: number }) => {
			const last = at.last;
			if (last === null) return true;
			if (r.createdAt !== last[0]) return r.createdAt < last[0];
			if (r.botId !== last[1]) return r.botId > last[1];
			return r.sequence < last[2];
		};
		const found: Row[] = [];
		for (const botId of [...new Set(botIds)].sort()) {
			const log = this.existingState(botId);
			if (log === undefined) continue;
			for (const row of this.latest(log))
				if (
					row.activity === undefined &&
					row.createdAt <= at.asOf &&
					after(row) &&
					row.text.toLocaleLowerCase().includes(needle)
				)
					found.push(row);
		}
		found.sort(
			(a, b) =>
				b.createdAt - a.createdAt ||
				(a.botId < b.botId ? -1 : a.botId > b.botId ? 1 : 0) ||
				b.sequence - a.sequence,
		);
		const items: BotMessageSearchResult[] = [];
		let bytes = 0;
		for (const row of found) {
			const item: BotMessageSearchResult = {
				botId: row.botId,
				messageId: row.id,
				author: row.author,
				...(row.authorBotId === undefined ? {} : { authorBotId: row.authorBotId }),
				createdAt: row.createdAt,
				...(row.threadId === undefined ? {} : { threadId: row.threadId }),
				...searchSnippet(row.text, needle),
			};
			const size = Buffer.byteLength(JSON.stringify(item));
			if (items.length >= limit || bytes + size > PAGE_BYTES - 1536) break;
			items.push(item);
			bytes += size;
		}
		const more = found.length > items.length;
		const last = items.at(-1);
		return {
			items,
			nextCursor:
				more && last
					? this.encodeSearch({
							q: needle,
							asOf: at.asOf,
							last: [last.createdAt, last.botId, found[items.length - 1]!.sequence],
						})
					: null,
			truncated: more,
		};
	}
	/**
	 * A bot's log for a read that must not write: undefined when the bot has
	 * none yet, or when it cannot be read, so one bad log never fails a search.
	 */
	private existingState(botId: string): State | undefined {
		const loaded = this.states.get(botId);
		if (loaded) return loaded;
		try {
			if (!existsSync(join(this.directory(botId), 'messages.json')))
				return undefined;
			return this.state(botId);
		} catch {
			return undefined;
		}
	}
	/** Signs search cursors; held in memory, so a restart refuses old ones. */
	private readonly searchKey = randomBytes(32);
	private encodeSearch(c: SearchCursor): string {
		const body = Buffer.from(JSON.stringify(c)).toString('base64url');
		return `${body}.${createHmac('sha256', this.searchKey).update(body).digest('hex')}`;
	}
	private decodeSearch(raw: string, needle: string): SearchCursor {
		if (typeof raw !== 'string' || raw.length > 4096)
			throw new BotError('validation', 'Invalid cursor');
		const [body, mac, ...extra] = raw.split('.');
		const a = Buffer.from(mac ?? ''),
			b = Buffer.from(
				createHmac('sha256', this.searchKey).update(body ?? '').digest('hex'),
			);
		if (extra.length || a.length !== b.length || !timingSafeEqual(a, b))
			throw new BotError('validation', 'Invalid cursor');
		let c: SearchCursor;
		try {
			c = JSON.parse(Buffer.from(body!, 'base64url').toString());
		} catch {
			throw new BotError('validation', 'Invalid cursor');
		}
		if (typeof c?.q !== 'string' || typeof c.asOf !== 'number')
			throw new BotError('validation', 'Invalid cursor');
		if (c.q !== needle)
			throw new BotError('conflict', 'Cursor belongs to another search query');
		return c;
	}
	private limit(value = 10): number {
		if (!Number.isInteger(value) || value < 1 || value > 25)
			throw new BotError('validation', 'Page limit must be 1..25');
		return value;
	}
	/**
	 * Where an executions page starts, and how many rows it takes: what a
	 * caller needs to read only the rows the page can reach.
	 */
	executionsWindow(
		botId: string,
		filter: string,
		cursor?: string,
		limit?: number,
	): { through: number; position: number; afterId?: string; count: number } {
		const s = this.state(botId);
		const c: Cursor = cursor
			? this.decode(botId, cursor, 'executions', filter)
			: {
					botId,
					epoch: s.epoch,
					kind: 'executions',
					filter,
					through: s.sequence,
					position: Number.MAX_SAFE_INTEGER,
				};
		return {
			through: c.through,
			position: c.position,
			afterId: c.afterId,
			count: this.limit(limit),
		};
	}
	pageRecords<T>(
		botId: string,
		kind: string,
		filter: string,
		/** The rows, or, for executions, the rows a cursor can still reach:
		 * at least `count + 1` of them when there are more. */
		source:
			| readonly T[]
			| ((
					cursor: Readonly<Pick<Cursor, 'through' | 'position' | 'afterId'>>,
					count: number,
				) => readonly T[]),
		cursor?: string,
		limit?: number,
	): { items: T[]; nextCursor: string | null; truncated: boolean } {
		const s = this.state(botId),
			count = this.limit(limit);
		const c: Cursor = cursor
			? this.decode(botId, cursor, kind, filter)
			: {
					botId,
					epoch: s.epoch,
					kind,
					filter,
					through: s.sequence,
					position: kind === 'executions' ? Number.MAX_SAFE_INTEGER : 0,
				};
		const records = typeof source === 'function' ? source(c, count) : source;
		const rows =
			kind === 'executions'
				? records.filter((row) => {
						const { order, id: recordId } = row as {
							order: number;
							id: string;
						};
						return (
							order <= c.through &&
							(order < c.position ||
								(order === c.position &&
									c.afterId !== undefined &&
									recordId < c.afterId))
						);
					})
				: records.slice(c.position);
		const items: T[] = [];
		let bytes = 0;
		const budget = PAGE_BYTES - 1536;
		for (const row of rows) {
			let item = row,
				size = Buffer.byteLength(JSON.stringify(row));
			// A row no page can hold is named, so that paging moves past it.
			if (size > budget) {
				const { id } = row as { id: string };
				item = { id, omitted: true, bytes: size } as T;
				size = Buffer.byteLength(JSON.stringify(item));
			}
			if (items.length >= count || bytes + size > budget) break;
			items.push(item);
			bytes += size;
		}
		const more = items.length < rows.length;
		// The row itself: an omitted one has no order to continue from.
		const last = rows[items.length - 1] as
			| { order: number; id: string }
			| undefined;
		const position =
			kind === 'executions'
				? (last?.order ?? 0)
				: c.position + items.length;
		return {
			items,
			nextCursor:
				more && items.length
					? this.cursor(s, {
							...c,
							position,
							...(kind === 'executions'
								? { afterId: last!.id }
								: {}),
						})
					: null,
			truncated: more,
		};
	}
	imported(botId: string): boolean {
		return this.state(botId).imported;
	}
	markImported(botId: string): void {
		const next = structuredClone(this.state(botId));
		next.imported = true;
		this.save(botId, next);
	}
	pruneAttachments(botId: string): void {
		const directory = join(this.directory(botId), 'attachments');
		if (!existsSync(directory)) return;
		const used = new Set([
			...this.latest(this.state(botId))
				.flatMap((r) => r.attachments)
				.map((a) => a.id),
			...[...this.live(botId).values()].map((s) => s.asset.id),
		]);
		for (const file of readdirSync(directory))
			if (/^[a-f0-9]{24}$/.test(file) && !used.has(file))
				rmSync(join(directory, file), { force: true });
	}
	putAttachment(
		botId: string,
		name: string,
		bytes: Uint8Array,
	): BotMessageAttachment {
		text(name, 256, 'attachment name');
		const mime = botAttachmentType(bytes);
		if (bytes.length < 1)
			throw new BotError('validation', 'Attachment is empty');
		if (bytes.length > botAttachmentLimit(mime))
			throw new BotError(
				'validation',
				isBotImageMime(mime)
					? 'Images must be 7 MiB or smaller'
					: 'Files must be 5 MiB or smaller',
			);
		const s = this.state(botId);
		const assets = new Map(
			this.latest(s)
				.flatMap((r) => r.attachments)
				.map((a) => [a.id, a]),
		);
		if (
			[...assets.values()].reduce((n, a) => n + a.size, 0) + bytes.length >
			64 * 1024 * 1024
		)
			throw new BotError('resource', 'Bot attachment storage exceeds 64 MiB');
		const asset = {
			id: digest(Buffer.from(bytes).toString('base64')).slice(0, 24),
			name,
			mime,
			size: bytes.length,
		};
		const directory = join(this.directory(botId), 'attachments');
		mkdirSync(directory, { recursive: true, mode: 0o700 });
		const target = join(directory, asset.id);
		if (!existsSync(target)) {
			const total = readdirSync(directory).reduce(
				(n, file) => n + statSync(join(directory, file)).size,
				0,
			);
			if (total + bytes.length > 64 * 1024 * 1024)
				throw new BotError('resource', 'Bot attachment storage exceeds 64 MiB');
			writeFileDurablySync(target, bytes, { mode: 0o600 });
		}
		return asset;
	}
	/** Live staged uploads; expired ones are dropped here, lazily (no timer). */
	private live(botId: string): Map<string, Staged> {
		const staged = this.staging.get(botId) ?? new Map<string, Staged>();
		const now = this.now();
		for (const [token, entry] of staged)
			if (entry.expiresAt <= now) staged.delete(token);
		if (staged.size) this.staging.set(botId, staged);
		else this.staging.delete(botId);
		return staged;
	}
	/** Stage one user image and return the token a post consumes. */
	stage(
		botId: string,
		name: string,
		bytes: Uint8Array,
	): { token: string; attachment: Omit<BotMessageAttachment, 'id'> } {
		this.pruneAttachments(botId);
		if (this.live(botId).size >= 64)
			throw new BotError('resource', 'Too many images are waiting to be sent');
		const blob = this.putAttachment(botId, name, bytes),
			asset = { ...blob, name },
			token = randomBytes(12).toString('hex');
		const staged = this.live(botId);
		staged.set(token, { asset, expiresAt: this.now() + BOT_UPLOAD_STAGING_MS });
		this.staging.set(botId, staged);
		const { id: _, ...attachment } = asset;
		return { token, attachment };
	}
	/** Resolve tokens for a post; any invalid token refuses the whole post. */
	private staged(
		botId: string,
		uploads: readonly string[],
	): BotMessageAttachment[] {
		if (new Set(uploads).size !== uploads.length)
			throw new BotError('validation', 'A file was attached twice');
		const staged = this.live(botId);
		return uploads.map((token) => {
			const entry =
				typeof token === 'string' && /^[a-f0-9]{24}$/.test(token)
					? staged.get(token)
					: undefined;
			if (!entry)
				throw new BotError(
					'validation',
					'An attached file is no longer available; attach it again',
				);
			return { ...entry.asset };
		});
	}
	attachment(
		botId: string,
		attachmentId: string,
	): { mime: string; bytes: Uint8Array } {
		id(attachmentId);
		const asset = this.latest(this.state(botId))
			.flatMap((r) => r.attachments)
			.find((a) => a.id === attachmentId);
		if (!asset) throw new BotError('not_found', 'Attachment not found');
		const file = join(this.directory(botId), 'attachments', attachmentId);
		if (statSync(file).size > BOT_MESSAGE_UPLOAD_LIMITS.imageOriginalBytes)
			throw new BotError('validation', 'Attachment exceeds limit');
		const bytes = readFileSync(file);
		// The type is the content's, read again; it never comes from the record.
		const mime = botAttachmentType(bytes);
		if (bytes.length > botAttachmentLimit(mime))
			throw new BotError('validation', 'Attachment exceeds limit');
		return { mime, bytes };
	}
}
