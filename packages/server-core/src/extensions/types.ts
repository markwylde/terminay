import type {
	BotAgentContribution,
	AgentChatProviderContribution,
	AgentSessionSourceContribution,
	ExtensionDependency,
	ForgeSourceContribution,
	LanguageServerContribution,
	McpInstallTargetContribution,
	TerminalCommandDefaultContribution,
	TerminalLauncherContribution,
	WorktreeInsightSourceContribution,
} from '@terminay/extension-api';
import type { TerminalProgramStatusListener } from '../activity/programStatusRelay.js';

export type ExtensionHostState =
	| 'stopped'
	| 'starting'
	| 'running'
	| 'failed'
	| 'quarantined';

export interface ExtensionLaunchDescriptor {
	readonly extensionId: string;
	readonly extensionName?: string;
	readonly packageRoot: string;
	readonly entrypoint: string;
	readonly configDirectory: string;
	readonly dataDirectory: string;
	readonly cacheDirectory: string;
	readonly permissions: readonly string[];
	/** Parsed public manifest contribution metadata. The installer supplies it
	 * after public manifest validation; the host uses it to reject undeclared
	 * child registrations before they become live. */
	readonly agentSessionSources?: readonly AgentSessionSourceContribution[];
	/** Declared MCP install targets, checked the same way. */
	readonly mcpInstallTargets?: readonly McpInstallTargetContribution[];
	/** Declared language servers. The host refuses a child registration that
	 * this array does not contain. */
	readonly languageServers?: readonly LanguageServerContribution[];
	/** Declared worktree insight sources, checked the same way. */
	readonly worktreeInsights?: readonly WorktreeInsightSourceContribution[];
	/** Declared chat providers, checked the same way. */
	readonly agentChatProviders?: readonly AgentChatProviderContribution[];
	readonly botAgents?: readonly BotAgentContribution[];
	/** Declared terminal launchers, checked the same way. */
	readonly terminalLaunchers?: readonly TerminalLauncherContribution[];
	/** Declared terminal command defaults, checked the same way. */
	readonly terminalCommandDefaults?: readonly TerminalCommandDefaultContribution[];
	/** Declared forge sources, checked the same way. */
	readonly forgeSources?: readonly ForgeSourceContribution[];
	readonly extensionDependencies?: readonly ExtensionDependency[];
}

export interface ExtensionHostStatus {
	readonly extensionId: string;
	readonly extensionName?: string;
	readonly state: ExtensionHostState;
	readonly consecutiveCrashes: number;
	readonly restartAt?: number;
	readonly failure?: string;
	readonly agentSessionSources?: readonly AgentSessionSourceContribution[];
	readonly mcpInstallTargets?: readonly McpInstallTargetContribution[];
	readonly languageServers?: readonly LanguageServerContribution[];
	readonly worktreeInsightSources?: readonly WorktreeInsightSourceContribution[];
	readonly agentChatProviders?: readonly AgentChatProviderContribution[];
	readonly botAgents?: readonly BotAgentContribution[];
	readonly terminalLaunchers?: readonly TerminalLauncherContribution[];
	readonly terminalCommandDefaults?: readonly TerminalCommandDefaultContribution[];
	readonly forgeSources?: readonly ForgeSourceContribution[];
}

export interface ExtensionInvocation {
	readonly method: string;
	readonly input?: unknown;
	readonly deadlineMs?: number;
	readonly signal?: AbortSignal;
}

export interface ExtensionBrokerRequest {
	readonly extensionId: string;
	readonly operation: 'log' | 'secret.resolve';
	readonly payload: unknown;
}

export interface ExtensionSecretAccessBroker {
	withSecret<T>(
		principal: { extensionId: string; permissions: ReadonlySet<string> },
		request: { profileId: string; fieldId: string },
		callback: (secret: Uint8Array) => T | Promise<T>,
	): Promise<T>;
}

export interface ExtensionBroker {
	request(
		request: ExtensionBrokerRequest,
		signal: AbortSignal,
	): Promise<unknown>;
}

/**
 * Private host bridge for session-source publications. Installed extensions
 * never receive it: the host validates a publication's frame, then hands it
 * here, where validation of every snapshot, ordering, project scope, and
 * terminal binding stay in Server Core.
 */
export interface ExtensionAgentBroker {
	publish(
		request: Readonly<{
			extensionId: string;
			sourceId: string;
			publication: Readonly<{
				reset?: readonly unknown[];
				upserts?: readonly unknown[];
				removals?: readonly unknown[];
			}>;
		}>,
		signal: AbortSignal,
	): Promise<Readonly<{ ok: boolean; resend?: boolean; failure?: string }>>;
	diagnostic?(
		request: Readonly<{
			extensionId: string;
			sourceId: string;
			diagnostic: unknown;
		}>,
	): void;
	/** Which enabled harnesses a source says are not live. Resolves false when
	 * the report was refused. */
	readiness?(
		request: Readonly<{
			extensionId: string;
			sourceId: string;
			pending: unknown;
			failed: unknown;
		}>,
	): Promise<boolean>;
	/** A source stopped: disposed, its extension stopped, or its child died. */
	sourceStopped?(
		request: Readonly<{ extensionId: string; sourceId: string }>,
	): void;
	/**
	 * Subscribe a running source to terminal program status: replay first,
	 * then live. Returns the unsubscribe, or `undefined` when the source may
	 * not subscribe.
	 */
	subscribeTerminalProgramStatus?(
		request: Readonly<{ extensionId: string; sourceId: string }>,
		listener: TerminalProgramStatusListener,
	): (() => void) | undefined;
}

/**
 * Private host bridge for worktree insight sources. The host checks each
 * frame's shape and that the source is running; the broker validates every
 * value, scopes it to the contexts it issued, and owns credentials.
 */
/** Where forge source hints and endings go; the forge service listens. */
export interface ExtensionForgeBroker {
	invalidate(
		request: Readonly<{ extensionId: string; sourceId: string; origin: string }>,
	): void;
	sourceStopped(request: Readonly<{ extensionId: string; sourceId: string }>): void;
}

export interface ExtensionWorktreeBroker {
	publish(
		request: Readonly<{
			extensionId: string;
			sourceId: string;
			contextId: unknown;
			worktreeId: unknown;
			properties: unknown;
		}>,
	): void;
	requestSignIn(
		request: Readonly<{
			extensionId: string;
			sourceId: string;
			request: unknown;
		}>,
	): void;
	token(
		request: Readonly<{
			extensionId: string;
			sourceId: string;
			origin: unknown;
		}>,
		signal: AbortSignal,
	): Promise<string | undefined>;
	rejectToken(
		request: Readonly<{
			extensionId: string;
			sourceId: string;
			origin: unknown;
		}>,
		signal: AbortSignal,
	): Promise<void>;
	/** A source stopped: disposed, its extension stopped, or its child died. */
	sourceStopped?(
		request: Readonly<{ extensionId: string; sourceId: string }>,
	): void;
}

export interface ExtensionHostLimits {
	readonly maxMessageBytes?: number;
	readonly maxConcurrentInvocations?: number;
	readonly startupTimeoutMs?: number;
	readonly invocationTimeoutMs?: number;
	readonly shutdownTimeoutMs?: number;
	readonly crashWindowMs?: number;
	readonly maxCrashesInWindow?: number;
	readonly initialBackoffMs?: number;
	readonly maxBackoffMs?: number;
}
