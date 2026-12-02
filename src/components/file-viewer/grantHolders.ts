/**
 * The tabs holding each terminal-path grant in this window (ADR-0160). The
 * server gives a connection one grant per project and file, so read-only tabs
 * of the same file in two folders of a project share it. A grant is given back
 * only when the last tab holding it closes.
 */
const holders = new Map<string, Set<string>>();

export function holdGrant(grantId: string, holder: string): void {
	const held = holders.get(grantId) ?? new Set<string>();
	held.add(holder);
	holders.set(grantId, held);
}

/** Let go of a grant for one tab. True when no tab holds it any more. */
export function letGoOfGrant(grantId: string, holder: string): boolean {
	const held = holders.get(grantId);
	if (held === undefined) return true;
	held.delete(holder);
	if (held.size > 0) return false;
	holders.delete(grantId);
	return true;
}

let nextWorkspace = 0;

/** A name for one folder workspace's tabs, distinct within this window. */
export function grantHolderScope(): string {
	nextWorkspace += 1;
	return `workspace-${nextWorkspace}`;
}
