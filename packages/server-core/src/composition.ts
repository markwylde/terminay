import { realpath } from 'node:fs/promises';
import { nodeTerminalLaunchPathAuthority } from './terminalService/launchResolver.js';
import {
	ConnectionMetricsService,
	connectionMetricsEnabledFrom,
} from './connectionMetrics/index.js';
import {
	BOT_BOOKMARK_EVENT,
	CONNECTION_METRICS_CAPABILITY,
	FEATURE_CAPABILITIES,
	LANGUAGE_CAPABILITY,
	MACRO_BODY_WRITES_CAPABILITY,
	type JsonValue,
	protocolError,
} from '@terminay/protocol';
import {
	type AgentOperationRegistry,
	createAgentEventProjector,
	createAgentOperationRegistry,
} from './activity/agentProtocol.js';
import { AgentStatusService } from './activity/agentService.js';
import { createAgentInactivityHold } from './activity/inactivityHold.js';
import type { ProjectAgentScope } from './activity/projectAgentScope.js';
import { TerminalProgramStatusRelay } from './activity/programStatusRelay.js';
import type { SessionSourceBridge } from './activity/sessionSourceBridge.js';
import type { SessionSourceSupervisor } from './extensions/sessionSources.js';
import {
	type ActivityOperationRegistry,
	createActivityEventProjector,
	createActivityOperationRegistry,
} from './activity/protocol.js';
import type { TerminalActivityService } from './activity/service.js';
import {
	AGENT_CHAT_EVENTS,
	type AgentChatDiagnostic,
	type AgentChatMcpBridge,
	type AgentChatProviderBridge,
	AgentChatService,
	agentChatCallerKey,
	bindAgentChatApprovals,
	createAgentChatOperationHandlers,
} from './agentChat/index.js';
import {
	PIXEL_EVENTS,
	PixelService,
	pixelSettingsFrom,
} from './pixel/index.js';
import { bindLiveTerminalPanels } from './liveTerminalPanels.js';
import { bindNotificationsToActivity } from './notifications/activityFeed.js';
import { NotificationManager } from './notifications/manager.js';
import {
	createNotificationEventProjector,
	createNotificationOperationRegistry,
	type NotificationOperationRegistry,
} from './notifications/protocol.js';
import type { PushEnrolmentStore } from './push/enrolments.js';
import { createPushOperationRegistry } from './push/protocol.js';
import { PushSender, type PushTransport } from './push/sender.js';
import { createServerUpgradeOperationRegistry } from './serverUpgrade/protocol.js';
import { ServerUpgradeService } from './serverUpgrade/service.js';
import { HostStatsService } from './hostStats/service.js';
import { createHostUseSources, HostUseReader } from './serverSummary/hostUse.js';
import { ServerSummaryService } from './serverSummary/service.js';
import {
	ServerDiagnosticsLog,
	type ServerDiagnosticsSink,
	ServerDiagnosticsService,
	serverDiagnosticsEnabledFrom,
} from './serverDiagnostics/index.js';
import { ServerPerformanceService } from './serverPerformance/service.js';
import {
	type AiService,
	createAiOperationHandlers,
} from './aiService/index.js';
import { createServerCore, type ServerCore } from './connection.js';
import {
	BotNotificationFeed,
	createBotOperations,
	type BotService,
} from './botService/index.js';
import type { ServerDesktopService } from './serverDesktop/service.js';
import { OrderedEventJournal } from './events.js';
import {
	createExtensionOperationHandlers,
	type ExtensionOperationOptions,
	OFFICIAL_EXTENSION_CATALOGUE,
} from './extensions/index.js';
import {
	createFileObservationEventProjector,
	type ServerFileObservationAdapter,
} from './fileService/observationAdapter.js';
import type { ServerGitAdapter } from './gitService/adapter.js';
import type { ServerForgeAdapter } from './forge/adapter.js';
import {
	type LanguageAdapterOptions,
	ServerLanguageAdapter,
} from './languageService/adapter.js';
import {
	type LanguageExtensionBridge,
	LanguageSessionManager,
} from './languageService/sessions.js';
import type { MacroRepository, MacroRunner } from './macroService/index.js';
import {
	createWorkflowOperationRegistry,
	type WorkflowOperationRegistry,
	WorkflowStore,
	type WorkflowTemplateRepository,
} from './workflowService/index.js';
// --- automations (home-sidebar-and-automations, task 4.4) ---
import {
	type AutomationOperationRegistry,
	createAutomationOperationRegistry,
	unavailableAutomationRunController,
} from './automationService/protocol.js';
import {
	type AutomationMcpOperations,
	createAutomationMcpOperations,
} from './automationService/mcp.js';
import {
	DEFAULT_MCP_PERMISSIONS,
	McpApprovalService,
	mcpPermissionsFromSettings,
} from './mcpApprovals/index.js';
import {
	type AppWindowAttachment,
	AppWindowService,
	type AppWindowView,
} from './appWindows/index.js';
import {
	OPEN_FILE_NOT_FOUND,
	OpenFileRefusal,
	type OpenFileTarget,
	resolveOpenFile,
	WorkspaceViewError,
	type WorkspaceViewTarget,
	WorkspaceViewRelay,
} from './workspaceView/index.js';
import {
	type ConnectedServerBackend,
	ConnectedServerRegistry,
	type ConnectedServerVault,
} from './connectedServers/index.js';
import {
	commandPasteInput,
	SUBMIT_INPUT,
	TYPE_CHUNK_CHARS,
	terminalInputKey,
	writeSeparatedInput,
} from './terminalService/commandSubmission.js';
import type { AutomationRepository } from './automationService/repository.js';
import type { AutomationRunLog } from './automationService/runLog.js';
import type { AutomationRunController } from './automationService/types.js';
// --- automations: executor and audit (tasks 7.1-7.5) ---
import {
	AutomationAuditLog,
	type AutomationAuditEntry,
} from './automationService/audit.js';
import { AutomationExecutor } from './automationService/executor.js';
// --- end automations: executor and audit ---
// --- automations: scheduler and triggers (tasks 6.1-6.4) ---
import { localTimeZone } from '@terminay/cron';
import { EventFanout, ScheduleEngine } from './scheduleEngine/index.js';
import { AutomationScheduler } from './automationService/scheduler.js';
import { AutomationTriggers } from './automationService/triggers.js';
import type { RemoteConnectionAdmission } from './remote/transport.js';
import {
	createWorkspaceChangeEventProjector,
	projectLifecycleEventProjector,
} from './workspaceProtocol.js';
// --- end automations ---
import {
	createMacroOperationRegistry,
	type MacroOperationRegistry,
} from './macroService/protocol.js';
import type {
	MacroExecutionEnvironment,
	MacroTarget,
} from './macroService/types.js';
import type { RecordingAdapter } from './recordingService/adapter.js';
import { recordingLifecycleForExitReason } from './recordingService/lifecycle.js';
import { startHostTerminalRecording } from './recordingService/policy.js';
import { bindWorkspaceRecordings } from './recordingService/workspace.js';
import type {
	RecordingInputSettings,
	SensitiveInputPolicy,
} from './recordingService/types.js';
import {
	createSettingsOperationRegistry,
	type SettingsOperationRegistry,
} from './settings/protocol.js';
import type { ServerSettingsRepository } from './settings/repository.js';
import type { SettingsObject } from './settings/types.js';
import {
	createShellProfileOperationRegistry,
	type ShellProfileCatalogueService,
	type ShellStartupMode,
} from './shellProfiles/index.js';
import { TerminalServiceAdapter } from './terminalService/adapter.js';
import { TerminalServiceError } from './terminalService/errors.js';
import { TerminalInputSourceAdapter } from './terminalService/inputSources.js';
import {
	type TerminalCommandDefaultConflict,
	TerminalCommandDefaultRegistry,
} from './terminalService/commandDefaults.js';
import {
	TERMINAL_LAUNCHER_EVENTS,
	TerminalLauncherRegistry,
} from './terminalService/launchers.js';
import { ShellIntegration } from './terminalService/shellIntegration.js';
import {
	type ShellProfileLaunchAuthority,
	type TerminalLaunchPathAuthority,
	TerminalLaunchResolver,
} from './terminalService/launchResolver.js';
import { TerminalPresentationCheckpointAuthority } from './terminalService/presentationCheckpoint.js';
import {
	createTerminalOperationRegistry,
	type TerminalOperationRegistry,
} from './terminalService/protocol.js';
import { TerminalService } from './terminalService/service.js';
import type {
	TerminalIdentity,
	TerminalSessionLifecycle,
} from './terminalService/types.js';
import {
	type PtyFactory,
	TERMINAL_CLOSE_OBSERVATION_TIMEOUT_MS,
	type TerminalServiceOptions,
} from './terminalService/types.js';
import type {
	CommandHandler,
	OperationPolicy,
	OperationRegistries,
	OrderedEventJournalLike,
	QueryHandler,
	ServerConnectionLike,
	ServerCoreOptions,
} from './types.js';
import type { SessionHolderPtyFactory } from './sessionHolder/factory.js';
import { isHolderSessionId } from './sessionHolder/paths.js';
import { reattachHeldSessions } from './sessionHolder/reattach.js';
import { backgroundTerminalLimitMs } from './settings/backgroundTerminals.js';
import {
	bindTerminalTitles,
	createTerminalTitleOperationRegistry,
	TerminalTitleService,
	terminalTitleEventProjector,
} from './terminalTitles.js';
import {
	isAutomationSpace,
	nextDefaultTerminalTitle,
	untrackedTerminalSessionIds,
	WorkspaceStore,
} from './workspace.js';
import { RootFolderBrowser } from './rootFolderBrowser.js';
import { refuseRootlessProjectOperations } from './rootlessProjects.js';
import { refuseTerminalPathGrants } from './pathGrantGuard.js';
import {
	restoreWorkspaceOnStartup,
	type WorkspaceStartupRestoreOptions,
} from './workspaceStartup.js';
import {
	createAutomationSpaceEventProjector,
	createAutomationSpaceVisibility,
	withholdAutomationSpaceOperations,
} from './automationSpaceVisibility.js';
import {
	automationSpaceRetainsExitedSession,
	automationSpaceSessionGuard,
	createWorkspaceOperationRegistry,
	type WorkspaceOperationRegistryOptions,
} from './workspaceProtocol.js';

/**
 * Internal lifecycle evidence emitted by a host PTY adapter when foreground
 * process observation is available. It deliberately remains outside the
 * terminal protocol: it is input to server-owned agent reconciliation, not
 * terminal output or client-visible state.
 */
export interface TerminalForegroundProcessLifecycle {
	readonly foregroundProcessChanged?: (
		identity: import('./terminalService/types.js').TerminalIdentity,
		event: Readonly<{
			processName: string;
			shellForeground: boolean;
			observation?: 'available' | 'limited';
		}>,
	) => void;
}

export type ComposedTerminalSessionLifecycle = TerminalSessionLifecycle &
	TerminalForegroundProcessLifecycle;

/** All dispatch tables are present so a transport adapter can pass this
 * registry directly to ServerCore without filling in optional fields. */
export interface CompleteServerCoreOperationRegistry {
	readonly queries: ReadonlyMap<string, QueryHandler>;
	readonly commands: ReadonlyMap<string, CommandHandler>;
	readonly policies: ReadonlyMap<string, OperationPolicy>;
}

/**
 * Host-neutral inputs for composing one server authority.
 *
 * The PTY implementation is deliberately injected. An embedded Desktop host
 * can adapt node-pty (or a test double) without making this package aware of
 * Electron, windows, renderers, or MessagePort. `operations` is the extension
 * point for other server-owned services; terminal operations are always added
 * by this factory.
 */
