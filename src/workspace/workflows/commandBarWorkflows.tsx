/**
 * Workflows in the Command Bar (ADR-0097): the templates of the server that
 * owns the active terminal, and Resume for each of its unfinished workflows.
 * Launching adds a workflow and never asks (ADR-0221). Only that server is
 * ever addressed.
 */

import {
	type SessionWorkflow,
	type WorkflowTarget,
	type WorkflowTemplate,
	type WorkflowTemplateState,
} from '@terminay/client-core';
import { ListChecks, RotateCcw } from 'lucide-react';
import { useMemo } from 'react';
import type { CommandBarItem } from '../CommandBar';
import type { ServerWorkflows } from './useServerWorkflows';
import { workflowHeading } from './workflowPanelModel';

export const WORKFLOW_COMMAND_GROUP = 'Workflows';
export const WORKFLOW_GROUP_KEY_PREFIX = 'workflow-category:';
export const WORKFLOW_RESUME_GROUP_KEY = 'workflow-resume';

/** The Command Bar group of a template: its category in category order, or "Workflows" last. */
export function workflowCommandGroup(
	category: string,
	categories: readonly string[],
): Pick<CommandBarItem, 'group' | 'groupKey' | 'groupOrder'> {
	const position = categories.indexOf(category);
	return position === -1
		? { group: WORKFLOW_COMMAND_GROUP, groupKey: WORKFLOW_COMMAND_GROUP, groupOrder: categories.length }
		: { group: category, groupKey: `${WORKFLOW_GROUP_KEY_PREFIX}${category}`, groupOrder: position };
}

/** Templates in category order, keeping saved order within a category. */
function orderTemplates(state: WorkflowTemplateState): WorkflowTemplate[] {
	const rank = (template: WorkflowTemplate) => {
		const position = state.categories.indexOf(template.category);
		return position === -1 ? state.categories.length : position;
	};
	return state.templates
		.map((template, index) => ({ template, index }))
		.sort((left, right) => rank(left.template) - rank(right.template) || left.index - right.index)
		.map(({ template }) => template);
}

export function workflowCommandItems({
	templates,
	views,
	onLaunch,
	onResume,
}: Readonly<{
	templates: WorkflowTemplateState | undefined;
	/** The terminal's workflows, oldest first. */
	views: readonly SessionWorkflow[];
	onLaunch: (template: WorkflowTemplate) => void;
	onResume: (workflowId: string) => void;
}>): CommandBarItem[] {
	const items: CommandBarItem[] = [];
	for (const view of [...views].reverse()) {
		if (view.state !== 'attached' || !view.unfinished) continue;
		items.push({
			group: 'Workflow',
			groupKey: WORKFLOW_RESUME_GROUP_KEY,
			groupOrder: -1,
			icon: <RotateCcw size={18} strokeWidth={2.1} />,
			id: `workflow:resume:${view.id}`,
			title: 'Resume workflow',
			description: workflowHeading(view.workflow),
			searchText: `resume workflow continue goal ${view.workflow.title} ${view.workflow.name}`.toLowerCase(),
			shortcutLabel: '',
			onSelect: () => onResume(view.id),
		});
	}
	if (templates === undefined) return items;
	for (const template of orderTemplates(templates))
		items.push({
			...workflowCommandGroup(template.category, templates.categories),
			icon: <ListChecks size={18} strokeWidth={2.1} />,
			id: `workflow:${template.id}`,
			title: template.name,
			description:
				template.description ||
				`${template.steps.length} ${template.steps.length === 1 ? 'step' : 'steps'}`,
			searchText: [
				'workflow',
				template.name,
				template.description,
				template.category,
				...template.steps.map((step) => step.title),
			]
				.join(' ')
				.toLowerCase(),
			shortcutLabel: '',
			onSelect: () => onLaunch(template),
		});
	return items;
}

/**
 * The Command Bar's workflow entries for the active terminal. `isOpen`
 * re-reads the active terminal each time the Command Bar opens.
 */
export function useWorkflowCommands({
	servers,
	serverId,
	projectId,
	isOpen,
	getActiveSessionId,
	close,
	focusTerminal,
	onError,
}: Readonly<{
	servers: ReadonlyMap<string, ServerWorkflows>;
	serverId: string | undefined;
	projectId: string;
	isOpen: boolean;
	getActiveSessionId: () => string | null | undefined;
	close: () => void;
	focusTerminal: () => void;
	onError: (message: string) => void;
}>) {
	const server = serverId === undefined ? undefined : servers.get(serverId);

	const items = useMemo(() => {
		if (!isOpen || server === undefined) return [];
		const sessionId = getActiveSessionId();
		if (sessionId === null || sessionId === undefined) return [];
		const target: WorkflowTarget = { serverId: server.serverId, projectId, sessionId };
		const run = (action: () => Promise<unknown>) => {
			close();
			void action().then(
				() => focusTerminal(),
				(error: unknown) =>
					onError(`Workflow: ${error instanceof Error ? error.message : String(error)}`),
			);
		};
		return workflowCommandItems({
			templates: server.templates,
			views: server.byTerminal.get(sessionId) ?? [],
			onResume: (workflowId) =>
				run(() => server.client.resume(target, workflowId)),
			onLaunch: (template) =>
				run(() => server.client.launch(template.id, target)),
		});
	}, [close, focusTerminal, getActiveSessionId, isOpen, onError, projectId, server]);

	return { items } as const;
}
