import { createHash } from 'node:crypto';
import type {
	BotSourceTest,
	BotTrigger,
	BotTriggerDraft,
} from '@terminay/protocol';
import { utf8 } from './messages.js';
import type { BotService } from './service.js';
import { BotError, text } from './store.js';
import { checkFields } from './toolArguments.js';
import { triggerId, triggerSubstance } from './triggerState.js';

const string = { type: 'string' };
const revision = {
	type: 'integer',
	minimum: 0,
	description: 'The revision you read on this trigger.',
};
const schema = <P extends Record<string, unknown>>(
	properties: P,
	required: string[] = [],
) => ({
	type: 'object',
	properties,
	required,
	additionalProperties: false,
});
const match = {
	type: 'object',
	properties: {
		kind: { enum: ['changed', 'contains', 'regex', 'exit', 'items'] },
		text: string,
		repeat: { type: 'boolean' },
		code: { type: 'integer' },
		items: string,
		identity: string,
		initial: { enum: ['process', 'baseline'] },
	},
	required: ['kind'],
	additionalProperties: false,
};
const network = {
	url: string,
	headers: { type: 'object', additionalProperties: { type: 'string' } },
};
const periodic = {
	intervalMs: { type: 'integer', minimum: 60000 },
	timeoutMs: { type: 'integer', minimum: 1000, maximum: 300000 },
};
const condition = {
	oneOf: [
		schema(
			{
				kind: { const: 'once' },
				at: {
					type: 'integer',
					minimum: 0,
					description: 'Unix time in milliseconds.',
				},
			},
			['kind', 'at'],
		),
		schema(
			{
				kind: { const: 'every' },
				intervalMs: { type: 'integer', minimum: 60000 },
			},
			['kind', 'intervalMs'],
		),
		schema(
			{
				kind: { const: 'cron' },
				cron: {
					type: 'string',
					description: 'Five-field cron in the server time zone.',
				},
			},
			['kind', 'cron'],
		),
		schema(
			{
				kind: { const: 'command' },
				command: string,
				cwd: string,
				...periodic,
				match,
			},
			['kind', 'command', 'intervalMs', 'match'],
		),
		schema(
			{
				kind: { const: 'http' },
				...network,
				...periodic,
				select: string,
				match,
			},
			['kind', 'url', 'intervalMs'],
		),
		schema({ kind: { const: 'sse' }, ...network, eventName: string }, [
			'kind',
			'url',
		]),
		schema(
			{
				kind: { const: 'files' },
				path: string,
				recursive: { type: 'boolean' },
				include: string,
				exclude: string,
				debounceMs: { type: 'integer', minimum: 0, maximum: 60000 },
			},
			['kind', 'path'],
		),
	],
};
const draft = schema(
	{
		recovery: {
			enum: ['skip', 'once', 'replay', 'ignore-gap', 'recover-available'],
		},
		name: string,
		enabled: { type: 'boolean' },
		prompt: string,
		condition,
		startupRetries: {
			type: 'integer',
			minimum: 0,
			maximum: 3,
			description:
				'How many times a run retries a temporary startup failure. Default 3.',
		},
		onNeedsHuman: {
			enum: ['pause', 'keep-running'],
			description:
				'While the user owes this trigger an action: pause it (default) or keep running.',
		},
		gate: {
			type: 'string',
			maxLength: 4096,
			description:
				'Optional path of a script in your container (absolute, or relative to /home/bot). It runs, with a 30-second limit, each time this trigger fires and before any AI session starts. If it prints any text to stdout, the run is skipped and that text is recorded as the reason. If it prints nothing and exits 0, the run starts. If it is broken (missing, non-zero exit with no output, or over its limit) the run starts anyway with a note so you can repair it. Run now ignores the gate. Add a gate whenever a cheap, read-only check can tell that a run would have nothing to do: it prevents wasteful AI sessions. Send an empty string to remove it.',
		},
		threadId: {
			type: 'string',
			maxLength: 24,
			description:
				"Optional ID of a message in your own chat whose thread this trigger's runs work in. Their briefing tells them to post there, their Terminay actions are recorded there, and a needs-human report posts there, instead of filling the top level. Set it whenever the trigger follows up work that has a thread. A reply's ID names its thread. If that message is deleted, runs work top-level. Send an empty string to remove it.",
		},
	},
	['name', 'enabled', 'prompt', 'condition'],
);

const CUT_NOTE =
	'Text shown beside a ...Bytes count is cut, and headers with only headersBytes are left out: read them in full with triggers_get (part condition, gate or status) before repeating any in a draft.';
