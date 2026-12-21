/** How far a window's own server connection got, as its renderer names it.
 * The set is closed: main records a fixed event per value and nothing else
 * the renderer supplies (ADR-0227). */
export const CONNECTION_MILESTONES = [
	'transport-opened',
	'handshake-done',
	'workspace-ready',
	'attempt-failed',
] as const;
export type ConnectionMilestone = (typeof CONNECTION_MILESTONES)[number];

export const REPORT_CONNECTION_MILESTONE =
	'server-ui-host:report-connection-milestone';

export function isConnectionMilestone(
	value: unknown,
): value is ConnectionMilestone {
	return (CONNECTION_MILESTONES as readonly unknown[]).includes(value);
}
