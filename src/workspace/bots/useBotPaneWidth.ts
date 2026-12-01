/**
 * The widths of a bot's side panes in one row, as React state.
 */

import { type CSSProperties, useCallback, useRef, useState } from 'react';
import { useRememberedColumnWidth } from '../useRememberedColumnWidth';
import {
	type BotPane,
	botPaneResizable,
	botPaneWidthBounds,
	drawnBotPaneWidth,
} from './botPaneWidth';

/**
 * The room a row of columns has, and the width of the `Page` it is on. Put
 * `rowRef` on the element that holds the main column and the pane side by
 * side. The page's width, never the window's, decides the layout (rule 20).
 */
export function useBotPaneRow() {
	const [rowWidth, setRowWidth] = useState<number>();
	const [pageWidth, setPageWidth] = useState<number>();
	const observer = useRef<ResizeObserver | null>(null);
	const rowRef = useCallback((row: HTMLElement | null) => {
		observer.current?.disconnect();
		observer.current = null;
		if (row === null) return;
		const page = row.closest<HTMLElement>('.tds-page') ?? row;
		// Fractional, as the CSS breakpoints the panes follow are.
		const measure = () => {
			setRowWidth(row.getBoundingClientRect().width || undefined);
			setPageWidth(page.getBoundingClientRect().width || undefined);
		};
		measure();
		const View = row.ownerDocument.defaultView?.ResizeObserver;
		if (View === undefined) return;
		observer.current = new View(measure);
		observer.current.observe(row);
		if (page !== row) observer.current.observe(page);
	}, []);
	return { rowRef, rowWidth, pageWidth };
}

/**
 * What a place shows instead of its list while the page shows one level at a
 * time: its title, and the way back to the list.
 */
export type BotPlaceInside = Readonly<{ title: string; onBack: () => void }>;

export type BotPaneRow = ReturnType<typeof useBotPaneRow>;

/**
 * One pane's width in a row: the device's chosen width, a live drag over it,
 * and the row's width that bounds how it is drawn.
 */
export function useBotPaneWidth(pane: BotPane, row: BotPaneRow) {
	const [chosen, commit] = useRememberedColumnWidth(pane);
	const [preview, setPreview] = useState<number | null>(null);
	return {
		drawn: drawnBotPaneWidth(pane, preview ?? chosen, row.rowWidth),
		bounds: botPaneWidthBounds(pane, row.rowWidth),
		resizable: botPaneResizable(pane, row.rowWidth, row.pageWidth),
		setPreview,
		commit,
	};
}

export type BotPaneWidth = ReturnType<typeof useBotPaneWidth>;

const PANE_PROPERTIES: Readonly<Record<BotPane, string>> = {
	botsRail: '--bots-rail-width',
	botThread: '--bots-thread-width',
	botList: '--bots-list-width',
	botFilesPreview: '--bots-files-preview-width',
};

/** The row's style that draws its panes at their widths. */
export function botPaneStyle(
	panes: Readonly<Partial<Record<BotPane, BotPaneWidth>>>,
): CSSProperties {
	return Object.fromEntries(
		Object.entries(panes).map(([pane, width]) => [
			PANE_PROPERTIES[pane as BotPane],
			`${width.drawn}px`,
		]),
	) as CSSProperties;
}
