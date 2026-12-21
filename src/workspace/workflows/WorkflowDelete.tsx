/**
 * Deleting a workflow from Home's Workflows section, the same from a card, a
 * row, a column and the narrow page: More, Delete…, a question, then the
 * server. The row leaves when the server's list says so.
 */

import { Banner, MenuButton, useConfirm } from '@terminay/design-system';
import {
	createContext,
	type ReactElement,
	type ReactNode,
	useCallback,
	useContext,
	useMemo,
	useState,
} from 'react';
import { workflowRowLabel, type WorkflowsHomeRow } from './workflowsHomeModel';

type WorkflowDelete = Readonly<{
	ask: (row: WorkflowsHomeRow) => void;
	/** The last delete that failed, until another is confirmed. */
	failure?: Readonly<{ key: string; words: string }>;
}>;

const WorkflowDeleteContext = createContext<WorkflowDelete | undefined>(undefined);

/** What the question says is lost, and what goes on. */
export function deleteWorkflowBody(row: WorkflowsHomeRow): string {
	if (row.view.state !== 'attached')
		return 'It could not be restored, so nothing in it can be read. This cannot be undone.';
	const lost = 'Its steps and notes are deleted. This cannot be undone.';
	return row.view.unfinished && row.view.endedAt === null
		? `${lost} An agent working through it is not stopped.`
		: lost;
}

export function WorkflowDeleteProvider(
	props: Readonly<{
		onDelete: (row: WorkflowsHomeRow) => Promise<void>;
		children: ReactNode;
	}>,
): ReactElement {
	const { onDelete } = props;
	const confirm = useConfirm();
	const [failure, setFailure] = useState<WorkflowDelete['failure']>();
	const ask = useCallback(
		async (row: WorkflowsHomeRow) => {
			const label = workflowRowLabel(row);
			const sure = await confirm({
				title: `Delete “${label}”?`,
				body: deleteWorkflowBody(row),
				verb: 'Delete',
				danger: true,
			});
			if (!sure) return;
			setFailure(undefined);
			try {
				await onDelete(row);
			} catch {
				setFailure({ key: row.key, words: `“${label}” could not be deleted.` });
			}
		},
		[confirm, onDelete],
	);
	const value = useMemo(
		() => ({
			ask: (row: WorkflowsHomeRow) => void ask(row),
			failure,
		}),
		[ask, failure],
	);
	return <WorkflowDeleteContext value={value}>{props.children}</WorkflowDeleteContext>;
}

/** A workflow's More menu. */
export function WorkflowMore({
	row,
}: Readonly<{ row: WorkflowsHomeRow }>): ReactElement | null {
	const deletion = useContext(WorkflowDeleteContext);
	if (deletion === undefined) return null;
	return (
		<MenuButton
			icon="more"
			label={`More for ${workflowRowLabel(row)}`}
			data={{ 'data-workflows-home-more': row.view.id }}
			items={[
				{
					id: 'delete',
					label: 'Delete…',
					danger: true,
					onSelect: () => deletion.ask(row),
					data: { 'data-workflows-home-delete': row.view.id },
				},
			]}
		/>
	);
}

/** That the last delete failed, on any page that shows the workflow it was for,
 * while that workflow is still there. */
export function WorkflowDeleteFailure({
	rows,
}: Readonly<{ rows: readonly WorkflowsHomeRow[] }>): ReactElement | null {
	const failure = useContext(WorkflowDeleteContext)?.failure;
	return failure === undefined || !rows.some((row) => row.key === failure.key) ? null : (
		<Banner role="alert" title={failure.words} />
	);
}