export interface ServerCoreCompositionOptions
	extends Omit<
		ServerCoreOptions,
		| 'queries'
		| 'commands'
		| 'policies'
		| 'eventJournal'
		| 'onConnectionOpened'
		| 'onConnectionClosed'
	> {
	/** Existing service for hosts that have already composed the PTY factory. */
	readonly terminalService?: TerminalService;
	/** Used to create the server-owned service when `terminalService` is absent. */
	readonly ptyFactory?: PtyFactory;
	/**
	 * A PTY factory whose processes live in a detached session holder
	 * (ADR-0035). Supplying it instead of `ptyFactory` is what makes terminals
	 * survive this server: start-up reattaches to held sessions and keeps their
	 * panels, and shutdown lets go of sessions instead of ending them.
	 */
	readonly sessionHolder?: SessionHolderPtyFactory;
	/** Additional TerminalService limits/hooks, excluding its identity/factory. */
	readonly terminalOptions?: Omit<
		TerminalServiceOptions,
		'serverId' | 'ptyFactory'
	>;
	/** Server-owned shell catalogue used to build the canonical launch resolver. */
	readonly terminalProfiles?: ShellProfileLaunchAuthority;
	/** Concrete server profile authority. When supplied its privileged
	 * catalogue/mutation operations are composed alongside terminal launch. */
	readonly shellProfiles?: ShellProfileCatalogueService;
	readonly terminalLaunchPathAuthority?: TerminalLaunchPathAuthority;
	readonly terminalLaunchEnvironment?: Readonly<
		Record<string, string | undefined>
	>;
	/** Host-owned, per-session launch environment reserved for ephemeral
	 * authority material such as local control capabilities. */
	readonly terminalLaunchEnvironmentFor?: import('./terminalService/launchResolver.js').TerminalLaunchResolverOptions['environmentFor'];
	readonly terminalEnvironmentCaseInsensitive?: boolean;
	readonly terminalSystemDefaultStartupMode?: ShellStartupMode;
	/** @internal Explicit escape hatch for low-level composition tests only. */
	readonly allowUnresolvedTestSessions?: boolean;
	/** @internal How long a running terminal may go without a panel before it
	 * is given one. Tests shorten it. */
	readonly liveTerminalPanelGraceMs?: number;
	/** Optional adapters supplied by a host; defaults are server-owned. */
	readonly terminalAttachments?: TerminalServiceAdapter;
	readonly terminalInputSources?: TerminalInputSourceAdapter;
	/** Bounded canonical emulator used for fresh terminal presentation recovery.
	 * Hosts that inject a TerminalService supply the same authority to the
	 * service and this composition; normal compositions create one here. */
	readonly presentationCheckpoints?: TerminalPresentationCheckpointAuthority;
	/** Optional canonical workspace authority. When supplied, workspace
	 * queries and authenticated project.move commands are composed into the
	 * same server dispatcher as terminal operations. */
	readonly workspace?: WorkspaceStore;
	/** The title service a host built itself, when it reads displayed titles
	 * outside the composition. Without one the composition builds its own. */
	readonly terminalTitles?: TerminalTitleService;
	readonly workspaceOperations?: WorkspaceOperationRegistryOptions;
	/** Optional canonical terminal activity authority exposed through the same
	 * authenticated protocol and ordered event journal as terminal streams. */
	readonly activity?: TerminalActivityService;
	/** The notification manager a host built itself, when it needs its own
	 * clock. Without one the composition builds its own alongside activity. */
	readonly notifications?: NotificationManager;
	/** Web Push to paired devices (ADR-0060). The host supplies where
	 * enrolments are kept and which hosted push service to post to; the
	 * destination is never taken from a client. Needs `activity`. */
	readonly push?: {
		readonly enrolments: PushEnrolmentStore;
		readonly origin: string | (() => string | undefined);
		readonly transport?: PushTransport;
		/** The sender's clock, for a host that runs notifications on its own
		 * (as `notifications` does). The wall clock by default. */
		readonly now?: () => number;
		readonly setTimeout?: (
			handler: () => void,
			milliseconds: number,
		) => unknown;
		readonly clearTimeout?: (handle: unknown) => void;
	};
	/** The server's own upgrade (ADR-0062). A standalone host supplies the
	 * service built around its release's upgrader. Without one the composition
	 * builds a service that checks nothing and offers nothing, which is what
	 * the embedded Local server and a server run from a checkout report. */
	readonly serverUpgrade?: ServerUpgradeService;
	/** Optional server-owned provider-journal and agent status authority. It shares
	 * the terminal lifecycle with activity; it is never a renderer service. */
	readonly agents?: AgentStatusService;
	/** Optional extension session sources: the supervisor that starts them,
	 * the bridge that reduces their snapshots, and the project scope that
	 * places each session. Generic terminal activity remains the fallback. */
	readonly agentSessions?: AgentSessionComposition;
	/** Other server-owned operation handlers to merge with terminal handlers. */
	readonly operations?: OperationRegistries;
	/** Optional selected-server extension manager. Fixed operations are merged
	 * into every transport and changes use the canonical ordered event stream. */
	readonly extensions?: Omit<ExtensionOperationOptions, 'onChanged'>;
	/** Optional server-owned macro repository, runner, and exact PTY/vault environment. */
	readonly macros?: {
		readonly repository: MacroRepository;
		readonly runner?: MacroRunner;
		readonly environmentFor: (
			request: import('./types.js').CommandRequest,
			target: MacroTarget,
		) => MacroExecutionEnvironment;
	};
	/** Optional workflow templates and the per-session workflow files
	 * (ADR-0097). Without `directory` workflows are kept in memory only. */
	readonly workflows?: {
		readonly templates: WorkflowTemplateRepository;
		readonly directory?: string;
	};
	/** Optional server-owned automation definitions and run log. Without a
	 * `controller`, "run now" is refused until an executor is composed. */
	readonly automations?: {
		readonly repository: AutomationRepository;
		readonly runLog: AutomationRunLog;
		readonly controller?: AutomationRunController;
		/** Durable sink for the metadata-only automation audit trail. */
		readonly auditSink?: (entry: AutomationAuditEntry) => void;
	};
	/** Optional server-owned AI authority exposed identically by embedded,
	 * local HTTP, and framed transports. */
	readonly ai?: AiService;
	/** Optional server-owned Git protocol authority. */
	readonly git?: ServerGitAdapter;
	/** Optional pull requests and issues from extension forge sources (ADR-0106). */
	readonly forge?: ServerForgeAdapter;
	/** The stream Git in Terminay's terminals reports its commands to. A host
	 * that supplies one has every terminal it launches carry Git's Trace2
	 * variables (ADR-0069). */
	readonly gitCommands?: Pick<
		import('./worktreeCapture.js').GitCommandStream,
		'environmentFor' | 'release' | 'adopt'
	>;
	/** Resolves a folder of a project to the root its operations run in. A host
	 * that supplies one lets a terminal created in a linked folder start in that
	 * folder's worktree (ADR-0050). */
	readonly folderRoots?: Pick<
		import('./folderRoots.js').FolderRootResolver,
		'resolve'
	>;
	/**
	 * The server's terminal-path read grants (ADR-0160). A host that supplies
	 * one, and passes the same registry to its file content and catalog
	 * adapters, serves `terminal-open-path.v1`.
	 */
	readonly terminalPathGrants?: import('./terminalService/pathGrants.js').TerminalPathGrantRegistry;
	/** Optional server-owned recording protocol authority. */
	readonly recordings?: RecordingAdapter;
	/** Optional durable server settings authority. No settings capability is
	 * registered when a host has not supplied a concrete repository. */
	readonly settings?: ServerSettingsRepository;
	/** Keep connection timing samples (`connection.metrics.v1`) while the
	 * Record connection timings setting is on. `file` is where they live;
	 * absent, they are kept in memory only. */
	readonly connectionMetrics?: { readonly file?: string };
	/** Where this server's diagnostics are written while its Record diagnostics
	 * setting is on (ADR-0224). Absent, or with no settings, the server offers
	 * no diagnostics. */
	readonly diagnostics?:
		| { readonly directory: string }
		| { readonly sink: ServerDiagnosticsSink };
	/** Host stats sampling; tests pass one with a fake reader and timer. */
	readonly hostStats?: HostStatsService;
	/**
	 * The terminal launchers this server offers (ADR-0073). Clients list them
	 * with `terminal.launchers`, hear `terminal.launchers.changed`, and name
	 * one in `terminal.create`. Without it, a server with extensions composes
	 * its own from the extensions' contributions.
	 */
	readonly terminalLaunchers?: TerminalLauncherRegistry;
	/**
	 * The server's private directory for shell integration files (ADR-0082),
	 * e.g. `<data root>/shell-integration`. Absent, no terminal is integrated.
	 */
	readonly shellIntegrationDirectory?: string;
	/**
	 * Hears each change to the commands two or more extensions claimed a
	 * terminal command default for (ADR-0081); none of those applies.
	 */
	readonly onTerminalCommandDefaultConflicts?: (
		conflicts: readonly TerminalCommandDefaultConflict[],
	) => void;
	/**
	 * Compose server-owned agent chats. The host supplies the chat providers
	 * its extensions registered, where each session's working directory goes,
	 * and, when it serves the MCP control socket, how a chat's capability is
	 * minted and revoked (ADR-0068). Without `mcp`, only chats with no MCP
	 * reach can be created.
	 */
	readonly agentChat?: {
		readonly providers: AgentChatProviderBridge;
		readonly workRoot: string;
		readonly mcp?: Omit<AgentChatMcpBridge, 'cancelPendingApprovals'>;
		readonly projectExists?: (projectId: string) => boolean;
		readonly onDiagnostic?: (diagnostic: AgentChatDiagnostic) => void;
	};
	/** The clock schedules fire by. The wall clock by default. */
	readonly scheduleClock?: NonNullable<
		ConstructorParameters<typeof ScheduleEngine>[0]
	>['clock'];
	/** A host supplies the bot runtime and its engine/vault/helper seams. */
	readonly bots?: BotService;
	/** The server desktop, composed by standalone servers and never by an
	 * embedded one. Its capability is advertised exactly when it is here. */
	readonly serverDesktop?: ServerDesktopService;
	/** Configure server-owned app windows (ADR-0037, ADR-0108). App windows are
	 * always composed; the MCP permission policy's Window Messages group gates
	 * what a view types into its terminal. */
	readonly appWindows?: {
		/** The display title of a terminal, for an approval prompt. */
		readonly terminalTitle?: (terminalSessionId: string) => string | undefined;
		/** Where window message attachments are written. Defaults to `terminay-attachments` under the per-account scratch root. */
		readonly attachmentDirectory?: string;
		/**
		 * Where window records are written, so a window outlives a server restart
		 * with its terminal session (ADR-0076). Without it windows end with the server.
		 */
		readonly storeDirectory?: string;
		/** A window record that could not be written, removed, or read back. */
		readonly onStoreError?: (
			error: unknown,
			windowId: string | undefined,
		) => void;
	};
	/** Compose the registry of user-connected MCP servers (ADR-0037). The host
	 * that serves MCP supplies where the list is kept and the vault that holds
	 * its credentials. */
	readonly connectedServers?: {
		readonly backend: ConnectedServerBackend;
		readonly vault: ConnectedServerVault;
	};
	/** Optional project-scoped filesystem watch and folder-size authority. */
	readonly fileObservations?: ServerFileObservationAdapter;
	/**
	 * Optional server-owned language intelligence.
	 *
	 * Present only when this server both owns project files and runs extensions:
	 * a language session is a child of an extension on the server that owns the
	 * project, and nowhere else.
	 */
	readonly language?: {
		readonly extensions: LanguageExtensionBridge;
		readonly projects: LanguageAdapterOptions['projects'];
		/** Canonical absolute project root; defaults to the project resolver. */
		readonly projectRoot?: (projectId: string) => Promise<string>;
		readonly maxSessions?: number;
		readonly idleMs?: number;
		readonly diagnosticsDebounceMs?: number;
		/** Disk changes fed into open sessions. */
		readonly watch?: {
			observe(
				listener: (event: {
					readonly projectId: string;
					readonly folderId?: string;
					readonly resource: string;
					readonly kind: string;
				}) => void,
			): () => void;
		};
	};
	/** Host-neutral startup/cleanup for optional authorities that require
	 * asynchronous binding before any transport listener becomes ready. */
	readonly serviceLifecycle?: {
		readonly start?: () => void | Promise<void>;
		readonly stop?: () => void | Promise<void>;
	};
	/**
	 * Startup restore for the workspace's terminals.
	 *
	 * The policy is server-owned and lives in `workspaceStartup.ts`; only the act
	 * of creating a session differs by host, so a host supplies that and nothing
	 * else. Omitted only by focused tests that inject no durable workspace.
	 */
	readonly workspaceStartup?: Pick<
		WorkspaceStartupRestoreOptions,
		'createTerminal' | 'firstRun'
	> & {
		/**
		 * Host work that must happen before the restore reads the workspace —
		 * rebuilding process-local project bindings, for instance. Returns the
		 * projects whose roots could not be bound, which therefore get no
		 * replacement terminal.
		 */
		readonly prepare?: () => Promise<ReadonlySet<string>> | ReadonlySet<string>;
	};
	/** Shared ordered journal used by terminal events and ServerConnection. */
	readonly eventJournal?: OrderedEventJournalLike;
	/** Host observer invoked after terminal connection cleanup is performed. */
	readonly onConnectionClosed?: (
		connectionId: string,
		clientId: string,
	) => void;
}

export interface AgentSessionComposition {
	readonly supervisor: SessionSourceSupervisor;
	readonly bridge: SessionSourceBridge;
	readonly scope: ProjectAgentScope;
}

/**
 * The complete server-side surface needed by a transport adapter.
 *
 * A future Electron MessagePort adapter only needs `core.accept(transport)`;
 * it does not need to know how PTYs, attachments, journals, or operation
 * maps were composed. `coreOptions` and `operations` are exposed for hosts
 * that need to pass the canonical registry to another transport-neutral
 * endpoint such as the local UI server.
 */
export interface ServerCoreComposition {
	readonly core: ServerCore;
	readonly coreOptions: ServerCoreOptions;
	readonly operations: CompleteServerCoreOperationRegistry;
	readonly eventJournal: OrderedEventJournalLike;
	readonly terminal: TerminalService;
	readonly terminalInputSources: TerminalInputSourceAdapter;
	readonly terminalLaunchResolver?: TerminalLaunchResolver;
	readonly workspace?: WorkspaceStore;
	readonly activity?: TerminalActivityService;
	readonly agents?: AgentStatusService;
	readonly agentSessions?: AgentSessionComposition;
	/** OSC 7501 program status records for session sources; present with
	 * activity. */
	readonly terminalProgramStatus?: TerminalProgramStatusRelay;
	readonly activityOperations?: ActivityOperationRegistry;
	/** The server's notifications (ADR-0061); present with activity. */
	readonly notifications?: NotificationManager;
	/** Push to paired devices, when composed. A host ends a device's enrolment
	 * through it when that device's trust ends. */
	readonly push?: PushSender;
	/** Whether a newer release exists, and the upgrade a device may ask for. */
	readonly serverUpgrade: ServerUpgradeService;
	/** Live host figures, sampled only while a connection watches. */
	readonly hostStats: HostStatsService;
	/** What a paired device may read before it opens this server (ADR-0236). */
	readonly serverSummary: ServerSummaryService;
	readonly agentOperations?: AgentOperationRegistry;
	/** What each terminal displays (ADR-0058); present with a workspace. */
	readonly terminalTitles?: TerminalTitleService;
	readonly terminalOperations: TerminalOperationRegistry;
	readonly macroOperations?: MacroOperationRegistry;
	readonly workflowOperations?: WorkflowOperationRegistry;
	/** The workflows of terminal sessions, when composed. */
	readonly workflowStore?: WorkflowStore;
	readonly automationOperations?: AutomationOperationRegistry;
	/** MCP's route to automations, behind the MCP permission gate. */
	readonly automationMcp?: AutomationMcpOperations;
	/** Pending MCP approvals and session grants. Every server composes them
	 * (ADR-0108). */
	readonly mcpApprovals: McpApprovalService;
	/** Server-owned agent chats, when composed. */
	readonly agentChat?: AgentChatService;
	/** The bot service, when the host composed one. */
	readonly bots?: BotService;
	/** Pixel, composed with agent chats. */
	readonly pixel?: PixelService;
	/** Connection timing samples, when composed. */
	readonly connectionMetrics?: ConnectionMetricsService;
	/** Server-owned app windows. Every server composes them (ADR-0108). */
	readonly appWindows: AppWindowService;
	/**
	 * The relay to the client an MCP caller is talking from (ADR-0070), and
	 * how that client is found: the calling terminal's presentation-lease
	 * holder, or the connection that sent a chat's latest message.
	 */
	readonly workspaceView: {
		readonly relay: WorkspaceViewRelay;
		readonly targetFor: (caller: {
			readonly terminalSessionId: string;
			readonly projectId: string;
			readonly chatId?: string;
			readonly botId?: string;
		}) => WorkspaceViewTarget | undefined;
		/**
		 * How `open_file` opens a path on a window (ADR-0212): checked on this
		 * server, and read through a grant held by that window when it is
		 * outside the project's root. Throws `OpenFileRefusal`.
		 */
		readonly openFile: (request: {
			readonly projectId: string;
			readonly path: string;
			readonly target: WorkspaceViewTarget;
			readonly sessionId: string;
		}) => Promise<OpenFileTarget & { readonly target: WorkspaceViewTarget }>;
	};
	/** The server desktop, when this server offers one (a standalone server). */
	readonly serverDesktop?: ServerDesktopService;
	/** The user's connected MCP servers, when composed. */
	readonly connectedServers?: ConnectedServerRegistry;
	/** The composed run executor, when no host `controller` was supplied. */
	readonly automationExecutor?: AutomationExecutor;
	/** Audit trail of automation definition changes and runs. */
	readonly automationAudit?: AutomationAuditLog;
	/** The schedule trigger: one timer armed to the earliest due time. */
	readonly automationScheduler?: AutomationScheduler;
	/** Shared scheduling and event observation for server-owned consumers. */
	readonly scheduleEngine: ScheduleEngine;
	readonly eventFanout: EventFanout;
	/** Event triggers. The executor registers each run terminal here with
	 * `markRunTerminal` so a run never triggers on itself. */
	readonly automationTriggers?: AutomationTriggers;
	/** Host hook, the counterpart of connection close: call once per admitted
	 * remote device connection. Drives the Remote device connected trigger. */
	readonly onConnectionAdmitted: (admission: RemoteConnectionAdmission) => void;
	readonly settingsOperations?: SettingsOperationRegistry;
	/** The notifications' own operations, so a server-internal caller such as
	 * MCP dismisses one exactly as a user's dismissal does. */
	readonly notificationOperations?: NotificationOperationRegistry;
	readonly shellProfileOperations?: ReturnType<
		typeof createShellProfileOperationRegistry
	>;
	readonly workspaceOperations?: import('./workspaceProtocol.js').WorkspaceOperationRegistry;
	readonly languageSessions?: LanguageSessionManager;
	/** Start host-facing services that must be live before a terminal is
	 * created. The composition, not ServerRuntime, owns these instances. */
	readonly start: () => Promise<void>;
	readonly shutdown: () => Promise<void>;
	/**
	 * End every terminal session and remove their panels, leaving no session
	 * holder running. This is the explicit "end my terminals" a host offers
	 * before it shuts the composition down; shutdown alone keeps held sessions.
	 */
	readonly endAllTerminalSessions: () => Promise<void>;
}

/**
 * Compose the server-owned terminal authority and the canonical ServerCore.
 *
 * Operation-name collisions are rejected instead of silently choosing one
 * handler. That keeps a Desktop host from accidentally shadowing a privileged
 * terminal operation while it incrementally adds the remaining services.
 */
