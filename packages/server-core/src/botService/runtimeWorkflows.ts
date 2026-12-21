import { createHash } from 'node:crypto';
import {
	editWorkflow,
	instantiateWorkflow,
	isWorkflowId,
	isWorkflowStepStatus,
	validatePullRequestUrl,
	validateWorkflowInput,
	validateWorkflowTitle,
} from '../workflowService/normalize.js';
import { WorkflowServiceError } from '../workflowService/errors.js';
import { botWorkflows } from '../workflowService/protocol.js';
import { isSettled } from '../workflowService/steps.js';
import type { WorkflowStore } from '../workflowService/store.js';
import type { WorkflowTemplateRepository } from '../workflowService/templateRepository.js';
import {
	type SessionWorkflowView,
	WORKFLOW_STEP_STATUSES,
	type Workflow,
	type WorkflowOwner,
} from '../workflowService/types.js';
import { utf8 } from './messages.js';
import type { BotService } from './service.js';
import { BotError, text } from './store.js';

/** The workflows a bot's executions work on (ADR-0221). */
export interface BotWorkflowAccess {
	readonly store: WorkflowStore;
	readonly templates: WorkflowTemplateRepository;
}

const string = { type: 'string' };
const steps = {
	type: 'array',
	minItems: 1,
	maxItems: 50,
	items: {
		type: 'object',
		properties: {
			id: string,
			title: string,
			prompt: string,
			icon: string,
			after: { type: 'array', items: string, maxItems: 49 },
		},
		required: ['title'],
		additionalProperties: false,
	},
};
const schema = (
	properties: Record<string, unknown>,
	required: string[] = [],
) => ({ type: 'object', properties, required, additionalProperties: false });

export const BOT_WORKFLOW_TOOLS = [
	{
		name: 'workflows_create',
		description:
			'Create a workflow of your own: a checklist of steps Terminay shows live on Home, on your Workflows page and in any message that holds its tag. It needs no terminal and lasts across your executions. title names the task, such as "#35 Login lockout". Give steps (1 to 50, each a title), or templateId from workflows_templates to copy its steps. A step waits on the one above it unless it gives after, a list of ids you gave earlier steps in this call; after [] waits on nothing, so steps can run at the same time. pullRequestUrl shows that pull request beside it. The answer gives the id, every step\'s id, and the tag to put in a message. Retrying with the same key returns the same workflow.',
		inputSchema: schema(
			{
				title: string,
				name: string,
				steps,
				templateId: string,
				pullRequestUrl: string,
				key: string,
			},
			['title', 'key'],
		),
	},
	{
		name: 'workflows_step',
		description:
			'Report a step of one of your workflows: not_started, running, done, failed, needs_input (the user must act) or skipped. Set it to running before you work on it. A step cannot start until every step it waits on is done or skipped. note is one line of at most 200 characters. Everything that shows the workflow updates by itself, and nobody is notified: when you need the user, also reply in the thread.',
		inputSchema: schema(
			{
				stepId: string,
				status: { enum: [...WORKFLOW_STEP_STATUSES] },
				note: string,
			},
			['stepId', 'status'],
		),
	},
	{
		name: 'workflows_list',
		description:
			'List your workflows, unfinished first, with their progress and current steps. Ask this first in a new execution to find work to continue.',
		inputSchema: schema({ cursor: string }),
	},
	{
		name: 'workflows_get',
		description:
			"Read one of your workflows: its steps with their ids, statuses and notes, and readyStepIds, the steps that can start now. Follow nextCursor for the rest. With stepId it reads that step's whole prompt, or with stepId \"opening\" the opening prompt.",
		inputSchema: schema({ workflowId: string, stepId: string, cursor: string }, [
			'workflowId',
		]),
	},
	{
		name: 'workflows_update',
		description:
			'Change one of your workflows: its title, name, pullRequestUrl (empty for none) or steps. steps is the whole new list: a step given with its existing id keeps its status and notes, any other is new. The workflow keeps its id, so messages that show it follow.',
		inputSchema: schema(
			{
				workflowId: string,
				title: string,
				name: string,
				pullRequestUrl: string,
				steps,
			},
			['workflowId'],
		),
	},
	{
		name: 'workflows_delete',
		description:
			'Delete one of your workflows. Messages that show it then say it is not available, so keep a finished one.',
		inputSchema: schema({ workflowId: string }, ['workflowId']),
	},
	{
		name: 'workflows_templates',
		description:
			"List the user's workflow templates, or with templateId read one's steps.",
		inputSchema: schema({ templateId: string, cursor: string }),
	},
] as const;

