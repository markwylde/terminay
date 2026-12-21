/**
 * Builds the document an app window's view runs (ADR-0038).
 *
 * The workspace, not the sandbox proxy, decides what a view may load: it embeds
 * a content security policy chosen from the window's source at the very start
 * of the document, before any of the view's own markup can run. An
 * agent-authored view also gets a small bootstrap so plain HTML works without
 * the author knowing the MCP Apps protocol.
 */

import { BOT_BANNER_KIT_CSS, BOT_MESSAGE_MDX_HEIGHT } from '@terminay/protocol';
import { MIRROR_LOADER_SCRIPT } from './mirror/bundles.generated.ts';

export type ViewSource =
	| { readonly kind: 'agent' }
	| { readonly kind: 'mcp-app' }
	/** A project file previewed as a page (ADR-0042). */
	| { readonly kind: 'file' }
	/** A bot's banner, under its chat header (ADR-0180). */
	| { readonly kind: 'banner' }
	/** A bot message's MDX, under its text (ADR-0229). */
	| { readonly kind: 'message' };

export interface ViewCsp {
	readonly connectDomains?: readonly string[];
	readonly resourceDomains?: readonly string[];
	readonly frameDomains?: readonly string[];
	readonly baseUriDomains?: readonly string[];
}

export interface ViewDocumentInput {
	readonly html: string;
	readonly source: ViewSource;
	readonly csp?: ViewCsp;
	readonly permissions?: Readonly<Record<string, unknown>>;
	/** A JSON value an agent-authored document or a banner reads as `window.terminay.data`. */
	readonly data?: unknown;
	/** Whether a message from an agent-authored view may carry files. */
	readonly attachments?: boolean;
	/**
	 * `@font-face` rules for the kit, with each font inline: a page a bot wrote
	 * loads nothing, so Terminay's font reaches it only this way.
	 */
	readonly fonts?: string;
}

export interface ViewDocument {
	readonly html: string;
	/** The `allow` attribute for the view's frame. */
	readonly allow: string;
}

/** What an agent-authored view may reach: any `https` origin. */
const AGENT_POLICY = [
	"default-src 'none'",
	"script-src 'unsafe-inline' https: blob:",
	"style-src 'unsafe-inline' https:",
	'img-src data: blob: https:',
	'font-src data: https:',
	'media-src data: blob: https:',
	'connect-src https: wss:',
	'frame-src https:',
	'worker-src blob:',
	"object-src 'none'",
	"base-uri 'none'",
	"form-action 'none'",
].join('; ');

/**
 * What a previewed project file may reach: nothing. Everything it shows was
 * inlined by the workspace, so no origin is named and none can be declared.
 * Chromium does not enforce `webrtc` (see the note on an MCP App's policy).
 */
const FILE_POLICY = [
	"default-src 'none'",
	"script-src 'unsafe-inline' data:",
	"style-src 'unsafe-inline' data:",
	'img-src data: blob:',
	'font-src data:',
	'media-src data: blob:',
	"connect-src 'none'",
	"frame-src 'none'",
	"object-src 'none'",
	"base-uri 'none'",
	"form-action 'none'",
	"webrtc 'block'",
].join('; ');

/**
 * An origin an MCP App may declare. Anything else is dropped, so a declared
 * value can never smuggle a second directive or a keyword into the policy.
 */
