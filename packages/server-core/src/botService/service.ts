import type { BotWorkflowAccess } from './runtimeWorkflows.js';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { join } from 'node:path';
import type {
	BotAgentContribution,
	BotAgentLaunch,
	BotAgentModel,
	BotAgentResult,
	BotAgentStatus,
} from '@terminay/extension-api';
import type {
	BotAgent,
	BotBookmark,
	BotDraft,
	BotMessage,
	BotMessageAttachment,
	BotMessageOrigin,
	BotProfile,
	BotSessionOrigin,
	BotSessionRecord,
	BotSessionSnapshot,
	BotStartupStage,
	JsonValue,
} from '@terminay/protocol';
import {
	BOT_BACKGROUND_DESCRIPTION_BYTES,
	BOT_BACKGROUND_ITEMS_MAX,
	BOT_BANNER_LABEL_CHARS,
	BOT_MESSAGE_UPLOAD_LIMITS,
	BOT_STARTUP_RETRIES_DEFAULT,
	type BotBackgroundWait,
	botAttachmentLimit,
	botAttachmentType,
	botTriggerOrigin,
	foldTranscript,
	isBotImageMime,
	botCustomProviderUrl,
	botSignInIdentity,
	botReasoningContext,
	isBotReasoningEffort,
} from '@terminay/protocol';
import type { OperationRegistries, RequestContext } from '../types.js';
import {
	BotAgentProcess,
	type BotAgentProcessOptions,
	BotCleanupError,
} from './agentProcess.js';
import { assertBotAuthority } from './authority.js';
import { BotBannerStore, bannerValues, fillBannerMessage } from './banner.js';
import { BotCheckIns } from './checkIns.js';
import { BotConnectionResources } from './connections.js';
import { isBotCustomModelId } from './customProvider.js';
import type { BotCredentialLease } from './credentials.js';
import {
	BOT_KILL_DEADLINE_MS,
	type EngineDriver,
	type EngineResource,
	ownedResource,
} from './engine.js';
import type {
	BotEnvironmentDefinition,
	BotEnvironmentService,
	BotPreparedSession,
} from './environment.js';
import { botFailure, botFailureCause } from './failure.js';
import { BotFailureFollowUps } from './failureFollowUps.js';
import { parseMentions } from './mentionParse.js';
import {
	BOT_MENTION_PROMPT,
	BOT_MENTION_REPLIES_PROMPT,
	BotMentionHandOvers,
	type MentionEntry,
} from './mentions.js';
import { type BotCatalogModel, nativeBotModels } from './models.js';

/** Why a Custom Provider bot without a model starts nothing. */
const BOT_NO_MODEL =
	'This bot has no model chosen. Choose one under Configure › Agent › Sign-in.';
const customAddress = (signIn: BotProfile['signIn']): string | null =>
	signIn.kind === 'custom' ? signIn.baseUrl : null;

/** Shown while a blocked bot's earlier process cleanup is still unconfirmed. */
const BOT_CLEANUP_UNCONFIRMED =
	"An earlier execution's processes could not be cleaned up in the bot container. Check the container engine, then send a new message.";

import {
	type BotActionCall,
	describeRedactedBotAction,
} from './actionWording.js';
import {
	removeExecutionAttachments,
	writeExecutionAttachments,
} from './images.js';
import type { BotMemories } from './memories.js';
import { MessageMdxCompiler, messageMdx } from './messageMdx.js';
import { type BotActionRecord, BotMessageStore } from './messages.js';
import {
	BOT_BACKGROUND_STOPPED_REASON,
	BotBackgroundStoppedError,
	type BotNativeClient,
	type BotNativeTimers,
	type BotNativeWait,
	botAgentRememberFact,
	canDisableAllTools,
	launchLoadsNativeMemory,
} from './native.js';
import {
	botProcessCount,
	classifyProcessFailure,
} from './processExhaustion.js';
import {
	BOT_CLEANUP_FAILURE_LIMIT,
	BOT_REMEMBER_WAITING_MAX,
	type BotQueuedTurn,
	type BotQueueFailure,
	type BotRunResult,
	BotTurnQueue,
} from './queue.js';
import {
	BOT_REMEMBER_OUTPUT_BYTES,
	BOT_REMEMBER_TIMEOUT_MS,
	BotRemember,
} from './remember.js';
import { BotExecutionRuntime } from './runtime.js';
import {
	type BotRuntimeBridge,
	openBotRuntimeBridge,
} from './runtimeBridge.js';
import { BOT_SERVER_STOPPED_REASON, BotSessionStore } from './sessions.js';
import {
	BotStartupError,
	classifyStartup,
	StartupBudget,
	startupRetryDelay,
	startupStageNames,
} from './startup.js';
import {
	BotBlockedError,
	BotError,
	BotSkippedError,
	BotStore,
	text,
} from './store.js';
import { BotTriggers } from './triggers.js';

export interface BotAgents {
	botAgentContributions(): readonly {
		extensionId: string;
		extensionName?: string;
		contribution: BotAgentContribution;
	}[];
	botAgentModels(id: string): Promise<BotAgentResult<BotAgentModel[]>>;
	botAgentStatus(id: string): Promise<BotAgentResult<BotAgentStatus>>;
	botAgentLaunch(
		id: string,
		request: { modelId: string | null },
	): Promise<BotAgentResult<BotAgentLaunch>>;
}
/**
 * One bot execution's `terminay` relay handler, served by the host that owns
 * the MCP control socket (ADR-0100). It holds the execution's capability.
 */
export interface BotTerminayMcpHandler {
	handle(
		connection: number,
		message: unknown,
		reply: (message: unknown) => void,
	): void;
	closeConnection(connection: number): void;
	/** End every session and revoke the execution's capability. */
	close(): void;
}

/** The host seam through which a bot with Terminay MCP access reaches it. */
export interface BotTerminayMcpHost {
	/**
	 * Mint the execution's capability and serve it, or return undefined when
	 * Terminay MCP is off. `isAllowed` is checked before and after minting, so
	 * a start that races a toggle-off never leaves a capability behind.
	 */
	open(
		botId: string,
		executionId: string,
		isAllowed: () => boolean,
	): BotTerminayMcpHandler | undefined;
	/** Revoke every capability the bot's executions hold, aborting their work. */
	revokeBot(botId: string): void;
}

export interface BotServiceHooks {
	/** Present where the host serves Terminay MCP (ADR-0100). */
	readonly terminayMcp?: BotTerminayMcpHost;
	readonly sources?: import('./sourceRunner.js').BotSourceRunner;
	readonly serverId?: string;
	readonly closeConnection?: (connectionId: string) => void;
	readonly agents: BotAgents;
	readonly environment: Pick<
		BotEnvironmentService,
		'register' | 'prepareSession' | 'remove' | 'stop' | 'reconcileAll' | 'state'
	> &
		Partial<Pick<BotEnvironmentService, 'definition' | 'forget'>>;
	readonly driver: () => Promise<EngineDriver>;
	readonly deletion?: {
		begin(botId: string, deleteHome: boolean): void;
		cleanup(botId: string, deleteHome: boolean): Promise<boolean>;
	};
	readonly credentials: {
		acquire(
			botId: string,
			snapshot: BotSessionSnapshot,
		): Promise<BotCredentialLease>;
	};
	readonly removeHelpers: () => Promise<void>;
	/** Combine with Shell/Desktop counts before calling environment.setActivity. */
	/** `remembering` counts the remember executions among `running`. */
	readonly activity: (
		botId: string,
		running: number,
		queued: number,
		remembering: number,
	) => void;
	readonly process?: (options: BotAgentProcessOptions) => BotAgentProcess;
	readonly now?: () => number;
	/** Timers for the done check; tests inject a fake clock. */
	readonly nativeTimers?: BotNativeTimers;
	/** Timers for the check-in schedule; tests inject a fake clock. */
	readonly setTimeout?: (fn: () => void, ms: number) => unknown;
	readonly clearTimeout?: (handle: unknown) => void;
	readonly removeTriggers?: (botId: string) => Promise<void>;
	/** The vault side of Custom Provider sign-ins. */
	readonly customProvider?: {
		configured(botId: string, baseUrl: string): boolean;
		remove(botId: string, baseUrl: string): Promise<void>;
	};
	readonly validateSignIn?: (
		draft: BotDraft,
		signIn: BotProfile['signIn'],
		agent: BotAgentContribution,
	) => Promise<void>;
	readonly additionalOperations?: () => OperationRegistries;
	readonly dispose?: () => Promise<void>;
	readonly agentInfo?: () => Promise<BotAgent[]>;
	/** Startup retry delays in ms; tests shorten them. Defaults to 10/30/60 s. */
	readonly startupRetryDelays?: readonly number[];
	/** Jitter source for retry delays. */
	readonly random?: () => number;
	/** Executions in startup at once, across every bot. Defaults to 2. */
	readonly startupPermits?: number;
}
/** No attempt begins more than this long after an execution's first. */
export const BOT_STARTUP_WINDOW_MS = 5 * 60_000;
function utf8Slice(value: string, bytes: number): string {
	const buffer = Buffer.from(value);
	if (buffer.byteLength <= bytes) return value;
	return new TextDecoder()
		.decode(buffer.subarray(0, bytes))
		.replace(/\uFFFD$/, '');
}
/** The final failure of an execution that the next firing replaced. */
function replacedByNextFiring(last: BotStartupError): BotStartupError {
	return new BotStartupError(
		last.stage,
		last.code,
		true,
		'Replaced by the next firing of its trigger before it could start.',
	);
}
interface Live {
	runner: BotAgentProcess;
	client?: BotNativeClient;
	stop?: Promise<void>;
	closing: boolean;
	turn: boolean;
	/** Whether this execution was given the `terminay` server. */
	terminay: boolean;
}
/** Device settings override defaults at matching paths, preserving other files. */
export function botAgentConfigFiles(
	agent: BotAgentContribution,
	device: boolean,
) {
	return [
		...new Map(
			[
				...(agent.botConfigFiles ?? []),
				...(device ? (agent.deviceSignIn?.configFiles ?? []) : []),
			].map((file) => [file.path, file]),
		).values(),
	];
}

/** The server owns profiles, arbitration, ACP, permissions and all stored content. */
export class BotService extends EventEmitter {
	readonly messages: BotMessageStore;
	readonly messageMdx = new MessageMdxCompiler();
	readonly banners: BotBannerStore;
	/** Remember executions' prompts and recordings (ADR-0152). */
	readonly remember: BotRemember;
	readonly runtime: BotExecutionRuntime;
	private readonly messageDispatches = new Map<
		string,
		Promise<{ sessionId: string; queueId: string }>
	>();
	readonly queue: BotTurnQueue;
	readonly triggers: BotTriggers;
	readonly failureFollowUps: BotFailureFollowUps;
	readonly checkIns: BotCheckIns;
	readonly handOvers: BotMentionHandOvers;
	/** When each live execution last produced output or activity. */
	private readonly activityTimes = new Map<string, number>();
	readonly connections = new BotConnectionResources((id) =>
		this.hooks.closeConnection?.(id),
	);
	/** The window connection that sent each bot its latest message. */
	private readonly viewers = new Map<
		string,
		{ readonly clientId: string; readonly connectionId: string }
	>();

	/** Record the window that just messaged a bot, so its tools act there. */
	recordViewer(
		botId: string,
		viewer: { readonly clientId: string; readonly connectionId: string },
	): void {
		this.viewers.set(botId, viewer);
	}

	/** The window that sent the bot its latest message, while it is connected. */
	viewerOf(
		botId: string,
	): { readonly clientId: string; readonly connectionId: string } | undefined {
		return this.viewers.get(botId);
	}