export const BOT_TRIGGER_TOOLS = [
	{
		name: 'triggers_test',
		description:
			'Execute a source test in your container, without AI sessions or changing observation memory. Commands may have side effects.',
		inputSchema: schema({ condition, triggerId: string }, ['condition']),
	},
	{
		name: 'triggers_memory',
		description: 'Read up to 25 remembered item IDs; offset pagination.',
		inputSchema: schema(
			{ triggerId: string, offset: { type: 'integer', minimum: 0 } },
			['triggerId'],
		),
	},
	{
		name: 'triggers_reset',
		description:
			'Reset observation memory. Explicit confirmed=true required: existing items may run again.',
		inputSchema: schema(
			{ triggerId: string, confirmed: { type: 'boolean' }, revision },
			['triggerId', 'confirmed', 'revision'],
		),
	},
	{
		name: 'triggers_retry',
		description: 'Retry a failed/blocked source or event dispatch.',
		inputSchema: schema({ triggerId: string, revision }, [
			'triggerId',
			'revision',
		]),
	},
	{
		name: 'triggers_list',
		description:
			`List/search your own trigger metadata without prompts, each with its own revision. Default 10, max 25; paginate. Re-list if a cursor is refused. ${CUT_NOTE}`,
		inputSchema: schema({
			cursor: string,
			limit: { type: 'integer', minimum: 1, maximum: 25 },
			search: string,
		}),
	},
	{
		name: 'triggers_get',
		description:
			`Read one of your triggers, with its revision, and a bounded slice of one part: prompt (default), condition (as JSON), gate, or status (health and blocker, as JSON). Follow nextCursor, with the same part, for the rest. ${CUT_NOTE}`,
		inputSchema: schema(
			{
				triggerId: string,
				part: { enum: ['prompt', 'condition', 'gate', 'status'] },
				cursor: string,
			},
			['triggerId'],
		),
	},
	{
		name: 'triggers_create',
		description:
			'Create a trigger for your bot. Takes no revision. A name one of your triggers already has is refused with its ID. Maximum 50 triggers; intervals must be at least 1 minute. Give the trigger a gate (see draft.gate) whenever a cheap script can tell that a run would have nothing to do, so it does not start wasteful AI sessions. When it follows up work that has a thread, give it that thread (see draft.threadId) so its runs post and act there.',
		inputSchema: schema({ draft }, ['draft']),
	},
	{
		name: 'triggers_update',
		description:
			`Replace your trigger definition with a complete draft, using its revision. Use triggers_enable for a simple enable/disable. The draft replaces the gate and the threadId too: repeat them to keep them. Give the trigger a gate (see draft.gate) whenever a cheap script can tell that a run would have nothing to do, so it does not start wasteful AI sessions. ${CUT_NOTE}`,
		inputSchema: schema({ triggerId: string, revision, draft }, [
			'triggerId',
			'revision',
			'draft',
		]),
	},
	{
		name: 'triggers_delete',
		description:
			'Delete your trigger and cancel its pending firing, using its revision. Already running work is not undone.',
		inputSchema: schema({ triggerId: string, revision }, [
			'triggerId',
			'revision',
		]),
	},
	{
		name: 'triggers_enable',
		description:
			'Enable or disable your trigger using its revision. Disabling cancels pending firings.',
		inputSchema: schema(
			{ triggerId: string, enabled: { type: 'boolean' }, revision },
			['triggerId', 'enabled', 'revision'],
		),
	},
	{
		name: 'triggers_preview',
		description:
			'Validate a condition and preview its next five dates in the server time zone. Event triggers have no scheduled dates.',
		inputSchema: schema({ condition }, ['condition']),
	},
	{
		name: 'triggers_run',
		description:
			'Run your trigger now as an independent session, even if disabled. Use its revision; inspect after a conflict rather than retrying blindly.',
		inputSchema: schema({ triggerId: string, revision }, [
			'triggerId',
			'revision',
		]),
	},
] as const;

