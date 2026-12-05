import { type ChildProcess, fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
	type AgentChatAvailability,
	type AgentChatEvent,
	type BotAgentContribution,
	type BotAgentLaunch,
	type BotAgentLaunchRequest,
	type BotAgentModel,
	type BotAgentResult,
	type BotAgentStatus,
	type AgentChatProviderContribution,
	type AgentChatSessionRequest,
	type AgentSessionSourceContribution,
	EXTENSION_API_VERSION,
	EXTENSION_LIMITS,
	type ForgeAccount,
	type ForgeItemDetail,
	type ForgeItemReference,
	type ForgePageValidation,
	type ForgeQuery,
	type ForgeRemote,
	type ForgeRepository,
	type ForgeSourceContribution,
	isHttpsOrigin,
	isNamespacedId,
	type LanguageServerContribution,
	type McpInstallTargetContribution,
	type McpServerCommand,
	type TerminalCommandDefaultContribution,
	type TerminalCommandDefaultResolution,
	type TerminalLauncherContribution,
	type TerminalLauncherResolution,
	validateAgentChatAvailability,
	validateAgentChatEvent,
	validateAgentChatSessionRequest,
	validateForgeAccounts,
	validateForgeClaim,
	validateForgeDetail,
	FORGE_IMAGE_MAX_BYTES,
	type ForgeImage,
	validateForgeImage,
	validateForgeImageRequest,
	validateForgePage,
	validateForgeQuery,
	validateMcpInstallTargetActionResult,
	validateMcpInstallTargetStatus,
	validateMcpServerCommand,
	validateTerminalCommandDefaultResolution,
	validateTerminalLauncherResolution,
	type WorktreeInsightSourceContribution,
} from '@terminay/extension-api';
import { BotAgentRuntimeHost } from '@terminay/extension-api/testing';
import type { TerminalProgramStatusDelivery } from '../activity/programStatusRelay.js';
import { validateExtensionLaunchDescriptor } from './descriptor.js';
import {
	type ExtensionErrorDetail,
	type ExtensionHostDiagnostic,
	type ExtensionHostDiagnosticListener,
	type ExtensionHostTransition,
	extensionErrorDetail,
} from './diagnostics.js';
import {
	type ExtensionLanguageDiagnosticsNotification,
	type ExtensionLanguageMethod,
	type ExtensionLanguageSessionExit,
	parseExtensionLanguageDiagnostics,
	parseExtensionLanguageSessionExit,
} from './languageProtocol.js';
import {
	type ChildFrame,
	EXTENSION_HOST_PROTOCOL_VERSION,
	type ExtensionFatalErrorReport,
	frameByteLength,
	type HostFrame,
	isChildFrame,
	isExtensionFatalErrorReport,
} from './protocol.js';
import type {
	ExtensionAgentBroker,
	ExtensionBroker,
	ExtensionHostLimits,
	ExtensionHostStatus,
	ExtensionInvocation,
	ExtensionLaunchDescriptor,
	ExtensionSecretAccessBroker,
	ExtensionForgeBroker,
	ExtensionWorktreeBroker,
} from './types.js';

/** A source subscribes once per library instance it runs; this bounds a
 * child that subscribes in a loop. */
const MAX_TERMINAL_STATUS_SUBSCRIPTIONS_PER_SOURCE = 32;

interface PendingCall {
	readonly resolve: (value: unknown) => void;
	readonly reject: (error: Error) => void;
	readonly timer: ReturnType<typeof setTimeout> | undefined;
	readonly abort?: () => void;
}

export interface ExtensionHostOptions {
	readonly broker: ExtensionBroker;
	readonly limits?: ExtensionHostLimits;
	readonly nodeExecutable?: string;
	readonly childEntrypoint?: string;
	readonly now?: () => number;
	readonly secrets?: ExtensionSecretAccessBroker;
	readonly agents?: ExtensionAgentBroker;
	readonly worktrees?: ExtensionWorktreeBroker;
	readonly forges?: ExtensionForgeBroker;
	/** Where lifecycle records go. Absent means they are not recorded. */
	readonly onDiagnostic?: ExtensionHostDiagnosticListener;
	/** Observed after every state transition, so a supervisor can act on a
	 * failure without polling. Observers cannot change the transition. */
	readonly onStateChange?: (status: ExtensionHostStatus) => void;
	/** Translated `publishDiagnostics` from one of this extension's language
	 * sessions. Core fans them out onto the workspace journal. */
	readonly onLanguageDiagnostics?: (
		notification: ExtensionLanguageDiagnosticsNotification & {
			readonly extensionId: string;
		},
	) => void;
	/** One language session ending, reported exactly once by the child. */
	readonly onLanguageSessionExit?: (
		exit: ExtensionLanguageSessionExit & { readonly extensionId: string },
	) => void;
}

/** One private language invocation on this extension's child. */
export interface ExtensionLanguageInvocation {
	readonly method: ExtensionLanguageMethod;
	readonly input: Readonly<Record<string, unknown>>;
	readonly deadlineMs?: number;
	readonly signal?: AbortSignal;
}

const DEFAULTS = Object.freeze({
	maxMessageBytes: 256 * 1024,
	maxConcurrentInvocations: 16,
	startupTimeoutMs: 15_000,
	invocationTimeoutMs: 30_000,
	shutdownTimeoutMs: 5_000,
	crashWindowMs: 60_000,
	maxCrashesInWindow: 5,
	initialBackoffMs: 250,
	maxBackoffMs: 30_000,
});

/**
 * How long a launcher may take to say where its program is. Locating an agent
 * may read the login shell's PATH once, which the built-in launchers bound at
 * a few seconds of their own.
 */
const LAUNCHER_RESOLVE_TIMEOUT_MS = 10_000;

/** How long one forge source call may run (ADR-0106). */
export const FORGE_CALL_TIMEOUT_MS = 15_000;

/**
 * How long a command default may take to say whether it applies. The built-in
 * Codex default locates Codex and reads its `--help`, each bounded at a few
 * seconds of its own.
 */
const COMMAND_DEFAULT_RESOLVE_TIMEOUT_MS = 15_000;

const INHERITED_CHILD_ENV = Object.freeze([
	'PATH',
	'HOME',
	'USER',
	'LOGNAME',
	'TMPDIR',
	'TMP',
	'TEMP',
	'LANG',
	'LC_ALL',
	'LC_CTYPE',
	'TZ',
]);
const UNIX_PATH = '/usr/sbin:/usr/bin:/bin:/sbin';

/** Bounded host environment for an extension child. npm's sterile env stays
 * on the installer. A session source may name further variables, such as a
 * harness's home-directory override; each is passed only when it is set. */
export function extensionChildEnvironment(
	source: NodeJS.ProcessEnv = process.env,
	declared: readonly string[] = [],
): NodeJS.ProcessEnv {
	// Electron augments ProcessEnv with application variables that are required
	// in its own process but deliberately absent from an extension child.
	const env = {} as NodeJS.ProcessEnv;
	for (const key of [...INHERITED_CHILD_ENV, ...declared]) {
		const value = source[key];
		if (typeof value === 'string' && value.length > 0) env[key] = value;
	}
	env.PATH = completeChildPath(env.PATH);
	env.ELECTRON_RUN_AS_NODE = '1';
	env.NODE_ENV = 'production';
	env.TERMINAY_EXTENSION_HOST = '1';
	return env;
}

function completeChildPath(path: string | undefined): string {
	return [
		...new Set(
			[...(path?.split(':') ?? []), ...UNIX_PATH.split(':')].filter(
				(part) => part.length > 0,
			),
		),
	].join(':');
}

/** Supervises exactly one extension process. The process boundary is crash
 * isolation, not an OS security sandbox: installed extensions remain trusted
 * code running as the Terminay Server account. */
export class ExtensionHost {
	private child: ChildProcess | undefined;
	private descriptor: ExtensionLaunchDescriptor | undefined;
	private state: ExtensionHostStatus;
	private readonly pending = new Map<string, PendingCall>();
	private readonly activeBrokerCalls = new Map<string, AbortController>();
	private readonly crashTimes: number[] = [];
	private sequence = 0;
	private stopping = false;
	private agentSessionSources: readonly AgentSessionSourceContribution[] =
		Object.freeze([]);
	private mcpInstallTargets: readonly McpInstallTargetContribution[] =
		Object.freeze([]);
	/** Sources the host started and has not yet seen stop. */
	/** Running sources and the run each is on. Frames a child sent for an
	 * earlier run are dropped, and that run's result changes nothing. */
	private readonly runningSources = new Map<string, number>();
	private sourceRuns = 0;
	/** Each running source's terminal program status subscriptions, by the
	 * child's subscription id. Ended with the source however it ends. */
	private readonly terminalStatusSubscriptions = new Map<
		string,
		Map<string, () => void>
	>();
	private worktreeInsightSources: readonly WorktreeInsightSourceContribution[] =
		Object.freeze([]);
	/** Worktree insight sources the host started and has not yet seen stop. */
	private readonly runningInsightSources = new Set<string>();
	private languageServers: readonly LanguageServerContribution[] =
		Object.freeze([]);
	private agentChatProviders: readonly AgentChatProviderContribution[] =
		Object.freeze([]);
	private botAgents: readonly BotAgentContribution[] = Object.freeze([]);
	private botRuntime = new BotAgentRuntimeHost([], false);
	private terminalLaunchers: readonly TerminalLauncherContribution[] =
		Object.freeze([]);
	private terminalCommandDefaults: readonly TerminalCommandDefaultContribution[] =
		Object.freeze([]);
	private forgeSources: readonly ForgeSourceContribution[] = Object.freeze([]);
	/** Chat sessions the host opened and has not yet seen end. */
	private readonly chatSessions = new Map<
		string,
		{
			readonly providerId: string;
			readonly onEvent: (event: AgentChatEvent) => void;
		}
	>();
	private agentPublicationsInFlight = 0;
	/** The child's account of the error that is ending it, if it sent one. */
	private fatalReport: ExtensionFatalErrorReport | undefined;
	/** Whether this incarnation's death has already been counted as a crash. */
	private deathCounted = false;
	/** Whether an exit status has already been observed for this incarnation. */
	private exitRecorded = false;
	/** Writes the operating system refused after the channel accepted them. */
	private failedWrites = 0;
	private readonly limits: Required<ExtensionHostLimits>;
	private readonly now: () => number;

