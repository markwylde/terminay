import type { BotMessageAttachment } from './botMessages.js';
import type {
	BotFailureCause,
	BotObservationSource,
	BotRecoveryPolicy,
	BotSourceHealth,
} from './botSources.js';
import type { JsonValue } from './errors.js';

export const BOTS_CAPABILITY = 'bots.v1';
export const BOT_EVENTS = {
	changed: 'bots.changed',
	/** The server's bot order changed (ADR-0181). */
	reordered: 'bots.reordered',
} as const;
export const BOT_OPERATIONS = Object.freeze({
	triggers: 'bots.triggers.list',
	testSource: 'bots.triggers.test',
	sourceMemory: 'bots.triggers.memory',
	resetSource: 'bots.triggers.reset',
	retrySource: 'bots.triggers.retry',
	resumeTrigger: 'bots.triggers.resume',
	enableBot: 'bots.enable',
	createTrigger: 'bots.triggers.create',
	updateTrigger: 'bots.triggers.update',
	deleteTrigger: 'bots.triggers.delete',
	enableTrigger: 'bots.triggers.enable',
	runTrigger: 'bots.triggers.run',
	previewTrigger: 'bots.triggers.preview',
	upcomingTriggers: 'bots.triggers.upcoming',
	triggerFirings: 'bots.triggers.firings',
	dismissMissedTriggers: 'bots.triggers.dismiss-missed',
	list: 'bots.list',
	queue: 'bots.queue',
	get: 'bots.get',
	save: 'bots.save',
	remove: 'bots.remove',
	/** Puts a server's bots in the order named (ADR-0181). */
	reorder: 'bots.reorder',
	sessions: 'bots.sessions',
	/** One page of a bot's sessions (`bots.sessions.page.v1`, ADR-0200). */
	sessionPage: 'bots.sessions.page',
	session: 'bots.session',
	send: 'bots.send',
	stop: 'bots.stop',
	end: 'bots.end',
	newChat: 'bots.new-chat',
	reviseMessage: 'bots.chat.revise-message',
	clearChat: 'bots.chat.clear',
	continue: 'bots.continue',
	cancelQueued: 'bots.cancel-queued',
	decide: 'bots.decide',
	agents: 'bots.agents',
	models: 'bots.models',
	memories: 'bots.memories',
	memory: 'bots.memory',
	writeMemory: 'bots.memory.write',
	pinMemory: 'bots.memory.pin',
	deleteMemory: 'bots.memory.delete',
	watchMemories: 'bots.memory.watch',
	unwatchMemories: 'bots.memory.unwatch',
});
/**
 * How a bot signs in. `token` passes a vault-held token or API key; `device`
 * uses the login the agent's own CLI saved in the bot's home after a device
 * sign-in run inside the container. A bot never shares the host's login.
 */
export type BotSignIn =
	| { readonly kind: 'device' }
	| {
			readonly kind: 'token';
			readonly environmentVariable: string;
	  }
	| { readonly kind: 'custom'; readonly baseUrl: string }
	| { readonly kind: 'none' };
export function botSignInIdentity(signIn: BotSignIn): string {
	if (signIn.kind === 'token') return `token:${signIn.environmentVariable}`;
	if (signIn.kind === 'custom') return `custom:${signIn.baseUrl}`;
	return signIn.kind;
}
export const BOT_CUSTOM_PROVIDER_URL_LIMIT = 2048;
/**
 * The address of a Custom Provider as it is stored and compared: `http` or
 * `https`, no user name, password, query or fragment, no trailing slash.
 * Null when the text is not such an address.
 */
