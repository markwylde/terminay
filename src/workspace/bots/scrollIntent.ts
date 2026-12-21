/** Where a scroller was at its last scroll event. */
export interface ScrollSeen {
	top: number;
	height: number;
	width: number;
}

/**
 * Whether a scroll event moved the reader up, which only a person does. Layout
 * moves a scroller up too, but only when its content gets shorter or rewraps;
 * content that grows leaves it where it was. This holds for a gesture that
 * Chat never hears of, such as a drag or a wheel over a message's frame.
 */
export function scrolledUp(
	el: Pick<Element, 'scrollTop' | 'scrollHeight' | 'clientWidth'>,
	seen: ScrollSeen,
): boolean {
	const up =
		el.scrollTop < seen.top - 1 &&
		el.scrollHeight >= seen.height &&
		el.clientWidth === seen.width;
	seen.top = el.scrollTop;
	seen.height = el.scrollHeight;
	seen.width = el.clientWidth;
	return up;
}
