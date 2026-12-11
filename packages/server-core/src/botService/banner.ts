/**
 * A bot's banner (bot-banner, ADR-0180): stored in `banner.json` beside the
 * bot's message log, so a page of up to 256 KiB is not rewritten with every
 * message. After a clear the file stays as a tombstone, so revisions only
 * increase and idempotency keys are not forgotten.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import {
	BOT_BANNER_ACTION_ID,
	BOT_BANNER_CONTENT_BYTES,
	BOT_BANNER_DATA_BYTES,
	BOT_BANNER_LABEL_CHARS,
	BOT_BANNER_MAX_ACTIONS,
	BOT_BANNER_MAX_VALUES,
	BOT_BANNER_MESSAGE_BYTES,
	BOT_BANNER_SUMMARY_BYTES,
	BOT_BANNER_VALUE_BYTES,
	BOT_BANNER_VALUE_NAME,
	type BotBanner,
	type BotBannerAction,
	type BotBannerFit,
	type BotBannerLayout,
	botBannerCap,
	botBannerLayout,
	botEnvironmentId,
} from '@terminay/protocol';
import { writeFileDurablySync } from '../durableFile.js';
import { BotError } from './store.js';

/** Idempotency keys kept per bot: the most recent writes. */
const KEPT_KEYS = 64;

interface StoredKey {
	readonly key: string;
	readonly hash: string;
	readonly result: BotBannerWriteResult;
}
interface BannerFile {
	version: 1;
	revision: number;
	contentRevision: number;
	updatedAt: number;
	banner: Omit<BotBanner, 'botId' | 'revision' | 'contentRevision' | 'updatedAt'> | null;
	keys: StoredKey[];
}
export interface BotBannerWriteResult {
	readonly revision: number;
	readonly contentRevision: number;
	readonly cleared?: true;
}
export interface BotBannerInput {
	readonly content: string;
	readonly summary: string;
	readonly data?: unknown;
	readonly actions?: unknown;
	/**
	 * Where the content was read from. When given, the idempotency key is
	 * matched against it rather than the content, so a retry can be answered
	 * before the file is read again (see `replaySet`).
	 */
	readonly source?: string;
}

const bytes = (value: string): number => Buffer.byteLength(value, 'utf8');
const sha = (value: unknown): string =>
	createHash('sha256').update(JSON.stringify(value)).digest('hex');

/**
 * Redact every string in a JSON-shaped value: string values, object keys and
 * array items. Walks with an explicit stack, so deep nesting cannot overflow
 * the call stack before the data is checked. Numbers, booleans and null are
 * kept as they are; the caller checks the result with `bannerData`.
 */
export function redactBannerJson(
	value: unknown,
	redact: (value: string) => string,
): unknown {
	const copy = (item: unknown): unknown => {
		if (typeof item === 'string') return redact(item);
		if (Array.isArray(item)) return new Array<unknown>(item.length);
		// Any other object is walked as a plain one, whatever its prototype,
		// so nothing reaches the store unredacted.
		if (item !== null && typeof item === 'object') return {};
		return item;
	};
	const root = copy(value);
	const stack: Array<[unknown, unknown]> = [];
	if (root !== value) stack.push([value, root]);
	while (stack.length) {
		const [from, to] = stack.pop() as [unknown, unknown];
		if (typeof from === 'string') continue;
		const entries: Array<[string | number, unknown]> = Array.isArray(from)
			? from.map((item, index) => [index, item])
			: Object.entries(from as Record<string, unknown>);
		for (const [name, item] of entries) {
			const next = copy(item);
			if (typeof name === 'number') (to as unknown[])[name] = next;
			// defineProperty, so a `__proto__` key stays a plain key.
			else
				Object.defineProperty(to, redact(name), {
					value: next,
					enumerable: true,
					writable: true,
					configurable: true,
				});
			if (next !== item && typeof item !== 'string') stack.push([item, next]);
		}
	}
	return root;
}

