/**
 * The workspace's side of a frame holding a page a bot wrote: its banner
 * (ADR-0180) or a message's MDX (ADR-0229). It wires the bridge to the frame,
 * keeps the page's theme and width current, and takes the keyboard back from
 * a page that took it by itself.
 */

import { BOT_BANNER_TOKENS } from '@terminay/protocol';
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { useContentZoomLevel } from '../../host/contentZoom';
import { openExternalUrl } from '../../host/nativeActions';
import { useResolvedAppearance } from '../../shared/appearance';
import { themeVariables } from '../appWindows/AppWindowHost';
import { type BannerViewHost, BannerViewBridge } from './bannerViewBridge';

/** A Tab pressed in the workspace this recently is what moved the focus into the page. */
const FOCUS_BY_TAB_MS = 500;
/** How often the focused frame is looked at: less than the time between two keys. */
const FOCUS_LOOK_MS = 30;

export interface BotViewEvents extends Pick<BannerViewHost, 'act' | 'refused'> {
	/** The page reported its content's height. */
	onHeight(height: number, frame: HTMLIFrameElement): void;
	/** The page tried to become another document and was removed. */
	onGone(): void;
}

export function useBotViewFrame(
	/** The document the frame runs, once. A new one needs a new frame. */
	html: string,
	events: BotViewEvents,
): {
	readonly frameRef: RefObject<HTMLIFrameElement | null>;
	readonly bridgeRef: RefObject<BannerViewBridge | null>;
} {
	const frameRef = useRef<HTMLIFrameElement | null>(null);
	const bridgeRef = useRef<BannerViewBridge | null>(null);
	const focusQuestion = useRef(0);
	// The page's tokens and colour scheme follow the user's appearance.
	const appearance = useResolvedAppearance();
	// The proxy frame announces itself once, so the bridge that hears it must
	// last as long as the frame: what changes under it is read from here.
	const latest = useRef({ events, appearance });
	latest.current = { events, appearance };
	const acts = events.act !== undefined;

	// A layout effect, not a passive one: the proxy says it is ready once, as
	// soon as it loads, and the frame is inserted in this same commit. A
	// passive effect can run after that message on a busy renderer, and the
	// page would then never be sent.
	useLayoutEffect(() => {
		const bridge = new BannerViewBridge(html, () => frameRef.current?.contentWindow, {
			post: (message) => frameRef.current?.contentWindow?.postMessage(message, '*'),
			context: () => {
				const frame = frameRef.current;
				const around = frame?.parentElement ?? document.body;
				return {
					theme: latest.current.appearance,
					variables: {
						...themeVariables(opaqueStyle(around)),
						...botViewTokens(around),
					},
					width: frame?.getBoundingClientRect().width ?? 0,
					touch: matchMedia('(pointer: coarse)').matches,
				};
			},
			resized: (height) => {
				const frame = frameRef.current;
				if (frame !== null) latest.current.events.onHeight(height, frame);
			},
			...(acts
				? {
						act: async (id, values) => latest.current.events.act?.(id, values),
						refused: (reason) => latest.current.events.refused?.(reason),
					}
				: {}),
			openLink: (url) => void openExternalUrl(url),
			gone: () => latest.current.events.onGone(),
			activation: (id, active) => {
				const frame = frameRef.current;
				if (id !== focusQuestion.current || active || frame === null) return;
				if (document.activeElement !== frame) return;
				// The page took the keyboard itself. A key meant for the workspace
				// would count as the gesture that lets it act, so the focus goes
				// back to the composer.
				frame.blur();
				if (!matchMedia('(pointer: coarse)').matches) composerBeside(frame)?.focus();
			},
		});
		bridgeRef.current = bridge;
		const onMessage = (event: MessageEvent): void =>
			bridge.receive({ source: event.source, data: event.data });
		window.addEventListener('message', onMessage);
		return () => {
			window.removeEventListener('message', onMessage);
			bridgeRef.current = null;
		};
	}, [html, acts]);

	// The frame's width moves its edge (the page's gutter narrows on a phone):
	// the page hears the new tokens and width, so it stays on the edge.
	useEffect(() => {
		const frame = frameRef.current;
		if (frame === null || typeof ResizeObserver === 'undefined') return;
		const observer = new ResizeObserver(() => bridgeRef.current?.contextChanged());
		observer.observe(frame);
		return () => observer.disconnect();
	}, []);

	// The appearance or the zoom changed: the page hears the new tokens.
	const zoom = useContentZoomLevel();
	// biome-ignore lint/correctness/useExhaustiveDependencies: the tokens are read from the page, which these change.
	useEffect(() => {
		bridgeRef.current?.contextChanged();
	}, [appearance, zoom]);

	// When the focus moves into the frame other than by Tab, the proxy is asked
	// whether a person has just used the page; the answer is handled above.
	useEffect(() => {
		let lastTab = 0;
		const onKeyDown = (event: KeyboardEvent): void => {
			if (event.key === 'Tab') lastTab = Date.now();
		};
		const unwatch = watchFocusedFrame((focused) => {
			if (focused !== frameRef.current) return;
			if (Date.now() - lastTab < FOCUS_BY_TAB_MS) return;
			const question = bridgeRef.current?.askActivation();
			if (question !== undefined) focusQuestion.current = question;
		});
		window.addEventListener('keydown', onKeyDown, true);
		return () => {
			window.removeEventListener('keydown', onKeyDown, true);
			unwatch();
		};
	}, []);

	return { frameRef, bridgeRef };
}

