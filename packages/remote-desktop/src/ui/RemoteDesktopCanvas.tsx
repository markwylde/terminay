/**
 * A remote desktop drawn by noVNC over a Terminay byte stream.
 *
 * The canvas knows nothing about what the desktop belongs to. Its owner opens
 * the stream, and says how the device clipboard is reached. Each mode is its
 * own server stream, so changing the mode opens a new one; in view-only mode
 * the server discards input and the viewer also sets noVNC's own flag.
 */

import RFB from '@novnc/novnc';
import { type RefObject, useEffect, useLayoutEffect, useRef } from 'react';
import { RfbStreamChannel } from '../client/rfbChannel.js';
import { attachDesktopClipboard } from './desktopClipboard.js';
import {
	attachDesktopClipboardSharing,
	type DesktopClipboardSharing,
} from './desktopClipboardSharing.js';
import { followElementSize, type SizeFollower } from './followSize.js';
import {
	attachSoftKeyboard,
	type SoftKeyboard,
	type SoftKeyboardState,
} from './softKeyboard.js';
import {
	type RemoteDesktopMode,
	type RemoteDesktopStream,
	remoteDesktopViewerSettings,
} from './viewerSettings.js';

export type RemoteDesktopSharingState =
	| 'syncing'
	| 'active'
	| 'inactive'
	| 'unavailable';

export type RemoteDesktopState = 'connecting' | 'open' | 'closed' | 'failed';

/** How the canvas reaches the device clipboard. Read at each connection. */
export interface RemoteDesktopClipboardHost {
	/** The host's two-way sync, or undefined where the host has none. */
	readonly sharing: () => DesktopClipboardSharing | undefined;
	readonly writeText: (text: string) => Promise<void>;
	/** The host's clipboard read for the paste shortcut. Undefined in a
	 * browser, which uses the native paste. */
	readonly readText: () => (() => Promise<string | undefined>) | undefined;
}

export interface RemoteDesktopClassNames {
	readonly root: string;
	/** Added to the root for a thumbnail. */
	readonly thumbnail: string;
	readonly layer: string;
	readonly pasteCatcher: string;
}

/** Typing with a touch device's own keyboard, for an owner that offers it. */
export interface RemoteDesktopKeyboard {
	/** The hidden text field the device's keyboard edits. */
	readonly className: string;
	/** Filled with the keyboard of the desktop on screen. */
	readonly control: RefObject<SoftKeyboard | null>;
	readonly onState: (state: SoftKeyboardState) => void;
}

let generation = 0;

