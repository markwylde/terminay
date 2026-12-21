import type { ControlError, ControlRequestContext } from './controlEndpoint.js';

/**
 * The workflow tools (ADR-0097): an agent attaches a checklist to a terminal,
 * reads it, and reports each step's status. Terminay never runs a step.
 * Parsing lives here; the binding to the workflow service lives in
 * workflowAdapter.ts, which loads server-core.
 */

export const WORKFLOW_STEP_STATUSES = Object.freeze([
	'not_started',
	'running',
	'done',
	'failed',
	'needs_input',
	'skipped',
] as const);
export type WorkflowStepStatus = (typeof WORKFLOW_STEP_STATUSES)[number];

/** The service's bounds, repeated here so parsing needs no server-core. */
export const WORKFLOW_TOOL_LIMITS = Object.freeze({
	maxSteps: 50,
	maxNameChars: 120,
	maxTitleChars: 120,
	maxWorkflowTitleChars: 120,
	maxPromptBytes: 8 * 1024,
	maxSerializedBytes: 56 * 1024,
	maxNoteChars: 200,
	maxDescriptionChars: 1024,
	maxCategoryChars: 64,
	maxRequestIdChars: 64,
	maxDependencies: 200,
	maxPullRequestUrlChars: 2048,
});

interface WorkflowTerminalParams {
	/** Absent means the calling terminal, or any owner when an id is given. */
	readonly terminal?: string;
}
export interface ListWorkflowsParams extends WorkflowTerminalParams {
	/** Every workflow the caller reaches, whoever owns it and however it ended. */
	readonly all?: boolean;
	/** Where the page starts, from `next_offset`. */
	readonly offset?: number;
}
export interface GetWorkflowParams extends WorkflowTerminalParams {
	/** Needed when the terminal has several unfinished workflows. */
	readonly workflowId?: string;
}
export interface DeleteWorkflowParams extends WorkflowTerminalParams {
	readonly workflowId: string;
}
/** Fields left out stay as they are. */
export interface UpdateWorkflowParams extends DeleteWorkflowParams {
	readonly name?: string;
	readonly title?: string;
	/** Empty for none. */
	readonly pullRequestUrl?: string;
	/** A known step given without a prompt or icon keeps its own. */
	readonly steps?: readonly UpdatedStepContent[];
}
export type UpdatedStepContent = Omit<WorkflowStepContent, 'prompt' | 'icon'> &
	Partial<Pick<WorkflowStepContent, 'prompt' | 'icon'>>;
export type CreateWorkflowParams =
	| {
			readonly terminal?: string;
			readonly name: string;
			readonly openingPrompt: string;
			readonly steps: readonly WorkflowStepContent[];
			readonly title?: string;
			readonly pullRequestUrl?: string;
			readonly replaceWorkflowId?: string;
			readonly templateId?: undefined;
	  }
	| {
			readonly terminal?: string;
			/** Copy this workflow template into the terminal's workflow. */
			readonly templateId: string;
			readonly title?: string;
			readonly pullRequestUrl?: string;
			readonly replaceWorkflowId?: string;
	  };
export interface WorkflowStepContent {
	/**
	 * The name later steps' `after` use for this step; for a template update,
	 * a step id of that template keeps it (ADR-0128).
	 */
	readonly id?: string;
	readonly title: string;
	readonly prompt: string;
	readonly icon: string;
	/** Ids given to earlier steps of the same call; absent means the step above. */
	readonly after?: readonly string[];
}
export type TemplateStepContent = WorkflowStepContent;
export interface TemplateIdParams {
	readonly templateId: string;
}
export interface CreateWorkflowTemplateParams {
	readonly name: string;
	readonly description: string;
	readonly category: string;
	readonly openingPrompt: string;
	readonly steps: readonly WorkflowStepContent[];
}
/** Fields left out keep their stored value. */
export interface UpdateWorkflowTemplateParams {
	readonly templateId: string;
	readonly name?: string;
	readonly description?: string;
	readonly category?: string;
	readonly openingPrompt?: string;
	readonly steps?: readonly TemplateStepContent[];
}
export interface UpdateWorkflowStepParams {
	readonly terminal?: string;
	readonly workflowId?: string;
	readonly stepId: string;
	readonly status: WorkflowStepStatus;
	readonly note?: string;
}