const NAMES: ReadonlySet<string> = new Set(
	BOT_WORKFLOW_TOOLS.map((tool) => tool.name),
);
export function isWorkflowTool(name: string): boolean {
	return NAMES.has(name);
}

/** What every briefing says about workflows (bot-workflows). */
export const BOT_WORKFLOW_NOTE =
	'For work with several steps, or steps that wait on each other, use a workflow of your own: workflows_create, then workflows_step as each step starts and ends, and workflows_update when the plan or its pull request changes. One workflow for each piece of work. Show it in the message about that work by putting <workflow id="ID"> on a line of its own in the text: Terminay draws its progress there and keeps it current, so never write progress as text, draw it in mdx, or edit the message for it. The tag works only in the text; keep mdx for what is not a set of steps. A message can hold several, with words between, and can show any workflow you know the id of, such as a terminal\'s. A later run finds unfinished ones with workflows_list.';

/** Room in the 8 KiB answer for its own fields. */
const ANSWER_BYTES = 6 * 1024;

const size = (value: unknown) => Buffer.byteLength(JSON.stringify(value));

function offsetOf(cursor: unknown): number {
	if (cursor === undefined) return 0;
	if (typeof cursor !== 'string' || !/^\d{1,7}$/u.test(cursor))
		throw new BotError('validation', 'Invalid cursor');
	return Number(cursor);
}

/** As many items from `offset` as fit, always at least one. */
function slice<T>(
	items: readonly T[],
	offset: number,
	budget = ANSWER_BYTES,
): { items: T[]; nextCursor?: string } {
	const out: T[] = [];
	let used = 0;
	for (const item of items.slice(offset)) {
		used += size(item) + 1;
		if (out.length && used > budget) break;
		out.push(item);
	}
	const next = offset + out.length;
	return {
		items: out,
		...(next < items.length ? { nextCursor: String(next) } : {}),
	};
}

/** A long text, read in slices of whole characters. */
function textSlice(value: string, offset: number) {
	const points = [...value];
	let used = 0;
	let end = offset;
	while (end < points.length) {
		used += size(points[end]) - 2;
		if (used > ANSWER_BYTES) break;
		end += 1;
	}
	return {
		text: points.slice(offset, end).join(''),
		...(end < points.length ? { nextCursor: String(end) } : {}),
	};
}

function summary(view: SessionWorkflowView) {
	if (view.state !== 'attached') return { id: view.id, unreadable: true };
	const { workflow } = view;
	return {
		id: workflow.id,
		title: workflow.title || workflow.name,
		done: workflow.steps.filter((step) => isSettled(step.status)).length,
		total: workflow.steps.length,
		unfinished: view.unfinished,
		current: workflow.steps
			.filter((step) =>
				['running', 'needs_input', 'failed'].includes(step.status),
			)
			.slice(0, 3)
			.map(({ id, title, status }) => ({ id, title, status })),
		...(workflow.pullRequestUrl
			? { pullRequestUrl: workflow.pullRequestUrl }
			: {}),
	};
}

/** A step's line in an answer; its whole prompt is read with `stepId`. */
function stepLine(workflow: Workflow) {
	return workflow.steps.map((step, index) => {
		const previous = workflow.steps[index - 1]?.id;
		const chained =
			index === 0
				? step.after.length === 0
				: step.after.length === 1 && step.after[0] === previous;
		return {
			id: step.id,
			title: step.title,
			status: step.status,
			...(step.note ? { note: step.note } : {}),
			// Left out where the step waits on the one above, as when creating.
			// Up to 49 ids would not leave room, so a wide join is only counted.
			...(chained
				? {}
				: step.after.length > 20
					? { afterCount: step.after.length }
					: { after: step.after }),
			...(step.prompt
				? {
						prompt: utf8(step.prompt, 256),
						...(Buffer.byteLength(step.prompt) > 256
							? { promptCut: true }
							: {}),
					}
				: {}),
		};
	});
}

