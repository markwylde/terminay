import type { BotMessageOrigin } from './botBanner.js';
export interface BotMessageAttachment {
	readonly id: string;
	readonly name: string;
	readonly mime: string;
	readonly size: number;
}
/** A staged user file; `token` is consumed by the post that references it. */
export interface BotMessageUpload {
	readonly token: string;
	readonly attachment: Omit<BotMessageAttachment, 'id'>;
}
/** The type of every attachment whose content is not a raster image. */
export const BOT_OPAQUE_ATTACHMENT_MIME = 'application/octet-stream';
export const BOT_MESSAGE_UPLOAD_LIMITS = Object.freeze({
	/** Raster images: over this the composer asks what to do, resizing fits
	 * within it, and a bot's own post is refused. */
	imageBytes: 2 * 1024 * 1024,
	/** The largest image a user can send as it is; it fits one frame body. */
	imageOriginalBytes: 7 * 1024 * 1024,
	/** The largest image sent as a base64 content block: under 5 MB encoded. */
	nativeImageBytes: 3.5 * 1024 * 1024,
	/** Any other file, stored and delivered as opaque bytes. */
	fileBytes: 5 * 1024 * 1024,
	perMessage: 4,
	imageMimes: Object.freeze([
		'image/png',
		'image/jpeg',
		'image/gif',
		'image/webp',
	] as const),
});
/** Video types Chat can play inline. They are limited and stored as files. */
export const BOT_VIDEO_MIMES = Object.freeze([
	'video/mp4',
	'video/webm',
] as const);
/** Audio types Chat can play inline. They are limited and stored as files. */
export const BOT_AUDIO_MIMES = Object.freeze([
	'audio/mpeg',
	'audio/wav',
	'audio/ogg',
	'audio/flac',
	'audio/mp4',
] as const);
/** Only this many leading bytes decide a type, so a refused file and an
 * accepted one with the same start always get the same type. */
export const BOT_ATTACHMENT_TYPE_BYTES = 64;
const MP4_BRANDS: ReadonlySet<string> = new Set([
	'isom',
	'iso2',
	'iso3',
	'iso4',
	'iso5',
	'iso6',
	'mp41',
	'mp42',
	'avc1',
	'M4V ',
]);
/** An EBML variable-length size at `from`, or undefined when truncated,
 * malformed or the reserved unknown size. */
function ebmlSize(
	bytes: Uint8Array,
	from: number,
): { value: number; next: number } | undefined {
	const first = bytes[from];
	if (first === undefined || first === 0) return undefined;
	const length = Math.clz32(first) - 23;
	if (from + length > bytes.length) return undefined;
	let value = first & (0xff >> length);
	let unknown = value === 0xff >> length;
	for (let i = 1; i < length; i++) {
		const byte = bytes[from + i]!;
		unknown &&= byte === 0xff;
		value = value * 256 + byte;
	}
	return unknown ? undefined : { value, next: from + length };
}
/** Walks the EBML header's children for a DocType of exactly `webm`. */
function isWebm(bytes: Uint8Array): boolean {
	if (![0x1a, 0x45, 0xdf, 0xa3].every((b, i) => bytes[i] === b)) return false;
	const header = ebmlSize(bytes, 4);
	if (!header) return false;
	const declaredEnd = header.next + header.value;
	if (declaredEnd > bytes.length && bytes.length < BOT_ATTACHMENT_TYPE_BYTES)
		return false;
	const end = Math.min(declaredEnd, bytes.length);
	let webm = false;
	let at = header.next;
	while (at < end) {
		const first = bytes[at]!;
		if (first < 0x10) return false;
		const idLength = Math.clz32(first) - 23;
		if (at + idLength > end) return false;
		const isDocType =
			idLength === 2 && first === 0x42 && bytes[at + 1] === 0x82;
		const size = ebmlSize(bytes, at + idLength);
		if (!size || size.next + size.value > end) return false;
		if (isDocType) {
			if (webm) return false;
			webm =
				size.value === 4 &&
				String.fromCharCode(...bytes.subarray(size.next, size.next + 4)) ===
					'webm';
			if (!webm) return false;
		}
		at = size.next + size.value;
	}
	return webm;
}
/** True for an `ftyp` box whose header fits the window and whose major brand
 * passes `brand`. */
