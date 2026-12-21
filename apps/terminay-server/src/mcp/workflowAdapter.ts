import type { JsonValue } from '@terminay/protocol';
import {
	isSettled,
	type SessionWorkflowView,
	WORKFLOW_OPERATIONS,
	type Workflow,
	type WorkflowTemplate,
	type WorkflowTemplateState,
} from '@terminay/server-core';
import { reachOf } from './workspaceReach.js';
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
 * exactly as a terminal that does not exist (ADR-0072, ADR-0074). A workflow
 * named by its id alone is checked the same way, whoever owns it and whether
 * it has ended (ADR-0228).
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

/** Whether a caller reaches a workflow: every one with workspace reach, else
 * those of the terminals that are in its own project now. */
function reachesWorkflow(
	context: ControlRequestContext,
	view: SessionWorkflowView,
): boolean {
	if (reachOf(context) === 'workspace') return true;
	return (
		view.owner.kind === 'terminal' &&
		context.projectId !== '' &&
		view.projectId === context.projectId
	);
}

/** A chat or a bot gave neither a terminal nor a workflow id. */
export function noTerminalOfItsOwn(
	context: Pick<ControlRequestContext, 'bot'>,
): ControlEndpointError {
	return new ControlEndpointError(
		'bad_request',
		`${context.bot === undefined ? 'A chat' : 'A bot'} has no terminal of its own: name one with terminal, from list_terminals, or give a workflow_id, from list_workflows.`,
	);
}

/**
 * A workflow by its id alone. One outside the caller's reach fails exactly as
 * one that does not exist.
 */