export interface SetWorkflowTitleParams {
	readonly terminal?: string;
	readonly workflowId: string;
	/** Empty clears it. */
	readonly title: string;
}

type Failure = { readonly ok: false; readonly error: ControlError };
type Parsed<T> = T | Failure;
type Handler<P> = (
	params: P,
	context: ControlRequestContext,
	signal: AbortSignal,
) => unknown | Promise<unknown>;

/** Host binding for the workflow tools, already past the permission gate. */
export interface WorkflowControlAdapter {
	readonly listWorkflows: Handler<ListWorkflowsParams>;
	readonly getWorkflow: Handler<GetWorkflowParams>;
	readonly createWorkflow: Handler<CreateWorkflowParams>;
	readonly updateWorkflow: Handler<UpdateWorkflowParams>;
	readonly deleteWorkflow: Handler<DeleteWorkflowParams>;
	readonly updateWorkflowStep: Handler<UpdateWorkflowStepParams>;
	readonly setWorkflowTitle: Handler<SetWorkflowTitleParams>;
	readonly listWorkflowTemplates: Handler<Record<string, never>>;
	readonly getWorkflowTemplate: Handler<TemplateIdParams>;
	readonly createWorkflowTemplate: Handler<CreateWorkflowTemplateParams>;
	readonly updateWorkflowTemplate: Handler<UpdateWorkflowTemplateParams>;
	readonly deleteWorkflowTemplate: Handler<TemplateIdParams>;
}

/** The tools a `WorkflowControlAdapter` binds; without one they are unavailable. */
export const WORKFLOW_CONTROL_OPERATIONS = Object.freeze([
	'list_workflows',
	'get_workflow',
	'create_workflow',
	'update_workflow',
	'delete_workflow',
	'update_workflow_step',
	'set_workflow_title',
	'list_workflow_templates',
	'get_workflow_template',
	'create_workflow_template',
	'update_workflow_template',
	'delete_workflow_template',
] as const);

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const MAX_TERMINAL_REF_CHARS = 256;
const MAX_ICON_CHARS = 64;

export function isWorkflowParamFailure(value: unknown): value is Failure {
	return (
		typeof value === 'object' &&
		value !== null &&
		(value as { ok?: unknown }).ok === false &&
		typeof (value as { error?: unknown }).error === 'object'
	);
}

function parseTerminal(
	params: Record<string, unknown>,
): Parsed<WorkflowTerminalParams> {
	const terminal = optionalTerminal(params.terminal);
	if (isWorkflowParamFailure(terminal)) return terminal;
	return terminal === undefined ? {} : { terminal };
}

export function parseListWorkflows(
	params: Record<string, unknown>,
): Parsed<ListWorkflowsParams> {
	const where = parseTerminal(params);
	if (isWorkflowParamFailure(where)) return where;
	const { all, offset } = params;
	if (all !== undefined && typeof all !== 'boolean')
		return badRequest('all must be true or false');
	if (all === true && where.terminal !== undefined)
		return badRequest('give terminal or all, not both');
	if (offset !== undefined) {
		if (!Number.isSafeInteger(offset) || (offset as number) < 0)
			return badRequest('offset must be a whole number from next_offset');
		if (all !== true) return badRequest('offset needs all');
	}
	return {
		...where,
		...(all === true ? { all } : {}),
		...(offset === undefined ? {} : { offset: offset as number }),
	};
}

export function parseGetWorkflow(
	params: Record<string, unknown>,
): Parsed<GetWorkflowParams> {
	const where = parseTerminal(params);
	if (isWorkflowParamFailure(where)) return where;
	if (params.workflow_id === undefined) return where;
	const workflowId = workflowIdOf(params.workflow_id);
	if (isWorkflowParamFailure(workflowId)) return workflowId;
	return { ...where, workflowId };
}

