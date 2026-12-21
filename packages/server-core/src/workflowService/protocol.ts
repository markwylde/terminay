import { storageFailure } from '../storageFailure.js';
import { type JsonValue, protocolError } from '@terminay/protocol';
import { withinClientBoundary } from '../appWindows/mirror.js';
import { assertBotAuthority } from '../botService/authority.js';
import { MCP_PRINCIPAL } from '../mcpPrincipal.js';
import type {
	CommandRequest,
	OperationRegistries,
	OrderedEventJournalLike,
	QueryRequest,
	RequestContext,
} from '../types.js';
import { isWorkflowServiceError, WorkflowServiceError } from './errors.js';
import { workflowLaunchText, workflowResumeText } from './launchText.js';
import {
	editWorkflow,
	instantiateWorkflow,
	isWorkflowId,
	isWorkflowStepStatus,
	validatePullRequestUrl,
	validateWorkflowInput,
	validateWorkflowTitle,
} from './normalize.js';
import { finishedAt } from './steps.js';
import type { WorkflowStore } from './store.js';
import type { WorkflowTemplateRepository } from './templateRepository.js';
import type {
	SessionWorkflowView,
	WorkflowOwner,
	WorkflowTemplateApplyResult,
	WorkflowTemplateCommand,
} from './types.js';

export const WORKFLOW_OPERATIONS = Object.freeze({
	templatesGet: 'workflows.templates.get',
	templatesUpsert: 'workflows.templates.upsert',
	templatesRemove: 'workflows.templates.remove',
	templatesReorder: 'workflows.templates.reorder',
	templatesReplace: 'workflows.templates.replace',
	list: 'workflows.list',
	get: 'workflows.get',
	/** One owner's open workflows, or a page of a bot's. */
	owned: 'workflows.owned',
	launch: 'workflow.launch',
	resume: 'workflow.resume',
	create: 'workflow.create',
	update: 'workflow.update',
	updateStep: 'workflow.update-step',
	setTitle: 'workflow.set-title',
	remove: 'workflow.remove',
} as const);

export const WORKFLOW_EVENTS = Object.freeze({
	/** Carries the new revision only; clients refetch the templates. */
	templatesChanged: 'workflows.templates.changed',
	/** Carries ids and a state only; clients refetch through
	 * `workflows.get`, which applies their boundary. */
	changed: 'workflows.changed',
} as const);

/** How long Home lists a workflow after it finished or ended. */
const RECENT_MS = 24 * 60 * 60 * 1000;
/** A bot's workflows in one answer. */
const OWNED_PAGE = 50;

/** The exact terminal a workflow command names. */
export interface WorkflowTarget {
	readonly serverId: string;
	readonly projectId: string;
	readonly sessionId: string;
}

export interface WorkflowOperationRegistryOptions {
	readonly serverId: string;
	readonly templates: WorkflowTemplateRepository;
	readonly store: WorkflowStore;
	readonly eventJournal: OrderedEventJournalLike;
	/** The project a running session is in now; undefined when not running. */
	readonly sessionProject: (sessionId: string) => string | undefined;
	/**
	 * Type one line of text into the target terminal, in short chunks and
	 * never as a paste, then press Enter once on its own; stop when the
	 * request is cancelled.
	 */
	readonly typeText: (
		request: CommandRequest,
		target: WorkflowTarget,
		text: string,
	) => Promise<void> | void;
}

export interface WorkflowOperationRegistry {
	readonly operations: OperationRegistries;
	/** Stop publishing store changes. */
	readonly dispose: () => void;
}

/**
 * Server operations for workflow templates and the workflows of terminal
 * sessions (ADR-0097). Terminay records progress; it never runs a step. The
 * only text it types is built here from a template or workflow plus a fixed
 * instruction, never taken from a client.
 */
