/**
 * The Automations section's model.
 *
 * Pure functions over what a server says about its automations: which
 * connection the section shows, how a trigger reads in plain words, when a
 * schedule next fires, how a run's outcome reads, how the editor's form turns
 * into a draft the server validates, and how the automation space's terminals
 * group by the run that opened them. Kept apart from React so each rule can be
 * tested on its own.
 */

import { formatDuration as formatSharedDuration } from '@terminay/design-system';
import type {
	AutomationAction,
	AutomationClient,
	AutomationDefinition,
	AutomationDraft,
	AutomationEventKind,
	AutomationRunEntry,
	AutomationSkipReason,
	AutomationState,
	AutomationTrigger,
	MacroFieldValue,
} from '@terminay/client-core';
import {
	type CronPreset,
	type CronWeekday,
	cronToPreset,
	describeCron,
	nextOccurrences,
	presetToCron,
	validateCron,
} from '@terminay/cron';

export const AUTOMATIONS_FEATURE = 'automations.v1';

// --- Server selection -------------------------------------------------------

/** One attached connection, as the section sees it. */
export type AutomationServerCandidate = Readonly<{
	serverId?: string;
	label: string;
	/** False while the connection cannot answer (offline, incompatible). */
	usable: boolean;
	capabilities?: readonly string[];
}>;

export type AutomationServerChoice = Readonly<{
	serverId: string;
	label: string;
}>;

export type AutomationServerSelection = Readonly<{
	/** Servers that serve automations; the selector offers these. */
	choices: readonly AutomationServerChoice[];
	selected?: AutomationServerChoice;
	/** A selector is offered only when there is a choice to make. */
	showsSelector: boolean;
	/** Usable servers that do not serve automations, for a short explanation. */
	unsupported: readonly AutomationServerChoice[];
}>;

export function supportsAutomations(
	capabilities: readonly string[] | undefined,
): boolean {
	return capabilities?.includes(AUTOMATIONS_FEATURE) === true;
}

/**
 * Whether a server's automations are on show: read and current, or carried
 * over while a reconnect reads them again (#1063). A failed read shows its
 * own stale notice instead.
 */
export function automationsOnShow(
	server: Readonly<{
		status: 'loading' | 'ready' | 'error';
		loadedAt?: number;
	}>,
): boolean {
	return (
		server.status === 'ready' ||
		(server.status === 'loading' && server.loadedAt !== undefined)
	);
}

/**
 * Which server the section shows: the one a person chose, else the one the
 * window is working in, else the first that serves automations. Automations
 * are per server and never merged, so exactly one is shown. Another per-server
 * Home section (Recordings) chooses the same way with its own `supports`.
 */
export function selectAutomationServer(
	candidates: readonly AutomationServerCandidate[],
	requested: string | undefined,
	fallback: string | undefined,
	supports: (
		capabilities: readonly string[] | undefined,
	) => boolean = supportsAutomations,
): AutomationServerSelection {
	const choices: AutomationServerChoice[] = [];
	const unsupported: AutomationServerChoice[] = [];
	for (const candidate of candidates) {
		if (!candidate.usable || candidate.serverId === undefined) continue;
		const choice = Object.freeze({
			serverId: candidate.serverId,
			label: candidate.label,
		});
		if (supports(candidate.capabilities)) choices.push(choice);
		else unsupported.push(choice);
	}
	const selected =
		choices.find((choice) => choice.serverId === requested) ??
		choices.find((choice) => choice.serverId === fallback) ??
		choices[0];
	return Object.freeze({
		choices: Object.freeze(choices),
		...(selected === undefined ? {} : { selected }),
		showsSelector: choices.length > 1,
		unsupported: Object.freeze(unsupported),
	});
}

// --- Triggers ---------------------------------------------------------------

export const AUTOMATION_EVENT_LABELS: Readonly<
	Record<AutomationEventKind, string>
> = Object.freeze({
	'agent.finished': 'Agent finished',
	'agent.needsInput': 'Agent needs input',
	'agent.blocked': 'Agent blocked',
	'terminal.needsAttention': 'Terminal needs attention',
	'terminal.commandFinished': 'Command finished',
	'terminal.idle': 'Terminal idle',
	'project.opened': 'Project opened',
	'project.closed': 'Project closed',
	'device.connected': 'Remote device connected',
});

