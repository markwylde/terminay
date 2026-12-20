/** Whether a server's settings state says its diagnostics are on. */
export function diagnosticsEnabledIn(state: unknown): boolean {
	const settings = (state as { settings?: unknown } | null | undefined)?.settings;
	const diagnostics = (settings as { diagnostics?: unknown } | null | undefined)
		?.diagnostics;
	return (
		(diagnostics as { enabled?: unknown } | null | undefined)?.enabled === true
	);
}

/** The servers with diagnostics on, after one of them has answered. */
export function withDiagnostics(
	current: ReadonlySet<string>,
	profileId: string,
	enabled: boolean,
): ReadonlySet<string> {
	if (current.has(profileId) === enabled) return current;
	const next = new Set(current);
	if (enabled) next.add(profileId);
	else next.delete(profileId);
	return next;
}