/**
 * Redact a banner's declared actions: each action's id, label and message.
 * Anything malformed is kept as it is, so `bannerActions` refuses it.
 */
export function redactBannerActions(
	value: unknown,
	redact: (value: string) => string,
): unknown {
	if (!Array.isArray(value)) return value;
	return value.map((item) => {
		if (!item || typeof item !== 'object' || Array.isArray(item)) return item;
		const out: Record<string, unknown> = { ...(item as Record<string, unknown>) };
		for (const field of ['id', 'label', 'message'])
			if (typeof out[field] === 'string') out[field] = redact(out[field] as string);
		return out;
	});
}

/** The summary: one line of at most 2 KiB. */
export function bannerSummary(value: unknown): string {
	if (typeof value !== 'string')
		throw new BotError('validation', 'The summary must be text');
	if (bytes(value) > BOT_BANNER_SUMMARY_BYTES)
		throw new BotError(
			'validation',
			`The summary is over ${BOT_BANNER_SUMMARY_BYTES} bytes`,
		);
	if (CONTROL.test(value))
		throw new BotError(
			'validation',
			'The summary is one line, with no line breaks or control characters',
		);
	return value;
}

/** The data: any JSON value of at most 32 KiB. */
export function bannerData(value: unknown): unknown {
	let json: string | undefined;
	try {
		json = JSON.stringify(value);
	} catch {
		json = undefined;
	}
	if (json === undefined)
		throw new BotError('validation', 'The data must be a JSON value');
	if (bytes(json) > BOT_BANNER_DATA_BYTES)
		throw new BotError(
			'validation',
			`The data is over ${BOT_BANNER_DATA_BYTES} bytes of JSON`,
		);
	return JSON.parse(json);
}

/** The page: UTF-8 HTML of at most 256 KiB. */
export function bannerContent(value: unknown): string {
	if (typeof value !== 'string')
		throw new BotError('validation', 'The page must be text');
	if (bytes(value) > BOT_BANNER_CONTENT_BYTES)
		throw new BotError(
			'validation',
			`The page is over ${BOT_BANNER_CONTENT_BYTES} bytes`,
		);
	if (!value.trim()) throw new BotError('validation', 'The page is empty');
	return value;
}

/** Declared actions, checked when the banner is set. */
export function bannerActions(value: unknown): BotBannerAction[] {
	if (value === undefined) return [];
	if (!Array.isArray(value) || value.length > BOT_BANNER_MAX_ACTIONS)
		throw new BotError(
			'validation',
			`Actions must be a list of at most ${BOT_BANNER_MAX_ACTIONS}`,
		);
	const seen = new Set<string>();
	return value.map((item) => {
		if (!item || typeof item !== 'object' || Array.isArray(item))
			throw new BotError('validation', 'Each action must be an object');
		const { id, label, message } = item as Record<string, unknown>;
		if (typeof id !== 'string' || !BOT_BANNER_ACTION_ID.test(id))
			throw new BotError(
				'validation',
				'An action id is 1 to 40 characters from A-Z, a-z, 0-9, _ and -',
			);
		if (seen.has(id))
			throw new BotError('validation', `Action id ${id} is used twice`);
		seen.add(id);
		if (
			typeof label !== 'string' ||
			!label.trim() ||
			[...label].length > BOT_BANNER_LABEL_CHARS ||
			CONTROL.test(label)
		)
			throw new BotError(
				'validation',
				`Action ${id} needs a one-line label of at most ${BOT_BANNER_LABEL_CHARS} characters`,
			);
		if (
			typeof message !== 'string' ||
			!message.trim() ||
			bytes(message) > BOT_BANNER_MESSAGE_BYTES
		)
			throw new BotError(
				'validation',
				`Action ${id} needs a message of at most ${BOT_BANNER_MESSAGE_BYTES} bytes`,
			);
		if (MESSAGE_CONTROL.test(message))
			throw new BotError(
				'validation',
				`Action ${id}'s message has a control character other than a tab or line break`,
			);
		return { id, label, message };
	});
}