const EVENT_PHRASES: Readonly<Record<AutomationEventKind, string>> =
	Object.freeze({
		'agent.finished': 'When an agent finishes',
		'agent.needsInput': 'When an agent needs input',
		'agent.blocked': 'When an agent is blocked',
		'terminal.needsAttention': 'When a terminal needs attention',
		'terminal.commandFinished': 'When a command finishes',
		'terminal.idle': 'When a terminal goes idle',
		'project.opened': 'When a project opens',
		'project.closed': 'When a project closes',
		'device.connected': 'When a remote device connects',
	});

/** Events whose subject is a terminal: the only ones a subject action serves. */
const TERMINAL_SUBJECT_EVENTS: ReadonlySet<AutomationEventKind> = new Set([
	'agent.finished',
	'agent.needsInput',
	'agent.blocked',
	'terminal.needsAttention',
	'terminal.commandFinished',
	'terminal.idle',
]);

export function hasTerminalSubject(trigger: AutomationTrigger): boolean {
	return trigger.kind === 'event' && TERMINAL_SUBJECT_EVENTS.has(trigger.event);
}

/** The trigger in plain words. Never throws: a bad expression reads as itself. */
export function describeTrigger(trigger: AutomationTrigger): string {
	if (trigger.kind === 'event') return EVENT_PHRASES[trigger.event];
	try {
		return describeCron(trigger.cron);
	} catch {
		return `On schedule ${trigger.cron}`;
	}
}

/** Epoch ms of the next scheduled run, or undefined when there is none. */
export function nextRunAt(
	automation: Pick<AutomationDefinition, 'enabled' | 'trigger'>,
	now: number,
	timeZone?: string,
): number | undefined {
	if (!automation.enabled || automation.trigger.kind !== 'schedule')
		return undefined;
	try {
		return nextOccurrences(
			automation.trigger.cron,
			new Date(now),
			1,
			timeZone,
		)[0]?.getTime();
	} catch {
		return undefined;
	}
}

export type SchedulePreview =
	| Readonly<{ ok: true; description: string; next: readonly number[] }>
	| Readonly<{ ok: false; error: string }>;

/** What the editor shows under a schedule: plain words and the next five runs. */
export function previewSchedule(
	cron: string,
	now: number,
	timeZone?: string,
): SchedulePreview {
	const expression = cron.trim().replace(/\s+/gu, ' ');
	if (expression.length === 0)
		return Object.freeze({ ok: false, error: 'Enter a schedule.' });
	const validation = validateCron(expression);
	if (!validation.ok)
		return Object.freeze({ ok: false, error: sentence(validation.error) });
	return Object.freeze({
		ok: true,
		description: describeCron(validation.schedule),
		next: Object.freeze(
			nextOccurrences(validation.schedule, new Date(now), 5, timeZone).map(
				(date) => date.getTime(),
			),
		),
	});
}

// --- Schedule presets ---------------------------------------------------------

export type SchedulePresetKind = CronPreset['kind'] | 'custom';

export const SCHEDULE_PRESET_LABELS: Readonly<
	Record<SchedulePresetKind, string>
> = Object.freeze({
	everyMinute: 'Every minute',
	everyNMinutes: 'Every N minutes',
	hourly: 'Every hour',
	daily: 'Every day',
	weekdays: 'On weekdays',
	weekly: 'Every week',
	custom: 'Custom (cron)',
});

export const SCHEDULE_PRESET_KINDS: readonly SchedulePresetKind[] = [
	'everyMinute',
	'everyNMinutes',
	'hourly',
	'daily',
	'weekdays',
	'weekly',
	'custom',
];

/** The preset the editor shows for an expression; `custom` when none fits. */
export function presetForCron(cron: string): CronPreset | { kind: 'custom' } {
	try {
		return cronToPreset(cron) ?? { kind: 'custom' };
	} catch {
		return { kind: 'custom' };
	}
}

/**
 * The expression a preset kind produces, carrying over the time and minute
 * the current preset already had so switching kinds keeps what was chosen.
 */
export function cronForPresetKind(
	kind: CronPreset['kind'],
	current: CronPreset | { kind: 'custom' },
): string {
	const hour = 'hour' in current ? current.hour : 9;
	const minute = 'minute' in current ? current.minute : 0;
	const dayOfWeek: CronWeekday = 'dayOfWeek' in current ? current.dayOfWeek : 1;
	switch (kind) {
		case 'everyMinute':
			return presetToCron({ kind });
		case 'everyNMinutes':
			return presetToCron({
				kind,
				minutes: 'minutes' in current ? current.minutes : 15,
			});
		case 'hourly':
			return presetToCron({ kind, minute });
		case 'daily':
		case 'weekdays':
			return presetToCron({ kind, hour, minute });
		case 'weekly':
			return presetToCron({ kind, dayOfWeek, hour, minute });
	}
}