export function createWorkflowOperationRegistry(
	options: WorkflowOperationRegistryOptions,
): WorkflowOperationRegistry {
	const { templates, store } = options;
	const stop = store.onChange((change) => {
		// Journal events reach every subscriber whatever its authority, so
		// they carry only whose it is, its id and its state.
		options.eventJournal.append(WORKFLOW_EVENTS.changed, {
			workflowId: change.id,
			...(change.owner.kind === 'terminal'
				? { sessionId: change.owner.sessionId }
				: { botId: change.owner.botId }),
			state: change.state,
		});
	});

	const operations: OperationRegistries = {
		queries: {
			[WORKFLOW_OPERATIONS.templatesGet]: async () =>
				asJson(await templates.load()),
			[WORKFLOW_OPERATIONS.list]: list,
			[WORKFLOW_OPERATIONS.get]: get,
			[WORKFLOW_OPERATIONS.owned]: owned,
		},
		commands: {
			[WORKFLOW_OPERATIONS.templatesUpsert]: (request) =>
				applyTemplates(request, (payload) => ({
					type: 'upsert',
					template: payload.template,
				})),
			[WORKFLOW_OPERATIONS.templatesRemove]: (request) =>
				applyTemplates(request, (payload) => ({
					type: 'remove',
					templateId: boundedId(payload.templateId, 'template id'),
				})),
			[WORKFLOW_OPERATIONS.templatesReorder]: (request) =>
				applyTemplates(request, (payload) => ({
					type: 'reorder',
					templateIds: arrayOf(payload.templateIds, 'template ids'),
					...optionalCategories(payload),
				})),
			[WORKFLOW_OPERATIONS.templatesReplace]: (request) =>
				applyTemplates(request, (payload) => ({
					type: 'replace',
					templates: arrayOf(payload.templates, 'templates'),
					...optionalCategories(payload),
				})),
			[WORKFLOW_OPERATIONS.launch]: launch,
			[WORKFLOW_OPERATIONS.resume]: resume,
			[WORKFLOW_OPERATIONS.create]: create,
			[WORKFLOW_OPERATIONS.update]: update,
			[WORKFLOW_OPERATIONS.updateStep]: updateStep,
			[WORKFLOW_OPERATIONS.setTitle]: setTitle,
			[WORKFLOW_OPERATIONS.remove]: remove,
		},
		policies: {
			[WORKFLOW_OPERATIONS.templatesGet]: { scope: 'read' },
			[WORKFLOW_OPERATIONS.list]: { scope: 'read' },
			[WORKFLOW_OPERATIONS.get]: { scope: 'read' },
			[WORKFLOW_OPERATIONS.owned]: { scope: 'read' },
			[WORKFLOW_OPERATIONS.templatesUpsert]: { scope: 'write' },
			[WORKFLOW_OPERATIONS.templatesRemove]: { scope: 'write' },
			[WORKFLOW_OPERATIONS.templatesReorder]: { scope: 'write' },
			[WORKFLOW_OPERATIONS.templatesReplace]: { scope: 'write' },
			[WORKFLOW_OPERATIONS.launch]: { scope: 'write' },
			[WORKFLOW_OPERATIONS.resume]: { scope: 'write' },
			[WORKFLOW_OPERATIONS.create]: { scope: 'write' },
			[WORKFLOW_OPERATIONS.update]: { scope: 'write' },
			[WORKFLOW_OPERATIONS.updateStep]: { scope: 'write' },
			[WORKFLOW_OPERATIONS.setTitle]: { scope: 'write' },
			[WORKFLOW_OPERATIONS.remove]: { scope: 'write' },
		},
	};

	return { operations, dispose: stop };

	function visible(context: RequestContext, sessionId: string): boolean {
		const projectId = options.sessionProject(sessionId);
		return (
			projectId !== undefined &&
			withinClientBoundary(context, { projectId, terminalSessionId: sessionId })
		);
	}

	/** Whether this caller may see a workflow (ADR-0221). */
	function canSee(context: RequestContext, view: SessionWorkflowView): boolean {
		if (view.owner.kind === 'bot') return canUseBots(context);
		if (view.endedAt === null) return visible(context, view.sessionId);
		return withinClientBoundary(context, {
			projectId: view.projectId,
			terminalSessionId: view.sessionId,
		});
	}

	/** A client that may use bots, or MCP, whose tools check the reach of the
	 * agent that called them before they ask (ADR-0228). */
	function canUseBots(context: RequestContext): boolean {
		if (
			context.clientId === MCP_PRINCIPAL.clientId &&
			context.connectionId === MCP_PRINCIPAL.connectionId
		)
			return true;
		try {
			assertBotAuthority(context);
			return true;
		} catch {
			return false;
		}
	}

	/**
	 * Without `owners`, one workflow for each running terminal, which is all an
	 * older client can read. With it, every open terminal workflow, and the
	 * bots' and ended ones that Home still lists. With `all`, everything.
	 */
	async function list(request: QueryRequest): Promise<JsonValue> {
		const seen = store
			.list()
			.filter((view) => canSee(request.context, view));
		const asked = objectPayload(request.envelope.payload);
		if (asked.all === true)
			return asJson({ workflows: seen.map(withoutPrompts) });
		if (asked.owners === true) {
			const since = Date.now() - RECENT_MS;
			return asJson({
				workflows: seen.flatMap((view) => {
					if (view.owner.kind === 'terminal' && view.endedAt === null)
						return [view];
					const over =
						view.endedAt ??
						(view.state === 'attached' ? finishedAt(view.workflow) : null);
					return over === null || over > since ? [withoutPrompts(view)] : [];
				}),
			});
		}
		const bySession = new Map<string, SessionWorkflowView>();
		for (const view of seen) {
			if (view.owner.kind !== 'terminal' || view.endedAt !== null) continue;
			const other = bySession.get(view.sessionId);
			if (other === undefined || isOpenWork(view) || !isOpenWork(other))
				bySession.set(view.sessionId, view);
		}
		return asJson({ workflows: [...bySession.values()] });
	}

	/** One workflow by its id, or the one a terminal's agent means. */
	async function get(request: QueryRequest): Promise<JsonValue> {
		try {
			const payload = objectPayload(request.envelope.payload);
			const workflowId = optionalId(payload.workflowId, 'workflow id');
			if (payload.terminalSessionId === undefined && workflowId !== undefined)
				return asJson(byId(request.context, workflowId));
			const sessionId = boundedId(
				payload.terminalSessionId,
				'terminal session id',
			);
			if (!visible(request.context, sessionId))
				throw notFound('that terminal is unavailable');
			const open = store.openOf({ kind: 'terminal', sessionId });
			const only = open.length === 1 ? open[0] : undefined;
			if (
				workflowId === undefined &&
				(open.length === 0 || only?.state === 'unrestorable')
			)
				return asJson(only ?? { sessionId, state: 'none' });
			const workflow = store.resolve(
				{ kind: 'terminal', sessionId },
				workflowId === undefined ? {} : { workflowId },
			);
			return asJson(store.get(workflow.id));
		} catch (error) {
			throw toProtocolError(error);
		}
	}

	/** A terminal's open workflows, or a page of a bot's, unfinished first. */
	async function owned(request: QueryRequest): Promise<JsonValue> {
		try {
			const payload = objectPayload(request.envelope.payload);
			if (payload.botId !== undefined) {
				assertBotAuthority(request.context);
				const offset =
					typeof payload.offset === 'number' &&
					Number.isSafeInteger(payload.offset) &&
					payload.offset > 0
						? payload.offset
						: 0;
				const all = botWorkflows(
					store,
					boundedId(payload.botId, 'bot id'),
				);
				const next = offset + OWNED_PAGE;
				return asJson({
					workflows: all.slice(offset, next).map(withoutPrompts),
					unfinished: all.filter(isOpenWork).length,
					...(next < all.length ? { next } : {}),
				});
			}
			const sessionId = boundedId(
				payload.terminalSessionId,
				'terminal session id',
			);
			if (!visible(request.context, sessionId))
				throw notFound('that terminal is unavailable');
			return asJson({
				workflows: store.openOf({ kind: 'terminal', sessionId }),
			});
		} catch (error) {
			throw toProtocolError(error);
		}
	}

	async function applyTemplates(
		request: CommandRequest,
		build: (
			payload: Readonly<Record<string, JsonValue>>,
		) => WorkflowTemplateCommand,
	): Promise<{ readonly result: JsonValue; readonly revision: number }> {
		try {
			const command = build(objectPayload(request.envelope.payload));
			const outcome: WorkflowTemplateApplyResult = await templates.apply({
				command,
				commandId: request.envelope.commandId,
				...(request.envelope.expectedRevision === undefined
					? {}
					: { expectedRevision: request.envelope.expectedRevision }),
			});
			if (!outcome.ok)
				throw protocolError('conflict', outcome.conflict.message, {
					details: {
						currentRevision: outcome.conflict.currentRevision,
						currentCursor: outcome.conflict.currentCursor,
					},
					retryable: true,
				});
			options.eventJournal.append(WORKFLOW_EVENTS.templatesChanged, {
				revision: outcome.revision,
				cursor: outcome.cursor,
			});
			return { result: asJson(outcome.state), revision: outcome.revision };
		} catch (error) {
			throw toProtocolError(error);
		}
	}

	/** The exact terminal a command names, refused unless it is running in
	 * that project and inside the caller's boundary. */
	function target(request: CommandRequest): WorkflowTarget {
		const payload = objectPayload(objectPayload(request.envelope.payload).target);
		if (payload.serverId !== options.serverId)
			throw notFound('that terminal is not on this server');
		const projectId = boundedId(payload.projectId, 'project id');
		const sessionId = boundedId(payload.sessionId, 'session id');
		if (
			options.sessionProject(sessionId) !== projectId ||
			!withinClientBoundary(request.context, {
				projectId,
				terminalSessionId: sessionId,
			})
		)
			// The same answer as for a terminal that does not exist.
			throw notFound('that terminal is unavailable');
		return { serverId: options.serverId, projectId, sessionId };
	}

	/** A workflow by its id alone, whoever owns it and whether it has ended. One
	 * this caller may not see is one that does not exist. */
	function byId(
		context: RequestContext,
		workflowId: string,
	): SessionWorkflowView {
		const view = store.get(workflowId);
		if (view === undefined || !canSee(context, view))
			throw new WorkflowServiceError(
				'no_workflow',
				'that workflow is unavailable',
			);
		return view;
	}

	/** The id of the workflow a command changes: named by its id alone, or one
	 * of the open ones of the terminal it names. */
	function addressed(
		request: CommandRequest,
		stepId?: string,
	): string {
		const { workflowId } = namedWorkflow(request);
		if (
			workflowId !== undefined &&
			objectPayload(request.envelope.payload).target === undefined
		)
			return byId(request.context, workflowId).id;
		return store.resolve(terminalOwner(target(request)), {
			...(workflowId === undefined ? {} : { workflowId }),
			...(stepId === undefined ? {} : { stepId }),
		}).id;
	}

	async function launch(request: CommandRequest): Promise<JsonValue> {
		try {
			const payload = objectPayload(request.envelope.payload);
			const where = target(request);
			const templateId = boundedId(payload.templateId, 'template id');
			const replaceWorkflowId = optionalId(
				payload.replaceWorkflowId,
				'workflow id',
			);
			const template = await templates.template(templateId);
			// The terminal may have moved, or ended, while the template was read:
			// authorise it again before anything changes.
			target(request);
			if (template === undefined)
				throw new WorkflowServiceError(
					'template_not_found',
					'that workflow template no longer exists',
					{ templateId },
				);
			// Everything that can refuse is checked before anything changes.
			const owner = terminalOwner(where);
			const workflow = instantiateWorkflow(template, template.id, Date.now());
			const text = workflowLaunchText(
				template.openingPrompt,
				store
					.openOf(owner)
					.some((view) => isOpenWork(view) && view.id !== replaceWorkflowId)
					? workflow.id
					: undefined,
			);
			const view = store.create(owner, workflow, replaceWorkflowId);
			await options.typeText(request, where, text);
			return asJson(view);
		} catch (error) {
			throw toProtocolError(error);
		}
	}

	async function resume(request: CommandRequest): Promise<JsonValue> {
		try {
			const where = target(request);
			const owner = terminalOwner(where);
			const workflow = store.resolve(owner, namedWorkflow(request));
			const several = store.openOf(owner).filter(isOpenWork).length > 1;
			const text = workflowResumeText(
				workflow.openingPrompt,
				several ? workflow.id : undefined,
			);
			await options.typeText(request, where, text);
			return asJson(store.get(workflow.id) ?? null);
		} catch (error) {
			throw toProtocolError(error);
		}
	}

	async function create(request: CommandRequest): Promise<JsonValue> {
		try {
			const payload = objectPayload(request.envelope.payload);
			const where = target(request);
			const replaceWorkflowId = optionalId(
				payload.replaceWorkflowId,
				'workflow id',
			);
			const templateId = optionalId(payload.templateId, 'template id');
			const title = validateWorkflowTitle(payload.title);
			const pullRequestUrl = validatePullRequestUrl(payload.pullRequestUrl);
			const owner = terminalOwner(where);
			if (templateId === undefined) {
				const content = validateWorkflowInput(objectPayload(payload.workflow));
				const workflow = instantiateWorkflow(
					content,
					null,
					Date.now(),
					title,
					pullRequestUrl,
				);
				return asJson(store.create(owner, workflow, replaceWorkflowId));
			}
			if (payload.workflow !== undefined && payload.workflow !== null)
				throw new WorkflowServiceError(
					'invalid_workflow',
					'give a template id or a workflow, not both',
				);
			// A copy of the template, as a launch makes, but nothing is typed:
			// the caller is the agent that will work through it.
			const template = await templates.template(templateId);
			// The terminal may have moved, or ended, while the template was read.
			target(request);
			if (template === undefined)
				throw new WorkflowServiceError(
					'template_not_found',
					'that workflow template does not exist',
					{ templateId },
				);
			const workflow = instantiateWorkflow(
				template,
				template.id,
				Date.now(),
				title,
				pullRequestUrl,
			);
			return asJson(store.create(owner, workflow, replaceWorkflowId));
		} catch (error) {
			throw toProtocolError(error);
		}
	}

	async function updateStep(request: CommandRequest): Promise<JsonValue> {
		try {
			const payload = objectPayload(request.envelope.payload);
			const stepId = boundedId(payload.stepId, 'step id');
			if (!isWorkflowStepStatus(payload.status))
				throw new WorkflowServiceError(
					'invalid_workflow',
					'status must be not_started, running, done, failed, needs_input or skipped',
					{ field: 'status' },
				);
			const expected = payload.expectedStatus;
			if (expected !== undefined && !isWorkflowStepStatus(expected))
				throw new WorkflowServiceError(
					'invalid_workflow',
					'expectedStatus must be a step status',
					{ field: 'expectedStatus' },
				);
			return asJson(
				store.updateStep(
					addressed(request, stepId),
					stepId,
					payload.status,
					payload.note,
					expected,
				),
			);
		} catch (error) {
			throw toProtocolError(error);
		}
	}

	async function update(request: CommandRequest): Promise<JsonValue> {
		try {
			const payload = objectPayload(request.envelope.payload);
			boundedId(payload.workflowId, 'workflow id');
			const id = addressed(request);
			return asJson(
				store.change(id, (workflow) => editWorkflow(workflow, payload)),
			);
		} catch (error) {
			throw toProtocolError(error);
		}
	}

	async function setTitle(request: CommandRequest): Promise<JsonValue> {
		try {
			const payload = objectPayload(request.envelope.payload);
			boundedId(payload.workflowId, 'workflow id');
			// Clearing is an empty title, never a missing one.
			if (typeof payload.title !== 'string')
				throw new WorkflowServiceError(
					'invalid_workflow',
					'title must be text',
					{ field: 'title' },
				);
			const title = validateWorkflowTitle(payload.title);
			const id = addressed(request);
			return asJson(
				store.change(id, (workflow) =>
					workflow.title === title ? workflow : { ...workflow, title },
				),
			);
		} catch (error) {
			throw toProtocolError(error);
		}
	}

	async function remove(request: CommandRequest): Promise<JsonValue> {
		try {
			const payload = objectPayload(request.envelope.payload);
			const workflowId = optionalId(payload.workflowId, 'workflow id');
			if (payload.target === undefined && workflowId !== undefined) {
				store.remove(byId(request.context, workflowId).id);
				return asJson({ workflowId, state: 'none' });
			}
			const where = target(request);
			const open = store.openOf(terminalOwner(where));
			// Named by its id, or, from an older client, the one it was shown.
			const view =
				workflowId === undefined
					? (open.filter(isOpenWork).at(-1) ?? open.at(-1))
					: open.find((each) => each.id === workflowId);
			if (view === undefined && workflowId !== undefined)
				throw new WorkflowServiceError(
					'no_workflow',
					'that workflow is not on this terminal',
				);
			if (view !== undefined) store.remove(view.id);
			return asJson({ sessionId: where.sessionId, state: 'none' });
		} catch (error) {
			throw toProtocolError(error);
		}
	}
}

