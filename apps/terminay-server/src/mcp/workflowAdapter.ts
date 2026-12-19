import type { JsonValue } from '@terminay/protocol';
import {
	isSettled,
	type SessionWorkflowView,
	WORKFLOW_OPERATIONS,
	type Workflow,
	type WorkflowTemplate,
	type WorkflowTemplateState,
} from '@terminay/server-core';
import { serverControlError } from './appControlAdapter.js';
import {
	ControlEndpointError,
	type ControlRequestContext,
	hasNoCallingTerminal,
} from './controlEndpoint.js';
import type {
	TemplateStepContent,
	UpdatedStepContent,
	WorkflowControlAdapter,
} from './workflowTools.js';

/**
 * Binds the workflow tools (ADR-0097) to the server's workflow service, run
 * as the MCP principal. A named terminal is resolved against the caller's
 * reach before anything is read, so a workflow outside reach is reported
 * exactly as a terminal that does not exist (ADR-0072, ADR-0074).
 */

/** The exact terminal a workflow operation names. */
export interface WorkflowControlTarget {
	readonly serverId: string;
	readonly projectId: string;
	readonly sessionId: string;
}

export interface WorkflowControlAdapterOptions {
	readonly query: (
		operation: string,
		payload: JsonValue,
		signal: AbortSignal,
	) => Promise<unknown>;
	readonly command: (
		operation: string,
		payload: JsonValue,
		signal: AbortSignal,
		/** The revision the command was planned against; a stale one conflicts. */
		expectedRevision?: number,
	) => Promise<unknown>;
	/**
	 * A terminal the caller can address. Throws `terminal_not_found` for one
	 * outside the caller's reach.
	 */
	readonly resolveTerminal: (
		context: ControlRequestContext,
		reference: string,
	) => WorkflowControlTarget;
}

