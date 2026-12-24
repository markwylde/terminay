/**
 * The Bots section's view of the fleet, as pure functions.
 *
 * Bots are server-owned. What a device shows is derived here from what the
 * servers report: each bot's profile, its recent sessions, and its
 * environment. Nothing here talks to a server, so it can be tested alone.
 */

import { formatAgo, type StatusName } from '@terminay/design-system';
import type {
	BotAgent,
	BotAvatarStyle,
	BotEngineReason,
	BotEngineStatus,
	BotEnvironmentOverview,
	BotEnvironmentState,
	BotOtherBots,
	BotPermission,
	BotProfile,
	BotSessionState,
	BotSessionSummary,
} from '@terminay/protocol';
import {
	BOT_MESSAGE_UPLOAD_LIMITS,
	botAttachmentType,
	isBotAudioMime,
	isBotImageMime,
	isBotVideoMime,
} from '@terminay/protocol';
import type { ServerBots } from './useServerBots';

/** What a bot is doing, as its card and tab show it. */
export type BotActivity =
	| 'working'
	| 'needs-you'
	| 'queued'
	| 'idle'
	| 'stopped';

/** The dashboard's filters. */
export type BotFilter = 'all' | 'working' | 'needs-you' | 'stopped';
export const BOT_FILTERS: readonly BotFilter[] = [
	'all',
	'working',
	'needs-you',
	'stopped',
];

export const BOT_ACTIVITY_LABELS: Readonly<Record<BotActivity, string>> = {
	idle: 'Idle',
	'needs-you': 'Needs you',
	queued: 'Queued',
	stopped: 'Stopped',
	working: 'Working',
};

export const BOT_FILTER_LABELS: Readonly<Record<BotFilter, string>> = {
	all: 'All bots',
	'needs-you': 'Needs you',
	stopped: 'Stopped',
	working: 'Working',
};

/** The environment states a card distinguishes. */
export type BotEnvironmentSummary = BotEnvironmentState | 'unknown';

export const ENVIRONMENT_LABELS: Readonly<
	Record<BotEnvironmentSummary, string>
> = {
	'not-created': 'Not created',
	building: 'Building image',
	starting: 'Starting',
	running: 'Running',
	stopping: 'Stopping',
	stopped: 'Stopped',
	failed: 'Failed',
	unknown: 'Unknown',
};

export type BotEntry = Readonly<{
	serverId: string;
	serverLabel: string;
	bot: BotProfile;
	/** Newest first. */
	sessions: readonly BotSessionSummary[];
	environment: BotEnvironmentSummary;
	/** The agent's display name, once the server's agent list has loaded. */
	agentName?: string;
	/** The next trigger firing, once triggers are known. */
	nextTrigger?: Readonly<{ name: string; at: number }>;
}>;

const LIVE_STATES: ReadonlySet<BotSessionState> = new Set(['running']);

/**
 * Whether a session is a remember execution. It runs in the background, so
 * the dashboard, the context rail and Needs you leave it out (ADR-0152); only
 * the Sessions tab lists it, under its own filter.
 */
export function isRememberSession(
	session: Pick<BotSessionSummary, 'origin'>,
): boolean {
	return session.origin.kind === 'remember';
}

/** The sessions a bot's foreground views show: all but remember executions. */
export function foregroundSessions(
	sessions: readonly BotSessionSummary[],
): BotSessionSummary[] {
	return sessions.filter((s) => !isRememberSession(s));
}

/**
 * An agent's reported remember availability, when it is well formed. A
 * malformed or missing fact reads as not yet reported.
 */
export function botAgentRemember(
	value: unknown,
): BotAgent['remember'] | undefined {
	if (typeof value !== 'object' || value === null) return undefined;
	const r = value as Record<string, unknown>;
	if (r.available === true) return { available: true };
	if (r.available === false && typeof r.reason === 'string')
		return { available: false, reason: r.reason };
	return undefined;
}

/**
 * A bot's activity. A session waiting on the user outranks one that runs,
 * which outranks one queued; with none of those, a bot whose container is
 * down is stopped, and otherwise idle.
 */
export function botActivity(
	all: readonly BotSessionSummary[],
	environment: BotEnvironmentSummary,
): BotActivity {
	const sessions = foregroundSessions(all);
	if (sessions.some((s) => s.state === 'needs-you' || s.permission !== null))
		return 'needs-you';
	if (sessions.some((s) => LIVE_STATES.has(s.state))) return 'working';
	if (
		sessions.some(
			(s) => s.state === 'queued' || s.queuedMessage?.status === 'queued',
		)
	)
		return 'queued';
	if (
		environment === 'stopped' ||
		environment === 'not-created' ||
		environment === 'failed'
	)
		return 'stopped';
	return 'idle';
}

/**
 * A bot's status in words, as written beside its avatar: a disabled bot is
 * turned off whatever it is doing, so the words agree with its grey avatar.
 */