	constructor(
		readonly extensionId: string,
		private readonly options: ExtensionHostOptions,
	) {
		this.limits = { ...DEFAULTS, ...options.limits };
		this.now = options.now ?? Date.now;
		this.state = { extensionId, state: 'stopped', consecutiveCrashes: 0 };
	}

	status(): ExtensionHostStatus {
		return Object.freeze({
			...this.state,
 extensionName: this.descriptor?.extensionName,
			agentSessionSources: this.agentSessionSources,
			mcpInstallTargets: this.mcpInstallTargets,
			languageServers: this.languageServers,
			worktreeInsightSources: this.worktreeInsightSources,
			agentChatProviders: this.agentChatProviders,
			botAgents: this.botAgents,
			terminalLaunchers: this.terminalLaunchers,
			terminalCommandDefaults: this.terminalCommandDefaults,
			forgeSources: this.forgeSources,
		});
	}
	launchDescriptor(): ExtensionLaunchDescriptor | undefined {
		return this.descriptor;
	}

	async start(descriptor: ExtensionLaunchDescriptor): Promise<void> {
		if (descriptor.extensionId !== this.extensionId)
			throw new TypeError('extension descriptor identity mismatch');
		if (this.state.state === 'quarantined')
			throw new Error('extension is quarantined');
		if (this.child !== undefined) return;
		const restartAt = this.state.restartAt;
		if (restartAt !== undefined && restartAt > this.now())
			throw new Error('extension restart backoff is active');
		this.descriptor = await validateExtensionLaunchDescriptor(descriptor);
		this.stopping = false;
		this.fatalReport = undefined;
		this.deathCounted = false;
		this.exitRecorded = false;
		this.failedWrites = 0;
		this.setState({
			extensionId: this.extensionId,
			state: 'starting',
			consecutiveCrashes: this.state.consecutiveCrashes,
		});
		const childEntrypoint =
			this.options.childEntrypoint ??
			fileURLToPath(new URL('./child.js', import.meta.url));
		const child = fork(childEntrypoint, [], {
			cwd: this.descriptor.packageRoot,
			execPath: this.options.nodeExecutable,
			execArgv: [],
			env: extensionChildEnvironment(
				process.env,
				(this.descriptor.agentSessionSources ?? []).flatMap(
					(source) => source.environmentVariables ?? [],
				),
			),
			stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
			serialization: 'json',
		});
		this.child = child;
		this.recordDiagnostic('spawned', {
			consecutiveFailures: this.state.consecutiveCrashes,
		});
		child.on('message', (message) => this.receive(message));
		// `on`, not `once`: a ChildProcess emits `error` for every failed write or
		// kill, and one with no listener is an uncaught exception in the process
		// that owns it. Here that is Terminay's main process, which aborts on one,
		// so a single extension dying mid-burst took the whole application down.
		child.on('error', (error) => this.childError(child, error));
		child.once('exit', (code, signal) => {
			if (this.child === child) this.childExited(code, signal);
		});
		try {
			const activated = await this.call(
				'activate',
				{
					extensionId: this.extensionId,
					apiVersion: EXTENSION_API_VERSION,
					entrypoint: this.descriptor.entrypoint,
					configDirectory: this.descriptor.configDirectory,
					dataDirectory: this.descriptor.dataDirectory,
					cacheDirectory: this.descriptor.cacheDirectory,
					permissions: [...this.descriptor.permissions],
					agentSessionSources:
						this.descriptor.agentSessionSources === undefined
							? []
							: structuredClone(this.descriptor.agentSessionSources),
					mcpInstallTargets:
						this.descriptor.mcpInstallTargets === undefined
							? []
							: structuredClone(this.descriptor.mcpInstallTargets),
					languageServers:
						this.descriptor.languageServers === undefined
							? []
							: structuredClone(this.descriptor.languageServers),
					worktreeInsights:
						this.descriptor.worktreeInsights === undefined
							? []
							: structuredClone(this.descriptor.worktreeInsights),
					agentChatProviders:
						this.descriptor.agentChatProviders === undefined
							? []
							: structuredClone(this.descriptor.agentChatProviders),
					botAgents: structuredClone(this.descriptor.botAgents ?? []),
					botAgentDeadlineMs: this.limits.invocationTimeoutMs,
					terminalLaunchers:
						this.descriptor.terminalLaunchers === undefined
							? []
							: structuredClone(this.descriptor.terminalLaunchers),
					terminalCommandDefaults:
						this.descriptor.terminalCommandDefaults === undefined
							? []
							: structuredClone(this.descriptor.terminalCommandDefaults),
					forgeSources: structuredClone(this.descriptor.forgeSources ?? []),
				},
				this.limits.startupTimeoutMs,
				undefined,
				true,
			);
			this.agentSessionSources = validateRegistrations(
				record(activated)?.agentSessionSources,
				this.descriptor.agentSessionSources ?? [],
				this.descriptor,
				'agent-observation',
				'agent session source',
			);
			this.mcpInstallTargets = validateRegistrations(
				record(activated)?.mcpInstallTargets,
				this.descriptor.mcpInstallTargets ?? [],
				this.descriptor,
				'mcp-registration',
				'MCP install target',
			);
			this.languageServers = validateLanguageServers(
				record(activated)?.languageServers,
				this.descriptor,
			);
			this.worktreeInsightSources = validateRegistrations(
				record(activated)?.worktreeInsightSources,
				this.descriptor.worktreeInsights ?? [],
				this.descriptor,
				'worktree-observation',
				'worktree insight source',
			);
			this.agentChatProviders = validateRegistrations(
				record(activated)?.agentChatProviders,
				this.descriptor.agentChatProviders ?? [],
				this.descriptor,
				'agent-chat',
				'chat provider',
			);
			this.botAgents = validateRegistrations(
				record(activated)?.botAgents,
				this.descriptor.botAgents ?? [],
				this.descriptor,
				'agent-bots',
				'bot agent',
			);
			this.forgeSources = validateRegistrations(
				record(activated)?.forgeSources,
				this.descriptor.forgeSources ?? [],
				this.descriptor,
				'forge-source',
				'forge source',
			);
			this.botRuntime.deactivate();
			this.botRuntime = new BotAgentRuntimeHost(
				this.botAgents,
				this.descriptor.permissions.includes('agent-bots'),
				this.limits.invocationTimeoutMs,
			);
			for (const agent of this.botAgents) {
				this.botRuntime.registerBotAgent(agent.id, {
					models: async (signal) =>
						(await this.call(
							'agent.bot.models',
							{ agentId: agent.id },
							this.limits.invocationTimeoutMs,
							signal,
						)) as BotAgentModel[],
					status: async (signal) =>
						(await this.call(
							'agent.bot.status',
							{ agentId: agent.id },
							this.limits.invocationTimeoutMs,
							signal,
						)) as BotAgentStatus,
					launch: async (request, signal) =>
						(await this.call(
							'agent.bot.launch',
							{ agentId: agent.id, request },
							this.limits.invocationTimeoutMs,
							signal,
						)) as BotAgentLaunch,
				});
			}
			this.terminalLaunchers = validateRegistrations(
				record(activated)?.terminalLaunchers,
				this.descriptor.terminalLaunchers ?? [],
				this.descriptor,
				'agent-launch',
				'terminal launcher',
			);
			this.terminalCommandDefaults = validateRegistrations(
				record(activated)?.terminalCommandDefaults,
				this.descriptor.terminalCommandDefaults ?? [],
				this.descriptor,
				'terminal-command-defaults',
				'terminal command default',
			);
			this.setState({
				extensionId: this.extensionId,
				state: 'running',
				consecutiveCrashes: 0,
			});
			this.recordDiagnostic('ready', { consecutiveFailures: 0 });
		} catch (error) {
			this.terminateChild();
			this.recordFailure(
				error instanceof Error
					? error
					: new Error('extension activation failed'),
			);
			throw error;
		}
	}

	async invoke(invocation: ExtensionInvocation): Promise<unknown> {
		if (this.state.state !== 'running' || this.child === undefined)
			throw new Error('extension is not running');
		if (this.pending.size >= this.limits.maxConcurrentInvocations)
			throw new Error('extension invocation admission limit reached');
		if (
			typeof invocation.method !== 'string' ||
			invocation.method.length === 0 ||
			invocation.method.length > 200
		)
			throw new TypeError('invalid extension method');
		return this.call(
			'invoke',
			{ method: invocation.method, input: invocation.input },
			invocation.deadlineMs ?? this.limits.invocationTimeoutMs,
			invocation.signal,
		);
	}

	/**
	 * Invoke one language operation on this extension's child.
	 *
	 * It is deliberately a distinct frame kind rather than an ordinary method
	 * invocation: core owns these operations, and an extension can neither
	 * declare nor shadow them.
	 */
	async invokeLanguage(
		invocation: ExtensionLanguageInvocation,
	): Promise<unknown> {
		if (this.state.state !== 'running' || this.child === undefined)
			throw unavailable('extension is not running');
		if (this.pending.size >= this.limits.maxConcurrentInvocations)
			throw unavailable('extension invocation admission limit reached');
		if (this.languageServers.length === 0)
			throw unavailable('extension contributes no language server');
		return this.call(
			'language.request',
			{ method: invocation.method, input: invocation.input },
			invocation.deadlineMs ?? this.limits.invocationTimeoutMs,
			invocation.signal,
		);
	}