export function createServerCoreComposition(
	options: ServerCoreCompositionOptions,
): ServerCoreComposition {
	const presentationCheckpoints =
		options.presentationCheckpoints ??
		options.terminalOptions?.presentationCheckpoints ??
		(options.terminalService === undefined
			? new TerminalPresentationCheckpointAuthority()
			: undefined);
	const terminal = composeTerminal({
		...options,
		...(presentationCheckpoints === undefined ||
		options.terminalService !== undefined
			? {}
			: {
					terminalOptions: {
						...options.terminalOptions,
						presentationCheckpoints,
					},
				}),
	});
	const terminalInputSources =
		options.terminalInputSources ?? new TerminalInputSourceAdapter(terminal);
	if (terminal.serverId !== options.serverId) {
		throw new TypeError(
			'terminal service server id does not match server core identity',
		);
	}

	const eventJournal = options.eventJournal ?? new OrderedEventJournal();
	// Programs name their terminals (ADR-0058). The title a terminal displays
	// is live state held here; the setting is read on every title, so turning
	// it off needs no restart.
	const terminalTitles =
		options.workspace === undefined
			? undefined
			: (options.terminalTitles ??
				new TerminalTitleService({
					workspace: options.workspace,
					enabled: () =>
						options.settings?.settings.programSetTabTitles !== false,
				}));
	const terminalTitleOperations =
		terminalTitles === undefined
			? undefined
			: createTerminalTitleOperationRegistry({
					service: terminalTitles,
					eventJournal,
				});
	const unbindTerminalTitles =
		terminalTitles === undefined || options.activity === undefined
			? undefined
			: bindTerminalTitles(options.activity, terminalTitles);
	const unsubscribeTerminalTitleSetting =
		terminalTitles === undefined
			? undefined
			: options.settings?.onChange(() => terminalTitles.reconcile());
	// What a program reports about itself over OSC 7501 reaches session
	// sources, and nothing else of a terminal's output does.
	const terminalProgramStatus =
		options.activity === undefined
			? undefined
			: new TerminalProgramStatusRelay();
	const unbindTerminalProgramStatus =
		terminalProgramStatus === undefined || options.activity === undefined
			? undefined
			: bindTerminalProgramStatus(
					terminal,
					options.activity,
					terminalProgramStatus,
				);
	if (terminalProgramStatus !== undefined)
		options.agentSessions?.supervisor.bindTerminalProgramStatus(
			terminalProgramStatus,
		);
	if (
		options.terminalProfiles !== undefined &&
		options.workspace === undefined
	) {
		throw new TypeError(
			'workspace is required for canonical terminal launch resolution',
		);
	}
	// Terminal command defaults (ADR-0081) come from the extensions this server
	// runs, gated by the same harness switches as agent status.
	const terminalCommandDefaults =
		options.extensions?.hosts === undefined
			? undefined
			: new TerminalCommandDefaultRegistry({
					...(options.agentSessions === undefined
						? {}
						: {
								harnessSwitches:
									options.agentSessions.supervisor.harnessSwitches(),
							}),
					...(options.onTerminalCommandDefaultConflicts === undefined
						? {}
						: { onConflicts: options.onTerminalCommandDefaultConflicts }),
				});
	const unfollowCommandDefaultHarnesses =
		terminalCommandDefaults === undefined
			? undefined
			: options.agentSessions?.supervisor.observeHarnessSwitches((switches) =>
					terminalCommandDefaults.setHarnessSwitches(switches),
				);
	if (options.extensions?.hosts !== undefined)
		terminalCommandDefaults?.attach(options.extensions.hosts);
	const shellIntegration =
		options.shellIntegrationDirectory === undefined
			? undefined
			: new ShellIntegration({
					directory: options.shellIntegrationDirectory,
					enabled: () => options.settings?.settings.shellIntegration !== false,
					commandDefaults: () => terminalCommandDefaults?.current() ?? [],
				});
	const terminalLaunchResolver =
		options.terminalProfiles === undefined || options.workspace === undefined
			? undefined
			: new TerminalLaunchResolver({
					...(shellIntegration === undefined ? {} : { shellIntegration }),
					...(options.serverDesktop === undefined
						? {}
						: {
								baselineEnvironment: () =>
									options.serverDesktop?.displayEnvironment(),
							}),
					serverId: options.serverId,
					profiles: options.terminalProfiles,
					workspaceSnapshot: () =>
						options.workspace?.state as import('./workspace.js').WorkspaceState,
					observeTerminalCwd: async (sessionId) => {
						const session = terminal.getSession(sessionId);
						return session === undefined
							? null
							: (await terminal.currentCwd(session)).cwd;
					},
					...(options.folderRoots === undefined
						? {}
						: {
								folderWorktreeRoot: async (projectId, folderId) => {
									const resolved = await options.folderRoots?.resolve(
										projectId,
										folderId,
									);
									return resolved?.worktree === true ? resolved.root : null;
								},
							}),
					...(options.terminalLaunchPathAuthority === undefined
						? {}
						: { pathAuthority: options.terminalLaunchPathAuthority }),
					...(options.terminalLaunchEnvironment === undefined
						? {}
						: { defaultEnvironment: options.terminalLaunchEnvironment }),
					...(options.terminalLaunchEnvironmentFor === undefined &&
					options.gitCommands === undefined
						? {}
						: {
								// Git's own tracing variables are added last, and only when
								// the terminal's environment does not already name a target
								// of the user's (ADR-0069).
								environmentFor: (intent, placement) => ({
									...options.terminalLaunchEnvironmentFor?.(intent, placement),
									...options.gitCommands?.environmentFor(
										intent.identity.sessionId,
										options.terminalLaunchEnvironment ?? process.env,
									),
								}),
							}),
					...(options.terminalEnvironmentCaseInsensitive === undefined
						? {}
						: {
								environmentCaseInsensitive:
									options.terminalEnvironmentCaseInsensitive,
							}),
					...(options.terminalSystemDefaultStartupMode === undefined
						? {}
						: {
								systemDefaultStartupMode:
									options.terminalSystemDefaultStartupMode,
							}),
				});
	if (
		terminalLaunchResolver === undefined &&
		options.allowUnresolvedTestSessions !== true
	) {
		throw new TypeError(
			'terminalProfiles and workspace are required for production terminal composition',
		);
	}
	/** Which folder a terminal that is being spawned belongs in. */
	const sessionFolders = new Map<string, string>();
	/** The default name a terminal that is being spawned starts with, when it
	 * has one: a program title outranks it, where a named title would not. */
	const sessionTitles = new Map<string, string>();
	// Terminal launchers (ADR-0073) come from the extensions this server runs,
	// gated by the same harness switches as agent status.
	const ownsTerminalLaunchers =
		options.terminalLaunchers === undefined &&
		options.extensions?.hosts !== undefined;
	const terminalLaunchers =
		options.terminalLaunchers ??
		(options.extensions?.hosts === undefined
			? undefined
			: new TerminalLauncherRegistry({
					builtInExtensionIds: OFFICIAL_EXTENSION_CATALOGUE.map(
						(record) => record.extensionId,
					),
					...(options.agentSessions === undefined
						? {}
						: {
								harnessSwitches:
									options.agentSessions.supervisor.harnessSwitches(),
							}),
				}));
	const unobserveTerminalLaunchers = terminalLaunchers?.observe(() => {
		eventJournal.publishTransient(TERMINAL_LAUNCHER_EVENTS.changed, {});
	});
	const unfollowLauncherHarnesses =
		terminalLaunchers === undefined
			? undefined
			: options.agentSessions?.supervisor.observeHarnessSwitches((switches) =>
					terminalLaunchers.setHarnessSwitches(switches),
				);
	if (ownsTerminalLaunchers && options.extensions?.hosts !== undefined)
		terminalLaunchers?.attach(options.extensions.hosts);
	const unsubscribeGitEvents =
		typeof options.git?.subscribeEvents === 'function'
			? options.git.subscribeEvents((event) => {
					eventJournal.append(event.type, event as unknown as JsonValue);
				})
			: undefined;
	const unsubscribeForgeEvents = options.forge?.subscribeEvents((event) => {
		eventJournal.append(event.type, event as unknown as JsonValue);
	});
	const workspaceOperations =
		options.workspace === undefined
			? undefined
			: createWorkspaceOperationRegistry(options.workspace, {
					defaultProjectRoot: (
						options.terminalLaunchPathAuthority ??
						nodeTerminalLaunchPathAuthority
					).homeDirectory,
					// Starting a project and choosing its root read this server's
					// folders, from the same verified home terminals start in.
					rootFolders: new RootFolderBrowser({
						homeDirectory: (
							options.terminalLaunchPathAuthority ??
							nodeTerminalLaunchPathAuthority
						).homeDirectory,
					}),
					...options.workspaceOperations,
					projectRootChanged: (projectId) => {
						language?.adapter.clearProjectDiagnostics(projectId);
						void language?.sessions
							.closeProject(projectId, 'project root changed')
							.catch(() => undefined);
						options.workspaceOperations?.projectRootChanged?.(projectId);
					},
					closeTerminalSessions: async (sessionIds) => {
						await Promise.allSettled(
							sessionIds.map((sessionId) => terminal.kill(sessionId)),
						);
						await options.workspaceOperations?.closeTerminalSessions?.(
							sessionIds,
						);
					},
					closeProjectTerminalSessions: async (sessionIds) => {
						await options.workspaceOperations?.closeProjectTerminalSessions?.(
							sessionIds,
						);
					},
					releaseProject: async (projectId) => {
						// Each owner releases independently: one failing must not leave
						// the others running for a project that no longer exists.
						await Promise.allSettled([
							Promise.resolve().then(() =>
								options.terminalPathGrants?.releaseProject(projectId),
							),
							Promise.resolve().then(() =>
								options.git?.releaseProject(projectId),
							),
							Promise.resolve().then(() =>
								options.fileObservations?.closeProject(projectId),
							),
							Promise.resolve().then(() =>
								language?.sessions.closeProject(projectId),
							),
							Promise.resolve().then(() =>
								options.workspaceOperations?.releaseProject?.(projectId),
							),
						]);
					},
					rehomeTerminalSession: (move) => {
						// Each owner follows independently, and none may undo a move
						// the workspace has already committed.
						const retired = {
							serverId: terminal.serverId,
							projectId: move.sourceProjectId,
							sessionId: move.sessionId,
						};
						for (const follow of [
							() => terminalOperations.retireIdentity(retired),
							() =>
								terminal.rehomeSession(move.sessionId, move.targetProjectId),
							() =>
								options.activity?.rehomeSession(
									move.sessionId,
									move.targetProjectId,
								),
							() =>
								options.agents?.rehomeTerminal(
									move.sessionId,
									move.targetProjectId,
								),
							() =>
								appWindows.rehomeSession(move.sessionId, move.targetProjectId),
							// Approvals and session grants made under the old project end
							// with it, whether or not the terminal holds an MCP capability.
							() => mcpApprovals.revokeTerminal(move.sessionId),
							() => options.workspaceOperations?.rehomeTerminalSession?.(move),
						]) {
							try {
								follow();
							} catch {
								// The workspace is the record of where a terminal lives.
							}
						}
					},
					eventJournal,
					...(options.shellProfiles === undefined
						? {}
						: {
								shellProfileExists: (profileId: string) =>
									options.shellProfiles?.isDurableProfile(profileId) ?? false,
							}),
				});
	terminal.onEvent((event) => {
		if (event.type !== 'exit') return;
		// An ended terminal's Git no longer reports; its token is forgotten.
		options.gitCommands?.release(event.sessionId);
		workspaceOperations?.applyHostCommand(
			`terminal-exit:${event.sessionId}`.slice(0, 128),
			{
				type: 'terminal.markExited',
				sessionId: event.sessionId,
				exitCode: event.exitCode,
			},
		);
	});
	const macroOperations =
		options.macros === undefined
			? undefined
			: createMacroOperationRegistry({
					serverId: options.serverId,
					repository: options.macros.repository,
					...(options.macros.runner === undefined
						? {}
						: { runner: options.macros.runner }),
					eventJournal,
					environmentFor: options.macros.environmentFor,
				});
	// --- automations: executor and audit (tasks 7.1-7.5) ---
	// A host-supplied controller wins; otherwise runs execute here, under the
	// automation principal, through the canonical launch resolver (so the MCP
	// launch-environment hook sees every run terminal).
	const automationAudit =
		options.automations === undefined
			? undefined
			: new AutomationAuditLog({
					serverId: options.serverId,
					...(options.automations.auditSink === undefined
						? {}
						: { sink: options.automations.auditSink }),
				});
	const automationExecutor =
		options.automations === undefined ||
		options.automations.controller !== undefined ||
		options.workspace === undefined ||
		workspaceOperations === undefined ||
		terminalLaunchResolver === undefined
			? undefined
			: new AutomationExecutor({
					serverId: options.serverId,
					runLog: options.automations.runLog,
					terminal,
					inputSources: terminalInputSources,
					workspace: options.workspace,
					workspaceOperations,
					...(terminalTitles === undefined
						? {}
						: {
								terminalTitle: (sessionId: string) =>
									terminalTitles.displayedTitleForSession(sessionId),
							}),
					resolveLaunch: (intent) => terminalLaunchResolver.resolve(intent),
					...(options.terminalLaunchPathAuthority === undefined
						? {}
						: {
								homeDirectory:
									options.terminalLaunchPathAuthority.homeDirectory,
							}),
					...(options.macros === undefined || macroOperations === undefined
						? {}
						: {
								macros: {
									repository: options.macros.repository,
									runner: macroOperations.runner,
									environmentFor: options.macros.environmentFor,
								},
							}),
					...(options.recordings === undefined
						? {}
						: { recordings: options.recordings.service }),
					// Bound lazily: the trigger module is composed below.
					runTerminalRegistry: {
						mark: (sessionId) => automationTriggers?.markRunTerminal(sessionId),
						unmark: (sessionId) =>
							automationTriggers?.unmarkRunTerminal(sessionId),
					},
					...(automationAudit === undefined ? {} : { audit: automationAudit }),
				});
	const composedAutomationController: AutomationRunController | undefined =
		options.automations?.controller ?? automationExecutor;
	// --- end automations: executor and audit ---
	// --- automations ---
	// One zone for evaluating schedules and for the previews clients show.
	const automationTimeZone = localTimeZone();
	const automationOperations =
		options.automations === undefined
			? undefined
			: createAutomationOperationRegistry({
					timeZone: automationTimeZone,
					serverId: options.serverId,
					repository: options.automations.repository,
					runLog: options.automations.runLog,
					eventJournal,
					...(composedAutomationController === undefined
						? {}
						: { controller: composedAutomationController }),
					...(automationAudit === undefined
						? {}
						: {
								onAudit: (record) => automationAudit.recordRequest(record),
							}),
				});
	const automationMcp =
		options.automations === undefined
			? undefined
			: createAutomationMcpOperations({
					repository: options.automations.repository,
					runLog: options.automations.runLog,
					controller:
						composedAutomationController ?? unavailableAutomationRunController,
					timeZone: automationTimeZone,
					...(automationAudit === undefined
						? {}
						: {
								onAudit: (record) => automationAudit.recordRequest(record),
							}),
				});
	// --- end automations ---
	// --- MCP permission approvals (ADR-0031) ---
	// Settings may not be loaded yet; `start` applies the stored policy once
	// they are, and until then nothing can reach the MCP endpoint.
	const storedMcpPermissions = () => {
		try {
			return mcpPermissionsFromSettings(options.settings?.settings);
		} catch {
			return DEFAULT_MCP_PERMISSIONS;
		}
	};
	// Every server composes approvals (ADR-0108): no host serves MCP without
	// the user's permission policy.
	const mcpApprovals = new McpApprovalService({
		eventJournal,
		policies: storedMcpPermissions(),
	});
	const removeMcpPolicyObserver =
		options.settings === undefined
			? undefined
			: options.settings.onChange((state) =>
					mcpApprovals.setPolicies(mcpPermissionsFromSettings(state.settings)),
				);
	// --- end MCP permission approvals ---
	// --- agent chats (ADR-0067, ADR-0068) ---
	const agentChat =
		options.agentChat === undefined
			? undefined
			: new AgentChatService({
					providers: options.agentChat.providers,
					workRoot: options.agentChat.workRoot,
					...(options.agentChat.mcp === undefined
						? {}
						: {
								mcp: {
									...options.agentChat.mcp,
									cancelPendingApprovals: (chatId: string) =>
										mcpApprovals?.cancelPending(agentChatCallerKey(chatId)),
								},
							}),
					// Change notices carry only ids: every subscriber receives
					// them, and readers with authority fetch the chat itself.
					onChanged: (change) => {
						eventJournal.publishTransient(
							AGENT_CHAT_EVENTS.changed,
							change as unknown as JsonValue,
						);
					},
					...(options.agentChat.onDiagnostic === undefined
						? {}
						: { onDiagnostic: options.agentChat.onDiagnostic }),
				});
	const unbindAgentChatApprovals =
		agentChat === undefined
			? undefined
			: bindAgentChatApprovals(agentChat, mcpApprovals);
	const agentChatOperations =
		agentChat === undefined
			? undefined
			: createAgentChatOperationHandlers({
					service: agentChat,
					approvals: mcpApprovals,
					...(options.agentChat?.projectExists === undefined
						? {}
						: { projectExists: options.agentChat.projectExists }),
				});
	const storedPixelSettings = () => {
		try {
			return pixelSettingsFrom(options.settings?.settings);
		} catch {
			return pixelSettingsFrom(undefined);
		}
	};
	const pixel =
		agentChat === undefined
			? undefined
			: new PixelService({
					chats: agentChat,
					settings: storedPixelSettings,
					onChanged: (state) => {
						eventJournal.publishTransient(PIXEL_EVENTS.changed, {
							enabled: state.enabled,
							provider: state.provider,
						});
					},
				});
	const connectionMetrics =
		options.connectionMetrics === undefined
			? undefined
			: new ConnectionMetricsService({
					...(options.connectionMetrics.file === undefined
						? {}
						: { file: options.connectionMetrics.file }),
					enabled: () => {
						try {
							return connectionMetricsEnabledFrom(options.settings?.settings);
						} catch {
							return false;
						}
					},
				});
	const removePixelSettingsObserver =
		pixel === undefined || options.settings === undefined
			? undefined
			: options.settings.onChange((state) => {
					void pixel.apply(pixelSettingsFrom(state.settings));
				});
	// --- end agent chats ---
	// --- app windows (ADR-0037) ---
	/** Evaluate Window Messages for one message, with the files it carries. */
	const authorizeWindowMessage = async (
		window: AppWindowView,
		text: string,
		attachments: readonly AppWindowAttachment[],
		signal: AbortSignal,
	): Promise<void> => {
		const outcome = await mcpApprovals.authorize({
			terminalSessionId: window.terminalSessionId,
			projectId: window.projectId,
			operation: 'window_message',
			group: 'windowMessages',
			agent: `The window "${window.title}"`,
			terminalTitle:
				options.appWindows?.terminalTitle?.(window.terminalSessionId) ??
				'this terminal',
			summary:
				attachments.length === 0
					? 'type a message into the terminal and send it'
					: `type a message into the terminal and send it, with ${attachments.length === 1 ? 'a file' : `${attachments.length} files`} saved on this server`,
			details: [
				...(text.length === 0
					? []
					: [{ label: 'Message', value: text, code: true }]),
				...attachments.map((attachment) => ({
					label: 'Attachment',
					value: `${attachment.name} (${formatByteSize(attachment.size)})`,
				})),
			],
			signal,
		});
		if (!outcome.ok) throw protocolError('forbidden', outcome.error.message);
	};
	/** Paste a window's message into its terminal and submit it once. */
	const typeWindowMessage = async (
		window: AppWindowView,
		text: string,
	): Promise<void> => {
		const authorization = {
			serverId: options.serverId,
			projectId: window.projectId,
			sessionId: window.terminalSessionId,
			scope: 'write',
		} as const;
		const bracketed = await terminal.bracketedPasteMode(
			window.terminalSessionId,
			authorization,
		);
		await writeSeparatedInput(
			{
				// Without bracketed paste every line break would submit a line
				// of its own; a window message is submitted once.
				body: commandPasteInput(
					// A tab is a keystroke there too: a plain shell completes on it.
					bracketed
						? text
						: text
								.replace(/\s*\r?\n\s*/g, ' ')
								.replace(/\t/g, ' ')
								.trim(),
					bracketed,
				),
				// Enter on its own, so an agent reads it as a key press.
				keys: [SUBMIT_INPUT],
			},
			async (data) => {
				await terminalInputSources.write({
					identity: {
						serverId: options.serverId,
						projectId: window.projectId,
						sessionId: window.terminalSessionId,
					},
					clientId: 'app-window',
					source: 'window_message',
					data,
					authorization,
				});
			},
			{
				terminal: terminalInputKey(options.serverId, window.terminalSessionId),
			},
		);
	};
	const runningProject = (sessionId: string): string | undefined => {
		const session = terminal.getSession(sessionId);
		return session?.status === 'running' ? session.projectId : undefined;
	};
	const workflowStore =
		options.workflows === undefined
			? undefined
			: new WorkflowStore({
					...(options.workflows.directory === undefined
						? {}
						: { directory: options.workflows.directory }),
					sessionProject: (sessionId) =>
						terminal.getSession(sessionId)?.projectId ??
						options.workspace?.state.terminalSessions[sessionId]?.projectId,
				});
	const workflowOperations =
		options.workflows === undefined || workflowStore === undefined
			? undefined
			: createWorkflowOperationRegistry({
					serverId: options.serverId,
					templates: options.workflows.templates,
					store: workflowStore,
					eventJournal,
					sessionProject: runningProject,
					// The launch or resume text, already one line: typed, never
					// pasted, so an agent such as Claude Code runs its `/goal`
					// rather than treating it as a pasted message. Enter goes
					// on its own after the submit pause (ADR-0097).
					typeText: async (request, target, text) => {
						const authorization = { ...target, scope: 'write' } as const;
						await writeSeparatedInput(
							{ body: text, keys: [SUBMIT_INPUT] },
							async (data) => {
								await terminalInputSources.write({
									identity: {
										serverId: target.serverId,
										projectId: target.projectId,
										sessionId: target.sessionId,
									},
									clientId: request.context.clientId,
									source: 'workflow',
									data,
									authorization,
								});
							},
							{
								terminal: terminalInputKey(target.serverId, target.sessionId),
								typeChunkChars: TYPE_CHUNK_CHARS,
								signal: request.context.signal,
							},
						);
					},
				});
	if (options.bots !== undefined)
		options.bots.workflows =
			options.workflows === undefined || workflowStore === undefined
				? undefined
				: { store: workflowStore, templates: options.workflows.templates };
	// A terminal's workflows are deleted once it has closed and is not running,
	// whichever comes last; while it is still open they only end (ADR-0228).
	const terminalOpen = (sessionId: string): boolean =>
		options.workspace === undefined ||
		options.workspace.state.terminalSessions[sessionId] !== undefined;
	const removeWorkflowExitObserver =
		workflowStore === undefined
			? undefined
			: terminal.onEvent((event) => {
					if (event.type !== 'exit') return;
					if (terminalOpen(event.sessionId))
						workflowStore.endSession(event.sessionId);
					else workflowStore.removeTerminal(event.sessionId);
				});
	const removeWorkflowCloseObserver =
		workflowStore === undefined
			? undefined
			: options.workspace?.subscribe((_event, record) => {
					for (const id of record.removed.terminalSessions ?? [])
						if (terminal.getSession(id)?.status !== 'running')
							workflowStore.removeTerminal(id);
				});
	const appWindowOptions = options.appWindows ?? {};
	const appWindows = new AppWindowService({
		eventJournal,
		// Resolved at request time: the terminal registry is composed below.
		// The lease belongs to one attachment, made on one connection. A
		// second connection that only names the same client is not the
		// controller: a client id is what a client says it is.
		isPresentationHolder: (window, context) => {
			const holder = terminalOperations.presentationHolder({
				projectId: window.projectId,
				sessionId: window.terminalSessionId,
			});
			return (
				holder !== undefined &&
				holder.clientId === context.clientId &&
				(holder.connectionId === undefined ||
					holder.connectionId === context.connectionId)
			);
		},
		presentationHolder: (window) =>
			terminalOperations.presentationHolder({
				projectId: window.projectId,
				sessionId: window.terminalSessionId,
			})?.clientId,
		deliverMessage: async (window, text, signal) => {
			await authorizeWindowMessage(window, text, [], signal);
			// Approval may settle as the terminal moves project: a message the
			// move ended is not typed (ADR-0043).
			if (signal.aborted)
				throw protocolError('forbidden', 'the message was not sent');
			await typeWindowMessage(window, text);
		},
		...(appWindowOptions.storeDirectory === undefined
			? {}
			: {
					store: {
						directory: appWindowOptions.storeDirectory,
						...(appWindowOptions.onStoreError === undefined
							? {}
							: { onError: appWindowOptions.onStoreError }),
					},
				}),
		attachments: {
			authorize: authorizeWindowMessage,
			type: (window, text) => typeWindowMessage(window, text),
			...(appWindowOptions.attachmentDirectory === undefined
				? {}
				: { directory: appWindowOptions.attachmentDirectory }),
		},
	});
	// Every server serves MCP, so every server has agents that may ask a
	// window to change its view (ADR-0108).
	const workspaceViewRelay = new WorkspaceViewRelay({ eventJournal });
	const workspaceView = {
		relay: workspaceViewRelay,
		targetFor: (caller: {
			readonly terminalSessionId: string;
			readonly projectId: string;
			readonly chatId?: string;
			readonly botId?: string;
		}): WorkspaceViewTarget | undefined => {
			if (caller.chatId !== undefined)
				return agentChat?.viewerOf(caller.chatId);
			// A bot acts on the window that last messaged it, or else on the
			// latest window, as an opted-in bot has full Terminay control.
			if (caller.botId !== undefined) {
				const viewer = options.bots?.viewerOf(caller.botId);
				return viewer !== undefined &&
					workspaceViewRelay.connectionFor(viewer) !== undefined
					? viewer
					: workspaceViewRelay.latest();
			}
			const holder = terminalOperations.presentationHolder({
				projectId: caller.projectId,
				sessionId: caller.terminalSessionId,
			});
			return holder === undefined
				? undefined
				: {
						clientId: holder.clientId,
						...(holder.connectionId === undefined
							? {}
							: { connectionId: holder.connectionId }),
					};
		},
		openFile: async (request: {
			readonly projectId: string;
			readonly path: string;
			readonly target: WorkspaceViewTarget;
			readonly sessionId: string;
		}): Promise<OpenFileTarget & { readonly target: WorkspaceViewTarget }> => {
			// One connection for the check, the grant and the open, so a grant
			// never lands on one window while the tab opens on another. A
			// window bound to another project is never handed a grant for this
			// one, and no path is examined for it.
			const connectionId = workspaceViewRelay.connectionFor(request.target);
			if (
				connectionId === undefined ||
				!workspaceViewRelay.admits(connectionId, request.projectId)
			)
				throw new WorkspaceViewError(
					'unavailable',
					'No Terminay view is available to show this. Open the project in Terminay and try again. To show the user something in a Terminay window, use show_window from a terminal.',
				);
			const project = options.workspace?.state.projects[request.projectId];
			if (project === undefined)
				throw new OpenFileRefusal('not_found', OPEN_FILE_NOT_FOUND);
			const target = { clientId: request.target.clientId, connectionId };
			const file = await resolveOpenFile({				projectId: request.projectId,
				path: request.path,
				projectRoot:
					project.rootOrigin === 'none' || !project.root ? null : project.root,
				owner: target,
				ownerCanWrite: workspaceViewRelay.canWrite(connectionId),
				sessionId: request.sessionId,
				...(options.terminalPathGrants === undefined
					? {}
					: { grants: options.terminalPathGrants }),
			});
			return { ...file, target };
		},
	};
	const removeAppWindowExitObserver = terminal.onEvent((event) => {
		if (event.type === 'exit') appWindows.endSession(event.sessionId);
	});
	const connectedServers =
		options.connectedServers === undefined
			? undefined
			: new ConnectedServerRegistry({
					backend: options.connectedServers.backend,
					vault: options.connectedServers.vault,
					eventJournal,
				});
	// --- end app windows ---
	// --- automations: scheduler and triggers (tasks 6.1-6.4) ---
	// Both consume the run controller only through the `automations.controller`
	// injection point, resolved at fire time.
	const automationController = (): AutomationRunController | undefined =>
		composedAutomationController;
	const scheduleEngine = new ScheduleEngine({
		timeZone: automationTimeZone,
		...(options.scheduleClock === undefined
			? {}
			: { clock: options.scheduleClock }),
	});
	const automationScheduler =
		options.automations === undefined
			? undefined
			: new AutomationScheduler({
					engine: scheduleEngine,
					repository: options.automations.repository,
					runLog: options.automations.runLog,
					controller: automationController,
					timeZone: automationTimeZone,
					...(options.scheduleClock === undefined
						? {}
						: { clock: options.scheduleClock }),
				});
	const eventFanout = new EventFanout({
		serverId: options.serverId,
		...(options.agents === undefined ? {} : { agents: options.agents }),
		...(options.activity === undefined ? {} : { activity: options.activity }),
		eventJournal,
		describeTerminal: (sessionId) => {
			const session = terminal.getSession(sessionId);
			const state = options.workspace?.state;
			const projectId =
				session?.projectId ?? state?.terminalSessions[sessionId]?.projectId;
			if (projectId === undefined) return undefined;
			const panel = Object.values(state?.panels ?? {}).find(
				(candidate) =>
					candidate.type === 'terminal' && candidate.sessionId === sessionId,
			);
			const projectTitle = state?.projects[projectId]?.name;
			const title =
				terminalTitles?.displayedTitleForSession(sessionId) ?? panel?.title;
			return {
				projectId,
				...(title === undefined ? {} : { title }),
				...(projectTitle === undefined ? {} : { projectTitle }),
				...(session === undefined
					? {}
					: { sessionCreatedAt: session.createdAt }),
			};
		},
	});
	const automationTriggers =
		options.automations === undefined
			? undefined
			: new AutomationTriggers({
					serverId: options.serverId,
					repository: options.automations.repository,
					runLog: options.automations.runLog,
					controller: automationController,
					fanout: eventFanout,
				});
	const onConnectionAdmitted = (admission: RemoteConnectionAdmission): void => {
		eventFanout.deviceConnected(admission);
	};
	// --- end automations: scheduler and triggers ---
	// Automation terminal space (ADR-0030): withheld from connections without
	// automations.v1 across terminal, activity, and agent surfaces.
	const automationSpace =
		options.workspace === undefined
			? undefined
			: {
					workspace: options.workspace,
					visibility: createAutomationSpaceVisibility(options.workspace, () =>
						terminal.listSessions(),
					),
				};
	const automationRetainsExitedSession =
		automationSpace === undefined
			? undefined
			: automationSpaceRetainsExitedSession(automationSpace.workspace);
	const heldEndedSessionRetained =
		options.sessionHolder === undefined || options.workspace === undefined
			? undefined
			: endedSessionWithOpenPanel(options.workspace);
	const terminalOperations = createTerminalOperationRegistry({
		service: terminal,
		eventJournal,
		beforeSessionSpawn: (launch) => {
			const recorder = options.recordings?.service;
			const state = options.workspace?.state;
			if (recorder === undefined || state === undefined) return undefined;
			const { projectId, sessionId } = launch.identity;
			const project = state.projects[projectId];
			if (isAutomationSpace(project)) return undefined;
			const started = startHostTerminalRecording(recorder, launch, {
				serverId: launch.identity.serverId,
				...(project === undefined ? {} : { project }),
				title: sessionTitles.get(sessionId) ?? nextDefaultTerminalTitle(state, projectId),
			});
			if (!started) return undefined;
			return () => {
				recorder.finalize(sessionId, null, null, 'failed');
			};
		},
		...(options.terminalPathGrants === undefined
			? {}
			: {
					pathGrants: options.terminalPathGrants,
					openPathRoot: async (
						projectId: string,
						folderId: string | undefined,
						signal?: AbortSignal,
					) => {
						const project = options.workspace?.state.projects[projectId];
						if (project === undefined || project.rootOrigin === 'none')
							return null;
						// A folder this server cannot resolve is no folder: the
						// file is then read through a grant, never checked
						// against the project root instead.
						if (folderId !== undefined && options.folderRoots === undefined)
							return null;
						const root =
							folderId === undefined || options.folderRoots === undefined
								? project.root
								: (
										await options.folderRoots.resolve(
											projectId,
											folderId,
											signal,
										)
									).root;
						return root === undefined || root === null || root === ''
							? null
							: await realpath(root).catch(() => null);
					},
				}),
		...(presentationCheckpoints === undefined
			? {}
			: { checkpoints: presentationCheckpoints }),
		...(terminalLaunchResolver === undefined
			? {}
			: { launchResolver: terminalLaunchResolver }),
		...(options.allowUnresolvedTestSessions === true
			? { allowUnresolvedTestSessions: true }
			: {}),
		...(options.maxTerminalUnconfirmedBytes === undefined
			? {}
			: { maxTerminalUnconfirmedBytes: options.maxTerminalUnconfirmedBytes }),
		...(terminalLaunchers === undefined
			? {}
			: { launchers: terminalLaunchers }),
		...(terminalCommandDefaults === undefined
			? {}
			: { commandDefaults: terminalCommandDefaults }),
		// Automation terminal space (ADR-0030): visibility and live-terminal cap.
		...(automationSpace === undefined
			? {}
			: {
					beforeSessionCreate: automationSpaceSessionGuard(
						automationSpace.workspace,
					),
					isProjectHidden: automationSpace.visibility.isProjectHidden,
				}),
		// Which ended sessions may still be read. A kept automation terminal
		// always may. With a session holder, so may any ended session whose
		// panel is still open: its panel shows the output it ended with.
		...(automationSpace === undefined && heldEndedSessionRetained === undefined
			? {}
			: {
					retainsExitedSession: (identity: {
						readonly projectId: string;
						readonly sessionId: string;
					}) =>
						automationRetainsExitedSession?.(identity) === true ||
						heldEndedSessionRetained?.(identity) === true,
				}),
		...(options.workspace === undefined
			? {}
			: {
					placeSession: (sessionId: string, folderId: string | undefined) => {
						if (folderId === undefined) sessionFolders.delete(sessionId);
						else sessionFolders.set(sessionId, folderId);
					},
					nameSession: (sessionId: string, title: string | undefined) => {
						if (title === undefined) sessionTitles.delete(sessionId);
						else sessionTitles.set(sessionId, title);
					},
					onSessionCreated: (
						session: import('./terminalService/types.js').TerminalSessionSnapshot,
					): void => {
						// Read and drop the placement in one step, so the map only ever
						// holds terminals that are being spawned right now.
						const placedFolderId = sessionFolders.get(session.sessionId);
						sessionFolders.delete(session.sessionId);
						const defaultTitle = sessionTitles.get(session.sessionId);
						sessionTitles.delete(session.sessionId);
						const workspace = options.workspace;
						if (workspace === undefined) return;
						let state = workspace.state;
						// A folder deleted while the terminal was spawning falls back to
						// General instead of failing the creation.
						const folderId =
							placedFolderId !== undefined &&
							state.folders[placedFolderId]?.projectId === session.projectId
								? placedFolderId
								: undefined;
						if (state.projects[session.projectId] === undefined) {
							const viewId = state.viewOrder[0];
							if (viewId === undefined)
								throw new Error('workspace has no view for terminal project');
							const created = workspaceOperations?.applyHostCommand(
								`tp:${session.sessionId}`.slice(0, 128),
								{
									type: 'project.create',
									projectId: session.projectId,
									viewId,
									root: session.cwd,
									name: session.projectId,
								},
							);
							if (created === undefined)
								throw new Error('workspace operation registry is unavailable');
							if (!created.ok) throw new Error(created.conflict.message);
							state = created.state;
						}
						if (state.terminalSessions[session.sessionId] === undefined) {
							const panelCount = Object.values(state.panels).filter(
								(panel) =>
									panel.projectId === session.projectId &&
									panel.type === 'terminal',
							).length;
							const created = workspaceOperations?.applyHostCommand(
								`tcp:${session.sessionId}`.slice(0, 128),
								{
									type: 'terminal.createPanel',
									sessionId: session.sessionId,
									projectId: session.projectId,
									...(folderId === undefined ? {} : { folderId }),
									panelId: `p:${session.sessionId}`.slice(0, 128),
									...(defaultTitle === undefined
										? { title: `Terminal ${panelCount + 1}` }
										: { defaultTitle }),
									cwd: session.cwd,
									createdAt: session.createdAt,
									...(session.launch === undefined
										? {}
										: { launch: session.launch }),
								},
							);
							if (created === undefined)
								throw new Error('workspace operation registry is unavailable');
							if (!created.ok) throw new Error(created.conflict.message);
							state = created.state;
						}
						if (
							!Object.values(state.panels).some(
								(panel) =>
									panel.type === 'terminal' &&
									panel.sessionId === session.sessionId,
							)
						) {
							const panelCount = Object.values(state.panels).filter(
								(panel) =>
									panel.projectId === session.projectId &&
									panel.type === 'terminal',
							).length;
							const created = workspaceOperations?.applyHostCommand(
								`pc:${session.sessionId}`.slice(0, 128),
								{
									type: 'panel.create',
									panel: {
										id: `p:${session.sessionId}`.slice(0, 128),
										projectId: session.projectId,
										...(folderId === undefined ? {} : { folderId }),
										type: 'terminal',
										sessionId: session.sessionId,
										title: `Terminal ${panelCount + 1}`,
										cwd: session.cwd,
										createdAt: session.createdAt,
									},
								},
							);
							if (created === undefined)
								throw new Error('workspace operation registry is unavailable');
							if (!created.ok) throw new Error(created.conflict.message);
						}
						// A short-lived shell can exit before its panel is published.
						if (session.exit !== undefined)
							workspaceOperations?.applyHostCommand(
								`terminal-exit-created:${session.sessionId}`.slice(0, 128),
								{
									type: 'terminal.markExited',
									sessionId: session.sessionId,
									exitCode: session.exit.exitCode,
								},
							);
					},
				}),
		...(options.terminalAttachments === undefined
			? {}
			: { attachments: options.terminalAttachments }),
		inputSources: terminalInputSources,
	});
	const activity = options.activity;
	const notifications =
		activity === undefined
			? undefined
			: (options.notifications ?? new NotificationManager());
	const workspaceForTracking = options.workspace;
	const unbindNotifications =
		activity === undefined || notifications === undefined
			? undefined
			: bindNotificationsToActivity(
					notifications,
					activity,
					workspaceForTracking === undefined
						? undefined
						: {
								untrackedSessionIds: () =>
									untrackedTerminalSessionIds(workspaceForTracking.state),
								subscribe: (listener) =>
									workspaceForTracking.subscribe(listener),
								acknowledge: (identity) => {
									// The agent authority also marks its own entries read.
									// Passive: it is not interaction, so what a process sent stays.
									if (options.agents?.isSessionActive(identity) === true)
										options.agents.acknowledge(identity, undefined, {
											passive: true,
										});
									else
										activity.acknowledge(identity, undefined, {
											passive: true,
										});
								},
							},
				);
	const notificationOperations =
		activity === undefined || notifications === undefined
			? undefined
			: createNotificationOperationRegistry({
					manager: notifications,
					eventJournal,
					acknowledgeTerminal: (owner) => {
						const identity = { serverId: activity.serverId, ...owner };
						try {
							// The agent authority also marks its own entries read.
							if (options.agents?.isSessionActive(identity) === true)
								options.agents.acknowledge(identity);
							else activity.acknowledge(identity);
						} catch {
							/* a terminal that has just exited has nothing to acknowledge */
						}
					},
					...(options.bots === undefined
						? {}
						: {
								acknowledgeBot: (botId: string, throughSequence: number) => {
									try {
										options.bots?.messages.acknowledge(botId, throughSequence);
									} catch {
										/* a bot deleted meanwhile has nothing to acknowledge */
									}
								},
							}),
				});
	// The bot service is a bot notification's only source (ADR-0100).
	const botNotifications =
		notifications === undefined || options.bots === undefined
			? undefined
			: new BotNotificationFeed(
					options.bots.messages,
					(botId, posts) => notifications.setBot(botId, posts),
					() => options.bots?.bots.list().map((bot) => bot.id) ?? [],
				);
	const push =
		notifications === undefined || options.push === undefined
			? undefined
			: new PushSender({
					notifications,
					enrolments: options.push.enrolments,
					origin: options.push.origin,
					...(options.push.transport === undefined
						? {}
						: { transport: options.push.transport }),
					...(options.push.now === undefined ? {} : { now: options.push.now }),
					...(options.push.setTimeout === undefined
						? {}
						: { setTimeout: options.push.setTimeout }),
					...(options.push.clearTimeout === undefined
						? {}
						: { clearTimeout: options.push.clearTimeout }),
					describe: (record) => {
						const state = options.workspace?.state;
						if (state === undefined)
							return { terminalTitle: 'Terminal', projectTitle: '' };
						const project = state.projects[record.projectId];
						// The automation terminal space is withheld from ordinary
						// clients, and so from their lock screens.
						if (project === undefined || isAutomationSpace(project))
							return undefined;
						return {
							terminalTitle:
								terminalTitles?.displayedTitleForSession(record.sessionId) ??
								Object.values(state.panels).find(
									(panel) =>
										panel.type === 'terminal' &&
										panel.sessionId === record.sessionId,
								)?.title ??
								'Terminal',
							projectTitle: project.name,
						};
					},
				});
	const pushOperations =
		push === undefined
			? undefined
			: createPushOperationRegistry({ sender: push });
	const serverUpgrade =
		options.serverUpgrade ??
		new ServerUpgradeService({ serverVersion: options.serverVersion });
	const serverUpgradeOperations = createServerUpgradeOperationRegistry({
		service: serverUpgrade,
		eventJournal,
	});
	const hostStats = options.hostStats ?? new HostStatsService({ eventJournal });
	const { workspace: summaryWorkspace, activity: summaryActivity } = options;
	const summaryBots = options.bots;
	const serverSummary = new ServerSummaryService({
		host: new HostUseReader({
			sources: createHostUseSources(options.dataRoot),
		}),
		...(summaryWorkspace === undefined
			? {}
			: { workspace: () => summaryWorkspace.state }),
		...(summaryActivity === undefined
			? {}
			: { activity: () => summaryActivity.snapshot() }),
		...(workflowStore === undefined
			? {}
			: { workflows: () => workflowStore.list() }),
		...(summaryBots === undefined
			? {}
			: {
					bots: () =>
						summaryBots.bots.list().map((bot) => ({
							name: bot.name,
							work: summaryBots.sessions.active(bot.id),
						})),
				}),
	});
	// Measures this server only when a client asks; it holds no timer.
	// Its rows are filtered per connection before the row cap, so the
	// automation space neither takes rows nor shows in the omitted count.
	const serverPerformance = new ServerPerformanceService({
		listSessions: () => terminal.listSessions(),
		...(automationSpace === undefined
			? {}
			: {
					hiddenFor: (request) =>
						automationSpace.visibility.hiddenFor(
							request.context.clientCapabilities,
						),
				}),
	});
	const diagnosticsSettings = options.settings;
	const serverDiagnostics =
		options.diagnostics === undefined || diagnosticsSettings === undefined
			? undefined
			: new ServerDiagnosticsService({
					log:
						'sink' in options.diagnostics
							? options.diagnostics.sink
							: new ServerDiagnosticsLog({
									directory: options.diagnostics.directory,
								}),
					enabled: () =>
						serverDiagnosticsEnabledFrom(diagnosticsSettings.settings),
					terminalCount: () => terminal.listSessions().length,
				});
	let unsubscribeDiagnostics: (() => void) | undefined;
	const activityOperations =
		options.activity === undefined
			? undefined
			: createActivityOperationRegistry({
					service: options.activity,
					eventJournal,
					observeForeground: async (request, scope) => {
						const readScope =
							request.context.authScope === 'none'
								? ('none' as const)
								: ('read' as const);
						const authorization = {
							serverId: terminal.serverId,
							projectId: scope.projectId,
							clientId: request.context.clientId,
							scope: readScope,
						};
						try {
							if (scope.sessionId !== undefined) {
								const snapshot = terminal.getSession(scope.sessionId);
								if (snapshot === undefined || snapshot.status !== 'running') {
									return [
										{
											sessionId: scope.sessionId,
											projectId: scope.projectId,
											observation: 'available' as const,
											foregroundBusy: false,
										},
									];
								}
								return [
									await terminal.observeForegroundProcess(
										scope.sessionId,
										{
											...authorization,
											projectId: snapshot.projectId,
											sessionId: scope.sessionId,
										},
										TERMINAL_CLOSE_OBSERVATION_TIMEOUT_MS,
									),
								];
							}
							return [
								...(await terminal.observeProjectForegroundProcesses(
									scope.projectId,
									authorization,
									TERMINAL_CLOSE_OBSERVATION_TIMEOUT_MS,
								)),
							];
						} catch (error) {
							if (
								error instanceof TerminalServiceError &&
								(error.code === 'session_not_found' ||
									error.code === 'session_exited' ||
									error.code === 'session_interrupted')
							) {
								return [
									{
										sessionId: scope.sessionId ?? '',
										projectId: scope.projectId,
										observation: 'available' as const,
										foregroundBusy: false,
									},
								].filter((observation) => observation.sessionId.length > 0);
							}
							if (scope.sessionId !== undefined) {
								return [
									{
										sessionId: scope.sessionId,
										projectId: scope.projectId,
										observation: 'limited' as const,
										foregroundBusy: false,
										observationError: 'failed' as const,
									},
								];
							}
							return [];
						}
					},
				});
	const agentOperations =
		options.agents === undefined
			? undefined
			: createAgentOperationRegistry({ service: options.agents, eventJournal });
	const aiOperations =
		options.ai === undefined
			? undefined
			: createAiOperationHandlers(options.ai);
	const gitOperations = mergeOperationRegistries(
		options.git?.operations() ?? {},
		options.forge?.operations() ?? {},
	);
	const recordingOperations = options.recordings?.operations();
	let unsubscribeRecordingInputSettings: (() => void) | undefined;
	let unsubscribeRecordingWorkspace: (() => void) | undefined;
	if (options.recordings !== undefined) {
		const recordingService = options.recordings.service;
		options.recordings.setSessionAuthority?.(
			(sessionId) =>
				options.workspace?.projectForTerminalSession(sessionId) ??
				terminal.getSession(sessionId)?.projectId,
			(sessionId) => terminal.getSession(sessionId)?.status === 'running',
		);
		if (
			workspaceOperations !== undefined &&
			recordingService.subscribeLifecycle !== undefined
		)
			unsubscribeRecordingWorkspace = bindWorkspaceRecordings(
				recordingService,
				workspaceOperations,
			);
		recordingService.setDimensionResolver?.(
			(sessionId) => terminal.getSession(sessionId)?.dimensions,
		);
		recordingService.setTerminalExitCheck?.((sessionId) => {
			const session = terminal.getSession(sessionId);
			if (session !== undefined) return session.exit !== undefined;
			const workspaceSession = options.workspace?.state.terminalSessions[sessionId];
			return workspaceSession !== undefined && workspaceSession.status !== 'running';
		});
		if (options.settings !== undefined) {
			const settings = recordingInputSettingsFrom(options.settings);
			unsubscribeRecordingInputSettings = settings.unsubscribe;
			recordingService.setInputSettings?.(settings);
		}
		// Every write the server authorizes into a PTY, from any input source,
		// passes here; replies the server writes itself are not input
		// (ADR-0182). It is reported before the write so a prompt the input
		// provokes, such as sudo's, cannot reach the cast ahead of it.
		const inputDecoder = new TextDecoder();
		terminal.onInputWrite((identity, bytes) => {
			try {
				recordingService.appendInput?.(
					identity.sessionId,
					inputDecoder.decode(bytes),
				);
			} catch {
				// Recording is optional and cannot affect accepted input.
			}
		});
		// Reported before the PTY redraws, so the cast places each size change
		// ahead of the output drawn for it.
		terminal.onResize((identity, dimensions) => {
			try {
				recordingService.appendResize(
					identity.sessionId,
					dimensions.cols,
					dimensions.rows,
				);
			} catch {
				// Recording is optional and cannot affect a PTY resize.
			}
		});
		terminal.onEvent((event) => {
			if (event.type === 'output' && !event.replay) {
				options.recordings?.service.appendOutputBytes(
					event.sessionId,
					event.bytes,
				);
			} else if (event.type === 'exit') {
				options.recordings?.service.finalize(
					event.sessionId,
					event.exitCode,
					event.signal,
					recordingLifecycleForExitReason(event.metadata.reason),
				);
			}
		});
	}
	const language = composeLanguageService(options, eventJournal);
	const settingsOperations =
		options.settings === undefined
			? undefined
			: createSettingsOperationRegistry(options.settings, eventJournal);
	const shellProfileOperations =
		options.shellProfiles === undefined
			? undefined
			: createShellProfileOperationRegistry(options.shellProfiles);
	const extensionOperations =
		options.extensions === undefined
			? undefined
			: createExtensionOperationHandlers({
					...options.extensions,
					...(options.agentSessions === undefined
						? {}
						: {
								sourceStatus: (sourceId) =>
									options.agentSessions?.supervisor.sourceStatus(sourceId),
							}),
					onChanged: (payload) => {
						eventJournal.append('extensions.changed', payload);
					},
				});
	if (options.extensions !== undefined)
		options.agentSessions?.supervisor.observeStatus(() => {
			// Nothing durable changed, only what a list would now say.
			eventJournal.publishTransient('extensions.changed', {});
		});
	const botOperations =
		options.bots === undefined
			? {}
			: mergeOperationRegistries(
					createBotOperations(options.bots),
					options.bots.additionalOperations(),
				);
	const botChanged = ({
		botId,
		revision,
	}: {
		botId: string;
		revision: number;
	}) => {
		eventJournal.publishTransient('bots.changed', { botId, revision });
	};
	options.bots?.on('changed', botChanged);
	const botsReordered = ({ revision }: { revision: number }) => {
		eventJournal.publishTransient('bots.reordered', { revision });
	};
	options.bots?.on('reordered', botsReordered);
	const botMessagesChanged = ({
		botId,
		sequence,
	}: {
		botId: string;
		sequence: number;
	}) =>
		eventJournal.publishTransient('bots.messages.changed', { botId, sequence });
	options.bots?.on('messages-changed', botMessagesChanged);
	const botBookmarksChanged = ({ botId }: { botId: string }) =>
		eventJournal.publishTransient(BOT_BOOKMARK_EVENT, { botId });
	options.bots?.on('bookmarks-changed', botBookmarksChanged);
	const botEngineChanged = ({ revision }: { revision: number }) => {
		eventJournal.publishTransient('bots.engine.changed', { revision });
	};
	options.bots?.on('engine-changed', botEngineChanged);
	const operations = mergeOperationRegistries(
		mergeOperationRegistries(
			mergeOperationRegistries(
				mergeOperationRegistries(
					mergeOperationRegistries(
						mergeOperationRegistries(
							mergeOperationRegistries(
								mergeOperationRegistries(
									mergeOperationRegistries(
										options.operations ?? {},
										options.serverDesktop?.operations() ?? {},
									),
									botOperations,
								),
								extensionOperations ?? {},
							),
							mergeOperationRegistries(
								agentChatOperations ?? {},
								pixel?.operations() ?? {},
							),
						),
						options.fileObservations?.operations ?? {},
					),
					mergeOperationRegistries(
						mergeOperationRegistries(
							mergeOperationRegistries(
								macroOperations?.operations ?? {},
								workflowOperations?.operations ?? {},
							),
							automationOperations?.operations ?? {},
						),
						mergeOperationRegistries(
							mcpApprovals?.operations() ?? {},
							mergeOperationRegistries(
								mergeOperationRegistries(
									appWindows?.operations() ?? {},
									workspaceViewRelay?.operations() ?? {},
								),
								connectedServers?.operations() ?? {},
							),
						),
					),
				),
				workspaceOperations?.operations ?? {},
			),
			mergeOperationRegistries(
				mergeOperationRegistries(
					mergeOperationRegistries(
						mergeOperationRegistries(
							activityOperations?.operations ?? {},
							mergeOperationRegistries(
								notificationOperations?.operations ?? {},
								mergeOperationRegistries(
									pushOperations?.operations ?? {},
									mergeOperationRegistries(
										serverUpgradeOperations.operations,
										mergeOperationRegistries(
											connectionMetrics?.operations() ?? {},
											mergeOperationRegistries(
												hostStats.operations(),
												mergeOperationRegistries(
													serverPerformance.operations(),
													serverDiagnostics?.operations() ?? {},
												),
											),
										),
									),
								),
							),
						),
						terminalTitleOperations?.operations ?? {},
					),
					agentOperations?.operations ?? {},
				),
				mergeOperationRegistries(aiOperations ?? {}, gitOperations),
			),
		),
		mergeOperationRegistries(
			mergeOperationRegistries(
				mergeOperationRegistries(
					recordingOperations ?? {},
					settingsOperations?.operations ?? {},
				),
				language?.adapter.operations() ?? {},
			),
			shellProfileOperations?.operations ?? {},
		),
	);
	const mergedOperations = mergeOperationRegistries(
		operations,
		terminalOperations.operations,
	);
	const visibleOperations =
		automationSpace === undefined
			? mergedOperations
			: withholdAutomationSpaceOperations(
					mergedOperations,
					automationSpace.visibility,
				);
	// A project with no root folder has nothing for its files, Git, watch, or
	// Documentation to act on, and every such request is refused here.
	// A terminal-path grant is refused by every file operation outside the
	// read allow-list, whatever adapter or host registered it (ADR-0160).
	const grantGuardedOperations = refuseTerminalPathGrants(visibleOperations);
	const workspaceForRoots = options.workspace;
	const completeOperations =
		workspaceForRoots === undefined
			? grantGuardedOperations
			: refuseRootlessProjectOperations(
					grantGuardedOperations,
					() => workspaceForRoots.state,
				);
	const onConnectionClosed = (connectionId: string, clientId: string): void => {
		void language?.sessions.closeConnection(connectionId);
		terminalOperations.closeConnection(connectionId);
		push?.connectionClosed(connectionId);
		serverUpgrade.clientDetached(connectionId);
		hostStats.closeConnection(connectionId);
		serverDiagnostics?.connectionClosed(connectionId);
		macroOperations?.closeConnection(connectionId);
		options.fileObservations?.closeConnection(connectionId);
		appWindows?.closeConnection(connectionId);
		workspaceViewRelay?.closeConnection(connectionId);
		agentChat?.forgetViewerConnection(connectionId);
		options.bots?.forgetViewerConnection(connectionId);
		options.bots?.connections.revoke(connectionId);
		options.serverDesktop?.closeConnection(connectionId);
		options.onConnectionClosed?.(connectionId, clientId);
	};
	const coreOptions: ServerCoreOptions = {
		serverId: options.serverId,
		serverVersion: options.serverVersion,
		capabilities: uniqueCapabilities(options),
		eventJournal,
		...(options.activity === undefined &&
		options.agents === undefined &&
		options.fileObservations === undefined &&
		terminalTitles === undefined &&
		automationSpace === undefined
			? {}
			: {
					projectEvent: composeProjectEventProjectors(
						options.workspace === undefined
							? undefined
							: projectLifecycleEventProjector,
						options.workspace === undefined
							? undefined
							: createWorkspaceChangeEventProjector(options.workspace),
						options.activity === undefined
							? undefined
							: createActivityEventProjector(options.activity),
						notifications === undefined
							? undefined
							: createNotificationEventProjector(),
						options.agents === undefined
							? undefined
							: createAgentEventProjector(options.agents),
						terminalTitles === undefined
							? undefined
							: terminalTitleEventProjector,
						options.fileObservations === undefined
							? undefined
							: createFileObservationEventProjector,
						automationSpace === undefined
							? undefined
							: createAutomationSpaceEventProjector(automationSpace.visibility),
					),
				}),
		...optionalCoreOptions(options),
		...completeOperations,
		// A client is attached from its authenticated hello to its close. The
		// release check runs only while one is.
		onConnectionOpened: (connectionId) => {
			serverUpgrade.clientAttached(connectionId);
			serverDiagnostics?.connectionOpened(connectionId);
		},
		onConnectionClosed,
		onTerminalCongestion: (attachmentId, clientId, connectionId) => {
			terminalOperations.suppressOutput(attachmentId, connectionId);
			options.onTerminalCongestion?.(attachmentId, clientId, connectionId);
		},
	};
	const baseCore = createServerCore(coreOptions);
	const connections = new Set<ServerConnectionLike>();
	const core: ServerCore = {
		accept: (transport, connectionOptions) => {
			let connection: ReturnType<typeof baseCore.accept>;
			connection = baseCore.accept(transport, {
				...connectionOptions,
				onClosed: () => {
					connections.delete(connection);
					connectionOptions?.onClosed?.();
				},
			});
			connections.add(connection);
			return connection;
		},
	};
	let lifecycle:
		| 'created'
		| 'starting'
		| 'ready'
		| 'stopping'
		| 'stopped'
		| 'failed' = 'created';
	let startPromise: Promise<void> | undefined;
	let shutdownPromise: Promise<void> | undefined;
	/** Bot reconciliation and trigger start, which startup does not await. */
	let botStartup: Promise<void> | undefined;
	const start = (): Promise<void> => {
		if (lifecycle === 'ready') return Promise.resolve();
		if (lifecycle === 'starting' && startPromise !== undefined)
			return startPromise;
		if (lifecycle === 'stopping' || lifecycle === 'stopped')
			return Promise.reject(new Error(`server composition is ${lifecycle}`));
		lifecycle = 'starting';
		startPromise = (async () => {
			try {
				if (options.extensions?.initialize !== undefined)
					await options.extensions.initialize();
				else {
					await options.extensions?.installer.initialize();
					await options.extensions?.activateEnabled?.();
				}
				// Bot reconciliation asks the container engine, which can take a
				// minute to answer while it wakes. Nothing else at startup needs
				// it: an execution waits for reconciliation itself. So bots catch
				// up beside startup, and their triggers start once they have.
				const bots = options.bots;
				if (bots !== undefined)
					botStartup = (async () => {
						await bots.reconcile().catch(() => undefined);
						if (shutdownPromise !== undefined) return;
						await bots.triggers.start(
							scheduleEngine,
							eventFanout,
							automationTimeZone,
						);
					})().catch(() => undefined);
				await options.settings?.load();
				if (serverDiagnostics !== undefined) {
					serverDiagnostics.start();
					unsubscribeDiagnostics ??= options.settings?.onChange(() =>
						serverDiagnostics.settingsChanged(),
					);
				}
				// The unattached limit is a server setting; the holder is told it
				// now and again whenever it changes.
				if (
					options.sessionHolder !== undefined &&
					options.settings !== undefined
				) {
					const holder = options.sessionHolder;
					const applyLimit = (settings: {
						readonly keepTerminalsAfterQuit?: unknown;
					}): void =>
						holder.setLimit(
							backgroundTerminalLimitMs(settings.keepTerminalsAfterQuit),
						);
					applyLimit(options.settings.settings);
					unsubscribeBackgroundLimit ??= options.settings.onChange((state) =>
						applyLimit(state.settings),
					);
				}
				mcpApprovals?.setPolicies(storedMcpPermissions());
				await pixel?.apply(storedPixelSettings());
				terminalTitles?.reconcile();
				await options.serviceLifecycle?.start?.();
				await options.agents?.start();
				// Every service the restore needs is now up, and a host's way of
				// making a session may itself await `start()` — Desktop's does.
				// Becoming ready before the restore keeps that re-entrant call
				// from awaiting the promise it is running inside, while the
				// restore is still awaited before `start()` resolves.
				if (lifecycle === 'starting') lifecycle = 'ready';
				// Asked once at start and never awaited: a release check that
				// fails or is slow changes nothing about becoming ready.
				serverUpgrade.start();
				// Terminals whose process did not survive the restart are reaped
				// and replaced here, for every host. Doing it in a host bootstrap
				// is how Desktop and the standalone server came to restore the
				// same repository differently.
				if (
					options.workspaceStartup !== undefined &&
					options.workspace !== undefined
				) {
					const unavailableProjectIds =
						(await options.workspaceStartup.prepare?.()) ?? new Set<string>();
					// The first start with a holder on a data root that never had one
					// (an upgrade from a release whose terminals ended with the
					// server) has nothing to reattach and nothing saved to show.
					// Keeping those panels would greet every project with dead,
					// empty tabs, so that one start restores as it always did:
					// stale terminals are discarded and each project gets a fresh one.
					const keepsTerminalPanels =
						options.sessionHolder !== undefined &&
						(options.sessionHolder.hadPriorState?.() ?? true);
					if (options.sessionHolder !== undefined && keepsTerminalPanels) {
						await reattachHeldSessions({
							serverId: options.serverId,
							workspace: options.workspace,
							terminal,
							holder: options.sessionHolder,
							freshWorkspace: options.workspaceStartup.firstRun,
						});
						// A kept shell still carries the Git reporting token an earlier
						// run gave it; recognise it again (ADR-0069).
						options.gitCommands?.adopt(
							terminal
								.listSessions()
								.filter((session) => session.status === 'running')
								.map((session) => session.sessionId),
						);
					}
					await restoreWorkspaceOnStartup({
						preserveTerminalPanels: keepsTerminalPanels,
						workspace: options.workspace,
						liveSessionCount: () => terminal.listSessions().length,
						hasSession: (sessionId) =>
							terminal.getSession(sessionId) !== undefined,
						unavailableProjectIds,
						firstRun: options.workspaceStartup.firstRun,
						createTerminal: options.workspaceStartup.createTerminal,
					});
				}
				// Automations start last: a schedule that came due while the
				// server was down is counted as missed, and nothing fires before
				// the services a run needs are up.
				// A window lasts as long as its terminal session (ADR-0076): the
				// windows of every session that is running again come back.
				await appWindows?.restore({
					runningProject: (sessionId) => {
						const session = terminal.getSession(sessionId);
						return session?.status === 'running'
							? session.projectId
							: undefined;
					},
				});
				// So do workflows: those of a session that is not running ended,
				// and those whose terminal or bot is gone are deleted (ADR-0228).
				const knownBots =
					workflowStore === undefined || options.bots === undefined
						? undefined
						: new Set(options.bots.bots.list().map((bot) => bot.id));
				workflowStore?.restore(
					terminal
						.listSessions()
						.filter((session) => session.status === 'running')
						.map((session) => session.sessionId),
					{
						terminalExists: terminalOpen,
						...(knownBots === undefined
							? {}
							: { botExists: (botId) => knownBots.has(botId) }),
					},
				);
				// Startup restore and reattach change the workspace without
				// notifying it, so what they left is looked at once here.
				liveTerminalPanels?.check();
				await automationTriggers?.start();
				eventFanout.start();
				await automationScheduler?.start();
			} catch (error) {
				// Including the window above, where this start had already
				// published readiness: a start that throws did not succeed.
				if (lifecycle === 'starting' || lifecycle === 'ready')
					lifecycle = 'failed';
				throw error;
			}
		})();
		return startPromise;
	};
	// A running terminal always has a panel, so none can run unseen.
	const liveTerminalPanels =
		options.workspace === undefined
			? undefined
			: bindLiveTerminalPanels({
					workspace: options.workspace,
					listSessions: () => terminal.listSessions(),
					apply: (commandId, command) =>
						workspaceOperations?.applyHostCommand(commandId, command),
					kill: (sessionId) => terminal.kill(sessionId),
					...(options.liveTerminalPanelGraceMs === undefined
						? {}
						: { graceMs: options.liveTerminalPanelGraceMs }),
				});
	// A session whose record leaves the workspace is one whose panel was
	// closed. The holder must not keep its process, its ring, or its tail.
	const unsubscribeHeldSessionRelease =
		options.sessionHolder === undefined || options.workspace === undefined
			? undefined
			: releaseClosedHeldSessions(options.workspace, options.sessionHolder);
	// A terminal is let go once its panel has closed and it has ended, and
	// whatever it held elsewhere goes with it (#730).
	const unbindClosedTerminalRelease = bindClosedTerminalRelease({
		terminal,
		workspace: options.workspace,
		retireIdentity: (identity) => terminalOperations.retireIdentity(identity),
		activity: options.activity,
	});
	let unsubscribeBackgroundLimit: (() => void) | undefined;

	const endAllTerminalSessions = async (): Promise<void> => {
		await startPromise?.catch(() => undefined);
		// Every step runs even if an earlier one fails: a terminal the service
		// cannot end must not leave the holder's shells running.
		const failures: unknown[] = [];
		const attempt = async (
			operation: () => Promise<unknown> | unknown,
		): Promise<void> => {
			try {
				await operation();
			} catch (error) {
				failures.push(error);
			}
		};
		await attempt(() => unsubscribeHeldSessionRelease?.());
		await attempt(() => liveTerminalPanels?.dispose());
		await attempt(() => terminal.shutdown());
		await attempt(() => options.sessionHolder?.endAll());
		await attempt(() => options.workspace?.discardStaleTerminalState());
		if (failures.length === 1) throw failures[0];
		if (failures.length > 1) {
			throw new AggregateError(failures, 'ending terminal sessions failed');
		}
	};
	const shutdown = (): Promise<void> => {
		if (shutdownPromise !== undefined) return shutdownPromise;
		if (lifecycle === 'stopped') return Promise.resolve();
		lifecycle = 'stopping';
		shutdownPromise = (async () => {
			// If startup was still binding a hook receiver, wait for it before
			// teardown so it cannot resurrect after shutdown begins.
			await startPromise?.catch(() => undefined);
			// Bots must not reconcile into a service that is shutting down. Once
			// it returns, a begun shutdown keeps their triggers from starting.
			await botStartup;
			const failures: unknown[] = [];
			const attempt = async (
				operation: () => Promise<unknown> | unknown,
			): Promise<void> => {
				try {
					await operation();
				} catch (error) {
					failures.push(error);
				}
			};
			await attempt(() => {
				options.bots?.triggers.stop();
				automationScheduler?.stop();
				automationTriggers?.stop();
				scheduleEngine.stop();
				eventFanout.stop();
			});
			await attempt(() => automationExecutor?.dispose());
			await attempt(() =>
				Promise.allSettled(
					[...connections].map((connection) => connection.close()),
				),
			);
			connections.clear();
			await attempt(() => options.agentSessions?.supervisor.dispose());
			await attempt(() => options.agentSessions?.bridge.dispose());
			await attempt(() => options.agentSessions?.scope.dispose());
			await attempt(() => liveTerminalPanels?.dispose());
			await attempt(() => options.serverDesktop?.dispose());
			// Terminal exit is a final agent lifecycle input, so terminal stops
			// before the agent service. Every later cleanup still runs if it fails.
			// With a session holder, shutting down is letting go: the shells keep
			// running for the next server. Ending them is `endAllTerminalSessions`.
			await attempt(() =>
				terminal.shutdown(
					options.sessionHolder === undefined ? {} : { detach: true },
				),
			);
			await attempt(() => options.sessionHolder?.detach());
			await attempt(() => unsubscribeHeldSessionRelease?.());
			await attempt(() => unbindClosedTerminalRelease());
			await attempt(() => unsubscribeBackgroundLimit?.());
			await attempt(() => unsubscribeTerminalTitleSetting?.());
			await attempt(() => unsubscribeRecordingInputSettings?.());
			await attempt(() => unbindTerminalTitles?.());
			await attempt(() => unbindTerminalProgramStatus?.());
			await attempt(() => terminalProgramStatus?.clear());
			await attempt(() => terminalTitleOperations?.close());
			await attempt(() => terminalTitles?.dispose());
			await attempt(() => presentationCheckpoints?.close());
			await attempt(() => options.recordings?.service.shutdown());
			await attempt(() => unsubscribeRecordingWorkspace?.());
			await attempt(() => options.serviceLifecycle?.stop?.());
			await attempt(() => unsubscribeGitEvents?.());
			await attempt(() => unsubscribeForgeEvents?.());
			await attempt(() => options.forge?.close());
			await attempt(() => unobserveTerminalLaunchers?.());
			await attempt(() => unfollowLauncherHarnesses?.());
			await attempt(() => unfollowCommandDefaultHarnesses?.());
			await attempt(() => terminalCommandDefaults?.dispose());
			await attempt(() => {
				if (ownsTerminalLaunchers) terminalLaunchers?.dispose();
			});
			await attempt(() => options.git?.close?.());
			await attempt(() => options.agents?.stop());
			await attempt(() => activityOperations?.close());
			await attempt(() => {
				unbindNotifications?.();
				notificationOperations?.close();
				push?.shutdown();
				notifications?.shutdown();
			});
			await attempt(() => {
				serverUpgradeOperations.close();
				serverUpgrade.dispose();
			});
			await attempt(() => hostStats.dispose());
			await attempt(() => {
				unsubscribeDiagnostics?.();
				return serverDiagnostics?.dispose();
			});
			await attempt(() => agentOperations?.close());
			await attempt(() => options.fileObservations?.close());
			await attempt(() => options.activity?.shutdown());
			await attempt(() => language?.dispose());
			await attempt(() => automationOperations?.dispose());
			await attempt(async () => {
				botNotifications?.close();
				options.bots?.off('changed', botChanged);
				options.bots?.off('reordered', botsReordered);
				options.bots?.off('messages-changed', botMessagesChanged);
				options.bots?.off('bookmarks-changed', botBookmarksChanged);
				options.bots?.off('engine-changed', botEngineChanged);
				await options.bots?.shutdown();
			});
			await attempt(async () => {
				removePixelSettingsObserver?.();
				unbindAgentChatApprovals?.();
				await agentChat?.shutdown();
			});
			await attempt(async () => {
				removeMcpPolicyObserver?.();
				mcpApprovals?.revokeAll();
				removeAppWindowExitObserver?.();
				removeWorkflowExitObserver?.();
				removeWorkflowCloseObserver?.();
				workflowOperations?.dispose();
				// With a session holder the terminals' workflows stay open for the
				// next server; without one every session ends here, and they too.
				if (options.sessionHolder === undefined)
					for (const view of workflowStore?.list() ?? [])
						if (view.owner.kind === 'terminal' && view.endedAt === null)
							workflowStore?.endSession(view.sessionId);
				// With a session holder the terminals go on running, and so do
				// their windows: the next server restores them (ADR-0076).
				if (options.sessionHolder === undefined) {
					appWindows?.endAll();
					await appWindows?.flush();
				} else await appWindows?.release();
				workspaceViewRelay?.endAll();
			});
			lifecycle = 'stopped';
			if (failures.length > 0)
				throw cleanupFailure('server composition shutdown failed', failures);
		})();
		return shutdownPromise;
	};

	return {
		core,
		coreOptions,
		operations: completeOperations,
		eventJournal,
		terminal,
		terminalInputSources,
		...(options.workspace === undefined
			? {}
			: { workspace: options.workspace }),
		...(workspaceOperations === undefined ? {} : { workspaceOperations }),
		...(language === undefined ? {} : { languageSessions: language.sessions }),
		...(options.activity === undefined ? {} : { activity: options.activity }),
		...(options.agents === undefined ? {} : { agents: options.agents }),
		...(options.agentSessions === undefined
			? {}
			: { agentSessions: options.agentSessions }),
		...(terminalProgramStatus === undefined ? {} : { terminalProgramStatus }),
		...(activityOperations === undefined ? {} : { activityOperations }),
		...(notifications === undefined ? {} : { notifications }),
		...(push === undefined ? {} : { push }),
		serverUpgrade,
		hostStats,
		serverSummary,
		...(agentOperations === undefined ? {} : { agentOperations }),
		...(terminalTitles === undefined ? {} : { terminalTitles }),
		terminalOperations,
		...(terminalLaunchResolver === undefined ? {} : { terminalLaunchResolver }),
		...(macroOperations === undefined ? {} : { macroOperations }),
		...(workflowOperations === undefined ? {} : { workflowOperations }),
		...(workflowStore === undefined ? {} : { workflowStore }),
		...(automationOperations === undefined ? {} : { automationOperations }),
		...(automationExecutor === undefined ? {} : { automationExecutor }),
		...(automationMcp === undefined ? {} : { automationMcp }),
		mcpApprovals,
		...(agentChat === undefined ? {} : { agentChat }),
		...(options.bots === undefined ? {} : { bots: options.bots }),
		...(pixel === undefined ? {} : { pixel }),
		...(connectionMetrics === undefined ? {} : { connectionMetrics }),
		appWindows,
		workspaceView,
		...(options.serverDesktop === undefined
			? {}
			: { serverDesktop: options.serverDesktop }),
		...(connectedServers === undefined ? {} : { connectedServers }),
		...(automationAudit === undefined ? {} : { automationAudit }),
		scheduleEngine,
		eventFanout,
		...(automationScheduler === undefined ? {} : { automationScheduler }),
		...(automationTriggers === undefined ? {} : { automationTriggers }),
		onConnectionAdmitted,
		...(settingsOperations === undefined ? {} : { settingsOperations }),
		...(shellProfileOperations === undefined ? {} : { shellProfileOperations }),
		...(notificationOperations === undefined ? {} : { notificationOperations }),
		start,
		shutdown,
		endAllTerminalSessions,
	};
}

