/**
 * A browser client's layout reports, while its server's diagnostics are on
 * (ADR-0224). Nothing here runs, listens or measures until `start`, and
 * `stop` removes every listener. A report is numbers, booleans and fixed names
 * (`normalizeLayoutReport`); it never says what was typed, shown or named.
 */

import type {
	LayoutGeometry,
	LayoutReport,
	LayoutReportReason,
} from '@terminay/protocol';

/** What a framing manager says about its own page when the session asks. */
export type ManagerLayoutMessage = Readonly<{
	tapped: boolean;
	layout?: LayoutGeometry;
	tap?: Readonly<{ clientX: number; clientY: number; insideFrame?: boolean }>;
}>;

export type ManagerLayoutHost = Readonly<{
	request(enabled: boolean): void;
	subscribe(listener: (message: ManagerLayoutMessage) => void): () => void;
}>;

export type LayoutReporterOptions = Readonly<{
	window: Window;
	send: (report: LayoutReport) => void;
	manager?: ManagerLayoutHost;
	/** Why reporting starts: a page that has just loaded, or a new connection. */
	reason?: 'start' | 'reconnected';
}>;

/** Taps here could give away typing, or what is done on a server's desktop. */
const PRIVATE_TAPS =
	'textarea, [contenteditable]:not([contenteditable="false"]), .terminal-mobile-keyboard-accessory, [class^="server-desktop"], [class*=" server-desktop"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"])';
const CONTROLS =
	'button, a, input, select, summary, label, [role="button"], [role="tab"], [role="menuitem"], [role="option"], [role="switch"]';
const HEADER = '.compact-chrome, .connected-web-menubar';

/** The framing manager's layout surface, where this session has one. */
export function readManagerLayoutHost(
	scope: { __TERMINAY_SESSION_TRANSPORT__?: unknown } = globalThis as {
		__TERMINAY_SESSION_TRANSPORT__?: unknown;
	},
): ManagerLayoutHost | undefined {
	const transport = scope.__TERMINAY_SESSION_TRANSPORT__;
	if (typeof transport !== 'object' || transport === null) return undefined;
	const host = (transport as { layoutDiagnostics?: unknown }).layoutDiagnostics;
	if (typeof host !== 'object' || host === null) return undefined;
	const { request, subscribe } = host as Record<string, unknown>;
	return typeof request === 'function' && typeof subscribe === 'function'
		? (host as ManagerLayoutHost)
		: undefined;
}

function isEditing(document: Document): boolean {
	const active = document.activeElement;
	return (
		active !== null &&
		active.matches('input, textarea, iframe, [contenteditable]:not([contenteditable="false"])')
	);
}

export function measureLayout(window: Window): LayoutGeometry {
	const { document, visualViewport: viewport } = window;
	const header = document.querySelector(HEADER)?.getBoundingClientRect();
	const inset = Number.parseFloat(
		window
			.getComputedStyle(document.documentElement)
			.getPropertyValue('--terminay-host-safe-area-top'),
	);
	return {
		innerWidth: window.innerWidth,
		innerHeight: window.innerHeight,
		clientHeight: document.documentElement.clientHeight,
		documentHeight: document.documentElement.scrollHeight,
		scrollTop: window.scrollY,
		screenHeight: window.screen.height,
		...(Number.isFinite(inset) ? { safeAreaTop: inset } : {}),
		...(viewport === null || viewport === undefined
			? {}
			: {
					viewportWidth: viewport.width,
					viewportHeight: viewport.height,
					viewportTop: viewport.offsetTop,
					viewportLeft: viewport.offsetLeft,
					viewportPageTop: viewport.pageTop,
					viewportScale: viewport.scale,
				}),
		...(header === undefined
			? {}
			: { headerTop: header.top, headerHeight: header.height }),
	};
}

/** Begin reporting; returns the function that ends it. */
export function startLayoutReporter(options: LayoutReporterOptions): () => void {
	const { window, send, manager } = options;
	const { document } = window;
	let stopped = false;
	let pending: { reason: LayoutReportReason; restored?: boolean } | undefined;
	let frame: number | undefined;

	const standalone =
		window.matchMedia?.('(display-mode: standalone)').matches === true;
	const report = (
		reason: LayoutReportReason,
		extra: Partial<LayoutReport> = {},
	): void => {
		if (stopped) return;
		send({
			reason,
			session: measureLayout(window),
			editing: isEditing(document),
			framed: window.parent !== window,
			standalone,
			...extra,
		});
	};
	const flush = (): void => {
		frame = undefined;
		const next = pending;
		pending = undefined;
		if (next !== undefined)
			report(
				next.reason,
				next.restored === undefined ? {} : { restored: next.restored },
			);
	};
	// Everything that changes within one frame is one report.
	const soon = (reason: LayoutReportReason, restored?: boolean): void => {
		pending ??= { reason, ...(restored === undefined ? {} : { restored }) };
		frame ??= window.requestAnimationFrame(flush);
	};

	const stops: Array<() => void> = [];
	const listen = (
		target: EventTarget | null | undefined,
		type: string,
		listener: (event: Event) => void,
	): void => {
		if (target === null || target === undefined) return;
		const settings = { capture: true, passive: true };
		target.addEventListener(type, listener, settings);
		stops.push(() => target.removeEventListener(type, listener, settings));
	};
	listen(window.visualViewport, 'resize', () => soon('viewport'));
	listen(window.visualViewport, 'scroll', () => soon('viewport'));
	listen(window, 'resize', () => soon('resize'));
	listen(window, 'orientationchange', () => soon('orientation'));
	listen(window, 'pageshow', (event) =>
		soon('page-show', (event as PageTransitionEvent).persisted === true),
	);
	listen(document, 'visibilitychange', () => {
		// A hidden page draws no frame, so this one is sent as it happens.
		if (document.visibilityState === 'hidden') report('hidden');
		else soon('visible');
	});
	listen(document, 'focusin', () => soon('editing'));
	listen(document, 'focusout', () => soon('editing'));
	listen(document, 'pointerdown', (event) => {
		const { target, clientX, clientY, screenY } = event as PointerEvent;
		const element = target as Element | null;
		if (typeof element?.closest !== 'function') return;
		if (element.closest(PRIVATE_TAPS) !== null) return;
		report('tap', {
			tap: {
				clientX,
				clientY,
				screenY,
				onControl: element.closest(CONTROLS) !== null,
			},
		});
	});
	if (manager !== undefined) {
		stops.push(
			manager.subscribe(({ tapped, layout, tap }) => {
				if (stopped) return;
				send({
					reason: tapped ? 'manager-tap' : 'manager',
					...(layout === undefined ? {} : { manager: layout }),
					...(tap === undefined ? {} : { tap }),
				});
			}),
		);
		manager.request(true);
	}
	// A page that is already wrong moves nothing, so say how it is now.
	report(options.reason ?? 'start');

	return () => {
		if (stopped) return;
		stopped = true;
		if (frame !== undefined) window.cancelAnimationFrame(frame);
		for (const stop of stops) stop();
		manager?.request(false);
	};
}
