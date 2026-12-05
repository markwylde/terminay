/**
 * A bot's banner: a short, wide page the bot writes, shown under its chat
 * header (bot-banner, ADR-0177).
 */

/** The page's content, in bytes of UTF-8. */
export const BOT_BANNER_CONTENT_BYTES = 256 * 1024;
/** The summary, in bytes of UTF-8. */
export const BOT_BANNER_SUMMARY_BYTES = 2048;
/** The data, in bytes of JSON. */
export const BOT_BANNER_DATA_BYTES = 32 * 1024;
export const BOT_BANNER_MAX_ACTIONS = 16;
export const BOT_BANNER_LABEL_CHARS = 80;
/** An action's message template, in bytes of UTF-8. */
export const BOT_BANNER_MESSAGE_BYTES = 2048;
export const BOT_BANNER_MAX_VALUES = 16;
/** One action value, in bytes of UTF-8. */
export const BOT_BANNER_VALUE_BYTES = 256;
/** The tallest a banner's page is drawn on a page at least `BOT_BANNER_NARROW_WIDTH` wide. */
export const BOT_BANNER_WIDE_CAP = 400;
/** The tallest a banner's page is drawn on a narrower page. */
export const BOT_BANNER_NARROW_CAP = 300;
export const BOT_BANNER_NARROW_WIDTH = 600;
/** One action per banner in this time: the browser's activation window. */
export const BOT_BANNER_ACTION_INTERVAL_MS = 5000;
/** An action's id. */
export const BOT_BANNER_ACTION_ID = /^[A-Za-z0-9_-]{1,40}$/;
/** A placeholder's or a value's name. */
export const BOT_BANNER_VALUE_NAME = /^[A-Za-z0-9_]{1,40}$/;
/** A placeholder in an action's message; any other brace is literal. */
export const BOT_BANNER_PLACEHOLDER = /\{([A-Za-z0-9_]{1,40})\}/g;

export interface BotBannerAction {
	readonly id: string;
	readonly label: string;
	readonly message: string;
}

export type BotBannerLayout = 'wide' | 'narrow';

/** How the banner's page measured where a client last showed it. */
export interface BotBannerFit {
	readonly layout: BotBannerLayout;
	/** The width of the page the banner was drawn on, which chooses the layout. */
	readonly width: number;
	readonly contentHeight: number;
	/** How far the content exceeds the cap for this layout; 0 when it fits. */
	readonly overflow: number;
	readonly at: number;
}

export interface BotBanner {
	readonly botId: string;
	readonly revision: number;
	/** Changes only when the content or the actions change. */
	readonly contentRevision: number;
	readonly updatedAt: number;
	readonly content: string;
	readonly summary: string;
	readonly data?: unknown;
	readonly actions: readonly BotBannerAction[];
}

/** What a client reads: the banner, or none, and where to follow changes. */
export interface BotBannerState {
	readonly banner: BotBanner | null;
	/** The revision the bot's next change follows. */
	readonly revision: number;
	/** The message log's events cursor, taken with the banner. */
	readonly eventsCursor: string;
}

/** A banner action's origin, recorded on the user message it posted. */
export interface BotMessageOrigin {
	readonly kind: 'banner';
	readonly actionId: string;
	readonly label: string;
	readonly values: Readonly<Record<string, string | number>>;
}

export const BOT_BANNER_OPERATIONS = Object.freeze({
	get: 'bots.banner.get',
	act: 'bots.banner.act',
	fit: 'bots.banner.fit',
});

/** The cap for a page of this width. */
export function botBannerCap(pageWidth: number): number {
	return pageWidth >= BOT_BANNER_NARROW_WIDTH
		? BOT_BANNER_WIDE_CAP
		: BOT_BANNER_NARROW_CAP;
}

/** The layout for a page of this width. */
export function botBannerLayout(pageWidth: number): BotBannerLayout {
	return pageWidth >= BOT_BANNER_NARROW_WIDTH ? 'wide' : 'narrow';
}

/** A well-formed origin, or undefined. */
export function botMessageOrigin(value: unknown): BotMessageOrigin | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value))
		return undefined;
	const v = value as Record<string, unknown>;
	if (
		v.kind !== 'banner' ||
		typeof v.actionId !== 'string' ||
		!BOT_BANNER_ACTION_ID.test(v.actionId) ||
		typeof v.label !== 'string' ||
		// Characters, as banner_set counts them, not UTF-16 units.
		[...v.label].length > BOT_BANNER_LABEL_CHARS ||
		!v.values ||
		typeof v.values !== 'object' ||
		Array.isArray(v.values)
	)
		return undefined;
	const values: Record<string, string | number> = {};
	for (const [name, item] of Object.entries(v.values)) {
		if (
			!BOT_BANNER_VALUE_NAME.test(name) ||
			!(typeof item === 'string' || (typeof item === 'number' && Number.isFinite(item)))
		)
			return undefined;
		values[name] = item;
	}
	return { kind: 'banner', actionId: v.actionId, label: v.label, values };
}