function ftypBrand(bytes: Uint8Array, brand: (b: string) => boolean): boolean {
	if (bytes.length < 16) return false;
	const box =
		(bytes[0]! * 0x1000000 +
			(bytes[1]! << 16) +
			(bytes[2]! << 8) +
			bytes[3]!) >>>
		0;
	return (
		box >= 16 &&
		Math.min(box, BOT_ATTACHMENT_TYPE_BYTES) <= bytes.length &&
		box % 4 === 0 &&
		String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp' &&
		brand(String.fromCharCode(...bytes.subarray(8, 12)))
	);
}
/** A complete MPEG-1/2/2.5 Layer III frame header at the start. */
function isMp3Frame(bytes: Uint8Array): boolean {
	if (bytes.length < 4) return false;
	const [b0, b1, b2] = [bytes[0]!, bytes[1]!, bytes[2]!];
	if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return false;
	const version = (b1 >> 3) & 0b11,
		layer = (b1 >> 1) & 0b11,
		bitrate = b2 >> 4,
		rate = (b2 >> 2) & 0b11;
	return (
		version !== 0b01 &&
		layer === 0b01 &&
		bitrate !== 0 &&
		bitrate !== 0xf &&
		rate !== 0b11
	);
}
/** A complete ID3v2 tag header of a known major version. */
/** Flag bits an ID3v2 header of each major version leaves reserved. */
const ID3_RESERVED_FLAGS: Readonly<Record<number, number>> = {
	2: 0x3f,
	3: 0x1f,
	4: 0x0f,
};
/** A complete ID3v2 tag header of a known major version with no reserved
 * flag set. */
function isId3(bytes: Uint8Array): boolean {
	const reserved = ID3_RESERVED_FLAGS[bytes[3] ?? -1];
	return (
		bytes.length >= 10 &&
		bytes[0] === 0x49 &&
		bytes[1] === 0x44 &&
		bytes[2] === 0x33 &&
		reserved !== undefined &&
		bytes[4] !== 0xff &&
		(bytes[5]! & reserved) === 0 &&
		[6, 7, 8, 9].every((i) => bytes[i]! < 0x80)
	);
}
/** Each codec's identification header: its signature and shortest length. */
const OGG_AUDIO_HEADERS: readonly {
	signature: readonly number[];
	minLength: number;
}[] = [
	{
		signature: [0x01, ...[...'vorbis'].map((c) => c.charCodeAt(0))],
		minLength: 30,
	},
	{ signature: [...'OpusHead'].map((c) => c.charCodeAt(0)), minLength: 19 },
];
/** The first page of an Ogg stream whose first packet, of the length its
 * lacing values declare, is a Vorbis or Opus identification header. */