export async function reachedWorkflow(
	query: WorkflowControlAdapterOptions['query'],
	context: ControlRequestContext,
	workflowId: string,
	signal: AbortSignal,
): Promise<SessionWorkflowView> {
	let view: SessionWorkflowView | undefined;
	try {
		view = (await query(
			WORKFLOW_OPERATIONS.get,
			{ workflowId },
			signal,
		)) as SessionWorkflowView;
	} catch (error) {
		const failure = serverControlError(error);
		if (failure.code !== 'no_workflow') throw failure;
	}
	if (view === undefined || !reachesWorkflow(context, view))
		throw new ControlEndpointError(
			'no_workflow',
			'No workflow has that id. List them with list_workflows and all.',
			[workflowId],
		);
	return view;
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
			throw noTerminalOfItsOwn(context);
		return options.resolveTerminal(
			context,
			reference ?? context.terminalSessionId,
		);
	};

	/** How a change names its workflow: by a terminal it is checked against, or
	 * by its id alone, once the caller is known to reach it. */
	const addressed = async (
		context: ControlRequestContext,
		params: { readonly terminal?: string; readonly workflowId?: string },
		signal: AbortSignal,
	): Promise<Record<string, JsonValue>> => {
		if (params.terminal === undefined && params.workflowId !== undefined) {
			await reachedWorkflow(
				options.query,
				context,
				params.workflowId,
				signal,
			);
			return { workflowId: params.workflowId };
		}
		return {
			target: { ...target(context, params.terminal) },
			...(params.workflowId === undefined
				? {}
				: { workflowId: params.workflowId }),
		};
	};
	const listAll = async (
		context: ControlRequestContext,
		offset: number,
		signal: AbortSignal,
	): Promise<unknown> => {
		const { workflows } = (await run(() =>
			options.query(WORKFLOW_OPERATIONS.list, { all: true }, signal),
		)) as { readonly workflows: readonly SessionWorkflowView[] };
		const reached = workflows.filter((view) => reachesWorkflow(context, view));
		const page: unknown[] = [];
		let bytes = 0;
		for (const view of reached.slice(offset, offset + LIST_PAGE)) {
			const line = {
				...(summarize(view) as Record<string, unknown>),
				...ownership(view),
			};
			bytes += Buffer.byteLength(JSON.stringify(line));
			if (page.length > 0 && bytes > LIST_PAGE_BYTES) break;
			page.push(line);
		}
		const next = offset + page.length;
		return {
			workflows: page,
			total: reached.length,
			...(next < reached.length ? { next_offset: next } : {}),
		};
	};

	return {
		listWorkflows: async (params, context, signal) => {
			if (
				params.all === true ||
				(params.terminal === undefined && hasNoCallingTerminal(context))
			)
				return listAll(context, params.offset ?? 0, signal);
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
			if (params.terminal === undefined && params.workflowId !== undefined)
				return describe(
					await reachedWorkflow(
						options.query,
						context,
						params.workflowId,
						signal,
					),
				);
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
			return describe(view);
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
			return describe(view);
		},
		updateWorkflow: async (params, context, signal) => {
			const {
				terminal: _terminal,
				workflowId: _workflowId,
				steps,
				...fields
			} = params;
			const named = await addressed(context, params, signal);
			const view = (await run(() =>
				options.command(
					WORKFLOW_OPERATIONS.update,
					{
						...named,
						...fields,
						...(steps === undefined ? {} : { steps: steps.map(stepPayload) }),
					} as JsonValue,
					signal,
				),
			)) as SessionWorkflowView;
			return describe(view);
		},
		deleteWorkflow: async (params, context, signal) => {
			const named = await addressed(context, params, signal);
			await run(() =>
				options.command(WORKFLOW_OPERATIONS.remove, named, signal),
			);
			return { deleted: params.workflowId };
		},
		updateWorkflowStep: async (params, context, signal) => {
			const named = await addressed(context, params, signal);
			const view = (await run(() =>
				options.command(
					WORKFLOW_OPERATIONS.updateStep,
					{
						...named,
						stepId: params.stepId,
						status: params.status,
						...(params.note === undefined ? {} : { note: params.note }),
					} as JsonValue,
					signal,
				),
			)) as SessionWorkflowView;
			return describe(view);
		},
		setWorkflowTitle: async (params, context, signal) => {
			const named = await addressed(context, params, signal);
			const view = (await run(() =>
				options.command(
					WORKFLOW_OPERATIONS.setTitle,
					{
						...named,
						title: params.title,
					} as JsonValue,
					signal,
				),
			)) as SessionWorkflowView;
			return describe(view);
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
/** A page of `list_workflows` with `all`, well inside one control response. */
const LIST_PAGE = 50;
const LIST_PAGE_BYTES = 128 * 1024;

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
	'This workflow has no title, so the user cannot tell it from others of the same name. Call set_workflow_title with this workflow’s id and a short title naming the task, such as "#35 Login rate limiter lockout".';

/** What an agent reads: the workflow, its resume point, and nothing else. */
function describe(
	view: SessionWorkflowView | { readonly state: 'none' },
): unknown {
	if (view.state === 'unrestorable')
		throw new ControlEndpointError(
			'no_workflow',
			'That workflow could not be restored. It can only be deleted.',
			[view.id],
		);
	if (view.state !== 'attached')
		throw new ControlEndpointError(
			'no_workflow',
			'This terminal has no workflow. Create one with create_workflow.',
		);
	return {
		...ownership(view),
		workflow: describeWorkflow(view.workflow),
		resume_step_id: view.resumeStepId,
		ready_step_ids: view.readyStepIds,
		unfinished: view.unfinished,
		...(view.unfinished && view.workflow.title === ''
			? { title_hint: WORKFLOW_TITLE_HINT }
			: {}),
	};
}

/** Whose a workflow is, and when it ended if it has. */
function ownership(view: SessionWorkflowView): Record<string, unknown> {
	return {
		...(view.owner.kind === 'terminal'
			? { terminal: view.owner.sessionId }
			: { bot: view.owner.botId }),
		...(view.endedAt === null
			? {}
			: { workflow_ended_at: isoTime(view.endedAt) }),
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