	/** A connection closed: no bot is talking to it any more. */
	forgetViewerConnection(connectionId: string): void {
		for (const [botId, viewer] of this.viewers)
			if (viewer.connectionId === connectionId) this.viewers.delete(botId);
	}
	private readonly memoryWatches = new Map<
		string,
		{ connectionId: string; close: () => void }
	>();
	private readonly currentChats = new Map<string, string>();
	/** Executions that posted in another bot's channel (ADR-0163 check). */
	private readonly guestPosted = new Set<string>();
	private readonly live = new Map<string, Live>();
	private readonly activeRuns = new Map<
		string,
		{ botId: string; task: Promise<BotRunResult> }
	>();
	private readonly deleting = new Map<
		string,
		Promise<{ warning: string | null }>
	>();
	private readonly mutations = new Map<string, Promise<unknown>>();
	readonly now: () => number;
	private revision = 0;
	/** Startup reconciliation's server-wide part: the engine was reachable
	 * and leftover helpers were removed. One bot's cleanup never clears it. */
	private initialized = false;
	private shuttingDown = false;
	private reconciling?: { work: Promise<void>; full: boolean };
	/** Bots whose leftover session processes startup has not confirmed ended. */
	private readonly startupUncleaned = new Set<string>();
	/** A full reconciliation has marked every bot's startup cleanup. */
	private startupMarked = false;
	private readonly startupRetries = new Map<string, Promise<void>>();
	private readonly cancelledStarts = new Set<string>();
	/** Executions the next firing of their trigger replaces or finishes. */
	private readonly replacedStarts = new Set<string>();
	/** Executions waiting for a startup retry, by how the wait ends. */
	private readonly retryWaits = new Map<
		string,
		(outcome: 'stopped' | 'replaced') => void
	>();
	private startupBudgetValue?: StartupBudget;
	private get startupBudget(): StartupBudget {
		this.startupBudgetValue ??= new StartupBudget(
			this.hooks.startupPermits ?? 2,
		);
		return this.startupBudgetValue;
	}
	/** Turns this process is starting: running, but with no live runner yet. */
	private readonly starting = new Set<string>();
	/** Per bot, work executions that have not yet had their first container
	 * preparation, so a remember execution queued after them prepares after
	 * them and never holds back a container update they would apply. */
	private readonly workPreparations = new Map<string, Set<Promise<void>>>();
	private readonly stoppingBots = new Set<string>();
	/**
	 * Bumped whenever a bot's Terminay MCP access is taken away, so an
	 * execution that started before then never mints a capability (ADR-0100).
	 */
	private readonly mcpAccessGenerations = new Map<string, number>();
	private readonly detach: (() => void)[] = [];
	constructor(
		readonly bots: BotStore,
		readonly sessions: BotSessionStore,
		readonly memories: BotMemories,
		private readonly hooks: BotServiceHooks,
	) {
		super();
		this.now = hooks.now ?? Date.now;
		this.messages = new BotMessageStore(
			join(sessions.root, '..', 'messages'),
			this.now,
		);
		this.banners = new BotBannerStore(
			join(sessions.root, '..', 'messages'),
			(botId, revision) =>
				this.messages.recordEvent(botId, 'banner.changed', botId, revision),
			this.now,
		);
		const messageChanged = (botId: string) => {
			// A dispatch recorded, or a message deleted: advance or drop hand-overs.
			void this.handOvers?.poke(botId);
			this.emit('messages-changed', {
				botId,
				sequence: this.messages.sequence(botId),
			});
			this.changed(botId);
		};
		this.remember = new BotRemember({
			sessions,
			messages: this.messages,
			memories,
			redact: (botId, value) => this.redactMessage(botId, value),
		});
		this.messages.on('changed', messageChanged);
		this.detach.push(() => this.messages.off('changed', messageChanged));
		const bookmarksChanged = (botId: string) =>
			this.emit('bookmarks-changed', { botId });
		this.messages.on('bookmarks', bookmarksChanged);
		this.detach.push(() => this.messages.off('bookmarks', bookmarksChanged));
		this.triggers = new BotTriggers(this, bots, this.now);
		this.failureFollowUps = new BotFailureFollowUps(
			join(sessions.root, '..', 'failure-follow-ups'),
			{
				now: this.now,
				investigates: (botId) => {
					try {
						const bot = this.bots.get(botId);
						return (
							bot.enabled !== false &&
							bot.investigateFailures !== false &&
							!this.deleting.has(botId)
						);
					} catch {
						return false;
					}
				},
				// Active sessions and failure sessions of the last hour: all the
				// hourly limit and the one-at-a-time rule read.
				sessions: (botId) => {
					const active = this.sessions.active(botId);
					const seen = new Set(active.map((s) => s.id));
					return [
						...active,
						...this.sessions
							.records(
								botId,
								{ origin: 'failure', startedSince: this.now() - 3_600_000 },
								1_000,
							)
							.filter((s) => !seen.has(s.id)),
					];
				},
				redact: (botId, value) => this.redactMessage(botId, value),
				dispatch: (botId, prompt, origin, id) =>
					this.send(botId, prompt, undefined, origin, () => true, id),
				abandon: (id) =>
					this.abandonReserved(
						id,
						'The failure investigation could not be queued.',
					),
				firingFor: (botId, sessionId) => {
					try {
						return (
							this.triggers
								.firings(botId)
								.find((f) => f.sessionId === sessionId)?.id ?? null
						);
					} catch {
						return null;
					}
				},
				setTimeout: (fn, ms) => setTimeout(fn, ms),
				clearTimeout: (handle) =>
					clearTimeout(handle as ReturnType<typeof setTimeout>),
			},
		);
		this.handOvers = new BotMentionHandOvers(
			join(sessions.root, '..', 'mentions'),
			{
				session: (id) => {
					try {
						return this.sessions.get(id);
					} catch {
						return undefined;
					}
				},
				dispatch: (hostId, messageId) => {
					let message: BotMessage;
					try {
						message = this.messages.get(hostId, messageId);
					} catch {
						return undefined;
					}
					// A reply whose thread root was deleted went with it.
					if (message.threadId)
						try {
							this.messages.get(hostId, message.threadId);
						} catch {
							return undefined;
						}
					const d = message.dispatch;
					if (d?.state === 'started' && d.executionId)
						return { state: 'started', executionId: d.executionId };
					if (d?.state === 'failed') return { state: 'failed' };
					return { state: 'pending' };
				},
				unreachable: (botId) => {
					let bot: BotProfile;
					try {
						bot = this.bots.get(botId);
					} catch {
						return 'it was deleted';
					}
					if (this.deleting.has(botId)) return 'it is being deleted';
					if (bot.enabled === false) return 'it is disabled';
					return null;
				},
				replied: (hostId, threadId, executionIds) =>
					this.messages.hasGuestReply(hostId, threadId, executionIds),
				start: async (botId, origin, reservedId) => {
					try {
						return await this.send(
							botId,
							origin.kind === 'mention'
								? BOT_MENTION_PROMPT
								: BOT_MENTION_REPLIES_PROMPT,
							undefined,
							origin,
							() => true,
							reservedId,
						);
					} catch (error) {
						// A stopping server dispatches the reservation after a restart.
						if (!this.shuttingDown)
							this.abandonReserved(
								reservedId,
								'The hand-over could not be queued.',
							);
						throw error;
					}
				},
				changed: (hostId, messageId) => {
					try {
						this.messages.announce(hostId, messageId);
					} catch {}
				},
				notice: async (hostId, threadId, text) => {
					try {
						this.messages.recordActivity(
							hostId,
							null,
							{ text, tool: 'mention_hand_over', outcome: 'failed' },
							threadId,
						);
					} catch {}
				},
			},
		);
		this.checkIns = new BotCheckIns({
			now: this.now,
			holding: (id) => {
				const held = this.handOvers.holding(id);
				return held
					? {
							names: held.waiting.map((e) => {
								try {
									return this.bots.get(e.botId).name;
								} catch {
									return e.name;
								}
							}),
							threadId: held.threadId,
						}
					: undefined;
			},
			session: (id) => {
				try {
					return this.sessions.get(id);
				} catch {
					return undefined;
				}
			},
			sessions: (botId) => this.sessions.active(botId),
			dispatch: async (botId, prompt, origin) => {
				const reserved = randomBytes(12).toString('hex');
				try {
					return await this.send(
						botId,
						prompt,
						undefined,
						origin,
						() =>
							this.watchedRunning(origin.watchedSessionId) ||
							'The watched session is no longer running.',
						reserved,
					);
				} catch (error) {
					this.abandonReserved(reserved, 'The check-in could not be queued.');
					throw error;
				}
			},
			cancelQueued: (botId, watchedSessionId) => {
				for (const item of this.queue.list(botId))
					if (
						item.origin.kind === 'check-in' &&
						item.origin.watchedSessionId === watchedSessionId
					)
						this.queue.cancel(botId, item.id, 'The watched session ended.');
			},
			setTimeout: (fn, ms) =>
				hooks.setTimeout ? hooks.setTimeout(fn, ms) : setTimeout(fn, ms),
			clearTimeout: (handle) =>
				hooks.clearTimeout
					? hooks.clearTimeout(handle)
					: clearTimeout(handle as ReturnType<typeof setTimeout>),
		});
		const sessionState = ({
			record,
		}: {
			record: BotSessionRecord;
			previous: string;
		}) => {
			this.checkIns.sync(record);
			this.handOvers.ended(record);
			if (!['running', 'needs-you'].includes(record.state)) {
				this.endBackgroundWait(record);
				this.activityTimes.delete(record.id);
			}
			if (record.state === 'failed' || record.state === 'timed-out')
				void this.failureFollowUps.execution(record);
			else {
				// A completed trigger execution closes its failure episode.
				if (record.state === 'completed')
					void this.failureFollowUps.execution(record);
				if (!['queued', 'running', 'needs-you'].includes(record.state))
					void this.failureFollowUps.drain(record.botId);
			}
		};
		this.sessions.on('state', sessionState);
		this.detach.push(() => this.sessions.off('state', sessionState));
		this.queue = new BotTurnQueue({
			run: (item) => this.run(item),
			suspend: (id) => this.suspend(id),
			cancelled: (item, reason) => {
				const r = this.sessions.get(item.sessionId);
				this.sessions.patch(r.id, {
					queuedMessage: r.queuedMessage
						? { ...r.queuedMessage, status: 'not-sent' }
						: null,
					state: 'stopped',
					open: false,
					endedAt: this.now(),
					reason,
					...(r.origin.kind === 'chat'
						? {}
						: { firing: 'skipped', state: 'stopped', open: false, reason }),
				});
			},
			changed: (id, active, queued, remembering) => {
				this.hooks.activity(
					id,
					active,
					this.bots.get(id).enabled === false ? 0 : queued,
					remembering,
				);
				this.changed(id);
			},
			failure: (item, failure) => this.recordFinishFailure(item, failure),
		});
		for (const bot of bots.list())
			if (bot.enabled === false) this.queue.pause(bot.id);
		this.runtime = new BotExecutionRuntime(
			this,
			() => this.driverForRuntime(),
			hooks.serverId ?? 'server',
		);
		for (const source of [bots, sessions, memories]) {
			const changed = ({ botId }: { botId: string }) => this.changed(botId);
			source.on('changed', changed);
			this.detach.push(() => source.off('changed', changed));
		}
		const reordered = ({ revision }: { revision: number }) =>
			this.emit('reordered', { revision });
		bots.on('reordered', reordered);
		this.detach.push(() => bots.off('reordered', reordered));
		for (const bot of bots.list()) {
			this.register(bot);
			this.importMessages(bot.id);
		}
	}
	/** When this live execution last produced output or activity. */
	lastActivity(id: string): number | undefined {
		return this.activityTimes.get(id);
	}
	/** False too when the watched record has been pruned. */
	private watchedRunning(id: string): boolean {
		try {
			return this.sessions.get(id).state === 'running';
		} catch {
			return false;
		}
	}
	/** Stop a reserved record that was created but never queued. */
	private abandonReserved(id: string, reason: string): void {
		try {
			const r = this.sessions.get(id);
			if (
				r.state === 'queued' &&
				![...this.queue.list(r.botId), ...this.queue.active(r.botId)].some(
					(i) => i.sessionId === id,
				)
			)
				this.sessions.patch(id, {
					state: 'stopped',
					open: false,
					// Otherwise it counts as unfinished until the next restart.
					...(r.firing === 'pending' ? { firing: 'skipped' as const } : {}),
					endedAt: this.now(),
					reason,
				});
		} catch {}
	}
	/** Tell the user directly: follow-up may be off, suppressed or discarded. */
	private postBackgroundStoppedNotice(record: BotSessionRecord): void {
		try {
			this.messages.post(
				record.botId,
				'bot',
				`Session ${record.id} ended because its background work was stopped at a time limit, so its task may be unfinished. Open it in Sessions to see what it completed.`,
				record.id,
				`background-stopped:${record.id}`,
			);
		} catch (error) {
			console.error(
				`[terminay] bot notice failed: bot=${record.botId} session=${record.id}:`,
				error,
			);
		}
	}
	/** Tell the user once about work the server cut off when it stopped. */
	private postServerStoppedNotice(record: BotSessionRecord): void {
		if (
			record.state !== 'interrupted' ||
			record.reason !== BOT_SERVER_STOPPED_REASON ||
			record.origin.kind === 'remember' ||
			record.origin.kind === 'check-in' ||
			// Nothing was cut off before hand-over, except a user's message.
			(record.dispatchedAt == null && record.origin.kind !== 'chat') ||
			(record.endedAt ?? 0) <= this.messages.clearedAt(record.botId)
		)
			return;
		try {
			this.messages.post(
				record.botId,
				'bot',
				`The server stopped while session ${record.id} was running, so its task may be unfinished. Send a message to start a new session and carry on.`,
				record.id,
				`server-stopped:${record.id}`,
			);
		} catch (error) {
			console.error(
				`[terminay] bot notice failed: bot=${record.botId} session=${record.id}:`,
				error,
			);
		}
	}
	/** A bot's sessions that have not ended or still have a live process. */
	private liveOrActive(botId: string): string[] {
		const ids = new Set(this.sessions.active(botId).map((s) => s.id));
		for (const id of this.live.keys())
			if (this.sessions.botOf(id) === botId) ids.add(id);
		return [...ids];
	}
	private importMessages(botId: string): void {
		if (this.messages.imported(botId)) return;
		for (const session of this.sessions.each(botId, { origin: 'chat' }, true)) {
			for (const item of foldTranscript(this.sessions.get(session.id).updates))
				if (item.kind === 'user' || item.kind === 'agent') {
					const message = this.messages.post(
						botId,
						item.kind === 'user' ? 'user' : 'bot',
						item.text,
						item.kind === 'agent' ? session.id : null,
						`import:${session.id}:${item.key}`,
					);
					if (item.kind === 'user')
						this.messages.setDispatch(botId, message.id, {
							state: 'started',
							executionId: session.id,
						});
				}
		}
		this.messages.markImported(botId);
	}
	async watchMemories(botId: string, context: RequestContext): Promise<string> {
		assertBotAuthority(context);
		if (
			[...this.memoryWatches.values()].filter(
				(w) => w.connectionId === context.connectionId,
			).length >= 32
		)
			throw new BotError('resource', 'too many memory watches');
		const unwatch = await this.memories.watch(botId, () => undefined);
		try {
			assertBotAuthority(context);
		} catch (error) {
			unwatch();
			throw error;
		}
		const id = randomBytes(12).toString('hex');
		const close = this.connections.bind(context, () => {
			unwatch();
			this.memoryWatches.delete(id);
		});
		this.memoryWatches.set(id, { connectionId: context.connectionId, close });
		return id;
	}
	unwatchMemories(id: string, context: RequestContext): void {
		assertBotAuthority(context);
		const watch = this.memoryWatches.get(id);
		if (watch?.connectionId !== context.connectionId)
			throw new BotError('not_found', 'memory watch not found');
		watch.close();
	}
	invalidate(botId: string): void {
		this.changed(botId);
	}
	private changed(botId: string): void {
		this.emit('changed', { botId, revision: ++this.revision });
	}
	private register(bot: BotProfile): void {
		const agent = this.hooks.agents
			.botAgentContributions()
			.find((a) => a.contribution.id === bot.agentId)?.contribution;
		let previous: BotEnvironmentDefinition | undefined;
		try {
			previous = this.hooks.environment.definition?.(bot.id);
		} catch {
			/* A new bot has no environment definition yet. */
		}
		this.hooks.environment.register({
			...previous,
			id: bot.id,
			configFiles: agent
				? botAgentConfigFiles(agent, bot.signIn.kind === 'device').map((f) => ({
						path: f.path,
						content: f.contents,
					}))
				: previous?.configFiles,
			nativeMemory: agent
				? agent.nativeMemory?.directory
				: previous?.nativeMemory,
		});
	}
	additionalOperations(): OperationRegistries {
		return this.hooks.additionalOperations?.() ?? {};
	}
	async agents(): Promise<BotAgent[]> {
		if (this.hooks.agentInfo) return this.hooks.agentInfo();
		return Promise.all(
			this.hooks.agents
				.botAgentContributions()
				.map(async (entry): Promise<BotAgent> => {
					const models = await this.hooks.agents.botAgentModels(
						entry.contribution.id,
					);
					const status = await this.hooks.agents.botAgentStatus(
						entry.contribution.id,
					);
					return {
						extensionId: entry.extensionId,
						extensionName: entry.extensionName ?? entry.extensionId,
						id: entry.contribution.id,
						displayName: entry.contribution.displayName,
						autonomousOnly: entry.contribution.autonomousOnly,
						canLoad: this.bots
							.list()
							.some(
								(b) =>
									b.agentId === entry.contribution.id &&
									this.sessions.exists(b.id, { canLoad: true }),
							),
						signInMethods: [
							...(entry.contribution.deviceSignIn ? ['device' as const] : []),
							...(entry.contribution.credentialSecrets?.length
								? ['token' as const]
								: []),
						],
						deviceSignIn: entry.contribution.deviceSignIn
							? {
									label: entry.contribution.deviceSignIn.label,
									help: entry.contribution.deviceSignIn.help,
								}
							: null,
						models: {
							...(entry.contribution.modelSource
								? { source: entry.contribution.modelSource }
								: {}),
							available: models.available,
							value: models.available ? models.value : [],
						},
						remember: botAgentRememberFact(entry.contribution.nativeDriver),
						status: status.available
							? status.value.state === 'ready'
								? { state: 'ready' }
								: {
										state: 'not-signed-in',
										...(status.value.detail === undefined
											? {}
											: { detail: status.value.detail }),
										action: { label: 'Sign in', kind: 'sign-in' },
									}
							: { state: 'unavailable' },
					};
				}),
		);
	}
	/** The extension's activation cache contains only its own choices. CLI
	 * discovery is scoped to the bot and never populates the shared list. */
	private async listedModels(
		agent: BotAgentContribution,
		botId?: string,
		signal?: AbortSignal,
	): Promise<BotAgentResult<readonly BotCatalogModel[]>> {
		const listed = await this.hooks.agents.botAgentModels(agent.id);
		if (!listed.available || agent.modelSource !== 'native-cli') return listed;
		try {
			const bot = botId ? this.bots.get(botId) : undefined;
			const models = await nativeBotModels(
				await this.hooks.driver(),
				agent.nativeDriver,
				this.hooks.serverId ?? 'server',
				bot?.agentId === agent.id && bot.signIn.kind === 'device'
					? bot.id
					: undefined,
				signal,
			);
			if (models.length) return { available: true, value: models };
		} catch {
			signal?.throwIfAborted();
		}
		return { available: false, reason: 'unavailable' };
	}
	async models(botId: string, signal: AbortSignal) {
		const bot = this.bots.get(botId);
		if (bot.signIn.kind === 'custom')
			throw new BotError(
				'validation',
				'Choose a Custom Provider model under Sign-in.',
			);
		const result = await this.listedModels(
			this.agent(bot.agentId),
			botId,
			signal,
		);
		return {
			agentId: bot.agentId,
			available: result.available,
			value: result.available ? result.value : [],
		};
	}
	private agent(id: string): BotAgentContribution {
		const found = this.hooks.agents
			.botAgentContributions()
			.find((a) => a.contribution.id === id)?.contribution;
		if (!found) throw new BotError('unavailable', 'bot agent is unavailable');
		return found;
	}
	async save(draft: BotDraft, expectedRevision?: number): Promise<BotProfile> {
		const credentialVariable =
			draft.signIn?.kind === 'token'
				? draft.signIn.environmentVariable
				: undefined;
		const agent = this.agent(draft.agentId);
		if (
			draft.signIn?.kind === 'token' &&
			!agent.credentialSecrets?.some(
				(s) => s.environmentVariable === credentialVariable,
			)
		)
			throw new BotError(
				'validation',
				'agent does not declare this credential',
			);
		// Listed before the bot is read: what is read below is written back, and a
		// sign-in may complete while an extension lists its models.
		const current = draft.id ? this.bots.get(draft.id) : undefined;
		const effort = draft.reasoningEffort;
		if (
			effort !== undefined &&
			effort !== null &&
			!isBotReasoningEffort(effort)
		)
			throw new BotError('validation', 'Unknown reasoning level.');
		const context = draft.expectedReasoningContext;
		if (
			context !== undefined &&
			(!current || context !== botReasoningContext(current) ||
				effort === undefined || draft.agentId !== current.agentId ||
				draft.modelId !== undefined || draft.signIn !== undefined)
		)
			throw new BotError('conflict', 'The model or sign-in changed. Choose the reasoning level again.');
		const changesEffort =
			isBotReasoningEffort(effort) && effort !== current?.reasoningEffort;
		const effortRevision = changesEffort || context !== undefined ? this.bots.revision : undefined;
		if (
			effortRevision !== undefined &&
			expectedRevision !== undefined &&
			expectedRevision !== effortRevision
		)
			throw new BotError(
				'conflict',
				'Bot settings changed. Choose the reasoning level again.',
			);
		if (
			changesEffort &&
			(!current?.modelId ||
				current.modelId === 'default' ||
				current.agentId !== agent.id ||
				(draft.modelId !== undefined && draft.modelId !== current.modelId) ||
				(draft.signIn !== undefined &&
					botSignInIdentity(draft.signIn) !==
						botSignInIdentity(current.signIn)) ||
				current.signIn.kind === 'custom' ||
				agent.modelSource !== 'native-cli')
		)
			throw new BotError(
				'validation',
				'Save a supported model before setting its reasoning level.',
			);
		const kind = draft.signIn?.kind ?? current?.signIn.kind;
		const keepsModel = (bot?: BotProfile) =>
			bot?.agentId === agent.id && bot.modelId === draft.modelId;
		const listed =
			changesEffort ||
			(draft.modelId && kind !== 'custom' && !keepsModel(current))
				? await this.listedModels(agent, draft.id)
				: undefined;
		if (
			changesEffort &&
			(!listed?.available ||
				!listed.value
					.find((model) => model.id === current?.modelId)
					?.reasoningEfforts?.includes(effort))
		)
			throw new BotError(
				'validation',
				'This model does not list that reasoning level.',
			);
		if (effortRevision !== undefined && this.bots.revision !== effortRevision)
			throw new BotError('conflict', 'Bot settings changed. Choose the reasoning level again.');
		const previous = draft.id ? this.bots.get(draft.id) : undefined;
		// Another harness takes another address layout, so its provider goes.
		const otherHarness =
			previous !== undefined &&
			previous.agentId !== agent.id &&
			this.driverOf(previous.agentId) !== agent.nativeDriver;
		const customProviderUrl = otherHarness
			? null
			: (previous?.customProviderUrl ?? null);
		let signIn: BotProfile['signIn'] = draft.signIn ??
			previous?.signIn ?? { kind: 'none' };
		if (signIn.kind === 'custom') {
			const baseUrl = botCustomProviderUrl(signIn.baseUrl);
			if (otherHarness) signIn = { kind: 'none' };
			// A provider the save only carries over does not need its key to be
			// readable, or nothing else about the bot could be changed.
			else if (
				!previous ||
				baseUrl === null ||
				baseUrl !== customProviderUrl ||
				((previous.signIn.kind !== 'custom' ||
					previous.signIn.baseUrl !== baseUrl) &&
					!this.hooks.customProvider?.configured(previous.id, baseUrl))
			)
				throw new BotError(
					'validation',
					'Save the Custom Provider’s Base URL and API key first.',
				);
			else signIn = { kind: 'custom', baseUrl };
		}
		// Models belong to a provider: entering or leaving one clears the model.
		const providerChanged =
			previous !== undefined &&
			customAddress(previous.signIn) !== customAddress(signIn);
		if (draft.modelId && !providerChanged) {
			if (signIn.kind === 'custom') {
				if (!isBotCustomModelId(draft.modelId))
					throw new BotError('validation', 'that is not a model ID');
			} else if (!keepsModel(previous)) {
				if (
					!listed?.available ||
					!listed.value.some((m) => m.id === draft.modelId)
				)
					throw new BotError('validation', 'model is not listed by this agent');
			}
		}
		// A device sign-in is recorded only when the agent's own sign-in
		// succeeds inside the container; a client cannot claim one.
		if (
			signIn.kind === 'device' &&
			(previous?.signIn.kind !== 'device' || previous.agentId !== agent.id)
		)
			throw new BotError(
				'validation',
				`Use ${agent.deviceSignIn?.label ?? 'the agent’s sign-in'} to sign this bot in.`,
			);
		await this.hooks.validateSignIn?.(draft, signIn, agent);
		if (draft.id && this.deleting.has(draft.id))
			throw new BotError('conflict', 'This bot is being deleted.');
		// The key goes before its address is forgotten, so a vault that cannot
		// delete it refuses the save and leaves both as they were.
		if (otherHarness && previous.customProviderUrl)
			await this.hooks.customProvider?.remove(
				previous.id,
				previous.customProviderUrl,
			);
		const bot = this.bots.save(
			{
				...draft,
				...(context !== undefined && previous ? { name: previous.name } : {}),
				signIn,
				customProviderUrl,
				...(providerChanged ? { modelId: null } : {}),
				...(agent.autonomousOnly ? { approvalMode: 'autonomous' } : {}),
			},
			expectedRevision ?? effortRevision,
		);
		// Taking Terminay MCP access away applies at once, to running
		// executions too, before the save is reported (ADR-0100).
		if (previous?.terminayMcpAccess === true && bot.terminayMcpAccess !== true)
			this.revokeTerminayMcp(bot.id);
		this.register(bot);
		if (bot.investigateFailures === false || bot.enabled === false)
			this.failureFollowUps.clear(bot.id);
		// Turning Remember rules off cancels the passes that have not started.
		if (!this.rememberAvailable(bot))
			this.queue.cancelRemember(bot.id, 'Remember rules was turned off.');
		if (previous && previous.enabled !== bot.enabled) {
			this.triggers.availability(bot.id, bot.enabled !== false);
			if (bot.enabled === false) this.queue.pause(bot.id);
			else if (!this.queue.blocked(bot.id)) this.queue.unblock(bot.id);
		}
		return bot;
	}
	/** End every Terminay MCP capability of the bot's executions, and fence
	 * off executions that are still starting (ADR-0100). */
	private revokeTerminayMcp(botId: string): void {
		this.mcpAccessGenerations.set(
			botId,
			(this.mcpAccessGenerations.get(botId) ?? 0) + 1,
		);
		this.hooks.terminayMcp?.revokeBot(botId);
	}