export function parseDeleteWorkflow(
	params: Record<string, unknown>,
): Parsed<DeleteWorkflowParams> {
	const where = parseTerminal(params);
	if (isWorkflowParamFailure(where)) return where;
	const workflowId = workflowIdOf(params.workflow_id);
	if (isWorkflowParamFailure(workflowId)) return workflowId;
	return { ...where, workflowId };
}

export function parseUpdateWorkflow(
	params: Record<string, unknown>,
): Parsed<UpdateWorkflowParams> {
	const where = parseDeleteWorkflow(params);
	if (isWorkflowParamFailure(where)) return where;
	const out: {
		name?: string;
		title?: string;
		pullRequestUrl?: string;
		steps?: readonly UpdatedStepContent[];
	} = {};
	if (params.name !== undefined) {
		const name = nameOf(params.name);
		if (isWorkflowParamFailure(name)) return name;
		out.name = name;
	}
	if (params.title !== undefined) {
		const title = titleOf(params.title);
		if (isWorkflowParamFailure(title)) return title;
		out.title = title;
	}
	if (params.pull_request_url !== undefined) {
		const url = pullRequestUrlOf(params.pull_request_url);
		if (isWorkflowParamFailure(url)) return url;
		out.pullRequestUrl = url;
	}
	if (params.steps !== undefined) {
		const steps = stepsOf(params.steps);
		if (isWorkflowParamFailure(steps)) return steps;
		const given = params.steps as readonly Record<string, unknown>[];
		out.steps = steps.map(({ prompt, icon, ...step }, index) => ({
			...step,
			...(given[index]?.prompt === undefined ? {} : { prompt }),
			...(given[index]?.icon === undefined ? {} : { icon }),
		}));
	}
	if (Object.keys(out).length === 0)
		return badRequest(
			'give at least one of name, title, pull_request_url, or steps',
		);
	return { ...where, ...out };
}

function workflowIdOf(value: unknown): string | Failure {
	if (typeof value !== 'string' || !ID_PATTERN.test(value))
		return badRequest(
			'workflow_id must be a workflow id from list_workflows or create_workflow',
		);
	return value;
}

function pullRequestUrlOf(value: unknown): string | Failure {
	if (value === '') return value;
	if (
		typeof value !== 'string' ||
		value.length > WORKFLOW_TOOL_LIMITS.maxPullRequestUrlChars ||
		!/^https?:\/\//iu.test(value)
	)
		return badRequest(
			`pull_request_url must be an http or https address of at most ${WORKFLOW_TOOL_LIMITS.maxPullRequestUrlChars} characters; empty for none`,
		);
	return value;
}

export function parseCreateWorkflow(
	params: Record<string, unknown>,
): Parsed<CreateWorkflowParams> {
	const terminal = optionalTerminal(params.terminal);
	if (isWorkflowParamFailure(terminal)) return terminal;
	const replace = params.replace_workflow_id;
	if (
		replace !== undefined &&
		(typeof replace !== 'string' || !ID_PATTERN.test(replace))
	)
		return badRequest(
			'replace_workflow_id must be the workflow id get_workflow returned',
		);
	const title =
		params.title === undefined ? undefined : titleOf(params.title);
	if (isWorkflowParamFailure(title)) return title;
	const pullRequestUrl =
		params.pull_request_url === undefined
			? undefined
			: pullRequestUrlOf(params.pull_request_url);
	if (isWorkflowParamFailure(pullRequestUrl)) return pullRequestUrl;
	const common = {
		...(terminal === undefined ? {} : { terminal }),
		...(pullRequestUrl === undefined ? {} : { pullRequestUrl }),
		...(title === undefined ? {} : { title }),
		...(replace === undefined ? {} : { replaceWorkflowId: replace }),
	};
	if (params.template_id !== undefined) {
		const templateId = templateIdOf(params.template_id);
		if (isWorkflowParamFailure(templateId)) return templateId;
		if (
			params.name !== undefined ||
			params.opening_prompt !== undefined ||
			params.steps !== undefined
		)
			return badRequest(
				'give template_id to copy a workflow template, or name and steps, not both',
			);
		return { ...common, templateId };
	}
	const name = nameOf(params.name);
	if (isWorkflowParamFailure(name)) return name;
	const openingPrompt = promptOf(params.opening_prompt, 'opening_prompt');
	if (isWorkflowParamFailure(openingPrompt)) return openingPrompt;
	const steps = stepsOf(params.steps);
	if (isWorkflowParamFailure(steps)) return steps;
	const size = serializedSize({ name, openingPrompt, steps });
	if (size > WORKFLOW_TOOL_LIMITS.maxSerializedBytes)
		return badRequest(
			`the workflow is ${size} bytes as JSON; the limit is ${WORKFLOW_TOOL_LIMITS.maxSerializedBytes}`,
		);
	return { ...common, name, openingPrompt, steps };
}

