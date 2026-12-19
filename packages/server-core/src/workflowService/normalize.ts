import { randomUUID } from 'node:crypto';
import { WorkflowServiceError } from './errors.js';
import { replaceSteps } from './steps.js';
import {
	WORKFLOW_ICON_NAMES,
	WORKFLOW_LIMITS,
	WORKFLOW_RECORD_SCHEMA_VERSION,
	WORKFLOW_STEP_STATUSES,
	WORKFLOW_TEMPLATE_SCHEMA_VERSION,
	type SessionWorkflowRecord,
	type Workflow,
	type WorkflowIconName,
	type WorkflowStep,
	type WorkflowStepStatus,
	type WorkflowTemplate,
	type WorkflowTemplateState,
	type WorkflowTemplateStep,
	type WorkflowOwner,
	type WorkflowRecord,
} from './types.js';

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const ICONS: ReadonlySet<string> = new Set(WORKFLOW_ICON_NAMES);
const STATUSES: ReadonlySet<string> = new Set(WORKFLOW_STEP_STATUSES);

export function isWorkflowId(value: unknown): value is string {
	return typeof value === 'string' && ID_PATTERN.test(value);
}

export function newWorkflowId(prefix: 'wf' | 'step' | 'tpl'): string {
	return `${prefix}-${randomUUID()}`;
}

/** A known icon name, or none. Unknown names are not an error. */
export function normalizeIcon(value: unknown): WorkflowIconName | '' {
	return typeof value === 'string' && ICONS.has(value)
		? (value as WorkflowIconName)
		: '';
}

export function isWorkflowStepStatus(
	value: unknown,
): value is WorkflowStepStatus {
	return typeof value === 'string' && STATUSES.has(value);
}

interface SizedStep {
	readonly id?: string;
	readonly title: string;
	readonly prompt: string;
	readonly icon: string;
	readonly after?: readonly string[];
}

/** Whether `after` is what a step given without one gets: the step above. */
export function isDefaultAfter(
	steps: readonly { readonly id?: string }[],
	index: number,
	after: readonly string[] | undefined,
): boolean {
	if (after === undefined) return true;
	if (index === 0) return after.length === 0;
	return after.length === 1 && after[0] === steps[index - 1]?.id;
}

/**
 * Bytes of the JSON encoding of what a `create_workflow` request carries to
 * make this content, with server ids, so escaping and the ids `get_workflow`
 * returns are counted (design decision 6; ADR-0128). `after` is counted only
 * where it is not the default, since a request leaves it out there.
 */
export function serializedWorkflowSize(content: {
	readonly name: string;
	readonly openingPrompt: string;
	readonly steps: readonly SizedStep[];
}): number {
	return Buffer.byteLength(
		JSON.stringify({
			name: content.name,
			openingPrompt: content.openingPrompt,
			steps: content.steps.map((step, index) => ({
				title: step.title,
				prompt: step.prompt,
				icon: step.icon,
				...(isDefaultAfter(content.steps, index, step.after)
					? {}
					: { after: step.after }),
			})),
		}),
		'utf8',
	);
}

/**
 * Bytes of the JSON encoding of steps exactly as a request gave them, with
 * their own ids and `after`, so long request ids count against the bound.
 */
function requestSize(
	content: { readonly name: string; readonly openingPrompt: string },
	steps: readonly SizedStep[],
	raw: readonly unknown[],
): number {
	return Buffer.byteLength(
		JSON.stringify({
			name: content.name,
			openingPrompt: content.openingPrompt,
			steps: steps.map((step, index) => {
				const candidate = raw[index];
				const given =
					typeof candidate === 'object' && candidate !== null
						? (candidate as Record<string, unknown>)
						: {};
				return {
					...(typeof given.id === 'string' ? { id: given.id } : {}),
					title: step.title,
					prompt: step.prompt,
					icon: step.icon,
					...(Array.isArray(given.after) ? { after: given.after } : {}),
				};
			}),
		}),
		'utf8',
	);
}