function cleanupFailure(message: string, failures: readonly unknown[]): Error {
	const error = new Error(message);
	Object.defineProperty(error, 'errors', {
		value: [...failures],
		enumerable: false,
	});
	return error;
}

/** An ended session is still readable while a terminal panel points at it. */
function endedSessionWithOpenPanel(
	workspace: WorkspaceStore,
): (identity: {
	readonly projectId: string;
	readonly sessionId: string;
}) => boolean {
	return (identity) => {
		const state = workspace.state;
		if (state.terminalSessions[identity.sessionId] === undefined) return false;
		return Object.values(state.panels).some(
			(panel) =>
				panel.type === 'terminal' &&
				panel.projectId === identity.projectId &&
				panel.sessionId === identity.sessionId,
		);
	};
}

/**
 * Let a terminal go once its record has left the workspace and it has ended.
 * One still running when its panel closes is let go after its exit, unless it
 * has a panel again by then. The release waits one macrotask after the exit
 * so exit observers, such as an automation run capturing its output tail,
 * still read it. Every release, including those the service makes to bound
 * ended sessions, retires the terminal's protocol and activity state.
 */
export function bindClosedTerminalRelease(options: {
	readonly terminal: TerminalService;
	readonly workspace: WorkspaceStore | undefined;
	readonly retireIdentity: (identity: TerminalIdentity) => void;
	readonly activity?: TerminalActivityService | undefined;
}): () => void {
	const { terminal, workspace } = options;
	const unsubscribeRelease = terminal.onRelease((identity) => {
		try {
			options.retireIdentity(identity);
		} catch {
			/* a protocol cleanup failure cannot keep a session */
		}
		try {
			options.activity?.releaseSession(identity);
		} catch {
			/* nor can an activity cleanup failure */
		}
	});
	if (workspace === undefined) return unsubscribeRelease;
	const closedWhileRunning = new Set<string>();
	const timers = new Set<ReturnType<typeof setTimeout>>();
	const releaseIfClosed = (sessionId: string): void => {
		if (workspace.state.terminalSessions[sessionId] !== undefined) return;
		terminal.releaseSession(sessionId);
	};
	const unsubscribeWorkspace = workspace.subscribe((_event, record) => {
		for (const id of record.removed.terminalSessions ?? []) {
			const session = terminal.getSession(id);
			if (session === undefined) continue;
			if (session.status === 'running') closedWhileRunning.add(id);
			else terminal.releaseSession(id);
		}
	});
	const unsubscribeEvents = terminal.onEvent((event) => {
		if (event.type !== 'exit' || !closedWhileRunning.delete(event.sessionId))
			return;
		const timer = setTimeout(() => {
			timers.delete(timer);
			releaseIfClosed(event.sessionId);
		}, 0);
		(timer as { unref?: () => void }).unref?.();
		timers.add(timer);
	});
	return () => {
		unsubscribeWorkspace();
		unsubscribeEvents();
		unsubscribeRelease();
		for (const timer of timers) clearTimeout(timer);
		timers.clear();
		closedWhileRunning.clear();
	};
}

