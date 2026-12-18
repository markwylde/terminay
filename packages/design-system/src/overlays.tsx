import {
	type CSSProperties,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
	useState,
} from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './buttons.tsx';
import { isImeComposing } from './keys.ts';
import { SchemeContext, useFocusReturn, useOnlyOverlay, useRoot, WIDE } from './root.tsx';

export type Join = 'bottom' | 'top' | 'sheet';

export type PopupProps = {
	open: boolean;
	onClose: () => void;
	/** The button the menu grows out of. Left out for a menu at a point. */
	anchor?: RefObject<HTMLElement | null>;
	/** Where a right-click or long press was. */
	at?: { x: number; y: number } | null;
	title: string;
	/** `box` is as wide as its button, as a choice is. */
	fit?: 'box' | 'content';
	width?: number;
	focus: () => HTMLElement | null | undefined;
	onKeyDown?: (event: KeyboardEvent) => void;
	/** Says how the menu met its button, so the button can match it. */
	onJoin?: (join: Join | null) => void;
	/**
	 * `menu` closes on Tab. `panel`, for a card, list or form, keeps Tab among
	 * its own controls and lets shortcut chords reach the window.
	 */
	kind?: 'menu' | 'panel';
	/** An element the scrim leaves uncovered, such as a menu bar whose buttons switch menus on hover. */
	through?: RefObject<HTMLElement | null>;
	children: ReactNode;
};

type Place = {
	style: CSSProperties;
	join: 'bottom' | 'top' | 'none';
	align: 'box' | 'start' | 'end';
	anchorWidth: number;
};

const EDGE = 8;