const DECLARED_ORIGIN =
	/^(?:https|wss):\/\/(?:\*\.)?[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?(?::\d{1,5})?$/u;
const MAX_DECLARED_ORIGINS = 32;

function origins(values: readonly string[] | undefined): string[] {
	if (values === undefined) return [];
	return values
		.filter((value) => typeof value === 'string' && DECLARED_ORIGIN.test(value))
		.slice(0, MAX_DECLARED_ORIGINS);
}

/** The policy for one view. An MCP App gets only what its resource declared. */
export function viewContentSecurityPolicy(
	source: ViewSource,
	csp: ViewCsp = {},
): string {
	if (source.kind === 'agent') return AGENT_POLICY;
	// What a bot shows comes from the bot, never the network (ADR-0180, ADR-0229).
	if (source.kind === 'file' || source.kind === 'banner' || source.kind === 'message')
		return FILE_POLICY;
	const resource = origins(csp.resourceDomains);
	const connect = origins(csp.connectDomains);
	const frame = origins(csp.frameDomains);
	const base = origins(csp.baseUriDomains);
	const list = (fixed: string, extra: readonly string[]): string =>
		[fixed, ...extra].filter((part) => part.length > 0).join(' ');
	return [
		"default-src 'none'",
		`script-src ${list("'unsafe-inline'", resource)}`,
		`style-src ${list("'unsafe-inline'", resource)}`,
		`img-src ${list('data: blob:', resource)}`,
		`font-src ${list('data:', resource)}`,
		`media-src ${list('data: blob:', resource)}`,
		`connect-src ${connect.length === 0 ? "'none'" : connect.join(' ')}`,
		`frame-src ${frame.length === 0 ? "'none'" : frame.join(' ')}`,
		"object-src 'none'",
		`base-uri ${base.length === 0 ? "'none'" : base.join(' ')}`,
		"form-action 'none'",
		// `connect-src` does not govern WebRTC, which reaches a peer directly. An
		// MCP App cannot declare peers, so it asks for none. Chromium does not
		// enforce this directive (measured on 153), so today it states intent;
		// the gap is recorded in the spec and the evidence file.
		"webrtc 'block'",
	].join('; ');
}

const PERMISSION_FEATURES: Readonly<Record<string, string>> = {
	camera: 'camera',
	microphone: 'microphone',
	geolocation: 'geolocation',
	clipboardWrite: 'clipboard-write',
};

/** Permission-policy features a view's resource asked for. */
export function viewAllowAttribute(
	source: ViewSource,
	permissions: Readonly<Record<string, unknown>> | undefined,
): string {
	if (source.kind !== 'mcp-app' || permissions === undefined) return '';
	return Object.keys(PERMISSION_FEATURES)
		.filter((key) => Object.hasOwn(permissions, key))
		.map((key) => PERMISSION_FEATURES[key])
		.join('; ');
}

/**
 * Runs inside an agent-authored view. It performs the MCP Apps handshake,
 * reports the content's size, applies the host theme (its variables and its
 * light or dark colour scheme), and offers
 * `window.terminay` so a button can reply with one call.
 */
export const AGENT_VIEW_BOOTSTRAP = `(() => {
	const pending = new Map();
	let next = 0;
	const request = (method, params) => new Promise((resolve, reject) => {
		const id = 'terminay-' + (++next);
		pending.set(id, { resolve, reject });
		parent.postMessage({ jsonrpc: '2.0', id, method, params }, '*');
	});
	const notify = (method, params) => parent.postMessage({ jsonrpc: '2.0', method, params }, '*');
	const apply = (context) => {
		const variables = context && context.styles && context.styles.variables;
		if (variables) for (const name of Object.keys(variables)) {
			if (/^--[a-z0-9-]+$/.test(name) && typeof variables[name] === 'string')
				document.documentElement.style.setProperty(name, variables[name]);
		}
		const theme = context && context.theme;
		if (theme === 'dark' || theme === 'light') document.documentElement.style.colorScheme = theme;
		const dimensions = context && context.containerDimensions;
		if (dimensions) document.documentElement.classList.toggle('terminay-fill', 'height' in dimensions);
	};
	addEventListener('message', (event) => {
		const message = event.data;
		if (event.source !== parent || !message || message.jsonrpc !== '2.0') return;
		if (typeof message.method === 'string') {
			if (message.method === 'terminay/attachment-part' && message.id !== undefined) return part(message.id, message.params || {});
			if (message.method === 'ui/notifications/host-context-changed') apply(message.params);
			if (message.id !== undefined) parent.postMessage({ jsonrpc: '2.0', id: message.id, result: {} }, '*');
			return;
		}
		const waiter = pending.get(message.id);
		if (!waiter) return;
		pending.delete(message.id);
		if (message.error) waiter.reject(new Error(String(message.error.message || 'request failed')));
		else waiter.resolve(message.result);
	});
	const text = (value) => ({ type: 'text', text: String(value) });
	const canAttach = typeof terminayAttachments !== 'undefined' && terminayAttachments === true;
	// Files offered with a message that is being sent. The host asks for them a
	// part at a time, so a file of any size is never copied whole.
	const offered = new Map();
	let nextFile = 0;
	function part(id, params) {
		const refuse = () => parent.postMessage({ jsonrpc: '2.0', id, error: { code: -32000, message: 'No such attachment' } }, '*');
		const file = offered.get(params.id);
		if (!file || !(params.offset >= 0) || !(params.length > 0)) return refuse();
		file.slice(params.offset, params.offset + params.length).arrayBuffer().then(
			(bytes) => parent.postMessage({ jsonrpc: '2.0', id, result: { bytes } }, '*', [bytes]),
			refuse,
		);
	}
	const sendWithFiles = (value, files) => {
		if (!canAttach) return Promise.reject(new Error('Attachments are unavailable'));
		if (!files.every((file) => file instanceof Blob)) return Promise.reject(new TypeError('files must be File or Blob objects'));
		const attachments = files.map((file) => {
			const id = 'file-' + (++nextFile);
			offered.set(id, file);
			return { id, name: String(file.name || 'file').slice(0, 255), size: file.size };
		});
		const forget = () => { for (const attachment of attachments) offered.delete(attachment.id); };
		return request('ui/message', { role: 'user', content: text(value === undefined || value === null ? '' : value), attachments })
			.then((result) => { forget(); return result; }, (error) => { forget(); throw error; });
	};
	const frozen = (value) => {
		if (value && typeof value === 'object') { for (const key of Object.keys(value)) frozen(value[key]); Object.freeze(value); }
		return value;
	};
	Object.defineProperty(window, 'terminay', { value: Object.freeze({
		data: frozen(typeof terminayData === 'undefined' ? undefined : terminayData),
		attachments: canAttach,
		sendMessage: (value, options) => {
			const files = options && options.files ? Array.from(options.files) : [];
			return files.length === 0 ? request('ui/message', { role: 'user', content: text(value) }) : sendWithFiles(value, files);
		},
		updateContext: (value) => request('ui/update-model-context', { content: [text(value)] }),
		openLink: (url) => request('ui/open-link', { url: String(url) }),
		close: () => request('ui/request-close', {}),
	}) });
	let reported = -1;
	const report = () => {
		const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
		if (height === reported || height <= 0) return;
		reported = height;
		notify('ui/notifications/size-changed', { width: Math.ceil(document.documentElement.scrollWidth), height });
	};
	const start = () => {
		request('ui/initialize', {
			protocolVersion: '2026-01-26',
			appInfo: { name: 'terminay-agent-window', version: '1' },
			appCapabilities: { availableDisplayModes: ['pip', 'fullscreen'] },
		}).then((result) => {
			apply(result && result.hostContext);
			new ResizeObserver(report).observe(document.documentElement);
			if (document.body) new ResizeObserver(report).observe(document.body);
			report();
			notify('ui/notifications/initialized', {});
		}, () => {});
	};
	if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start, { once: true });
	else start();
})();`;

/** Readable defaults for plain HTML; everything here yields to the author's CSS. */
const AGENT_VIEW_BASE_STYLE =
	':root{color-scheme:dark light}' +
	':where(html.terminay-fill),:where(html.terminay-fill body){height:100%}' +
	':where(body){margin:0;padding:14px 16px;box-sizing:border-box;' +
	'font:13px/1.5 var(--font-sans,system-ui,sans-serif);' +
	'color:var(--color-text-primary,#e6e6e6);background:var(--color-background-primary,#16181c)}';

/** The JSON-RPC notification that carries a banner's new data and summary. */
export const BANNER_DATA_METHOD = 'terminay/banner-data';
/**
 * A banner page calls one of its bot's actions with `ui/message`, the request
 * the sandbox proxy already passes on only on the person's gesture (ADR-0038
 * point 8), so the proxy needs no change. The action rides in this field; a
 * `ui/message` without it is refused, so the page never sends words of its own.
 */
export const BANNER_ACTION_METHOD = 'ui/message';
export const BANNER_ACTION_FIELD = 'terminayBannerAction';

/**
 * Runs inside a bot's banner (ADR-0180). It performs the handshake, applies
 * the host theme (the kit's tokens and the colour scheme they are for), and
 * offers a frozen `window.terminay`: the bot's `data`, an
 * `onData` listener for data the bot sends later, `act` to call an action the
 * bot declared, and `openLink`. It cannot send a message of its own words.
 *
 * The size it reports is the content's height, not the frame's: the frame
 * starts at the tallest a banner is drawn, and a page laid out to fill it
 * still reports the height its content takes.
 */
const pageBootstrap = (page: 'banner' | 'message'): string => `(() => {
	const pending = new Map();
	let next = 0;
	const post = (message) => parent.postMessage(message, '*');
	const request = (method, params) => new Promise((resolve, reject) => {
		const id = 'terminay-' + (++next);
		pending.set(id, { resolve, reject });
		try { post({ jsonrpc: '2.0', id, method, params }); }
		catch (error) { pending.delete(id); reject(error); }
	});
	const notify = (method, params) => post({ jsonrpc: '2.0', method, params });
	const apply = (context) => {
		const variables = context && context.styles && context.styles.variables;
		if (variables) for (const name of Object.keys(variables)) {
			if (/^--[a-z0-9-]+$/.test(name) && typeof variables[name] === 'string')
				document.documentElement.style.setProperty(name, variables[name]);
		}
		const theme = context && context.theme;
		if (theme === 'dark' || theme === 'light') document.documentElement.style.${
			page === 'message' ? "setProperty('--terminay-scheme', theme)" : 'colorScheme = theme'
		};
	};
	const frozen = (value) => {
		if (value && typeof value === 'object') { for (const key of Object.keys(value)) frozen(value[key]); Object.freeze(value); }
		return value;
	};
	let current = frozen(typeof terminayData === 'undefined' ? undefined : terminayData);
	const listeners = [];
	addEventListener('message', (event) => {
		const message = event.data;
		if (event.source !== parent || !message || message.jsonrpc !== '2.0') return;
		if (typeof message.method === 'string') {
			if (message.method === '${BANNER_DATA_METHOD}') {
				const params = message.params || {};
				let value;
				try { value = frozen(JSON.parse(JSON.stringify(params.data === undefined ? null : params.data))); } catch { return; }
				current = params.data === undefined ? undefined : value;
				const summary = typeof params.summary === 'string' ? params.summary : undefined;
				for (const listener of listeners.slice()) {
					try { listener(current, summary); } catch (error) { setTimeout(() => { throw error; }); }
				}
			} else if (message.method === 'ui/notifications/host-context-changed') apply(message.params);
			if (message.id !== undefined) post({ jsonrpc: '2.0', id: message.id, result: {} });
			return;
		}
		const waiter = pending.get(message.id);
		if (!waiter) return;
		pending.delete(message.id);
		if (message.error) waiter.reject(new Error(String(message.error.message || 'request failed')));
		else waiter.resolve(message.result);
	});
	Object.defineProperty(window, 'terminay', { value: Object.freeze({
		${
			page === 'message'
				? ''
				: `get data() { return current; },
		onData: (listener) => {
			if (typeof listener !== 'function') throw new TypeError('onData needs a function');
			listeners.push(listener);
			return () => { const at = listeners.indexOf(listener); if (at >= 0) listeners.splice(at, 1); };
		},
		act: (id, values) => request('${BANNER_ACTION_METHOD}', { ${BANNER_ACTION_FIELD}: { id: String(id), values: values === undefined ? {} : values } }),`
		}
		openLink: (url) => request('ui/open-link', { url: String(url) }),
	}) });
	let reported = -1;
	const report = () => {
		const root = document.documentElement;
		const body = document.body;
		// The root's box is its content's height, and the body's scroll height
		// is the content of a body sized to the frame.
		let height = Math.ceil(Math.max(root.getBoundingClientRect().height, body ? body.scrollHeight : 0));
		${
			page === 'message'
				? // Past its cap it scrolls; a bar under wide content takes room of its own.
					`height += Math.max(0, innerHeight - root.clientHeight);
		root.classList.toggle('terminay-tall', height > ${BOT_MESSAGE_MDX_HEIGHT});`
				: ''
		}
		if (height === reported || height <= 0) return;
		reported = height;
		notify('ui/notifications/size-changed', { width: Math.ceil(root.scrollWidth), height });
	};
	const start = () => {
		request('ui/initialize', {
			protocolVersion: '2026-01-26',
			appInfo: { name: 'terminay-bot-${page}', version: '1' },
			appCapabilities: {},
		}).then((result) => {
			apply(result && result.hostContext);
			new ResizeObserver(report).observe(document.documentElement);
			if (document.body) new ResizeObserver(report).observe(document.body);
			report();
			notify('ui/notifications/initialized', {});
		}, () => {});
	};
	if (document.readyState === 'loading') addEventListener('DOMContentLoaded', start, { once: true });
	else start();
})();`;
export const BANNER_VIEW_BOOTSTRAP = pageBootstrap('banner');
/** Runs inside a message's MDX (ADR-0229): the same, with only `openLink`. */
export const MESSAGE_VIEW_BOOTSTRAP = pageBootstrap('message');

/**
 * A banner page starts with Terminay's kit (bot-banner), and never scrolls:
 * what does not fit is cut off at the frame's foot.
 */
const BANNER_VIEW_BASE_STYLE = `${BOT_BANNER_KIT_CSS}html{overflow:hidden!important}`;

/**
 * A message's MDX starts with the same kit, without the banner's edge, and is
 * see-through, so its message shows behind it, also while a pointer is over it.
 * A browser backs a frame with a solid colour when its root's colour scheme is
 * not its embedder's, so the theme's scheme is set on the body instead. Markdown gets the space between its blocks
 * that the kit, made for laid-out pages, leaves out. Everything here yields
 * to the bot's CSS but the frame's own scrolling.
 */
const MESSAGE_VIEW_BASE_STYLE =
	BOT_BANNER_KIT_CSS +
	'html{color-scheme:normal!important}' +
	':where(html){background:transparent;scrollbar-color:var(--color-border-primary,#6b7482) transparent}' +
	':where(body){color-scheme:var(--terminay-scheme,dark);background:transparent;padding:0;overflow-wrap:break-word}' +
	':where(#terminay-mdx>:not(style)~*){margin-top:10px}' +
	':where(ul:not(.t-list),ol:not(.t-list)){padding-left:20px}' +
	// Text in a bot's own coloured box keeps the colour the bot gave the box.
	':where(strong,b,h1,h2,h3,h4){color:inherit}' +
	':where(pre){overflow-x:auto}' +
	':where(progress,input){accent-color:var(--tds-accent)}' +
	'html{overflow-x:auto!important;overflow-y:hidden!important}' +
	'html.terminay-tall{overflow-y:auto!important}';

function escapeAttribute(value: string): string {
	return value
		.replaceAll('&', '&amp;')
		.replaceAll('"', '&quot;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;');
}

/**
 * Runs first in every view. A view's frame may hold only the document it was
 * given, so a link that navigated would end the view. Links are therefore
 * handled here, and still do what they were for: a link to a place in the page
 * scrolls there, and a link to a web page is handed to the host, which opens it
 * in the person's browser if they really clicked it.
 *
 * This is for the person's benefit, not a boundary: a view that sets its own
 * location is not stopped here (a sandboxed frame gets no navigation events to
 * cancel). The proxy refuses to load the destination and removes the frame.
 */
export const VIEW_LINK_HANDLER = `(() => {
	const post = window.parent.postMessage;
	const host = window.parent;
	const apply = Reflect.apply;
	let opened = 0;
	window.addEventListener('click', (event) => {
		const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
		let anchor = null;
		for (const node of path) {
			if (node && node.nodeType === 1 && (node.localName === 'a' || node.localName === 'area') && node.hasAttribute('href')) { anchor = node; break; }
		}
		if (!anchor) return;
		const raw = String(anchor.getAttribute('href')).trim();
		if (raw.charAt(0) === '#') {
			event.preventDefault();
			let id = raw.slice(1);
			try { id = decodeURIComponent(id); } catch {}
			const target = id === '' ? document.documentElement : (document.getElementById(id) || document.getElementsByName(id)[0]);
			if (target) target.scrollIntoView();
			return;
		}
		let url = '';
		try { url = String(new URL(raw, document.baseURI)); } catch { return; }
		if (!/^https?:/i.test(url)) return;
		event.preventDefault();
		opened += 1;
		apply(post, host, [{ jsonrpc: '2.0', id: 'terminay-link-' + opened, method: 'ui/open-link', params: { url } }, '*']);
	}, true);
})();`;

/** What a previewed page says once its markup has been parsed. */
export const FILE_VIEW_READY_KEY = 'terminayPreview';

/**
 * Runs first in a previewed project file, in place of `VIEW_LINK_HANDLER`. The
 * page's address is the proxy's, so a relative link would resolve against the
 * workspace's own origin: only a link written out in full is a web link here.
 * A link to anywhere else, another project page included, goes nowhere, since
 * following it would end the preview. It also says when the page has been
 * parsed, so the preview being replaced can stay on screen until then.
 */
export const FILE_VIEW_LINK_HANDLER = `(() => {
	const post = window.parent.postMessage;
	const host = window.parent;
	const apply = Reflect.apply;
	let opened = 0;
	window.addEventListener('click', (event) => {
		const path = typeof event.composedPath === 'function' ? event.composedPath() : [event.target];
		let anchor = null;
		for (const node of path) {
			if (node && node.nodeType === 1 && (node.localName === 'a' || node.localName === 'area') && (node.hasAttribute('href') || node.hasAttribute('xlink:href'))) { anchor = node; break; }
		}
		if (!anchor) return;
		const raw = String(anchor.getAttribute('href') || anchor.getAttribute('xlink:href') || '').trim();
		event.preventDefault();
		if (raw.charAt(0) === '#') {
			let id = raw.slice(1);
			try { id = decodeURIComponent(id); } catch {}
			const target = id === '' ? document.documentElement : (document.getElementById(id) || document.getElementsByName(id)[0]);
			if (target) target.scrollIntoView();
			return;
		}
		if (!/^https?:\\/\\//i.test(raw)) return;
		opened += 1;
		apply(post, host, [{ jsonrpc: '2.0', id: 'terminay-link-' + opened, method: 'ui/open-link', params: { url: raw } }, '*']);
	}, true);
	const ready = () => apply(post, host, [{ ${FILE_VIEW_READY_KEY}: 'ready' }, '*']);
	if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', ready, { once: true });
	else ready();
})();`;

/**
 * A JSON value as script source that can only ever be that value. It is parsed
 * from a string literal, never written as an object literal, so a key such as
 * `__proto__` is a key; and every character that could end the script element
 * or the literal is escaped, so nothing in the data is read as markup or code.
 */
export function inertJsonLiteral(value: unknown): string | undefined {
	let json: string | undefined;
	try {
		json = JSON.stringify(value);
	} catch {
		json = undefined;
	}
	if (json === undefined) return undefined;
	const literal = JSON.stringify(json).replace(
		/[<>&\u2028\u2029]/gu,
		(character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`,
	);
	return `JSON.parse(${literal})`;
}

/** The banner's bootstrap, with its data in scope for it and for nothing else. */
function bannerBootstrap(data: unknown): string {
	const literal = data === undefined ? undefined : inertJsonLiteral(data);
	return literal === undefined
		? BANNER_VIEW_BOOTSTRAP
		: `{const terminayData=${literal};${BANNER_VIEW_BOOTSTRAP}}`;
}

/** The bootstrap, with the window's data and what the host offers in scope for it and for nothing else. */
function agentBootstrap(data: unknown, attachments: boolean): string {
	const literal = data === undefined ? undefined : inertJsonLiteral(data);
	const scope =
		(literal === undefined ? '' : `const terminayData=${literal};`) +
		(attachments ? 'const terminayAttachments=true;' : '');
	return scope === '' ? AGENT_VIEW_BOOTSTRAP : `{${scope}${AGENT_VIEW_BOOTSTRAP}}`;
}

/**
 * The view document: the author's HTML with Terminay's policy, and for an
 * agent-authored view its bootstrap, placed ahead of everything the author
 * wrote. The policy cannot be undone by later markup: a second policy can only
 * narrow the first.
 */
export function buildViewDocument(input: ViewDocumentInput): ViewDocument {
	const policy = viewContentSecurityPolicy(input.source, input.csp);
	const policyTag = `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(policy)}">`;
	const head =
		input.source.kind === 'file'
			? // A file preview is rendered by each client from the shared draft, so
				// it is never mirrored and carries no loader.
				`${policyTag}<script>${FILE_VIEW_LINK_HANDLER}</script>`
			: input.source.kind === 'banner'
				? // A banner is drawn by each client from the server's copy, so it is
					// never mirrored either. Its links follow a file's: only a link
					// written out in full is a web link.
					`${policyTag}<script>${FILE_VIEW_LINK_HANDLER}</script>` +
					`<meta charset="utf-8"><style>${input.fonts ?? ''}${BANNER_VIEW_BASE_STYLE}</style><script>${bannerBootstrap(input.data)}</script>`
				: input.source.kind === 'message'
					? // Drawn by each client from the server's copy, and never mirrored.
						`${policyTag}<script>${FILE_VIEW_LINK_HANDLER}</script>` +
						`<meta charset="utf-8"><style>${input.fonts ?? ''}${MESSAGE_VIEW_BASE_STYLE}</style><script>${MESSAGE_VIEW_BOOTSTRAP}</script>`
				: policyTag +
				`<script>${VIEW_LINK_HANDLER}</script>` +
				(input.source.kind === 'agent'
					? `<meta charset="utf-8"><style>${AGENT_VIEW_BASE_STYLE}</style><script>${agentBootstrap(input.data, input.attachments === true)}</script>`
					: '') +
				// Present in every view and inert until someone watches it (ADR-0039).
				`<script>${MIRROR_LOADER_SCRIPT}</script>`;
	// A doctype must stay first or the view renders in quirks mode. Nothing
	// else may precede the policy, so it goes directly after the doctype rather
	// than inside whatever <head> the author wrote.
	const doctype = /^\s*<!doctype[^>]*>/iu.exec(input.html);
	const html =
		doctype === null
			? `<!doctype html>${head}${input.html}`
			: `${doctype[0]}${head}${input.html.slice(doctype[0].length)}`;
	return { html, allow: viewAllowAttribute(input.source, input.permissions) };
}