// Matches `{name}` for a valid name; any other brace is literal.
const PLACEHOLDER = /\{([A-Za-z0-9_]{1,40})\}/g;
// Line breaks and other control characters, including U+2028 and U+2029.
const CONTROL = new RegExp('[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]', 'u');
/** Control characters a multi-line message may not hold: all but tab and line feed. */
const MESSAGE_CONTROL = new RegExp('[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f]', 'u');

/** The values a page sent: at most 16 short strings or numbers. */
export function bannerValues(value: unknown): Record<string, string | number> {
	if (value === undefined) return {};
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new BotError('validation', 'Values must be an object');
	const entries = Object.entries(value);
	if (entries.length > BOT_BANNER_MAX_VALUES)
		throw new BotError(
			'validation',
			`At most ${BOT_BANNER_MAX_VALUES} values`,
		);
	const out: Record<string, string | number> = {};
	for (const [name, item] of entries) {
		if (!BOT_BANNER_VALUE_NAME.test(name))
			throw new BotError('validation', 'Invalid value name');
		if (typeof item === 'number') {
			if (!Number.isFinite(item))
				throw new BotError('validation', `Value ${name} is not a finite number`);
			out[name] = item;
			continue;
		}
		if (typeof item !== 'string')
			throw new BotError('validation', `Value ${name} must be text or a number`);
		if (bytes(item) > BOT_BANNER_VALUE_BYTES)
			throw new BotError(
				'validation',
				`Value ${name} is over ${BOT_BANNER_VALUE_BYTES} bytes`,
			);
		if (CONTROL.test(item))
			throw new BotError(
				'validation',
				`Value ${name} has a line break or control character`,
			);
		out[name] = item;
	}
	return out;
}

/** Fill each placeholder once; inserted values are never read again. */
export function fillBannerMessage(
	template: string,
	values: Readonly<Record<string, string | number>>,
): string {
	const missing = new Set<string>();
	const filled = template.replace(PLACEHOLDER, (_whole, name: string) => {
		if (!Object.hasOwn(values, name)) {
			missing.add(name);
			return '';
		}
		const value = values[name]!;
		return typeof value === 'number' ? String(value) : value;
	});
	if (missing.size)
		throw new BotError(
			'validation',
			`Missing a value for ${[...missing].join(', ')}`,
		);
	return filled;
}

/** The latest fit per layout, for one content revision. In memory only. */
interface Fits {
	readonly contentRevision: number;
	readonly byLayout: Map<BotBannerLayout, BotBannerFit>;
}