export function parseTemplateId(
	params: Record<string, unknown>,
): Parsed<TemplateIdParams> {
	const templateId = templateIdOf(params.template_id);
	if (isWorkflowParamFailure(templateId)) return templateId;
	return { templateId };
}

export function parseListWorkflowTemplates(): Parsed<Record<string, never>> {
	return {};
}

export function parseCreateWorkflowTemplate(
	params: Record<string, unknown>,
): Parsed<CreateWorkflowTemplateParams> {
	const name = nameOf(params.name);
	if (isWorkflowParamFailure(name)) return name;
	const description = descriptionOf(params.description ?? '');
	if (isWorkflowParamFailure(description)) return description;
	const category = categoryOf(params.category ?? '');
	if (isWorkflowParamFailure(category)) return category;
	const openingPrompt = promptOf(params.opening_prompt, 'opening_prompt');
	if (isWorkflowParamFailure(openingPrompt)) return openingPrompt;
	const steps = stepsOf(params.steps);
	if (isWorkflowParamFailure(steps)) return steps;
	const size = serializedSize({ name, openingPrompt, steps });
	if (size > WORKFLOW_TOOL_LIMITS.maxSerializedBytes)
		return badRequest(
			`the template is ${size} bytes as JSON; the limit is ${WORKFLOW_TOOL_LIMITS.maxSerializedBytes}`,
		);
	return { name, description, category, openingPrompt, steps };
}

export function parseUpdateWorkflowTemplate(
	params: Record<string, unknown>,
): Parsed<UpdateWorkflowTemplateParams> {
	const templateId = templateIdOf(params.template_id);
	if (isWorkflowParamFailure(templateId)) return templateId;
	const out: {
		templateId: string;
		name?: string;
		description?: string;
		category?: string;
		openingPrompt?: string;
		steps?: readonly TemplateStepContent[];
	} = { templateId };
	if (params.name !== undefined) {
		const name = nameOf(params.name);
		if (isWorkflowParamFailure(name)) return name;
		out.name = name;
	}
	if (params.description !== undefined) {
		const description = descriptionOf(params.description);
		if (isWorkflowParamFailure(description)) return description;
		out.description = description;
	}
	if (params.category !== undefined) {
		const category = categoryOf(params.category);
		if (isWorkflowParamFailure(category)) return category;
		out.category = category;
	}
	if (params.opening_prompt !== undefined) {
		const openingPrompt = promptOf(params.opening_prompt, 'opening_prompt');
		if (isWorkflowParamFailure(openingPrompt)) return openingPrompt;
		out.openingPrompt = openingPrompt;
	}
	if (params.steps !== undefined) {
		const steps = stepsOf(params.steps);
		if (isWorkflowParamFailure(steps)) return steps;
		out.steps = steps;
	}
	if (Object.keys(out).length === 1)
		return badRequest(
			'give at least one of name, description, category, opening_prompt, or steps',
		);
	return out;
}

function templateIdOf(value: unknown): string | Failure {
	if (typeof value !== 'string' || !ID_PATTERN.test(value))
		return badRequest(
			'template_id must be a template id from list_workflow_templates',
		);
	return value;
}

function nameOf(value: unknown): string | Failure {
	if (
		typeof value !== 'string' ||
		value.trim().length === 0 ||
		[...value].length > WORKFLOW_TOOL_LIMITS.maxNameChars
	)
		return badRequest(
			`name must be 1 to ${WORKFLOW_TOOL_LIMITS.maxNameChars} characters`,
		);
	return value;
}