	languageServerContributions(): readonly LanguageServerContribution[] {
		return this.languageServers;
	}

	async stop(): Promise<void> {
		this.stopping = true;
		const child = this.child;
		if (child === undefined) {
			// Stopping something that is already quarantined must not hide that:
			// the state is what tells a person why it is not running, and only an
			// explicit restart clears it.
			if (this.state.state !== 'quarantined')
				this.setState({
					extensionId: this.extensionId,
					state: 'stopped',
					consecutiveCrashes: this.state.consecutiveCrashes,
				});
			return;
		}
		await this.stopSessionSources();
		await this.stopWorktreeInsightSources();
		await this.closeChatSessions();
		try {
			await this.call('deactivate', undefined, this.limits.shutdownTimeoutMs);
		} catch {
			/* bounded forced termination below */
		}
		this.terminateChild();
		this.rejectPending(new Error('extension host stopped'));
		this.setState({
			extensionId: this.extensionId,
			state: 'stopped',
			consecutiveCrashes: this.state.consecutiveCrashes,
		});
		this.recordDiagnostic('stopped', {
			deliberate: true,
			consecutiveFailures: this.state.consecutiveCrashes,
		});
		this.agentSessionSources = Object.freeze([]);
		this.mcpInstallTargets = Object.freeze([]);
		this.languageServers = Object.freeze([]);
		this.worktreeInsightSources = Object.freeze([]);
		this.agentChatProviders = Object.freeze([]);
		this.botAgents = Object.freeze([]);
		this.botRuntime.deactivate();
		this.terminalLaunchers = Object.freeze([]);
		this.terminalCommandDefaults = Object.freeze([]);
	}

	/**
	 * Return a quarantined host to a startable state.
	 *
	 * Quarantine exists to stop a crash loop, so nothing clears it on its own.
	 * An explicit restart does, and it resets the crash window with it: the
	 * person asking is the evidence that the situation has changed.
	 */
	clearQuarantine(): void {
		if (this.child !== undefined)
			throw new Error('cannot clear quarantine while extension is running');
		const wasQuarantined = this.state.state === 'quarantined';
		this.crashTimes.length = 0;
		this.setState({
			extensionId: this.extensionId,
			state: 'stopped',
			consecutiveCrashes: 0,
		});
		if (wasQuarantined)
			this.recordDiagnostic('quarantine-cleared', { consecutiveFailures: 0 });
	}

	/** Registered session sources and MCP install targets. */
	sessionSourceContributions(): readonly AgentSessionSourceContribution[] {
		return this.agentSessionSources;
	}
	mcpInstallTargetContributions(): readonly McpInstallTargetContribution[] {
		return this.mcpInstallTargets;
	}

	/** Start one registered source with the harnesses switched on. */
	async startSessionSource(
		sourceId: string,
		enabledHarnesses: readonly string[],
	): Promise<void> {
		this.assertSource(sourceId);
		if (this.runningSources.has(sourceId)) {
			await this.setSessionSourceHarnesses(sourceId, enabledHarnesses);
			return;
		}
		const run = ++this.sourceRuns;
		this.runningSources.set(sourceId, run);
		try {
			await this.call(
				'agent.source.start',
				{ sourceId, run, enabledHarnesses: [...enabledHarnesses] },
				this.limits.invocationTimeoutMs,
			);
		} catch (error) {
			// The child may still be starting: a deadline ends the wait, not the
			// work. Cancel it without waiting, so a child too busy to answer cannot
			// hold up the next attempt.
			if (this.runningSources.get(sourceId) === run) {
				this.runningSources.delete(sourceId);
				this.endTerminalStatus(sourceId);
				this.cancelSource(sourceId);
			}
			throw error;
		}
	}

	private cancelSource(sourceId: string): void {
		void this.call(
			'agent.source.stop',
			{ sourceId },
			this.limits.shutdownTimeoutMs,
		).catch(() => undefined);
	}

	async stopSessionSource(sourceId: string): Promise<void> {
		if (!this.runningSources.has(sourceId)) return;
		const stopped = this.call(
			'agent.source.stop',
			{ sourceId },
			this.limits.shutdownTimeoutMs,
		).catch(() => undefined);
		// Forgotten now rather than when the child answers, so a run started
		// meanwhile is not the one that ends.
		this.sourceStopped(sourceId);
		await stopped;
	}

	async setSessionSourceHarnesses(
		sourceId: string,
		enabledHarnesses: readonly string[],
	): Promise<void> {
		if (!this.runningSources.has(sourceId)) return;
		await this.call(
			'agent.source.harnesses',
			{ sourceId, enabledHarnesses: [...enabledHarnesses] },
			this.limits.invocationTimeoutMs,
		);
	}

	/** One call on a registered MCP install target. The result is validated
	 * before it leaves the host. */
	async invokeMcpTarget(
		targetId: string,
		operation: 'status' | 'install' | 'uninstall' | 'replace',
		server: McpServerCommand,
		signal?: AbortSignal,
	): Promise<unknown> {
		if (!this.mcpInstallTargets.some((target) => target.id === targetId))
			throw unavailable('MCP install target is unavailable');
		if (!validateMcpServerCommand(server).ok)
			throw new TypeError('MCP server command is invalid');
		const result = await this.call(
			'mcp.target.invoke',
			{ targetId, operation, server: structuredClone(server) },
			this.limits.invocationTimeoutMs,
			signal,
		);
		const validated =
			operation === 'status'
				? validateMcpInstallTargetStatus(result)
				: validateMcpInstallTargetActionResult(result);
		if (!validated.ok)
			throw new Error('MCP install target returned an invalid result');
		return validated.value;
	}

	worktreeInsightContributions(): readonly WorktreeInsightSourceContribution[] {
		return this.worktreeInsightSources;
	}

	botAgentContributions(): readonly BotAgentContribution[] {
		return this.botAgents;
	}
	botAgentModels(agentId: string): Promise<BotAgentResult<BotAgentModel[]>> {
		return this.botRuntime.models(agentId);
	}
	botAgentStatus(agentId: string): Promise<BotAgentResult<BotAgentStatus>> {
		return this.botRuntime.status(agentId);
	}
	botAgentLaunch(
		agentId: string,
		request: BotAgentLaunchRequest,
	): Promise<BotAgentResult<BotAgentLaunch>> {
		return this.botRuntime.launch(agentId, request);
	}
	chatProviderContributions(): readonly AgentChatProviderContribution[] {
		return this.agentChatProviders;
	}

	async chatAvailability(
		providerId: string,
		signal?: AbortSignal,
	): Promise<AgentChatAvailability> {
		this.requireChatProvider(providerId);
		const result = validateAgentChatAvailability(
			await this.call(
				'agent.chat.availability',
				{ providerId },
				this.limits.invocationTimeoutMs,
				signal,
			),
		);
		if (!result.ok)
			throw new Error('chat provider returned an invalid availability');
		return result.value;
	}

	/**
	 * Open one provider session. `onEvent` receives every validated event the
	 * session reports, and a final `exit` when the session ends for any reason,
	 * including this extension stopping or crashing.
	 */
	async openChatSession(
		providerId: string,
		request: AgentChatSessionRequest,
		onEvent: (event: AgentChatEvent) => void,
	): Promise<void> {
		this.requireChatProvider(providerId);
		const checked = validateAgentChatSessionRequest(request);
		if (!checked.ok)
			throw new TypeError(`invalid chat session: ${checked.reason}`);
		const { sessionId } = checked.value;
		if (this.chatSessions.has(sessionId))
			throw new Error('chat session is already open');
		this.chatSessions.set(sessionId, { providerId, onEvent });
		try {
			await this.call(
				'agent.chat.open',
				{ providerId, request: checked.value },
				this.limits.invocationTimeoutMs,
			);
		} catch (error) {
			this.chatSessions.delete(sessionId);
			throw error;
		}
	}

	/** Run one turn; it has no deadline because a reply can take as long as it takes. */
	async promptChat(
		sessionId: string,
		text: string,
		signal?: AbortSignal,
	): Promise<void> {
		if (!this.chatSessions.has(sessionId))
			throw unavailable('chat session is not open');
		await this.call(
			'agent.chat.prompt',
			{ sessionId, text },
			Number.POSITIVE_INFINITY,
			signal,
		);
	}

	async cancelChat(sessionId: string): Promise<void> {
		if (!this.chatSessions.has(sessionId)) return;
		await this.call(
			'agent.chat.cancel',
			{ sessionId },
			this.limits.invocationTimeoutMs,
		);
	}

	async closeChat(sessionId: string): Promise<void> {
		if (!this.chatSessions.has(sessionId)) return;
		await this.call(
			'agent.chat.close',
			{ sessionId },
			this.limits.shutdownTimeoutMs,
		).catch(() => undefined);
		this.chatSessionEnded(sessionId, { code: null, signal: null });
	}

	terminalLauncherContributions(): readonly TerminalLauncherContribution[] {
		return this.terminalLaunchers;
	}