function terminalOwner(where: WorkflowTarget): WorkflowOwner {
	return { kind: 'terminal', sessionId: where.sessionId };
}

function namedWorkflow(request: CommandRequest): {
	readonly workflowId?: string;
} {
	const workflowId = optionalId(
		objectPayload(request.envelope.payload).workflowId,
		'workflow id',
	);
	return workflowId === undefined ? {} : { workflowId };
}

function isOpenWork(view: SessionWorkflowView): boolean {
	return view.state === 'attached' && view.unfinished;
}

/** A bot's workflows: unfinished first, then finished, newest first in each. */
export function botWorkflows(
	store: WorkflowStore,
	botId: string,
): SessionWorkflowView[] {
	const all = store.openOf({ kind: 'bot', botId }).reverse();
	return [
		...all.filter((view) => isOpenWork(view) || view.state !== 'attached'),
		...all.filter((view) => view.state === 'attached' && !view.unfinished),
	];
}

/** A view for a list: prompts are read with the workflow itself. */
function withoutPrompts(view: SessionWorkflowView): SessionWorkflowView {
	if (view.state !== 'attached') return view;
	return {
		...view,
		workflow: {
			...view.workflow,
			openingPrompt: '',
			steps: view.workflow.steps.map((step) => ({ ...step, prompt: '' })),
		},
	};
}