	/**
	 * How an execution opens Terminay MCP, decided from the bot's current
	 * record, not its snapshot. Undefined when the bot has no access.
	 */
	private terminayMcpOpener(
		botId: string,
		executionId: string,
	): (() => BotTerminayMcpHandler | undefined) | undefined {
		const host = this.hooks.terminayMcp;
		if (host === undefined) return undefined;
		const generation = this.mcpAccessGenerations.get(botId) ?? 0;
		const isAllowed = () => {
			if ((this.mcpAccessGenerations.get(botId) ?? 0) !== generation)
				return false;
			try {
				return this.bots.get(botId).terminayMcpAccess === true;
			} catch {
				return false;
			}
		};
		if (!isAllowed()) return undefined;
		return () => host.open(botId, executionId, isAllowed);
	}

	private driverOf(agentId: string): string | undefined {
		return this.hooks.agents
			.botAgentContributions()
			.find((a) => a.contribution.id === agentId)?.contribution.nativeDriver;
	}
	/**
	 * Record the bot's saved Custom Provider and sign in with it, or forget it.
	 * The caller has already stored the key, and removes a replaced one.
	 */
	setCustomProvider(botId: string, baseUrl: string | null): void {
		const bot = this.bots.get(botId);
		if (this.deleting.has(botId))
			throw new BotError('conflict', 'This bot is being deleted.');
		const signIn: BotProfile['signIn'] =
			baseUrl !== null
				? { kind: 'custom', baseUrl }
				: bot.signIn.kind === 'custom'
					? { kind: 'none' }
					: bot.signIn;
		const saved = this.bots.save({
			...bot,
			signIn,
			customProviderUrl: baseUrl,
			...(customAddress(bot.signIn) !== customAddress(signIn)
				? { modelId: null }
				: {}),
		});
		this.register(saved);
		this.changed(botId);
	}