export function botCustomProviderUrl(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	const text = value.trim();
	if (
		!/^https?:\/\//i.test(text) ||
		text.length > BOT_CUSTOM_PROVIDER_URL_LIMIT
	)
		return null;
	let url: URL;
	try {
		url = new URL(text);
	} catch {
		return null;
	}
	if (url.username || url.password || /[?#]/.test(text)) return null;
	const normal = `${url.origin}${url.pathname}`.replace(/\/+$/, '');
	return normal.length > BOT_CUSTOM_PROVIDER_URL_LIMIT ? null : normal;
}
export type BotApprovalMode = 'autonomous' | 'ask';
/** A bot's access to other bots (ADR-0177). */
export type BotOtherBots = 'none' | 'read' | 'post';
export const BOT_OTHER_BOTS: readonly BotOtherBots[] = Object.freeze([
	'none',
	'read',
	'post',
]);
export const BOT_REASONING_EFFORTS = [
	'none',
	'minimal',
	'low',
	'medium',
	'high',
	'xhigh',
	'max',
	'ultra',
	'persistent',
] as const;
export type BotReasoningEffort = (typeof BOT_REASONING_EFFORTS)[number];

export function isBotReasoningEffort(
	value: unknown,
): value is BotReasoningEffort {
	return BOT_REASONING_EFFORTS.some((effort) => effort === value);
}

export type BotAvatarStyle = 'critter' | 'character';
export interface BotProfile {
	readonly enabled?: boolean;
	readonly id: string;
	readonly name: string;
	readonly avatar: string;
	/** How the bot's avatar is drawn. Missing reads as 'critter'. */
	readonly avatarStyle?: BotAvatarStyle;
	readonly colour: string;
	readonly description: string;
	readonly instructions: string;
	readonly agentId: string;
	readonly modelId: string | null;
	/** Missing and null both read as the agent's default. */
	readonly reasoningEffort?: BotReasoningEffort | null;
	readonly signIn: BotSignIn;
	/** Server-owned revision of this bot’s device login. */
	readonly deviceSignInRevision?: number;
	/**
	 * The address of the Custom Provider saved for this bot, whether or not it
	 * is the sign-in in use. Only the server sets it.
	 */
	readonly customProviderUrl?: string | null;
	readonly approvalMode: BotApprovalMode;
	/** Wake the bot to investigate its own failures. Missing reads as true. */
	readonly investigateFailures?: boolean;
	/**
	 * Give each execution workspace-reach Terminay MCP, with no approval
	 * prompts (ADR-0100). Missing reads as false.
	 */
	readonly terminayMcpAccess?: boolean;
	/**
	 * What this bot's executions may do with other bots on this server
	 * (ADR-0177): nothing, read them (ADR-0138), or read them and post in
	 * their channels. Missing reads as 'none'.
	 */
	readonly otherBots?: BotOtherBots;
	/**
	 * After each message the user sends, run a tool-less remember execution
	 * that may add one rule to the memory index (ADR-0152). Missing reads as
	 * true. Ignored for agents that cannot run one.
	 */
	readonly rememberRules?: boolean;
	readonly pinnedMemories: readonly string[];
	readonly createdAt: number;
	readonly updatedAt: number;
}
export type BotDraft = Pick<BotProfile, 'name' | 'agentId'> &
	Partial<Omit<BotProfile, 'createdAt' | 'updatedAt' | 'deviceSignInRevision'>> & {
		/** The configuration a standalone Reasoning edit was made for. */
		readonly expectedReasoningContext?: string;
	};

export function botReasoningContext(bot: Pick<BotProfile, 'agentId' | 'modelId' | 'signIn' | 'deviceSignInRevision'>): string {
	return JSON.stringify([
		bot.agentId,
		bot.modelId,
		botSignInIdentity(bot.signIn),
		bot.deviceSignInRevision ?? 0,
	]);
}
export type BotSessionState =
	| 'queued'
	| 'running'
	| 'suspended'
	| 'needs-you'
	| 'completed'
	| 'stopped'
	| 'timed-out'
	| 'failed'
	| 'interrupted';
export interface BotFailureRef {
	readonly kind: 'execution' | 'firing' | 'condition';
	readonly sessionId: string | null;
	readonly firingId: string | null;
	readonly triggerId: string | null;
	readonly triggerName: string | null;
	readonly at: number;
	/** Redacted against the bot's credential when accepted; at most 1 KiB. */
	readonly reason: string;
}
export type BotSessionOrigin =
	| { readonly kind: 'chat'; readonly messageId?: string }
	| {
			readonly kind: 'trigger' | 'run-now';
			readonly triggerId: string;
			readonly triggerName: string;
			readonly fireTime: number;
			/** The thread its trigger named when it fired: a root message's ID. */
			readonly threadId?: string;
	  }
	| {
			readonly kind: 'failure';
			readonly failures: readonly BotFailureRef[];
			readonly overflow: number;
	  }
	| {
			readonly kind: 'check-in';
			/** The execution this check-in was started to look at. */
			readonly watchedSessionId: string;
			/** Whole minutes the watched execution had run at creation. */
			readonly runningMinutes: number;
	  }
	| {
			readonly kind: 'remember';
			/** The user-authored message the pass reads for a rule. */
			readonly messageId: string;
	  }
	| {
			/** A mentioned bot answering in another bot's thread (bot-mentions). */
			readonly kind: 'mention';
			readonly hostBotId: string;
			/** The user message that mentioned this bot. */
			readonly messageId: string;
			/** The thread the hand-over answers in. */
			readonly threadId: string;
	  }
	| {
			/**
			 * A host bot's closing turn, once the bots a user's message mentions
			 * have finished and one replied (bot-mentions, ADR-0232).
			 */
			readonly kind: 'mention-replies';
			/** The user message that mentioned the bots. */
			readonly messageId: string;
			/** The thread they replied in. */
			readonly threadId: string;
	  };
const TRIGGER_NAME_ORDER = new Intl.Collator('en', {
	sensitivity: 'accent',
	numeric: true,
});
/**
 * The order every list of a bot's triggers is shown in: by name, ignoring
 * case, then by id. Saving or switching a trigger never moves it.
 */
export function compareBotTriggers(
	a: Readonly<{ name: string; id: string }>,
	b: Readonly<{ name: string; id: string }>,
): number {
	return (
		TRIGGER_NAME_ORDER.compare(a.name, b.name) ||
		(a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
	);
}
export type BotTriggerOrigin = Extract<
	BotSessionOrigin,
	{ readonly kind: 'trigger' | 'run-now' }
>;
export function botTriggerOrigin(
	origin: BotSessionOrigin,
): BotTriggerOrigin | null {
	return origin.kind === 'trigger' || origin.kind === 'run-now' ? origin : null;
}
/**
 * How far a remember execution's recording has got (ADR-0152). `done` and
 * `dropped` are final: `dropped` means the line was never written, because
 * every append attempt failed.
 */
export type BotRememberStep = 'marked' | 'appended' | 'done' | 'dropped';
export const BOT_REMEMBER_STEPS: readonly BotRememberStep[] = Object.freeze([
	'marked',
	'appended',
	'done',
	'dropped',
]);
/** The most append attempts a recorded line gets before it is dropped. */
export const BOT_REMEMBER_ATTEMPTS_MAX = 3;
/** The longest line a remember execution may record, in UTF-8 bytes. */
export const BOT_REMEMBER_LINE_BYTES = 500;
/**
 * A remember execution's recording, persisted step by step on its session
 * record so a restart completes it exactly once.
 */
export interface BotRememberMarker {
	/** The redacted line, one `- When …: …` line of at most 500 bytes. */
	readonly line: string;
	/** The index already held this exact line when it was marked. */
	readonly preexisting: boolean;
	/**
	 * The index could not be read when it was marked, so `preexisting` is not
	 * known yet: step 2 checks it before it appends.
	 */
	readonly unread?: true;
	/** The message log epoch when it was marked; a change means Clear chat. */
	readonly epoch: string;
	readonly step: BotRememberStep;
	/** Append attempts made so far, at most 3. */
	readonly attempts: number;
}
export interface BotSessionSnapshot {
	readonly agentId: string;
	readonly modelId: string | null;
	readonly reasoningEffort?: BotReasoningEffort | null;
	readonly signIn: BotSignIn;
	readonly approvalMode: BotApprovalMode;
	readonly instructions: string;
	readonly context: string;
}
export interface BotPermission {
	readonly id: string;
	readonly options: readonly {
		readonly optionId: string;
		readonly name: string;
		readonly kind: string;
	}[];
	readonly toolCall: JsonValue;
}
export interface BotExecutionInboxMessage {
	readonly id: string;
	readonly from: string;
	readonly text: string;
	readonly status: 'accepted' | 'consumed';
	readonly createdAt: number;
}
export interface BotExecutionRuntimeState {
	readonly revision: number;
	readonly epoch: string;
	readonly order: number;
	readonly triggerMessageId: string | null;
	/** The trigger message's attachments, snapshotted at dispatch. */
	readonly triggerAttachments?: readonly BotMessageAttachment[];
	readonly revoked: boolean;
	readonly supersededBy: string | null;
	readonly inbox: readonly BotExecutionInboxMessage[];
	readonly keys: Readonly<Record<string, JsonValue>>;
}
export interface BotSessionRecord {
	readonly runtimeDriver?: 'codex-cli' | 'claude-code-cli';
	readonly runtimeVersion?: string;
	readonly runtime?: BotExecutionRuntimeState;
	readonly id: string;
	readonly botId: string;
	readonly origin: BotSessionOrigin;
	readonly snapshot: BotSessionSnapshot;
	readonly state: BotSessionState;
	readonly startedAt: number;
	readonly endedAt: number | null;
	readonly durationMs: number;
	readonly open: boolean;
	readonly acpSessionId: string | null;
	readonly canLoad: boolean;
	readonly segments: number;
	readonly transcriptBytes: number;
	readonly truncated: boolean;
	readonly runnerOutput: string;
	readonly permission: BotPermission | null;
	readonly permissions: readonly BotPermission[];
	readonly queuedMessage: {
		readonly id: string;
		readonly text: string;
		readonly status: 'queued' | 'not-sent';
	} | null;
	readonly firing: 'pending' | 'sent' | 'skipped' | null;
	readonly reason: string | null;
	readonly cause?: BotFailureCause | null;
	readonly recoveryMayHaveLostUpdates: boolean;
	/** When the server handed the agent its task; null before hand-over. */
	readonly dispatchedAt?: number | null;
	/** Failed startup attempts, oldest first. History only. */
	readonly attempts?: readonly BotStartupAttempt[];
	/** Retries this execution may make, fixed when it was created. */
	readonly retryLimit?: number;
	/** When the next startup attempt is due, while waiting for it. */
	readonly retryAt?: number | null;
	/** The final failure, when the execution ended before hand-over. */
	readonly startupFailure?: BotStartupFailure | null;
	/** The outcome the execution reported with `outcome_report`. */
	readonly outcome?: BotExecutionOutcome | null;
	/** Present once the execution has waited on its own background work. */
	readonly backgroundWait?: BotBackgroundWait;
	/** A remember execution's recording, once it has a line to record. */
	readonly remember?: BotRememberMarker;
}
export const BOT_BACKGROUND_ITEMS_MAX = 32;
export const BOT_BACKGROUND_DESCRIPTION_BYTES = 256;
export interface BotBackgroundItem {
	readonly id: string;
	/** The agent's own task type, such as `local_bash` or `local_agent`. */
	readonly kind: string;
	/** Agent-written text, redacted and cut to 256 bytes. */
	readonly description: string;
}
/** What held an execution open after its turn ended, kept when it ends. */
export interface BotBackgroundWait {
	/** When the current wait began; null when not waiting. */
	readonly waitingSince: number | null;
	/** The items last seen holding the execution open. */
	readonly items: readonly BotBackgroundItem[];
	/** Items beyond the ones listed. */
	readonly omitted: number;
	/** Follow-up turns still expected for finished background tasks. */
	readonly followUps: number;
	readonly lastActivityAt: number;
	/** Done checks sent. */
	readonly checks: number;
	readonly lastCheckAt: number | null;
	readonly lastAnswer: 'waiting' | 'done' | null;
}
export type BotStartupStage =
	| 'prepare'
	| 'agent-check'
	| 'relay'
	| 'adapter-check'
	| 'agent-launch';
export type BotStartupCode =
	| 'engine-deadline'
	| 'engine-connection'
	| 'relay-not-ready'
	| 'adapter-timeout'
	| 'adapter-temporary'
	| 'adapter-lasting'
	| 'adapter-missing'
	| 'other';
export interface BotStartupFailure {
	readonly stage: BotStartupStage;
	readonly temporary: boolean;
	readonly code: BotStartupCode;
}
export interface BotStartupAttempt extends BotStartupFailure {
	readonly at: number;
	/** Redacted and cut to 256 bytes. */
	readonly cause: string;
}
export type BotOutcomeDisposition = 'outside-control' | 'needs-human' | 'fixed';
export interface BotExecutionOutcome {
	readonly disposition: BotOutcomeDisposition;
	readonly reason: string;
	readonly action: string | null;
	readonly triggerId: string | null;
	readonly at: number;
}
/** Set by a `needs-human` outcome; cleared by Resume or a `fixed` outcome. */
export interface BotTriggerBlocker {
	readonly id: string;
	readonly reason: string;
	readonly action: string;
	readonly sessionId: string;
	readonly at: number;
	/** Whether the one chat message for this blocker has been posted. */
	readonly notice: 'pending' | 'posted';
}
export type BotNeedsHumanPolicy = 'pause' | 'keep-running';
export const BOT_STARTUP_RETRIES_DEFAULT = 3;
export const BOT_STARTUP_RETRIES_MAX = 3;
/**
 * A session as lists show it: the record without its runner output, runtime
 * state and permission history, and with only the snapshot's agent, model and
 * approval mode. The full record comes with the session's transcript.
 */
export type BotSessionSummary = Omit<
	BotSessionRecord,
	'runnerOutput' | 'runtime' | 'permissions' | 'snapshot'
> & {
	readonly snapshot: Pick<
		BotSessionSnapshot,
		'agentId' | 'modelId' | 'approvalMode'
	>;
};
/** The most sessions one page may ask for. */
export const BOT_SESSION_PAGE_LIMIT = 200;
/** A page of a bot's sessions, active first, each group newest first. */
export interface BotSessionPage {
	readonly sessions: readonly BotSessionSummary[];
	/** Where the next page starts; null after the last. */
	readonly cursor: string | null;
}
export interface BotSession extends BotSessionRecord {
	readonly updates: readonly JsonValue[];
}
export interface BotMemory {
	readonly path: string;
	readonly title: string;
	readonly modifiedAt: number;
	readonly pinned: boolean;
}
/** The memory index file in a bot's memories directory. */
export const BOT_MEMORY_INDEX = 'MEMORY.md';
/**
 * `details.reason` of the `conflict` that refuses a memory create because a
 * file of that name exists in the bot's `memories` directory.
 */
export const BOT_MEMORY_EXISTS = 'memory-exists';
/** How much of the index reaches a session: Claude Code's native load limit. */
export const BOT_MEMORY_INDEX_LIMITS = Object.freeze({
	lines: 200,
	bytes: 25 * 1024,
});
export interface BotMemoryIndex {
	readonly modifiedAt: number;
	readonly lines: number;
	readonly bytes: number;
	/** More than 200 lines or 25 KB: later lines do not reach a session. */
	readonly overLimit: boolean;
	/**
	 * Lines are counted in the index's first 1 MiB only. When true, the index
	 * is larger than that and has more than `lines` lines. Absent means
	 * `lines` counts the whole index.
	 */
	readonly linesCapped?: boolean;
}
/** The Memories tab: the index apart from the ordinary memories. */
export interface BotMemoryListing {
	readonly index: BotMemoryIndex | null;
	readonly memories: readonly BotMemory[];
}
export interface BotInvalidation {
	readonly botId: string;
	readonly revision: number;
}

export type BotTriggerSchedule =
	| { readonly kind: 'cron'; readonly cron: string }
	| {
			readonly kind: 'every';
			readonly intervalMs: number;
			readonly anchor: number;
	  }
	| { readonly kind: 'once'; readonly at: number };
export type BotTriggerEventKind =
	| 'agent.finished'
	| 'agent.needsInput'
	| 'agent.blocked'
	| 'terminal.needsAttention'
	| 'terminal.commandFinished'
	| 'terminal.idle'
	| 'project.opened'
	| 'project.closed'
	| 'device.connected';
export type BotTriggerCondition =
	| BotTriggerSchedule
	| { readonly kind: 'event'; readonly event: BotTriggerEventKind }
	| BotObservationSource;
/** Anchors are server-owned and reset on save or enable. */
export interface BotTriggerDraft {
	readonly recovery?: BotRecoveryPolicy;
	readonly name: string;
	readonly enabled: boolean;
	readonly prompt: string;
	readonly condition:
		| Exclude<BotTriggerCondition, { kind: 'every' }>
		| { readonly kind: 'every'; readonly intervalMs: number };
	/** 0–3; absent means 3. */
	readonly startupRetries?: number;
	/** Absent means `pause`. */
	readonly onNeedsHuman?: BotNeedsHumanPolicy;
	/** Path of a script in the bot's container, absolute or relative to its
	 * home. It runs before a firing starts a session: any text on stdout skips
	 * the firing with that text as the reason. Absent means no gate. */
	readonly gate?: string;
	/** A message in the bot's own log whose thread its runs work in. Stored as
	 * the thread's root. Absent means they post top-level. */
	readonly threadId?: string;
}
export const BOT_TRIGGER_GATE_MAX_BYTES = 4096;
export interface BotTrigger extends Omit<BotTriggerDraft, 'condition'> {
	/** Present while the trigger waits for the user. */
	readonly blocker?: BotTriggerBlocker | null;
	readonly generation?: string;
	/** Advances when this trigger changes, never with scheduler bookkeeping. */
	readonly revision?: number;
	readonly health?: BotSourceHealth;
	readonly unsupported?: string;
	readonly id: string;
	readonly botId: string;
	readonly condition: BotTriggerCondition;
	readonly evaluatedThrough: number;
	readonly missedCount: number;
	readonly missedLatest: number | null;
}
export interface BotTriggerFiring {
	readonly id: string;
	readonly botId: string;
	readonly triggerId: string;
	readonly triggerName: string;
	readonly firedAt: number;
	readonly origin: 'trigger' | 'run-now';
	readonly sessionId: string | null;
	readonly outcome: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
	readonly reason: string | null;
	readonly cause?: BotFailureCause | null;
}
export interface BotUpcomingFiring {
	readonly triggerId: string;
	readonly triggerName: string;
	readonly at: number;
}
export interface BotUpcomingCursor {
	readonly at: number;
	readonly triggerId: string;
}
export interface BotUpcomingPage {
	readonly firings: readonly BotUpcomingFiring[];
	readonly next: BotUpcomingCursor | null;
}
export interface BotQueue {
	readonly botId: string;
	readonly items: readonly {
		readonly id: string;
		/** What started it; a manual run counts as its trigger. */
		readonly kind: Exclude<BotSessionOrigin['kind'], 'run-now'>;
		readonly sessionId: string | null;
		readonly triggerId: string | null;
		readonly triggerName: string | null;
		readonly fireTime: number | null;
		readonly enqueuedAt: number;
	}[];
}
export interface BotAgent {
	readonly extensionId: string;
	readonly extensionName: string;
	readonly id: string;
	readonly displayName: string;
	readonly autonomousOnly: boolean;
	readonly canLoad: boolean;
	readonly signInMethods: readonly ('device' | 'token')[];
	/** The agent's device sign-in, when it declares one. */
	readonly deviceSignIn: {
		readonly label: string;
		readonly help: string;
	} | null;
	readonly status: {
		readonly state: 'ready' | 'not-signed-in' | 'not-installed' | 'unavailable';
		readonly detail?: string;
		readonly action?: {
			readonly label: string;
			readonly kind:
				| 'sign-in'
				| 'build-image'
				| 'enable-extension'
				| 'install-extension';
		};
	};
	readonly models: {
		/** Choices are requested per bot through bots.models. */
		readonly source?: 'native-cli';
		readonly available: boolean;
		readonly value: readonly {
			readonly id: string;
			readonly displayName: string;
			readonly reasoningEfforts?: readonly BotReasoningEffort[];
		}[];
	};
	/**
	 * Whether the agent can run remember executions: only a driver that can
	 * turn every tool off can. Absent means not yet reported.
	 */
	readonly remember?:
		| { readonly available: true }
		| { readonly available: false; readonly reason: string };
}
