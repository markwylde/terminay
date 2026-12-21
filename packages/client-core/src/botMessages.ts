import {
	assertJsonValue,
	BOT_BANNER_OPERATIONS,
	BOT_OPAQUE_ATTACHMENT_MIME,
	type BotBanner,
	type BotBannerState,
	type BotMessage,
	type BotMessageDetail,
	type BotMessageMdx,
	type BotMessagePage,
	type BotMessageSearchPage,
	type BotMessageSearchResult,
	type BotMessageUpload,
	BOT_MESSAGE_SEARCH_SNIPPET_CHARS,
	type BotRuntimeEventPage,
	botAttachmentLimit,
	botMessageActivity,
	botMessageOrigin,
	isBotAudioMime,
	isBotImageMime,
	isBotVideoMime,
	type JsonValue,
	BOT_MESSAGE_OPERATIONS as op,
} from '@terminay/protocol';
import type { BotTransport } from './bots.js';

/** A raster image, video or audio type, or the opaque type of every other
 * file. */
function knownMime(value: unknown): boolean {
	const mime = String(value);
	return (
		isBotImageMime(mime) ||
		isBotVideoMime(mime) ||
		isBotAudioMime(mime) ||
		mime === BOT_OPAQUE_ATTACHMENT_MIME
	);
}
function json(value: unknown): JsonValue {
	const clean = JSON.parse(JSON.stringify(value));
	assertJsonValue(clean);
	return clean;
}
function record(value: unknown): Record<string, unknown> {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new TypeError('Invalid message response');
	return value as Record<string, unknown>;
}
/**
 * A message whose recorded action is well formed, or undefined when its
 * action data is malformed: such a row is dropped, never shown as a post.
 */
export function withValidActivity<
	T extends { activity?: unknown; origin?: unknown },