	/** Record (or forget) the device sign-in now held in the bot's own home. */
	async setDeviceSignIn(botId: string, signedIn: boolean): Promise<void> {
		const bot = this.bots.get(botId);
		const agent = this.agent(bot.agentId);
		if (signedIn && !agent.deviceSignIn)
			throw new BotError('validation', 'this agent has no device sign-in');
		const saved = this.bots.save(
			{
				...bot,
				signIn: signedIn ? { kind: 'device' } : { kind: 'none' },
				...(bot.signIn.kind === 'custom' ? { modelId: null } : {}),
			},
			undefined,
			{ deviceSignInChanged: true },
		);
		this.register(saved);
		this.changed(botId);
	}
	remove(
		botId: string,
		deleteHome: boolean,
		confirmed: boolean,
	): Promise<{ warning: string | null }> {
		if (!confirmed)
			return Promise.reject(
				new BotError('validation', 'deleting a bot requires confirmation'),
			);
		const existing = this.deleting.get(botId);
		if (existing) return existing;
		const task = this.removeNow(botId, deleteHome, confirmed);
		this.deleting.set(botId, task);
		void task.finally(() => this.deleting.delete(botId)).catch(() => undefined);
		return task;
	}
	private async removeNow(
		botId: string,
		deleteHome: boolean,
		confirmed: boolean,
	): Promise<{ warning: string | null }> {
		if (!confirmed)
			throw new BotError('validation', 'deleting a bot requires confirmation');
		this.bots.get(botId);
		this.hooks.deletion?.begin(botId, deleteHome);
		// A host being deleted hands nothing over while its sessions stop.
		this.handOvers.clear(botId);
		// Revocation happens before any engine-dependent process cleanup.
		this.revokeTerminayMcp(botId);
		for (const id of this.liveOrActive(botId)) this.runtime.revoke(id);
		await this.stopBot(botId).catch(() => undefined);
		await this.mutations.get(botId)?.catch(() => undefined);
		// An unreachable engine cannot confirm process cleanup, but local ACP
		// observations must settle before their diagnostic records are removed.
		await Promise.allSettled(
			this.liveOrActive(botId).map(async (id) => {
				this.live.get(id)?.client?.dispose();
				await this.closeLive(id, 'bot-stop');
			}),
		);
		await Promise.allSettled(
			[...this.activeRuns.values()]
				.filter((r) => r.botId === botId)
				.map((r) => r.task),
		);
		let removed = true;
		if (this.hooks.deletion)
			removed = await this.hooks.deletion.cleanup(botId, deleteHome);
		else await this.hooks.environment.remove(botId, deleteHome);
		this.hooks.environment.forget?.(botId);
		this.triggers.removeBot(botId);
		this.failureFollowUps.removeBot(botId);
		this.handOvers.removeBot(botId);
		this.startupUncleaned.delete(botId);
		await this.hooks.removeTriggers?.(botId);
		const address = this.bots.get(botId).customProviderUrl;
		if (address)
			await this.hooks.customProvider
				?.remove(botId, address)
				.catch(() => undefined);
		this.sessions.removeBot(botId);
		this.banners.removeBot(botId);
		this.messages.removeBot(botId);
		this.workflows?.store.removeBot(botId);
		this.bots.remove(botId);
		this.currentChats.delete(botId);
		return {
			warning: removed
				? null
				: 'Bot deleted. Container resources could not be removed because the original engine is unavailable or could not complete removal. Removal is pending until that engine returns.',
		};
	}
	get sourceRunner() {
		return this.hooks.sources;
	}
	assertEnabled(botId: string): void {
		if (this.bots.get(botId).enabled === false)
			throw new BotBlockedError(
				'disabled',
				'Bot is disabled. Enable bot to run it.',
			);
	}
	enableBot(botId: string, enabled: boolean, revision?: number): void {
		if (typeof enabled !== 'boolean')
			throw new BotError('validation', 'enabled must be boolean');
		const bot = this.bots.get(botId);
		this.bots.save({ ...bot, enabled }, revision);
		if (!enabled) this.failureFollowUps.clear(botId);
		this.triggers.availability(botId, enabled);
		if (enabled) {
			if (!this.queue.blocked(botId)) this.queue.unblock(botId);
		} else {
			this.queue.pause(botId);
			const active = this.queue.active(botId);
			this.hooks.activity(
				botId,
				active.length,
				0,
				active.filter((i) => i.origin.kind === 'remember').length,
			);
		}
	}
	/** Where this server keeps workflows; absent when it keeps none. */
	workflows: BotWorkflowAccess | undefined;
	driverForRuntime(): Promise<EngineDriver> {
		return this.hooks.driver();
	}
	async redactMessage(botId: string, value: string): Promise<string> {
		const bot = this.bots.get(botId);
		value = this.runtime.sanitizeSecrets(botId, value);
		const snapshot = { ...bot, context: '', signIn: bot.signIn };
		let lease: BotCredentialLease | undefined;
		try {
			lease = await this.hooks.credentials.acquire(botId, snapshot);
			return lease.redact(value);
		} catch {
			if (bot.signIn.kind === 'none') return value;
			throw new BotError(
				'unavailable',
				'Unable to safely persist message with the current sign-in',
			);
		} finally {
			lease?.release();
		}
	}
	/**
	 * Redact many strings under one credential lease. The caller must release
	 * it. Refuses, as a message post does, when a sign-in cannot be read.
	 */
	async openRedactor(
		botId: string,
	): Promise<{ redact(value: string): string; release(): void }> {
		const bot = this.bots.get(botId);
		let lease: BotCredentialLease | undefined;
		try {
			lease = await this.hooks.credentials.acquire(botId, {
				...bot,
				context: '',
				signIn: bot.signIn,
			});
		} catch {
			if (bot.signIn.kind !== 'none')
				throw new BotError(
					'unavailable',
					"Unable to safely read this bot's content with its current sign-in",
				);
		}
		return {
			redact: (value) => {
				const clean = this.runtime.sanitizeSecrets(botId, value);
				return lease ? lease.redact(clean) : clean;
			},
			release: () => lease?.release(),
		};
	}
	/** Stage one user-supplied file of any type. Its bytes are untrusted: the
	 * store types them by content and bounds them by that type. */
	async uploadUserFile(
		botId: string,
		name: string,
		bytes: Uint8Array,
	): Promise<{ token: string; attachment: Omit<BotMessageAttachment, 'id'> }> {
		this.assertEnabled(botId);
		if (bytes.length < 1)
			throw new BotError('validation', 'Empty files cannot be attached');
		if (bytes.length > botAttachmentLimit(botAttachmentType(bytes)))
			throw new BotError(
				'validation',
				isBotImageMime(botAttachmentType(bytes))
					? 'Images must be 7 MiB or smaller'
					: 'Files must be 5 MiB or smaller',
			);
		return this.serialize(botId, async () => {
			if (this.deleting.has(botId))
				throw new BotError('conflict', 'This bot is being deleted.');
			const safe = await this.redactMessage(botId, name);
			return this.messages.stage(botId, safe, bytes);
		});
	}
	async postUserMessage(
		botId: string,
		body: string,
		key: string,
		uploads: readonly string[] = [],
		/** A root's ID: post as a reply in that thread. */
		threadId?: string,
	): Promise<{
		message: BotMessage;
		sessionId?: string;
		queueId?: string;
		error?: string;
	}> {
		text(body, 65536, 'message', uploads.length > 0);
		const { reply } = await this.acceptUserMessage(botId, key, {
			body,
			uploads,
			...(threadId === undefined ? {} : { threadId }),
		});
		return reply;
	}
	/**
	 * Store a user message and register its dispatch in the bot's serialized
	 * section. `prepare` checks the banner action in that same section.
	 */
	private async acceptUserMessage(
		botId: string,
		key: string,
		input: {
			readonly body?: string;
			readonly uploads?: readonly string[];
			readonly threadId?: string;
			/** Returns the body and its origin, checked inside the section. */
			readonly prepare?: () => {
				readonly body: string;
				readonly origin?: BotMessageOrigin;
			};
		},
	) {
		this.assertEnabled(botId);
		return this.serialize(botId, async () => {
			if (this.deleting.has(botId))
				throw new BotError('conflict', 'This bot is being deleted.');
			this.bots.get(botId);
			// A prepared message (a banner action) is checked against state the
			// runtime can change while this section waits on redaction, so its
			// checks run once before the waits and again, synchronously, after.
			const enabledPrepare = input.prepare
				? () => {
						this.assertEnabled(botId);
						return input.prepare!();
					}
				: undefined;
			const prepared = enabledPrepare?.(),
				body = prepared ? prepared.body : (input.body ?? '');
			text(body, 65536, 'message', (input.uploads?.length ?? 0) > 0);
			this.importMessages(botId);
			const safe = await this.redactMessage(botId, body),
				safeKey = await this.redactMessage(botId, key);
			let origin = prepared?.origin;
			if (origin) {
				const values: Record<string, string | number> = {};
				for (const [name, value] of Object.entries(origin.values))
					values[name] =
						typeof value === 'string'
							? await this.redactMessage(botId, value)
							: value;
				origin = {
					...origin,
					// A redaction marker can lengthen a label past the limit.
					label: [...(await this.redactMessage(botId, origin.label))]
						.slice(0, BOT_BANNER_LABEL_CHARS)
						.join(''),
					values,
				};
			}
			if (enabledPrepare) {
				const again = enabledPrepare();
				if (again.body !== body)
					throw new BotError(
						'conflict',
						'The banner changed; it shows its new page now',
					);
			}
			// A banner action's words are the bot's: they never hand work to
			// another bot, as they never teach Remember (bot-banner).
			const mentioned = origin
				? { order: [], overflow: [] }
				: this.mentionsOf(botId, safe);
			const posted = this.messages.post(
				botId,
				'user',
				safe,
				null,
				safeKey,
				[],
				input.uploads ?? [],
				input.threadId,
				{
					mentions: mentioned.order.map((e) => e.botId),
					mentionsOverflow: mentioned.overflow.map((e) => e.botId),
					...(origin ? { origin } : {}),
				},
			);
			// Stored with the message, before its host is dispatched.
			this.handOvers.start(
				botId,
				posted.id,
				posted.threadId ?? posted.id,
				mentioned.order,
				mentioned.overflow,
			);
			return {
				messageId: posted.id,
				reply: this.replyToUserMessage(botId, posted),
			};
		});
	}
	/**
	 * A banner action (bot-banner, ADR-0180): check it against the banner the
	 * page was loaded from, fill in its message, and post it as the user, all
	 * in the serialized section that stores the message. Returns once stored;
	 * the reply starts without the page waiting for it.
	 */
	async postBannerAction(
		botId: string,
		input: {
			readonly contentRevision: unknown;
			readonly actionId: unknown;
			readonly values: unknown;
			readonly key: string;
		},
	): Promise<{ messageId: string }> {
		const prepare = () => {
			const { banner } = this.banners.get(botId);
			if (!banner) throw new BotError('not_found', 'This bot has no banner');
			if (input.contentRevision !== banner.contentRevision)
				throw new BotError(
					'conflict',
					'The banner changed; it shows its new page now',
				);
			const action = banner.actions.find((a) => a.id === input.actionId);
			if (!action)
				throw new BotError('not_found', 'The banner has no such action');
			const values = bannerValues(input.values);
			const body = fillBannerMessage(action.message, values);
			const origin: BotMessageOrigin = {
				kind: 'banner',
				actionId: action.id,
				label: action.label,
				values,
			};
			return { body, origin };
		};
		const { messageId, reply } = await this.acceptUserMessage(
			botId,
			input.key,
			{
				prepare,
			},
		);
		void reply.catch(() => undefined);
		return { messageId };
	}
	/**
	 * Start the reply to a stored user message and, for words the user wrote,
	 * queue the remember pass. A banner action's words are the bot's, so they
	 * are never remembered (bot-banner).
	 */
	private replyToUserMessage(
		botId: string,
		message: BotMessage,
	): Promise<{
		message: BotMessage;
		sessionId?: string;
		queueId?: string;
		error?: string;
	}> {
		if (message.dispatch?.state === 'started' && message.dispatch.executionId)
			return Promise.resolve({
				message,
				sessionId: message.dispatch.executionId,
			});
		if (message.dispatch?.state === 'failed')
			return Promise.resolve({ message, error: message.dispatch.error });
		const reply = this.startUserMessage(botId, message);
		if (message.origin !== undefined) return reply;
		// Side by side with the reply, which is dispatched exactly as it would
		// be without remembering; neither waits for the other (ADR-0152).
		const remember = () => this.queueRemember(botId, message.id);
		void reply.then(remember, remember);
		return reply;
	}
	/** The other bots a user's text mentions (bot-mentions). */
	private mentionsOf(
		hostId: string,
		text: string,
	): { order: MentionEntry[]; overflow: MentionEntry[] } {
		const bots = this.bots.list();
		const { mentions, overflow } = parseMentions(text, bots, hostId);
		const entry = (id: string): MentionEntry => ({
			botId: id,
			name: bots.find((b) => b.id === id)?.name ?? id,
		});
		return { order: mentions.map(entry), overflow: overflow.map(entry) };
	}
	/**
	 * Edit or delete a message in the shared log. A user message's mentions
	 * are resolved again, and its hand-over follows (bot-mentions).
	 */
	async editMessage(
		botId: string,
		messageId: string,
		revision: number,
		body: string | null,
	): Promise<BotMessage | null> {
		return this.serialize(botId, async () => {
			const previous = this.messages.get(botId, messageId);
			const mentioned =
				body !== null && previous.author === 'user'
					? this.mentionsOf(botId, body)
					: undefined;
			const result = this.messages.edit(
				botId,
				messageId,
				revision,
				body,
				mentioned && {
					mentions: mentioned.order.map((e) => e.botId),
					mentionsOverflow: mentioned.overflow.map((e) => e.botId),
				},
			);
			if (mentioned)
				this.handOvers.edited(
					botId,
					messageId,
					mentioned.order,
					mentioned.overflow,
				);
			return result;
		});
	}
	/** Message list items with each pending hand-over's waiting bots. */
	withHandOvers<T extends { id: string; author: string }>(
		botId: string,
		items: readonly T[],
	): T[] {
		return items.map((item) => {
			if (item.author !== 'user') return item;
			const waiting = this.handOvers.waiting(botId, item.id);
			return waiting.length ? { ...item, handOver: { waiting } } : item;
		});
	}
	/** Whether a remember execution may run for this bot now. */
	private rememberAvailable(bot: BotProfile): boolean {
		if (bot.rememberRules === false) return false;
		try {
			return canDisableAllTools(this.agent(bot.agentId).nativeDriver);
		} catch {
			return false;
		}
	}
	/**
	 * Queue one remember execution for a user-authored message. A failure,
	 * a full remember queue or an unavailable agent records nothing and
	 * never reaches the user.
	 */
	private queueRemember(botId: string, messageId: string): void {
		try {
			if (!this.rememberAvailable(this.bots.get(botId))) return;
		} catch {
			return;
		}
		void this.dispatchExecution(
			botId,
			`Check message ${messageId} for a rule to remember.`,
			undefined,
			{ kind: 'remember', messageId },
			// Checked again right before it is queued: Remember rules saved off
			// while the pass was being dispatched cancels it too.
			() =>
				this.rememberAvailable(this.bots.get(botId)) ||
				'Remember rules is off or unavailable.',
		).catch(() => undefined);
	}
	/** The agent's declared background model when its runtime still lists
	 * it, otherwise the bot's own model, including when discovery fails. */
	private async rememberModel(
		botId: string,
		agent: BotAgentContribution,
		own: string | null,
	): Promise<string | null> {
		const wanted = agent.backgroundModel;
		if (!wanted) return own;
		try {
			const models = await this.listedModels(agent, botId);
			if (models.available && models.value.some((m) => m.id === wanted))
				return wanted;
		} catch {}
		return own;
	}
	/**
	 * Retry a user message whose start failed. The guard runs under the bot's
	 * serialize section, and the accepted retry moves to a new attempt, so a
	 * second request naming the same attempt is refused.
	 */
	async retryUserMessage(
		botId: string,
		messageId: string,
		revision: number,
		attempt: number,
	): Promise<{
		message: BotMessage;
		sessionId?: string;
		queueId?: string;
		error?: string;
	}> {
		this.assertEnabled(botId);
		const { reply } = await this.serialize(botId, async () => {
			if (this.deleting.has(botId))
				throw new BotError('conflict', 'This bot is being deleted.');
			const current = this.retryableFailure(
				botId,
				messageId,
				revision,
				attempt,
			);
			this.messages.setDispatch(botId, messageId, {
				state: 'pending',
				executionId: null,
				attempt: attempt + 1,
			});
			return {
				reply: this.startUserMessage(
					botId,
					this.messages.get(botId, current.id),
				),
			};
		});
		return reply;
	}
	/** Record that the user dismissed a message's start-failure warning. */
	async dismissDispatchFailure(
		botId: string,
		messageId: string,
		revision: number,
		attempt: number,
	): Promise<BotMessage> {
		return this.serialize(botId, async () => {
			const current = this.retryableFailure(
				botId,
				messageId,
				revision,
				attempt,
			);
			this.messages.setDispatch(botId, messageId, {
				...current.dispatch!,
				dismissed: true,
			});
			return this.messages.get(botId, messageId);
		});
	}
	private retryableFailure(
		botId: string,
		messageId: string,
		revision: number,
		attempt: number,
	): BotMessage {
		const message = this.messages.get(botId, messageId);
		const dispatch = message.dispatch;
		if (
			message.author !== 'user' ||
			dispatch?.state !== 'failed' ||
			dispatch.dismissed
		)
			throw new BotError(
				'conflict',
				'Only a message that failed to start can be retried or dismissed',
			);
		if (message.revision !== revision || (dispatch.attempt ?? 1) !== attempt)
			throw new BotError('conflict', 'Message changed; reload before retrying');
		return message;
	}
	private async startUserMessage(
		botId: string,
		message: BotMessage,
	): Promise<{
		message: BotMessage;
		sessionId?: string;
		queueId?: string;
		error?: string;
	}> {
		const attempt = message.dispatch?.attempt;
		const numbered = attempt === undefined ? {} : { attempt };
		let work = this.messageDispatches.get(message.id);
		if (!work) {
			// Register before dispatch can start a reconciliation pass. Callers
			// release their serialized section before awaiting the reply.
			work = Promise.resolve().then(() =>
				this.dispatchExecution(botId, message.text, undefined, {
					kind: 'chat',
					messageId: message.id,
				}),
			);
			this.messageDispatches.set(message.id, work);
		}
		try {
			const sent = await work;
			this.messages.setDispatch(botId, message.id, {
				state: 'started',
				executionId: sent.sessionId,
				...numbered,
			});
			return { message: this.messages.get(botId, message.id), ...sent };
		} catch (failure) {
			const error =
				failure instanceof BotError &&
				failure.message === BOT_CLEANUP_UNCONFIRMED
					? BOT_CLEANUP_UNCONFIRMED
					: failure instanceof BotError && failure.message === BOT_NO_MODEL
						? BOT_NO_MODEL
						: this.bots.get(botId).signIn.kind === 'none'
						? 'This bot is not signed in. Choose how it signs in under Configure › Agent › Sign-in.'
						: 'The execution could not start. Check sign-in and the container engine, then retry.';
			try {
				this.messages.setDispatch(botId, message.id, {
					state: 'failed',
					executionId: null,
					error,
					...numbered,
				});
			} catch {
				throw new BotError(
					'conflict',
					'The message log changed before this post could start',
				);
			}
			return { message: this.messages.get(botId, message.id), error };
		} finally {
			if (this.messageDispatches.get(message.id) === work)
				this.messageDispatches.delete(message.id);
		}
	}
	async postBotMessage(
		executionId: string,
		body: string,
		key: string,
		captured: readonly { name: string; bytes: Uint8Array }[] = [],
		/** A root's ID: post as a reply in that thread. */
		threadId?: string,
		mdx?: string,
	): Promise<BotMessage> {
		this.runtime.assertPosting(executionId);
		const record = this.sessions.get(executionId);
		const safe = await this.redactMessage(record.botId, body),
			safeKey = await this.redactMessage(record.botId, key),
			safeMdx =
				mdx === undefined
					? undefined
					: await this.checkedMdx(record.botId, mdx);
		const files = await Promise.all(
			captured.map(async (file) => ({
				...file,
				name: await this.redactMessage(record.botId, file.name),
			})),
		);
		this.runtime.assertPosting(executionId);
		try {
			const attachments = files.map((file) =>
				this.messages.putAttachment(record.botId, file.name, file.bytes),
			);
			return this.messages.post(
				record.botId,
				'bot',
				safe,
				executionId,
				safeKey,
				attachments,
				[],
				threadId,
				safeMdx === undefined ? {} : { mdx: safeMdx },
			);
		} catch (error) {
			this.messages.pruneAttachments(record.botId);
			throw error;
		}
	}

	/** MDX as it is stored: redacted, and known to compile (ADR-0229). */
	private async checkedMdx(botId: string, mdx: string): Promise<string> {
		const safe = messageMdx(await this.redactMessage(botId, messageMdx(mdx)));
		await this.messageMdx.compile(safe);
		return safe;
	}