export function botStatusLabel(
	bot: Pick<BotProfile, 'enabled'>,
	activity: BotActivity,
): string {
	return bot.enabled === false
		? 'Stopped, turned off'
		: BOT_ACTIVITY_LABELS[activity];
}

export function matchesFilter(
	activity: BotActivity,
	filter: BotFilter,
): boolean {
	switch (filter) {
		case 'all':
			return true;
		case 'working':
			return activity === 'working' || activity === 'queued';
		case 'needs-you':
			return activity === 'needs-you';
		case 'stopped':
			return activity === 'stopped';
	}
}

/** Case-insensitive search over what a card shows. */
export function matchesSearch(entry: BotEntry, search: string): boolean {
	const needle = search.trim().toLowerCase();
	if (needle.length === 0) return true;
	const { bot } = entry;
	return [
		bot.name,
		bot.description,
		entry.agentName ?? bot.agentId,
		bot.modelId ?? '',
		entry.serverLabel,
	].some((text) => text.toLowerCase().includes(needle));
}

/**
 * One server's bots in the order its lists show them: the server's own order
 * when it keeps one (ADR-0181), otherwise by name.
 */
export function listedBots<T extends Readonly<{ id: string; name: string }>>(
	bots: readonly T[],
	ordered: boolean,
): readonly T[] {
	return ordered
		? bots
		: [...bots].sort(
				(a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
			);
}

/** The statuses the dashboard's Filter offers; none chosen shows every bot. */
export const BOT_STATUS_FILTERS: readonly Exclude<BotFilter, 'all'>[] = [
	'working',
	'needs-you',
	'stopped',
];

/**
 * The bots a filter and search leave, in the order they were given: each
 * server's bots in that server's order (see `botEntries`). Several filters
 * leave a bot any of them matches; none leaves every bot.
 */
export function visibleBots(
	entries: readonly BotEntry[],
	filter: BotFilter | readonly BotFilter[],
	search: string,
): BotEntry[] {
	const filters = typeof filter === 'string' ? [filter] : filter;
	return entries.filter((entry) => {
		const activity = botActivity(entry.sessions, entry.environment);
		return (
			(filters.length === 0 ||
				filters.some((each) => matchesFilter(activity, each))) &&
			matchesSearch(entry, search)
		);
	});
}

export function filterCounts(
	entries: readonly BotEntry[],
): Readonly<Record<BotFilter, number>> {
	const counts: Record<BotFilter, number> = {
		all: 0,
		'needs-you': 0,
		stopped: 0,
		working: 0,
	};
	for (const entry of entries) {
		const activity = botActivity(entry.sessions, entry.environment);
		for (const filter of BOT_FILTERS)
			if (matchesFilter(activity, filter)) counts[filter] += 1;
	}
	return counts;
}

export type NeedsYouEntry = Readonly<{
	serverId: string;
	botId: string;
	botName: string;
	sessionId: string;
	/** What the bot is waiting for, in a line. */
	summary: string;
	since: number;
	/** The permission request, when that is what the bot waits for. */
	permission?: BotPermission;
}>;

function toolTitle(toolCall: unknown): string | undefined {
	if (typeof toolCall !== 'object' || toolCall === null) return undefined;
	const title = (toolCall as Record<string, unknown>).title;
	return typeof title === 'string' && title.length > 0 ? title : undefined;
}

/** Every session, from any bot, that waits on the user; oldest first. */
export function needsYou(entries: readonly BotEntry[]): NeedsYouEntry[] {
	const result: NeedsYouEntry[] = [];
	for (const entry of entries) {
		for (const session of foregroundSessions(entry.sessions)) {
			if (session.state !== 'needs-you' && session.permission === null)
				continue;
			const tool = toolTitle(session.permission?.toolCall);
			result.push({
				serverId: entry.serverId,
				botId: entry.bot.id,
				botName: entry.bot.name,
				sessionId: session.id,
				summary:
					tool === undefined
						? 'Waiting for your decision'
						: `Wants to run: ${tool}`,
				since: session.startedAt,
				...(session.permission === null
					? {}
					: { permission: session.permission }),
			});
		}
	}
	return result.sort((a, b) => a.since - b.since);
}

/** Investigate failures is on unless the profile turns it off. */
export function investigatesFailures(
	bot: Pick<BotProfile, 'investigateFailures'>,
): boolean {
	return bot.investigateFailures !== false;
}

/** Terminay MCP access is off unless the profile turns it on (ADR-0100). */
export function hasTerminayMcpAccess(
	bot: Pick<BotProfile, 'terminayMcpAccess'>,
): boolean {
	return bot.terminayMcpAccess === true;
}

/** Remember rules is on unless the profile turns it off (ADR-0152). */
export function remembersRules(
	bot: Pick<BotProfile, 'rememberRules'>,
): boolean {
	return bot.rememberRules !== false;
}

/** A bot's Other bots level; missing reads as Can't see them (ADR-0177). */
export function otherBotsLevel(
	bot: Pick<BotProfile, 'otherBots'>,
): BotOtherBots {
	return bot.otherBots === 'read' || bot.otherBots === 'post'
		? bot.otherBots
		: 'none';
}
/** The Other bots choice's labels, in menu order. */
export const OTHER_BOTS_LABELS: Readonly<Record<BotOtherBots, string>> = {
	none: "Can't see them",
	read: 'Can read them',
	post: 'Can read them and post',
};
/** What the chosen level allows, said beside the choice. */
export const OTHER_BOTS_EXPLANATIONS: Readonly<Record<BotOtherBots, string>> = {
	none: 'The bot cannot read or post to other bots.',
	read: 'The bot can read the config, sessions, output, chats and triggers of every other bot on this server, including anything written in that content, and cannot change them.',
	post: "The bot can read the config, sessions, output, chats and triggers of every other bot on this server, and post in any other bot's channel, top level or in a thread. Its posts start no session.",
};
/** Said below the choice, whatever the level. */
export const OTHER_BOTS_MENTION_NOTE =
	"Whatever the level, a bot you @mention in another bot's channel can read that one thread and reply in it once.";

/** How many failures a failure investigation covers, listed or only counted. */
function failureCount(origin: BotSessionSummary['origin']): number {
	return origin.kind === 'failure'
		? origin.failures.length + origin.overflow
		: 0;
}

/**
 * How an execution's startup went, in words, or null when it started on its
 * first attempt. Attempts lists only failed temporary attempts (ADR-0109).
 */
export function startupSummary(
	session: Pick<
		BotSessionSummary,
		| 'attempts'
		| 'retryLimit'
		| 'retryAt'
		| 'dispatchedAt'
		| 'state'
		| 'startupFailure'
	>,
	formatTime: (at: number) => string = (at) =>
		new Date(at).toLocaleTimeString(undefined, {
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
		}),
): string | null {
	const failed = session.attempts?.length ?? 0;
	if (!failed) return null;
	const allowed = (session.retryLimit ?? 3) + 1;
	if (session.dispatchedAt != null)
		return `Started on attempt ${failed + 1} of ${allowed}.`;
	if (
		session.retryAt != null &&
		['running', 'needs-you'].includes(session.state)
	)
		return `Retrying: attempt ${failed + 1} of ${allowed} at ${formatTime(session.retryAt)}.`;
	if (session.state === 'failed') {
		// A lasting final failure is not in the temporary attempt history.
		const made = failed + (session.startupFailure?.temporary === false ? 1 : 0);
		return `Failed after ${made} attempt${made === 1 ? '' : 's'}.`;
	}
	return `${failed} startup attempt${failed === 1 ? '' : 's'} failed.`;
}
/** Claude Code lists Monitors and background shells as the same kind. */
const BACKGROUND_KIND_LABELS: Readonly<Record<string, string>> = {
	local_bash: 'Shell or Monitor',
	local_agent: 'Subagent',
};

export type BackgroundWaitView = Readonly<{
	waiting: boolean;
	headline: string;
	items: readonly Readonly<{ key: string; kind: string; text: string }>[];
	facts: readonly string[];
}>;

/**
 * What held, or is holding, a session open after its turn ended, or null when
 * it never waited on background work.
 */
export function backgroundWaitView(
	session: Pick<BotSessionSummary, 'backgroundWait' | 'state'>,
	formatTime: (at: number) => string = (at) =>
		new Date(at).toLocaleTimeString(undefined, {
			hour: '2-digit',
			minute: '2-digit',
			second: '2-digit',
		}),
): BackgroundWaitView | null {
	const wait = session.backgroundWait;
	if (!wait) return null;
	const live = ['running', 'needs-you'].includes(session.state);
	const waiting = live && wait.waitingSince !== null;
	const items = wait.items.map((item) => ({
		key: item.id,
		kind: BACKGROUND_KIND_LABELS[item.kind] ?? 'Background task',
		text: item.description || item.id,
	}));
	const facts: string[] = [];
	if (wait.omitted > 0) facts.push(`${wait.omitted} more not listed.`);
	if (wait.followUps > 0)
		facts.push('Waiting for a follow-up turn for a finished background task.');
	facts.push(`Last activity at ${formatTime(wait.lastActivityAt)}.`);
	if (wait.checks === 0 || wait.lastCheckAt === null)
		facts.push('Not asked yet whether it is done.');
	else
		facts.push(
			`Asked ${wait.checks === 1 ? 'once' : `${wait.checks} times`} whether it is done, last at ${formatTime(wait.lastCheckAt)}.`,
		);
	if (wait.lastAnswer === 'done') facts.push('It said it is done.');
	else if (wait.lastAnswer === 'waiting')
		facts.push('It last said it is still waiting.');
	return {
		waiting,
		headline: waiting
			? `Held open by background work since ${formatTime(wait.waitingSince!)}.`
			: live
				? 'Working again after waiting on background work.'
				: 'Waited on background work after a turn ended.',
		items,
		facts,
	};
}
/** What the bot judged about a problem, as Sessions says it. */
export const OUTCOME_LABELS: Readonly<
	Record<NonNullable<BotSessionSummary['outcome']>['disposition'], string>
> = {
	'outside-control': 'Outside the bot’s control',
	'needs-human': 'Needs you',
	fixed: 'Fixed',
};

/** A session's title: its trigger's name, a failure investigation, or the chat's first words. */
export function sessionTitle(session: BotSessionSummary): string {
	if (session.origin.kind === 'failure') {
		const n = failureCount(session.origin);
		return n > 1
			? `Investigate failure (${n} failures)`
			: 'Investigate failure';
	}
	if (session.origin.kind === 'check-in')
		return `Check-in at ${session.origin.runningMinutes} minutes`;
	if (session.origin.kind === 'remember') return 'Remember rules';
	if (session.origin.kind === 'mention') return 'Mentioned in another channel';
	if (session.origin.kind === 'mention-replies') return 'Mention replies';
	if (session.origin.kind !== 'chat') return session.origin.triggerName;
	const text = session.queuedMessage?.text?.trim();
	if (text) return text.length > 80 ? `${text.slice(0, 79)}…` : text;
	return 'Chat';
}

export type SessionOrigin = BotSessionSummary['origin']['kind'];
export type SessionOriginFilter = 'all' | SessionOrigin;
/** The Sessions origin filter, in menu order. */
export const SESSION_ORIGIN_FILTER_LABELS: Readonly<
	Record<SessionOriginFilter, string>
> = {
	all: 'Any origin',
	chat: 'Chat',
	trigger: 'Trigger',
	'run-now': 'Run now',
	failure: 'Failure',
	'check-in': 'Check-in',
	remember: 'Remember',
	mention: 'Mention',
	'mention-replies': 'Mention replies',
};
/** The short chip on a session row. */
export const SESSION_ORIGIN_CHIPS: Readonly<Record<SessionOrigin, string>> = {
	chat: 'Message',
	'run-now': 'Manual',
	trigger: 'Trigger',
	failure: 'Investigate',
	'check-in': 'Check-in',
	remember: 'Remember',
	mention: 'Mention',
	'mention-replies': 'Replies',
};
/** What started a session, as its detail view says it. */
export function sessionOriginLabel(
	origin: BotSessionSummary['origin'],
): string {
	switch (origin.kind) {
		case 'chat':
			return 'Chat';
		case 'failure':
			return 'Investigate failure';
		case 'check-in':
			return `Check-in · after ${origin.runningMinutes} minutes`;
		case 'run-now':
			return `Run now · ${origin.triggerName}`;
		case 'trigger':
			return `Trigger · ${origin.triggerName}`;
		case 'remember':
			return 'Remember rules';
		case 'mention':
			return 'Mentioned in another channel';
		case 'mention-replies':
			return 'Mention replies';
	}
}
export const FAILURE_KIND_LABELS: Readonly<
	Record<'execution' | 'firing' | 'condition', string>
> = {
	execution: 'Execution failed',
	firing: 'Firing could not start',
	condition: 'Condition check failed',
};

/**
 * A session's state as one of the eight shared status words (rule 39), with
 * the finer state as its detail where the word alone would lose it.
 */
export const SESSION_STATUS: Readonly<
	Record<BotSessionState, Readonly<{ status: StatusName; detail?: string }>>
> = {
	completed: { status: 'done' },
	failed: { status: 'failed' },
	interrupted: { status: 'stopped', detail: 'interrupted' },
	'needs-you': { status: 'needs-you' },
	queued: { status: 'queued' },
	running: { status: 'working' },
	stopped: { status: 'stopped' },
	suspended: { status: 'stopped', detail: 'suspended' },
	'timed-out': { status: 'failed', detail: 'timed out' },
};

/** A bot machine's state as one of the eight shared status words. */
export const ENVIRONMENT_STATUS: Readonly<
	Record<
		BotEnvironmentSummary,
		Readonly<{ status: StatusName; detail?: string }>
	>
> = {
	'not-created': { status: 'idle', detail: 'not created' },
	building: { status: 'working', detail: 'building image' },
	starting: { status: 'working', detail: 'starting' },
	running: { status: 'working' },
	stopping: { status: 'working', detail: 'stopping' },
	stopped: { status: 'stopped' },
	failed: { status: 'failed' },
	unknown: { status: 'offline', detail: 'state unknown' },
};

export const SESSION_STATE_LABELS: Readonly<Record<BotSessionState, string>> = {
	completed: 'Completed',
	failed: 'Failed',
	interrupted: 'Interrupted',
	'needs-you': 'Needs you',
	queued: 'Queued',
	running: 'Running',
	stopped: 'Stopped',
	suspended: 'Suspended',
	'timed-out': 'Timed out',
};

/** The states in which a session is live: it can still be stopped. */
const ACTIVE_SESSION_STATES: ReadonlySet<BotSessionState> = new Set([
	'queued',
	'running',
	'needs-you',
]);

/** Whether a session is live: queued, running, or waiting on the user. */
export function isActiveSession(session: BotSessionSummary): boolean {
	return ACTIVE_SESSION_STATES.has(session.state);
}

const newestFirst = (a: BotSessionSummary, b: BotSessionSummary) =>
	b.startedAt - a.startedAt;

/**
 * Sessions in the order the bot's views list them: active sessions above the
 * rest, each group newest first. A new array; nothing is left out.
 */
export function activeFirst(
	sessions: readonly BotSessionSummary[],
): BotSessionSummary[] {
	const sorted = [...sessions].sort(newestFirst);
	return [
		...sorted.filter(isActiveSession),
		...sorted.filter((s) => !isActiveSession(s)),
	];
}

/**
 * The later of two copies of one session: an ended copy is later than an
 * active one, then the one with more transcript. A tie keeps `live`, the
 * bot's own copy, which moves with every update.
 */
export function newerCopy(
	live: BotSessionSummary | undefined,
	listed: BotSessionSummary,
): BotSessionSummary {
	if (live === undefined) return listed;
	const ended = (s: BotSessionSummary) => (isActiveSession(s) ? 0 : 1);
	if (ended(live) !== ended(listed))
		return ended(live) > ended(listed) ? live : listed;
	return listed.transcriptBytes > live.transcriptBytes ? listed : live;
}

/**
 * The context rail's recent sessions: active sessions pinned above inactive
 * ones, each group newest first, then cut to `limit`.
 */
export function recentSessions(
	sessions: readonly BotSessionSummary[],
	limit: number,
): BotSessionSummary[] {
	return activeFirst(foregroundSessions(sessions)).slice(0, limit);
}

/**
 * The sessions a device keeps for a bot: the `limit` newest, plus any older
 * active session so it is never lost from view. Newest first. Remember
 * executions are left out, so they neither show in the bot's views nor take
 * a place from its other sessions; the Sessions tab reads them itself.
 */
export function retainRecentSessions(
	sessions: readonly BotSessionSummary[],
	limit: number,
): BotSessionSummary[] {
	return foregroundSessions(sessions)
		.sort(newestFirst)
		.filter((s, index) => index < limit || isActiveSession(s));
}

/** Bots default to Chara Critter unless explicitly set to a character badge. */
export function botAvatarStyle(
	bot: Pick<BotProfile, 'avatarStyle'>,
): BotAvatarStyle {
	return bot.avatarStyle === 'character' ? 'character' : 'critter';
}

/** Up to two initials for an avatar with no picture. */
export function initials(name: string): string {
	const words = name.trim().split(/\s+/).filter(Boolean);
	const letters = words.map((word) => [...word][0] ?? '').join('');
	return (letters || '?').slice(0, 2).toUpperCase();
}

/** "now", "4m", "2h", "3d ago", then a date: how long ago. */
export function shortAge(from: number, now: number): string {
	return formatAgo(Math.min(from, now), { now });
}

/** What the composer accepts; the server checks the same limits again. */
export const BOT_CHAT_FILES_PER_MESSAGE = BOT_MESSAGE_UPLOAD_LIMITS.perMessage;

/** Whether a file is an image, from its first bytes; never its type or name. */
export function chatFileKind(head: Uint8Array): 'image' | 'file' {
	return isBotImageMime(botAttachmentType(head)) ? 'image' : 'file';
}

/** The largest image the composer will try to resize. */
export const BOT_CHAT_RESIZE_BYTES = 50 * 1024 * 1024;

/** Whether an image must be resized or confirmed as is before it is sent. */
export function chatImageAsks(file: {
	kind: 'image' | 'file';
	size: number;
}): boolean {
	return (
		file.kind === 'image' && file.size > BOT_MESSAGE_UPLOAD_LIMITS.imageBytes
	);
}

/** Leading bytes enough to tell whether an image may be animated. */
export const BOT_CHAT_ANIMATION_BYTES = 64 * 1024;

/** Whether an image may have more than one frame, from its leading bytes. */
export function chatImageMayAnimate(head: Uint8Array): boolean {
	switch (botAttachmentType(head)) {
		case 'image/gif':
			return true;
		case 'image/webp':
			// The animation flag of an extended WebP header.
			return (
				String.fromCharCode(...head.subarray(12, 16)) === 'VP8X' &&
				((head[20] ?? 0) & 0x02) !== 0
			);
		case 'image/png':
			// An animated PNG carries an `acTL` chunk before its image data.
			for (let at = 8; at + 8 <= head.length; ) {
				const type = String.fromCharCode(...head.subarray(at + 4, at + 8));
				if (type === 'acTL') return true;
				if (type === 'IDAT') return false;
				const size = new DataView(head.buffer, head.byteOffset + at).getUint32(
					0,
				);
				at += 12 + size;
			}
			// The image data lies past these bytes, so a later `acTL` is possible.
			return true;
		default:
			return false;
	}
}

/** What a large image's choice offers: why its original cannot be sent, and
 * what the user should know about either answer. */
export function chatImageChoice(
	size: number,
	head: Uint8Array,
): { originalRefusal?: string; notes: string[] } {
	const notes: string[] = [];
	if (chatImageMayAnimate(head))
		notes.push('Resizing an animation keeps only its first frame.');
	if (size > BOT_MESSAGE_UPLOAD_LIMITS.imageOriginalBytes)
		return {
			originalRefusal: 'The original is over 7 MiB, so it can only be resized.',
			notes,
		};
	if (size > BOT_MESSAGE_UPLOAD_LIMITS.nativeImageBytes)
		notes.push(
			'Over 3.5 MiB, a Claude bot gets the original as a file to open.',
		);
	return { notes };
}

/**
 * Which offered files join the pending files. Any type is accepted: images up
 * to 50 MiB (over 2 MiB they ask what to do), other files up to 5 MiB, at most
 * four per message. The first refusal is reported, and files already pending
 * are never touched.
 */
export function acceptChatFiles<
	F extends { kind: 'image' | 'file'; size: number },
>(pending: number, files: readonly F[]): { accepted: F[]; refusal?: string } {
	const accepted: F[] = [];
	let refusal: string | undefined;
	for (const file of files) {
		if (file.size < 1) refusal ??= 'Empty files cannot be attached.';
		else if (file.kind === 'image' && file.size > BOT_CHAT_RESIZE_BYTES)
			refusal ??= 'Images must be 50 MiB or smaller.';
		else if (
			file.kind === 'file' &&
			file.size > BOT_MESSAGE_UPLOAD_LIMITS.fileBytes
		)
			refusal ??= 'Files must be 5 MiB or smaller.';
		else if (pending + accepted.length >= BOT_CHAT_FILES_PER_MESSAGE)
			refusal ??= `A message can carry at most ${BOT_CHAT_FILES_PER_MESSAGE} files.`;
		else accepted.push(file);
	}
	return refusal ? { accepted, refusal } : { accepted };
}

/** How a message attachment shows: raster images, playable video and audio
 * are rendered; every other type, known or not, is a download-only chip. */
export function attachmentView(
	mime: string,
): 'image' | 'video' | 'audio' | 'file' {
	if (isBotImageMime(mime)) return 'image';
	if (isBotVideoMime(mime)) return 'video';
	return isBotAudioMime(mime) ? 'audio' : 'file';
}

/** The file viewer's Preview kinds an attachment can open in a tab. */
export type AttachmentPreviewKind = 'markdown' | 'image' | 'pdf' | 'html';

const PREVIEW_EXTENSIONS: ReadonlyMap<string, AttachmentPreviewKind> = new Map([
	['md', 'markdown'],
	['markdown', 'markdown'],
	['mdx', 'markdown'],
	['svg', 'image'],
	['pdf', 'pdf'],
	['html', 'html'],
	['htm', 'html'],
	['xhtml', 'html'],
]);

/** An attachment's preview kind (ADR-0201): a sniffed raster image is an
 * image whatever its name; any other attachment takes the kind its name's
 * extension names, case ignored, from a closed list. The bytes are checked
 * against it when the preview opens (`attachmentContentFits`). */
export function attachmentPreviewKind(
	name: string,
	mime: string,
): AttachmentPreviewKind | undefined {
	if (isBotImageMime(mime)) return 'image';
	if (isBotVideoMime(mime) || isBotAudioMime(mime)) return undefined;
	// A leading dot names a hidden file, not an extension, as the host reads it.
	const dot = name.lastIndexOf('.');
	if (dot <= 0) return undefined;
	return PREVIEW_EXTENSIONS.get(name.slice(dot + 1).toLowerCase());
}

/** Whether an attachment's bytes fit its preview kind: a PDF starts `%PDF-`,
 * and Markdown, SVG and HTML are valid UTF-8. A sniffed raster image always
 * fits. */
export function attachmentContentFits(
	kind: AttachmentPreviewKind,
	mime: string,
	bytes: Uint8Array,
): boolean {
	if (kind === 'image' && isBotImageMime(mime)) return true;
	if (kind === 'pdf')
		return (
			bytes.length >= 5 &&
			bytes[0] === 0x25 &&
			bytes[1] === 0x50 &&
			bytes[2] === 0x44 &&
			bytes[3] === 0x46 &&
			bytes[4] === 0x2d
		);
	try {
		new TextDecoder('utf-8', { fatal: true }).decode(bytes);
		return true;
	} catch {
		return false;
	}
}

/** "0:07", "3:04", "1:02:03": a player's time; "--:--" while unknown. */
export function formatPlaybackTime(seconds: number | undefined): string {
	if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0)
		return '--:--';
	const whole = Math.floor(seconds),
		s = String(whole % 60).padStart(2, '0'),
		m = Math.floor(whole / 60) % 60,
		h = Math.floor(whole / 3600);
	return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export type RecoveryNotice = Readonly<{
	kind: 'not-created' | 'failed';
	tone: 'warn' | 'error';
	title: string;
	detail: string;
	/** The label of the create action, when creating is the way forward. */
	create?: string;
	recreate?: boolean;
}>;

/**
 * Whether a bot's views show the engine card. Only a known problem shows it:
 * the server says the engine is unavailable or the image is missing or
 * failed, a status read or engine action failed, or an action the card
 * started is still running. A status not read yet is not a problem. An
 * out-of-date image is a routine update, built on the next start.
 */
export function engineNeedsAttention({
	status,
	error,
	busy,
}: Readonly<{
	status: Pick<BotEngineStatus, 'available' | 'image'> | undefined;
	error: string | undefined;
	busy: boolean;
}>): boolean {
	if (error || busy) return true;
	if (status === undefined) return false;
	return (
		!status.available ||
		status.image.state === 'missing' ||
		status.image.state === 'failed'
	);
}

/**
 * What the Bots page says about the container engine, if anything: only a
 * known problem the page can point at. A build in progress, or one that
 * failed with its progress on hand, has its own banner; an out-of-date image
 * is a routine update, built on the next start; a status not read yet is
 * nothing.
 */
export type EngineProblem = 'error' | 'unavailable' | 'missing' | 'failed';

export function engineProblem({
	status,
	error,
}: Readonly<{
	status: Pick<BotEngineStatus, 'available' | 'image' | 'build'> | undefined;
	error: string | undefined;
}>): EngineProblem | undefined {
	if (error) return 'error';
	if (status === undefined) return undefined;
	if (!status.available) return 'unavailable';
	if (status.image.state === 'missing') return 'missing';
	if (status.image.state === 'failed' && !status.build) return 'failed';
	return undefined;
}

type UnavailableEngine = Pick<
	BotEngineStatus,
	'engine' | 'reason' | 'pinned' | 'candidates'
>;

/** What is really wrong, where the server's reason alone does not say. */
type EngineCondition = BotEngineReason | 'choose' | 'unusable' | 'unknown';

function engineCondition({
	engine,
	reason,
	pinned,
	candidates,
}: UnavailableEngine): EngineCondition {
	if (reason === null) return 'unknown';
	// Stopping an engine can remove its socket, which the server reports as
	// nothing installed. The user chose this engine, so it is stopped.
	if (reason === 'not-installed' && (engine ?? pinned) !== null)
		return 'not-running';
	// The server also says `not-running` when engines are up and none is in use.
	if (reason === 'not-running' && pinned === null) {
		const running = candidates.filter(
			(c) => c.available && c.address !== null,
		).length;
		if (running > 1) return 'choose';
		if (running === 1) return 'unusable';
	}
	return reason;
}

/** What each condition means and what to do about it, in the user's words. */
const ENGINE_TEXT: Readonly<Record<EngineCondition, string>> = {
	'not-installed':
		'No container engine was found. Install Docker or Podman, then check again.',
	'not-running':
		'The container engine is installed but not running. Start it, then check again.',
	'permission-denied':
		'Terminay is not allowed to use the container engine. Give this account access to it, then check again.',
	'remote-engine':
		'The server’s Docker or Podman settings name an engine on another machine. Change them to a local socket, then check again.',
	'unsupported-engine-mode':
		'Bots cannot use this engine’s mode, such as rootless Docker. Use rootful Docker or Podman, then check again.',
	'unsupported-platform': 'Bots are not supported on this platform.',
	'engine-changed':
		'The engine connection changed or its identity marker is missing. Choose Use this engine and confirm to recover.',
	choose:
		'More than one container engine is running. Choose the one bots should use.',
	unusable:
		'The container engine is running but bots could not use it. Look for a problem with it on the server, then check again.',
	unknown: 'The container engine cannot be used. Check again.',
};

const ENGINE_STATUS: Readonly<
	Record<EngineCondition, Readonly<{ status: StatusName; detail?: string }>>
> = {
	'not-installed': { status: 'needs-you', detail: 'install an engine' },
	'not-running': { status: 'stopped' },
	'permission-denied': { status: 'needs-you', detail: 'allow access' },
	'remote-engine': { status: 'needs-you', detail: 'use a local engine' },
	'unsupported-engine-mode': {
		status: 'needs-you',
		detail: 'use a supported engine',
	},
	'unsupported-platform': { status: 'failed', detail: 'unsupported platform' },
	'engine-changed': { status: 'needs-you', detail: 'confirm the engine' },
	choose: { status: 'needs-you', detail: 'choose an engine' },
	unusable: { status: 'failed' },
	unknown: { status: 'failed' },
};

/** Whether several engines are up and the user has chosen none. */
export function engineChoiceNeeded(status: UnavailableEngine): boolean {
	return engineCondition(status) === 'choose';
}

/** Why an unavailable engine cannot be used, and what to do: the whole message. */
export function engineReasonText(status: UnavailableEngine): string {
	return ENGINE_TEXT[engineCondition(status)];
}

/** The status word, and what is needed, for an unavailable engine. */
export function engineStatus(
	status: UnavailableEngine,
): Readonly<{ status: StatusName; detail?: string }> {
	return ENGINE_STATUS[engineCondition(status)];
}

/** What an environment that needs the user says, and the actions it offers. */
export function recoveryNotice(
	name: string,
	state: BotEnvironmentSummary | undefined,
): RecoveryNotice | undefined {
	if (state === 'failed')
		return {
			kind: 'failed',
			tone: 'error',
			title: `${name}’s environment failed to start`,
			detail:
				'Try again, or recreate the container from the current image. The bot home is kept either way.',
			create: 'Try again',
			recreate: true,
		};
	if (state === 'not-created')
		return {
			kind: 'not-created',
			tone: 'warn',
			title: `${name}’s environment is not created`,
			detail:
				'Sessions create it when they start. Create it now to use the shell and desktop.',
			create: 'Create environment',
		};
	return undefined;
}

/**
 * Applies a state-only Overview read over the figures already on screen.
 * Figures are kept with the time they were read until a full read replaces
 * them; CPU and memory are dropped once the machine no longer runs, since
 * they no longer describe it.
 */
export function withPreviousUsage(
	previous: BotEnvironmentOverview | undefined,
	next: BotEnvironmentOverview,
): BotEnvironmentOverview {
	if (
		next.usageRead !== false ||
		previous === undefined ||
		previous.usageRead === false
	)
		return next;
	const running = next.state === 'running' && previous.state === 'running';
	return {
		...next,
		cpuPercent: running ? previous.cpuPercent : null,
		memoryBytes: running ? previous.memoryBytes : null,
		homeBytes: previous.homeBytes,
		log: previous.log,
		sampledAt: previous.sampledAt,
		usageRead: previous.usageRead,
	};
}

/** One way a bot's agent can sign in, as the Sign-in card lists it. */
export type SignInWay = Readonly<{
	/** `device`, or the token's environment variable. */
	value: string;
	label: string;
	/** A token with a saved value, or a device sign-in in use. */
	ready: boolean;
}>;

/**
 * What the Sign-in card shows for the way chosen in it, given the way the
 * bot signs in with. Only a saved token is chosen at once; a device sign-in
 * is recorded by the server when it completes, and a token without a value
 * when one is saved there.
 */
export function signInChoice(
	ways: readonly SignInWay[],
	saved: string | null,
	shown: string | null,
	agentName: string,
): Readonly<{ save: boolean; hint: string }> {
	const way = ways.find((w) => w.value === shown);
	const current = ways.find((w) => w.value === saved);
	if (way === undefined)
		return {
			save: false,
			hint: `${agentName} is not signed in. Choose how it signs in.`,
		};
	if (shown === saved)
		return {
			save: false,
			hint: 'Changes apply to sessions that start after them.',
		};
	if (way.ready && way.value !== 'device')
		return {
			save: true,
			hint: 'Changes apply to sessions that start after them.',
		};
	const until =
		way.value === 'device'
			? 'until this sign-in completes'
			: 'until a value is saved here';
	return {
		save: false,
		hint:
			current === undefined
				? `${agentName} is not signed in ${until}.`
				: `${agentName} still signs in with ${current.label} ${until}.`,
	};
}

/**
 * Every bot across servers, as the dashboard lists them: server by server, each
 * server's bots in that server's order (ADR-0181).
 */
export function botEntries(
	servers: ReadonlyMap<string, ServerBots>,
): BotEntry[] {
	const entries: BotEntry[] = [];
	for (const server of servers.values()) {
		for (const bot of listedBots(server.bots, server.orderSupported === true)) {
			const agent = server.agents.find((a) => a.id === bot.agentId);
			const next = server.upcoming.get(bot.id)?.[0];
			entries.push({
				serverId: server.serverId,
				serverLabel: server.label,
				bot,
				sessions: server.sessions.get(bot.id) ?? [],
				environment: server.environments.get(bot.id) ?? 'unknown',
				...(agent === undefined ? {} : { agentName: agent.displayName }),
				...(next === undefined
					? {}
					: { nextTrigger: { name: next.triggerName, at: next.at } }),
			});
		}
	}
	return entries;
}
