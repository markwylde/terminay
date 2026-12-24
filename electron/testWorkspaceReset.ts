import type { ServerCoreComposition } from '../packages/server-core/src/composition';
import type { CommandHandler, CommandRequest } from '../packages/server-core/src/types';
import {
	isAutomationSpace,
	type WorkspaceCommand,
} from '../packages/server-core/src/workspace';
import { WORKSPACE_OPERATIONS } from '../packages/server-core/src/workspaceProtocol';

/**
 * E2E-only: put the embedded server's workspace back to what a first launch
 * shows, so one running app can serve test after test. Projects are closed by
 * the same command a window sends, so terminals end and Git, file and language
 * services let go of each project exactly as they do for a user.
 */
export interface TestWorkspaceReset {
	/** Resolves with nothing, or with why this app cannot be used again. */
	(): Promise<string | undefined>;
}

/** Install only under TERMINAY_TEST, once the first workspace is ready. */
export function installTestWorkspaceReset(host: {
	readonly composition: Pick<
		ServerCoreComposition,
		'bots' | 'notifications' | 'terminal' | 'workspace' | 'workspaceOperations'
	>;
	/** Put the settings back; resolves with why they could not be. */
	readonly resetSettings: () => Promise<string | undefined>;
	/** Put the macros, automations and workflow templates back. */
	readonly resetLibraries: () => Promise<void>;
	/** Create the terminal the first project starts with. */
	readonly createFirstTerminal: (projectId: string, root: string) => Promise<unknown>;
}): TestWorkspaceReset {
	const { composition } = host;
	const { workspace } = composition;
	const commands = composition.workspaceOperations?.operations.commands;
	const command =
		commands instanceof Map
			? commands.get(WORKSPACE_OPERATIONS.command)
			: (commands as Readonly<Record<string, CommandHandler>> | undefined)?.[
					WORKSPACE_OPERATIONS.command
				];
	const first = workspace?.state.projects.default;
	let sequence = 0;
	const send = async (payload: WorkspaceCommand): Promise<void> => {
		sequence += 1;
		await command?.({
			envelope: {
				commandId: `test:workspace-reset:${sequence}`,
				payload: { command: payload },
			},
			context: {},
		} as unknown as CommandRequest);
	};
	return async () => {
		if (workspace === undefined || command === undefined || first === undefined)
			return 'the workspace it started with cannot be recreated';
		// A bot goes as it does for a user: its sessions, messages, memories,
		// triggers and container go with it.
		const bots = composition.bots;
		for (const bot of bots?.bots.list() ?? []) {
			const { warning } = (await bots?.remove(bot.id, true, true)) ?? {};
			if (warning) return 'a bot left its container behind';
		}
		for (const project of Object.values(workspace.state.projects)) {
			if (isAutomationSpace(project)) return 'an automation space was opened';
			await send({ type: 'project.close', projectId: project.id });
		}
		for (const viewId of workspace.state.viewOrder.slice(1))
			await send({ type: 'view.close', viewId });
		workspace.clearRecentProjectFoldersForTest();
		// Before the first terminal, whose shell and size they decide.
		const settings = await host.resetSettings();
		if (settings !== undefined) return settings;
		await host.resetLibraries();
		const viewId = workspace.state.viewOrder[0];
		if (viewId === undefined) return 'the workspace has no view';
		await send({
			type: 'project.create',
			projectId: first.id,
			viewId,
			root: first.root,
			rootOrigin: 'server-default',
			name: first.name,
		});
		await host.createFirstTerminal(first.id, first.root);
		const running = composition.terminal
			.listSessions()
			.filter((session) => session.status === 'running').length;
		if (running !== 1) return `${running} terminals are running, not one`;
		const notices = Object.keys(
			composition.notifications?.snapshot().notifications ?? {},
		).length;
		return notices > 0 ? 'notifications outlived their terminals' : undefined;
	};
}