/** A sheet under 600px of window, or a menu joined to its button. Holds focus and keys. */
export function Popup({
	open,
	onClose,
	anchor,
	at,
	title,
	fit = 'content',
	width = 220,
	focus,
	onKeyDown,
	onJoin,
	kind = 'menu',
	through,
	children,
}: PopupProps) {
	const root = useRoot();
	const scheme = useContext(SchemeContext);
	const wrap = useRef<HTMLDivElement>(null);
	const [place, setPlace] = useState<Place | null>(null);
	const [hole, setHole] = useState<string | undefined>(undefined);
	// A popup opened from inside an open one, or from inside a dialog, stacks
	// on it: it is drawn over it and closing it leaves it open (rule 18).
	const nested = Boolean(anchor?.current?.closest('.tds-menu-wrap, .tds-sheet, .tds-dialog'));
	// Over a modal dialog it is the modal one while open, so assistive
	// technology that hides what is outside the topmost modal still reads it.
	const onDialog = Boolean(anchor?.current?.closest('.tds-dialog'));
	const modal = onDialog ? { role: 'dialog', 'aria-modal': true, 'aria-label': title } : {};
	const sheet = useRef<HTMLDivElement>(null);
	const isTop = useOnlyOverlay(open, onClose, nested);
	// Escape belongs to the topmost popup while it is open, wherever focus has
	// gone: to the page when what had it was replaced (a button that starts work
	// and gives way to progress), or to a terminal the app focused behind it.
	// Keys inside the layer are the popup's own handler's.
	const closeRef = useRef(onClose);
	closeRef.current = onClose;
	useEffect(() => {
		if (!open) return;
		const doc = anchor?.current?.ownerDocument ?? document;
		const onKey = (event: globalThis.KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented || isImeComposing(event)) return;
			const target = event.target instanceof Element ? event.target : null;
			// Keys inside the popup are its own handler's. Focus left elsewhere in
			// the layer, such as on the box of a choice in a dialog, is not: the
			// popup on top closes first.
			if (target && (wrap.current?.contains(target) || sheet.current?.contains(target))) return;
			if (!isTop()) return;
			event.preventDefault();
			event.stopPropagation();
			closeRef.current();
		};
		doc.addEventListener('keydown', onKey, true);
		return () => doc.removeEventListener('keydown', onKey, true);
	}, [open, anchor, isTop]);

	// A panel can be moved into another window, so the menu follows its button.
	const owner = anchor?.current?.ownerDocument;
	const elsewhere = owner && root.layer && owner !== root.layer.ownerDocument ? owner : null;
	const host = elsewhere?.body ?? root.layer;
	const narrow = elsewhere ? elsewhere.documentElement.clientWidth < WIDE : root.narrow;

	const measure = useCallback(() => {
		const box = wrap.current;
		const layer = box?.closest('.tds-layer');
		if (!box || !layer || narrow) return;
		const frame = layer.getBoundingClientRect();
		// The scrim covers the layer, but leaves a hole over `through`.
		const gap = through?.current?.getBoundingClientRect();
		setHole(
			gap
				? `path(evenodd, "M0 0H${frame.width}V${frame.height}H0Z M${gap.left - frame.left} ${gap.top - frame.top}H${gap.right - frame.left}V${gap.bottom - frame.top}H${gap.left - frame.left}Z")`
				: undefined,
		);
		const target = anchor?.current?.getBoundingClientRect();
		const menu = box.firstElementChild as HTMLElement;
		const height = menu.scrollHeight + 2;
		const wide = fit === 'box' && target ? target.width : Math.max(width, target?.width ?? 0);
		if (!target) {
			const x = Math.min((at?.x ?? 0) - frame.left, frame.width - wide - EDGE);
			const y = Math.min((at?.y ?? 0) - frame.top, frame.height - height - EDGE);
			setPlace({
				style: {
					left: Math.max(EDGE, x),
					top: Math.max(EDGE, y),
					width: wide,
					maxHeight: frame.height - 2 * EDGE,
				},
				join: 'none',
				align: 'start',
				anchorWidth: 0,
			});
			return;
		}
		const below = frame.bottom - target.bottom - EDGE;
		const above = target.top - frame.top - EDGE;
		const join = below >= Math.min(height, 240) || below >= above ? 'bottom' : 'top';
		const align =
			fit === 'box' ? 'box' : target.right - wide - EDGE >= frame.left ? 'end' : 'start';
		setPlace({
			style: {
				width: wide,
				left: (align === 'end' ? target.right - wide : target.left) - frame.left,
				...(join === 'bottom'
					? { top: target.bottom - frame.top - 1 }
					: { bottom: frame.bottom - target.top - 1 }),
				maxHeight: join === 'bottom' ? below : above,
			},
			join,
			align,
			anchorWidth: target.width,
		});
	}, [anchor, at, fit, narrow, width, through]);

	useLayoutEffect(() => {
		if (!open) {
			setPlace(null);
			return;
		}
		measure();
		const view = (elsewhere ?? document).defaultView ?? window;
		view.addEventListener('resize', measure);
		view.addEventListener('scroll', measure, true);
		// What the scrim leaves uncovered still counts as outside, except the
		// toggles there, which open their own popup or close this one.
		const gap = through?.current;
		const sized = gap ? new ResizeObserver(() => measure()) : null;
		if (gap) sized?.observe(gap);
		const onGapPress = (event: PointerEvent) => {
			const target = event.target as Element | null;
			if (target?.closest('[aria-haspopup], [data-joined]')) return;
			closeRef.current();
		};
		gap?.addEventListener('pointerdown', onGapPress);
		// The button can move without the window changing, as when a tab beside
		// it is renamed: follow it, so the two stay one shape.
		let last = anchor?.current?.getBoundingClientRect();
		let frame = view.requestAnimationFrame(function follow() {
			const now = anchor?.current?.getBoundingClientRect();
			if (now && last && (now.left !== last.left || now.top !== last.top || now.width !== last.width || now.height !== last.height))
				measure();
			last = now;
			frame = view.requestAnimationFrame(follow);
		});
		return () => {
			view.cancelAnimationFrame(frame);
			view.removeEventListener('resize', measure);
			view.removeEventListener('scroll', measure, true);
			sized?.disconnect();
			gap?.removeEventListener('pointerdown', onGapPress);
		};
	}, [open, measure, elsewhere, through, anchor]);

	const join: Join | null = !open ? null : narrow ? 'sheet' : place?.join === 'top' ? 'top' : 'bottom';
	const tell = useRef(onJoin);
	tell.current = onJoin;
	useLayoutEffect(() => {
		tell.current?.(join);
	}, [join]);
	// The button takes the join itself, so a caller gives the anchor and
	// nothing else. Set on every render, as the button may be drawn anew while
	// open; cleared only if it is still this popup's mark.
	useLayoutEffect(() => {
		const button = anchor?.current;
		if (!button || !join) return;
		if (button.getAttribute('data-joined') !== join) button.setAttribute('data-joined', join);
		// A dark popup darkens its button too, so they match on a light system.
		if (scheme) button.setAttribute('data-joined-dark', '');
		return () => {
			if (button.getAttribute('data-joined') === join) {
				button.removeAttribute('data-joined');
				button.removeAttribute('data-joined-dark');
			}
		};
	});

	useFocusReturn(open, focus);
	if (!open || !host) return null;

	const keys = (event: KeyboardEvent) => {
		// An input method composing in the popup's own field owns its keys: its
		// Escape cancels the conversion, not the popup. Neither the caller nor
		// anything behind sees them.
		if (isImeComposing(event)) {
			event.stopPropagation();
			return;
		}
		onKeyDown?.(event);
		const chord = event.ctrlKey || event.metaKey || event.altKey;
		if (!event.defaultPrevented && kind === 'panel' && event.key === 'Tab' && !chord) {
			cycleTab(event);
			event.stopPropagation();
			return;
		}
		if (!event.defaultPrevented && (event.key === 'Escape' || event.key === 'Tab')) {
			event.preventDefault();
			onClose();
		}
		// A panel lets the window's shortcuts through.
		if (kind === 'panel' && chord && event.key !== 'Escape') return;
		// What is behind it, a terminal above all, never sees these keys.
		event.stopPropagation();
	};
	const content = (
		<>
			<div
				className="tds-scrim"
				data-dim={narrow || undefined}
				style={hole && !narrow ? { clipPath: hole } : undefined}
				onPointerDown={(event) => {
					// Closing must not move focus to what was pressed.
					event.preventDefault();
					event.stopPropagation();
					onClose();
				}}
				onContextMenu={(event) => event.preventDefault()}
			/>
			{narrow ? (
				<div
					ref={sheet}
					className="tds-sheet"
					{...modal}
					onKeyDown={keys}
					onKeyUp={(event) => event.stopPropagation()}
				>
					<div className="tds-sheet-hd">
						<span className="tds-cut">{title}</span>
						<IconButton icon="close" label="Close" onClick={onClose} />
					</div>
					{children}
				</div>
			) : (
				<div
					ref={wrap}
					className="tds-menu-wrap"
					{...modal}
					data-join={place?.join}
					data-align={place?.align}
					style={
						{
							...(place?.style ?? { opacity: 0, width }),
							'--tds-tw': `${place?.anchorWidth ?? 0}px`,
						} as CSSProperties
					}
					onKeyDown={keys}
					onKeyUp={(event) => event.stopPropagation()}
				>
					<div className="tds-menu">{children}</div>
					{place && place.join !== 'none' && place.align !== 'box' ? (
						<>
							<i className="tds-seam" />
							{place.anchorWidth < Number(place.style.width) ? <i className="tds-fillet" /> : null}
						</>
					) : null}
				</div>
			)}
		</>
	);
	// Opened from a surface held dark, it is dark too.
	const shown = scheme ? (
		<div className="tds-dark" style={{ display: 'contents' }}>
			{content}
		</div>
	) : (
		content
	);
	return createPortal(
		elsewhere ? (
			<div className="tds-root" style={{ display: 'contents' }}>
				<div className="tds-layer">{shown}</div>
			</div>
		) : (
			shown
		),
		host,
	);
}