export type TimeOfDay = Readonly<{ hour: number; minute: number }>;

/**
 * A time of day as a person types it, on the 24-hour clock: `09:05`, `9:05`,
 * `0905` or `905`. A phone's number pad may have no colon, so digits alone
 * are a time too. The minutes always have two digits.
 */
export function parseTimeOfDay(text: string): TimeOfDay | undefined {
	const found = /^(\d{1,2}):?(\d{2})$/u.exec(text.trim());
	if (found === null) return undefined;
	const hour = Number(found[1]);
	const minute = Number(found[2]);
	return hour <= 23 && minute <= 59 ? { hour, minute } : undefined;
}

/** A time of day as the description and the next runs write it. */
export function formatTimeOfDay({ hour, minute }: TimeOfDay): string {
	const pad = (value: number) => String(value).padStart(2, '0');
	return `${pad(hour)}:${pad(minute)}`;
}

// --- Runs -------------------------------------------------------------------

const SKIP_REASONS: Readonly<Record<AutomationSkipReason, string>> =
	Object.freeze({
		previousRunStillRunning: 'the previous run was still running',
		subjectGone: 'the subject terminal was gone',
		concurrencyLimit: 'too many runs were in progress',
		automationSpaceFull: 'the automation space was full',
		executorUnavailable: 'automations could not run on this server',
	});

export type RunTone = 'running' | 'success' | 'failure' | 'neutral';

/**
 * A run's outcome in words, and the tone to show it in. The words are the ones
 * `runStatus` gives the wide pages, so a phone and a desktop say the same.
 */
export function describeRunOutcome(
	run: Pick<
		AutomationRunEntry,
		'status' | 'outcome' | 'exitCode' | 'skipReason' | 'reason'
	>,
): Readonly<{ label: string; tone: RunTone }> {
	if (run.status === 'running') return { label: 'Working', tone: 'running' };
	switch (run.outcome) {
		case 'succeeded':
			return { label: 'Done', tone: 'success' };
		case 'failed':
			return {
				label:
					run.exitCode === undefined
						? 'Failed'
						: `Failed, exit ${run.exitCode}`,
				tone: 'failure',
			};
		case 'timedOut':
			return { label: 'Failed, timed out', tone: 'failure' };
		case 'stopped':
			return { label: 'Stopped', tone: 'neutral' };
		case 'skipped': {
			const why =
				run.skipReason === undefined
					? run.reason
					: SKIP_REASONS[run.skipReason];
			return {
				label: why === undefined ? 'Stopped, skipped' : `Stopped, skipped: ${why}`,
				tone: 'neutral',
			};
		}
		default:
			return { label: 'Done', tone: 'neutral' };
	}
}

/**
 * A run's outcome as one of the shared status words (rule 39), with the finer
 * state as detail: "Failed, exit 2", "Failed, timed out", "Stopped, skipped".
 */
export function runStatus(
	run: Pick<
		AutomationRunEntry,
		'status' | 'outcome' | 'exitCode' | 'skipReason' | 'reason'
	>,
): Readonly<{
	status: 'working' | 'done' | 'failed' | 'stopped';
	detail?: string;
}> {
	if (run.status === 'running') return { status: 'working' };
	switch (run.outcome) {
		case 'succeeded':
			return { status: 'done' };
		case 'failed':
			return run.exitCode === undefined
				? { status: 'failed' }
				: { status: 'failed', detail: `exit ${run.exitCode}` };
		case 'timedOut':
			return { status: 'failed', detail: 'timed out' };
		case 'stopped':
			return { status: 'stopped' };
		case 'skipped': {
			const why =
				run.skipReason === undefined
					? run.reason
					: SKIP_REASONS[run.skipReason];
			return {
				status: 'stopped',
				detail: why === undefined ? 'skipped' : `skipped: ${why}`,
			};
		}
		default:
			return { status: 'done' };
	}
}