/** A workflow's title: one line of text, trimmed; empty for none. */
function titleOf(value: unknown): string | Failure {
	const title = typeof value === 'string' ? value.trim() : undefined;
	if (
		title === undefined ||
		[...title].length > WORKFLOW_TOOL_LIMITS.maxWorkflowTitleChars ||
		// biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting them is the point
		/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/u.test(title)
	)
		return badRequest(
			`title must be one line of at most ${WORKFLOW_TOOL_LIMITS.maxWorkflowTitleChars} characters; empty for none`,
		);
	return title;
}

function descriptionOf(value: unknown): string | Failure {
	if (
		typeof value !== 'string' ||
		[...value].length > WORKFLOW_TOOL_LIMITS.maxDescriptionChars
	)
		return badRequest(
			`description must be text of at most ${WORKFLOW_TOOL_LIMITS.maxDescriptionChars} characters`,
		);
	return value;
}

function categoryOf(value: unknown): string | Failure {
	if (
		typeof value !== 'string' ||
		[...value.trim()].length > WORKFLOW_TOOL_LIMITS.maxCategoryChars ||
		/[\r\n]/u.test(value)
	)
		return badRequest(
			`category must be one line of at most ${WORKFLOW_TOOL_LIMITS.maxCategoryChars} characters; empty for none`,
		);
	return value.trim();
}

function promptOf(value: unknown, field: string): string | Failure {
	const text = value ?? '';
	if (
		typeof text !== 'string' ||
		Buffer.byteLength(text, 'utf8') > WORKFLOW_TOOL_LIMITS.maxPromptBytes
	)
		return badRequest(
			`${field} must be text of at most ${WORKFLOW_TOOL_LIMITS.maxPromptBytes} bytes`,
		);
	return text;
}

/**
 * Steps as a call gives them. An `id` names a step for later steps' `after`
 * (and, in a template update, keeps a stored step's id); `after` may name only
 * ids given to earlier steps, never one twice (ADR-0128).
 */
function stepsOf(value: unknown): TemplateStepContent[] | Failure {
	const limits = WORKFLOW_TOOL_LIMITS;
	if (
		!Array.isArray(value) ||
		value.length === 0 ||
		value.length > limits.maxSteps
	)
		return badRequest(`steps must list 1 to ${limits.maxSteps} steps`);
	const steps: TemplateStepContent[] = [];
	const named = new Set<string>();
	let dependencies = 0;
	for (const [index, candidate] of value.entries()) {
		if (typeof candidate !== 'object' || candidate === null)
			return badRequest(`steps[${index}] must be an object`);
		const { id, title, prompt = '', icon = '', after } = candidate as Record<
			string,
			unknown
		>;
		if (
			typeof title !== 'string' ||
			title.trim().length === 0 ||
			[...title].length > limits.maxTitleChars
		)
			return badRequest(
				`steps[${index}].title must be 1 to ${limits.maxTitleChars} characters`,
			);
		if (
			typeof prompt !== 'string' ||
			Buffer.byteLength(prompt, 'utf8') > limits.maxPromptBytes
		)
			return badRequest(
				`steps[${index}].prompt must be text of at most ${limits.maxPromptBytes} bytes`,
			);
		if (typeof icon !== 'string' || icon.length > MAX_ICON_CHARS)
			return badRequest(`steps[${index}].icon must be an icon name`);
		if (id !== undefined) {
			if (
				typeof id !== 'string' ||
				!ID_PATTERN.test(id) ||
				[...id].length > limits.maxRequestIdChars
			)
				return badRequest(
					`steps[${index}].id must be an id of at most ${limits.maxRequestIdChars} letters, digits, and . _ : -`,
				);
			if (named.has(id))
				return badRequest(
					`steps[${index}].id repeats the id of an earlier step`,
				);
		}
		let waits: string[] | undefined;
		if (after !== undefined) {
			if (!Array.isArray(after))
				return badRequest(`steps[${index}].after must be a list of step ids`);
			const seen = new Set<string>();
			for (const name of after) {
				if (typeof name !== 'string' || !named.has(name))
					return badRequest(
						`steps[${index}].after may name only the ids given to earlier steps`,
					);
				if (seen.has(name))
					return badRequest(
						`steps[${index}].after names the same step twice`,
					);
				seen.add(name);
			}
			waits = [...seen];
			dependencies += waits.length;
		} else if (index > 0) dependencies += 1;
		if (typeof id === 'string') named.add(id);
		steps.push({
			...(typeof id === 'string' ? { id } : {}),
			title,
			prompt,
			icon,
			...(waits === undefined ? {} : { after: waits }),
		});
	}
	if (dependencies > limits.maxDependencies)
		return badRequest(
			`a workflow has at most ${limits.maxDependencies} dependencies; this one has ${dependencies}`,
		);
	return steps;
}