function releaseClosedHeldSessions(
	workspace: WorkspaceStore,
	holder: SessionHolderPtyFactory,
): () => void {
	return workspace.subscribe((_event, record) => {
		for (const id of record.removed.terminalSessions ?? []) {
			if (!isHolderSessionId(id)) continue;
			void holder.end(id).catch(() => undefined);
		}
	});
}

function composeTerminal(
	options: ServerCoreCompositionOptions,
): TerminalService {
	if (
		options.terminalService !== undefined &&
		options.ptyFactory !== undefined
	) {
		throw new TypeError('provide terminalService or ptyFactory, not both');
	}
	if (
		options.sessionHolder !== undefined &&
		(options.terminalService !== undefined || options.ptyFactory !== undefined)
	) {
		throw new TypeError(
			'provide sessionHolder alone, without terminalService or ptyFactory',
		);
	}
	if (options.terminalService !== undefined) {
		if (!(options.terminalService instanceof TerminalService)) {
			throw new TypeError('terminalService must be a TerminalService');
		}
		bindTerminalActivity(options.terminalService, options.activity);
		return options.terminalService;
	}
	const ptyFactory = options.sessionHolder ?? options.ptyFactory;
	if (ptyFactory === undefined) {
		throw new TypeError(
			'ptyFactory is required when terminalService is absent',
		);
	}
	const terminalOptions = options.terminalOptions ?? {};
	const terminal = new TerminalService({
		...terminalOptions,
		serverId: options.serverId,
		ptyFactory,
		...(options.agents === undefined ||
		terminalOptions.inactivityHold !== undefined
			? {}
			: { inactivityHold: createAgentInactivityHold(options.agents) }),
		...(options.activity === undefined && options.agents === undefined
			? {}
			: {
					sessionLifecycle: composeActivityLifecycle(
						options.activity,
						options.agents,
						terminalOptions.sessionLifecycle,
					),
				}),
	});
	bindTerminalActivity(terminal, options.activity);
	return terminal;
}

