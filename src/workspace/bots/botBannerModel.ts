/**
 * The parts of a bot's banner that need no DOM (bot-banner): its height, the
 * device's collapsed choice, when to tell the server how it fits, and how the
 * banner follows the bot's changes.
 */

import type { BotMessagesClient } from '@terminay/client-core';
import type { BotBannerState } from '@terminay/protocol';

/** How tall the page is drawn: the cap until it reports, then its content up to the cap. */
export function bannerFrameHeight(
	reported: number | undefined,
	cap: number,
): number {
	if (reported === undefined || !Number.isFinite(reported) || reported <= 0)
		return cap;
	return Math.min(Math.ceil(reported), cap);
}

export const BOT_BANNER_COLLAPSED_STORAGE_KEY =
	'terminay.view.bot-banner-collapsed.v1';
/** Bots remembered at most; the oldest choice is forgotten first. */
const MAX_REMEMBERED = 200;

function bannerKey(serverId: string, botId: string): string {
	return JSON.stringify([serverId, botId]);
}

/** The keys of the collapsed banners, oldest first. Anything malformed is none. */
export function parseCollapsedBanners(raw: string | null | undefined): string[] {
	if (!raw) return [];
	try {
		const value: unknown = JSON.parse(raw);
		return Array.isArray(value)
			? value.filter((item): item is string => typeof item === 'string')
			: [];
	} catch {
		return [];
	}
}

/** Whether this bot's banner is collapsed on this device. Expanded unless the user collapsed it. */
export function recallBannerCollapsed(serverId: string, botId: string): boolean {
	try {
		return parseCollapsedBanners(
			globalThis.localStorage?.getItem(BOT_BANNER_COLLAPSED_STORAGE_KEY),
		).includes(bannerKey(serverId, botId));
	} catch {
		return false;
	}
}

export function rememberBannerCollapsed(
	serverId: string,
	botId: string,
	collapsed: boolean,
): void {
	try {
		const key = bannerKey(serverId, botId);
		const keys = parseCollapsedBanners(
			globalThis.localStorage?.getItem(BOT_BANNER_COLLAPSED_STORAGE_KEY),
		).filter((each) => each !== key);
		if (collapsed) keys.push(key);
		globalThis.localStorage?.setItem(
			BOT_BANNER_COLLAPSED_STORAGE_KEY,
			JSON.stringify(keys.slice(-MAX_REMEMBERED)),
		);
	} catch {
		// Storage is full or refused: the choice lasts until the tab closes.
	}
}

export type BannerFit = Readonly<{
	contentRevision: number;
	width: number;
	contentHeight: number;
}>;

/** At most one fit report in this time. */
export const BANNER_FIT_INTERVAL_MS = 1000;

export interface FitReporterEnvironment {
	send(fit: BannerFit): void;
	now(): number;
	setTimeout(callback: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
}

/**
 * Tells the server how the banner measured: after its first size report, then
 * whenever that changes, at most once a second. A change inside the second is
 * sent when it ends, as the latest measure.
 */
export class BannerFitReporter {
	private last: BannerFit | undefined;
	private lastAt = Number.NEGATIVE_INFINITY;
	private waiting: BannerFit | undefined;
	private timer: unknown;

	private readonly environment: FitReporterEnvironment;

	constructor(environment: FitReporterEnvironment) {
		this.environment = environment;
	}

	measured(fit: BannerFit): void {
		const rounded: BannerFit = {
			contentRevision: fit.contentRevision,
			width: Math.round(fit.width),
			contentHeight: Math.round(fit.contentHeight),
		};
		if (!(rounded.width > 0) || !(rounded.contentHeight > 0)) return;
		if (this.timer !== undefined) {
			this.waiting = rounded;
			return;
		}
		if (sameFit(rounded, this.last)) return;
		const wait = this.lastAt + BANNER_FIT_INTERVAL_MS - this.environment.now();
		if (wait <= 0) {
			this.send(rounded);
			return;
		}
		this.waiting = rounded;
		this.timer = this.environment.setTimeout(() => this.flush(), wait);
	}

	/** The banner was collapsed or left: nothing more is sent. */
	stop(): void {
		if (this.timer !== undefined) this.environment.clearTimeout(this.timer);
		this.timer = undefined;
		this.waiting = undefined;
	}

	private flush(): void {
		this.timer = undefined;
		const waiting = this.waiting;
		this.waiting = undefined;
		if (waiting !== undefined && !sameFit(waiting, this.last)) this.send(waiting);
	}

	private send(fit: BannerFit): void {
		this.last = fit;
		this.lastAt = this.environment.now();
		this.environment.send(fit);
	}
}

function sameFit(a: BannerFit, b: BannerFit | undefined): boolean {
	return (
		b !== undefined &&
		a.contentRevision === b.contentRevision &&
		a.width === b.width &&
		a.contentHeight === b.contentHeight
	);
}

/** An event in the bot's message log that means the banner must be read again. */
export function bannerEventNeedsRead(type: string): boolean {
	return type === 'banner.changed' || type === 'messages.cleared';
}

type BannerClient = Pick<BotMessagesClient, 'banner' | 'events' | 'watch'>;

/**
 * Follows one bot's banner: reads it with its events cursor, then reads events
 * from that cursor whenever the server says the bot's messages changed, and
 * reads the banner again on a banner change, a cleared chat or a gap. Returns
 * the way to stop.
 */
export function followBotBanner(
	client: BannerClient,
	botId: string,
	listener: Readonly<{
		state: (state: BotBannerState) => void;
		error: (error: unknown) => void;
	}>,
): () => void {
	let live = true,
		busy = false,
		again = false,
		cursor: string | undefined;
	const load = async () => {
		const state = await client.banner(botId);
		if (!live) return;
		cursor = state.eventsCursor;
		listener.state(state);
	};
	const read = async () => {
		if (busy) {
			again = true;
			return;
		}
		busy = true;
		try {
			if (cursor === undefined) await load();
			let more = cursor !== undefined;
			while (more && live) {
				const page = await client.events(botId, { cursor, limit: 25 });
				if (!live) return;
				if (page.gap || page.items.some((event) => bannerEventNeedsRead(event.type))) {
					// The banner read takes a new cursor with it.
					cursor = undefined;
					again = true;
					break;
				}
				cursor = page.nextCursor;
				more = page.hasMore;
			}
		} catch (error) {
			if (live) listener.error(error);
		} finally {
			busy = false;
			if (again && live) {
				again = false;
				void read();
			}
		}
	};
	const unwatch = client.watch(botId, () => void read());
	void read();
	return () => {
		live = false;
		unwatch();
	};
}
