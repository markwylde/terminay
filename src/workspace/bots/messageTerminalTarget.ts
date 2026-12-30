import type { MessageTerminalReference } from '@terminay/protocol';
import type { ServerWorkspaceSnapshot } from '../../shared/serverWorkspaceReconciliation';

/** Find the same terminal instance in the reader's projection on the message's server. */
export function resolveMessageTerminal(
	snapshot: ServerWorkspaceSnapshot | null | undefined,
	serverId: string,
	reference: MessageTerminalReference,
) {
	if (snapshot?.serverId !== serverId) return undefined;
	const session = snapshot.terminalSessions[reference.sessionId];
	if (
		session?.serverId !== serverId ||
		session.createdAt !== reference.createdAt
	)
		return undefined;
	const project = snapshot.projects[session.projectId];
	if (project?.serverId !== serverId) return undefined;
	for (const id of project.panelIds) {
		const panel = snapshot.panels[id];
		if (
			panel?.type === 'terminal' &&
			panel.sessionId === reference.sessionId &&
			panel.projectId === project.id
		)
			return { project, panel };
	}
	return undefined;
}