/** The overview widget's outcome vocabulary. */
export function overviewOutcome(
	run: Pick<AutomationRunEntry, 'status' | 'outcome'>,
): 'running' | 'success' | 'failure' | 'timed-out' | 'skipped' | 'cancelled' {
	if (run.status === 'running') return 'running';
	switch (run.outcome) {
		case 'succeeded':
			return 'success';
		case 'failed':
			return 'failure';
		case 'timedOut':
			return 'timed-out';
		case 'skipped':
			return 'skipped';
		default:
			return 'cancelled';
	}
}

export function formatDuration(ms: number | undefined): string {
	return ms === undefined ? '—' : formatSharedDuration(ms);
}

/** The latest run of each automation, keyed by automation id. */
export function latestRuns(
	runs: readonly AutomationRunEntry[],
): ReadonlyMap<string, AutomationRunEntry> {
	const latest = new Map<string, AutomationRunEntry>();
	for (const run of runs) {
		const current = latest.get(run.automationId);
		if (current === undefined || run.startedAt > current.startedAt)
			latest.set(run.automationId, run);
	}
	return latest;
}

// --- Automation space terminals -----------------------------------------------

export type AutomationSpaceTerminal = Readonly<{
	panelId: string;
	sessionId: string;
	title: string;
	status: 'running' | 'exited' | 'interrupted';
}>;

export type AutomationTerminalGroup = Readonly<{
	/** The run whose terminal this is; absent for terminals no run names. */
	run?: AutomationRunEntry;
	terminals: readonly AutomationSpaceTerminal[];
}>;

/**
 * Group the automation space's terminals under the run that owns them. A run
 * names its own terminal and every terminal it opened through MCP (the server
 * records those, including terminals opened by terminals it opened). A
 * terminal no run names (one whose run has aged out of the log) is listed
 * together at the end rather than hidden.
 */
export function groupSpaceTerminals(
	terminals: readonly AutomationSpaceTerminal[],
	runs: readonly AutomationRunEntry[],
): readonly AutomationTerminalGroup[] {
	const runBySession = new Map<string, AutomationRunEntry>();
	for (const run of runs) {
		if (run.sessionId !== undefined) runBySession.set(run.sessionId, run);
		for (const sessionId of run.openedSessions ?? [])
			if (!runBySession.has(sessionId)) runBySession.set(sessionId, run);
	}
	const groups = new Map<string, AutomationSpaceTerminal[]>();
	const unowned: AutomationSpaceTerminal[] = [];
	for (const terminal of terminals) {
		const run = runBySession.get(terminal.sessionId);
		if (run === undefined) {
			unowned.push(terminal);
			continue;
		}
		const list = groups.get(run.runId) ?? [];
		list.push(terminal);
		groups.set(run.runId, list);
	}
	const owned = [...groups.entries()]
		.map(([runId, list]) => ({
			run: runs.find((run) => run.runId === runId) as AutomationRunEntry,
			terminals: Object.freeze(list),
		}))
		.sort((left, right) => right.run.startedAt - left.run.startedAt);
	return Object.freeze([
		...owned.map((group) => Object.freeze(group)),
		...(unowned.length === 0
			? []
			: [Object.freeze({ terminals: Object.freeze(unowned) })]),
	]);
}

// --- Editor form ----------------------------------------------------------------

export type AutomationActionKind = AutomationAction['kind'];

export const ACTION_LABELS: Readonly<Record<AutomationActionKind, string>> =
	Object.freeze({
		runCommand: 'Run a command',
		promptAgent: 'Prompt an agent',
		runMacro: 'Run a Macro on the terminal',
		writeText: 'Write text into the terminal',
	});

/** Whether the action launches its own run terminal, rather than acting on
 * the event's subject terminal. */
export function launchesRunTerminal(kind: AutomationActionKind): boolean {
	return kind === 'runCommand' || kind === 'promptAgent';
}

/** The actions a trigger can serve, in the order the picker lists them. */
export function actionKindsFor(
	trigger: AutomationTrigger,
): readonly AutomationActionKind[] {
	return hasTerminalSubject(trigger)
		? ['runCommand', 'promptAgent', 'runMacro', 'writeText']
		: ['runCommand', 'promptAgent'];
}

/** Why an action cannot serve a trigger, in the server's words, or undefined. */
export function combinationProblem(
	trigger: AutomationTrigger,
	action: AutomationActionKind,
): string | undefined {
	if (launchesRunTerminal(action) || hasTerminalSubject(trigger))
		return undefined;
	if (trigger.kind === 'schedule')
		return 'Scheduled triggers have no subject terminal.';
	return trigger.event === 'device.connected'
		? 'Device events have no subject terminal.'
		: 'Project events have no subject terminal.';
}