	/** An execution brings one of its bot's own posts up to date. */
	async editBotMessage(
		executionId: string,
		messageId: string,
		revision: number,
		change: { readonly text?: string; readonly mdx?: string | null },
	): Promise<BotMessage> {
		this.runtime.assertPosting(executionId);
		const { botId } = this.sessions.get(executionId);
		const safe = {
			...(change.text === undefined
				? {}
				: { text: await this.redactMessage(botId, change.text) }),
			...(change.mdx == null
				? { mdx: change.mdx }
				: { mdx: await this.checkedMdx(botId, change.mdx) }),
		};
		return this.serialize(botId, async () => {
			this.runtime.assertPosting(executionId);
			return this.messages.editOwn(botId, messageId, revision, safe);
		});
	}

	/**
	 * Post as one bot's execution in another bot's channel (ADR-0177). The
	 * caller decided access; `check` repeats it after every await. Redacted
	 * with the poster's credentials; attachments move into the host's
	 * storage. The host post is authoritative: the poster's own action entry
	 * that links to it is best effort.
	 */
	async postGuestMessage(
		executionId: string,
		hostId: string,
		body: string,
		key: string,
		captured: readonly { name: string; bytes: Uint8Array }[],
		threadId: string | undefined,
		check: () => void,
	): Promise<BotMessage> {
		this.runtime.assertPosting(executionId);
		const record = this.sessions.get(executionId);
		const safe = await this.redactMessage(record.botId, body),
			safeKey = await this.redactMessage(record.botId, key);
		const files = await Promise.all(
			captured.map(async (file) => ({
				...file,
				name: await this.redactMessage(record.botId, file.name),
			})),
		);
		const message = await this.serialize(hostId, async () => {
			if (this.deleting.has(hostId))
				throw new BotError('forbidden', 'Bot not found');
			this.runtime.assertPosting(executionId);
			check();
			this.bots.get(hostId);
			try {
				const attachments = files.map((file) =>
					this.messages.putAttachment(hostId, file.name, file.bytes),
				);
				return this.messages.post(
					hostId,
					'bot',
					safe,
					executionId,
					safeKey,
					attachments,
					[],
					threadId,
					{ authorBotId: record.botId },
				);
			} catch (error) {
				this.messages.pruneAttachments(hostId);
				throw error;
			}
		});
		this.guestPosted.add(executionId);
		try {
			const host = this.bots.get(hostId);
			this.messages.recordActivity(
				record.botId,
				executionId,
				{
					text: message.threadId
						? `Replied in ${host.name}'s thread`
						: `Posted in ${host.name}'s channel`,
					tool: 'chat_post',
					outcome: 'done',
					target: {
						kind: 'botMessage',
						botId: hostId,
						messageId: message.id,
						...(message.threadId ? { threadId: message.threadId } : {}),
					},
				},
				this.runtime.replyThreadId(record) ?? undefined,
			);
		} catch {}
		return message;
	}
	/**
	 * Record a Terminay action one of this bot's executions took (ADR-0134),
	 * in the thread the execution works in, or top-level without one.
	 * Only an execution of `botId` records; the text and reason are redacted
	 * like the bot's own posts, and a redaction failure records nothing (it
	 * rejects). Returns undefined when nothing was recorded.
	 */
	async recordAction(
		botId: string,
		executionId: string,
		action: BotActionCall & { readonly target?: BotActionRecord['target'] },
		/** The log's epoch when the call began; a clear since then drops it. */
		epoch?: string,
	): Promise<BotMessage | undefined> {
		if (this.sessions.botOf(executionId) !== botId) return undefined;
		// Redacted whole, before anything is shortened into the description.
		const { text, reason } = await describeRedactedBotAction(action, (value) =>
			this.redactMessage(botId, value),
		);
		if (epoch !== undefined && this.messages.epoch(botId) !== epoch)
			return undefined;
		// Resolved now, not when the call began: a root deleted meanwhile leaves
		// the entry top-level.
		const threadId = this.runtime.replyThreadId(this.sessions.get(executionId));
		return this.messages.recordActivity(
			botId,
			executionId,
			{
				text,
				tool: action.tool,
				outcome: action.outcome,
				...(reason === undefined ? {} : { reason }),
				...(action.target === undefined ? {} : { target: action.target }),
			},
			threadId ?? undefined,
		);
	}