export function createWorkflowControlAdapter(
	options: WorkflowControlAdapterOptions,
): WorkflowControlAdapter {
	const run = async <T>(work: () => Promise<T>): Promise<T> => {
		try {
			return await work();
		} catch (error) {
			throw serverControlError(error);
		}
	};
	/** The named terminal, or the calling one; a chat or bot has none to default to. */
	const target = (
		context: ControlRequestContext,
		reference: string | undefined,
	): WorkflowControlTarget => {
		if (reference === undefined && hasNoCallingTerminal(context))
			throw new ControlEndpointError(
				'bad_request',
				`${context.bot === undefined ? 'A chat' : 'A bot'} has no terminal of its own: name one with terminal, from list_terminals.`,
			);
		return options.resolveTerminal(
			context,
			reference ?? context.terminalSessionId,
		);
	};

	return {
		listWorkflows: async (params, context, signal) => {
			const where = target(context, params.terminal);
			const { workflows } = (await run(() =>
				options.query(
					WORKFLOW_OPERATIONS.owned,
					{ terminalSessionId: where.sessionId },
					signal,
				),
			)) as { readonly workflows: readonly SessionWorkflowView[] };
			return {
				terminal: where.sessionId,
				workflows: workflows.map(summarize),
			};
		},
		getWorkflow: async (params, context, signal) => {
			const where = target(context, params.terminal);
			const view = (await run(() =>
				options.query(
					WORKFLOW_OPERATIONS.get,
					{
						terminalSessionId: where.sessionId,
						...(params.workflowId === undefined
							? {}
							: { workflowId: params.workflowId }),
					},
					signal,
				),
			)) as SessionWorkflowView | { state: 'none' };
			return describe(where.sessionId, view);
		},
		createWorkflow: async (params, context, signal) => {
			const where = target(context, params.terminal);
			const common = {
				...(params.title === undefined ? {} : { title: params.title }),
				...(params.pullRequestUrl === undefined
					? {}
					: { pullRequestUrl: params.pullRequestUrl }),
				...(params.replaceWorkflowId === undefined
					? {}
					: { replaceWorkflowId: params.replaceWorkflowId }),
			};
			const payload =
				params.templateId !== undefined
					? { target: { ...where }, templateId: params.templateId, ...common }
					: {
							target: { ...where },
							workflow: {
								name: params.name,
								openingPrompt: params.openingPrompt,
								steps: params.steps.map(stepPayload),
							},
							...common,
						};
			const view = (await run(() =>
				options.command(
					WORKFLOW_OPERATIONS.create,
					payload as JsonValue,
					signal,
				),
			)) as SessionWorkflowView;
			return describe(where.sessionId, view);
		},
		updateWorkflow: async (params, context, signal) => {
			const where = target(context, params.terminal);
			const { terminal: _terminal, steps, ...fields } = params;
			const view = (await run(() =>
				options.command(
					WORKFLOW_OPERATIONS.update,
					{
						target: { ...where },
						...fields,
						...(steps === undefined ? {} : { steps: steps.map(stepPayload) }),
					} as JsonValue,
					signal,
				),
			)) as SessionWorkflowView;
			return describe(where.sessionId, view);
		},
		deleteWorkflow: async (params, context, signal) => {
			const where = target(context, params.terminal);
			await run(() =>
				options.command(
					WORKFLOW_OPERATIONS.remove,
					{ target: { ...where }, workflowId: params.workflowId } as JsonValue,
					signal,
				),
			);
			return { terminal: where.sessionId, deleted: params.workflowId };
		},
		updateWorkflowStep: async (params, context, signal) => {
			const where = target(context, params.terminal);
			const view = (await run(() =>
				options.command(
					WORKFLOW_OPERATIONS.updateStep,
					{
						target: { ...where },
						...(params.workflowId === undefined
							? {}
							: { workflowId: params.workflowId }),
						stepId: params.stepId,
						status: params.status,
						...(params.note === undefined ? {} : { note: params.note }),
					} as JsonValue,
					signal,
				),
			)) as SessionWorkflowView;
			return describe(where.sessionId, view);
		},
		setWorkflowTitle: async (params, context, signal) => {
			const where = target(context, params.terminal);
			const view = (await run(() =>
				options.command(
					WORKFLOW_OPERATIONS.setTitle,
					{
						target: { ...where },
						workflowId: params.workflowId,
						title: params.title,
					} as JsonValue,
					signal,
				),
			)) as SessionWorkflowView;
			return describe(where.sessionId, view);
		},
		listWorkflowTemplates: async (_params, _context, signal) => {
			const state = await templates(signal);
			return {
				categories: [...state.categories],
				templates: state.templates.map((template) => ({
					id: template.id,
					name: template.name,
					...(template.description === ''
						? {}
						: { description: template.description }),
					...(template.category === '' ? {} : { category: template.category }),
					step_count: template.steps.length,
				})),
			};
		},
		getWorkflowTemplate: async (params, _context, signal) =>
			describeTemplate(
				existing(await templates(signal), params.templateId),
			),
		createWorkflowTemplate: async (params, _context, signal) => {
			// No id: the server assigns the template's and every step's.
			const state = (await run(() =>
				options.command(
					WORKFLOW_OPERATIONS.templatesUpsert,
					{
						template: {
							name: params.name,
							description: params.description,
							category: params.category,
							openingPrompt: params.openingPrompt,
							steps: params.steps.map(stepPayload),
						},
					} as JsonValue,
					signal,
				),
			)) as WorkflowTemplateState;
			const created = state.templates.at(-1);
			if (created === undefined)
				throw new ControlEndpointError(
					'internal',
					'The template was not saved.',
				);
			return describeTemplate(created);
		},
		updateWorkflowTemplate: async (params, _context, signal) =>
			withRevision(signal, async (state) => {
				const stored = existing(state, params.templateId);
				const merged = {
					id: stored.id,
					name: params.name ?? stored.name,
					description: params.description ?? stored.description,
					category: params.category ?? stored.category,
					openingPrompt: params.openingPrompt ?? stored.openingPrompt,
					steps: (params.steps ?? stored.steps).map(
						(step: TemplateStepContent) => stepPayload(step),
					),
				};
				const next = (await options.command(
					WORKFLOW_OPERATIONS.templatesUpsert,
					{ template: merged } as JsonValue,
					signal,
					state.revision,
				)) as WorkflowTemplateState;
				return describeTemplate(existing(next, stored.id));
			}),
		deleteWorkflowTemplate: async (params, _context, signal) =>
			withRevision(signal, async (state) => {
				const stored = existing(state, params.templateId);
				await options.command(
					WORKFLOW_OPERATIONS.templatesRemove,
					{ templateId: stored.id } as JsonValue,
					signal,
					state.revision,
				);
				return { deleted: stored.id, name: stored.name };
			}),
	};

	async function templates(signal: AbortSignal): Promise<WorkflowTemplateState> {
		return (await run(() =>
			options.query(WORKFLOW_OPERATIONS.templatesGet, {}, signal),
		)) as WorkflowTemplateState;
	}

	/**
	 * Read, then write against the revision read, so a change another client
	 * committed meanwhile is never overwritten and a template deleted
	 * meanwhile is never re-created. A conflict is retried on a fresh read.
	 */
	async function withRevision<T>(
		signal: AbortSignal,
		work: (state: WorkflowTemplateState) => Promise<T>,
	): Promise<T> {
		for (let attempt = 1; ; attempt += 1) {
			const state = await templates(signal);
			try {
				return await work(state);
			} catch (error) {
				const failure = serverControlError(error);
				if (
					failure.code !== 'conflict' ||
					attempt >= TEMPLATE_WRITE_ATTEMPTS ||
					signal.aborted
				)
					throw failure;
			}
		}
	}
}