export type AutomationForm = Readonly<{
	id?: string;
	name: string;
	enabled: boolean;
	triggerKind: 'schedule' | 'event';
	cron: string;
	/** The interval as typed, including an incomplete edit or an intentional 1. */
	minuteIntervalText?: string | undefined;
	/**
	 * The preset's time as typed, until it is left as a time of day. A valid one
	 * is already in `cron`; one that is not is what Save refuses.
	 */
	timeText?: string | undefined;
	event: AutomationEventKind;
	actionKind: AutomationActionKind;
	command: string;
	/** A prompt-agent action's prompt, exactly as typed. */
	prompt: string;
	shellProfileId: string;
	cwd: string;
	/** Text, so a half-typed number is not lost; whole minutes. */
	maxDurationMinutes: string;
	macroId: string;
	fieldValues: Readonly<Record<string, MacroFieldValue>>;
	text: string;
	submit: boolean;
	keepTerminalAfterRun: boolean;
	recordSession: boolean;
	cooldownSeconds: string;
	/** Whole days; empty keeps runs until the log's bound drops them. */
	keepHistoryDays: string;
}>;

export const DEFAULT_SCHEDULE = '0 9 * * *';

export function emptyAutomationForm(): AutomationForm {
	return Object.freeze({
		name: '',
		enabled: true,
		triggerKind: 'schedule',
		cron: DEFAULT_SCHEDULE,
		event: 'agent.finished',
		actionKind: 'runCommand',
		command: '',
		prompt: '',
		shellProfileId: '',
		cwd: '',
		maxDurationMinutes: '60',
		macroId: '',
		fieldValues: Object.freeze({}),
		text: '',
		submit: true,
		keepTerminalAfterRun: false,
		recordSession: false,
		cooldownSeconds: '60',
		keepHistoryDays: '',
	});
}

/** The editor's form for a saved automation. `duplicate` drops the identity. */
export function formFromAutomation(
	automation: AutomationDefinition,
	duplicate = false,
): AutomationForm {
	const base = emptyAutomationForm();
	const { action, trigger, settings } = automation;
	return Object.freeze({
		...base,
		...(duplicate ? {} : { id: automation.id }),
		name: duplicate ? `${automation.name} copy` : automation.name,
		enabled: automation.enabled,
		triggerKind: trigger.kind,
		cron: trigger.kind === 'schedule' ? trigger.cron : base.cron,
		event: trigger.kind === 'event' ? trigger.event : base.event,
		actionKind: action.kind,
		...(action.kind === 'runCommand' || action.kind === 'promptAgent'
			? {
					command: action.command,
					...(action.kind === 'promptAgent' ? { prompt: action.prompt } : {}),
					shellProfileId: action.shellProfileId ?? '',
					cwd: action.cwd ?? '',
					maxDurationMinutes: String(
						Math.max(1, Math.round(action.maxDurationSeconds / 60)),
					),
				}
			: {}),
		...(action.kind === 'runMacro'
			? { macroId: action.macroId, fieldValues: action.fieldValues }
			: {}),
		...(action.kind === 'writeText'
			? { text: action.text, submit: action.submit }
			: {}),
		keepTerminalAfterRun: settings.keepTerminalAfterRun,
		recordSession: settings.recordSession,
		cooldownSeconds: String(settings.cooldownSeconds),
		keepHistoryDays:
			settings.keepHistoryDays === undefined
				? ''
				: String(settings.keepHistoryDays),
	});
}

export function formTrigger(form: AutomationForm): AutomationTrigger {
	return form.triggerKind === 'schedule'
		? { kind: 'schedule', cron: form.cron.trim().replace(/\s+/gu, ' ') }
		: { kind: 'event', event: form.event };
}

/** The fields the form itself can refuse, so the reason is shown on them. */
export type DraftField =
	| 'minuteInterval'
	| 'time'
	| 'maxDuration'
	| 'cooldown'
	| 'keepHistory'
	| 'macro';

export type DraftResult =
	| Readonly<{ ok: true; draft: AutomationDraft }>
	| Readonly<{ ok: false; error: string; field: DraftField }>;

export function parseMinuteInterval(text: string): number | undefined {
	const minutes = Number(text);
	return Number.isInteger(minutes) && minutes >= 1 && minutes <= 59
		? minutes
		: undefined;
}

