/**
 * Where a terminal's app windows sit inside its pane.
 *
 * Pure geometry, so the rules can be tested without a browser: an open window
 * floats at the bottom-left at its content height, capped at 60% of the pane,
 * until the user moves or resizes it; on a narrow pane it is a sheet across the
 * bottom; a minimised window is a tab on the bottom edge, inside a rail that
 * exists only while there is a tab.
 */

import {
	type ResizeEdges,
	rectAfterResize as sharedRectAfterResize,
} from '../../shared/inPageWindow/geometry.ts';

/** A pane narrower than this is treated as a phone. */
export const NARROW_PANE_WIDTH = 560;
/** How wide a window opens. */
export const WINDOW_WIDTH = 440;
export const WINDOW_MAX_HEIGHT_FRACTION = 0.6;
export const WINDOW_EDGE = 12;
export const WINDOW_HEADER_HEIGHT = 32;
export const WINDOW_HEADER_HEIGHT_NARROW = 40;
export const TAB_HEIGHT = 28;
export const TAB_HEIGHT_NARROW = 34;
export const TAB_GAP = 6;
/** A tab keeps its close control and the start of its title. */
export const TAB_MIN_WIDTH = 48;
/** A resized window is never smaller than this. */
export const WINDOW_MIN_WIDTH = 220;
/** How much of a moved window's title bar, from its left, stays inside the pane. */
export const WINDOW_TITLE_KEEP = 160;
const RAIL_PADDING = 5;
/** Content height assumed until a view reports its own. */
const DEFAULT_CONTENT_HEIGHT = 180;
const MIN_BODY_HEIGHT = 80;

export interface LayoutWindow {
	readonly id: string;
	readonly state: 'open' | 'minimised';
	/** The height the view last reported for its content. */
	readonly contentHeight?: number;
	/** Where the user dragged this tab along the edge, from the pane's left. */
	readonly tabOffset?: number;
	/** The tab's natural width for its title. */
	readonly tabWidth: number;
	/** Where the user dragged the open window to, from the pane's top-left. */
	readonly position?: WindowPoint;
	/** The size the user gave the open window, title bar included. */
	readonly size?: WindowSize;
}

export interface WindowPoint {
	readonly x: number;
	readonly y: number;
}

export interface WindowSize {
	readonly width: number;
	readonly height: number;
}

export interface WindowRect {
	readonly x: number;
	readonly y: number;
	readonly width: number;
	readonly height: number;
}

export type WindowPlacement = 'window' | 'sheet' | 'fullscreen' | 'tab' | 'hidden';

export interface PlacedWindow {
	readonly id: string;
	readonly placement: WindowPlacement;
	readonly rect: WindowRect;
	/** The view's body: its width, and its fixed height or the most it may be. */
	readonly bodyWidth: number;
	readonly bodyHeight?: number;
	readonly bodyMaxHeight?: number;
}

export interface WindowLayout {
	readonly narrow: boolean;
	/** Height the pane reserves under the terminal for tabs; 0 when none. */
	readonly railHeight: number;
	readonly windows: readonly PlacedWindow[];
}

export interface WindowLayoutInput {
	readonly paneWidth: number;
	readonly paneHeight: number;
	/** In creation order. */
	readonly windows: readonly LayoutWindow[];
	/** A window the user asked to fill the pane. */
	readonly fullscreenId?: string;
}

const clamp = (value: number, low: number, high: number): number =>
	Math.min(Math.max(value, low), Math.max(low, high));

/**
 * The widths of tabs in a row this wide: each as wide as its title while they
 * fit, then the widest give way first, so none covers another.
 */
export function shareTabWidths(
	naturals: readonly number[],
	available: number,
): readonly number[] {
	const room = available - TAB_GAP * Math.max(0, naturals.length - 1);
	let rest = room;
	let widest = Number.POSITIVE_INFINITY;
	const ascending = [...naturals].sort((a, b) => a - b);
	for (const [index, width] of ascending.entries()) {
		const share = rest / (ascending.length - index);
		if (width > share) {
			widest = Math.floor(share);
			break;
		}
		rest -= width;
	}
	return naturals.map((width) => Math.max(TAB_MIN_WIDTH, Math.min(width, widest)));
}

/** Rail height for a pane with at least one minimised window. */
export function railHeightFor(narrow: boolean): number {
	return (narrow ? TAB_HEIGHT_NARROW : TAB_HEIGHT) + RAIL_PADDING;
}