function objectPayload(
	value: JsonValue | undefined,
): Readonly<Record<string, JsonValue>> {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? value
		: {};
}

function arrayOf(value: JsonValue | undefined, name: string): JsonValue[] {
	if (!Array.isArray(value))
		throw new WorkflowServiceError('invalid_workflow', `${name} must be a list`);
	return value;
}

function optionalCategories(
	payload: Readonly<Record<string, JsonValue>>,
): { readonly categories?: JsonValue[] } {
	return payload.categories === undefined
		? {}
		: { categories: arrayOf(payload.categories, 'categories') };
}

function boundedId(value: JsonValue | undefined, name: string): string {
	if (!isWorkflowId(value))
		throw new WorkflowServiceError('invalid_workflow', `${name} is invalid`);
	return value;
}

function optionalId(
	value: JsonValue | undefined,
	name: string,
): string | undefined {
	return value === undefined || value === null
		? undefined
		: boundedId(value, name);
}

function notFound(message: string): Error {
	return protocolError('not_found', message) as unknown as Error;
}

function asJson(value: unknown): JsonValue {
	return value as JsonValue;
}

/**
 * Map a workflow refusal onto the protocol. The workflow code travels as
 * `details.reason`, with the id it names, so an MCP caller receives it intact.
 */
export function toProtocolError(error: unknown): unknown {
	// The dispatcher names a write the storage refused (ADR-0150).
	if (!isWorkflowServiceError(error) || storageFailure(error)) return error;
	const code =
		error.code === 'invalid_workflow'
			? 'validation'
			: error.code === 'template_not_found' ||
					error.code === 'no_workflow' ||
					error.code === 'step_not_found' ||
					error.code === 'unauthorized_target'
				? 'not_found'
				: error.code === 'step_blocked' ||
						error.code === 'step_changed'
					? 'conflict'
					: 'internal';
	const details =
		typeof error.details === 'object' && error.details !== null
			? (error.details as Record<string, JsonValue>)
			: {};
	return protocolError(code, error.message, {
		details: { ...details, reason: error.code },
	});
}
