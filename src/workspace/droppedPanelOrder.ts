/**
 * The panel order to commit after a tab is dropped, or `undefined` for none.
 * A layout also lists tabs only this device holds, such as a file's, and the
 * server orders only its own panels. A drop of one of those changes nothing of
 * the server's, even where this layout's order differs from it.
 */
export function droppedPanelOrder(
	layoutIds: readonly string[],
	movedId: string,
	canonicalIds: readonly string[],
): string[] | undefined {
	if (!canonicalIds.includes(movedId)) return undefined;
	const heldIds = layoutIds.filter((id) => canonicalIds.includes(id));
	if (
		heldIds.length !== canonicalIds.length ||
		heldIds.every((id, index) => id === canonicalIds[index])
	)
		return undefined;
	return heldIds;
}