function invalid(
	message: string,
	details?: Readonly<Record<string, unknown>>,
): never {
	throw new WorkflowServiceError('invalid_workflow', message, details);
}

function charCount(value: string): number {
	return [...value].length;
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting them is the point
const LINE_CONTROL = /[\u0000-\u001f\u007f]/u;
// biome-ignore lint/suspicious/noControlCharactersInRegex: tabs and newlines are allowed in prompts
const PROMPT_CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;

function lineText(
	value: unknown,
	field: string,
	maxChars: number,
	required: boolean,
): string {
	if (value === undefined || value === null) {
		if (required) invalid(`${field} is required`, { field });
		return '';
	}
	if (typeof value !== 'string') invalid(`${field} must be text`, { field });
	const text = value.trim();
	if (required && text === '') invalid(`${field} is required`, { field });
	if (LINE_CONTROL.test(text))
		invalid(`${field} must be one line of text`, { field });
	if (charCount(text) > maxChars)
		invalid(`${field} is longer than ${maxChars} characters`, {
			field,
			limit: maxChars,
		});
	return text;
}

function promptText(value: unknown, field: string): string {
	if (value === undefined || value === null) return '';
	if (typeof value !== 'string') invalid(`${field} must be text`, { field });
	if (PROMPT_CONTROL.test(value))
		invalid(`${field} contains a control character`, { field });
	const bytes = Buffer.byteLength(value, 'utf8');
	if (bytes > WORKFLOW_LIMITS.maxPromptBytes)
		invalid(`${field} is larger than ${WORKFLOW_LIMITS.maxPromptBytes} bytes`, {
			field,
			limit: WORKFLOW_LIMITS.maxPromptBytes,
			size: bytes,
		});
	return value;
}

/** Validate a step note: one line, at most 200 characters. */
export function validateNote(value: unknown): string {
	return lineText(value, 'note', WORKFLOW_LIMITS.maxNoteChars, false);
}

/** Validate a workflow's title: one line, at most 120 characters, empty for none. */
export function validateWorkflowTitle(value: unknown): string {
	if (value !== undefined && typeof value !== 'string')
		invalid('title must be text', { field: 'title' });
	const title = lineText(
		value,
		'title',
		WORKFLOW_LIMITS.maxWorkflowTitleChars,
		false,
	);
	// Unicode line separators and C1 controls also violate the one-line contract.
	if (/[\u0080-\u009f\u2028\u2029]/u.test(title))
		invalid('title must be one line without control characters', { field: 'title' });
	return title;
}

function stepObjects(input: unknown): readonly Record<string, unknown>[] {
	if (!Array.isArray(input) || input.length === 0)
		invalid('a workflow needs at least one step', { field: 'steps' });
	if (input.length > WORKFLOW_LIMITS.maxSteps)
		invalid(`a workflow has at most ${WORKFLOW_LIMITS.maxSteps} steps`, {
			field: 'steps',
			limit: WORKFLOW_LIMITS.maxSteps,
		});
	return input.map((candidate, index) =>
		typeof candidate === 'object' && candidate !== null
			? (candidate as Record<string, unknown>)
			: invalid(`step ${index + 1} is invalid`, { step: index + 1 }),
	);
}

/**
 * Validation of steps. A step keeps a supplied id when it is valid, unused,
 * and (when `knownIds` is a set) one the caller already holds; any other step
 * gets a fresh server id. The id a request gives a step is also the name its
 * later steps' `after` use for it (ADR-0128): `after` may name only earlier
 * steps, never one twice, and a step given without it waits on the step
 * above. `'any'` is the lenient load of committed state, which keeps every
 * valid stored id and skips the request-only bounds.
 */
export function validateSteps(
	input: unknown,
	knownIds: ReadonlySet<string> | 'any',
): readonly WorkflowTemplateStep[] {
	const raw = stepObjects(input);
	const strict = knownIds !== 'any';
	const used = new Set<string>();
	/** A request's name for a step, mapped to its index. */
	const named = new Map<string, number>();
	const ids = raw.map((step, index) => {
		const given = step.id;
		if (given !== undefined && given !== null) {
			const known =
				strict && typeof given === 'string' ? knownIds.has(given) : false;
			if (
				!isWorkflowId(given) ||
				(strict &&
					!known &&
					charCount(given) > WORKFLOW_LIMITS.maxRequestIdChars)
			)
				invalid(`step ${index + 1} id is invalid`, { step: index + 1 });
			if (named.has(given))
				invalid(`step ${index + 1} repeats the id of an earlier step`, {
					step: index + 1,
				});
			named.set(given, index);
		}
		const keep =
			isWorkflowId(given) &&
			!used.has(given) &&
			(knownIds === 'any' || knownIds.has(given));
		const id = keep ? (given as string) : newWorkflowId('step');
		used.add(id);
		return id;
	});
	let dependencies = 0;
	const steps = raw.map((step, index): WorkflowTemplateStep => {
		const after = afterOf(step.after, index, named, ids);
		dependencies += after.length;
		return {
			id: ids[index] as string,
			title: lineText(
				step.title,
				`step ${index + 1} title`,
				WORKFLOW_LIMITS.maxTitleChars,
				true,
			),
			prompt: promptText(step.prompt, `step ${index + 1} prompt`),
			icon: normalizeIcon(step.icon),
			after,
		};
	});
	if (strict && dependencies > WORKFLOW_LIMITS.maxDependencies)
		invalid(
			`a workflow has at most ${WORKFLOW_LIMITS.maxDependencies} dependencies; this one has ${dependencies}`,
			{
				field: 'after',
				size: dependencies,
				limit: WORKFLOW_LIMITS.maxDependencies,
			},
		);
	return steps;
}

/** One step's `after`, as server ids in step order. */
function afterOf(
	value: unknown,
	index: number,
	named: ReadonlyMap<string, number>,
	ids: readonly string[],
): readonly string[] {
	if (value === undefined || value === null)
		return index === 0 ? [] : [ids[index - 1] as string];
	if (!Array.isArray(value))
		invalid(`step ${index + 1} after must be a list of step ids`, {
			step: index + 1,
		});
	const waits = new Set<number>();
	for (const name of value) {
		const at = typeof name === 'string' ? named.get(name) : undefined;
		if (at === undefined || at >= index)
			invalid(
				`step ${index + 1} can wait only on steps above it, named by the id given to them`,
				{ step: index + 1, field: 'after' },
			);
		if (waits.has(at))
			invalid(`step ${index + 1} names the same step twice in after`, {
				step: index + 1,
				field: 'after',
			});
		waits.add(at);
	}
	return [...waits].sort((a, b) => a - b).map((at) => ids[at] as string);
}

function checkSerialized(
	content: Parameters<typeof serializedWorkflowSize>[0],
	rawSteps: unknown,
) {
	const size = Math.max(
		serializedWorkflowSize(content),
		requestSize(content, content.steps, Array.isArray(rawSteps) ? rawSteps : []),
	);
	if (size > WORKFLOW_LIMITS.maxSerializedBytes)
		invalid(
			`the workflow is ${size} bytes; the limit is ${WORKFLOW_LIMITS.maxSerializedBytes}`,
			{ field: 'size', size, limit: WORKFLOW_LIMITS.maxSerializedBytes },
		);
}

/**
 * Strict validation of a template for a save. `knownIds` are the step ids the
 * stored template already has (kept); `'any'` keeps every valid stored id and
 * is only for loading committed state.
 */
export function validateTemplate(
	input: unknown,
	knownIds: ReadonlySet<string> | 'any' = new Set(),
): WorkflowTemplate {
	const value =
		typeof input === 'object' && input !== null
			? (input as Record<string, unknown>)
			: invalid('template is invalid');
	const id = isWorkflowId(value.id) ? value.id : newWorkflowId('tpl');
	const template: WorkflowTemplate = {
		id,
		name: lineText(value.name, 'name', WORKFLOW_LIMITS.maxNameChars, true),
		description: lineText(
			value.description,
			'description',
			WORKFLOW_LIMITS.maxDescriptionChars,
			false,
		),
		category:
			typeof value.category === 'string'
				? value.category.trim().slice(0, WORKFLOW_LIMITS.maxCategoryChars)
				: '',
		openingPrompt: promptText(value.openingPrompt, 'opening prompt'),
		// A new template's steps all get server ids; an edited one keeps the
		// ids it already had.
		steps: validateSteps(value.steps, knownIds),
	};
	// Committed state is loaded as it was saved, without the request bounds.
	if (knownIds !== 'any') checkSerialized(template, value.steps);
	return template;
}

/** Strict validation of an agent-supplied workflow. */
export function validateWorkflowInput(
	input: {
		readonly name?: unknown;
		readonly openingPrompt?: unknown;
		readonly steps?: unknown;
	},
	/** Ids of the workflow's own steps, kept when it is changed. */
	knownIds: ReadonlySet<string> = new Set(),
): {
	readonly name: string;
	readonly openingPrompt: string;
	readonly steps: readonly WorkflowTemplateStep[];
} {
	const content = {
		name: lineText(input.name, 'name', WORKFLOW_LIMITS.maxNameChars, true),
		openingPrompt: promptText(input.openingPrompt, 'opening prompt'),
		// Any other id an agent supplies is never kept: the server assigns it.
		steps: validateSteps(input.steps, knownIds),
	};
	checkSerialized(content, input.steps);
	return content;
}

/** A fresh workflow from validated content, every step not started. */
export function instantiateWorkflow(
	content: {
		readonly name: string;
		readonly openingPrompt: string;
		readonly steps: readonly WorkflowTemplateStep[];
	},
	templateId: string | null,
	now: number,
	title = '',
	pullRequestUrl = '',
): Workflow {
	// New ids for the copy, with each step's dependencies following them.
	const fresh = new Map(
		content.steps.map((step) => [step.id, newWorkflowId('step')]),
	);
	return {
		id: newWorkflowId('wf'),
		name: content.name,
		title,
		openingPrompt: content.openingPrompt,
		templateId,
		createdAt: now,
		pullRequestUrl,
		steps: content.steps.map((step) => ({
			id: fresh.get(step.id) as string,
			title: step.title,
			prompt: step.prompt,
			icon: step.icon,
			after: step.after.map((id) => fresh.get(id) as string),
			status: 'not_started',
			note: '',
			startedAt: null,
			endedAt: null,
		})),
	};
}

/** What an agent may change of a workflow; what is left out stays. */
export interface WorkflowEdit {
	readonly name?: unknown;
	readonly title?: unknown;
	readonly pullRequestUrl?: unknown;
	/** The whole list. A step with a known id keeps what it has reported. */
	readonly steps?: unknown;
}

export function editWorkflow(workflow: Workflow, edit: WorkflowEdit): Workflow {
	const known = new Map(workflow.steps.map((step) => [step.id, step]));
	const steps =
		edit.steps === undefined
			? workflow.steps
			: stepObjects(edit.steps).map((step) => {
					const kept = known.get(step.id as string);
					return kept === undefined
						? step
						: {
								id: kept.id,
								title: step.title ?? kept.title,
								prompt: step.prompt ?? kept.prompt,
								icon: step.icon ?? kept.icon,
								after: step.after,
							};
				});
	const content = validateWorkflowInput(
		{
			name: edit.name ?? workflow.name,
			openingPrompt: workflow.openingPrompt,
			steps,
		},
		new Set(known.keys()),
	);
	return replaceSteps(
		{
			...workflow,
			name: content.name,
			title:
				edit.title === undefined
					? workflow.title
					: validateWorkflowTitle(edit.title),
			pullRequestUrl:
				edit.pullRequestUrl === undefined
					? workflow.pullRequestUrl
					: validatePullRequestUrl(edit.pullRequestUrl),
		},
		content.steps,
	);
}

export function normalizeCategoryList(input: unknown): readonly string[] {
	if (!Array.isArray(input)) return [];
	const categories: string[] = [];
	const seen = new Set<string>();
	for (const value of input) {
		if (typeof value !== 'string') continue;
		const name = value.trim().slice(0, WORKFLOW_LIMITS.maxCategoryChars);
		if (name === '' || LINE_CONTROL.test(name)) continue;
		if (seen.has(name.toLowerCase())) continue;
		if (categories.length >= WORKFLOW_LIMITS.maxCategories) break;
		seen.add(name.toLowerCase());
		categories.push(name);
	}
	return categories;
}

/** Point every template at a listed category by canonical name, or none. */
export function reconcileTemplateCategories(
	templates: readonly WorkflowTemplate[],
	categories: readonly string[],
): readonly WorkflowTemplate[] {
	const canonical = new Map(
		categories.map((name) => [name.toLowerCase(), name]),
	);
	return templates.map((template) => {
		const category = canonical.get(template.category.toLowerCase()) ?? '';
		return category === template.category
			? template
			: { ...template, category };
	});
}

/**
 * Lenient load of stored template state: anything malformed in a template
 * drops that template rather than failing the library.
 */
export function normalizeTemplateState(raw: unknown): WorkflowTemplateState {
	const value =
		typeof raw === 'object' && raw !== null
			? (raw as Record<string, unknown>)
			: {};
	const categories = normalizeCategoryList(value.categories);
	const templates: WorkflowTemplate[] = [];
	const seen = new Set<string>();
	for (const candidate of Array.isArray(value.templates)
		? value.templates
		: []) {
		try {
			const template = validateTemplate(candidate, 'any');
			if (seen.has(template.id)) continue;
			seen.add(template.id);
			templates.push(template);
			if (templates.length >= WORKFLOW_LIMITS.maxTemplates) break;
		} catch {}
	}
	const revision =
		typeof value.revision === 'number' &&
		Number.isSafeInteger(value.revision) &&
		value.revision >= 0
			? value.revision
			: 0;
	return {
		schemaVersion: WORKFLOW_TEMPLATE_SCHEMA_VERSION,
		revision,
		cursor: String(revision),
		categories,
		templates: reconcileTemplateCategories(templates, categories),
	};
}

function timeOrNull(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) && value >= 0
		? value
		: null;
}