/** Bind the PTY byte boundary to canonical activity exactly once. This is
 * server composition, never a renderer callback; raw bytes stay untouched. */
function bindTerminalActivity(
	terminal: TerminalService,
	activity: TerminalActivityService | undefined,
): void {
	if (activity === undefined) return;
	for (const session of terminal.listSessions())
		ensureActivitySession(activity, session);
	terminal.onInput((identity, bytes) => {
		if (isTerminalFocusReport(bytes)) return;
		ensureActivitySession(activity, identity);
		activity.ingestSignal(identity, { kind: 'userInput' });
	});
	terminal.onResize((identity) => {
		ensureActivitySession(activity, identity);
		activity.ingestSignal(identity, { kind: 'resize' });
	});
	// A program's terminal query (OSC 7501) is answered on its own PTY by the
	// server, never by a client, and the answer is not user input (ADR-0182).
	activity.setTerminalQueryReplyListener((identity, reply) => {
		void terminal.answerTerminalQuery(identity, reply).catch(() => {
			// A program that gets no answer reports no status, as before.
		});
	});
	terminal.onEvent((event) => {
		const identity = {
			serverId: event.serverId,
			projectId: event.projectId,
			sessionId: event.sessionId,
		};
		ensureActivitySession(activity, identity);
		if (event.type === 'output')
			activity.ingestPtyOutput(
				identity,
				event.bytes,
				event.retained === true ? { retained: true } : {},
			);
		else if (event.type === 'exit') activity.markExited(identity);
	});
}

