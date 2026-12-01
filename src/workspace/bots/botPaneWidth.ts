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
	 * What is measured to give the pane its narrow layout, where it is stacked,
	 * covers its neighbour or takes the row, and so has no separator: the `Page`
	 * it is on, or its own row.
	 */
	narrow: 'page' | 'row';
}>;

export const BOT_PANES: Readonly<Record<BotPane, BotPaneLimits>> = {
	/** The right of the Bots section, and of a bot tab's Chat mode. */
	botsRail: { min: 240, max: 560, gap: 0, narrow: 'page' },
	/** Chat's thread panel, which covers the chat in a narrow bot tab. */
	botThread: { min: 300, max: 720, gap: 0, narrow: 'row' },
	/** The list on the left of Sessions and of Memories. */
	botList: { min: 240, max: 560, gap: 0, narrow: 'page' },
	botFilesPreview: { min: 260, max: 720, gap: 12, narrow: 'page' },
};

/** The narrowest the column beside a pane is drawn while there is room. */
export const BOT_MAIN_MIN_WIDTH = 420;
export const BOT_PANE_RESIZE_STEP = 16;
/**
 * The package's breakpoint: under it a page shows one level at a time
 * (rule 10), so a side pane is stacked, hidden or takes the row.
 */
export const BOT_NARROW_WIDTH = 600;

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
 * Whether the pane is in its narrow layout, given its row's width and the
 * width of the `Page` the row is on. An unmeasured width is not narrow.
 */
export function botPaneNarrow(
	pane: BotPane,
	rowWidth: number | undefined,
	pageWidth: number | undefined,
): boolean {
	const measured = BOT_PANES[pane].narrow === 'page' ? pageWidth : rowWidth;
	return measured !== undefined && measured < BOT_NARROW_WIDTH;
}

/**
 * Whether the pane offers a separator: not in its narrow layout, and not in a
 * row with no room to give it more than its minimum.
 */
export function botPaneResizable(
	pane: BotPane,
	rowWidth: number | undefined,
	pageWidth: number | undefined,
): boolean {
	if (botPaneNarrow(pane, rowWidth, pageWidth)) return false;
	const { min, max } = botPaneWidthBounds(pane, rowWidth);
	return max > min;
}