	/**
	 * Ask a registered launcher where its program is installed. The answer is
	 * validated here as well as in the child, so a launcher can only ever name
	 * a bounded absolute path.
	 */
	async resolveTerminalLauncher(
		launcherId: string,
		signal?: AbortSignal,
	): Promise<TerminalLauncherResolution> {
		if (!this.terminalLaunchers.some((launcher) => launcher.id === launcherId))
			throw unavailable('terminal launcher is unavailable');
		const result = validateTerminalLauncherResolution(
			await this.call(
				'terminal.launcher.resolve',
				{ launcherId },
				Math.min(this.limits.invocationTimeoutMs, LAUNCHER_RESOLVE_TIMEOUT_MS),
				signal,
			),
		);
		if (!result.ok)
			throw new Error('terminal launcher returned an invalid resolution');
		return result.value;
	}

	forgeSourceContributions(): readonly ForgeSourceContribution[] {
		return this.forgeSources;
	}

	private assertForgeSource(sourceId: string): void {
		if (!this.forgeSources.some((source) => source.id === sourceId))
			throw unavailable('forge source is unavailable');
	}

	/** The accounts a forge source can act as, validated again here. */
	async forgeSourceAccounts(
		sourceId: string,
		signal?: AbortSignal,
	): Promise<ForgeAccount[]> {
		this.assertForgeSource(sourceId);
		const result = validateForgeAccounts(
			await this.call(
				'forge.source.accounts',
				{ sourceId },
				Math.min(this.limits.invocationTimeoutMs, FORGE_CALL_TIMEOUT_MS),
				signal,
			),
		);
		if (!result.ok) throw new Error(`forge source accounts: ${result.reason}`);
		return result.value;
	}

	/** Whether a forge source claims a remote; the claim must be on its host. */
	async claimForgeRemote(
		sourceId: string,
		remote: ForgeRemote,
		signal?: AbortSignal,
	): Promise<ForgeRepository | null> {
		this.assertForgeSource(sourceId);
		const result = validateForgeClaim(
			await this.call(
				'forge.source.claim',
				{ sourceId, remote: { name: remote.name, url: remote.url } },
				Math.min(this.limits.invocationTimeoutMs, FORGE_CALL_TIMEOUT_MS),
				signal,
			),
			remote,
		);
		if (!result.ok) throw new Error(`forge source claim: ${result.reason}`);
		return result.value;
	}

	/** One page for one account's query; items outside the query are dropped. */
	async queryForgeSource(
		sourceId: string,
		query: ForgeQuery,
		signal?: AbortSignal,
	): Promise<ForgePageValidation> {
		this.assertForgeSource(sourceId);
		const checked = validateForgeQuery(query);
		if (!checked.ok) throw new TypeError(`forge query: ${checked.reason}`);
		const result = validateForgePage(
			await this.call(
				'forge.source.query',
				{ sourceId, query: checked.value },
				Math.min(this.limits.invocationTimeoutMs, FORGE_CALL_TIMEOUT_MS),
				signal,
			),
			checked.value,
		);
		if (!result.ok) throw new Error(`forge source page: ${result.reason}`);
		return result.value;
	}

	/** One item's detail; a detail for another item is refused. */
	async forgeSourceDetail(
		sourceId: string,
		reference: ForgeItemReference,
		signal?: AbortSignal,
	): Promise<ForgeItemDetail> {
		this.assertForgeSource(sourceId);
		const result = validateForgeDetail(
			await this.call(
				'forge.source.detail',
				{ sourceId, reference },
				Math.min(this.limits.invocationTimeoutMs, FORGE_CALL_TIMEOUT_MS),
				signal,
			),
			reference,
		);
		if (!result.ok) throw new Error(`forge source detail: ${result.reason}`);
		return result.value;
	}

	/**
	 * One image an item refers to (ADR-0176), read from the extension in
	 * pieces that each fit the message limit, then checked whole.
	 */
	async forgeSourceImage(
		sourceId: string,
		reference: ForgeItemReference,
		url: string,
		signal?: AbortSignal,
	): Promise<ForgeImage> {
		this.assertForgeSource(sourceId);
		const checked = validateForgeImageRequest(reference, url);
		if (!checked.ok) throw new TypeError(`forge image: ${checked.reason}`);
		const pieces: Buffer[] = [];
		let received = 0;
		let total: number | undefined;
		let mediaType: unknown;
		do {
			const answer = (await this.call(
				'forge.source.image',
				{ sourceId, reference, url: checked.value, offset: received },
				Math.min(this.limits.invocationTimeoutMs, FORGE_CALL_TIMEOUT_MS),
				signal,
			)) as { mediaType?: unknown; total?: unknown; data?: unknown } | null;
			if (
				typeof answer !== 'object' ||
				answer === null ||
				typeof answer.data !== 'string' ||
				!Number.isSafeInteger(answer.total) ||
				(answer.total as number) < 1 ||
				(answer.total as number) > FORGE_IMAGE_MAX_BYTES ||
				(total !== undefined && (answer.total !== total || answer.mediaType !== mediaType))
			)
				throw new Error('forge source image: the answer is invalid');
			total = answer.total as number;
			mediaType = answer.mediaType;
			const piece = Buffer.from(answer.data, 'base64');
			if (piece.byteLength === 0 || received + piece.byteLength > total)
				throw new Error('forge source image: the answer is invalid');
			pieces.push(piece);
			received += piece.byteLength;
		} while (received < total);
		const result = validateForgeImage({
			mediaType,
			bytes: new Uint8Array(Buffer.concat(pieces, received)),
		});
		if (!result.ok) throw new Error(`forge source image: ${result.reason}`);
		return result.value;
	}

	/** Tell the extension's forge sources a token was stored for an origin. */
	async notifyForgeCredential(origin: string): Promise<void> {
		if (this.forgeSources.length === 0) return;
		await this.call(
			'forge.source.credential',
			{ origin },
			this.limits.invocationTimeoutMs,
		);
	}

	terminalCommandDefaultContributions(): readonly TerminalCommandDefaultContribution[] {
		return this.terminalCommandDefaults;
	}

	/**
	 * Ask a registered command default whether it applies. The answer is
	 * validated here as well as in the child, so a default can only ever add
	 * bounded flags to the command its manifest named.
	 */
	async resolveTerminalCommandDefault(
		commandDefaultId: string,
		signal?: AbortSignal,
	): Promise<TerminalCommandDefaultResolution> {
		if (
			!this.terminalCommandDefaults.some(
				(commandDefault) => commandDefault.id === commandDefaultId,
			)
		)
			throw unavailable('terminal command default is unavailable');
		const result = validateTerminalCommandDefaultResolution(
			await this.call(
				'terminal.commandDefault.resolve',
				{ commandDefaultId },
				Math.min(
					this.limits.invocationTimeoutMs,
					COMMAND_DEFAULT_RESOLVE_TIMEOUT_MS,
				),
				signal,
			),
		);
		if (!result.ok)
			throw new Error(
				'terminal command default returned an invalid resolution',
			);
		return result.value;
	}

	private requireChatProvider(providerId: string): void {
		if (!this.agentChatProviders.some((provider) => provider.id === providerId))
			throw unavailable('chat provider is unavailable');
	}

	private async closeChatSessions(): Promise<void> {
		await Promise.all(
			[...this.chatSessions.keys()].map((sessionId) =>
				this.closeChat(sessionId),
			),
		);
	}

	/** The child is gone, so every session it ran has ended with it. */
	private endChatSessions(): void {
		for (const sessionId of [...this.chatSessions.keys()])
			this.chatSessionEnded(sessionId, { code: null, signal: null });
	}

	private chatSessionEnded(
		sessionId: string,
		exit: { code: number | null; signal: string | null },
	): void {
		const session = this.chatSessions.get(sessionId);
		if (session === undefined) return;
		this.chatSessions.delete(sessionId);
		try {
			session.onEvent({ type: 'exit', exit });
		} catch {
			/* an observer cannot affect the extension it observes */
		}
	}

	/** Session events are fire-and-forget; a stale or invalid one is dropped. */
	private handleChatEvent(frame: ChildFrame): void {
		const payload = record(frame.payload);
		const sessionId =
			typeof payload?.sessionId === 'string' ? payload.sessionId : undefined;
		const session =
			sessionId === undefined ? undefined : this.chatSessions.get(sessionId);
		if (session === undefined || sessionId === undefined) return;
		const result = validateAgentChatEvent(payload?.event);
		if (!result.ok) return;
		if (result.value.type === 'exit') {
			this.chatSessionEnded(sessionId, result.value.exit);
			return;
		}
		try {
			session.onEvent(result.value);
		} catch {
			/* an observer cannot affect the extension it observes */
		}
	}

	/** Start one registered worktree insight source with the live contexts. */
	async startWorktreeInsightSource(
		sourceId: string,
		contexts: readonly unknown[],
	): Promise<void> {
		if (!this.worktreeInsightSources.some((source) => source.id === sourceId))
			throw unavailable('worktree insight source is unavailable');
		if (this.runningInsightSources.has(sourceId)) {
			await this.setWorktreeInsightContexts(sourceId, contexts);
			return;
		}
		this.runningInsightSources.add(sourceId);
		try {
			await this.call(
				'worktree.source.start',
				{ sourceId, contexts: structuredClone([...contexts]) },
				this.limits.invocationTimeoutMs,
			);
		} catch (error) {
			this.insightSourceStopped(sourceId);
			throw error;
		}
	}

	async stopWorktreeInsightSource(sourceId: string): Promise<void> {
		if (!this.runningInsightSources.has(sourceId)) return;
		await this.call(
			'worktree.source.stop',
			{ sourceId },
			this.limits.shutdownTimeoutMs,
		).catch(() => undefined);
		this.insightSourceStopped(sourceId);
	}

	/** Replace the live repository contexts a running source sees. */
	async setWorktreeInsightContexts(
		sourceId: string,
		contexts: readonly unknown[],
	): Promise<void> {
		if (!this.runningInsightSources.has(sourceId)) return;
		await this.call(
			'worktree.source.contexts',
			{ sourceId, contexts: structuredClone([...contexts]) },
			this.limits.invocationTimeoutMs,
		);
	}

