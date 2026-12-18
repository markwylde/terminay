/**
 * Which of a Home tab row's tabs it shows.
 *
 * Tabs never scroll (design-system rules 13 and 51). A Home tab row shows the
 * tabs that fit in it whole, measured with the row unscrolled; every other tab
 * waits in the row's overflow menu. The tab in front is always one the row
 * shows: when it does not fit, it takes the slot of the last tab that does,
 * which moves that one into the menu. If it is still too wide there, the next
 * measurement moves it one slot earlier, until it fits or is first.
 */

/** A box's horizontal extent, in the same coordinates for row and tabs. */
export type HomeTabSpan = Readonly<{ left: number; right: number }>;

export type HomeTabStripFit = Readonly<{
	/** For each tab, in order: whether the row shows it. */
	shown: readonly boolean[];
	/** Where to move the tab in front so the row shows it, when it does not. */
	moveActiveTo?: number;
}>;

/** Sub-pixel layout rounds; a tab within this of the edge still fits. */
const TOLERANCE = 0.5;

export function fitHomeTabStrip(
	row: HomeTabSpan,
	tabs: readonly HomeTabSpan[],
	activeIndex: number,
): HomeTabStripFit {
	const shown = tabs.map(
		(tab) =>
			tab.left >= row.left - TOLERANCE && tab.right <= row.right + TOLERANCE,
	);
	if (activeIndex < 0 || activeIndex >= tabs.length || shown[activeIndex])
		return { shown };
	let lastShown = -1;
	for (let index = 0; index < tabs.length; index += 1)
		if (index !== activeIndex && shown[index]) lastShown = index;
	// Tabs fit from the start of the row, so the last one shown is the slot the
	// tab in front can take; when none fits, the first slot is the best there is.
	if (activeIndex === 0) {
		// Wider than the row itself: the tab in front is still drawn, cut,
		// rather than leave the row with nothing in front.
		return { shown: shown.map((fits, index) => fits || index === 0) };
	}
	return {
		shown,
		moveActiveTo: Math.max(0, Math.min(lastShown, activeIndex - 1)),
	};
}
