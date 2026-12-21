/**
 * The host side of a page a bot wrote: its banner (bot-banner, ADR-0180), or
 * a message's MDX, which has no actions (bot-live-messages, ADR-0229).
 *
 * The page is untrusted. It runs in the app-view sandbox proxy and may say
 * only four things: start up, report its size, call one of the actions its
 * bot declared, and ask to open a link. Everything else is refused. Unlike an
 * app window's bridge, it has no way to send a message of the page's own words.
 *
 * The bridge has no DOM: the banner gives it the proxy frame's window to
 * accept messages from, a way to post to that frame, and what the page may
 * cause, which keeps the contract testable without a browser.
 */

import {
	BOT_BANNER_ACTION_ID,
	BOT_BANNER_ACTION_INTERVAL_MS,
	BOT_BANNER_MAX_VALUES,
	BOT_BANNER_VALUE_BYTES,
	BOT_BANNER_VALUE_NAME,
} from '@terminay/protocol';
import {
	APP_VIEW_PROXY_KEY,
	APP_VIEW_PROXY_READY,
	APP_VIEW_RESOURCE_READY,
} from '../appWindows/appViewAvailability.ts';
import { VIEW_PROTOCOL_VERSION } from '../appWindows/viewBridge.ts';
import {
	BANNER_ACTION_FIELD,
	BANNER_ACTION_METHOD,
	BANNER_DATA_METHOD,
} from '../appWindows/viewDocument.ts';

const MAX_URL_CHARS = 4096;
const MIN_LINK_INTERVAL_MS = 1000;
/** Any control character, which no action value may carry. */
const CONTROL = /\p{Cc}/u;

export type BannerActionValues = Readonly<Record<string, string | number>>;

/** What the bridge tells the page about where it is shown. */
export interface BannerHostContext {
	readonly theme: 'dark' | 'light';
	readonly variables: Readonly<Record<string, string>>;
	readonly width: number;
	readonly touch: boolean;
}

/**
 * The only things a page can cause. Without `act`, as for a message's MDX
 * (ADR-0229), it cannot act at all.
 */
export interface BannerViewHost {
	/** Post to the banner's proxy frame. */
	post(message: unknown): void;
	context(): BannerHostContext;
	/** The page reported its content height. */
	resized(height: number): void;
	/**
	 * Call a declared action. Resolves once the server has stored its message;
	 * rejects with the server's reason.
	 */
	act?(actionId: string, values: BannerActionValues): Promise<void>;
	/** An action was refused here, before it reached the server. */
	refused?(reason: string): void;
	openLink(url: string): void;
	/** The proxy removed the page: it tried to become another document. */
	gone(): void;
	/** The proxy answered whether a person has just used the page. */
	activation(id: number, active: boolean): void;
	now?(): number;
}

/** Said to a page that calls an action within the interval. */
export const BANNER_ACTION_TOO_SOON =
	'Wait a moment before using the banner again.';

type Rpc = {
	readonly jsonrpc: '2.0';
	readonly id?: string | number;
	readonly method?: string;
	readonly params?: unknown;
};

export class BannerViewBridge {
	private resourceSent = false;
	private initialized = false;
	private lastActionAt = Number.NEGATIVE_INFINITY;
	private lastLinkAt = Number.NEGATIVE_INFINITY;
	private nextQuestion = 0;
	/** The host context the page last heard, so a change is told once. */
	private lastContext: string | undefined;
	/** Data the bot sent before the page could hear it. */
	private pendingData:
		| { readonly data: unknown; readonly summary: string }
		| undefined;

	private readonly html: string;
	/** The proxy frame's window, the only source the bridge listens to. */
	private readonly source: () => unknown;
	private readonly host: BannerViewHost;

	constructor(html: string, source: () => unknown, host: BannerViewHost) {
		this.html = html;
		this.source = source;
		this.host = host;
	}

	/**
	 * Where the page is shown changed, such as its width and with it the
	 * banner's edge: tell an initialised page, once per actual change, so its
	 * body stays on the strip's edge (bot-banner).
	 */
	contextChanged(): void {
		if (!this.initialized) return;
		const hostContext = this.hostContext();
		const key = JSON.stringify(hostContext);
		if (key === this.lastContext) return;
		this.lastContext = key;
		this.host.post({
			jsonrpc: '2.0',
			method: 'ui/notifications/host-context-changed',
			params: hostContext,
		});
	}

	private hostContext() {
		const context = this.host.context();
		return {
			theme: context.theme,
			styles: { variables: context.variables },
			platform: context.touch ? 'mobile' : 'desktop',
			deviceCapabilities: { touch: context.touch, hover: !context.touch },
			containerDimensions: { width: Math.round(context.width) },
			userAgent: 'terminay',
		};
	}

	/** One message from the workspace's window; anything not from the frame is ignored. */
	receive(event: { readonly source: unknown; readonly data: unknown }): void {
		const frame = this.source();
		if (frame === null || frame === undefined || event.source !== frame) return;
		const proxy = proxyMessage(event.data);
		if (proxy !== undefined) {
			if (proxy.type === 'view-gone') this.host.gone();
			else if (proxy.type === 'activation' && typeof proxy.id === 'number')
				this.host.activation(proxy.id, proxy.active === true);
			return;
		}
		void this.handle(event.data);
	}