/** Hand each terminal's OSC 7501 records, with its shell pid, to the relay,
 * and tell it when the terminal ends. */
function bindTerminalProgramStatus(
	terminal: TerminalService,
	activity: TerminalActivityService,
	relay: TerminalProgramStatusRelay,
): () => void {
	activity.setProgramStatusRecordListener((identity, payload) => {
		relay.record(
			identity.sessionId,
			payload,
			terminal.getSession(identity.sessionId)?.pid,
		);
	});
	const unsubscribe = terminal.onEvent((event) => {
		if (event.type === 'exit') relay.close(event.sessionId);
	});
	return () => {
		activity.setProgramStatusRecordListener(undefined);
		unsubscribe();
	};
}

function isTerminalFocusReport(bytes: Uint8Array): boolean {
	return (
		bytes.byteLength === 3 &&
		bytes[0] === 0x1b &&
		bytes[1] === 0x5b &&
		(bytes[2] === 0x49 || bytes[2] === 0x4f)
	);
}

export function composeActivityLifecycle(
	activity: TerminalActivityService | undefined,
	agents: AgentStatusService | undefined,
	lifecycle: ComposedTerminalSessionLifecycle | undefined,
): ComposedTerminalSessionLifecycle {
	return {
		prepareTerminalSession: (identity) => {
			if (activity !== undefined) ensureActivitySession(activity, identity);
			agents?.register(identity);
			const hostEnvironment = lifecycle?.prepareTerminalSession(identity) ?? {};
			return { ...hostEnvironment };
		},
		terminalStarted: (identity, shellPid) => {
			agents?.terminalStarted(identity, shellPid);
			lifecycle?.terminalStarted?.(identity, shellPid);
		},
		terminalInput: (identity) => {
			lifecycle?.terminalInput?.(identity);
		},
		terminalExited: (identity, exit) => {
			if (activity !== undefined) {
				try {
					activity.markExited(identity);
				} catch {
					/* terminal exit remains authoritative */
				}
			}
			agents?.terminalExited(identity);
			lifecycle?.terminalExited(identity, exit);
		},
		foregroundProcessChanged: (identity, event) => {
			// Foreground observation is trusted host lifecycle input. It does not
			// cross the terminal event stream or any renderer-controlled boundary.
			if (activity !== undefined) {
				try {
					activity.ingestSignal(
						identity,
						event.observation === 'limited'
							? { kind: 'foreground', observation: 'limited' }
							: {
									kind: 'foreground',
									busy: !event.shellForeground,
									processName: event.processName,
								},
					);
				} catch {
					// Foreground observation cannot change PTY supervision.
				}
			}
			agents?.foregroundProcessChanged(
				identity,
				event.processName,
				event.shellForeground,
			);
			lifecycle?.foregroundProcessChanged?.(identity, event);
		},
	};
}