	/** Tell a running source a credential was stored for an origin. */
	async notifyWorktreeCredential(
		sourceId: string,
		origin: string,
	): Promise<void> {
		if (!this.runningInsightSources.has(sourceId)) return;
		await this.call(
			'worktree.source.credential',
			{ sourceId, origin },
			this.limits.invocationTimeoutMs,
		);
	}

	private async stopWorktreeInsightSources(): Promise<void> {
		for (const sourceId of [...this.runningInsightSources])
			await this.stopWorktreeInsightSource(sourceId);
	}

	private insightSourceStopped(sourceId: string): void {
		if (!this.runningInsightSources.delete(sourceId)) return;
		try {
			this.options.worktrees?.sourceStopped?.({
				extensionId: this.extensionId,
				sourceId,
			});
		} catch {
			/* the broker's teardown cannot affect the host */
		}
	}

	/** Publications and sign-in requests are fire-and-forget: the broker
	 * validates and scopes them, and a stale one is simply dropped. */
	private handleWorktreeInsightFrame(frame: ChildFrame): void {
		const payload = record(frame.payload);
		const sourceId = boundedId(payload?.sourceId);
		const broker = this.options.worktrees;
		if (
			sourceId === undefined ||
			broker === undefined ||
			!this.runningInsightSources.has(sourceId)
		)
			return;
		try {
			if (frame.kind === 'worktree.source.publish')
				broker.publish({
					extensionId: this.extensionId,
					sourceId,
					contextId: payload?.contextId,
					worktreeId: payload?.worktreeId,
					properties: payload?.properties,
				});
			else
				broker.requestSignIn({
					extensionId: this.extensionId,
					sourceId,
					request: payload?.request,
				});
		} catch {
			/* a rejected publication cannot affect the extension */
		}
	}

	private async handleWorktreeTokenRequest(
		id: string,
		operation: 'worktree.token' | 'worktree.token.reject',
		input: unknown,
	): Promise<void> {
		const request = record(input);
		const sourceId = boundedId(request?.sourceId);
		const broker = this.options.worktrees;
		if (
			sourceId === undefined ||
			broker === undefined ||
			!this.runningInsightSources.has(sourceId)
		) {
			this.sendBrokerResult(
				id,
				undefined,
				'worktree insight source is not running',
			);
			return;
		}
		const controller = new AbortController();
		this.activeBrokerCalls.set(id, controller);
		try {
			const scoped = {
				extensionId: this.extensionId,
				sourceId,
				origin: request?.origin,
			};
			if (operation === 'worktree.token') {
				const token = await broker.token(scoped, controller.signal);
				this.sendBrokerResult(id, token ?? null);
			} else {
				await broker.rejectToken(scoped, controller.signal);
				this.sendBrokerResult(id, null);
			}
		} catch (error) {
			this.sendBrokerResult(
				id,
				undefined,
				error instanceof Error
					? error.message
					: 'worktree credential request failed',
			);
		} finally {
			this.activeBrokerCalls.delete(id);
		}
	}

	/**
	 * A forge source's token for one of its own extension's origins. Tokens
	 * are bound to (extension, origin) in the vault, so another extension's
	 * binding is never reachable from here.
	 */
	private async handleForgeTokenRequest(
		id: string,
		operation: 'forge.token' | 'forge.token.reject',
		input: unknown,
	): Promise<void> {
		const origin = record(input)?.origin;
		const broker = this.options.worktrees;
		const sourceId = this.forgeSources[0]?.id;
		if (broker === undefined || sourceId === undefined || !isHttpsOrigin(origin)) {
			this.sendBrokerResult(id, undefined, 'forge credentials are unavailable');
			return;
		}
		const controller = new AbortController();
		this.activeBrokerCalls.set(id, controller);
		try {
			const scoped = { extensionId: this.extensionId, sourceId, origin };
			if (operation === 'forge.token')
				this.sendBrokerResult(
					id,
					(await broker.token(scoped, controller.signal)) ?? null,
				);
			else {
				await broker.rejectToken(scoped, controller.signal);
				this.sendBrokerResult(id, null);
			}
		} catch (error) {
			this.sendBrokerResult(
				id,
				undefined,
				error instanceof Error ? error.message : 'forge credential request failed',
			);
		} finally {
			this.activeBrokerCalls.delete(id);
		}
	}

	private assertSource(sourceId: string): void {
		if (!this.agentSessionSources.some((source) => source.id === sourceId))
			throw unavailable('agent session source is unavailable');
	}

	private async stopSessionSources(): Promise<void> {
		for (const sourceId of [...this.runningSources.keys()])
			await this.stopSessionSource(sourceId);
	}

	/** A source ends exactly once however it ends, and the bridge forgets its
	 * sessions then. */
	private sourceStopped(sourceId: string): void {
		this.endTerminalStatus(sourceId);
		if (!this.runningSources.delete(sourceId)) return;
		try {
			this.options.agents?.sourceStopped?.({
				extensionId: this.extensionId,
				sourceId,
			});
		} catch {
			/* the bridge's teardown cannot affect the host */
		}
	}

	private call(
		kind: HostFrame['kind'],
		payload: unknown,
		timeoutMs: number,
		signal?: AbortSignal,
		allowStarting = false,
	): Promise<unknown> {
		if (
			this.child === undefined ||
			(!allowStarting &&
				this.state.state !== 'running' &&
				kind !== 'deactivate')
		)
			return Promise.reject(new Error('extension child is unavailable'));
		// Only a chat turn runs without a deadline; it ends when the agent
		// finishes, when it is cancelled, or when the child goes away.
		const unbounded =
			timeoutMs === Number.POSITIVE_INFINITY && kind === 'agent.chat.prompt';
		if (
			!unbounded &&
			(!Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 300_000)
		)
			return Promise.reject(new TypeError('invalid extension deadline'));
		const id = `${this.extensionId}:${++this.sequence}`;
		const frame: HostFrame = {
			protocolVersion: EXTENSION_HOST_PROTOCOL_VERSION,
			kind,
			id,
			...(payload === undefined ? {} : { payload }),
		};
		if (frameByteLength(frame) > this.limits.maxMessageBytes)
			return Promise.reject(new Error('extension IPC message exceeds limit'));
		return new Promise((resolve, reject) => {
			const timer = unbounded
				? undefined
				: setTimeout(() => {
						this.pending.delete(id);
						this.send({
							protocolVersion: EXTENSION_HOST_PROTOCOL_VERSION,
							kind: 'cancel',
							id,
						});
						reject(new Error(`extension ${kind} timed out`));
					}, timeoutMs);
			const abort =
				signal === undefined
					? undefined
					: () => {
							clearTimeout(timer);
							this.pending.delete(id);
							this.send({
								protocolVersion: EXTENSION_HOST_PROTOCOL_VERSION,
								kind: 'cancel',
								id,
							});
							reject(new Error('extension invocation cancelled'));
						};
			if (signal?.aborted) {
				clearTimeout(timer);
				reject(new Error('extension invocation cancelled'));
				return;
			}
			signal?.addEventListener('abort', abort!, { once: true });
			this.pending.set(id, {
				resolve,
				reject,
				timer,
				...(abort === undefined ? {} : { abort }),
			});
			if (this.send(frame) !== 'sent') {
				this.finishPending(
					id,
					undefined,
					new Error('extension IPC send failed'),
				);
			}
		});
	}

	/**
	 * Why a write did not happen, because the reasons are not alike.
	 *
	 * A frame over the message limit is the child and host disagreeing about
	 * the protocol. A closed channel is just what a child that has ended looks
	 * like from the writing side. Collapsing them into one boolean made every
	 * caller report whichever it happened to name, and a dying child was
	 * accused of misbehaving.
	 */
	private send(frame: HostFrame): 'sent' | 'channel-closed' | 'too-large' {
		if (frameByteLength(frame) > this.limits.maxMessageBytes)
			return 'too-large';
		if (this.child === undefined || !this.child.connected)
			return 'channel-closed';
		const child = this.child;
		try {
			// `false` only means the channel's write queue is long; the frame is
			// queued and will be delivered. A write the operating system refuses
			// later (EPIPE when the child has died) arrives at the callback, which
			// keeps it from being emitted as an `error` event instead.
			child.send(frame, (error) => {
				if (error !== null && error !== undefined)
					this.channelWriteFailed(child, error);
			});
			return 'sent';
		} catch {
			// `send` throws once the channel is closing, which is the same fact.
			return 'channel-closed';
		}
	}

	/**
	 * Write a frame the child is owed, and react only to a real violation.
	 *
	 * A frame too large for the channel is a protocol disagreement and is
	 * contained as one. A closed channel is recorded and dropped: the child has
	 * already ended, its exit is being handled by the path that owns it, and
	 * accusing it here would count that one death again for every operation
	 * that happened to be in flight.
	 */
	private sendOrViolate(frame: HostFrame, oversizeMessage: string): boolean {
		const result = this.send(frame);
		if (result === 'sent') return true;
		if (result === 'too-large') {
			this.protocolViolation(oversizeMessage);
			return false;
		}
		this.recordDiagnostic('channel-closed', {
			consecutiveFailures: this.state.consecutiveCrashes,
		});
		return false;
	}