const FOCUSABLE =
	'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Keeps Tab and Shift+Tab among a panel's own controls, wrapping at the ends. */
function cycleTab(event: KeyboardEvent) {
	const panel = (event.currentTarget as HTMLElement).querySelector<HTMLElement>('.tds-menu, .tds-sheet') ?? (event.currentTarget as HTMLElement);
	const all = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((node) => node.getClientRects().length > 0);
	event.preventDefault();
	if (all.length === 0) return;
	const now = all.indexOf(event.target as HTMLElement);
	const next = event.shiftKey ? (now <= 0 ? all.length - 1 : now - 1) : now === -1 || now === all.length - 1 ? 0 : now + 1;
	all[next]?.focus();
}

/** Moves focus among items with the arrows, Home, End and letters. */
export function moveFocus(event: KeyboardEvent, items: HTMLElement[]) {
	if (items.length === 0) return;
	const now = items.indexOf(event.target as HTMLElement);
	let next = -1;
	if (event.key === 'ArrowDown') next = (now + 1) % items.length;
	else if (event.key === 'ArrowUp') next = now <= 0 ? items.length - 1 : now - 1;
	else if (event.key === 'Home') next = 0;
	else if (event.key === 'End') next = items.length - 1;
	else if (event.key.length === 1 && /\S/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey) {
		const letter = event.key.toLowerCase();
		const order = [...items.slice(now + 1), ...items.slice(0, now + 1)];
		next = items.indexOf(
			order.find((item) => item.textContent?.trim().toLowerCase().startsWith(letter)) as HTMLElement,
		);
	}
	if (next === -1) return;
	event.preventDefault();
	items[next]?.focus();
	items[next]?.scrollIntoView({ block: 'nearest' });
}