export function minuteIntervalIsRefused(form: AutomationForm): boolean {
	if (
		form.triggerKind !== 'schedule' ||
		form.minuteIntervalText === undefined ||
		parseMinuteInterval(form.minuteIntervalText) !== undefined
	)
		return false;
	const { kind } = presetForCron(form.cron);
	return kind === 'everyNMinutes' || kind === 'everyMinute';
}

/** Whether the form asks for a time of day and what is typed is not one. */
export function timeIsRefused(form: AutomationForm): boolean {
	return (
		form.triggerKind === 'schedule' &&
		form.timeText !== undefined &&
		'hour' in presetForCron(form.cron) &&
		parseTimeOfDay(form.timeText) === undefined
	);
}

/**
 * The form as it counts towards unsaved edits. Valid interval and time drafts
 * are already reflected in the schedule.
 */
export function formContent(form: AutomationForm): string {
	return JSON.stringify({
		...form,
		minuteIntervalText: minuteIntervalIsRefused(form)
			? form.minuteIntervalText
			: undefined,
		timeText: timeIsRefused(form) ? form.timeText : undefined,
	});
}

export const TIME_REFUSAL =
	'Write the time as hours and minutes, such as 09:00.';

/**
 * The draft the server validates. Only what the form cannot express at all
 * (a number that is not a number, a time that is not a time) is refused here;
 * everything else — a bad schedule, a trigger the action cannot serve, a
 * missing Macro field — is the server's to refuse, so its reason is the one
 * the person reads.
 */
export function formToDraft(form: AutomationForm): DraftResult {
	if (minuteIntervalIsRefused(form))
		return fail('Enter a whole number from 1 through 59.', 'minuteInterval');
	if (timeIsRefused(form)) return fail(TIME_REFUSAL, 'time');
	const maxMinutes = wholeNumber(form.maxDurationMinutes);
	if (launchesRunTerminal(form.actionKind) && maxMinutes === undefined)
		return fail('Maximum duration must be a whole number of minutes.', 'maxDuration');
	const cooldown = wholeNumber(form.cooldownSeconds);
	if (cooldown === undefined)
		return fail('Cooldown must be a whole number of seconds.', 'cooldown');
	const keepHistoryDays =
		form.keepHistoryDays.trim() === ''
			? undefined
			: wholeNumber(form.keepHistoryDays);
	if (form.keepHistoryDays.trim() !== '' && keepHistoryDays === undefined)
		return fail('Keep history must be a whole number of days.', 'keepHistory');
	let action: AutomationDraft['action'];
	switch (form.actionKind) {
		case 'runCommand':
		case 'promptAgent': {
			const launch = {
				command: form.command,
				...(form.shellProfileId === ''
					? {}
					: { shellProfileId: form.shellProfileId }),
				...(form.cwd.trim() === '' ? {} : { cwd: form.cwd.trim() }),
				maxDurationSeconds: (maxMinutes as number) * 60,
			};
			action =
				form.actionKind === 'runCommand'
					? { kind: 'runCommand', ...launch }
					: { kind: 'promptAgent', prompt: form.prompt, ...launch };
			break;
		}
		case 'runMacro':
			if (form.macroId === '') return fail('Choose a Macro to run.', 'macro');
			action = {
				kind: 'runMacro',
				macroId: form.macroId,
				fieldValues: form.fieldValues,
			};
			break;
		case 'writeText':
			action = { kind: 'writeText', text: form.text, submit: form.submit };
			break;
	}
	return Object.freeze({
		ok: true,
		draft: {
			...(form.id === undefined ? {} : { id: form.id }),
			name: form.name,
			enabled: form.enabled,
			trigger: formTrigger(form),
			action,
			settings: {
				keepTerminalAfterRun: form.keepTerminalAfterRun,
				recordSession: form.recordSession,
				cooldownSeconds: cooldown,
				...(keepHistoryDays === undefined ? {} : { keepHistoryDays }),
			},
		},
	});
}

// --- Saving -----------------------------------------------------------------

/** What a save is made against: what the form was read from. */
export type AutomationOpened = Readonly<{
	revision: number;
	automation: AutomationDefinition;
}>;

/** The automation changed after the form was read, so nothing was written. */
export class AutomationChangedError extends Error {
	readonly current: AutomationOpened;