	private receive(message: unknown): void {
		if (frameByteLength(message) > this.limits.maxMessageBytes) {
			this.protocolViolation('oversized child message');
			return;
		}
		if (!isChildFrame(message)) {
			this.protocolViolation('malformed child message');
			return;
		}
		if (message.kind === 'broker.cancel') {
			this.activeBrokerCalls.get(message.id)?.abort();
			return;
		}
		if (message.kind === 'broker.request') {
			void this.handleBrokerRequest(message);
			return;
		}
		if (message.kind === 'agent.source.publish') {
			void this.handleSessionPublication(message);
			return;
		}
		if (message.kind === 'agent.source.diagnostic') {
			this.handleSessionDiagnostic(message);
			return;
		}
		if (message.kind === 'agent.source.readiness') {
			this.handleSessionReadiness(message);
			return;
		}
		if (message.kind === 'agent.source.terminal.subscribe') {
			this.handleTerminalStatusSubscribe(message);
			return;
		}
		if (message.kind === 'agent.source.terminal.dispose') {
			this.handleTerminalStatusDispose(message);
			return;
		}
		if (message.kind === 'language.diagnostics') {
			const notification = parseExtensionLanguageDiagnostics(message.payload);
			if (notification === undefined) {
				this.protocolViolation('language diagnostics notification is invalid');
				return;
			}
			try {
				this.options.onLanguageDiagnostics?.({
					...notification,
					extensionId: this.extensionId,
				});
			} catch {
				/* a diagnostics observer cannot affect the extension it observes */
			}
			return;
		}
		if (message.kind === 'language.session.exited') {
			const exit = parseExtensionLanguageSessionExit(message.payload);
			if (exit === undefined) {
				this.protocolViolation('language session exit is invalid');
				return;
			}
			try {
				this.options.onLanguageSessionExit?.({
					...exit,
					extensionId: this.extensionId,
				});
			} catch {
				/* an observer cannot affect the extension it observes */
			}
			if (exit.reason === 'exited') this.recordLanguageServerCrash(exit);
			return;
		}
		if (message.kind === 'agent.source.disposed') {
			const sourceId = boundedId(record(message.payload)?.sourceId);
			if (
				sourceId === undefined ||
				!this.agentSessionSources.some((source) => source.id === sourceId)
			) {
				this.protocolViolation('agent session source disposal is invalid');
				return;
			}
			this.agentSessionSources = Object.freeze(
				this.agentSessionSources.filter((source) => source.id !== sourceId),
			);
			this.sourceStopped(sourceId);
			return;
		}
		if (
			message.kind === 'worktree.source.publish' ||
			message.kind === 'worktree.source.sign-in'
		) {
			this.handleWorktreeInsightFrame(message);
			return;
		}
		if (message.kind === 'forge.source.invalidate') {
			const payload = record(message.payload);
			const sourceId = boundedId(payload?.sourceId);
			const origin = payload?.origin;
			if (
				sourceId !== undefined &&
				this.forgeSources.some((source) => source.id === sourceId) &&
				isHttpsOrigin(origin)
			)
				try {
					this.options.forges?.invalidate({
						extensionId: this.extensionId,
						sourceId,
						origin,
					});
				} catch {
					/* a listener's failure cannot affect the extension */
				}
			return;
		}
		if (message.kind === 'forge.source.disposed') {
			const sourceId = boundedId(record(message.payload)?.sourceId);
			if (
				sourceId === undefined ||
				!this.forgeSources.some((source) => source.id === sourceId)
			) {
				this.protocolViolation('forge source disposal is invalid');
				return;
			}
			this.forgeSources = Object.freeze(
				this.forgeSources.filter((source) => source.id !== sourceId),
			);
			try {
				this.options.forges?.sourceStopped({
					extensionId: this.extensionId,
					sourceId,
				});
			} catch {
				/* the service's teardown cannot affect the host */
			}
			return;
		}
		if (message.kind === 'agent.bot.disposed') {
			const agentId = boundedId(record(message.payload)?.agentId);
			if (agentId !== undefined) {
				this.botAgents = Object.freeze(
					this.botAgents.filter((agent) => agent.id !== agentId),
				);
				this.botRuntime.remove(agentId);
			}
			return;
		}
		if (message.kind === 'agent.chat.event') {
			this.handleChatEvent(message);
			return;
		}
		if (message.kind === 'worktree.source.disposed') {
			const sourceId = boundedId(record(message.payload)?.sourceId);
			if (
				sourceId === undefined ||
				!this.worktreeInsightSources.some((source) => source.id === sourceId)
			) {
				this.protocolViolation('worktree insight source disposal is invalid');
				return;
			}
			this.worktreeInsightSources = Object.freeze(
				this.worktreeInsightSources.filter((source) => source.id !== sourceId),
			);
			this.insightSourceStopped(sourceId);
			return;
		}
		if (message.kind === 'mcp.target.disposed') {
			const targetId = boundedId(record(message.payload)?.targetId);
			if (targetId === undefined) {
				this.protocolViolation('MCP install target disposal is invalid');
				return;
			}
			this.mcpInstallTargets = Object.freeze(
				this.mcpInstallTargets.filter((target) => target.id !== targetId),
			);
			return;
		}
		if (message.kind === 'fatal') {
			// The child is already exiting. Hold its account until the exit that
			// follows records it; there is no pending call to settle.
			if (isExtensionFatalErrorReport(message.payload))
				this.fatalReport = message.payload;
			return;
		}
		if (
			message.kind === 'ready' ||
			message.kind === 'result' ||
			message.kind === 'deactivated'
		)
			this.finishPending(message.id, message.payload);
		else
			this.finishPending(
				message.id,
				undefined,
				new Error(failureMessage(message.payload)),
			);
	}

	private async handleBrokerRequest(frame: ChildFrame): Promise<void> {
		if (this.activeBrokerCalls.size >= this.limits.maxConcurrentInvocations) {
			this.sendBrokerResult(
				frame.id,
				undefined,
				'broker admission limit reached',
			);
			return;
		}
		const payload = record(frame.payload);
		const operation = payload?.operation;
		if (operation === 'forge.token' || operation === 'forge.token.reject') {
			await this.handleForgeTokenRequest(frame.id, operation, payload?.payload);
			return;
		}
		if (
			operation === 'worktree.token' ||
			operation === 'worktree.token.reject'
		) {
			await this.handleWorktreeTokenRequest(
				frame.id,
				operation,
				payload?.payload,
			);
			return;
		}
		if (operation !== 'log' && operation !== 'secret.resolve') {
			this.sendBrokerResult(
				frame.id,
				undefined,
				'unsupported broker operation',
			);
			return;
		}
		const controller = new AbortController();
		this.activeBrokerCalls.set(frame.id, controller);
		try {
			const result =
				operation === 'secret.resolve'
					? await this.resolveSecret(payload?.payload, controller.signal)
					: await this.options.broker.request(
							{
								extensionId: this.extensionId,
								operation,
								payload: payload?.payload,
							},
							controller.signal,
						);
			this.sendBrokerResult(frame.id, result);
		} catch (error) {
			this.sendBrokerResult(
				frame.id,
				undefined,
				error instanceof Error ? error.message : 'broker request failed',
			);
		} finally {
			this.activeBrokerCalls.delete(frame.id);
		}
	}

	/**
	 * One batch of publisher calls from a running source. The frame is checked
	 * here; every snapshot is validated by the bridge before anything applies.
	 * A source that publishes faster than the bridge drains is told to resend
	 * its live set rather than being queued without bound.
	 */
	private async handleSessionPublication(frame: ChildFrame): Promise<void> {
		const payload = record(frame.payload);
		const sourceId = boundedId(payload?.sourceId);
		const reset = payload?.reset;
		const upserts = payload?.upserts;
		const removals = payload?.removals;
		const shapeValid =
			sourceId !== undefined &&
			(reset === undefined || Array.isArray(reset)) &&
			(upserts === undefined || Array.isArray(upserts)) &&
			(removals === undefined || Array.isArray(removals));
		if (
			!shapeValid ||
			!this.isCurrentRun(sourceId, payload?.run) ||
			this.options.agents === undefined
		) {
			this.sendSessionAck(frame.id, {
				ok: false,
				failure: 'agent session source is not running',
			});
			return;
		}
		if (
			this.agentPublicationsInFlight >= this.limits.maxConcurrentInvocations
		) {
			this.sendSessionAck(frame.id, {
				ok: false,
				resend: true,
				failure: 'agent session publication is backpressured',
			});
			return;
		}
		this.agentPublicationsInFlight += 1;
		const controller = new AbortController();
		this.activeBrokerCalls.set(frame.id, controller);
		try {
			const result = await this.options.agents.publish(
				{
					extensionId: this.extensionId,
					sourceId,
					publication: {
						...(reset === undefined ? {} : { reset: reset as unknown[] }),
						...(upserts === undefined ? {} : { upserts: upserts as unknown[] }),
						...(removals === undefined
							? {}
							: { removals: removals as unknown[] }),
					},
				},
				controller.signal,
			);
			this.sendSessionAck(frame.id, {
				ok: result.ok,
				...(result.resend === true ? { resend: true } : {}),
				...(result.failure === undefined
					? {}
					: { failure: safeFailure(new Error(result.failure)) }),
			});
		} catch (error) {
			this.sendSessionAck(frame.id, {
				ok: false,
				failure: safeFailure(
					error instanceof Error
						? error
						: new Error('agent session publication failed'),
				),
			});
		} finally {
			this.activeBrokerCalls.delete(frame.id);
			this.agentPublicationsInFlight -= 1;
		}
	}

	private handleSessionDiagnostic(frame: ChildFrame): void {
		const payload = record(frame.payload);
		const sourceId = boundedId(payload?.sourceId);
		if (sourceId === undefined || !this.isCurrentRun(sourceId, payload?.run))
			return;
		try {
			this.options.agents?.diagnostic?.({
				extensionId: this.extensionId,
				sourceId,
				diagnostic: payload?.diagnostic,
			});
		} catch {
			/* a diagnostic sink cannot affect the extension */
		}
	}