>(message: T): T | undefined {
	// A malformed origin is dropped; the message is still the user's.
	const checked =
		message.origin === undefined || botMessageOrigin(message.origin)
			? message
			: { ...message, origin: undefined };
	if (checked.activity === undefined) return checked;
	const activity = botMessageActivity(checked.activity);
	return activity === undefined ? undefined : { ...checked, activity };
}
/** A banner as the server sent it, or a TypeError. */
function bannerRecord(value: unknown): BotBanner | null {
	if (value === null || value === undefined) return null;
	const r = record(value);
	if (
		typeof r.botId !== 'string' ||
		typeof r.revision !== 'number' ||
		typeof r.contentRevision !== 'number' ||
		typeof r.updatedAt !== 'number' ||
		typeof r.content !== 'string' ||
		typeof r.summary !== 'string' ||
		!Array.isArray(r.actions)
	)
		throw new TypeError('Invalid banner');
	return r as unknown as BotBanner;
}
/** A search result as the server sent it, or a TypeError. */
function searchResult(value: unknown): BotMessageSearchResult {
	const r = record(value);
	const hex = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{24}$/.test(v);
	const bot = (v: unknown) => typeof v === 'string' && /^[a-z0-9]{12}$/.test(v);
	if (
		!bot(r.botId) ||
		!hex(r.messageId) ||
		(r.author !== 'user' && r.author !== 'bot') ||
		(r.authorBotId !== undefined && !bot(r.authorBotId)) ||
		typeof r.createdAt !== 'number' ||
		!Number.isFinite(r.createdAt) ||
		(r.threadId !== undefined && !hex(r.threadId)) ||
		typeof r.snippet !== 'string' ||
		r.snippet.length > BOT_MESSAGE_SEARCH_SNIPPET_CHARS ||
		!Number.isSafeInteger(r.matchStart) ||
		!Number.isSafeInteger(r.matchLength) ||
		(r.matchStart as number) < 0 ||
		(r.matchLength as number) < 0 ||
		(r.matchStart as number) + (r.matchLength as number) > r.snippet.length
	)
		throw new TypeError('Invalid message search result');
	return {
		botId: r.botId as string,
		messageId: r.messageId as string,
		author: r.author,
		...(r.authorBotId === undefined ? {} : { authorBotId: r.authorBotId as string }),
		createdAt: r.createdAt,
		...(r.threadId === undefined ? {} : { threadId: r.threadId as string }),
		snippet: r.snippet,
		matchStart: r.matchStart as number,
		matchLength: r.matchLength as number,
	};
}
export class BotMessagesClient {
	constructor(private readonly transport: BotTransport) {}
	/**
	 * Search every bot's messages on the server at once (needs
	 * `bots.messages.search.v1`). Posts only, newest first, one bounded page.
	 */
	async search(
		search: string,
		options: { cursor?: string; limit?: number } = {},
	): Promise<BotMessageSearchPage> {
		const value = record(
			await this.transport.query(op.search, json({ search, ...options })),
		);
		if (
			!Array.isArray(value.items) ||
			value.items.length > 25 ||
			(value.nextCursor !== null && typeof value.nextCursor !== 'string') ||
			typeof value.truncated !== 'boolean'
		)
			throw new TypeError('Invalid message search page');
		return {
			items: value.items.map(searchResult),
			nextCursor: value.nextCursor as string | null,
			truncated: value.truncated,
		};
	}
	async list(
		botId: string,
		options: {
			cursor?: string;
			limit?: number;
			search?: string;
			/** List this root's replies instead of top-level messages. */
			threadId?: string;
			/** False leaves recorded actions out. */
			actions?: boolean;
		} = {},
	): Promise<BotMessagePage> {
		const value = record(
			await this.transport.query(op.list, json({ botId, ...options })),
		);
		if (
			!Array.isArray(value.items) ||
			value.items.length > 25 ||
			typeof value.eventsCursor !== 'string'
		)
			throw new TypeError('Invalid message page');
		const page = value as unknown as BotMessagePage;
		return {
			...page,
			items: page.items.flatMap((item) => {
				const valid = withValidActivity(item);
				return valid === undefined ? [] : [valid];
			}),
		};
	}
	async get(
		botId: string,
		messageId: string,
		cursor?: string,
	): Promise<BotMessageDetail> {
		const value = record(
			await this.transport.query(
				op.get,
				json({ botId, messageId, ...(cursor ? { cursor } : {}) }),
			),
		);
		if (
			typeof value.text !== 'string' ||
			!value.message ||
			typeof value.message !== 'object'
		)
			throw new TypeError('Invalid message detail');
		const detail = value as unknown as BotMessageDetail;
		const message = withValidActivity(detail.message);
		if (message === undefined) throw new TypeError('Invalid message action');
		return { ...detail, message };
	}
	async post(
		botId: string,
		text: string,
		key: string,
		uploads: readonly string[] = [],
		/** A root's ID: post as a reply in that thread. */
		threadId?: string,
	): Promise<{ message: BotMessage; sessionId?: string; error?: string }> {
		return record(
			await this.transport.command(op.post, {
				botId,
				text,
				key,
				...(uploads.length ? { uploads: [...uploads] } : {}),
				...(threadId ? { threadId } : {}),
			}),
		) as unknown as { message: BotMessage; sessionId?: string; error?: string };
	}
	/** Stages one file of any type for a later post. The server types it by content and bounds its size. */
	async upload(
		botId: string,
		name: string,
		bytes: Uint8Array,
	): Promise<BotMessageUpload> {
		const r = record(
			await this.transport.commandWithBody(op.upload, { botId, name }, bytes),
		);
		const a = r.attachment as Record<string, unknown> | undefined;
		if (
			typeof r.token !== 'string' ||
			!/^[a-f0-9]{24}$/.test(r.token) ||
			!a ||
			typeof a.name !== 'string' ||
			typeof a.size !== 'number' ||
			!Number.isSafeInteger(a.size) ||
			a.size < 1 ||
			a.size > botAttachmentLimit(String(a.mime)) ||
			!knownMime(a.mime)
		)
			throw new TypeError('Invalid upload response');
		return r as unknown as BotMessageUpload;
	}
	async edit(
		botId: string,
		messageId: string,
		revision: number,
		text: string,
	): Promise<void> {
		await this.transport.command(op.edit, { botId, messageId, revision, text });
	}
	async remove(
		botId: string,
		messageId: string,
		revision: number,
	): Promise<void> {
		await this.transport.command(op.remove, { botId, messageId, revision });
	}
	/** Start a fresh execution for a user message whose start failed. */
	async retry(
		botId: string,
		messageId: string,
		revision: number,
		attempt: number,
	): Promise<{ message: BotMessage; sessionId?: string; error?: string }> {
		return record(
			await this.transport.command(op.retry, {
				botId,
				messageId,
				revision,
				attempt,
			}),
		) as unknown as { message: BotMessage; sessionId?: string; error?: string };
	}
	/** Hide a user message's start-failure warning on every client. */
	async dismiss(
		botId: string,
		messageId: string,
		revision: number,
		attempt: number,
	): Promise<BotMessage> {
		return record(
			await this.transport.command(op.dismiss, {
				botId,
				messageId,
				revision,
				attempt,
			}),
		) as unknown as BotMessage;
	}
	/** Acknowledge this bot's posts through the latest sequence this client has
	 * observed; later posts keep their notification. */
	async acknowledge(botId: string, throughSequence: number): Promise<void> {
		await this.transport.command(
			op.acknowledge,
			json({ botId, throughSequence }),
		);
	}
	async clear(botId: string): Promise<void> {
		await this.transport.command(op.clear, { botId, confirmed: true });
	}
	async events(
		botId: string,
		options: { cursor?: string; limit?: number; waitMs?: number } = {},
	): Promise<BotRuntimeEventPage> {
		return record(
			await this.transport.query(op.events, json({ botId, ...options })),
		) as unknown as BotRuntimeEventPage;
	}
	async attachment(
		botId: string,
		attachmentId: string,
		signal?: AbortSignal,
	): Promise<{ mime: string; bytes: Uint8Array }> {
		const { result, body } = await this.transport.queryWithBody(
			op.attachment,
			{ botId, attachmentId },
			{ signal },
		);
		const r = record(result);
		if (!knownMime(r.mime) || body.length > botAttachmentLimit(String(r.mime)))
			throw new TypeError('Invalid attachment');
		return { mime: String(r.mime), bytes: body };
	}
	/** A message's MDX, compiled: untrusted code, for a sandboxed frame only. */
	async mdx(botId: string, messageId: string): Promise<BotMessageMdx> {
		const r = record(await this.transport.query(op.mdx, { botId, messageId }));
		if (!Number.isSafeInteger(r.mdxRevision) || typeof r.code !== 'string')
			throw new TypeError('Invalid message content');
		return { mdxRevision: r.mdxRevision as number, code: r.code };
	}
	/** The bot's banner, or none, and the events cursor taken with it. */
	async banner(botId: string): Promise<BotBannerState> {
		const value = record(
			await this.transport.query(BOT_BANNER_OPERATIONS.get, json({ botId })),
		);
		if (
			typeof value.revision !== 'number' ||
			typeof value.eventsCursor !== 'string'
		)
			throw new TypeError('Invalid banner state');
		return {
			banner: bannerRecord(value.banner),
			revision: value.revision,
			eventsCursor: value.eventsCursor,
		};
	}
	/** Call one of the banner's declared actions; resolves once its message is stored. */
	async bannerAct(
		botId: string,
		action: {
			contentRevision: number;
			actionId: string;
			values: Readonly<Record<string, string | number>>;
			key: string;
		},
	): Promise<{ messageId: string }> {
		const value = record(
			await this.transport.command(
				BOT_BANNER_OPERATIONS.act,
				json({ botId, ...action }),
			),
		);
		if (typeof value.messageId !== 'string')
			throw new TypeError('Invalid banner action response');
		return { messageId: value.messageId };
	}
	/** Report how the banner's page measured where it is shown. */
	async bannerFit(
		botId: string,
		fit: { contentRevision: number; width: number; contentHeight: number },
	): Promise<void> {
		await this.transport.command(
			BOT_BANNER_OPERATIONS.fit,
			json({ botId, ...fit }),
		);
	}
	watch(botId: string, listener: () => void): () => void {
		return this.transport.subscribe(
			'bots.messages.changed',
			(value) => {
				const r = record(value);
				if (r.botId === botId) listener();
			},
			listener,
		);
	}
}