export class BotBannerStore {
	private files = new Map<string, BannerFile>();
	private fits = new Map<string, Fits>();
	constructor(
		private readonly root: string,
		/** Records `banner.changed` in the bot's message events. */
		private readonly changed: (botId: string, revision: number) => void,
		private readonly now = Date.now,
	) {}
	private path(botId: string): string {
		return join(this.root, botEnvironmentId(botId), 'banner.json');
	}
	private file(botId: string): BannerFile {
		const cached = this.files.get(botId);
		if (cached) return cached;
		let loaded: BannerFile | undefined;
		try {
			loaded = parseFile(JSON.parse(readFileSync(this.path(botId), 'utf8')));
		} catch (error) {
			if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT')
				throw new BotError('state_unreadable', 'Invalid bot banner state');
		}
		const file = loaded ?? {
			version: 1,
			revision: 0,
			contentRevision: 0,
			updatedAt: 0,
			banner: null,
			keys: [],
		};
		this.files.set(botId, file);
		return file;
	}
	private write(botId: string, next: BannerFile): void {
		mkdirSync(join(this.root, botEnvironmentId(botId)), {
			recursive: true,
			mode: 0o700,
		});
		writeFileDurablySync(this.path(botId), JSON.stringify(next), {
			keepPrevious: true,
			mode: 0o600,
		});
		this.files.set(botId, next);
		// Fit reports are kept by content revision, so a new page drops them
		// and a data change keeps them.
		if (this.fits.get(botId)?.contentRevision !== next.contentRevision)
			this.fits.delete(botId);
		// The banner stands even when its event cannot be recorded: clients
		// read the banner afresh, and executions read it with banner_get.
		try {
			this.changed(botId, next.revision);
		} catch {
			// Message storage full or unreadable; the next read catches up.
		}
	}
	/** The banner, or null, and the revision the next change follows. */
	get(botId: string): { banner: BotBanner | null; revision: number } {
		const f = this.file(botId);
		return {
			banner: f.banner
				? {
						botId,
						revision: f.revision,
						contentRevision: f.contentRevision,
						updatedAt: f.updatedAt,
						...structuredClone(f.banner),
					}
				: null,
			revision: f.revision,
		};
	}
	/**
	 * A revision-checked, idempotent write. The key is looked up first, so a
	 * retry of a write that succeeded returns its result even though the
	 * revision it names is now stale.
	 */
	/** The stored result of a key, or undefined; a conflict if it was used otherwise. */
	private replay(botId: string, key: string, hashed: unknown) {
		const prior = this.file(botId).keys.find((k) => k.key === key);
		if (!prior) return undefined;
		if (prior.hash !== sha(hashed))
			throw new BotError(
				'conflict',
				'Idempotency key was already used with different arguments',
			);
		return prior.result;
	}
	/** What a `set` hashes for its key. */
	private setRequest(input: Omit<BotBannerInput, 'content'> & { content?: string }, revision: unknown) {
		const summary = bannerSummary(input.summary),
			actions = bannerActions(input.actions),
			data = input.data === undefined ? undefined : bannerData(input.data);
		return {
			summary,
			actions,
			data,
			hashed:
				input.source === undefined
					? { op: 'set', revision, content: input.content, summary, actions, data }
					: { op: 'set', revision, source: input.source, summary, actions, data },
		};
	}
	/**
	 * A `set` read from a file, looked up by key before the file is read: the
	 * stored result of a retry, or undefined when the write is new.
	 */
	replaySet(
		botId: string,
		input: Omit<BotBannerInput, 'content'> & { readonly source: string },
		revision: unknown,
		key: string,
	): BotBannerWriteResult | undefined {
		return this.replay(botId, key, this.setRequest(input, revision).hashed);
	}
	private mutate(
		botId: string,
		args: { readonly revision: unknown; readonly key: string; readonly hashed: unknown },
		apply: (f: BannerFile) => Omit<BannerFile, 'keys' | 'version'>,
	): BotBannerWriteResult {
		const prior = this.replay(botId, args.key, args.hashed);
		if (prior) return prior;
		const f = this.file(botId),
			hash = sha(args.hashed);
		if (!Number.isSafeInteger(args.revision) || (args.revision as number) < 0)
			throw new BotError('validation', 'revision must be a whole number');
		if (args.revision !== f.revision)
			throw new BotError(
				'conflict',
				`The banner is at revision ${f.revision}; read it again with banner_get`,
			);
		const body = apply(f);
		const result: BotBannerWriteResult = {
			revision: body.revision,
			contentRevision: body.contentRevision,
			...(body.banner === null ? { cleared: true as const } : {}),
		};
		this.write(botId, {
			version: 1,
			...body,
			keys: [...f.keys, { key: args.key, hash, result }].slice(-KEPT_KEYS),
		});
		return result;
	}
	set(
		botId: string,
		input: BotBannerInput,
		revision: unknown,
		key: string,
	): BotBannerWriteResult {
		const content = bannerContent(input.content),
			{ summary, actions, data, hashed } = this.setRequest(
				{ ...input, content },
				revision,
			);
		return this.mutate(
			botId,
			{ revision, key, hashed },
			(f) => ({
				revision: f.revision + 1,
				contentRevision: f.contentRevision + 1,
				updatedAt: this.now(),
				banner: {
					content,
					summary,
					actions,
					...(data === undefined ? {} : { data }),
				},
			}),
		);
	}
	data(
		botId: string,
		change: { readonly data?: unknown; readonly summary?: unknown },
		revision: unknown,
		key: string,
	): BotBannerWriteResult {
		const hasData = Object.hasOwn(change, 'data') && change.data !== undefined,
			hasSummary = change.summary !== undefined;
		if (!hasData && !hasSummary)
			throw new BotError('validation', 'Give data, a summary, or both');
		const data = hasData ? bannerData(change.data) : undefined,
			summary = hasSummary ? bannerSummary(change.summary) : undefined;
		return this.mutate(
			botId,
			{ revision, key, hashed: { op: 'data', revision, data, summary } },
			(f) => {
				if (!f.banner)
					throw new BotError('not_found', 'This bot has no banner');
				return {
					revision: f.revision + 1,
					contentRevision: f.contentRevision,
					updatedAt: this.now(),
					banner: {
						...f.banner,
						...(summary === undefined ? {} : { summary }),
						...(hasData ? { data } : {}),
					},
				};
			},
		);
	}
	clear(botId: string, revision: unknown, key: string): BotBannerWriteResult {
		return this.mutate(
			botId,
			{ revision, key, hashed: { op: 'clear', revision } },
			(f) => {
				if (!f.banner)
					throw new BotError('not_found', 'This bot has no banner');
				return {
					revision: f.revision + 1,
					contentRevision: f.contentRevision,
					updatedAt: this.now(),
					banner: null,
				};
			},
		);
	}
	/** A client's measurement of the current page. Information only. */
	fit(
		botId: string,
		contentRevision: number,
		width: number,
		contentHeight: number,
	): void {
		const f = this.file(botId);
		if (!f.banner || contentRevision !== f.contentRevision) return;
		if (
			!Number.isFinite(width) ||
			width <= 0 ||
			width > 100_000 ||
			!Number.isFinite(contentHeight) ||
			contentHeight < 0 ||
			contentHeight > 1_000_000
		)
			throw new BotError('validation', 'Invalid fit report');
		let fits = this.fits.get(botId);
		if (!fits || fits.contentRevision !== contentRevision) {
			fits = { contentRevision, byLayout: new Map() };
			this.fits.set(botId, fits);
		}
		const layout = botBannerLayout(width),
			height = Math.round(contentHeight);
		fits.byLayout.set(layout, {
			layout,
			width: Math.round(width),
			contentHeight: height,
			overflow: Math.max(0, height - botBannerCap(width)),
			at: this.now(),
		});
	}
	fitReports(botId: string): BotBannerFit[] {
		const f = this.file(botId),
			fits = this.fits.get(botId);
		if (!f.banner || !fits || fits.contentRevision !== f.contentRevision)
			return [];
		return [...fits.byLayout.values()];
	}
	/** The bot is being deleted: its directory goes with its message log. */
	removeBot(botId: string): void {
		this.files.delete(botId);
		this.fits.delete(botId);
		rmSync(this.path(botId), { force: true });
	}
}

function parseFile(raw: unknown): BannerFile {
	const d = raw as Partial<BannerFile> | null;
	if (
		!d ||
		d.version !== 1 ||
		!Number.isSafeInteger(d.revision) ||
		!Number.isSafeInteger(d.contentRevision) ||
		!Number.isSafeInteger(d.updatedAt) ||
		!Array.isArray(d.keys)
	)
		throw new Error('Invalid bot banner state');
	if (d.banner !== null) {
		const b = d.banner as Record<string, unknown> | undefined;
		if (!b) throw new Error('Invalid bot banner state');
		bannerContent(b.content);
		bannerSummary(b.summary);
		bannerActions(b.actions);
	}
	return d as BannerFile;
}