export function parseUpdateWorkflowStep(
	params: Record<string, unknown>,
): Parsed<UpdateWorkflowStepParams> {
	const terminal = optionalTerminal(params.terminal);
	if (isWorkflowParamFailure(terminal)) return terminal;
	if (typeof params.step_id !== 'string' || !ID_PATTERN.test(params.step_id))
		return badRequest('step_id must be a step id from get_workflow');
	if (
		typeof params.status !== 'string' ||
		!(WORKFLOW_STEP_STATUSES as readonly string[]).includes(params.status)
	)
		return badRequest(
			`status must be one of ${WORKFLOW_STEP_STATUSES.join(', ')}`,
		);
	const note = params.note;
	if (
		note !== undefined &&
		(typeof note !== 'string' ||
			[...note].length > WORKFLOW_TOOL_LIMITS.maxNoteChars ||
			/[\r\n]/u.test(note))
	)
		return badRequest(
			`note must be one line of at most ${WORKFLOW_TOOL_LIMITS.maxNoteChars} characters`,
		);
	const workflowId =
		params.workflow_id === undefined
			? undefined
			: workflowIdOf(params.workflow_id);
	if (isWorkflowParamFailure(workflowId)) return workflowId;
	return {
		...(terminal === undefined ? {} : { terminal }),
		...(workflowId === undefined ? {} : { workflowId }),
		stepId: params.step_id,
		status: params.status as WorkflowStepStatus,
		...(note === undefined ? {} : { note }),
	};
}

export function parseSetWorkflowTitle(
	params: Record<string, unknown>,
): Parsed<SetWorkflowTitleParams> {
	const terminal = optionalTerminal(params.terminal);
	if (isWorkflowParamFailure(terminal)) return terminal;
	if (
		typeof params.workflow_id !== 'string' ||
		!ID_PATTERN.test(params.workflow_id)
	)
		return badRequest('workflow_id must be the workflow id get_workflow returned');
	const title = titleOf(params.title);
	if (isWorkflowParamFailure(title)) return title;
	return {
		...(terminal === undefined ? {} : { terminal }),
		workflowId: params.workflow_id,
		title,
	};
}

/**
 * The serialized size the workflow service bounds, as this call carries it:
 * the JSON encoding of the name, opening prompt and steps with their given
 * ids and `after`, escaping included. The service also bounds the same
 * content with its own ids (ADR-0128).
 */
export function serializedSize(content: {
	readonly name: string;
	readonly openingPrompt: string;
	readonly steps: readonly WorkflowStepContent[];
}): number {
	return Buffer.byteLength(
		JSON.stringify({
			name: content.name,
			openingPrompt: content.openingPrompt,
			steps: content.steps.map(({ id, title, prompt, icon, after }) => ({
				...(id === undefined ? {} : { id }),
				title,
				prompt,
				icon,
				...(after === undefined ? {} : { after }),
			})),
		}),
		'utf8',
	);
}

function optionalTerminal(value: unknown): string | undefined | Failure {
	if (value === undefined) return undefined;
	if (
		typeof value !== 'string' ||
		value.trim().length === 0 ||
		value.length > MAX_TERMINAL_REF_CHARS ||
		value.includes('\0')
	)
		return badRequest('terminal must be a terminal handle from list_terminals');
	return value;
}

export function workflowFailure(
	code: ControlError['code'],
	message: string,
): Failure {
	return { ok: false, error: { code, message } };
}

function badRequest(message: string): Failure {
	return workflowFailure('bad_request', message);
}