const conditions = new Map(
	condition.oneOf.map((variant) => [
		variant.properties.kind.const as string,
		variant,
	]),
);
/** Field names against the listed variant; the trigger service validates values. */
function parseCondition(value: unknown): unknown {
	const kinds = `kind must be one of: ${[...conditions.keys()].join(', ')}`;
	if (!value || typeof value !== 'object' || Array.isArray(value))
		throw new BotError(
			'validation',
			`Invalid condition: it must be an object, not ${Array.isArray(value) ? 'an array' : `a ${value === null ? 'null' : typeof value}`}; ${kinds}`,
		);
	const kind = (value as Record<string, unknown>).kind;
	// A summary's cut text must not be stored as if it were whole.
	const { match: matched } = value as { match?: object };
	const cutField = Object.keys({ ...value, ...matched }).find((key) =>
		key.endsWith('Bytes'),
	);
	if (cutField)
		throw new BotError(
			'validation',
			`Invalid condition: ${cutField} marks a value cut in a summary. Read the whole condition with triggers_get part condition.`,
		);
	// Project events are refused by the service, with what to use instead.
	if (kind === 'event')
		return checkFields('condition', value, ['kind', 'event'], []);
	const variant = typeof kind === 'string' ? conditions.get(kind) : undefined;
	if (!variant) throw new BotError('validation', `Invalid condition: ${kinds}`);
	return checkFields(
		`${kind as string} condition`,
		value,
		[
			...Object.keys(variant.properties),
			// Read back with a periodic source; the service sets it again.
			...(kind === 'command' || kind === 'http' ? ['anchor'] : []),
		],
		variant.required,
	);
}
function parseDraft(value: unknown): BotTriggerDraft {
	const d = checkFields(
		'draft',
		value,
		Object.keys(draft.properties),
		draft.required,
	);
	parseCondition(d.condition);
	// BotTriggers owns all value validation and normalization, shared with the UI.
	return d as unknown as BotTriggerDraft;
}
/** A summary this size leaves room for a list page or a detail slice. */
const SUMMARY_BYTES = 4096;
const FIRING_BYTES = 2048;
/** Tried in turn, until the value fits. */
const TEXT_LIMITS = [1024, 256, 64, 16];
/** Names, IDs and keywords: all short, and no use in part. */
const WHOLE = new Set(
	'name triggerName id botId triggerId sessionId generation threadId kind state cause recovery onNeedsHuman initial notice origin outcome'.split(
		' ',
	),
);
function cutText(value: unknown, limit: number): unknown {
	if (!value || typeof value !== 'object') return value;
	return Object.fromEntries(
		Object.entries(value).flatMap(([key, field]): [string, unknown][] => {
			// Half a header set reads as the whole one, so it is left out.
			if (key === 'headers') {
				const size = Buffer.byteLength(JSON.stringify(field));
				return size > limit ? [['headersBytes', size]] : [[key, field]];
			}
			if (typeof field !== 'string' || WHOLE.has(key))
				return [[key, cutText(field, limit)]];
			const size = Buffer.byteLength(field);
			return size > limit
				? [
						[key, utf8(field, limit)],
						[`${key}Bytes`, size],
					]
				: [[key, field]];
		}),
	);
}
/** `value` with its long text cut, each beside its full size in bytes. */
function compact(value: object, bytes: number): unknown {
	let shown: unknown = value;
	for (const limit of TEXT_LIMITS) {
		shown = cutText(value, limit);
		if (Buffer.byteLength(JSON.stringify(shown)) <= bytes) break;
	}
	return shown;
}
function summary(trigger: BotTrigger) {
	const {
		prompt,
		botId: _botId,
		evaluatedThrough: _evaluated,
		...metadata
	} = trigger;
	return compact(
		{ ...metadata, promptBytes: Buffer.byteLength(prompt) },
		SUMMARY_BYTES,
	) as Record<string, unknown>;
}
/** What `triggers_get` reads in slices. */
const PARTS = {
	prompt: (t: BotTrigger) => t.prompt,
	condition: (t: BotTrigger) => JSON.stringify(t.condition),
	gate: (t: BotTrigger) => t.gate ?? '',
	status: (t: BotTrigger) =>
		JSON.stringify({
			health: t.health,
			blocker: t.blocker,
			unsupported: t.unsupported,
		}),
};

/** Below the 8 KiB tool response, whose refusal would come after a test ran. */
const RESULT_BYTES = 7168;
const fits = (value: unknown) =>
	Buffer.byteLength(JSON.stringify(value)) <= RESULT_BYTES;
function cut(value: string, fitsWith: (value: string) => boolean): string {
	let shown = value;
	while (shown && !fitsWith(shown))
		shown = utf8(shown, Buffer.byteLength(shown) / 2);
	return shown;
}
function boundedTest(result: BotSourceTest) {
	if (fits(result)) return result;
	const events = [...result.events];
	const diagnostics = cut(result.diagnostics, (d) =>
		fits({ ...result, diagnostics: d + d, events: [] }),
	);
	const shown = { ...result, diagnostics, events, truncated: true };
	while (events.length && !fits(shown)) events.pop();
	return shown;
}
function boundedMemory(
	page: { total: number; ids: string[]; next: number | null },
	offset: number,
) {
	const ids = [...page.ids];
	while (ids.length > 1 && !fits({ ...page, ids })) ids.pop();
	if (!fits({ ...page, ids }))
		ids[0] = cut(ids[0] as string, (id) => fits({ ...page, ids: [id] }));
	return {
		...page,
		ids,
		next: ids.length < page.ids.length ? offset + ids.length : page.next,
	};
}

