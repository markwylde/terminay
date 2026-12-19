/**
 * A terminal's workflows when it has more than one, at the top of its panel
 * or drawer (ADR-0221). Choosing one opens it below; the rest stay here with
 * their progress and state, so one that needs the user is still seen.
 */

import type { SessionWorkflow } from '@terminay/client-core';
import { STATUSES } from '@terminay/design-system';
import { useState } from 'react';
import { openWorkflow, workflowEntryLabel } from './workflowOwnership';
import { workflowViewStatus } from './workflowStatus';
import { WorkflowDial } from './WorkflowTabBadge';
import { tabSummary } from './workflowPanelModel';

export interface WorkflowSwitcherProps {
	/** Every workflow of the terminal, oldest first. */
	readonly workflows?: readonly SessionWorkflow[];
	readonly onChoose?: (id: string) => void;
}

/** Chosen workflows by terminal, kept while the window is open. */
const choices = new Map<string, string>();

/** The workflow a terminal's panel opens, and how the user changes it. */
export function useOpenWorkflow(
	sessionId: string,
	views: readonly SessionWorkflow[],
): {
	readonly view: SessionWorkflow | undefined;
	readonly choose: (id: string) => void;
} {
	const [, redraw] = useState(0);
	return {
		view: openWorkflow(views, choices.get(sessionId)),
		choose: (id) => {
			choices.set(sessionId, id);
			redraw((count) => count + 1);
		},
	};
}

export function WorkflowSwitcher({
	open,
	workflows,
	onChoose,
}: WorkflowSwitcherProps & { readonly open: SessionWorkflow }) {
	if (workflows === undefined || workflows.length < 2) return null;
	return (
		<ul className="workflow-switcher" aria-label="Workflows on this terminal">
			{workflows.map((view) => {
				const summary = tabSummary(view);
				const state = STATUSES[workflowViewStatus(view)];
				const label = workflowEntryLabel(view);
				const count =
					view.state === 'attached' && summary !== undefined
						? `${summary.done}/${summary.total}`
						: undefined;
				return (
					<li key={view.id}>
						<button
							type="button"
							className="workflow-switcher__entry"
							aria-current={view.id === open.id ? 'true' : undefined}
							aria-label={[
								label,
								...(summary === undefined || count === undefined
									? []
									: [`${summary.done} of ${summary.total} done`]),
								state,
							].join(', ')}
							title={label}
							data-workflow-entry={view.id}
							data-workflow-entry-state={workflowViewStatus(view)}
							onClick={() => onChoose?.(view.id)}
						>
							{summary === undefined ? null : <WorkflowDial summary={summary} />}
							<span className="workflow-switcher__label">{label}</span>
							<span className="workflow-switcher__state">{state}</span>
							{count === undefined ? null : (
								<span className="workflow-switcher__count">{count}</span>
							)}
						</button>
					</li>
				);
			})}
		</ul>
	);
}
