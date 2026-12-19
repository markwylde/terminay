/**
 * A workflow's progress in one small card, opening to its steps: in a bot's
 * message and on the bot's Workflows page (bot-workflows). It only shows the
 * workflow. Every piece of workflow text is a text node.
 */

import type { SessionWorkflow } from '@terminay/client-core';
import { Status } from '@terminay/design-system';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
	createContext,
	type ReactNode,
	useContext,
	useEffect,
	useId,
	useState,
} from 'react';
import { WorkflowsContext } from './useServerWorkflows';
import { WorkflowStripNow, WorkflowStripSummary } from './WorkflowDrawer';
import { useNow } from './WorkflowPanel';
import { WorkflowPullRequest } from './WorkflowPullRequest';
import { WorkflowStepMarker } from './workflowIcons';
import { workflowEntryLabel } from './workflowOwnership';
import { isActive, isFinished, statusLabel, stepTime } from './workflowPanelModel';
import { namedPullRequest, type PullRequestFacts } from './workflowPullRequestModel';
import { workflowViewStatus } from './workflowStatus';
import { TERMINAL_CLOSED } from './workflowsHomeModel';
import './WorkflowPanel.css';
import './WorkflowEmbed.css';

/** The server whose workflows the messages below name. */
export const MessageWorkflowServerContext = createContext<string | undefined>(
	undefined,
);
/** The pull requests the window's folders have, for their state and checks. */
export const PullRequestFactsContext = createContext<PullRequestFacts>(
	new Map(),
);

/**
 * A workflow by its id, whoever owns it, following its changes: from the
 * server's list, else asked for, as an old one is not listed. Undefined while
 * it is being read, null when it cannot be shown.
 */
function useWorkflowById(id: string): SessionWorkflow | null | undefined {
	const serverId = useContext(MessageWorkflowServerContext);
	const servers = useContext(WorkflowsContext);
	const server = serverId === undefined ? undefined : servers.get(serverId);
	const all = server?.all;
	const client = server?.client;
	const listed = all?.find((view) => view.id === id);
	const [read, setRead] = useState<
		Readonly<{ id: string; view: SessionWorkflow | null }>
	>();
	const wanted = listed === undefined && id !== '';
	// A new list means a workflow changed, which may be this one.
	useEffect(() => {
		if (!wanted || client === undefined) return;
		let current = true;
		client.get(id).then(
			(view) => {
				if (current) setRead({ id, view: view ?? null });
			},
			// Not an answer about the workflow: what was shown stays.
			() => {},
		);
		return () => {
			current = false;
		};
	}, [wanted, client, id, all]);
	if (id === '') return null;
	return listed ?? (read?.id === id ? read.view : undefined);
}

/** The workflow a message's tag names. */
export function MessageWorkflow({ id }: Readonly<{ id: string }>) {
	const view = useWorkflowById(id);
	if (view === undefined)
		return (
			<div
				className="workflow-embed workflow-embed--waiting"
				aria-busy="true"
				data-workflow-embed="loading"
			>
				<span className="workflow-visually-hidden">Loading workflow</span>
			</div>
		);
	if (view === null || view.state !== 'attached')
		return (
			<p className="workflow-embed-missing" data-workflow-embed="missing">
				This workflow is not available.
			</p>
		);
	return <WorkflowEmbed view={view} />;
}

export function WorkflowEmbed({
	view,
	status = false,
	actions,
}: Readonly<{
	view: SessionWorkflow;
	/** Say its state in words beside the title. */
	status?: boolean;
	actions?: ReactNode;
}>) {
	const [open, setOpen] = useState(false);
	const stepsId = `workflow-embed-${useId()}`;
	const facts = useContext(PullRequestFactsContext);
	const label = workflowEntryLabel(view);
	if (view.state !== 'attached')
		return (
			<div className="workflow-embed" data-workflow-embed={view.id}>
				<div className="workflow-embed__head">
					<span className="workflow-embed__title">{label}</span>
					{actions}
				</div>
			</div>
		);
	const { workflow } = view;
	const pullRequest = namedPullRequest(workflow.pullRequestUrl, facts);
	const Chevron = open ? ChevronUp : ChevronDown;
	const closed = view.endedAt !== null && !isFinished(workflow);
	return (
		<div
			className="workflow-embed"
			data-workflow-embed={view.id}
			data-workflow-embed-status={workflowViewStatus(view)}
		>
			<div className="workflow-embed__face">
				<div className="workflow-embed__head">
					<button
						type="button"
						className="workflow-embed__toggle"
						aria-expanded={open}
						aria-controls={open ? stepsId : undefined}
						onClick={() => setOpen(!open)}
					>
						<span className="workflow-embed__title">{label}</span>
						{status ? <Status status={workflowViewStatus(view)} /> : null}
						<Chevron size={14} aria-hidden="true" />
					</button>
					{actions}
				</div>
				{pullRequest === undefined ? null : (
					<WorkflowPullRequest pullRequest={pullRequest} />
				)}
				<div className="workflow-embed__map">
					<WorkflowStripSummary view={view} words={false} />
				</div>
				{closed ? (
					<span className="workflow-strip-now">{TERMINAL_CLOSED}</span>
				) : (
					<WorkflowStripNow workflow={workflow} />
				)}
			</div>
			{open ? <EmbedSteps id={stepsId} view={view} /> : null}
		</div>
	);
}

function EmbedSteps({
	id,
	view,
}: Readonly<{
	id: string;
	view: Extract<SessionWorkflow, { state: 'attached' }>;
}>) {
	const clock = useNow(view.workflow);
	const now = view.endedAt ?? clock;
	return (
		<ol id={id} className="workflow-steps workflow-embed__steps">
			{view.workflow.steps.map((step) => {
				const time = stepTime(step, now);
				return (
					<li
						key={step.id}
						className={`workflow-step${isActive(step.status) ? ' workflow-step--active' : ''}${step.status === 'skipped' ? ' workflow-step--skipped' : ''}`}
						data-status={step.status}
					>
						<WorkflowStepMarker step={step} labelled={false} />
						<div className="workflow-step-body">
							<span className="workflow-step-title">
								{step.title}
								<span className="workflow-visually-hidden">
									{`, ${statusLabel(step.status)}`}
								</span>
							</span>
							{step.note === '' ? null : (
								<span className="workflow-step-note workflow-text">
									{step.note}
								</span>
							)}
						</div>
						{time === undefined ? null : (
							<span className="workflow-step-time">{time}</span>
						)}
					</li>
				);
			})}
		</ol>
	);
}
