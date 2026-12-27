/**
 * Which server a per-server surface is showing.
 *
 * Settings, Macros, Recordings, Shell profiles, and Extensions each belong to
 * one server. This is the rule for picking it: the active tab's server unless
 * a person has chosen otherwise, and never a server that cannot answer.
 */

import type { WorkspaceConnection } from './connectionRegistry.ts';

/** Only a ready connection can answer a feature query. An unreachable or
 * incompatible server is shown, but nothing is asked of it. */
export function selectableConnections(
	connections: readonly WorkspaceConnection[],
): readonly WorkspaceConnection[] {
	return connections.filter((connection) => connection.context !== undefined);
}

export function resolveSelectedServer(
	connections: readonly WorkspaceConnection[],
	requested: string | undefined,
	fallback: string | undefined,
): WorkspaceConnection | undefined {
	const usable = selectableConnections(connections);
	return (
		usable.find((connection) => connection.serverId === requested) ??
		usable.find((connection) => connection.serverId === fallback) ??
		usable[0]
	);
}

/**
 * The connection Settings shows: the one chosen in its rail, else the one it
 * was showing while that is attached but out of reach, else the selection. A
 * dropped connection never moves Settings, and what is being edited, to
 * another server.
 */
export function resolveSettingsConnection(
	connections: readonly WorkspaceConnection[],
	chosenProfileId: string | undefined,
	shownProfileId: string | undefined,
	selected: WorkspaceConnection | undefined,
): WorkspaceConnection | undefined {
	const attached = (profileId: string | undefined) =>
		connections.find((connection) => connection.profileId === profileId);
	const shown = attached(shownProfileId);
	return (
		attached(chosenProfileId) ??
		(shown !== undefined && shown.context === undefined ? shown : selected)
	);
}