const TEMPLATE_WRITE_ATTEMPTS = 3;

function existing(
	state: WorkflowTemplateState,
	templateId: string,
): WorkflowTemplate {
	const template = state.templates.find((item) => item.id === templateId);
	if (template === undefined)
		throw new ControlEndpointError(
			'template_not_found',
			'No workflow template has that id. List them with list_workflow_templates.',
			[templateId],
		);
	return template;
}

/** A reusable workflow template, as an agent reads it. It has no status. */
function describeTemplate(template: WorkflowTemplate): unknown {
	return {
		template: {
			id: template.id,
			name: template.name,
			...(template.description === ''
				? {}
				: { description: template.description }),
			...(template.category === '' ? {} : { category: template.category }),
			...(template.openingPrompt === ''
				? {}
				: { opening_prompt: template.openingPrompt }),
			steps: template.steps.map((step) => ({
				id: step.id,
				title: step.title,
				...(step.prompt === '' ? {} : { prompt: step.prompt }),
				...(step.icon === '' ? {} : { icon: step.icon }),
				after: step.after,
			})),
		},
	};
}

/**
 * Asked in every result while an unfinished workflow has no title, since an
 * agent another agent started never saw the launch text. Fixed words only:
 * stored text never becomes an instruction.
 */
export const WORKFLOW_TITLE_HINT =
	'This workflow has no title, so the user cannot tell it from others of the same name. Call set_workflow_title with this terminal, this workflow’s id, and a short title naming the task, such as "#35 Login rate limiter lockout".';

/** What an agent reads: the workflow, its resume point, and nothing else. */
function describe(
	terminal: string,
	view: SessionWorkflowView | { readonly state: 'none' },
): unknown {
	if (view.state === 'unrestorable')
		throw new ControlEndpointError(
			'no_workflow',
			'This terminal had a workflow that could not be restored. The user can remove it from the workflow panel.',
		);
	if (view.state !== 'attached')
		throw new ControlEndpointError(
			'no_workflow',
			'This terminal has no workflow. Create one with create_workflow.',
		);
	return {
		terminal,
		workflow: describeWorkflow(view.workflow),
		resume_step_id: view.resumeStepId,
		ready_step_ids: view.readyStepIds,
		unfinished: view.unfinished,
		...(view.unfinished && view.workflow.title === ''
			? { title_hint: WORKFLOW_TITLE_HINT }
			: {}),
	};
}

/** One line of `list_workflows`. */
function summarize(view: SessionWorkflowView): unknown {
	if (view.state !== 'attached') return { id: view.id, unreadable: true };
	const { workflow } = view;
	return {
		id: workflow.id,
		name: workflow.name,
		...(workflow.title === '' ? {} : { title: workflow.title }),
		steps_done: workflow.steps.filter((step) => isSettled(step.status)).length,
		steps_total: workflow.steps.length,
		unfinished: view.unfinished,
		current_steps: workflow.steps
			.filter((step) =>
				['running', 'needs_input', 'failed'].includes(step.status),
			)
			.map(({ id, title, status }) => ({ id, title, status })),
		...(workflow.pullRequestUrl === ''
			? {}
			: { pull_request_url: workflow.pullRequestUrl }),
	};
}

function describeWorkflow(workflow: Workflow): unknown {
	return {
		id: workflow.id,
		name: workflow.name,
		...(workflow.title === '' ? {} : { title: workflow.title }),
		template_id: workflow.templateId,
		...(workflow.pullRequestUrl === ''
			? {}
			: { pull_request_url: workflow.pullRequestUrl }),
		...(workflow.openingPrompt === ''
			? {}
			: { opening_prompt: workflow.openingPrompt }),
		steps: workflow.steps.map((step) => ({
			id: step.id,
			title: step.title,
			...(step.prompt === '' ? {} : { prompt: step.prompt }),
			...(step.icon === '' ? {} : { icon: step.icon }),
			after: step.after,
			status: step.status,
			...(step.note === '' ? {} : { note: step.note }),
			started_at: isoTime(step.startedAt),
			ended_at: isoTime(step.endedAt),
		})),
	};
}

function isoTime(time: number | null): string | null {
	return time === null ? null : new Date(time).toISOString();
}

/** A step as a command carries it, with its own copy of `after`. */
function stepPayload(step: UpdatedStepContent): JsonValue {
	return {
		...(step.id === undefined ? {} : { id: step.id }),
		title: step.title,
		...(step.prompt === undefined ? {} : { prompt: step.prompt }),
		...(step.icon === undefined ? {} : { icon: step.icon }),
		...(step.after === undefined ? {} : { after: [...step.after] }),
	};
}
