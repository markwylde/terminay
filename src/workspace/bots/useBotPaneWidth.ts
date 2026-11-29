/**
 * The widths of a bot's side panes in one row, as React state.
 */

import {
	type CSSProperties,
	useCallback,
	useEffect,
	useRef,
	useState,
} from 'react';
import { useRememberedColumnWidth } from '../useRememberedColumnWidth';
import {
	BOT_NARROW_WINDOW_QUERY,
	type BotPane,
	botPaneResizable,
	botPaneWidthBounds,
	drawnBotPaneWidth,
} from './botPaneWidth';

/**
 * Whether the window the row is drawn in is narrow enough for the CSS to change
 * its panes' layout. The row's own window is asked, not this script's, so a
 * row in a popped-out window follows that window.
 */
function useNarrowWindow(view: Window | null): boolean {
	const [narrow, setNarrow] = useState(false);
	useEffect(() => {
		const query = view?.matchMedia?.(BOT_NARROW_WINDOW_QUERY);
		if (query === undefined) {
			setNarrow(false);
			return;
		}
		const follow = () => setNarrow(query.matches);
		follow();
		query.addEventListener('change', follow);
		return () => query.removeEventListener('change', follow);
	}, [view]);
	return narrow;
}

/**
 * The room a row of columns has. Put `rowRef` on the element that holds the
 * main column and the pane side by side.
 */
export function useBotPaneRow() {
	const [rowWidth, setRowWidth] = useState<number>();
	const [view, setView] = useState<Window | null>(null);
	const narrowWindow = useNarrowWindow(view);
	const observer = useRef<ResizeObserver | null>(null);
	const rowRef = useCallback((row: HTMLElement | null) => {
		observer.current?.disconnect();
		observer.current = null;
		if (row === null) return;
		const rowView = row.ownerDocument.defaultView;
		setView(rowView);
		// Fractional, as the CSS breakpoints the panes follow are.
		const measure = () =>
			setRowWidth(row.getBoundingClientRect().width || undefined);
		measure();
		const View = rowView?.ResizeObserver;
		if (View === undefined) return;
		observer.current = new View(measure);
		observer.current.observe(row);
	}, []);
	return { rowRef, rowWidth, narrowWindow };
}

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
		resizable: botPaneResizable(pane, row.rowWidth, row.narrowWindow),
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
