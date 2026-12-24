/**
 * The summary a server gives a paired device that lists it (ADR-0233): a few
 * counts, percentages, states and bot names in one closed shape. A client
 * checks all of it or uses none of it, because a server is untrusted code.
 */

export const SERVER_SUMMARY_PATH = '/api/summary';
export const SERVER_SUMMARY_VERSION = 1;
/** The most UTF-8 bytes of the message that carries a summary. */
export const SERVER_SUMMARY_MESSAGE_MAX_BYTES = 4096;
export const SERVER_SUMMARY_LIST_MAX = 12;
/** In Unicode characters, so a cut never splits one. */
export const SERVER_SUMMARY_NAME_MAX = 40;
/** What a bot is called when nothing of its name can be shown. */
export const SERVER_SUMMARY_UNNAMED_BOT = 'Bot';

export interface ServerSummaryUse {
	readonly used: number;
	readonly total: number;
}
export type ServerSummaryWorkflowState = 'running' | 'needs-you';
export type ServerSummaryBotState = 'working' | 'needs-you';
export interface ServerSummaryWorkflow {
	readonly done: number;
	readonly total: number;
	readonly state: ServerSummaryWorkflowState;
}
export interface ServerSummaryBot {
	readonly name: string;
	readonly state: ServerSummaryBotState;
}
export interface ServerSummary {
	readonly v: typeof SERVER_SUMMARY_VERSION;
	/** Whole percent of all cores. Null when the host cannot say. */
	readonly cpu: number | null;
	/** Bytes. */
	readonly memory: ServerSummaryUse | null;
	/** Bytes of the volume holding the server's data. */
	readonly disk: ServerSummaryUse | null;
	readonly projects: number;
	readonly busyTerminals: number;
	readonly workflows: {
		readonly active: number;
		readonly shown: readonly ServerSummaryWorkflow[];
	};
	readonly bots: {
		readonly running: number;
		readonly shown: readonly ServerSummaryBot[];
	};
}

/** Control characters, line separators, and marks that reorder or hide text. */
const UNSAFE_NAME_CHARACTERS =
	/[\p{Cc}\p{Cs}\u061c\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu;

/** A bot's name as a summary holds it. */
export function serverSummaryName(value: string): string {
	const name = [...value.replace(UNSAFE_NAME_CHARACTERS, '').trim()]
		.slice(0, SERVER_SUMMARY_NAME_MAX)
		.join('')
		.trim();
	return name === '' ? SERVER_SUMMARY_UNNAMED_BOT : name;
}

/** The summary in `value`, or a TypeError when any part of it is wrong. */
export function parseServerSummary(value: unknown): ServerSummary {
	const summary = closed(value, [
		'v',
		'cpu',
		'memory',
		'disk',
		'projects',
		'busyTerminals',
		'workflows',
		'bots',
	]);
	if (summary.v !== SERVER_SUMMARY_VERSION) throw invalid();
	const cpu = summary.cpu === null ? null : count(summary.cpu);
	if (cpu !== null && cpu > 100) throw invalid();
	const workflows = list(summary.workflows, 'active', (item) => {
		const workflow = closed(item, ['done', 'total', 'state']);
		const total = positive(workflow.total);
		return Object.freeze({
			done: atMost(count(workflow.done), total),
			total,
			state: oneOf(workflow.state, ['running', 'needs-you'] as const),
		});
	});
	const bots = list(summary.bots, 'running', (item) => {
		const bot = closed(item, ['name', 'state']);
		if (typeof bot.name !== 'string') throw invalid();
		return Object.freeze({
			name: serverSummaryName(bot.name),
			state: oneOf(bot.state, ['working', 'needs-you'] as const),
		});
	});
	return Object.freeze({
		v: SERVER_SUMMARY_VERSION,
		cpu,
		memory: use(summary.memory),
		disk: use(summary.disk),
		projects: count(summary.projects),
		busyTerminals: count(summary.busyTerminals),
		workflows: Object.freeze({ active: workflows.count, shown: workflows.shown }),
		bots: Object.freeze({ running: bots.count, shown: bots.shown }),
	});
}

function use(value: unknown): ServerSummaryUse | null {
	if (value === null) return null;
	const fields = closed(value, ['used', 'total']);
	const total = positive(fields.total);
	return Object.freeze({ used: atMost(count(fields.used), total), total });
}

function list<Item>(
	value: unknown,
	counted: string,
	parse: (item: unknown) => Item,
): { readonly count: number; readonly shown: readonly Item[] } {
	const fields = closed(value, [counted, 'shown']);
	const total = count(fields[counted]);
	const { shown } = fields;
	if (
		!Array.isArray(shown) ||
		shown.length > SERVER_SUMMARY_LIST_MAX ||
		shown.length > total
	)
		throw invalid();
	return { count: total, shown: Object.freeze(Array.from(shown, parse)) };
}

function closed(
	value: unknown,
	names: readonly string[],
): Readonly<Record<string, unknown>> {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw invalid();
	const keys = Object.keys(value);
	if (
		keys.length !== names.length ||
		!names.every((name) => Object.hasOwn(value, name))
	)
		throw invalid();
	return value as Readonly<Record<string, unknown>>;
}

function count(value: unknown): number {
	if (!Number.isSafeInteger(value) || (value as number) < 0) throw invalid();
	// JSON can carry -0, which would be shown as "-0".
	return (value as number) + 0;
}

function positive(value: unknown): number {
	const number = count(value);
	if (number === 0) throw invalid();
	return number;
}

function atMost(value: number, limit: number): number {
	if (value > limit) throw invalid();
	return value;
}

function oneOf<const Value extends string>(
	value: unknown,
	allowed: readonly Value[],
): Value {
	if (!allowed.includes(value as Value)) throw invalid();
	return value as Value;
}

function invalid(): TypeError {
	return new TypeError('Server summary is invalid.');
}