	/**
	 * Subscribe a running source to terminal program status. Records and close
	 * notices go to the child as they arrive, replay first; nothing else of a
	 * terminal does. A subscription ends on dispose and with its source.
	 */
	private handleTerminalStatusSubscribe(frame: ChildFrame): void {
		const payload = record(frame.payload);
		const sourceId = boundedId(payload?.sourceId);
		const subscription = boundedId(payload?.subscription);
		if (
			sourceId === undefined ||
			subscription === undefined ||
			!this.isCurrentRun(sourceId, payload?.run) ||
			this.descriptor?.permissions.includes('agent-observation') !== true
		)
			return;
		let subscriptions = this.terminalStatusSubscriptions.get(sourceId);
		if (subscriptions?.has(subscription) === true) {
			this.protocolViolation('terminal program status subscription repeated');
			return;
		}
		if (
			(subscriptions?.size ?? 0) >= MAX_TERMINAL_STATUS_SUBSCRIPTIONS_PER_SOURCE
		) {
			this.protocolViolation('too many terminal program status subscriptions');
			return;
		}
		const forward = (delivery: TerminalProgramStatusDelivery): void => {
			if (this.terminalStatusSubscriptions.get(sourceId) !== subscriptions)
				return;
			this.send({
				protocolVersion: EXTENSION_HOST_PROTOCOL_VERSION,
				kind:
					'closed' in delivery
						? 'agent.source.terminal.close'
						: 'agent.source.terminal.record',
				id: `${this.extensionId}:${++this.sequence}`,
				payload: { sourceId, subscription, ...delivery },
			});
		};
		if (subscriptions === undefined) {
			subscriptions = new Map();
			this.terminalStatusSubscriptions.set(sourceId, subscriptions);
		}
		const held = subscriptions;
		// Held before subscribing, so the replay delivered during the call
		// already reaches the child.
		held.set(subscription, () => undefined);
		let unsubscribe: (() => void) | undefined;
		try {
			unsubscribe = this.options.agents?.subscribeTerminalProgramStatus?.(
				{ extensionId: this.extensionId, sourceId },
				forward,
			);
		} catch {
			unsubscribe = undefined;
		}
		if (unsubscribe === undefined || !held.has(subscription)) {
			// Refused, or ended while it was replaying: hold no slot for it.
			held.delete(subscription);
			if (
				held.size === 0 &&
				this.terminalStatusSubscriptions.get(sourceId) === held
			)
				this.terminalStatusSubscriptions.delete(sourceId);
			unsubscribe?.();
			return;
		}
		held.set(subscription, unsubscribe);
	}

	private handleTerminalStatusDispose(frame: ChildFrame): void {
		const payload = record(frame.payload);
		const sourceId = boundedId(payload?.sourceId);
		const subscription = boundedId(payload?.subscription);
		if (
			sourceId === undefined ||
			subscription === undefined ||
			!this.isCurrentRun(sourceId, payload?.run)
		)
			return;
		const subscriptions = this.terminalStatusSubscriptions.get(sourceId);
		const unsubscribe = subscriptions?.get(subscription);
		if (subscriptions === undefined || unsubscribe === undefined) return;
		subscriptions.delete(subscription);
		unsubscribe();
	}

	private endTerminalStatus(sourceId: string): void {
		const subscriptions = this.terminalStatusSubscriptions.get(sourceId);
		if (subscriptions === undefined) return;
		this.terminalStatusSubscriptions.delete(sourceId);
		for (const unsubscribe of subscriptions.values()) {
			try {
				unsubscribe();
			} catch {
				/* an ended subscription cannot affect the host */
			}
		}
		subscriptions.clear();
	}

	private handleSessionReadiness(frame: ChildFrame): void {
		const payload = record(frame.payload);
		const sourceId = boundedId(payload?.sourceId);
		if (sourceId === undefined || !this.isCurrentRun(sourceId, payload?.run))
			return;
		try {
			void Promise.resolve(
				this.options.agents?.readiness?.({
					extensionId: this.extensionId,
					sourceId,
					pending: payload?.pending,
					failed: payload?.failed,
				}),
			).catch(() => undefined);
		} catch {
			/* a supervisor cannot affect the extension */
		}
	}

	private isCurrentRun(sourceId: string, run: unknown): boolean {
		return this.runningSources.get(sourceId) === run && run !== undefined;
	}

	private sendSessionAck(
		id: string,
		acknowledgement: {
			readonly ok: boolean;
			readonly resend?: boolean;
			readonly failure?: string;
		},
	): void {
		this.sendOrViolate(
			{
				protocolVersion: EXTENSION_HOST_PROTOCOL_VERSION,
				kind: 'agent.source.ack',
				id,
				payload: acknowledgement,
			},
			'agent session acknowledgement exceeds IPC limit',
		);
	}

	private async resolveSecret(
		input: unknown,
		signal: AbortSignal,
	): Promise<unknown> {
		if (this.options.secrets === undefined || this.descriptor === undefined)
			throw new Error('extension secret broker is unavailable');
		if (!this.descriptor.permissions.includes('secrets:resolve'))
			throw new Error('extension secret access is denied');
		if (signal.aborted) throw new Error('extension secret access cancelled');
		const request = record(input);
		const profileId = boundedId(request?.profileId);
		const fieldId = boundedId(request?.fieldId);
		if (profileId === undefined || fieldId === undefined)
			throw new Error('extension secret access is denied');
		return this.options.secrets.withSecret(
			{
				extensionId: this.extensionId,
				permissions: new Set(
					this.descriptor.permissions.map((permission) =>
						permission === 'secrets:resolve'
							? 'extension-secrets:resolve'
							: permission,
					),
				),
			},
			{ profileId, fieldId },
			(secret) => {
				if (signal.aborted)
					throw new Error('extension secret access cancelled');
				// The numeric array is the one bounded structured-clone copy crossing
				// private IPC. The vault/broker-owned Uint8Array is cleared by its
				// callback lifetime before this method returns.
				return [...secret];
			},
		);
	}

	private sendBrokerResult(
		id: string,
		value?: unknown,
		failure?: string,
	): void {
		const payload =
			failure === undefined ? { ok: true, value } : { ok: false, failure };
		this.sendOrViolate(
			{
				protocolVersion: EXTENSION_HOST_PROTOCOL_VERSION,
				kind: 'broker.result',
				id,
				payload,
			},
			'broker response exceeds IPC limit',
		);
	}

	private finishPending(id: string, result?: unknown, error?: Error): void {
		const pending = this.pending.get(id);
		if (pending === undefined) return;
		this.pending.delete(id);
		clearTimeout(pending.timer);
		if (pending.abort !== undefined) {
			/* listener is once and harmless after settlement */
		}
		error === undefined ? pending.resolve(result) : pending.reject(error);
	}

	/**
	 * Count one language server death against this extension.
	 *
	 * A language server is a child of the extension child, so its death does not
	 * end the extension. It is still this extension's failure: the crash window
	 * is the same one that decides quarantine, and the child reports each death
	 * exactly once, so nothing here can count one death twice.
	 */
	private recordLanguageServerCrash(exit: ExtensionLanguageSessionExit): void {
		const error = new Error(
			`language server ${exit.languageServerId} exited (${exit.exitCode ?? exit.signal ?? 'unknown'})`,
		);
		const now = this.now();
		this.crashTimes.push(now);
		while ((this.crashTimes[0] ?? now) < now - this.limits.crashWindowMs)
			this.crashTimes.shift();
		const crashes = this.crashTimes.length;
		this.recordDiagnostic('failed', {
			consecutiveFailures: crashes,
			error: extensionErrorDetail(error),
		});
		if (crashes < this.limits.maxCrashesInWindow) return;
		// Repeated language server deaths are a crash loop like any other, and
		// quarantine is what stops one. Ending the child ends its sessions, and
		// nothing it still owed can arrive afterwards, so settle it all here.
		this.terminateChild();
		this.rejectPending(error);
		// The child's exit is no longer observed, so its sources end here.
		for (const sourceId of [...this.runningSources.keys()])
			this.sourceStopped(sourceId);
		this.setState({
			extensionId: this.extensionId,
			state: 'quarantined',
			consecutiveCrashes: crashes,
			failure: safeFailure(error),
		});
		this.recordDiagnostic('quarantined', {
			consecutiveFailures: crashes,
			error: extensionErrorDetail(error),
		});
	}

	private protocolViolation(message: string): void {
		this.terminateChild();
		this.recordFailure(new Error(message));
	}
	/**
	 * An `error` event from a child. The first one for the current incarnation
	 * is a failure of that child; any after it, or from a child already
	 * replaced, is recorded so the reader can see it and is otherwise inert.
	 */
	private childError(child: ChildProcess, error: Error): void {
		if (this.child === child && !this.deathCounted) {
			this.recordDiagnostic('child-error', {
				error: extensionErrorDetail(error),
				...errorCodeDetail(error),
			});
			if (!this.stopping) this.recordFailure(error);
			return;
		}
		this.recordDiagnostic('child-error', {
			error: extensionErrorDetail(error),
			...errorCodeDetail(error),
			afterChildGone: true,
		});
	}