function ensureActivitySession(
	activity: TerminalActivityService,
	identity: {
		readonly serverId: string;
		readonly projectId: string;
		readonly sessionId: string;
	},
): void {
	activity.register(identity);
}

function optionalCoreOptions(
	options: ServerCoreCompositionOptions,
): Pick<
	ServerCoreOptions,
	| 'authenticate'
	| 'limits'
	| 'maxConnections'
	| 'maxTerminalUnconfirmedBytes'
	| 'defaultQueryScope'
	| 'defaultCommandScope'
	| 'dataRoot'
> {
	return {
		...(options.dataRoot === undefined ? {} : { dataRoot: options.dataRoot }),
		...(options.authenticate === undefined
			? {}
			: { authenticate: options.authenticate }),
		...(options.limits === undefined ? {} : { limits: options.limits }),
		...(options.maxConnections === undefined
			? {}
			: { maxConnections: options.maxConnections }),
		...(options.maxTerminalUnconfirmedBytes === undefined
			? {}
			: { maxTerminalUnconfirmedBytes: options.maxTerminalUnconfirmedBytes }),
		...(options.defaultQueryScope === undefined
			? {}
			: { defaultQueryScope: options.defaultQueryScope }),
		...(options.defaultCommandScope === undefined
			? {}
			: { defaultCommandScope: options.defaultCommandScope }),
	};
}

function uniqueCapabilities(
	options: ServerCoreCompositionOptions,
): readonly string[] {
	return Object.freeze([
		...new Set([
			...options.capabilities.filter(
				(capability) =>
					capability !== FEATURE_CAPABILITIES.serverDesktop &&
					((capability !== FEATURE_CAPABILITIES.bots &&
						capability !== FEATURE_CAPABILITIES.botSources &&
						capability !== FEATURE_CAPABILITIES.botOrder &&
						capability !== FEATURE_CAPABILITIES.botMessageSearch &&
						capability !== FEATURE_CAPABILITIES.botBookmarks &&
						capability !== FEATURE_CAPABILITIES.botSessionPages) ||
						options.bots !== undefined),
			),
			...(options.serverDesktop === undefined
				? []
				: [FEATURE_CAPABILITIES.serverDesktop]),
			FEATURE_CAPABILITIES.terminal,
			// Every server says whether it has an upgrade to offer; one with no
			// upgrader says it has none.
			FEATURE_CAPABILITIES.serverUpgrade,
			FEATURE_CAPABILITIES.serverUpgradeAttempts,
			// Every server can describe its own host.
			FEATURE_CAPABILITIES.hostStats,
			// Every server can measure its own process and terminals.
			FEATURE_CAPABILITIES.serverPerformance,
			...(options.diagnostics === undefined || options.settings === undefined
				? []
				: [FEATURE_CAPABILITIES.serverDiagnostics]),
			...(options.connectionMetrics === undefined
				? []
				: [CONNECTION_METRICS_CAPABILITY]),
			...(options.workspace === undefined
				? []
				: [
						FEATURE_CAPABILITIES.workspace,
						FEATURE_CAPABILITIES.workspaceChanges,
						FEATURE_CAPABILITIES.terminalTitles,
						FEATURE_CAPABILITIES.projectStartChoice,
					]),
			...(options.activity === undefined && options.agents === undefined
				? []
				: [FEATURE_CAPABILITIES.agents]),
			...(options.activity === undefined
				? []
				: [FEATURE_CAPABILITIES.notifications]),
			...(options.activity === undefined || options.push === undefined
				? []
				: [FEATURE_CAPABILITIES.push]),
			...(options.terminalLaunchers === undefined &&
			options.extensions?.hosts === undefined
				? []
				: [FEATURE_CAPABILITIES.terminalLaunchers]),
			...(options.bots === undefined
				? []
				: [
						FEATURE_CAPABILITIES.bots,
						FEATURE_CAPABILITIES.botSources,
						FEATURE_CAPABILITIES.botOrder,
						FEATURE_CAPABILITIES.botMessageSearch,
						FEATURE_CAPABILITIES.botBookmarks,
						FEATURE_CAPABILITIES.botSessionPages,
					]),
			...(options.macros === undefined
				? []
				: [FEATURE_CAPABILITIES.macros, MACRO_BODY_WRITES_CAPABILITY]),
			...(options.workflows === undefined
				? []
				: [FEATURE_CAPABILITIES.workflows]),
			...(options.automations === undefined
				? []
				: [FEATURE_CAPABILITIES.automations]),
			// Every server composes these (ADR-0108); negotiation remains only
			// for peers of another release.
			FEATURE_CAPABILITIES.mcpApprovals,
			FEATURE_CAPABILITIES.workspaceView,
			FEATURE_CAPABILITIES.appWindows,
			FEATURE_CAPABILITIES.appWindowMirror,
			FEATURE_CAPABILITIES.appWindowAttachments,
			// Every server composes the terminal registry, and with it file drops.
			FEATURE_CAPABILITIES.terminalFileDrop,
			// Opening a selected path needs the grants the file adapters accept.
			...(options.terminalPathGrants === undefined
				? []
				: [FEATURE_CAPABILITIES.terminalOpenPath]),
			...(options.ai === undefined ? [] : [FEATURE_CAPABILITIES.dictation]),
			...(options.git === undefined ? [] : [FEATURE_CAPABILITIES.git]),
			...(options.forge === undefined ? [] : [FEATURE_CAPABILITIES.forge]),
			...(options.recordings === undefined
				? []
				: [FEATURE_CAPABILITIES.recording]),
			...(options.recordings === undefined || options.workspace === undefined
				? []
				: [FEATURE_CAPABILITIES.workspaceAutoRecording]),
			...(options.settings === undefined
				? []
				: [FEATURE_CAPABILITIES.settings]),
			...(options.shellProfiles === undefined
				? []
				: [FEATURE_CAPABILITIES.settings]),
			...(options.extensions === undefined
				? []
				: [FEATURE_CAPABILITIES.extensions]),
			...(options.fileObservations === undefined
				? []
				: [FEATURE_CAPABILITIES.files]),
			...(options.language === undefined ? [] : [LANGUAGE_CAPABILITY]),
		]),
	]) as readonly string[];
}

/**
 * Compose the language session manager, its protocol adapter, and the disk
 * changes they consume. The order matters: the adapter is the only thing that
 * writes diagnostics to the journal, and it must exist before the session
 * manager can publish one.
 */
function composeLanguageService(
	options: ServerCoreCompositionOptions,
	eventJournal: OrderedEventJournalLike,
):
	| {
			readonly sessions: LanguageSessionManager;
			readonly adapter: ServerLanguageAdapter;
			readonly dispose: () => Promise<void>;
	  }
	| undefined {
	const language = options.language;
	if (language === undefined) return undefined;
	let adapter: ServerLanguageAdapter | undefined;
	const projects = language.projects as ReadonlyMap<
		string,
		{ readonly resolver: { root(): Promise<string> } }
	>;
	const sessions = new LanguageSessionManager({
		extensions: language.extensions,
		projectRoot:
			language.projectRoot ??
			(async (projectId) => {
				const project =
					typeof projects.get === 'function'
						? projects.get(projectId)
						: (
								language.projects as Readonly<
									Record<
										string,
										{ readonly resolver: { root(): Promise<string> } }
									>
								>
							)[projectId];
				if (project === undefined)
					throw new Error('language project is unavailable');
				return project.resolver.root();
			}),
		onDiagnostics: (event) => adapter?.publishDiagnostics(event),
		...(language.maxSessions === undefined
			? {}
			: { maxSessions: language.maxSessions }),
		...(language.idleMs === undefined ? {} : { idleMs: language.idleMs }),
	});
	adapter = new ServerLanguageAdapter({
		serverId: options.serverId,
		sessions,
		projects: language.projects,
		eventJournal,
		...(language.diagnosticsDebounceMs === undefined
			? {}
			: { diagnosticsDebounceMs: language.diagnosticsDebounceMs }),
	});
	const unwatch = language.watch?.observe((event) => {
		if (event.resource.length === 0) return;
		// Language sessions are bound to the project root. A change in a folder's
		// root names a path relative to that root, not to theirs.
		if (event.folderId !== undefined) return;
		sessions.notifyWatchedFiles(event.projectId, [
			{
				path: event.resource,
				kind:
					event.kind === 'created'
						? 'created'
						: event.kind === 'deleted'
							? 'deleted'
							: 'changed',
			},
		]);
	});
	return {
		sessions,
		adapter,
		dispose: async () => {
			unwatch?.();
			adapter?.dispose();
			// Shutdown has to drain: every live session is told to stop, and a
			// disposal that returned early would leave language servers running.
			await sessions.shutdown();
		},
	};
}

function composeProjectEventProjectors(
	...projectors: readonly (
		| NonNullable<ServerCoreOptions['projectEvent']>
		| undefined
	)[]
): NonNullable<ServerCoreOptions['projectEvent']> {
	return (event, client, connection) => {
		let current: import('./types.js').OrderedEvent | undefined = event;
		for (const projector of projectors) {
			if (projector === undefined || current === undefined) continue;
			current = projector(current, client, connection);
		}
		return current;
	};
}

function mergeOperationRegistries(
	extension: OperationRegistries,
	terminal: OperationRegistries,
): CompleteServerCoreOperationRegistry {
	const queries = mergeEntries('query', extension.queries, terminal.queries);
	const commands = mergeEntries(
		'command',
		extension.commands,
		terminal.commands,
	);
	for (const operation of queries.keys()) {
		if (commands.has(operation))
			throw new TypeError(
				`operation is registered as both query and command: ${operation}`,
			);
	}
	return {
		queries,
		commands,
		policies: mergeEntries('policy', extension.policies, terminal.policies),
	};
}

function mergeEntries<T>(
	kind: string,
	first: ReadonlyMap<string, T> | Record<string, T> | undefined,
	second: ReadonlyMap<string, T> | Record<string, T> | undefined,
): ReadonlyMap<string, T> {
	const result = new Map<string, T>();
	for (const [name, handler] of entries(first)) result.set(name, handler);
	for (const [name, handler] of entries(second)) {
		if (result.has(name))
			throw new TypeError(
				`${kind} operation is registered more than once: ${name}`,
			);
		result.set(name, handler);
	}
	return result;
}

function entries<T>(
	value: ReadonlyMap<string, T> | Record<string, T> | undefined,
): readonly (readonly [string, T])[] {
	if (value === undefined) return [];
	if (typeof (value as ReadonlyMap<string, T>).get === 'function') {
		return [...(value as ReadonlyMap<string, T>).entries()];
	}
	return Object.entries(value as Record<string, T>);
}

/** A file size for a person to read. */
function formatByteSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024)
		return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KiB`;
	if (bytes < 1024 * 1024 * 1024)
		return `${(bytes / (1024 * 1024)).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MiB`;
	return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GiB`;
}

/**
 * The server's input recording settings, kept current from the settings
 * repository so an input event never clones the settings tree. Until settings
 * have loaded, input is not captured and sensitive input is dropped.
 */
function recordingInputSettings(value: SettingsObject | undefined): {
	captureInput: boolean;
	sensitiveInputPolicy: SensitiveInputPolicy;
} {
	const recording = value?.recording;
	const section =
		recording !== null &&
		typeof recording === 'object' &&
		!Array.isArray(recording)
			? recording
			: {};
	return {
		captureInput: section.captureInput === true,
		sensitiveInputPolicy:
			section.sensitiveInputPolicy === 'mask' ? 'mask' : 'drop',
	};
}

function recordingInputSettingsFrom(
	settings: ServerSettingsRepository,
): RecordingInputSettings & { readonly unsubscribe: () => void } {
	let current: ReturnType<typeof recordingInputSettings> | undefined;
	const read = () => {
		if (current !== undefined) return current;
		try {
			current = recordingInputSettings(settings.settings);
			return current;
		} catch {
			// Not loaded yet: fail closed without remembering it.
			return recordingInputSettings(undefined);
		}
	};
	const unsubscribe = settings.onChange((state) => {
		current = recordingInputSettings(state.settings);
	});
	return {
		captureInput: () => read().captureInput,
		sensitiveInputPolicy: () => read().sensitiveInputPolicy,
		unsubscribe,
	};
}