const focusListeners = new Set<(frame: Element) => void>();
let stopWatching: (() => void) | undefined;

/**
 * Tells when a frame takes the focus, also from another frame. The window's
 * `blur` comes only when the focus leaves the workspace for the first frame,
 * so while a frame has it, which one has it is looked at again and again.
 */
function watchFocusedFrame(listener: (frame: Element) => void): () => void {
	focusListeners.add(listener);
	stopWatching ??= startWatching();
	return () => {
		focusListeners.delete(listener);
		if (focusListeners.size > 0) return;
		stopWatching?.();
		stopWatching = undefined;
	};
}

function startWatching(): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let held: Element | null = null;
	const look = (): void => {
		clearTimeout(timer);
		const active = document.activeElement;
		const frame = active?.tagName === 'IFRAME' ? active : null;
		if (frame !== held) {
			held = frame;
			if (frame !== null) for (const each of [...focusListeners]) each(frame);
		}
		if (frame !== null) timer = setTimeout(look, FOCUS_LOOK_MS);
	};
	const onBlur = (): void => {
		timer = setTimeout(look, 0);
	};
	window.addEventListener('blur', onBlur);
	window.addEventListener('focus', look);
	return () => {
		clearTimeout(timer);
		window.removeEventListener('blur', onBlur);
		window.removeEventListener('focus', look);
	};
}

/** The composer of the thread or chat a frame is in. */
function composerBeside(frame: Element): HTMLTextAreaElement | null | undefined {
	const thread = frame.closest('[data-terminay-bot-thread]');
	return thread === null
		? frame
				.closest('.bots-tab')
				?.querySelector<HTMLTextAreaElement>('textarea[data-terminay-bot-composer]')
		: thread.querySelector<HTMLTextAreaElement>('textarea');
}

/**
 * The kit's tokens as the place around the frame resolves them, so a page
 * drawn with them takes the workspace's theme and that place's own edge.
 */
function botViewTokens(at: Element): Record<string, string> {
	const style = getComputedStyle(at);
	const tokens: Record<string, string> = {};
	for (const name of BOT_BANNER_TOKENS) {
		const value = style.getPropertyValue(name).trim();
		if (value !== '') tokens[name] = value;
	}
	return tokens;
}

/**
 * The colours for a page's theme: the text colour and accent where it is
 * drawn, on the background of the nearest element that paints one. The box
 * around the frame is often transparent, which would leave the page on the
 * frame's default white.
 */
function opaqueStyle(start: Element): CSSStyleDeclaration {
	const own = getComputedStyle(start);
	let backgroundColor = '';
	for (let at: Element | null = start; at && !backgroundColor; at = at.parentElement) {
		const value = getComputedStyle(at).backgroundColor;
		if (value && value !== 'transparent' && !/^rgba\([^)]*,\s*0\)$/u.test(value))
			backgroundColor = value;
	}
	return {
		backgroundColor,
		color: own.color,
		getPropertyValue: (name: string) => own.getPropertyValue(name),
	} as CSSStyleDeclaration;
}
