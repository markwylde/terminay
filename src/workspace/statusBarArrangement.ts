/** Where each status bar item sits (rule 54). Pure: nothing here reads state.
 * An item that is in neither list is not used. */

export const STATUS_BAR_ITEMS = [
	{ id: 'focused', name: 'Terminal or file', popup: true },
	{ id: 'host', name: 'Server load', popup: true },
	{ id: 'pixel', name: 'Pixel', popup: false },
	{ id: 'remote', name: 'Devices', popup: true },
	{ id: 'space', name: 'Space', popup: false },
	{ id: 'separator', name: 'Separator', popup: true },
] as const;

export type StatusBarItemId = (typeof STATUS_BAR_ITEMS)[number]['id'];
export type StatusBarPlace = 'bar' | 'popup' | 'away';
export type StatusBarArrangement = Readonly<{
	bar: readonly StatusBarItemId[];
	popup: readonly StatusBarItemId[];
}>;

/** What the bar has always shown, in the order it has always shown it. */
export const DEFAULT_STATUS_BAR_ARRANGEMENT: StatusBarArrangement = {
	bar: ['focused', 'host', 'pixel', 'remote'],
	popup: [],
};

const KNOWN = new Map<string, (typeof STATUS_BAR_ITEMS)[number]>(
	STATUS_BAR_ITEMS.map((item) => [item.id, item]),
);

export function statusBarItemName(id: StatusBarItemId): string {
	return KNOWN.get(id)?.name ?? id;
}

/** Space pushes what follows to the end, and Pixel docks only in the bar. */
export function statusBarItemAllows(id: StatusBarItemId, place: StatusBarPlace): boolean {
	return place !== 'popup' || KNOWN.get(id)?.popup === true;
}

/** A stored arrangement made safe: unknown and repeated items are dropped,
 * and anything that is not an arrangement is the default. */
export function normalizeStatusBarArrangement(value: unknown): StatusBarArrangement {
	if (typeof value !== 'object' || value === null) return DEFAULT_STATUS_BAR_ARRANGEMENT;
	const input = value as { bar?: unknown; popup?: unknown };
	if (!Array.isArray(input.bar) || !Array.isArray(input.popup)) {
		return DEFAULT_STATUS_BAR_ARRANGEMENT;
	}
	const seen = new Set<string>();
	const take = (list: unknown[], place: StatusBarPlace) =>
		list.filter((id): id is StatusBarItemId => {
			if (typeof id !== 'string' || !KNOWN.has(id) || seen.has(id)) return false;
			if (!statusBarItemAllows(id as StatusBarItemId, place)) return false;
			seen.add(id);
			return true;
		});
	const bar = take(input.bar, 'bar');
	return { bar, popup: take(input.popup, 'popup') };
}

export function statusBarPlaceOf(
	arrangement: StatusBarArrangement,
	id: StatusBarItemId,
): StatusBarPlace {
	if (arrangement.bar.includes(id)) return 'bar';
	return arrangement.popup.includes(id) ? 'popup' : 'away';
}

/** The items that are not used, in their listed order. */
export function unusedStatusBarItems(arrangement: StatusBarArrangement): StatusBarItemId[] {
	return STATUS_BAR_ITEMS.map((item) => item.id).filter(
		(id) => statusBarPlaceOf(arrangement, id) === 'away',
	);
}

/** Puts an item in a place, before the item named or at the end. */
export function placeStatusBarItem(
	arrangement: StatusBarArrangement,
	id: StatusBarItemId,
	place: StatusBarPlace,
	before?: StatusBarItemId,
): StatusBarArrangement {
	if (!statusBarItemAllows(id, place) || before === id) return arrangement;
	const without = {
		bar: arrangement.bar.filter((item) => item !== id),
		popup: arrangement.popup.filter((item) => item !== id),
	};
	if (place === 'away') return without;
	const list = [...without[place]];
	const at = before === undefined ? -1 : list.indexOf(before);
	list.splice(at < 0 ? list.length : at, 0, id);
	return { ...without, [place]: list };
}

/** Moves an item one step earlier (-1) or later (1) within its place. */
export function shiftStatusBarItem(
	arrangement: StatusBarArrangement,
	id: StatusBarItemId,
	step: -1 | 1,
): StatusBarArrangement {
	const place = statusBarPlaceOf(arrangement, id);
	if (place === 'away') return arrangement;
	const list = [...arrangement[place]];
	const from = list.indexOf(id);
	const to = from + step;
	if (to < 0 || to >= list.length) return arrangement;
	[list[from], list[to]] = [list[to], list[from]];
	return { ...arrangement, [place]: list };
}

export function isDefaultStatusBarArrangement(arrangement: StatusBarArrangement): boolean {
	return (
		JSON.stringify([arrangement.bar, arrangement.popup]) ===
		JSON.stringify([DEFAULT_STATUS_BAR_ARRANGEMENT.bar, DEFAULT_STATUS_BAR_ARRANGEMENT.popup])
	);
}