	constructor(current: AutomationOpened) {
		super('automation changed elsewhere');
		this.current = current;
		this.name = 'AutomationChangedError';
	}
}

const SAVE_ATTEMPTS = 3;

/**
 * Save a draft. An edit is sent at the revision its form was read at; `opened`
 * is absent for a new automation, which has nothing to overwrite. The revision
 * covers every automation, so a refusal is read again: the save is made again
 * only while the one being edited is as the form found it.
 */
export async function saveAutomation(
	client: Pick<AutomationClient, 'get' | 'upsert'>,
	draft: AutomationDraft,
	opened?: AutomationOpened,
): Promise<AutomationState> {
	if (opened === undefined) return client.upsert(draft);
	let revision = opened.revision;
	for (let attempt = 1; ; attempt++) {
		try {
			return await client.upsert(draft, { expectedRevision: revision });
		} catch (cause) {
			if (!isRevisionConflict(cause)) throw cause;
			const state = await client.get();
			const current = state.automations.find(
				(candidate) => candidate.id === opened.automation.id,
			);
			if (current === undefined)
				throw new Error('This automation was deleted. Nothing was saved.');
			// A save whose reply was lost is already there.
			const asked = {
				...opened.automation,
				...draft,
				// The server trims the name it is sent.
				name: draft.name.trim(),
			} as AutomationDefinition;
			if (definitionContent(current) === definitionContent(asked)) return state;
			if (definitionContent(current) !== definitionContent(opened.automation))
				throw new AutomationChangedError({
					revision: state.revision,
					automation: current,
				});
			if (attempt === SAVE_ATTEMPTS)
				throw new Error(
					'Other automations kept changing, so nothing was saved. Save again.',
				);
			revision = state.revision;
		}
	}
}

/** Looks through the causes a client wraps the protocol error in. */
function isRevisionConflict(cause: unknown): boolean {
	for (let at = cause, depth = 0; depth < 4; depth++) {
		if (typeof at !== 'object' || at === null) return false;
		if ('code' in at && at.code === 'conflict') return true;
		at = 'cause' in at ? at.cause : undefined;
	}
	return false;
}

/** What a save would overwrite, in an order that does not depend on the wire. */
function definitionContent(automation: AutomationDefinition): string {
	// Every field but the server's own progress, so a new one is compared too.
	const { evaluatedThrough: _progress, ...definition } = automation;
	return JSON.stringify(
		definition,
		(_key, value: unknown) =>
			typeof value === 'object' && value !== null && !Array.isArray(value)
				? Object.fromEntries(
						Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)),
					)
				: value,
	);
}

/** A server refusal as a sentence a person reads. */
export function refusalMessage(error: unknown): string {
	const message =
		error instanceof Error
			? error.message
			: typeof error === 'string'
				? error
				: 'The server refused the request.';
	return sentence(message.replace(/^automation\s+/iu, ''));
}

function sentence(text: string): string {
	const trimmed = text.trim();
	if (trimmed.length === 0) return trimmed;
	const capitalised = trimmed[0]?.toUpperCase() + trimmed.slice(1);
	return /[.!?]$/u.test(capitalised) ? capitalised : `${capitalised}.`;
}

/** Days a Prune form starts at before an automation has been pruned. */
export const DEFAULT_PRUNE_DAYS = 30;
const DAY_MS = 86_400_000;

/** The finished runs a prune of `olderThanDays` would remove, as the server
 * decides it. A preview only: the server's count is the one that counts. */
export function prunableRuns(
	runs: readonly AutomationRunEntry[],
	olderThanDays: number,
	now: number,
): readonly AutomationRunEntry[] {
	// 0 is every finished run, whatever the clocks say.
	const cutoff =
		olderThanDays === 0
			? Number.POSITIVE_INFINITY
			: now - olderThanDays * DAY_MS;
	return runs.filter(
		(run) => run.status === 'finished' && run.startedAt < cutoff,
	);
}

/** The Prune form's days as a number, or undefined while it is not one. */
export function pruneDays(value: string): number | undefined {
	const days = wholeNumber(value);
	return days !== undefined && days <= 3650 ? days : undefined;
}

function wholeNumber(value: string): number | undefined {
	const trimmed = value.trim();
	if (!/^\d+$/u.test(trimmed)) return undefined;
	const parsed = Number(trimmed);
	return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function fail(error: string, field: DraftField): DraftResult {
	return Object.freeze({ ok: false, error, field });
}
