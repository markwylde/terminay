/**
 * True when a file session operation failed because the server no longer has
 * the session: it evicted the idle session or ended it with its project
 * (ADR-0205), or the server restarted. The protocol answers `not_found`, which
 * reaches the client bare or as the cause of an operation error.
 */
export function isFileSessionGone(error: unknown): boolean {
	let current: unknown = error;
	for (let depth = 0; depth < 4 && typeof current === 'object' && current !== null; depth += 1) {
		if ((current as { code?: unknown }).code === 'not_found') return true;
		current = (current as { cause?: unknown }).cause;
	}
	return false;
}