function describe(view: SessionWorkflowView, cursor?: unknown) {
	if (view.state !== 'attached')
		throw new BotError('not_found', 'That workflow could not be restored');
	const { workflow } = view;
	const page = slice(stepLine(workflow), offsetOf(cursor), 4 * 1024);
	return {
		...summary(view),
		name: workflow.name,
		tag: `<workflow id="${workflow.id}">`,
		...(workflow.openingPrompt
			? { openingPrompt: utf8(workflow.openingPrompt, 256) }
			: {}),
		readyStepIds: view.readyStepIds.slice(0, 10),
		steps: page.items,
		...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
	};
}

/** A workflow's refusal in the runtime tools' own codes. */
function asBotError(error: unknown): unknown {
	if (!(error instanceof WorkflowServiceError)) return error;
	const code =
		error.code === 'invalid_workflow'
			? 'validation'
			: ['no_workflow', 'step_not_found', 'template_not_found'].includes(
						error.code,
					)
				? 'not_found'
				: error.code === 'write_failed'
					? 'unavailable'
					: 'conflict';
	return new BotError(code, error.message, error.code);
}

/** Removes the bot's secrets from every text in `value`, read once. */
async function redacted<T>(
	service: BotService,
	botId: string,
	value: T,
): Promise<T> {
	const found: string[] = [];
	const collect = (each: unknown): void => {
		if (typeof each === 'string') found.push(each);
		else if (each && typeof each === 'object')
			for (const inner of Object.values(each)) collect(inner);
	};
	collect(value);
	// No text a workflow may hold has this character.
	if (found.some((each) => each.includes('\u0000')))
		throw new BotError('validation', 'Text may hold no control character');
	const clean = (await service.redactMessage(botId, found.join('\u0000'))).split(
		'\u0000',
	);
	let at = 0;
	const rebuild = (each: unknown): unknown => {
		if (typeof each === 'string') return clean[at++] ?? '';
		if (Array.isArray(each)) return each.map(rebuild);
		if (each && typeof each === 'object')
			return Object.fromEntries(
				Object.entries(each).map(([key, inner]) => [key, rebuild(inner)]),
			);
		return each;
	};
	return rebuild(value) as T;
}

/** The workflow id a key makes, so a retried creation finds the first. */
function keyedId(botId: string, key: string): string {
	return `wf-${createHash('sha256').update(`${botId}\n${key}`).digest('hex').slice(0, 32)}`;
}

/**
 * Run one of a bot's own workflow tools. `live` throws once the execution is
 * revoked, and is asked again after every wait, before anything changes.
 */
