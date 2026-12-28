import { randomUUID } from 'node:crypto';
import type {
	TerminalPanel,
	WorkspaceTerminalRecording,
} from '../workspace.js';
import type { WorkspaceOperationRegistry } from '../workspaceProtocol.js';
import type { RecordingService } from './service.js';

export function bindWorkspaceRecordings(
	recorder: RecordingService,
	operations: WorkspaceOperationRegistry,
): () => void {
	const { workspace } = operations;
	let closed = false;
	let previous = workspace.state;
	const publish = (
		panel: TerminalPanel,
		recording: WorkspaceTerminalRecording,
	): void => {
		if (
			panel.recording?.status === recording.status &&
			panel.recording.recordingId === recording.recordingId
		)
			return;
		operations.applyHostCommand(`recording:${randomUUID()}`, {
			type: 'terminal.setRecording',
			panelId: panel.id,
			recording,
		});
	};
	const unsubscribeLifecycle = recorder.subscribeLifecycle((state) => {
		const { recordingId, sessionId, status } = state;
		if (recordingId === null) return;
		const snapshot = workspace.state;
		const session = snapshot.terminalSessions[sessionId];
		if (session === undefined) return;
		const project = snapshot.projects[session.projectId];
		for (const panelId of project?.panelIds ?? []) {
			const panel = snapshot.panels[panelId];
			if (panel?.type === 'terminal' && panel.sessionId === sessionId)
				publish(panel, { recordingId, status });
		}
	});
	const unsubscribeWorkspace = workspace.subscribe((event, change) => {
		const oldPanels = previous.panels;
		previous = workspace.state;
		if (event.type === 'terminal.setRecording') return;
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
			// The panel commit has to publish before any derived recording commit.
			queueMicrotask(() => {
				if (closed) return;
				const snapshot = workspace.state;
				const panel = snapshot.panels[changed.id];
				if (panel?.type !== 'terminal' || panel.sessionId !== changed.sessionId)
					return;
				try {
					const { recordingId, status } = recorder.getState(panel.sessionId);
					if (recordingId === null) return;
					if (status === 'recording' && metadataChanged) {
						const projectColor = snapshot.projects[panel.projectId]?.color;
						const color =
							panel.inheritsProjectColor === true
								? projectColor
								: (panel.color ?? projectColor);
						recorder.updateSessionMetadata(panel.sessionId, {
							...(panel.title === undefined ? {} : { title: panel.title }),
							note: panel.note ?? '',
							emoji: panel.emoji ?? '',
							...(color === undefined ? {} : { color }),
						});
					}
					// A metadata write may have failed and published a newer state.
					const latest = recorder.getState(panel.sessionId);
					const current = workspace.state.panels[panel.id];
					if (latest.recordingId !== null && current?.type === 'terminal')
						publish(current, {
							recordingId: latest.recordingId,
							status: latest.status,
						});
				} catch {
					// Recording metadata and state cannot hold up workspace commits.
				}
			});
		}
	});
	// The recorder has already reconciled unfinished casts on server startup.
	for (const panel of Object.values(workspace.state.panels)) {
		if (
			panel.type === 'terminal' &&
			panel.recording !== undefined &&
			panel.recording.status !== 'idle'
		) {
			const status = recorder.getState(panel.sessionId).status;
			publish(panel, { recordingId: panel.recording.recordingId, status });
		}
	}
	return () => {
		closed = true;
		unsubscribeLifecycle();
		unsubscribeWorkspace();
	};
}
