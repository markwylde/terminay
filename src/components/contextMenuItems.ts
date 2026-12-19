type Arrangeable = {
	label: string;
	danger?: boolean;
	separator?: boolean;
	key?: string;
};

/** The line a menu draws above its destructive items. */
const DANGER_LINE = Object.freeze({
	key: 'danger-separator',
	label: '',
	separator: true,
});

/**
 * A context menu's items in the order they are drawn (rule 27): destructive
 * items last, after one line, whatever order the caller listed them in. No
 * line is first, last, beside another, or between destructive items.
 */
export function arrangeContextMenuItems<Item extends Arrangeable>(
	items: readonly Item[],
): (Item | typeof DANGER_LINE)[] {
	const kept = items.filter((item) => !item.danger);
	const danger = items.filter((item) => item.danger && !item.separator);
	const rest = kept.filter(
		(item, index) =>
			!item.separator ||
			(index > 0 &&
				!kept[index - 1].separator &&
				kept.slice(index + 1).some((later) => !later.separator)),
	);
	if (danger.length === 0) return rest;
	return rest.length === 0 ? danger : [...rest, DANGER_LINE, ...danger];
}