export function RemoteDesktopCanvas({
	open,
	streamKey,
	mode,
	thumbnail = false,
	attempt = 0,
	clipboard,
	classNames,
	describeFailure,
	rootAttributes,
	resize = false,
	keyboard,
	onState,
	onPasteTooLarge,
	onSharing,
}: Readonly<{
	/** Opens one stream. `generation` rises with every call on this page.
	 * A stream that says its own `mode` is shown in that mode: where the
	 * server decides who controls, the mode asked for is only a request. */
	open: (
		generation: number,
		mode: RemoteDesktopMode,
		thumbnail: boolean,
	) => Promise<RemoteDesktopStream>;
	/** Changes when the canvas should show a different desktop. */
	streamKey: string;
	mode: RemoteDesktopMode;
	thumbnail?: boolean;
	attempt?: number;
	clipboard: RemoteDesktopClipboardHost;
	classNames: RemoteDesktopClassNames;
	describeFailure: (cause: unknown) => string;
	/** Extra attributes for the root element, such as test hooks. */
	rootAttributes?: Readonly<Record<string, string>>;
	/** Ask the desktop to take the size of this element while this client
	 * controls it. A viewer, and a desktop that refuses, is scaled to fit. */
	resize?: boolean;
	/** Offer the device's on-screen keyboard while this client controls the
	 * desktop. Left out, there is none. */
	keyboard?: RemoteDesktopKeyboard;
	onState?: (state: RemoteDesktopState, error?: string) => void;
	onPasteTooLarge?: () => void;
	onSharing?: (state: RemoteDesktopSharingState) => void;
}>) {
	const host = useRef<HTMLDivElement>(null);
	const opener = useRef(open);
	opener.current = open;
	const clipboardHost = useRef(clipboard);
	clipboardHost.current = clipboard;
	const names = useRef(classNames);
	names.current = classNames;
	const failure = useRef(describeFailure);
	failure.current = describeFailure;
	const report = useRef(onState);
	report.current = onState;
	const tooLarge = useRef(onPasteTooLarge);
	tooLarge.current = onPasteTooLarge;
	const sharingReport = useRef(onSharing);
	sharingReport.current = onSharing;
	const keyboardHost = useRef(keyboard);
	keyboardHost.current = keyboard;
	const resizes = useRef(resize);
	resizes.current = resize;
	// The thumbnail is always view-only. Otherwise each mode is its own
	// server stream, so the server enforces view-only.
	const streamMode: RemoteDesktopMode = thumbnail ? 'view-only' : mode;
	// Connections drawn into stacked layers. A new stream draws hidden behind
	// the one on screen and replaces it once connected, so switching modes or
	// reconnecting never flashes an empty frame.
	const layers = useRef<DesktopLayer[]>([]);

	// streamKey and attempt are not read below: each asks for a new stream.
	useEffect(() => {
		const root = host.current;
		if (root === null) return;
		const el = document.createElement('div');
		el.className = names.current.layer;
		el.style.visibility = layers.current.length > 0 ? 'hidden' : 'visible';
		root.appendChild(el);
		const layer: DesktopLayer = { el, shown: false };
		layers.current.push(layer);
		const others = () => layers.current.filter((l) => l !== layer);
		const show = () => {
			if (layer.retired) return;
			layer.shown = true;
			el.style.visibility = 'visible';
			for (const old of others()) retire(layers.current, old);
			const typing = keyboardHost.current;
			if (layer.keyboard !== undefined && typing !== undefined) {
				typing.control.current = layer.keyboard;
				layer.keyboard.offer();
			}
			report.current?.('open');
		};
		if (layers.current.length === 1) report.current?.('connecting');
		opener
			.current(++generation, streamMode, thumbnail)
			.then((stream) => {
				if (layer.retired) {
					void stream.close();
					return;
				}
				layer.follower = followElementSize(el, (measure) => {
					const observer = new ResizeObserver(measure);
					observer.observe(el);
					return () => observer.disconnect();
				});
				const channel = new RfbStreamChannel(stream);
				const rfb = new RFB(el, channel, { shared: true });
				layer.rfb = rfb;
				layer.channel = channel;
				const settings = remoteDesktopViewerSettings({
					requested: streamMode,
					granted: stream.mode,
					thumbnail,
					resize: resizes.current,
				});
				rfb.viewOnly = settings.viewOnly;
				rfb.scaleViewport = settings.scaleViewport;
				layer.follower.attach(rfb, settings.resizeSession);
				layer.controls = !settings.viewOnly;
				rfb.focusOnClick = !thumbnail;
				rfb.background = '#0d0f12';
				// Clipboard sharing is control mode only (ADR-0129). View-only
				// streams never read or write either clipboard.
				if (settings.clipboard) {
					const sharingHost = clipboardHost.current.sharing();
					let sharingState: RemoteDesktopSharingState = sharingHost
						? 'syncing'
						: 'unavailable';
					const sharing = sharingHost
						? attachDesktopClipboardSharing(rfb, sharingHost, {
								onState: (next) => {
									sharingState = next;
									sharingReport.current?.(next);
								},
								onTooLarge: () => tooLarge.current?.(),
							})
						: undefined;
					layer.sharing = sharing;
					sharingReport.current?.(sharingState);
					const select = () => {
						if (!sharing?.selected()) sharing?.claim();
					};
					el.addEventListener('pointerdown', select, { capture: true });
					el.addEventListener('focusin', select, { capture: true });
					layer.detachSharing = () => {
						el.removeEventListener('pointerdown', select, { capture: true });
						el.removeEventListener('focusin', select, { capture: true });
						sharing?.dispose();
					};
					rfb.addEventListener('connect', () => sharing?.claim());
					// The paste shortcut lands here: an editable target is what
					// makes Chromium (and macOS Edit › Paste) raise a native paste.
					const catcher = document.createElement('textarea');
					catcher.className = names.current.pasteCatcher;
					catcher.tabIndex = -1;
					catcher.setAttribute('aria-hidden', 'true');
					catcher.autocomplete = 'off';
					catcher.spellcheck = false;
					el.appendChild(catcher);
					if (keyboardHost.current !== undefined)
						layer.keyboard = attachSoftKeyboard(el, rfb, {
							className: keyboardHost.current.className,
							onState: (next) => keyboardHost.current?.onState(next),
							dismissalKeepsFocus: !/mac|iphone|ipad|ipod/i.test(
								navigator.platform,
							),
						});
					layer.detachClipboard = attachDesktopClipboard(el, rfb, {
						sharingOwnsClipboard: () =>
							sharing !== undefined && sharingState !== 'unavailable',
						isMac: /mac|iphone|ipad|ipod/i.test(navigator.platform),
						focusedInside: () => el.contains(document.activeElement),
						documentFocused: () => document.hasFocus(),
						visible: () => document.visibilityState === 'visible',
						writeHostClipboard: (text) =>
							clipboardHost.current.writeText(text),
						onPasteTooLarge: () => tooLarge.current?.(),
						pasteRoot: document,
						readHostText: clipboardHost.current.readText(),
						typingInField: () => layer.keyboard?.raised() === true,
						onPaste: () => layer.keyboard?.startAgain(),
						catcher: {
							focus: () => {
								// The on-screen keyboard stays up through a paste.
								layer.keyboard?.lend();
								catcher.focus({ preventScroll: true });
							},
							restore: () => {
								catcher.value = '';
								const here = document.activeElement === catcher;
								if (!layer.keyboard?.endLoan(here) && here) rfb.focus();
							},
						},
					});
				}
				// Give noVNC a moment to paint its first frame before swapping.
				rfb.addEventListener('connect', () => setTimeout(show, 150));
				rfb.addEventListener('disconnect', () => {
					if (layer.retired) return;
					detachKeyboard(layer, keyboardHost.current);
					retire(layers.current, layer);
					if (layers.current.length === 0) report.current?.('closed');
				});
				channel.start();
			})
			.catch((cause: unknown) => {
				if (layer.retired) return;
				// Never leave a stream of the wrong mode on screen.
				for (const l of [...layers.current]) retire(layers.current, l);
				report.current?.('failed', failure.current(cause));
			});
		return () => {
			// A layer still connecting is abandoned. The one on screen stays
			// until its replacement connects, or until the canvas unmounts.
			layer.detachSharing?.();
			layer.detachClipboard?.();
			detachKeyboard(layer, keyboardHost.current);
			if (!layer.shown) retire(layers.current, layer);
		};
	}, [streamKey, streamMode, thumbnail, attempt]);

	// Whether the desktop follows this element's size can change while a
	// stream is open: a canvas parked out of sight must not resize it. Its owner
	// moves it in a layout effect, which runs after this component's own. So it
	// stops following before it is moved away, and starts once it is in place;
	// otherwise the desktop would take the size of where it is parked.
	const follow = (wanted: boolean) => {
		for (const l of layers.current)
			if (l.controls === true) l.follower?.want(wanted);
	};
	useLayoutEffect(() => {
		if (!resize) follow(false);
	}, [resize]);
	useEffect(() => {
		if (resize) follow(true);
	}, [resize]);

	useEffect(
		() => () => {
			for (const l of [...layers.current]) retire(layers.current, l);
		},
		[],
	);

	return (
		<div
			className={`${classNames.root}${thumbnail ? ` ${classNames.thumbnail}` : ''}`}
			ref={host}
			{...rootAttributes}
		/>
	);
}

type DesktopLayer = {
	el: HTMLDivElement;
	shown: boolean;
	retired?: boolean;
	rfb?: RFB;
	/** The stream was granted control. */
	controls?: boolean;
	channel?: RfbStreamChannel;
	follower?: SizeFollower;
	detachClipboard?: () => void;
	detachSharing?: () => void;
	keyboard?: SoftKeyboard;
	sharing?: ReturnType<typeof attachDesktopClipboardSharing>;
};

/** Lower a layer's keyboard for good, and let go of it. */
function detachKeyboard(
	layer: DesktopLayer,
	owner: RemoteDesktopKeyboard | undefined,
): void {
	layer.keyboard?.detach();
	if (owner !== undefined && owner.control.current === layer.keyboard)
		owner.control.current = null;
}

function retire(list: DesktopLayer[], layer: DesktopLayer): void {
	if (layer.retired) return;
	layer.retired = true;
	const at = list.indexOf(layer);
	if (at >= 0) list.splice(at, 1);
	layer.detachClipboard?.();
	layer.detachSharing?.();
	layer.keyboard?.detach();
	layer.follower?.stop();
	try {
		layer.rfb?.disconnect();
	} catch {
		// Already gone.
	}
	layer.channel?.close();
	layer.el.remove();
}