	/** The user's bookmarks of one bot, or of every bot (bot-bookmarks). */
	bookmarks(botId?: string): { items: BotBookmark[]; truncated: boolean } {
		if (botId !== undefined) {
			this.bots.get(botId);
			// Reading never creates a message log for a bot without one.
			if (!this.messages.hasState(botId))
				return { items: [], truncated: false };
			return { items: this.messages.bookmarks(botId), truncated: false };
		}
		return this.messages.allBookmarks(this.bots.list().map((b) => b.id));
	}
	async setBookmark(
		botId: string,
		messageId: string,
		name: unknown,
	): Promise<BotBookmark> {
		return this.serialize(botId, async () => {
			// Inside the queue, so a bot deleted meanwhile is refused.
			this.bots.get(botId);
			return this.messages.setBookmark(botId, messageId, name);
		});
	}
	async removeBookmark(botId: string, messageId: string): Promise<void> {
		await this.serialize(botId, async () => {
			this.bots.get(botId);
			this.messages.removeBookmark(botId, messageId);
		});
	}
	async clearMessages(botId: string): Promise<void> {
		await this.serialize(botId, async () => {
			this.bots.get(botId);
			for (const r of this.sessions.active(botId))
				if (['queued', 'running', 'needs-you'].includes(r.state))
					this.runtime.revoke(r.id);
			// Before stopping anything, so a session ending meanwhile hands
			// nothing over into a channel about to be cleared.
			this.handOvers.clear(botId);
			await this.stopBot(botId);
			this.messages.clear(botId, this.now());
		});
	}
	async send(
		botId: string,
		prompt: string,
		id?: string,
		origin: BotSessionOrigin = { kind: 'chat' },
		/** True admits; a string refuses with that skip reason. */
		accept: () => boolean | string = () => true,
		reservedId?: string,
	): Promise<{ sessionId: string; queueId: string }> {
		if (origin.kind === 'chat' && !origin.messageId) {
			if (id) this.ownedSession(botId, id);
			const result = await this.postUserMessage(
				botId,
				prompt,
				randomBytes(12).toString('hex'),
			);
			if (!result.sessionId)
				throw new BotError(
					'unavailable',
					result.error ?? 'Execution did not start',
				);
			return {
				sessionId: result.sessionId,
				queueId: result.queueId ?? result.sessionId,
			};
		}
		return this.dispatchExecution(
			botId,
			prompt,
			id,
			origin,
			accept,
			reservedId,
		);
	}
	private async dispatchExecution(
		botId: string,
		prompt: string,
		id?: string,
		origin: BotSessionOrigin = { kind: 'chat' },
		/** True admits; a string refuses with that skip reason. */
		accept: () => boolean | string = () => true,
		reservedId?: string,
	): Promise<{ sessionId: string; queueId: string }> {
		// A retry sweeps only containers whose startup cleanup is unconfirmed.
		if (!this.initialized) await this.retryReconcile();
		if (!this.initialized)
			throw new BotBlockedError(
				'engine',
				'bot restart reconciliation is not complete',
			);
		if (this.startupUncleaned.has(botId)) {
			await this.retryStartupCleanup(botId);
			if (this.startupUncleaned.has(botId))
				throw new BotBlockedError('engine', BOT_CLEANUP_UNCONFIRMED);
		}
		this.assertEnabled(botId);
		// An image-only chat message has empty text; its images are the content.
		text(
			prompt,
			(origin.kind === 'chat' ? 64 : 80) * 1024,
			'message',
			origin.kind === 'chat' && !!origin.messageId,
		);
		return this.serialize(botId, async () => {
			if (this.deleting.has(botId))
				throw new BotError('conflict', 'This bot is being deleted.');
			if (this.stoppingBots.has(botId))
				throw new BotError('busy', 'bot is stopping');
			this.assertEnabled(botId);
			await this.retryCleanup(botId);
			this.queue.unblock(botId);
			const bot = this.bots.get(botId);
			const remember = origin.kind === 'remember';
			if (
				(origin.kind === 'chat' && origin.messageId) ||
				origin.kind === 'mention-replies'
			)
				this.messages.get(botId, origin.messageId!);
			if (origin.kind === 'remember') {
				const message = this.messages.get(botId, origin.messageId);
				if (message.author !== 'user' || message.activity !== undefined)
					throw new BotSkippedError('Only a user message is remembered.');
				if (!this.rememberAvailable(bot))
					throw new BotSkippedError('Remember rules is off or unavailable.');
				if (
					this.sessions.exists(botId, {
						origin: 'remember',
						ref: origin.messageId,
					})
				)
					throw new BotSkippedError('This message is already remembered.');
				// A full remember queue skips the pass without recording it.
				if (this.queue.remembering(botId).length >= BOT_REMEMBER_WAITING_MAX)
					throw new BotSkippedError('The remember queue is full.');
			}
			this.requireSignIn(bot);
			if (id) this.ownedSession(botId, id);
			let record: BotSessionRecord | undefined;
			if (reservedId) {
				const found = this.sessions.find(reservedId);
				const existing = found?.botId === botId ? found : undefined;
				if (existing) {
					if (
						existing.state !== 'queued' ||
						[...this.queue.list(botId), ...this.queue.active(botId)].some(
							(i) => i.sessionId === reservedId,
						)
					)
						return {
							sessionId: existing.id,
							queueId: existing.queuedMessage?.id ?? existing.id,
						};
					record = existing;
				}
			}
			const waiting = remember ? [] : this.queue.list(botId);
			if (
				waiting.length >= 20 ||
				waiting.some((i) =>
					origin.kind === 'chat' ? i.sessionId === id : false,
				)
			)
				throw new BotError(
					'busy',
					'bot queue is full or this work is already queued',
				);
			if (!record) {
				const agent = this.agent(bot.agentId);
				const snapshot: BotSessionSnapshot = {
					agentId: bot.agentId,
					modelId: bot.modelId,
					...(!remember && bot.reasoningEffort
						? { reasoningEffort: bot.reasoningEffort }
						: {}),
					signIn: structuredClone(bot.signIn),
					approvalMode: agent.autonomousOnly ? 'autonomous' : bot.approvalMode,
					instructions: bot.instructions,
					// A remember execution gets no context block (ADR-0152).
					context: remember ? '' : await this.memories.context(bot),
				};
				const lease = await this.hooks.credentials.acquire(botId, snapshot);
				try {
					record = this.sessions.create(
						botId,
						origin,
						{
							...snapshot,
							instructions: lease.redact(snapshot.instructions),
							context: lease.redact(snapshot.context),
						},
						reservedId,
					);
					// Startup retries are fixed when the execution is created.
					const triggerOrigin = botTriggerOrigin(origin);
					if (triggerOrigin)
						this.sessions.patch(record.id, {
							retryLimit: this.triggers.retryLimit(
								botId,
								triggerOrigin.triggerId,
							),
						});
				} finally {
					lease.release();
				}
			}
			// Queued content is redacted before persistence too. The lease closes at once;
			// the process acquires its own lease when this item takes the turn lease.
			const credential = await this.hooks.credentials.acquire(
				botId,
				record.snapshot,
			);
			let safe: string;
			try {
				safe = credential.redact(prompt);
			} finally {
				credential.release();
			}
			if (this.deleting.has(botId))
				throw new BotError('conflict', 'This bot is being deleted.');
			const queued = remember ? [] : this.queue.list(botId);
			if (
				queued.length >= 20 ||
				queued.some((i) =>
					origin.kind === 'chat' ? i.sessionId === record!.id : false,
				)
			)
				throw new BotError(
					'busy',
					'bot queue is full or this work is already queued',
				);
			const admitted = accept();
			if (admitted !== true || this.bots.get(botId).enabled === false) {
				const skip = typeof admitted === 'string' ? admitted : 'cancelled';
				if (origin.kind !== 'chat')
					this.sessions.patch(record.id, {
						state: 'stopped',
						open: false,
						firing: 'skipped',
						reason: skip,
					});
				if (typeof admitted === 'string') throw new BotSkippedError(skip);
				throw new BotError('conflict', 'firing cancelled');
			}
			// A remember execution holds no runtime capability: no tools, no
			// shell and no desktop (ADR-0152).
			if (!remember) this.runtime.register(record.id);
			const queueId = randomBytes(12).toString('hex');
			this.sessions.patch(record.id, {
				queuedMessage: { id: queueId, text: safe, status: 'queued' },
			});
			const item = this.queue.enqueue(
				{ id: queueId, botId, sessionId: record.id, origin, prompt: safe },
				this.now(),
			);

			return { sessionId: record.id, queueId: item.id };
		});
	}
	async reviseMessage(..._args: unknown[]): Promise<{ sessionId: string }> {
		throw new BotError(
			'validation',
			'Edit the shared message log instead of an execution transcript',
		);
	}
	async clearChat(..._args: unknown[]): Promise<void> {
		throw new BotError(
			'validation',
			'Clear the shared message log instead of an execution transcript',
		);
	}
	async newChat(botId: string): Promise<void> {
		this.bots.get(botId);
		throw new BotError(
			'validation',
			'Bots use one shared message log; send a message to start a fresh execution',
		);
	}
	continue(botId: string, id: string): void {
		this.ownedSession(botId, id);
		throw new BotError(
			'unavailable',
			'Executions are immutable diagnostics; send a new message instead',
		);
	}
	private ownedSession(botId: string, id: string): BotSessionRecord {
		const record = this.sessions.get(id);
		if (record.botId !== botId)
			throw new BotError('not_found', 'session not found');
		return record;
	}
	/** `by`: a stop by another execution of the bot lets a hand-over go on. */
	async stop(
		botId: string,
		id: string,
		by: 'user' | 'execution' = 'user',
	): Promise<void> {
		this.ownedSession(botId, id);
		// Before the state change, which would otherwise hand over.
		if (by === 'user') this.handOvers.userStopped(id);
		this.runtime.revoke(id);
		for (const item of [
			...this.queue.list(botId),
			...this.queue.remembering(botId),
		])
			if (item.sessionId === id) this.queue.cancel(botId, item.id);
		await this.closeLive(id, 'stop');
	}
	async end(botId: string, id: string): Promise<void> {
		this.ownedSession(botId, id);
		for (const item of this.queue.list(botId))
			if (item.sessionId === id) this.queue.cancel(botId, item.id);
		await this.closeLive(id, 'end');
		this.sessions.patch(id, {
			open: false,
			state: 'completed',
			endedAt: this.now(),
		});
		this.sessions.retain(botId);
		if (this.currentChats.get(botId) === id) this.currentChats.delete(botId);
	}
	decide(
		botId: string,
		id: string,
		permissionId: string,
		optionId: string,
	): void {
		this.ownedSession(botId, id);
		const live = this.live.get(id);
		if (!live?.client)
			throw new BotError('conflict', 'permission request is no longer active');
		live.client.answer(permissionId, optionId);
	}
	stopBot(botId: string): Promise<void> {
		return this.stopBotFor(botId, 'bot-stop');
	}
	private async stopBotFor(
		botId: string,
		reason: 'bot-stop' | 'shutdown',
	): Promise<void> {
		const failures: unknown[] = [];
		this.stoppingBots.add(botId);
		try {
			if (reason !== 'shutdown' && this.bots.get(botId).enabled === false)
				this.queue.pause(botId);
			else
				await this.queue.block(
					botId,
					reason === 'shutdown' ? 'server restarted' : undefined,
				);
			for (const record of this.liveOrActive(botId).flatMap((id) => {
				const r = this.sessions.find(id);
				return r ? [r] : [];
			}))
				if (
					this.live.has(record.id) ||
					['running', 'needs-you'].includes(record.state)
				)
					await this.closeLive(record.id, reason).catch((error) => {
						// A shutdown still closes, and records, every other execution.
						if (reason !== 'shutdown') throw error;
						failures.push(error);
					});
		} finally {
			this.stoppingBots.delete(botId);
		}
		if (failures.length) throw failures[0];
	}
	/**
	 * Where a cleanup retry may end a bot's leftover session processes, read
	 * live from the engine. `running: false`: the bot container is gone, or
	 * this server manages it and it has stopped, and no running container
	 * carries the bot's labels under another name, so no session process is
	 * left. `running: true`: its running managed container. Throws for any
	 * other state, failing closed: a container that cannot be read, is paused,
	 * or is not this bot's.
	 */
	private async cleanupTarget(
		botId: string,
	): Promise<{ driver: EngineDriver; running: boolean }> {
		const name = `terminay-bot-${botId}`;
		const serverId = this.hooks.serverId ?? 'server';
		const driver = await this.hooks.driver();
		const container = await driver.inspect('container', name);
		// The bot can reach the engine, so it could rename its container
		// away from its name: look for a running one by its labels too.
		const labelled = (
			await driver.run([
				'container',
				'ls',
				'-q',
				'--filter',
				`label=terminay.server=${serverId}`,
				'--filter',
				`label=terminay.bot=${botId}`,
				'--filter',
				'label=terminay.managed=1',
				'--filter',
				'label!=terminay.workload=1',
				'--filter',
				'label!=terminay.helper',
				'--filter',
				'label!=terminay.role=helper',
			])
		).trim();
		const managed = !!container && ownedResource(container, serverId, botId);
		if (!labelled && (!container || (managed && containerStopped(container))))
			return { driver, running: false };
		if (!container || !managed || !containerRunning(container))
			throw new Error(
				`bot container ${name} is not in a state cleanup can confirm`,
			);
		return { driver, running: true };
	}
	/**
	 * A bot blocked by unconfirmed process cleanup retries ending only those
	 * sessions' process groups before new work, so it recovers without a
	 * server restart. Other running executions are never ended. A bot
	 * container that is gone, or that this server manages and has stopped, has
	 * no session processes left, so it confirms every retry without running
	 * anything in it, provided no running container carries the bot's labels
	 * under another name. Any other state fails closed: a container that cannot be
	 * read, is paused, or is not this bot's keeps the bot blocked, and nothing
	 * is run in a container this server does not manage for the bot.
	 */
	private async retryCleanup(botId: string): Promise<void> {
		if (!this.queue.blocked(botId)) return;
		if (!this.queue.uncleaned(botId).length) return;
		const name = `terminay-bot-${botId}`;
		const { driver, running } = await this.cleanupTarget(botId).catch(() => {
			throw new BotBlockedError('engine', BOT_CLEANUP_UNCONFIRMED);
		});
		if (!running) {
			// Read after the inspect: an execution that failed cleanup meanwhile
			// left no process behind in a stopped container either.
			for (const sessionId of this.queue.uncleaned(botId)) {
				this.queue.cleaned(botId, sessionId);
				this.sessions.runner(
					sessionId,
					'Session cleanup confirmed on retry: the bot container was not running.\n',
				);
			}
		} else
			for (const sessionId of this.queue.uncleaned(botId)) {
				try {
					await driver.exec(name, ['terminay-run', '--kill', sessionId], {
						user: 'root',
						deadlineMs: BOT_KILL_DEADLINE_MS,
					});
				} catch {
					throw new BotBlockedError('engine', BOT_CLEANUP_UNCONFIRMED);
				}
				this.queue.cleaned(botId, sessionId);
				this.sessions.runner(
					sessionId,
					'Session cleanup confirmed on retry.\n',
				);
			}
		// A cleanup that failed while this retry waited on the engine is
		// confirmed by the next retry, never skipped.
		if (this.queue.blocked(botId))
			throw new BotBlockedError('engine', BOT_CLEANUP_UNCONFIRMED);
	}
	private async suspend(id: string): Promise<void> {
		if (this.live.has(id)) await this.closeLive(id, 'suspend');
	}
	private requireSignIn(bot: Pick<BotProfile, 'signIn' | 'modelId'>): void {
		if (bot.signIn.kind === 'custom' && bot.modelId === null)
			throw new BotBlockedError('agent', BOT_NO_MODEL);
		if (bot.signIn.kind === 'none')
			throw new BotBlockedError(
				'agent',
				'This bot is not signed in. Choose how it signs in under Configure › Agent › Sign-in.',
			);
	}
	/**
	 * A device login lives only in the bot's home volume, so it is gone if
	 * that volume is removed. Run the agent's own status check as `bot`; when
	 * it reports no login, record the bot as Not signed in and refuse, rather
	 * than let the agent fail on a missing credential. An engine failure is
	 * not evidence either way and leaves the sign-in unchanged.
	 */
	private async requireDeviceLogin(
		driver: EngineDriver,
		botId: string,
		agent: BotAgentContribution,
	): Promise<void> {
		const status = agent.deviceSignIn?.statusCommand;
		if (!status) return;
		const output = await driver.exec(
			`terminay-bot-${botId}`,
			[
				'sh',
				'-c',
				'"$@" >/dev/null 2>&1; echo "terminay-status=$?"',
				'sh',
				status.executable,
				...status.args,
			],
			{
				user: 'bot',
				env: { HOME: '/home/bot' },
				environmentNames: ['HOME'],
				deadlineMs: 30_000,
				maxBytes: 4096,
			},
		);
		const code = /terminay-status=(\d+)/.exec(output)?.[1];
		if (code === undefined || code === '0') return;
		await this.setDeviceSignIn(botId, false);
		throw new BotBlockedError(
			'agent',
			`This bot's ${agent.deviceSignIn?.label ?? 'device sign-in'} login is no longer in its home. Sign it in again under Configure › Agent › Sign-in.`,
		);
	}
	/** The retry deadline: 5 minutes after the first attempt, or the trigger's
	 * next due firing when that is earlier (ADR-0109). */
	private retryDeadline(id: string, firstAttemptAt: number): number {
		// Run now has no next firing to make way for; only a scheduled firing does.
		const origin = this.sessions.get(id).origin;
		const next =
			origin.kind === 'trigger'
				? this.triggers.nextDue(origin.triggerId)
				: null;
		const window = firstAttemptAt + BOT_STARTUP_WINDOW_MS;
		return next === null ? window : Math.min(window, next);
	}
	private async acquireStartup(
		id: string,
		deadline: number,
	): Promise<() => void> {
		const budget = this.startupBudget;
		if (budget.inUse >= (this.hooks.startupPermits ?? 2))
			this.sessions.runner(
				id,
				'Waiting for another bot execution to finish starting.\n',
			);
		const release = await budget.acquire(id);
		if (this.now() >= deadline) {
			release();
			throw new BotStartupError(
				'prepare',
				'other',
				true,
				'Other bot executions were starting until this one ran out of time to start.',
			);
		}
		return release;
	}
	/** One timer; it ends early when the execution is stopped or replaced. */
	private waitForRetry(
		id: string,
		delay: number,
	): Promise<'elapsed' | 'stopped' | 'replaced'> {
		return new Promise((resolve) => {
			const timer = setTimeout(() => {
				this.retryWaits.delete(id);
				resolve('elapsed');
			}, delay);
			this.retryWaits.set(id, (outcome) => {
				clearTimeout(timer);
				this.retryWaits.delete(id);
				if (outcome === 'stopped') this.cancelledStarts.delete(id);
				resolve(outcome);
			});
		});
	}
	/**
	 * The next firing of a trigger is due while this execution has not handed
	 * over its task. A waiting execution ends now; one mid-attempt finishes that
	 * attempt without retrying. Returns which, or `none` if it started work.
	 */
	/** Whether this execution is running but has not handed over its task. */
	startingWork(id: string): boolean {
		if (!this.starting.has(id)) return false;
		const r = this.sessions.get(id);
		return (
			this.starting.has(id) &&
			r.dispatchedAt == null &&
			['running', 'needs-you'].includes(r.state)
		);
	}
	replaceStart(id: string): 'replaced' | 'finishing' | 'none' {
		const r = this.sessions.get(id);
		if (
			!this.starting.has(id) ||
			r.dispatchedAt != null ||
			!['running', 'needs-you'].includes(r.state)
		)
			return 'none';
		this.replacedStarts.add(id);
		const wait = this.retryWaits.get(id);
		if (wait) {
			wait('replaced');
			return 'replaced';
		}
		if (this.startupBudget.isWaiting(id)) {
			this.startupBudget.cancel(
				id,
				new BotStartupError(
					'prepare',
					'other',
					true,
					'Replaced by the next firing of its trigger before it could start.',
				),
			);
			return 'replaced';
		}
		return 'finishing';
	}
	private run(item: BotQueuedTurn): Promise<BotRunResult> {
		const preparationSettled =
			item.origin.kind === 'remember'
				? () => {}
				: this.trackWorkPreparation(item.botId);
		const task = this.runNow(item, preparationSettled);
		this.activeRuns.set(item.sessionId, { botId: item.botId, task });
		void task
			.finally(() => {
				preparationSettled();
				this.activeRuns.delete(item.sessionId);
			})
			.catch(() => undefined);
		return task;
	}
	/** Registers a work execution's first preparation; the returned call
	 * marks it settled and may be called more than once. */
	private trackWorkPreparation(botId: string): () => void {
		let settle!: () => void;
		const preparation = new Promise<void>((resolve) => {
			settle = resolve;
		});
		const pending = this.workPreparations.get(botId) ?? new Set();
		pending.add(preparation);
		this.workPreparations.set(botId, pending);
		return () => {
			pending.delete(preparation);
			if (!pending.size && this.workPreparations.get(botId) === pending)
				this.workPreparations.delete(botId);
			settle();
		};
	}
	private async runNow(
		item: BotQueuedTurn,
		preparationSettled: () => void,
	): Promise<BotRunResult> {
		const record = this.sessions.get(item.sessionId);
		// The watched execution may have ended or begun waiting on the user
		// while this check-in was queued.
		if (
			record.origin.kind === 'check-in' &&
			!this.watchedRunning(record.origin.watchedSessionId)
		) {
			this.runtime.revoke(record.id);
			this.sessions.patch(record.id, {
				state: 'stopped',
				open: false,
				endedAt: this.now(),
				queuedMessage: null,
				firing: 'skipped',
				reason: 'The watched session is no longer running.',
			});
			return { cleanup: 'ok' };
		}
		let live = this.live.get(record.id);
		let bridge: BotRuntimeBridge | undefined;
		let pendingCredential: BotCredentialLease | undefined;
		this.sessions.patch(record.id, {
			state: 'running',
			queuedMessage: null,
			firing: record.firing === 'pending' ? 'sent' : record.firing,
			permission: null,
			permissions: [],
			reason: null,
		});
		this.runtime.changed(record.id, 'execution.running');
		let failureReason = 'agent not ready';
		let cleanupFailure: BotCleanupError | undefined;
		/** How the `finally` closes a live agent: a failed turn keeps its outcome. */
		let closeReason: 'end' | 'failure' = 'end';
		/** A machine-wide startup permit, held until hand-over (ADR-0109). */
		let startupPermit: (() => void) | undefined;
		/** Where startup is, for an honest final failure before hand-over. */
		let stage: BotStartupStage = 'prepare';
		this.starting.add(record.id);
		// The trigger message's attachments, as snapshotted at dispatch. Every
		// one is copied into the container; images also go in as model input.
		let files: { name: string; mime: string; bytes: Uint8Array }[] = [];
		let images: { mime: string; bytes: Uint8Array }[] = [];
		let filePaths: string[] = [];
		let imagePaths: string[] = [];
		let fileDriver: EngineDriver | undefined;
		/** The launch does not load the memory index natively (bot-environment). */
		let indexInContext = false;
		// A remember execution gets no context block, briefing, runtime
		// capability or MCP server, and is bounded in time and output.
		const remember = record.origin.kind === 'remember';
		let rememberAnswer: string | undefined;
		let rememberLimit: string | undefined;
		const limitRemember = (reason: string) => {
			if (rememberLimit !== undefined) return;
			rememberLimit = reason;
			void this.closeLive(record.id, 'stop').catch(() => undefined);
		};
		// ADR-0028: this bounds one execution and is not a poll (ADR-0152).
		const rememberTimer = remember
			? (this.hooks.setTimeout ?? setTimeout)(
					() =>
						limitRemember(
							'The remember pass was stopped after running for 2 minutes.',
						),
					BOT_REMEMBER_TIMEOUT_MS,
				)
			: undefined;
		try {
			this.requireSignIn(this.bots.get(record.botId));
			const snapshot = record.runtime?.triggerAttachments ?? [];
			try {
				files = snapshot.map((a) => ({
					name: a.name,
					...this.messages.attachment(record.botId, a.id),
				}));
				// A larger original is still copied into the container and listed in
				// the briefing; the model API would refuse it as a content block.
				images = files.filter(
					(f) =>
						isBotImageMime(f.mime) &&
						f.bytes.length <= BOT_MESSAGE_UPLOAD_LIMITS.nativeImageBytes,
				);
			} catch {
				throw new BotError(
					'not_found',
					'An attached file is no longer available; send it again.',
				);
			}
			if (!live) {
				const agent = this.agent(record.snapshot.agentId);
				const firstAttemptAt = this.now();
				const retryLimit =
					this.sessions.get(record.id).retryLimit ??
					BOT_STARTUP_RETRIES_DEFAULT;
				let driver!: EngineDriver;
				// Test doubles may prepare nothing at all.
				let prepared: BotPreparedSession | undefined;
				let credential!: BotCredentialLease;
				// Startup attempts. Only failures before hand-over that are
				// temporary, with confirmed cleanup, are retried (ADR-0109).
				for (let attempt = 1; ; attempt++) {
					stage = 'prepare';
					try {
						// A remember execution prepares after the work executions
						// already starting, so the reply it sits beside can update an
						// out-of-date container first (ADR-0152).
						if (remember)
							await Promise.all(this.workPreparations.get(record.botId) ?? []);
						startupPermit = await this.acquireStartup(
							record.id,
							this.retryDeadline(record.id, firstAttemptAt),
						);
						if (this.cancelledStarts.delete(record.id))
							return { cleanup: 'ok' };
						failureReason = 'container engine unavailable';
						driver = await this.hooks.driver();
						// Recordings whose append failed are retried before the
						// bot's next execution is prepared. Never throws.
						await this.remember.resume([record.botId]);
						try {
							prepared = await (remember
								? this.hooks.environment.prepareSession(record.botId, {
										remember: true,
									})
								: this.hooks.environment.prepareSession(record.botId));
						} finally {
							preparationSettled();
						}
						if (this.cancelledStarts.delete(record.id))
							return { cleanup: 'ok' };
						// Logged and never thrown: a failure cannot stop the start.
						if (!remember) await this.memories.reconcileIndex(record.botId);
						failureReason = 'agent not ready';
						stage = 'agent-check';
						const status = await this.hooks.agents.botAgentStatus(agent.id);
						if (!status.available)
							throw new BotBlockedError(
								'agent',
								'The bot agent did not answer its readiness check. The next run asks again.',
							);
						stage = 'prepare';
						const configFiles = botAgentConfigFiles(
							agent,
							record.snapshot.signIn.kind === 'device',
						);
						if (configFiles.length)
							await driver.exec(
								`terminay-bot-${record.botId}`,
								['terminay-init', '--config'],
								{
									user: 'root',
									input: JSON.stringify(
										configFiles.map((f) => ({
											path: f.path,
											content: f.contents,
										})),
									),
								},
							);
						stage = 'agent-check';
						if (record.snapshot.signIn.kind === 'device')
							await this.requireDeviceLogin(driver, record.botId, agent);
						stage = 'prepare';
						if (files.length && !filePaths.length) {
							failureReason =
								'The attached files could not be copied into the bot container.';
							// Set before writing, so a part-way failure still removes
							// the copies already made.
							fileDriver = driver;
							filePaths = await writeExecutionAttachments(
								driver,
								this.hooks.serverId ?? 'server',
								record.botId,
								record.id,
								files,
							);
							imagePaths = filePaths.filter((_, index) =>
								isBotImageMime(files[index]!.mime),
							);
						}
						credential = await this.hooks.credentials.acquire(
							record.botId,
							record.snapshot,
						);
						pendingCredential = credential;
						indexInContext =
							!remember &&
							!launchLoadsNativeMemory(
								agent.nativeMemory?.directory,
								prepared?.memoryLink,
							);
						if (this.cancelledStarts.delete(record.id)) {
							credential.release();
							pendingCredential = undefined;
							return { cleanup: 'ok' };
						}
						failureReason =
							'The terminay_bot MCP relay could not start. See Runner output for details.';
						stage = 'relay';
						const lease = credential;
						// A remember execution gets no MCP server, so no relay.
						if (!remember)
							bridge = await openBotRuntimeBridge(
								driver,
								record.botId,
								record.id,
								this.runtime,
								(value) =>
									this.sessions.runner(
										record.id,
										`Bot MCP: ${lease.redact(value)}\n`,
									),
								this.terminayMcpOpener(record.botId, record.id),
							);
						if (this.cancelledStarts.delete(record.id)) {
							await bridge?.close();
							credential.release();
							pendingCredential = undefined;
							return { cleanup: 'ok' };
						}
						break;
					} catch (error) {
						const failure = classifyStartup(error, stage);
						pendingCredential?.release();
						pendingCredential = undefined;
						startupPermit?.();
						startupPermit = undefined;
						if (this.cancelledStarts.delete(record.id))
							return { cleanup: 'ok' };
						if (!(failure instanceof BotStartupError) || !failure.temporary)
							throw failure;
						const at = this.now();
						const cause = utf8Slice(
							await this.redactMessage(record.botId, failure.message).catch(
								() => 'startup failed',
							),
							256,
						);
						// Shutdown may have cancelled the start while secrets were read.
						if (this.cancelledStarts.delete(record.id))
							return { cleanup: 'ok' };
						const attempts = [
							...(this.sessions.get(record.id).attempts ?? []),
							{ ...failure.failure, at, cause },
						];
						const delay = startupRetryDelay(
							attempt,
							this.hooks.random,
							this.hooks.startupRetryDelays,
						);
						const deadline = this.retryDeadline(record.id, firstAttemptAt);
						const retry =
							attempt <= retryLimit &&
							!this.replacedStarts.has(record.id) &&
							at + delay < deadline;
						this.sessions.patch(record.id, {
							attempts,
							retryAt: retry ? at + delay : null,
						});
						this.sessions.runner(
							record.id,
							`\nStartup attempt ${attempt} failed while ${startupStageNames[failure.stage]}: ${cause}${retry ? ` Retrying in ${Math.round(delay / 1000)}s.` : ''}\n`,
						);
						if (!retry)
							throw this.replacedStarts.has(record.id)
								? replacedByNextFiring(failure)
								: failure;
						const outcome = await this.waitForRetry(record.id, delay);
						this.sessions.patch(record.id, { retryAt: null });
						if (outcome === 'stopped') return { cleanup: 'ok' };
						if (outcome === 'replaced') throw replacedByNextFiring(failure);
					}
				}
				failureReason =
					'The agent process failed. See Runner output for details.';
				stage = 'agent-launch';
				const rememberModel = remember
					? // A provider lists its own models, not the agent's.
						record.snapshot.signIn.kind === 'custom'
						? record.snapshot.modelId
						: await this.rememberModel(
								record.botId,
								agent,
								record.snapshot.modelId,
							)
					: undefined;
				// A bound that fired while the model list was read stopped the
				// start; launching now would run the pass with no time bound.
				if (remember && this.cancelledStarts.delete(record.id)) {
					credential.release();
					pendingCredential = undefined;
					return { cleanup: 'ok' };
				}
				if (remember)
					this.sessions.runner(
						record.id,
						`Remember pass: no tools, no MCP servers, model ${rememberModel ?? 'default'}.\n`,
					);
				const relay = bridge;
				const runner = (this.hooks.process ?? ((o) => new BotAgentProcess(o)))({
					driver,
					botId: record.botId,
					sessionId: record.id,
					snapshot: record.snapshot,
					images: imagePaths,
					agent,
					sessionEnvironment: {
						...prepared?.environment,
						...relay?.environment,
					},
					credential: relay ? relay.wrapCredential(credential) : credential,
					mcpServers: relay?.servers ?? [],
					cleanupRuntime: async () => {
						await relay?.close();
					},
					...(remember
						? { purpose: 'remember' as const, modelId: rememberModel ?? null }
						: {}),
					loadId: record.acpSessionId,
					launch: async (modelId) => {
						const launch = await this.hooks.agents.botAgentLaunch(agent.id, {
							modelId,
						});
						if (!launch.available)
							throw new BotError('unavailable', 'agent launch unavailable');
						return launch.value;
					},
					onClient: (client) => this.bindClient(record.id, client),
					...(this.hooks.nativeTimers
						? { timers: this.hooks.nativeTimers }
						: {}),
				});
				live = {
					runner,
					closing: false,
					turn: true,
					terminay: (relay?.servers ?? []).some(
						(server) =>
							typeof server === 'object' &&
							server !== null &&
							!Array.isArray(server) &&
							server.name === 'terminay',
					),
				};
				pendingCredential = undefined;
				this.live.set(record.id, live);
				const client = await runner.open();
				live.client = client;
				if (remember) {
					let output = 0;
					client.on('update', (update: JsonValue) => {
						const content =
							typeof update === 'object' &&
							update !== null &&
							!Array.isArray(update)
								? update.content
								: undefined;
						const text =
							typeof content === 'object' &&
							content !== null &&
							!Array.isArray(content) &&
							typeof content.text === 'string'
								? content.text
								: '';
						output += Buffer.byteLength(text);
						if (output > BOT_REMEMBER_OUTPUT_BYTES)
							limitRemember(
								'The remember pass was stopped when its output passed 16 KiB.',
							);
					});
				}
				this.sessions.patch(record.id, {
					acpSessionId: client.session,
					runtimeDriver: agent.nativeDriver,
					runtimeVersion: agent.runtimeVersion,
					canLoad: client.canLoad,
				});
			}
			if (live.closing) {
				await live.stop;
				return { cleanup: 'ok' };
			}
			const first = record.acpSessionId === null;
			// Read at hand-over, so it holds lines added while this waited.
			const memoryIndex =
				first && indexInContext
					? await this.memories.indexContext(record.botId)
					: '';
			// Read at hand-over too, so a pass sees the previous pass's line.
			const rememberText =
				record.origin.kind === 'remember'
					? await this.redactMessage(
							record.botId,
							await this.remember.prompt(record.botId, record.origin.messageId),
						)
					: undefined;
			// Closed while those were read: the task is not handed over.
			if (live.closing) {
				await live.stop;
				return { cleanup: 'ok' };
			}
			live.turn = true;
			this.sessions.append(record.id, {
				kind: 'user',
				text: rememberText ?? item.prompt,
			});
			// The hand-over marker is durable before the agent sees its task: from
			// here the execution counts as having started work, and is never retried.
			this.sessions.patch(record.id, {
				dispatchedAt: this.now(),
				startupFailure: null,
				retryAt: null,
			});
			this.sessions.commit(record.id);
			this.checkIns.sync(this.sessions.get(record.id));
			startupPermit?.();
			startupPermit = undefined;
			const mention = await this.runtime.mentionContext(record.id);
			// A remember execution's one user message is its prompt alone.
			await live.runner.client.prompt(
				rememberText ??
					`${first ? `${record.snapshot.context}${memoryIndex}\n\n` : ''}${this.runtime.briefing(record.id, live.terminay, mention)}\n\n${record.origin.kind === 'chat' ? '' : item.prompt}`,
				first && !remember ? images : [],
			);
			if (!live.closing) bridge?.assertConnected();
			if (remember && !live.closing)
				rememberAnswer = live.runner.client.finalAnswer;
			if (!live.closing)
				this.sessions.patch(record.id, {
					state: 'completed',
					durationMs: Math.max(0, this.now() - record.startedAt),
					permission: null,
					permissions: [],
					...(item.origin.kind === 'chat'
						? { open: false, endedAt: this.now() }
						: { open: false, endedAt: this.now() }),
				});
		} catch (error) {
			if (!live?.closing) {
				const cause = error instanceof Error ? error.message : failureReason;
				const detail = await this.redactMessage(
					record.botId,
					cause.slice(0, 8192),
				).catch(
					() =>
						'Startup diagnostics unavailable: sign-in could not be read safely.',
				);
				// The agent's stderr (with any EAGAIN) is in the runner output tail.
				const processFailure = await classifyProcessFailure(
					`${cause}\n${this.sessions.get(record.id).runnerOutput.slice(-8192)}`,
					async () =>
						botProcessCount(
							await this.hooks.driver(),
							`terminay-bot-${record.botId}`,
						),
				).catch(() => null);
				const reason = await this.redactMessage(
					record.botId,
					processFailure?.reason ??
						(error instanceof BotStartupError ? error.message : undefined) ??
						botFailure(error)?.message ??
						failureReason,
				).catch(() => failureReason);
				// Diagnostics await engine and credential reads too. A cancelled
				// startup keeps the outcome closeLive already recorded.
				if (!live && this.cancelledStarts.delete(record.id))
					return { cleanup: 'ok' };
				this.sessions.runner(
					record.id,
					`\nBot execution failed: ${reason}\n${detail}\n`,
				);
				// The final failure is a startup failure only before hand-over.
				const startupFailure =
					this.sessions.get(record.id).dispatchedAt == null
						? error instanceof BotStartupError
							? error.failure
							: { stage, temporary: false, code: 'other' as const }
						: null;
				if (error instanceof BotStartupError && error.cleanupUnconfirmed)
					cleanupFailure = new BotCleanupError(error);
				this.sessions.patch(record.id, {
					state: 'failed',
					reason,
					cause: processFailure
						? processFailure.cause
						: startupFailure?.temporary
							? null
							: botFailureCause(error),
					startupFailure,
					retryAt: null,
					endedAt: this.now(),
					permission: null,
					permissions: [],
				});
				if (error instanceof BotBackgroundStoppedError && !remember)
					this.postBackgroundStoppedNotice(record);
				// The finally closes the agent, so a cleanup failure is counted
				// like any other execution's rather than blocking the bot.
				closeReason = 'failure';
			}
		} finally {
			if (rememberTimer !== undefined)
				(this.hooks.clearTimeout ?? clearTimeout)(
					rememberTimer as ReturnType<typeof setTimeout>,
				);
			startupPermit?.();
			this.replacedStarts.delete(record.id);
			this.starting.delete(record.id);
			if (!live) {
				try {
					await bridge?.close();
				} finally {
					pendingCredential?.release();
				}
			}
			if (live) live.turn = false;
			try {
				if (live?.closing) await live.stop;
				else if (live) await this.closeLive(record.id, closeReason);
			} catch (error) {
				// Only an unconfirmed agent process group counts; anything else
				// still escapes and blocks the bot at once.
				// biome-ignore lint/correctness/noUnsafeFinally: an unexpected finish failure must reach the queue, as it did before.
				if (!(error instanceof BotCleanupError)) throw error;
				cleanupFailure = error;
			}
			if (fileDriver)
				await removeExecutionAttachments(fileDriver, record.botId, record.id);
			this.runtime.revoke(record.id);
			this.runtime.changed(record.id, 'execution.finished');
			if (rememberLimit !== undefined)
				this.sessions.patch(record.id, { reason: rememberLimit });
			this.sessions.commit(record.id);
			// Startup retains, after posting the notices this shutdown leaves.
			if (!this.shuttingDown) this.sessions.retain(record.botId);
		}
		// Only a completed pass whose cleanup was confirmed records; a failed
		// cleanup fails it, even when it does not block the bot.
		if (
			remember &&
			rememberLimit === undefined &&
			cleanupFailure === undefined &&
			this.sessions.get(record.id).state === 'completed'
		)
			await this.remember.complete(record.id, rememberAnswer);
		return cleanupFailure === undefined
			? { cleanup: 'ok' }
			: { cleanup: 'failed', error: cleanupFailure };
	}
	/** Records a failure to finish an execution without rewriting the turn's outcome unless it blocks the bot. */
	private async recordFinishFailure(
		item: BotQueuedTurn,
		failure: BotQueueFailure,
	): Promise<void> {
		const raw =
			failure.error instanceof Error
				? failure.error.message
				: String(failure.error);
		const detail = await this.redactMessage(
			item.botId,
			raw.slice(0, 8192),
		).catch(() => 'cleanup error unavailable');
		console.error(
			`[terminay] bot cleanup failed: bot=${item.botId} session=${item.sessionId}: ${detail}`,
		);
		this.sessions.runner(item.sessionId, `\nCleanup failed: ${detail}\n`);
		if (failure.blocked)
			this.sessions.patch(item.sessionId, {
				state: 'failed',
				reason: failure.cleanup
					? `bot blocked after ${BOT_CLEANUP_FAILURE_LIMIT} consecutive cleanup failures`
					: 'session cleanup failed; bot remains blocked',
				cause: 'engine',
			});
		this.sessions.commit(item.sessionId);
	}
	/** Keep what holds an execution open, so a held one can be diagnosed. */
	private recordBackgroundWait(id: string, wait: BotNativeWait): void {
		const record = this.sessions.get(id);
		const previous = record.backgroundWait;
		// An ended execution keeps what it last recorded.
		if (!['running', 'needs-you'].includes(record.state)) return;
		if (!wait.waiting && !previous) return;
		const at = this.now();
		const clean = (value: string, bytes: number) =>
			utf8Slice(this.runtime.sanitizeSecrets(record.botId, value), bytes);
		this.sessions.patch(id, {
			backgroundWait: {
				checks: 0,
				lastCheckAt: null,
				lastAnswer: null,
				...previous,
				waitingSince: wait.waiting ? (previous?.waitingSince ?? at) : null,
				// Leaving a wait keeps the items that held it.
				...(wait.waiting || !previous
					? {
							items: wait.items
								.slice(0, BOT_BACKGROUND_ITEMS_MAX)
								.map((item) => ({
									id: clean(item.id, 256),
									kind: clean(item.kind, 64),
									description: clean(
										item.description,
										BOT_BACKGROUND_DESCRIPTION_BYTES,
									),
								})),
							omitted: Math.max(
								0,
								wait.items.length - BOT_BACKGROUND_ITEMS_MAX,
							),
							followUps: wait.followUps,
						}
					: {
							items: previous.items,
							omitted: previous.omitted,
							followUps: previous.followUps,
						}),
				lastActivityAt: this.activityTimes.get(id) ?? at,
			},
		});
	}
	private patchBackgroundWait(
		id: string,
		change: (wait: BotBackgroundWait) => BotBackgroundWait,
	): void {
		const record = this.sessions.get(id);
		if (
			record.backgroundWait &&
			['running', 'needs-you'].includes(record.state)
		)
			this.sessions.patch(id, {
				backgroundWait: change(record.backgroundWait),
			});
	}
	/** Background work reports often; write at most once a minute. */
	private noteWaitActivity(id: string): void {
		const wait = this.sessions.get(id).backgroundWait;
		const at = this.activityTimes.get(id);
		if (
			wait &&
			wait.waitingSince !== null &&
			at !== undefined &&
			at - wait.lastActivityAt >= 60_000
		)
			this.patchBackgroundWait(id, (w) => ({ ...w, lastActivityAt: at }));
	}
	private endBackgroundWait(record: BotSessionRecord): void {
		const wait = record.backgroundWait;
		if (!wait) return;
		const lastActivityAt =
			this.activityTimes.get(record.id) ?? wait.lastActivityAt;
		if (wait.waitingSince === null && lastActivityAt === wait.lastActivityAt)
			return;
		this.sessions.patch(record.id, {
			backgroundWait: { ...wait, waitingSince: null, lastActivityAt },
		});
	}
	private bindClient(id: string, client: BotNativeClient): void {
		client.on('update', (update: JsonValue) => {
			this.activityTimes.set(id, this.now());
			this.sessions.append(id, update);
			this.noteWaitActivity(id);
		});
		client.on('runner', (chunk: string) => {
			this.activityTimes.set(id, this.now());
			this.sessions.runner(id, chunk);
			this.noteWaitActivity(id);
		});
		client.on('background-wait', (wait: BotNativeWait) =>
			this.recordBackgroundWait(id, wait),
		);
		client.on('done-check', (text: string) => {
			const at = this.now();
			this.sessions.append(id, {
				kind: 'user',
				text: this.runtime.sanitizeSecrets(this.sessions.get(id).botId, text),
			});
			this.patchBackgroundWait(id, (wait) => ({
				...wait,
				checks: wait.checks + 1,
				lastCheckAt: at,
			}));
		});
		client.on('done-answer', (lastAnswer: 'waiting' | 'done') =>
			this.patchBackgroundWait(id, (wait) => ({ ...wait, lastAnswer })),
		);
		// Only a chat session has someone waiting for a reply (ADR-0163).
		if (this.sessions.get(id).origin.kind === 'chat') {
			client.offerChatFollowUp(() => {
				const record = this.sessions.get(id);
				return (
					!this.live.get(id)?.closing &&
					!this.messages.hasPost(record.botId, id) &&
					!this.guestPosted.has(id)
				);
			});
			client.on('chat-follow-up', (text: string) =>
				this.sessions.append(id, { kind: 'user', text }),
			);
		}
		client.on('permission-request', (permission) => {
			this.sessions.append(id, {
				kind: 'permission-request',
				permission: permission as unknown as JsonValue,
			});
			this.sessions.commit(id);
		});
		client.on('permission', () =>
			this.sessions.patch(id, {
				state: 'needs-you',
				permission: client.permissions[0] ?? null,
				permissions: client.permissions,
			}),
		);
		client.on('permission-answered', () => {
			const live = this.live.get(id);
			if (!live?.turn || live.closing) return;
			const permissions = client.permissions;
			this.sessions.patch(id, {
				state: permissions.length ? 'needs-you' : 'running',
				permission: permissions[0] ?? null,
				permissions,
			});
		});
		const failed = () => {
			const live = this.live.get(id);
			if (live && !live.closing && !live.turn)
				void this.closeLive(id, 'failure').catch(() =>
					this.emit('cleanup-failed', { botId: this.sessions.get(id).botId }),
				);
		};
		client.on('failure', failed);
		client.on('closed', failed);
	}
	private closeLive(
		id: string,
		reason: 'stop' | 'end' | 'suspend' | 'bot-stop' | 'shutdown' | 'failure',
	): Promise<void> {
		try {
			this.runtime.revoke(id);
		} catch {
			this.emit('cleanup-failed', { botId: this.sessions.get(id).botId });
		}
		const live = this.live.get(id);
		if (!live) {
			const record = this.sessions.get(id);
			if (
				['running', 'needs-you'].includes(record.state) &&
				!this.starting.has(id)
			) {
				// Running in the record but not in this process: a turn the last
				// process left behind when it died, before reconcile reached it.
				this.sessions.patch(id, {
					state: 'interrupted',
					reason: BOT_SERVER_STOPPED_REASON,
					open: false,
					permission: null,
					permissions: [],
					endedAt: this.now(),
				});
				return Promise.resolve();
			}
			if (['running', 'needs-you'].includes(record.state)) {
				this.cancelledStarts.add(id);
				this.retryWaits.get(id)?.('stopped');
				if (this.startupBudget.isWaiting(id))
					this.startupBudget.cancel(
						id,
						new BotStartupError('prepare', 'other', false, 'stopped'),
					);
				this.sessions.patch(id, {
					...(reason === 'shutdown'
						? { state: 'interrupted', reason: BOT_SERVER_STOPPED_REASON }
						: { state: 'stopped' }),
					open: false,
					permission: null,
					permissions: [],
					endedAt: this.now(),
					retryAt: null,
				});
			}
			return Promise.resolve();
		}
		if (live.stop) return live.stop;
		live.closing = true;
		live.stop = (async () => {
			let cleanup: unknown;
			try {
				await live.runner.close(
					reason === 'failure'
						? 'end'
						: reason === 'shutdown'
							? 'bot-stop'
							: reason,
				);
			} catch (error) {
				// The session is still recorded and its capability revoked;
				// the caller counts the failure.
				cleanup = error;
			}
			this.live.delete(id);
			const record = this.sessions.get(id);
			const state =
				reason === 'suspend'
					? 'suspended'
					: reason === 'failure'
						? 'failed'
						: reason === 'end'
							? 'completed'
							: reason === 'shutdown'
								? 'interrupted'
								: 'stopped';
			const open = false;
			this.sessions.patch(id, {
				state,
				...(reason === 'shutdown' ? { reason: BOT_SERVER_STOPPED_REASON } : {}),
				permission: null,
				permissions: [],
				open,
				endedAt: open ? null : this.now(),
				durationMs: Math.max(0, this.now() - record.startedAt),
			});
			if (cleanup !== undefined) throw cleanup;
		})();
		return live.stop;
	}
	/** Startup never adopts an ACP stream or a permission from the previous server. */
	async reconcile(): Promise<void> {
		for (;;) {
			const current = this.reconciling;
			if (!current) return this.runReconcile(true);
			// A full reconciliation never settles for a retry's partial sweep.
			if (current.full) return current.work;
			await current.work.catch(() => undefined);
		}
	}
	/** The server-wide gate's retry: sweeps only bots not yet confirmed. */
	private retryReconcile(): Promise<void> {
		// Until a full run has marked every bot, a retry is a full run: nothing
		// has confirmed any bot's cleanup yet.
		return this.reconciling?.work ?? this.runReconcile(!this.startupMarked);
	}
	private async runReconcile(full: boolean): Promise<void> {
		const work = this.reconcileNow(full);
		const entry = { work, full };
		this.reconciling = entry;
		try {
			await work;
		} finally {
			if (this.reconciling === entry) this.reconciling = undefined;
		}
	}
	/**
	 * Confirm one bot's startup cleanup: end the session process groups left
	 * in its container and clear its earlier cleanup block. `running` says
	 * whether its managed container is running. Throws when the engine cannot
	 * confirm it; the bot then stays unconfirmed.
	 */
	private async cleanStartup(
		driver: EngineDriver,
		botId: string,
		running: boolean,
	): Promise<void> {
		if (running)
			await driver.exec(
				`terminay-bot-${botId}`,
				['terminay-run', '--kill-all'],
				{ user: 'root', deadlineMs: BOT_KILL_DEADLINE_MS },
			);
		// Read after the exec: the bot may have been disabled or deleted while
		// it ran. A deleted bot keeps no state.
		const bot = this.bots.list().find((b) => b.id === botId);
		if (!bot) return;
		this.hooks.activity(botId, 0, 0, 0);
		this.queue.unblock(botId, true);
		if (bot.enabled === false) this.queue.pause(botId);
		this.startupUncleaned.delete(botId);
	}
	/** Startup cleanup is logged once, by whoever attempted it. */
	private logStartupCleanup(botId: string, error: unknown): void {
		console.error(
			`[terminay] bot startup cleanup failed: bot=${botId}:`,
			error instanceof Error ? error.message : error,
		);
	}
	/**
	 * Retry one bot's unconfirmed startup cleanup, reading its container live
	 * and failing closed as `retryCleanup` does. Concurrent callers share it.
	 */
	private retryStartupCleanup(botId: string): Promise<void> {
		const pending = this.startupRetries.get(botId);
		if (pending) return pending;
		const work = (async () => {
			try {
				const { driver, running } = await this.cleanupTarget(botId);
				await this.cleanStartup(driver, botId, running);
			} catch (error) {
				this.logStartupCleanup(botId, error);
				return;
			}
			if (
				this.initialized &&
				!this.shuttingDown &&
				this.bots.list().some((b) => b.id === botId)
			)
				void this.failureFollowUps.reconcile([botId]);
		})().finally(() => this.startupRetries.delete(botId));
		this.startupRetries.set(botId, work);
		return work;
	}
	/**
	 * `full`: the server's start, which marks every bot's startup cleanup
	 * unconfirmed and sweeps every running container. Otherwise a retry of
	 * the server-wide gate, which sweeps only bots not yet confirmed and
	 * never un-confirms one.
	 */
	private async reconcileNow(full: boolean): Promise<void> {
		// A per-bot retry finishing mid-pass must not confirm a bot this full
		// pass has just marked, nor overlap its sweep.
		if (full) await Promise.allSettled([...this.startupRetries.values()]);
		for (const bot of this.bots.list()) this.register(bot);
		this.initialized = false;
		let driver: EngineDriver | undefined;
		try {
			// The driver first: it checks the engine, so the environments below
			// read their containers' real state, and a running one gets its
			// leftover agent processes ended.
			driver = await this.hooks.driver();
			await this.hooks.environment.reconcileAll();
		} catch {
			/* Records still reconcile while the engine is unavailable. */
			driver = undefined;
		}
		let cleaned = !!driver;
		for (const bot of this.bots.list()) {
			if (full) this.startupUncleaned.add(bot.id);
			// Only unfinished sessions have anything to recover.
			for (const r of this.sessions.unfinished(bot.id)) {
				if (
					r.state === 'queued' &&
					r.origin.kind !== 'chat' &&
					this.triggers.observations
						.pending(bot.id)
						.some((e) => e.sessionId === r.id)
				)
					continue;
				const interrupted = ['running', 'suspended', 'needs-you'].includes(
					r.state,
				);
				this.sessions.patch(r.id, {
					// A wait for a startup retry or slot is not resumed (ADR-0109).
					...(interrupted
						? {
								state: 'interrupted',
								reason: BOT_SERVER_STOPPED_REASON,
								open: false,
								endedAt: this.now(),
								retryAt: null,
							}
						: {}),
					permission: null,
					permissions: [],
					queuedMessage: r.queuedMessage
						? { ...r.queuedMessage, status: 'not-sent' }
						: null,
					...(r.state === 'queued'
						? { state: 'stopped', open: false, reason: 'server restarted' }
						: {}),
					...(r.firing === 'pending'
						? {
								firing: 'skipped',
								...(!interrupted ? { reason: 'server restarted' } : {}),
							}
						: {}),
				});
			}
			// Before retention, which may remove an old execution's record.
			for (const session of this.sessions.each(bot.id, {
				notice: 'server-stopped',
				endedSince: this.messages.clearedAt(bot.id) + 1,
			}))
				this.postServerStoppedNotice(session);
			this.sessions.retain(bot.id);
		}
		if (full) this.startupMarked = true;
		if (driver) {
			const engine = driver;
			// Concurrently, so one container's slow exec delays no other bot. A
			// failure refuses only that bot; its own next message or firing
			// retries it (retryStartupCleanup). At startup the environment has
			// just read each container; a later retry reads it live and fails
			// closed, as a per-bot retry does.
			await Promise.allSettled(
				this.bots
					.list()
					.filter((bot) => this.startupUncleaned.has(bot.id))
					.map(async (bot) => {
						try {
							const target = full
								? {
										driver: engine,
										running: this.hooks.environment.state(bot.id) === 'running',
									}
								: await this.cleanupTarget(bot.id);
							await this.cleanStartup(target.driver, bot.id, target.running);
						} catch (error) {
							this.logStartupCleanup(bot.id, error);
						}
					}),
			);
			try {
				await this.hooks.removeHelpers();
			} catch {
				cleaned = false;
			}
		}
		for (const bot of this.bots.list())
			for (const message of this.messages.pending(bot.id)) {
				if (this.messageDispatches.has(message.id)) continue;
				const execution = this.sessions.records(
					bot.id,
					{ origin: 'chat', ref: message.id },
					1,
				)[0];
				this.messages.setDispatch(
					bot.id,
					message.id,
					execution
						? {
								state: 'started',
								executionId: execution.id,
								...(message.dispatch?.attempt === undefined
									? {}
									: { attempt: message.dispatch.attempt }),
							}
						: {
								state: 'failed',
								executionId: null,
								error:
									'Server restarted before this message started. Retry it to try again.',
								...(message.dispatch?.attempt === undefined
									? {}
									: { attempt: message.dispatch.attempt }),
							},
				);
			}
		this.initialized = cleaned;
		// The failure and its notice are separate writes; the keyed post replays
		// a notice lost to a failed write or a crash between them.
		for (const bot of this.bots.list())
			for (const session of this.sessions.each(bot.id, {
				notice: 'background-stopped',
				endedSince: this.messages.clearedAt(bot.id) + 1,
			}))
				if (
					session.state === 'failed' &&
					session.reason === BOT_BACKGROUND_STOPPED_REASON &&
					(session.endedAt ?? 0) > this.messages.clearedAt(bot.id)
				)
					this.postBackgroundStoppedNotice(session);
		this.checkIns.reconcile(
			this.bots.list().flatMap((bot) => this.sessions.active(bot.id)),
		);
		if (cleaned)
			void this.failureFollowUps.reconcile(
				this.bots
					.list()
					.map((b) => b.id)
					.filter((id) => !this.startupUncleaned.has(id)),
			);
		// Recordings a stopped server left unfinished complete exactly once.
		void this.remember.resume(this.bots.list().map((b) => b.id));
		void this.handOvers.reconcile();
	}