export async function callWorkflowTool(
	service: BotService,
	botId: string,
	name: string,
	raw: Record<string, unknown>,
	live: () => void,
): Promise<unknown> {
	const access = service.workflows;
	if (!access)
		throw new BotError('unavailable', 'This server keeps no workflows');
	const { store, templates } = access;
	const owner: WorkflowOwner = { kind: 'bot', botId };
	const own = () => {
		if (!isWorkflowId(raw.workflowId))
			throw new BotError('validation', 'workflowId is invalid');
		return store.resolve(owner, { workflowId: raw.workflowId });
	};
	const view = (id: string) => store.get(id) as SessionWorkflowView;
	try {
		switch (name) {
			case 'workflows_list': {
				const page = slice(
					botWorkflows(store, botId).map(summary),
					offsetOf(raw.cursor),
				);
				return {
					workflows: page.items,
					...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
				};
			}
			case 'workflows_get': {
				const workflow = own();
				if (raw.stepId === undefined)
					return describe(view(workflow.id), raw.cursor);
				const prompt =
					raw.stepId === 'opening'
						? workflow.openingPrompt
						: workflow.steps.find((step) => step.id === raw.stepId)?.prompt;
				if (prompt === undefined)
					throw new BotError('not_found', 'That step is not in this workflow');
				return textSlice(prompt, offsetOf(raw.cursor));
			}
			case 'workflows_create': {
				const id = keyedId(botId, text(raw.key, 256, 'key'));
				const made = store.get(id);
				if (made) return describe(made);
				if ((raw.steps === undefined) === (raw.templateId === undefined))
					throw new BotError('validation', 'Give steps or templateId');
				const clean = await redacted(service, botId, raw);
				const title = validateWorkflowTitle(clean.title);
				const pullRequestUrl = validatePullRequestUrl(clean.pullRequestUrl);
				const template =
					raw.templateId === undefined
						? undefined
						: await templates.template(
								text(raw.templateId, 128, 'template id'),
							);
				if (raw.templateId !== undefined && template === undefined)
					throw new BotError('not_found', 'That template does not exist');
				const content =
					template ??
					validateWorkflowInput({
						name: clean.name ?? (title || undefined),
						openingPrompt: '',
						steps: clean.steps,
					});
				live();
				const again = store.get(id);
				if (again) return describe(again);
				return describe(
					store.create(owner, {
						...instantiateWorkflow(
							content,
							template?.id ?? null,
							Date.now(),
							title,
							pullRequestUrl,
						),
						id,
					}),
				);
			}
			case 'workflows_update': {
				own();
				const { workflowId: _id, ...clean } = await redacted(
					service,
					botId,
					raw,
				);
				if (Object.keys(clean).length === 0)
					throw new BotError(
						'validation',
						'Give at least one of title, name, pullRequestUrl or steps',
					);
				live();
				return describe(
					store.change(own().id, (workflow) => editWorkflow(workflow, clean)),
				);
			}
			case 'workflows_step': {
				if (!isWorkflowId(raw.stepId))
					throw new BotError('validation', 'stepId is invalid');
				if (!isWorkflowStepStatus(raw.status))
					throw new BotError(
						'validation',
						`status must be one of ${WORKFLOW_STEP_STATUSES.join(', ')}`,
					);
				const { note } = await redacted(service, botId, { note: raw.note });
				live();
				const next = store.updateStep(
					store.resolve(owner, { stepId: raw.stepId }).id,
					raw.stepId,
					raw.status,
					note,
				);
				return {
					...summary(next),
					...(next.state === 'attached'
						? { readyStepIds: next.readyStepIds.slice(0, 10) }
						: {}),
				};
			}
			case 'workflows_delete': {
				if (!isWorkflowId(raw.workflowId))
					throw new BotError('validation', 'workflowId is invalid');
				const target = store.get(raw.workflowId);
				if (target?.owner.kind !== 'bot' || target.owner.botId !== botId)
					throw new BotError('not_found', 'You have no such workflow');
				store.remove(raw.workflowId);
				return { deleted: raw.workflowId };
			}
			default: {
				const state = await templates.load();
				live();
				if (raw.templateId === undefined) {
					const page = slice(
						state.templates.map((template) => ({
							id: template.id,
							name: template.name,
							...(template.description
								? { description: utf8(template.description, 256) }
								: {}),
							stepCount: template.steps.length,
						})),
						offsetOf(raw.cursor),
					);
					return {
						templates: page.items,
						...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
					};
				}
				const template = state.templates.find(
					(each) => each.id === raw.templateId,
				);
				if (!template)
					throw new BotError('not_found', 'That template does not exist');
				const page = slice(
					template.steps.map((step) => ({
						title: step.title,
						...(step.prompt ? { prompt: utf8(step.prompt, 512) } : {}),
					})),
					offsetOf(raw.cursor),
				);
				return {
					id: template.id,
					name: template.name,
					steps: page.items,
					...(page.nextCursor ? { nextCursor: page.nextCursor } : {}),
				};
			}
		}
	} catch (error) {
		throw asBotError(error);
	}
}
