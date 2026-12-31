import type { ServerWorkspaceSnapshot } from '../shared/serverWorkspaceReconciliation';

export type ShellLaunchSelection = Readonly<{
	serverId: string;
	viewId: string;
	projectId: string;
}>;

/** The active project is a presentation hint. The current server projection
 * must still show it as an ordinary project in the originating view. */
export function settingsShellLaunchProject(
	snapshot: ServerWorkspaceSnapshot | null,
	selection: ShellLaunchSelection | undefined,
) {
	if (!snapshot || !selection || snapshot.serverId !== selection.serverId)
		return undefined;
	const project = snapshot.projects[selection.projectId];
	return project?.viewId === selection.viewId && project.kind === undefined
		? project
		: undefined;
}
