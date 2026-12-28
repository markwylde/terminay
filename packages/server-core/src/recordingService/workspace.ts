import type { WorkspaceOperationRegistry } from '../workspaceProtocol.js';
import type { RecordingService } from './service.js';

export function bindWorkspaceRecordings(
	recorder: RecordingService,
	operations: WorkspaceOperationRegistry,
): () => void {
	const { workspace } = operations;
	let closed = false;
	let previous = workspace.state;
	workspace.setRecordingStateReader((sessionId) => recorder.getWorkspaceState(sessionId));
	const staleSessions = new Set<string>();
	for (const panel of Object.values(previous.panels))
		if (panel.type === 'terminal' && panel.recording && panel.recording.status !== 'idle')
			staleSessions.add(panel.sessionId);
	const unsubscribeLifecycle = recorder.subscribeLifecycle(operations.publishRecordingState);
	for (const sessionId of Object.keys(previous.terminalSessions)) {
		const state = recorder.getState(sessionId);
		if (state.status !== 'idle' || staleSessions.has(sessionId))
			operations.publishRecordingState(state);
	}
	previous = workspace.state;
	const unsubscribeWorkspace = workspace.subscribe((event, change) => {
		const oldPanels = previous.panels;
		previous = workspace.state;
		if (event.type === 'terminal.recording') return;
		for (const changed of Object.values(change.changed.panels ?? {})) {
			if (changed.type !== 'terminal') continue;
			const oldPanel = oldPanels[changed.id];
			const metadataChanged =
				oldPanel?.type !== 'terminal' ||
				oldPanel.projectId !== changed.projectId ||
				oldPanel.title !== changed.title ||
				oldPanel.note !== changed.note ||
				oldPanel.emoji !== changed.emoji ||
				oldPanel.color !== changed.color ||
				oldPanel.inheritsProjectColor !== changed.inheritsProjectColor;
			if (!metadataChanged) continue;
			// A metadata failure can publish a new recording state. Let the panel
			// change publish first.
			queueMicrotask(() => {
				if (closed) return;
				const snapshot = workspace.state;
				const panel = snapshot.panels[changed.id];
				if (panel?.type !== 'terminal' || panel.sessionId !== changed.sessionId)
					return;
				try {
					const scope = recorder.getSessionScope(panel.sessionId);
					const moved = scope !== undefined && scope.projectId !== panel.projectId;
					if (recorder.getState(panel.sessionId).status !== 'recording') {
						if (moved)
							recorder.updateSessionMetadata(panel.sessionId, { projectId: panel.projectId });
						return;
					}
					const projectColor = snapshot.projects[panel.projectId]?.color;
					const color =
						panel.inheritsProjectColor === true
							? projectColor
							: (panel.color ?? projectColor);
					recorder.updateSessionMetadata(panel.sessionId, {
						...(moved ? { projectId: panel.projectId } : {}),
						...(panel.title === undefined ? {} : { title: panel.title }),
						note: panel.note ?? '',
						emoji: panel.emoji ?? '',
						...(color === undefined ? {} : { color }),
					});
				} catch {
					// Recording metadata and state cannot hold up workspace commits.
				}
			});
		}
	});
	return () => {
		closed = true;
		workspace.setRecordingStateReader(undefined);
		unsubscribeLifecycle();
		unsubscribeWorkspace();
	};
}