	async shutdown(): Promise<void> {
		this.shuttingDown = true;
		// First: stopping executions must not hand anything over.
		this.handOvers.stop();
		this.checkIns.stop();
		this.failureFollowUps.stop();
		this.triggers.stop();
		await this.triggers.idle();
		this.initialized = false;
		const failures: unknown[] = [];
		for (const bot of this.bots.list())
			await this.stopBotFor(bot.id, 'shutdown').catch((error) => {
				failures.push(error);
			});
		this.connections.close();
		this.sessions.close();
		for (const detach of this.detach) detach();
		await this.hooks.dispose?.();
		if (failures.length) throw failures[0];
	}
	private serialize<T>(botId: string, work: () => Promise<T>): Promise<T> {
		const next = (this.mutations.get(botId) ?? Promise.resolve())
			.catch(() => undefined)
			.then(work);
		this.mutations.set(botId, next);
		void next
			.finally(() => {
				if (this.mutations.get(botId) === next) this.mutations.delete(botId);
			})
			.catch(() => undefined);
		return next;
	}
}
/** Container states in which no process of the container can be running. */
const STOPPED_CONTAINER_STATES = new Set([
	'created',
	'configured',
	'exited',
	'stopped',
	'dead',
]);
/** A container that has definitely stopped: not running, paused or restarting. */
function containerStopped(container: EngineResource): boolean {
	const state = container.State;
	return (
		state?.Running === false &&
		state.Paused !== true &&
		state.Restarting !== true &&
		STOPPED_CONTAINER_STATES.has(String(state.Status))
	);
}
/** A container that is plainly running: not paused, restarting or stopping. */
function containerRunning(container: EngineResource): boolean {
	const state = container.State;
	return (
		state?.Running === true &&
		state.Paused !== true &&
		state.Restarting !== true &&
		state.Status === 'running'
	);
}
