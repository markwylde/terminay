/**
 * The widths of the side panes in the Bots section and in a bot tab. Each is
 * chosen on the device and shared by every bot; each row draws it within the
 * room it has.
 */

export type BotPane = 'botsRail' | 'botThread' | 'botList' | 'botFilesPreview';

export type BotPaneLimits = Readonly<{
	min: number;
	max: number;
	/** The space the row puts between the pane and the column beside it. */
	gap: number;
	/**
	 * What makes the CSS stack, hide, cover with or proportionally size the
	 * pane, so that it has no separator: a narrow window, or its own row.
	 */
	narrow: 'window' | 'row';
}>;

export const BOT_PANES: Readonly<Record<BotPane, BotPaneLimits>> = {
	/** The right of the Bots section, and of a bot tab's Chat mode. */
	botsRail: { min: 240, max: 560, gap: 0, narrow: 'window' },
	/** Chat's thread panel, which covers the chat in a narrow bot tab. */
	botThread: { min: 300, max: 720, gap: 0, narrow: 'row' },
	/** The list on the left of Sessions and of Memories. */
	botList: { min: 240, max: 560, gap: 0, narrow: 'window' },
	botFilesPreview: { min: 260, max: 720, gap: 12, narrow: 'window' },
};

/** The narrowest the column beside a pane is drawn while there is room. */
export const BOT_MAIN_MIN_WIDTH = 420;
export const BOT_PANE_RESIZE_STEP = 16;
/** The width at or below which the CSS gives a window, or a bot tab, its narrow layout. */
export const BOT_NARROW_WIDTH = 860;
export const BOT_NARROW_WINDOW_QUERY = `(max-width: ${BOT_NARROW_WIDTH}px)`;

/**
 * The widths a pane can be drawn at in a row this wide. The column beside it
 * keeps its minimum first; the pane never goes below its own. An unmeasured
 * row (`undefined`) bounds the pane by its own limits only.
 */
export function botPaneWidthBounds(
	pane: BotPane,
	rowWidth: number | undefined,
): { min: number; max: number } {
	const { min, max, gap } = BOT_PANES[pane];
	const room =
		rowWidth === undefined ? max : rowWidth - gap - BOT_MAIN_MIN_WIDTH;
	return { min, max: Math.max(min, Math.min(max, Math.floor(room))) };
}

/** The chosen width as drawn in a row this wide, in whole pixels. */
export function drawnBotPaneWidth(
	pane: BotPane,
	chosen: number,
	rowWidth: number | undefined,
): number {
	const { min, max } = botPaneWidthBounds(pane, rowWidth);
	return Math.min(max, Math.max(min, Math.round(chosen)));
}

/**
 * Whether the pane offers a separator: not in its narrow layout, and not in a
 * row with no room to give it more than its minimum.
 */
export function botPaneResizable(
	pane: BotPane,
	rowWidth: number | undefined,
	narrowWindow: boolean,
): boolean {
	const narrow =
		BOT_PANES[pane].narrow === 'window'
			? narrowWindow
			: rowWidth !== undefined && rowWidth <= BOT_NARROW_WIDTH;
	if (narrow) return false;
	const { min, max } = botPaneWidthBounds(pane, rowWidth);
	return max > min;
}