function isOggAudio(bytes: Uint8Array): boolean {
	if (bytes.length < 27) return false;
	if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'OggS') return false;
	if (bytes[4] !== 0 || (bytes[5]! & 0x02) === 0) return false;
	const segments = bytes[26]!;
	const packet = 27 + segments;
	if (segments === 0 || packet > bytes.length) return false;
	// Lacing values of 255 continue the first packet; a smaller one ends it.
	let length = 0;
	for (let i = 27; i < packet; i++) {
		length += bytes[i]!;
		if (bytes[i]! < 255) break;
	}
	return OGG_AUDIO_HEADERS.some(
		({ signature, minLength }) =>
			length >= minLength &&
			packet + signature.length <= bytes.length &&
			signature.every((b, i) => bytes[packet + i] === b),
	);
}
function audioType(bytes: Uint8Array): string | undefined {
	const ascii = (from: number, to: number) =>
		String.fromCharCode(...bytes.subarray(from, to));
	if (isId3(bytes) || isMp3Frame(bytes)) return 'audio/mpeg';
	if (bytes.length >= 12 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE')
		return 'audio/wav';
	if (isOggAudio(bytes)) return 'audio/ogg';
	if (bytes.length >= 4 && ascii(0, 4) === 'fLaC') return 'audio/flac';
	if (ftypBrand(bytes, (b) => b === 'M4A ')) return 'audio/mp4';
	return undefined;
}
function videoType(bytes: Uint8Array): string | undefined {
	if (ftypBrand(bytes, (b) => MP4_BRANDS.has(b))) return 'video/mp4';
	return isWebm(bytes) ? 'video/webm' : undefined;
}
/** Image, audio or video type from magic bytes, or the opaque type. Never
 * trusts names. */
export function botAttachmentType(content: Uint8Array): string {
	const head = content.subarray(0, BOT_ATTACHMENT_TYPE_BYTES);
	const at = (i: number) => head[i] ?? -1;
	const ascii = (from: number, to: number) =>
		String.fromCharCode(...head.subarray(from, to));
	if (
		[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
			(b, i) => at(i) === b,
		)
	)
		return 'image/png';
	if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg';
	if (/^GIF8[79]a$/.test(ascii(0, 6))) return 'image/gif';
	if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
	return audioType(head) ?? videoType(head) ?? BOT_OPAQUE_ATTACHMENT_MIME;
}
export function isBotImageMime(mime: string): boolean {
	return (BOT_MESSAGE_UPLOAD_LIMITS.imageMimes as readonly string[]).includes(
		mime,
	);
}
export function isBotVideoMime(mime: string): boolean {
	return (BOT_VIDEO_MIMES as readonly string[]).includes(mime);
}
export function isBotAudioMime(mime: string): boolean {
	return (BOT_AUDIO_MIMES as readonly string[]).includes(mime);
}
/** The size limit for stored content of this type. */
export function botAttachmentLimit(mime: string): number {
	return isBotImageMime(mime)
		? BOT_MESSAGE_UPLOAD_LIMITS.imageOriginalBytes
		: BOT_MESSAGE_UPLOAD_LIMITS.fileBytes;
}
/** The size limit for content of this type that a bot posts itself. */
export function botPostLimit(mime: string): number {
	return isBotImageMime(mime)
		? BOT_MESSAGE_UPLOAD_LIMITS.imageBytes
		: BOT_MESSAGE_UPLOAD_LIMITS.fileBytes;
}
/**
 * What a recorded Terminay action created or addressed, by server ID. The
 * server resolves it; it never comes from the agent's own text.
 */
export type BotActionTarget =
	| { readonly kind: 'project'; readonly projectId: string }
	| {
			readonly kind: 'terminal' | 'workflow';
			readonly projectId: string;
			readonly sessionId: string;
	  }
	| { readonly kind: 'automation'; readonly automationId: string }
	| { readonly kind: 'workflowTemplate'; readonly templateId: string }
	| { readonly kind: 'trigger'; readonly triggerId: string }
	| { readonly kind: 'settings' }
	/** The bot's memory index; a Remembered entry links here. */
	| { readonly kind: 'memory' }
	/** A message this bot posted in another bot's channel (ADR-0177). */
	| {
			readonly kind: 'botMessage';
			readonly botId: string;
			readonly messageId: string;
			readonly threadId?: string;
	  };
export const BOT_ACTION_TARGET_KINDS = Object.freeze([
	'project',
	'terminal',
	'workflow',
	'automation',
	'workflowTemplate',
	'trigger',
	'settings',
	'memory',
	'botMessage',
] as const);
/** A server-recorded Terminay action of one execution (ADR-0134). */
export interface BotMessageActivity {
	/** The MCP or runtime trigger tool. */
	readonly tool: string;
	readonly outcome: 'done' | 'failed';
	/** Why a failed call failed, at most 200 bytes. */
	readonly reason?: string;
	readonly target?: BotActionTarget;
	/** Identical consecutive actions folded into this entry. */
	readonly count: number;
}
const ACTION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/;
/** A well-formed action target, or undefined. Every ID is opaque data. */
export function botActionTarget(value: unknown): BotActionTarget | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		return undefined;
	const v = value as Record<string, unknown>;
	const ok = (field: unknown): field is string =>
		typeof field === 'string' && ACTION_ID.test(field);
	switch (v.kind) {
		case 'project':
			return ok(v.projectId)
				? { kind: 'project', projectId: v.projectId }
				: undefined;
		case 'terminal':
		case 'workflow':
			return ok(v.projectId) && ok(v.sessionId)
				? { kind: v.kind, projectId: v.projectId, sessionId: v.sessionId }
				: undefined;
		case 'automation':
			return ok(v.automationId)
				? { kind: 'automation', automationId: v.automationId }
				: undefined;
		case 'workflowTemplate':
			return ok(v.templateId)
				? { kind: 'workflowTemplate', templateId: v.templateId }
				: undefined;
		case 'trigger':
			return ok(v.triggerId)
				? { kind: 'trigger', triggerId: v.triggerId }
				: undefined;
		case 'settings':
			return { kind: 'settings' };
		case 'memory':
			return { kind: 'memory' };
		case 'botMessage':
			return ok(v.botId) &&
				ok(v.messageId) &&
				(v.threadId === undefined || ok(v.threadId))
				? {
						kind: 'botMessage',
						botId: v.botId,
						messageId: v.messageId,
						...(v.threadId === undefined
							? {}
							: { threadId: v.threadId as string }),
					}
				: undefined;
		default:
			return undefined;
	}
}
/** A well-formed activity, or undefined. */
export function botMessageActivity(
	value: unknown,
): BotMessageActivity | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		return undefined;
	const v = value as Record<string, unknown>;
	if (
		typeof v.tool !== 'string' ||
		!/^[a-z][a-z0-9_]{0,63}$/.test(v.tool) ||
		(v.outcome !== 'done' && v.outcome !== 'failed') ||
		!Number.isSafeInteger(v.count) ||
		(v.count as number) < 1 ||
		(v.reason !== undefined &&
			(typeof v.reason !== 'string' || v.reason.length > 200))
	)
		return undefined;
	const target = v.target === undefined ? undefined : botActionTarget(v.target);
	if (v.target !== undefined && target === undefined) return undefined;
	return {
		tool: v.tool,
		outcome: v.outcome,
		...(typeof v.reason === 'string' ? { reason: v.reason } : {}),
		...(target ? { target } : {}),
		count: v.count as number,
	};
}
export interface BotMessage {
	readonly id: string;
	readonly botId: string;
	readonly sequence: number;
	readonly revision: number;
	readonly author: 'user' | 'bot';
	readonly executionId: string | null;
	readonly createdAt: number;
	readonly updatedAt: number;
	readonly dispatch?: {
		readonly state: 'pending' | 'started' | 'failed';
		readonly executionId: string | null;
		readonly error?: string;
		/** Start attempt number; absent means the first attempt. */
		readonly attempt?: number;
		/** The user dismissed this start failure's warning. */
		readonly dismissed?: boolean;
	};
	readonly text: string;
	/**
	 * Present when the bot shows MDX under the text (bot-live-messages): the
	 * revision that last changed it. `mdx` reads it, compiled.
	 */
	readonly mdxRevision?: number;
	readonly attachments: readonly BotMessageAttachment[];
	/** Present on a recorded Terminay action, never on a post (ADR-0134). */
	readonly activity?: BotMessageActivity;
	/** The thread's root, for a reply; absent for a top-level message. */
	readonly threadId?: string;
	/**
	 * The bot that posted this message when it is not the log's own bot
	 * (ADR-0177). Only on a bot-authored message; never a copy of the name.
	 */
	readonly authorBotId?: string;
	/** Other bots a user's post @mentions, in order (bot-mentions). */
	readonly mentions?: readonly string[];
	/** Further mentioned bots past the limit, never handed over. */
	readonly mentionsOverflow?: readonly string[];
	/** Bots still to answer this message's hand-over; derived, never stored. */
	readonly handOver?: { readonly waiting: readonly string[] };
	/** Set by the server on a user message a banner action posted. */
	readonly origin?: BotMessageOrigin;
	/** Derived for a root with replies; never stored. */
	readonly thread?: BotThreadSummary;
}
/** The source of a message's MDX, in bytes of UTF-8. */
export const BOT_MESSAGE_MDX_BYTES = 32 * 1024;
/** What compiled MDX calls the React its frame provides. */
export const BOT_MESSAGE_MDX_REACT = 'terminayReact';
/** The tallest a message's MDX is drawn; beyond it, it scrolls inside itself. */
export const BOT_MESSAGE_MDX_HEIGHT = 1200;
/**
 * A message's MDX, compiled: the body of an async function (ADR-0229).
 * Untrusted code. A client runs it only in the app-view sandbox.
 */