export function layoutAppWindows(input: WindowLayoutInput): WindowLayout {
	const { paneWidth, paneHeight } = input;
	const narrow = paneWidth < NARROW_PANE_WIDTH;
	const header = narrow ? WINDOW_HEADER_HEIGHT_NARROW : WINDOW_HEADER_HEIGHT;
	const fullscreen = input.windows.find(
		(window) => window.id === input.fullscreenId && window.state === 'open',
	);
	const tabs = input.windows.filter((window) => window.state === 'minimised');
	// The rail takes its rows only while a tab exists, and never under a window
	// that fills the pane.
	const railHeight =
		tabs.length > 0 && fullscreen === undefined ? railHeightFor(narrow) : 0;
	const tabHeight = narrow ? TAB_HEIGHT_NARROW : TAB_HEIGHT;
	const maxBody = Math.max(
		MIN_BODY_HEIGHT,
		Math.floor(paneHeight * WINDOW_MAX_HEIGHT_FRACTION) - header,
	);

	// The first tab stands 4px in from the edge while there is room for that.
	const tabWidths = shareTabWidths(
		tabs.map((window) => window.tabWidth),
		paneWidth - WINDOW_EDGE * 2 - (tabs.length > 1 ? 4 : 0),
	);
	let nextTab = 0;
	let nextTabX = WINDOW_EDGE + 4;
	const windows = input.windows.map((window): PlacedWindow => {
		if (fullscreen !== undefined) {
			if (window.id !== fullscreen.id)
				return hidden(window.id, paneWidth, paneHeight);
			return {
				id: window.id,
				placement: 'fullscreen',
				rect: { x: 0, y: 0, width: paneWidth, height: paneHeight },
				bodyWidth: paneWidth,
				bodyHeight: Math.max(0, paneHeight - header),
			};
		}
		if (window.state === 'minimised') {
			const width = tabWidths[nextTab++] ?? TAB_MIN_WIDTH;
			const natural = nextTabX;
			nextTabX += width + TAB_GAP;
			return {
				id: window.id,
				placement: 'tab',
				rect: {
					// A tab slides along the bottom edge and never leaves it.
					x: clamp(window.tabOffset ?? natural, WINDOW_EDGE, paneWidth - width - WINDOW_EDGE),
					y: paneHeight - tabHeight,
					width,
					height: tabHeight,
				},
				bodyWidth: width,
			};
		}
		const height =
			header + Math.min(window.contentHeight ?? DEFAULT_CONTENT_HEIGHT, maxBody);
		if (narrow)
			return {
				id: window.id,
				placement: 'sheet',
				rect: { x: 0, y: paneHeight - railHeight - height, width: paneWidth, height },
				bodyWidth: paneWidth,
				bodyMaxHeight: maxBody,
			};
		// A window the user resized keeps that size, whatever its content's is.
		const { size, position } = window;
		const width =
			size === undefined
				? Math.min(WINDOW_WIDTH, paneWidth - WINDOW_EDGE * 2)
				: Math.max(WINDOW_MIN_WIDTH, Math.round(size.width));
		const sizedHeight =
			size === undefined
				? height
				: Math.max(header + MIN_BODY_HEIGHT, Math.round(size.height));
		// A window the user moved stays where it was put, as far as its title bar
		// stays inside the pane and above the rail. Its body may run past the
		// pane's right and bottom edges, where it is cut off.
		const x =
			position === undefined
				? WINDOW_EDGE
				: clamp(Math.round(position.x), 0, paneWidth - WINDOW_TITLE_KEEP);
		const y =
			position === undefined
				? Math.max(WINDOW_EDGE, paneHeight - railHeight - WINDOW_EDGE - sizedHeight)
				: clamp(Math.round(position.y), 0, paneHeight - railHeight - header);
		return {
			id: window.id,
			placement: 'window',
			rect: { x, y, width, height: sizedHeight },
			bodyWidth: width,
			...(size === undefined
				? { bodyMaxHeight: maxBody }
				: { bodyHeight: sizedHeight - header }),
		};
	});
	return { narrow, railHeight, windows };
}

function hidden(id: string, paneWidth: number, paneHeight: number): PlacedWindow {
	// A hidden view keeps a realistic size so it can still measure its content.
	const width = Math.min(WINDOW_WIDTH, Math.max(0, paneWidth - WINDOW_EDGE * 2));
	return {
		id,
		placement: 'hidden',
		rect: { x: 0, y: 0, width, height: Math.floor(paneHeight * WINDOW_MAX_HEIGHT_FRACTION) },
		bodyWidth: width,
	};
}

/** The tab offset a drag produces: along the edge only, clamped to the pane. */
export function tabOffsetAfterDrag(
	startOffset: number,
	deltaX: number,
	tabWidth: number,
	paneWidth: number,
): number {
	return clamp(startOffset + deltaX, WINDOW_EDGE, paneWidth - tabWidth - WINDOW_EDGE);
}

export type { ResizeEdges } from '../../shared/inPageWindow/geometry.ts';

/**
 * The rectangle a resize produces. The edge that is not being dragged stays
 * where it is, the window never gets smaller than its minimum, and its left
 * and top edges never leave the pane.
 */
export function rectAfterResize(
	start: WindowRect,
	edges: ResizeEdges,
	deltaX: number,
	deltaY: number,
	headerHeight: number,
): WindowRect {
	return sharedRectAfterResize(start, edges, deltaX, deltaY, {
		minWidth: WINDOW_MIN_WIDTH,
		minHeight: headerHeight + MIN_BODY_HEIGHT,
	});
}
