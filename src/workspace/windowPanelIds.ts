/**
 * Ids for the panels this window makes itself. Every folder workspace of every
 * project stays mounted, and a window event or lookup may name a panel by its id
 * alone, so no two of them ever share one.
 */
let issued = 0;

export function nextWindowPanelId(
	kind: 'file' | 'folder' | 'forge-item',
): string {
	issued += 1;
	return `${kind}-${issued}`;
}