/**
 * Validate a stored session record. Returns undefined when it is not one, so
 * the durable reader treats the file as corrupt.
 */
export function validateSessionRecord(
	raw: unknown,
): SessionWorkflowRecord | undefined {
	if (typeof raw !== 'object' || raw === null) return undefined;
	const value = raw as Record<string, unknown>;
	if (!isWorkflowId(value.sessionId)) return undefined;
	if (value.workflow === null)
		return {
			schemaVersion: WORKFLOW_RECORD_SCHEMA_VERSION,
			sessionId: value.sessionId,
			workflow: null,
		};
	const workflow = validateStoredWorkflow(value.workflow);
	if (workflow === undefined) return undefined;
	return {
		schemaVersion: WORKFLOW_RECORD_SCHEMA_VERSION,
		sessionId: value.sessionId,
		workflow,
	};
}

function validateStoredWorkflow(raw: unknown): Workflow | undefined {
	if (typeof raw !== 'object' || raw === null) return undefined;
	const value = raw as Record<string, unknown>;
	if (!isWorkflowId(value.id)) return undefined;
	if (typeof value.name !== 'string' || typeof value.openingPrompt !== 'string')
		return undefined;
	// A record written without a title has none.
	const title = value.title === undefined ? '' : value.title;
	if (typeof title !== 'string') return undefined;
	if (!Array.isArray(value.steps) || value.steps.length === 0) return undefined;
	const steps: WorkflowStep[] = [];
	const ids = new Set<string>();
	for (const [index, candidate] of value.steps.entries()) {
		if (typeof candidate !== 'object' || candidate === null) return undefined;
		const step = candidate as Record<string, unknown>;
		if (!isWorkflowId(step.id) || ids.has(step.id)) return undefined;
		if (typeof step.title !== 'string' || typeof step.prompt !== 'string')
			return undefined;
		if (!isWorkflowStepStatus(step.status)) return undefined;
		const after = storedAfter(step.after, index, steps);
		if (after === undefined) return undefined;
		ids.add(step.id);
		steps.push({
			id: step.id,
			title: step.title,
			prompt: step.prompt,
			icon: normalizeIcon(step.icon),
			after,
			status: step.status,
			note: typeof step.note === 'string' ? step.note : '',
			startedAt: timeOrNull(step.startedAt),
			endedAt: timeOrNull(step.endedAt),
		});
	}
	return {
		id: value.id,
		name: value.name,
		title,
		openingPrompt: value.openingPrompt,
		templateId: isWorkflowId(value.templateId) ? value.templateId : null,
		createdAt: timeOrNull(value.createdAt) ?? 0,
		pullRequestUrl: storedPullRequestUrl(value.pullRequestUrl),
		steps,
	};
}