export async function callTriggerTool(
	service: BotService,
	botId: string,
	name: string,
	a: Record<string, unknown>,
	assertLive: () => void = () => undefined,
	signal?: AbortSignal,
): Promise<unknown> {
	const triggers = service.triggers;
	if (name === 'triggers_test')
		return boundedTest(
			await triggers.test(
				botId,
				parseCondition(a.condition),
				a.triggerId === undefined ? undefined : triggerId(a.triggerId),
				signal,
			),
		);
	if (name === 'triggers_memory')
		return boundedMemory(
			triggers.memory(
				botId,
				triggerId(a.triggerId),
				a.offset as number | undefined,
			),
			(a.offset as number | undefined) ?? 0,
		);
	if (name === 'triggers_preview')
		return {
			next: triggers.preview(parseCondition(a.condition)),
			timeZone: triggers.timeZoneName,
		};
	const snapshot = triggers.list(botId);
	const context = () => ({
		eventsCursor: service.messages.eventCursor(botId),
		timeZone: triggers.timeZoneName,
	});
	if (name === 'triggers_list') {
		const search =
			a.search === undefined
				? ''
				: text(a.search, 256, 'search', true).toLocaleLowerCase();
		const rows = snapshot.triggers
			.filter(
				(t) =>
					!search ||
					`${t.name}\n${t.prompt}`.toLocaleLowerCase().includes(search),
			)
			.sort((x, y) => x.id.localeCompare(y.id));
		return {
			...context(),
			total: rows.length,
			...service.messages.pageRecords(
				botId,
				'triggers',
				// Bound to these rows, not to unrelated server changes.
				createHash('sha256')
					.update(JSON.stringify([search, rows.map((t) => [t.id, t.revision])]))
					.digest('hex'),
				rows.map(summary),
				a.cursor === undefined ? undefined : text(a.cursor, 4096, 'cursor'),
				a.limit as number | undefined,
			),
		};
	}
	const get = () => {
		const id = triggerId(a.triggerId);
		const trigger = snapshot.triggers.find((t) => t.id === id);
		if (!trigger) throw new BotError('not_found', 'Trigger not found');
		return trigger;
	};
	if (name === 'triggers_get') {
		const trigger = get();
		const part = a.part === undefined ? 'prompt' : a.part;
		if (typeof part !== 'string' || !Object.hasOwn(PARTS, part))
			throw new BotError(
				'validation',
				`part must be one of: ${Object.keys(PARTS).join(', ')}`,
			);
		const metadata = { ...context(), trigger: summary(trigger) };
		// Content binding stays stable across scheduler evaluation and unrelated edits.
		const content = PARTS[part as keyof typeof PARTS](trigger);
		const hash = createHash('sha256')
			.update(triggerSubstance(trigger))
			.update(part === 'status' ? content : '')
			.digest('hex');
		return {
			...metadata,
			...service.messages.sliceText(
				botId,
				`trigger-${part}`,
				`${trigger.id}:${hash}`,
				1,
				content,
				metadata,
				a.cursor === undefined ? undefined : text(a.cursor, 4096, 'cursor'),
			),
		};
	}
	if (name === 'triggers_create') {
		const created = await triggers.prepare(
			botId,
			undefined,
			parseDraft(a.draft),
			undefined,
			{ uniqueName: true, beforeWrite: assertLive },
		);
		return { ...context(), trigger: summary(created) };
	}
	if (!Number.isSafeInteger(a.revision) || (a.revision as number) < 0)
		throw new BotError('validation', 'revision must be a non-negative integer');
	const trigger = get();
	const expected = a.revision as number;
	const guard = { revision: expected, beforeWrite: assertLive };
	service.bots.expectTrigger(botId, trigger.id, expected);
	const admit = () => service.bots.touchTrigger(botId, trigger.id, expected);
	const current = () => {
		const live = triggers.list(botId).triggers.find((t) => t.id === trigger.id);
		return live ? summary(live) : null;
	};
	switch (name) {
		case 'triggers_reset':
			triggers.reset(botId, trigger.id, a.confirmed === true, admit);
			return { ...context(), trigger: current() };
		case 'triggers_retry':
			triggers.retry(botId, trigger.id, admit);
			return { ...context(), trigger: current() };
		case 'triggers_update': {
			const updated = await triggers.prepare(
				botId,
				trigger.id,
				parseDraft(a.draft),
				undefined,
				guard,
			);
			return { ...context(), trigger: summary(updated) };
		}
		case 'triggers_delete':
			triggers.remove(botId, trigger.id, undefined, guard);
			return { ...context(), deleted: trigger.id };
		case 'triggers_enable':
			triggers.enable(
				botId,
				trigger.id,
				a.enabled as boolean,
				undefined,
				guard,
			);
			return { ...context(), trigger: current() };
		case 'triggers_run': {
			const firing = await triggers.runNow(botId, trigger.id, admit);
			return {
				...context(),
				trigger: current(),
				firing: firing && compact(firing, FIRING_BYTES),
			};
		}
		default:
			throw new BotError('validation', 'Unknown trigger tool');
	}
}
