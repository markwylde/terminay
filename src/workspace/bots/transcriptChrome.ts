/**
 * DOM helpers for what sits over a chat transcript: unread-thread pins and the
 * message toolbar. They read layout and set attributes directly, so scrolling
 * never renders React (see the bot-chat-unread-thread-pins design).
 */
import { type RefObject, useEffect } from 'react';

/** Sub-pixel layout and zoom leave a pin's settled edge off by a fraction. */
const EPSILON = 1;

export type PinMetrics = Readonly<{ height: number; max: number }>;

/** How tall a pin is and how many fit in one stack: at most 40% of the view,
 * so the top and bottom stacks never meet. */
export function pinMetrics(scroller: HTMLElement): PinMetrics {
	const pin = scroller.querySelector<HTMLElement>('.bots-pin');
	const height = pin?.offsetHeight ?? 0;
	const max = height
		? Math.max(1, Math.floor((scroller.clientHeight * 0.4) / height))
		: 1;
	return { height, max };
}

/** The height a stack of `count` pins takes once capped. */
export function stackHeight(count: number, { height, max }: PinMetrics) {
	return Math.min(count, max) * height;
}

/** Marks each pin stuck at the top, at the bottom, or settled under its root. */
export function updatePinStuck(scroller: HTMLElement) {
	const pins = scroller.querySelectorAll<HTMLElement>('.bots-pin');
	if (pins.length === 0) return;
	scroller.style.setProperty(
		'--bots-pin-max',
		String(pinMetrics(scroller).max),
	);
	for (const pin of pins) {
		const row = pin.previousElementSibling;
		if (!row) continue;
		const top = pin.getBoundingClientRect().top,
			rowBottom = row.getBoundingClientRect().bottom;
		const stuck =
			top > rowBottom + EPSILON
				? 'top'
				: top < rowBottom - EPSILON
					? 'bottom'
					: undefined;
		if (stuck === undefined) delete pin.dataset.stuck;
		else if (pin.dataset.stuck !== stuck) pin.dataset.stuck = stuck;
	}
}

/** The scroller's top edge, below any pins stuck there. */
function clearTop(scroller: HTMLElement): number {
	let top = scroller.getBoundingClientRect().top;
	for (const pin of scroller.querySelectorAll<HTMLElement>(
		'.bots-pin[data-stuck="top"]',
	))
		top = Math.max(top, pin.getBoundingClientRect().bottom);
	return top;
}

/** Puts a row's toolbar inside its top edge when the space above is hidden. */
export function placeToolbar(row: HTMLElement) {
	const toolbar = row.querySelector<HTMLElement>(':scope > .bots-msg__toolbar');
	const scroller = row.closest<HTMLElement>('.bots-scroll');
	if (!toolbar || !scroller) return;
	const inside =
		row.getBoundingClientRect().top - toolbar.offsetHeight < clearTop(scroller);
	if (inside) row.dataset.toolbar = 'inside';
	else delete row.dataset.toolbar;
}

/** Re-places the hovered row's toolbar as `ref` scrolls under the pointer. */
export function useToolbarFollowsScroll(ref: RefObject<HTMLElement | null>) {
	useEffect(() => {
		const element = ref.current;
		if (!element) return;
		let frame = 0;
		const scroll = () => {
			if (frame) return;
			frame = requestAnimationFrame(() => {
				frame = 0;
				const row = element.querySelector<HTMLElement>(
					'[data-terminay-bot-row]:hover',
				);
				if (row) placeToolbar(row);
			});
		};
		element.addEventListener('scroll', scroll, { passive: true });
		return () => {
			cancelAnimationFrame(frame);
			element.removeEventListener('scroll', scroll);
		};
	}, [ref]);
}

const NOT_A_SELECTION =
	'button, a, input, textarea, select, summary, audio, video, label, [contenteditable], .bots-msg__toolbar';

/** Hides message toolbars while the user drags a text selection in `ref`. */
export function useDragSelectGuard(ref: RefObject<HTMLElement | null>) {
	useEffect(() => {
		const element = ref.current;
		if (!element) return;
		const view = element.ownerDocument.defaultView ?? window;
		const down = (event: PointerEvent) => {
			if (event.button !== 0 || event.pointerType === 'touch') return;
			if ((event.target as Element | null)?.closest?.(NOT_A_SELECTION)) return;
			element.dataset.selecting = 'true';
		};
		const up = () => {
			delete element.dataset.selecting;
		};
		element.addEventListener('pointerdown', down);
		view.addEventListener('pointerup', up);
		view.addEventListener('pointercancel', up);
		view.addEventListener('blur', up);
		return () => {
			element.removeEventListener('pointerdown', down);
			view.removeEventListener('pointerup', up);
			view.removeEventListener('pointercancel', up);
			view.removeEventListener('blur', up);
			up();
		};
	}, [ref]);
}