export interface BotMessageMdx {
	readonly mdxRevision: number;
	readonly code: string;
}
/** At most this many bots are handed one user message. */
export const BOT_MENTION_LIMIT = 5;
/** A root's replies, as derived when the root is read. */
export interface BotThreadSummary {
	readonly replyCount: number;
	/** Null when the thread holds only recorded actions. */
	readonly lastReplyAt: number | null;
	readonly lastReplySequence: number | null;
	/** The latest bot reply's sequence; null when only the user replied. */
	readonly lastBotReplySequence: number | null;
	/** Who has replied, most recent first, each once. */
	readonly authors: readonly ('user' | 'bot')[];
	/**
	 * The bots that have replied, most recent first, each once: the log's own
	 * bot by its ID, and any other bot that posted in the thread (ADR-0177).
	 */
	readonly replyBots: readonly string[];
	/** The Terminay actions recorded in the thread. Absent when it has none. */
	readonly actions?: BotThreadActions;
}
export interface BotThreadActions {
	/** Every action, counting each repeat folded into one entry. */
	readonly count: number;
	/** When the latest was recorded, a folded repeat included. */
	readonly lastAt: number;
	readonly lastSequence: number;
}
export interface BotMessageSummary
	extends Omit<BotMessage, 'text' | 'attachments'> {
	readonly excerpt: string;
	readonly textBytes: number;
	readonly attachmentCount: number;
}
export interface BotMessagePage {
	readonly items: readonly BotMessageSummary[];
	readonly nextCursor: string | null;
	readonly eventsCursor: string;
	readonly total: number;
	readonly truncated: boolean;
}
/** The longest snippet a message search result carries, in UTF-16 units. */
export const BOT_MESSAGE_SEARCH_SNIPPET_CHARS = 160;
/** One message a cross-bot search found: never its full text or attachments. */
export interface BotMessageSearchResult {
	readonly botId: string;
	readonly messageId: string;
	readonly author: 'user' | 'bot';
	/** The bot that posted it when that is not the log's own bot. */
	readonly authorBotId?: string;
	readonly createdAt: number;
	/** The thread's root, for a reply; absent for a top-level message. */
	readonly threadId?: string;
	/** Text around the first match, whitespace collapsed, with an ellipsis
	 * where it was cut. */
	readonly snippet: string;
	/** Where the match is in `snippet`, in UTF-16 units. */
	readonly matchStart: number;
	readonly matchLength: number;
}
export interface BotMessageSearchPage {
	readonly items: readonly BotMessageSearchResult[];
	readonly nextCursor: string | null;
	readonly truncated: boolean;
}
export interface BotMessageDetail {
	readonly message: Omit<BotMessage, 'text'>;
	readonly text: string;
	readonly nextCursor: string | null;
	readonly truncated: boolean;
}
export interface BotRuntimeEvent {
	readonly sequence: number;
	readonly type: string;
	readonly subjectId: string;
	readonly revision: number;
	readonly at: number;
}
export interface BotRuntimeEventPage {
	readonly items: readonly BotRuntimeEvent[];
	readonly nextCursor: string;
	readonly hasMore: boolean;
	readonly gap: boolean;
}
export const BOT_MESSAGE_OPERATIONS = Object.freeze({
	list: 'bots.messages.list',
	get: 'bots.messages.get',
	/** A message's MDX, compiled. */
	mdx: 'bots.messages.mdx',
	post: 'bots.messages.post',
	edit: 'bots.messages.edit',
	remove: 'bots.messages.remove',
	clear: 'bots.messages.clear',
	acknowledge: 'bots.messages.acknowledge',
	events: 'bots.messages.events',
	attachment: 'bots.messages.attachment',
	upload: 'bots.messages.upload',
	retry: 'bots.messages.retry',
	dismiss: 'bots.messages.dismiss',
	/** Every bot's log at once, for a client (`bots.messages.search.v1`). */
	search: 'bots.messages.search',
});
