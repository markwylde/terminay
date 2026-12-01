import { Button, Choice, Dark } from '@terminay/design-system';
import { useEffect, useId, useRef, useState } from 'react';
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
 * all leave everything as it is.
 */
export function FolderDeleteDialog({
	folderName,
	worktree,
	panelCount,
	running,
	onAnswer,
}: FolderDeleteDialogProps) {
	const titleId = useId();
	const cancelRef = useRef<HTMLButtonElement | null>(null);
	const pointerStartedOnBackdropRef = useRef(false);
	const [outcome, setOutcome] = useState<'move' | 'close'>('move');
	const title = worktree === undefined ? 'Delete folder' : 'Delete worktree';
	const panels = panelCount === 1 ? '1 panel' : `${panelCount} panels`;
	const them = panelCount === 1 ? 'it' : 'them';

	useEffect(() => {
		// Cancel takes focus, so Enter never deletes a worktree from disk.
		cancelRef.current?.focus();
		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			onAnswer('cancel');
		};
		window.addEventListener('keydown', onKeyDown);
		return () => window.removeEventListener('keydown', onKeyDown);
	}, [onAnswer]);

	return (
		<Dark>
			<div
				className="folder-delete-dialog-backdrop"
				onMouseDown={(event) => {
					pointerStartedOnBackdropRef.current =
						event.target === event.currentTarget;
				}}
				onMouseUp={(event) => {
					const shouldCancel =
						pointerStartedOnBackdropRef.current &&
						event.target === event.currentTarget;
					pointerStartedOnBackdropRef.current = false;
					if (shouldCancel) onAnswer('cancel');
				}}
			>
				<div
					className="folder-delete-dialog tds-alone"
					role="dialog"
					aria-modal="true"
					aria-labelledby={titleId}
				>
					<h2 id={titleId} className="folder-delete-dialog__title">
						{title}
					</h2>
					<div className="folder-delete-dialog__body">
						<div className="folder-delete-dialog__subject">
							<p className="folder-delete-dialog__text">
								Delete <strong>{folderName}</strong>?
							</p>
							{worktree === undefined ? null : (
								<p className="folder-delete-dialog__path">{worktree.path}</p>
							)}
						</div>
						{worktree === undefined ? null : (
							<p
								className="folder-delete-dialog__warning"
								data-folder-delete-warning=""
							>
								{worktree.warning}
							</p>
						)}
						{panelCount === 0 ? null : (
							<div className="folder-delete-dialog__panels">
								<p className="folder-delete-dialog__text">
									It still holds {panels}. What should happen to {them}?
								</p>
								<Choice
									label={panelCount === 1 ? 'Its panel' : 'Its panels'}
									value={outcome}
									options={[
										{
											value: 'move',
											label: 'Move to General',
											detail: 'Every terminal keeps running.',
										},
										{
											value: 'close',
											label: `Close ${them}`,
											detail: 'Stops anything running in a terminal.',
										},
									]}
									onChange={(next) =>
										setOutcome(next === 'close' ? 'close' : 'move')
									}
									help={
										outcome === 'move' ? (
											'Every terminal keeps running.'
										) : running.count > 0 || running.limited ? (
											<RunningNote running={running} />
										) : undefined
									}
									data={{ 'data-folder-delete-panels': outcome }}
								/>
							</div>
						)}
					</div>
					<div className="folder-delete-dialog__actions">
						<Button kind="danger-filled" onClick={() => onAnswer(outcome)}>
							Delete
						</Button>
						<Button ref={cancelRef} onClick={() => onAnswer('cancel')}>
							Cancel
						</Button>
					</div>
				</div>
			</div>
		</Dark>
	);
}

export function RunningNote({ running }: { running: RunningTerminals }) {
	if (running.count > 0)
		return (
			<span
				className="folder-delete-dialog__hint folder-delete-dialog__hint--warning"
				data-folder-delete-running={running.count}
			>
				{running.count === 1
					? '1 terminal has a process running. Closing stops it.'
					: `${running.count} terminals have a process running. Closing stops them.`}
			</span>
		);
	if (running.limited)
		return (
			<span className="folder-delete-dialog__hint folder-delete-dialog__hint--warning">
				Terminay could not check whether these terminals are busy. Closing stops
				anything running.
			</span>
		);
	return null;
}
