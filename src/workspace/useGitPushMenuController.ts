import { useCallback, useMemo, useState } from 'react';
import type { GitWorktreeStatus, QuickPushAction } from '../types/terminay';
import type { FolderMenuOrigin } from './useFolderMenuController';

export type GitPushMenuTarget = {
	branch: string | null;
	cwd: string;
	defaultBranch?: string | null;
	worktreePath?: string;
};

type Options = {
	defaultBranch: string | null | undefined;
	isAgentEnabled: boolean;
	onDisabled: () => void;
	onLaunchAgent: (action: QuickPushAction, target: GitPushMenuTarget) => void;
};

export function useGitPushMenuController({
	defaultBranch,
	isAgentEnabled,
	onDisabled,
	onLaunchAgent,
}: Options) {
	const [gitPushMenuPosition, setGitPushMenuPosition] = useState<{
		target: GitPushMenuTarget;
		x: number;
		y: number;
		/** The ⋯ button the folder menu was opened from, which this menu joins too. */
		button?: HTMLElement | null;
	} | null>(null);
	const closeGitPushMenu = useCallback(() => setGitPushMenuPosition(null), []);
	const handleOpenWorktreePushMenu = useCallback(
		(worktree: GitWorktreeStatus, origin: FolderMenuOrigin) => {
			setGitPushMenuPosition((current) =>
				current?.target.worktreePath === worktree.path
					? null
					: {
							x: origin.at.x,
							y: origin.at.y,
							button: origin.button,
							target: {
								branch: worktree.branch,
								cwd: worktree.path,
								defaultBranch: defaultBranch ?? 'main',
								worktreePath: worktree.path,
							},
						},
			);
		},
		[defaultBranch],
	);
	const launchGitPushAgent = useCallback(
		(action: QuickPushAction, target: GitPushMenuTarget) => {
			closeGitPushMenu();
			if (!isAgentEnabled) {
				onDisabled();
				return;
			}
			onLaunchAgent(action, target);
		},
		[closeGitPushMenu, isAgentEnabled, onDisabled, onLaunchAgent],
	);
	// Joined to the ⋯ button the folder menu came from; one ref per button so
	// the popup does not measure afresh every render.
	const button = gitPushMenuPosition?.button ?? null;
	const gitPushMenuAnchor = useMemo(
		() => (button === null ? undefined : { current: button }),
		[button],
	);
	return {
		gitPushMenuAnchor,
		closeGitPushMenu,
		gitPushMenuPosition,
		handleOpenWorktreePushMenu,
		launchGitPushAgent,
	};
}