	/** Handle one JSON-RPC message from the page or its proxy. */
	async handle(message: unknown): Promise<void> {
		if (!isRpc(message) || message.method === undefined) return;
		const { id, method } = message;
		const params = isRecord(message.params) ? message.params : {};
		const reply = (result: unknown): void => {
			if (id !== undefined) this.host.post({ jsonrpc: '2.0', id, result });
		};
		const fail = (code: number, text: string): void => {
			if (id !== undefined)
				this.host.post({ jsonrpc: '2.0', id, error: { code, message: text } });
		};
		switch (method) {
			case APP_VIEW_PROXY_READY:
				// Once per proxy document: its frame takes one document and no other.
				if (this.resourceSent) return;
				this.resourceSent = true;
				this.host.post({
					jsonrpc: '2.0',
					method: APP_VIEW_RESOURCE_READY,
					params: { html: this.html, allow: '' },
				});
				return;
			case 'ui/initialize': {
				const hostContext = this.hostContext();
				this.lastContext = JSON.stringify(hostContext);
				reply({
					protocolVersion: VIEW_PROTOCOL_VERSION,
					hostInfo: { name: 'terminay', version: '1' },
					hostCapabilities: { openLinks: {} },
					hostContext,
				});
				return;
			}
			case 'ui/notifications/initialized':
				if (this.initialized) return;
				this.initialized = true;
				if (this.pendingData !== undefined) {
					const { data, summary } = this.pendingData;
					this.pendingData = undefined;
					this.sendData(data, summary);
				}
				return;
			case 'ui/notifications/size-changed': {
				const height = params.height;
				if (typeof height === 'number' && Number.isFinite(height) && height > 0)
					this.host.resized(Math.min(Math.ceil(height), 100_000));
				return;
			}
			case BANNER_ACTION_METHOD: {
				if (this.host.act === undefined) return fail(-32601, 'This page cannot act');
				// Only an action: a page never sends a message in its own words.
				const call = params[BANNER_ACTION_FIELD];
				if (!call || typeof call !== 'object' || Array.isArray(call))
					return fail(-32601, 'A banner sends no messages of its own; call terminay.act');
				const actionId = (call as Record<string, unknown>).id;
				const values = actionValues((call as Record<string, unknown>).values);
				if (
					typeof actionId !== 'string' ||
					!BOT_BANNER_ACTION_ID.test(actionId) ||
					values === undefined
				)
					return fail(-32602, 'Invalid action');
				// One gesture's activation lasts about this long, so one gesture
				// can pass on one action at most.
				const now = this.now();
				if (now - this.lastActionAt < BOT_BANNER_ACTION_INTERVAL_MS) {
					this.host.refused?.(BANNER_ACTION_TOO_SOON);
					return fail(-32000, BANNER_ACTION_TOO_SOON);
				}
				this.lastActionAt = now;
				try {
					await this.host.act(actionId, values);
					reply({});
				} catch (error) {
					fail(-32000, errorText(error, 'The action was refused'));
				}
				return;
			}
			case 'ui/open-link': {
				const url = params.url;
				if (typeof url !== 'string' || url.length > MAX_URL_CHARS || !isWebUrl(url))
					return fail(-32000, 'Invalid URL');
				const now = this.now();
				if (now - this.lastLinkAt < MIN_LINK_INTERVAL_MS)
					return fail(-32000, 'Too many links were opened; try again in a moment');
				this.lastLinkAt = now;
				this.host.openLink(url);
				reply({});
				return;
			}
			default:
				fail(-32601, `Method not found: ${method}`);
		}
	}

	/** The bot changed only the banner's data or summary: tell the page. */
	sendData(data: unknown, summary: string): void {
		if (!this.initialized) {
			this.pendingData = { data, summary };
			return;
		}
		this.host.post({
			jsonrpc: '2.0',
			method: BANNER_DATA_METHOD,
			params: { ...(data === undefined ? {} : { data }), summary },
		});
	}

	/** Ask the proxy whether a person has just used the page; returns the question's id. */
	askActivation(): number {
		this.nextQuestion += 1;
		this.host.post({
			[APP_VIEW_PROXY_KEY]: { type: 'activation?', id: this.nextQuestion },
		});
		return this.nextQuestion;
	}

	private now(): number {
		return this.host.now?.() ?? Date.now();
	}
}

/** Values a page may send with an action, or undefined. The server checks them again. */
export function actionValues(value: unknown): BannerActionValues | undefined {
	if (value === undefined) return {};
	if (!isRecord(value)) return undefined;
	const entries = Object.entries(value);
	if (entries.length > BOT_BANNER_MAX_VALUES) return undefined;
	const values: Record<string, string | number> = {};
	const encoder = new TextEncoder();
	for (const [name, item] of entries) {
		if (!BOT_BANNER_VALUE_NAME.test(name)) return undefined;
		if (typeof item === 'number') {
			if (!Number.isFinite(item)) return undefined;
		} else if (
			typeof item !== 'string' ||
			encoder.encode(item).length > BOT_BANNER_VALUE_BYTES ||
			CONTROL.test(item)
		)
			return undefined;
		values[name] = item;
	}
	return values;
}

function proxyMessage(
	data: unknown,
): { type?: unknown; id?: unknown; active?: unknown } | undefined {
	if (!isRecord(data)) return undefined;
	const proxy = data[APP_VIEW_PROXY_KEY];
	return isRecord(proxy) ? proxy : undefined;
}

function isRpc(value: unknown): value is Rpc {
	if (!isRecord(value) || value.jsonrpc !== '2.0') return false;
	if (value.method !== undefined && typeof value.method !== 'string') return false;
	return (
		value.id === undefined ||
		typeof value.id === 'string' ||
		(typeof value.id === 'number' && Number.isFinite(value.id))
	);
}

function isWebUrl(value: string): boolean {
	try {
		const url = new URL(value);
		return url.protocol === 'https:' || url.protocol === 'http:';
	} catch {
		return false;
	}
}

function errorText(error: unknown, fallback: string): string {
	return error instanceof Error && error.message.length > 0
		? error.message.slice(0, 500)
		: fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
