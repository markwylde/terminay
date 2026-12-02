import { Choice, Confirm, Dark } from '@terminay/design-system';
import { useEffect, useState } from 'react';
import type { FolderPanelsAnswer } from '../../workspace/folderDeleteFlow';

/** How many of a folder's terminals have a non-shell process running. */
export type RunningTerminals = {
	count: number;
	/** True when the server could not say for every terminal. */
	limited: boolean;
};

export type FolderDeleteDialogProps = {
	folderName: string;
	/** The worktree deleting removes from disk, for a linked folder. */
	worktree?: { path: string; warning: string };
	panelCount: number;
	running: RunningTerminals;
	onAnswer: (answer: FolderPanelsAnswer) => void;
};

/**
 * The one question a folder or worktree delete asks: what becomes of its
 * panels, and whether to go ahead at all. Nothing has been deleted when this is
 * shown, and nothing is asked after Delete. Cancel, Escape, and a click outside
 * all leave everything as it is. It is the shared confirmation, so focus starts
 * on Cancel and Enter never deletes a worktree from disk.
 */
export function FolderDeleteDialog({
	folderName,
	worktree,
	panelCount,
	running,
	onAnswer,
}: FolderDeleteDialogProps) {
	const [outcome, setOutcome] = useState<'move' | 'close'>('move');
	const them = panelCount === 1 ? 'it' : 'them';

	// Escape cancels wherever focus went, as a click outside does. Inside the
	// dialog, or in its choice's menu, the key is handled there first.
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.defaultPrevented) return;
			event.preventDefault();
			onAnswer('cancel');
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [onAnswer]);

	return (
		<Dark>
			<Confirm
				open
				title={`Delete ${folderName}?`}
				body={
					worktree === undefined ? undefined : (
						<>
							<span className="folder-delete-dialog__path">{worktree.path}</span>{' '}
							<span data-folder-delete-warning="">{worktree.warning}</span>
						</>
					)
				}
				verb="Delete"
				data={{ 'data-folder-delete-dialog': '' }}
				onAnswer={(yes) => onAnswer(yes ? outcome : 'cancel')}
			>
				{panelCount === 0 ? undefined : (
					<Choice
						label={panelCount === 1 ? 'Its panel' : `Its ${panelCount} panels`}
						value={outcome}
						options={[
							{
								value: 'move',
								label: 'Move to General',
								detail: 'Terminals keep running.',
							},
							{
								value: 'close',
								label: `Close ${them}`,
								detail: `Stops anything running in ${them}.`,
							},
						]}
						onChange={(next) => setOutcome(next === 'close' ? 'close' : 'move')}
						help={
							outcome === 'close' && (running.count > 0 || running.limited) ? (
								<RunningNote running={running} />
							) : undefined
						}
						data={{ 'data-folder-delete-panels': outcome }}
					/>
				)}
			</Confirm>
		</Dark>
	);
}

export function RunningNote({ running }: { running: RunningTerminals }) {
	if (running.count > 0)
		return (
			<span
				className="folder-delete-dialog__hint--warning"
				data-folder-delete-running={running.count}
			>
				{running.count === 1
					? '1 terminal has a process running. Closing stops it.'
					: `${running.count} terminals have a process running. Closing stops them.`}
			</span>
		);
	if (running.limited)
		return (
			<span className="folder-delete-dialog__hint--warning">
				Terminay could not check whether these terminals are busy. Closing stops
				anything running.
			</span>
		);
	return null;
}