function storedPullRequestUrl(value: unknown): string {
	try {
		return validatePullRequestUrl(value);
	} catch {
		return '';
	}
}

/** A workflow's own pull request address: http or https, or empty for none. */
export function validatePullRequestUrl(value: unknown): string {
	if (value === undefined || value === null || value === '') return '';
	const refuse = (): never =>
		invalid(
			`a pull request address must be an http or https address of at most ${WORKFLOW_LIMITS.maxPullRequestUrlChars} characters`,
			{ field: 'pullRequestUrl' },
		);
	if (
		typeof value !== 'string' ||
		value.length > WORKFLOW_LIMITS.maxPullRequestUrlChars
	)
		return refuse();
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return refuse();
	}
	if (
		!['http:', 'https:'].includes(url.protocol) ||
		url.username !== '' ||
		url.password !== ''
	)
		return refuse();
	return url.href;
}

/** A stored workflow with its owner, or undefined when it is not valid. */
export function validateWorkflowRecord(
	raw: unknown,
): WorkflowRecord | undefined {
	if (typeof raw !== 'object' || raw === null) return undefined;
	const value = raw as Record<string, unknown>;
	const owner = storedOwner(value.owner);
	const workflow = validateStoredWorkflow(value.workflow);
	if (owner === undefined || workflow === undefined) return undefined;
	return {
		schemaVersion: WORKFLOW_RECORD_SCHEMA_VERSION,
		owner,
		projectId: typeof value.projectId === 'string' ? value.projectId : '',
		endedAt: timeOrNull(value.endedAt),
		workflow,
	};
}