	/**
	 * A frame the channel accepted and the operating system then refused. It
	 * means the child has gone; its exit is handled by the path that owns it.
	 * The first refusal is recorded with its cause, and the rest are counted
	 * onto the exit record rather than flooding the history.
	 */
	private channelWriteFailed(child: ChildProcess, error: Error): void {
		if (this.child !== child) return;
		this.failedWrites += 1;
		if (this.failedWrites > 1) return;
		this.recordDiagnostic('channel-write-failed', {
			consecutiveFailures: this.state.consecutiveCrashes,
			error: extensionErrorDetail(error),
			...errorCodeDetail(error),
		});
	}
	private childExited(code: number | null, signal: string | null): void {
		this.child = undefined;
		// Recorded whatever the reason, and before the failure branch below, so a
		// child that died without reporting still leaves its exit status behind.
		this.exitRecorded = true;
		this.recordDiagnostic('child-exited', {
			exitCode: code,
			signal,
			deliberate: this.stopping,
			...(this.failedWrites === 0 ? {} : { failedWrites: this.failedWrites }),
			pendingCalls: this.pending.size,
			activeAgentPublications: this.agentPublicationsInFlight,
			...(this.fatalReport === undefined
				? {}
				: {
						error: {
							name: this.fatalReport.name,
							message: this.fatalReport.message,
							...(this.fatalReport.stack === undefined
								? {}
								: { stack: this.fatalReport.stack }),
						},
					}),
		});
		this.rejectPending(new Error('extension child exited'));
		for (const controller of this.activeBrokerCalls.values())
			controller.abort();
		this.activeBrokerCalls.clear();
		for (const sourceId of [...this.runningSources.keys()])
			this.sourceStopped(sourceId);
		for (const sourceId of [...this.runningInsightSources])
			this.insightSourceStopped(sourceId);
		if (
			!this.stopping &&
			this.state.state !== 'failed' &&
			this.state.state !== 'quarantined'
		)
			this.recordFailure(
				new Error(`extension child exited (${code ?? signal ?? 'unknown'})`),
			);
	}

	/**
	 * Count one death, however many operations discover it.
	 *
	 * A child ending fails everything that was in flight at the time, and the
	 * bridge admits dozens of publications per context. Counting each discovery
	 * turned one death into ten crashes in two milliseconds, which cleared a
	 * threshold meant to describe repeated deaths over a minute. The failure is
	 * recorded either way; only the crash window is left alone once the child
	 * for this incarnation has already gone.
	 */
	private recordFailure(error: Error): void {
		if (this.child === undefined && this.deathCounted) {
			this.recordDiagnostic('failed', {
				consecutiveFailures: this.state.consecutiveCrashes,
				error: extensionErrorDetail(error),
				afterChildGone: true,
			});
			this.rejectPending(error);
			return;
		}
		this.deathCounted = true;
		const now = this.now();
		this.crashTimes.push(now);
		while ((this.crashTimes[0] ?? now) < now - this.limits.crashWindowMs)
			this.crashTimes.shift();
		const crashes = this.crashTimes.length;
		this.rejectPending(error);
		for (const sourceId of [...this.runningSources.keys()])
			this.sourceStopped(sourceId);
		for (const sourceId of [...this.runningInsightSources])
			this.insightSourceStopped(sourceId);
		this.endChatSessions();
		this.agentSessionSources = Object.freeze([]);
		this.mcpInstallTargets = Object.freeze([]);
		this.worktreeInsightSources = Object.freeze([]);
		this.agentChatProviders = Object.freeze([]);
		this.botAgents = Object.freeze([]);
		this.botRuntime.deactivate();
		this.terminalLaunchers = Object.freeze([]);
		this.terminalCommandDefaults = Object.freeze([]);
		// The child's own report is the only account of what actually threw; the
		// host-side error is usually just the exit that followed it.
		const detail = this.reportedFatalDetail() ?? extensionErrorDetail(error);
		this.recordDiagnostic('failed', {
			consecutiveFailures: crashes,
			error: detail,
		});
		if (crashes >= this.limits.maxCrashesInWindow) {
			this.setState({
				extensionId: this.extensionId,
				state: 'quarantined',
				consecutiveCrashes: crashes,
				failure: safeFailure(error),
			});
			this.recordDiagnostic('quarantined', {
				consecutiveFailures: crashes,
				error: detail,
			});
			return;
		}
		const backoff = Math.min(
			this.limits.initialBackoffMs * 2 ** Math.max(0, crashes - 1),
			this.limits.maxBackoffMs,
		);
		const restartAt = now + backoff;
		this.setState({
			extensionId: this.extensionId,
			state: 'failed',
			consecutiveCrashes: crashes,
			restartAt,
			failure: safeFailure(error),
		});
		this.recordDiagnostic('restart-scheduled', {
			consecutiveFailures: crashes,
			restartAt,
		});
	}

	/** Publish state once, so no transition can reach a supervisor unobserved. */
	private setState(next: ExtensionHostStatus): void {
		this.state = next;
		try {
			this.options.onStateChange?.(this.status());
		} catch {
			/* an observer must never change a lifecycle transition */
		}
	}

	private recordDiagnostic(
		transition: ExtensionHostTransition,
		detail: Omit<ExtensionHostDiagnostic, 'extensionId' | 'transition' | 'at'>,
	): void {
		const listener = this.options.onDiagnostic;
		if (listener === undefined) return;
		try {
			listener({
				extensionId: this.extensionId,
				transition,
				at: this.now(),
				...detail,
			});
		} catch {
			/* a diagnostic sink must never break the host it observes */
		}
	}

	/** The child's fatal report, consumed once by the failure it explains. */
	private reportedFatalDetail(): ExtensionErrorDetail | undefined {
		const report = this.fatalReport;
		if (report === undefined) return undefined;
		this.fatalReport = undefined;
		return {
			name: report.name,
			message: report.message,
			...(report.stack === undefined ? {} : { stack: report.stack }),
		};
	}

	/**
	 * Kill a child the host has given up on, without claiming to know how it
	 * died.
	 *
	 * Detaching the listeners drops the `exit` event that carries the real code
	 * or signal, so a child that had already ended used to be recorded as this
	 * SIGKILL instead — the host's own kill overwriting the evidence of the
	 * death it was reacting to. An exit already observed for this child is left
	 * to stand, and this records only what it is: the host terminating it.
	 */
	private terminateChild(): void {
		const child = this.child;
		this.child = undefined;
		if (child === undefined) return;
		if (!this.exitRecorded)
			this.recordDiagnostic('child-terminated', {
				deliberate: this.stopping,
				...(this.fatalReport === undefined
					? {}
					: { error: this.reportedFatalDetail() }),
			});
		child.removeAllListeners();
		// A write queued before this point can still fail, and `kill` itself can.
		// Either arrives as an `error` event, which must never go unheard.
		child.on('error', (error) => this.childError(child, error));
		child.kill('SIGKILL');
	}
	private rejectPending(error: Error): void {
		for (const id of [...this.pending.keys()])
			this.finishPending(id, undefined, error);
	}
}

function errorCodeDetail(error: Error): { errorCode?: string } {
	const code = (error as NodeJS.ErrnoException).code;
	return typeof code === 'string' ? { errorCode: code } : {};
}

function record(value: unknown): Record<string, unknown> | undefined {
	return typeof value === 'object' && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: undefined;
}
function failureMessage(value: unknown): string {
	const message = record(value)?.message;
	return typeof message === 'string'
		? message.slice(0, 1_000)
		: 'extension operation failed';
}
function safeFailure(error: Error): string {
	return error.message.replace(/[\r\n]/gu, ' ').slice(0, 1_000);
}
function boundedId(value: unknown): string | undefined {
	return typeof value === 'string' &&
		/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/u.test(value)
		? value
		: undefined;
}
/**
 * Every source or target the child registered must be one the manifest
 * contributed, under this extension's namespace and permission. An undeclared
 * registration is an activation failure, not a silently ignored one.
 */
function validateRegistrations<T extends { readonly id: string }>(
	value: unknown,
	declaredContributions: readonly T[],
	descriptor: ExtensionLaunchDescriptor,
	permission: string,
	label: string,
): readonly T[] {
	if (value === undefined) return Object.freeze([]);
	if (
		!Array.isArray(value) ||
		value.length > EXTENSION_LIMITS.contributions ||
		(value.length > 0 && !descriptor.permissions.includes(permission))
	)
		throw new Error(`extension returned invalid ${label} registrations`);
	const declared = new Map(
		declaredContributions.map((contribution) => [
			contribution.id,
			contribution,
		]),
	);
	const seen = new Set<string>();
	const result: T[] = [];
	for (const id of value) {
		if (
			typeof id !== 'string' ||
			seen.has(id) ||
			!isNamespacedId(id, descriptor.extensionId)
		)
			throw new Error(`extension returned invalid ${label} registrations`);
		const contribution = declared.get(id);
		if (contribution === undefined)
			throw new Error(`extension registered an undeclared ${label}`);
		seen.add(id);
		result.push(structuredClone(contribution));
	}
	return Object.freeze(result);
}

/** Every language server the child registered must be one the manifest
 * contributed, exactly as agent providers are. An undeclared registration is
 * an activation failure, not a silently ignored contribution. */
function validateLanguageServers(
	value: unknown,
	descriptor: ExtensionLaunchDescriptor,
): readonly LanguageServerContribution[] {
	if (value === undefined) return Object.freeze([]);
	if (!Array.isArray(value) || value.length > 32)
		throw new Error('extension returned invalid language server registrations');
	const declared = new Map(
		(descriptor.languageServers ?? []).map((contribution) => [
			contribution.id,
			contribution,
		]),
	);
	const seen = new Set<string>();
	const result: LanguageServerContribution[] = [];
	for (const id of value) {
		if (typeof id !== 'string' || seen.has(id))
			throw new Error(
				'extension returned invalid language server registrations',
			);
		const contribution = declared.get(id);
		if (contribution === undefined)
			throw new Error('extension registered an undeclared language server');
		seen.add(id);
		result.push(structuredClone(contribution));
	}
	return Object.freeze(result);
}

function unavailable(message: string): Error {
	return Object.assign(new Error(message), {
		code: 'unavailable',
		retryable: true,
	});
}