function storedOwner(raw: unknown): WorkflowOwner | undefined {
	if (typeof raw !== 'object' || raw === null) return undefined;
	const value = raw as Record<string, unknown>;
	if (value.kind === 'terminal' && isWorkflowId(value.sessionId))
		return { kind: 'terminal', sessionId: value.sessionId };
	if (value.kind === 'bot' && isWorkflowId(value.botId))
		return { kind: 'bot', botId: value.botId };
	return undefined;
}

/**
 * A stored step's dependencies. A record written before steps had them reads
 * as waiting on the step above (ADR-0128). Undefined when they are not valid,
 * so the record is treated as corrupt.
 */
function storedAfter(
	value: unknown,
	index: number,
	earlier: readonly WorkflowStep[],
): readonly string[] | undefined {
	if (value === undefined)
		return index === 0 ? [] : [(earlier[index - 1] as WorkflowStep).id];
	if (!Array.isArray(value)) return undefined;
	const positions = new Map(earlier.map((step, at) => [step.id, at]));
	const waits = new Set<number>();
	for (const id of value) {
		const at = typeof id === 'string' ? positions.get(id) : undefined;
		if (at === undefined || waits.has(at)) return undefined;
		waits.add(at);
	}
	return [...waits]
		.sort((a, b) => a - b)
		.map((at) => (earlier[at] as WorkflowStep).id);
}
