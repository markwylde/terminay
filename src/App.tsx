import { useResolvedAppearance } from './shared/appearance';
import type { FileViewerClient } from '@terminay/client-core';
import {
	type BotActionTarget,
	FEATURE_CAPABILITIES,
	type JsonValue,
	type MessageTerminalReference,
} from '@terminay/protocol';
import {
	type ActivitySessionSnapshot,
	BotMessagesClient,
	MacroClient,
	SettingsClient,
	type ShellProfileCatalogueEntry,
	ShellProfilesClient,
	TerminayAiClient,
	TerminayClientFacade,
	TerminayGitClient,
	WORKFLOWS_CAPABILITY,
} from '@terminay/client-core';
import type { DockviewApi, IDockviewPanel } from 'dockview-react';
import { DockviewReact } from 'dockview-react';
import {
	ArrowLeftRight,
	Bot as BotIcon,
	Eraser,
	FolderPlus,
	FolderSync,
	GitBranch,
	GitBranchPlus,
	GitPullRequestArrow,
	History,
	House,
	LayoutDashboard,
	ListChecks,
	Loader2,
	Mic,
	Play,
	Plug,
	PanelBottom,
	Radio,
	Trash2,
	Settings,
	Sidebar,
	Sparkles,
	Terminal,
	Workflow,
} from 'lucide-react';
import { useIsDesktopHost } from './host/useIsDesktopHost';
import {
	CSSProperties,
	type FormEvent,
	forwardRef,
	memo,
	type MouseEvent,
	type MutableRefObject,
	type KeyboardEvent as ReactKeyboardEvent,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useImperativeHandle,
	useMemo,
	useReducer,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import { undoableRemovals } from './shared/undoableRemovals';
import { createPortal } from 'react-dom';
import {
	FocusedFileSummary,
	FocusedTerminalSummary,
	useFocusedFileStatus,
	useFocusedTerminalStatus,
	WorkspaceStatusBar,
} from './workspace/WorkspaceStatusBar';
import { PixelCompanion } from './pixel/Pixel';
import { usePixelServer } from './pixel/usePixelServer';
import { hostStatsItems } from './workspace/hostStatsModel';
import { useHostStats } from './workspace/useHostStats';
import { droppedPanelOrder } from './workspace/droppedPanelOrder';
import type { TerminalLauncherView } from './types/terminalLaunchers';
import type {
	FolderMenuActionId,
	FolderMenuEntry,
} from './workspace/folderMenuModel';
import { useServerTerminalLaunchers } from './workspace/useServerTerminalLaunchers';
import { nextWindowPanelId } from './workspace/windowPanelIds';
import {
	ForgeHomeSection,

	useForgeClaims,
	useForgeHomeAvailability,
	useForgeSources,
	useProjectGitTab,
} from './forge/ForgeHome';
import { openInWorktree as openForgeWorktree } from './forge/forgeActions';
import type { ForgeEnvironment, ForgeWorktreePlan } from './forge/ForgeViews';
import {
	FORGE_ITEM_PANEL_COMPONENT,
	FORGE_ITEM_TAB_COMPONENT,
	ForgeItemPanel,
	type ForgeItemPanelParams,
	ForgeItemTab,
	ForgeItemView,
	ForgeTabContext,
	type ForgeTabContextValue,
} from './forge/ForgeItemTab';
import {
	type ForgeClaimView,
	type ForgeHomeFocus,
	type ForgeItemTarget,
	forgeItemPlaceholderTitle,
	itemKey as forgeItemKey,
	readForgeItemTarget,
} from './forge/forgeModel';
import { useForgeClient } from './forge/useForge';
import { remoteIndicatorState } from './workspace/workspaceStatusBarModel';
import {
	createGitListingMemory,
	type GitListingMemory,
} from './workspace/gitListingMemory';
import { publishStatusBarVisibility } from './shared/statusBarVisibility';
import {
	aggregateAgentStatusForTerminal,
	EMPTY_AGENT_STATUS_SNAPSHOT,
	selectLiveAgentStatusEntries,
	selectLiveAgentStatusesForProject,
} from './agentStatusStore';
import {
	presentAgentForTracking,
	presentAgentSnapshotForTracking,
	untrackedSessionIdsFromPanels,
} from './agents/agentPresentation';
import {
	AgentsSidebar,
	type AgentsSidebarItem,
} from './components/AgentsSidebar';
import { isTerminalCopySource } from './components/terminalClipboardInteraction';
import { ContextMenu, type ContextMenuItem } from './components/ContextMenu';
import { DocumentationTree } from './components/DocumentationTree';
import { ErrorBanner } from './components/ErrorBanner';
import type {
	FilePanelInstanceParams,
	FilePanelSaveRegistration,
} from './components/file-viewer';
import {
	FilePanel,
	FilePanelSaveRegistryProvider,
	FileTab,
} from './components/file-viewer';
import {
	grantHolderScope,
	holdGrant,
	letGoOfGrant,
} from './components/file-viewer/grantHolders';
import type { FolderPanelInstanceParams } from './components/folder-viewer';
import { FolderPanel, FolderTab } from './components/folder-viewer';
import {
	EmptyFolderContext,
	type EmptyFolderDescription,
	EmptyFolderPlaceholder,
} from './components/folders/EmptyFolderPlaceholder';
import {
	CLOSED_FOLDERS_COLUMN_SEARCH,
	FoldersColumn,
	type FoldersColumnSearch,
} from './components/folders/FoldersColumn';
import {
	createFoldersColumnMemory,
	type FoldersColumnMemory,
} from './components/folders/foldersColumnMemory';
import { WorktreeSignInDialog } from './components/git-panel/WorktreeSignInDialog';
import { ChangesPane } from './components/git-panel/ChangesPane';
import { AppUpdateDialog } from './components/AppUpdateDialog';
import { McpInstallModal } from './components/McpInstallModal';
import {
	SIDEBAR_GROUP_TABS,
	SidebarGroupTabs,
} from './components/sidebar/SidebarGroupTabs';
import {
	applySidebarGroupReorder,
	panelsInSidebarGroup,
} from './components/sidebar/sidebarGroups';
import {
	SidebarPanelStack,
	type SidebarPanelStackItem,
} from './components/sidebar/SidebarPanelStack';
import {
	TERMINAL_PANEL_EXIT_EVENT,
	TERMINAL_PANEL_INPUT_EVENT,
	TERMINAL_PANEL_OUTPUT_EVENT,
	TerminalPanel,
	TerminalPanelClientContext,
	type TerminalPanelClientContextValue,
	TerminalWorkspaceVisibleContext,
} from './components/TerminalPanel';
import type {
	TerminalContextReader,
	TerminalPanelParams,
	TerminalTabMoveProject,
} from './components/TerminalTab';
import { TerminalTab } from './components/TerminalTab';
import {
	currentTerminalSwitcherModifier,
	terminalSwitcherLabels,
} from './components/terminalSwitcherInteraction';
import {
	createServerMacroSettingsClient,
	useMacroSettings,
} from './hooks/useMacroSettings';
import {
	createServerTerminalSettingsClient,
	useTerminalSettings,
} from './hooks/useTerminalSettings';
import {
	checkForAppUpdate,
	closeHostPresentation,
	installAppUpdate,
	openExternalUrl,
	presentWorkspaceView,
	setApplicationBadgeCount,
} from './host/nativeActions';
import {
	subscribeAppUpdateStatusChanged,
	subscribeWindowFullScreenState,
} from './host/nativeEvents';
import {
	findCommandForKeyboardEvent,
	getCommandShortcut,
	getCommandShortcutLabel,
} from './keyboardShortcuts';
import { macroPreviewTemplate, tryRenderMacroTemplate } from './macroSettings';
import { getPathRelativeToRoot } from './pathUtils';
import {
	createServerMcpInstallClient,
	createServerRemoteAccessClients,
} from './services/serverApplicationFeatureClients';
import {
	type AuxiliaryRouteController,
	createAuxiliaryRouteController,
} from './shared/auxiliaryRoutes';
import {
	clearSucceededFeatureFailure,
	clearTransportFeatureFailure,
	describeFeatureFailure,
	describeServerFeatureFailure,
	featureProjectRoot,
	resolveFeatureProjectRoot,
	rootScopedFeatureAuthority,
	isCancelledFeatureFailure,
	isOptionalObservationFailure,
	isTransportFeatureFailure,
	resolveProjectFeatureAuthority,
} from './shared/featureQueryAuthority';
import { isConnectionReconnecting } from './shared/connections/connectionRegistry';
import { composeProjectTerminalClientContext } from './shared/projectTerminalClientContext';
import { shouldParkOffscreenTerminals } from './components/terminalParking';
import {
	useSoftwareKeyboardVisible,
	useTouchScreen,
} from './components/softwareKeyboard';
import { RemotePairingModal } from './shared/RemotePairingModal';
import {
	adaptServerAgentSnapshot,
	subscribeServerAgentSnapshots,
} from './shared/rendererAgentConnection';
import { recordBoundedRendererRender } from './shared/renderLoopGuard';
import {
	hasTerminalPresentation,
	isReservedWorkspaceProject,
	projectReorderInOwnView,
	type ServerWorkspaceFolder,
	type ServerWorkspacePanel,
} from './shared/serverWorkspaceReconciliation';
import {
	TerminalTitleStoreContext,
	useWorkspaceProjectSlice,
	useWorkspaceSelection,
} from './shared/useWorkspaceProjection';
import { sameJsonValue } from './shared/workspaceProjection';
import { changedTerminalAppearance } from './workspace/unchangedPresentation';
import {
	WorkspaceSplitLayout,
} from './shared/WorkspaceSplitLayout';
import {
	type TerminalActivityEvaluation,
	TerminalActivityStore,
} from './terminalActivityStore';
import {
	defaultTerminalSettings,
	resolveTerminalTheme,
	themeForAppearance,
} from './terminalSettings';
import type {
	AgentState,
	AgentStatusEntry,
	AgentStatusSnapshot,
} from './types/agentStatus';
import type { FileViewerMode } from './types/fileViewer';
import type { MacroDefinition, MacroFieldValue } from './types/macros';
import { useFilePathDrop } from './components/macros/useFilePathDrop';
import type {
	FoldersColumnTabId,
	SidebarGroupId,
	SidebarPanelId,
	SidebarSettings,
} from './types/settings';
import type {
	AiTabMetadataTarget,
	AppCommand,
	AppUpdateStatus,
	FileSearchResult,
	QuickPushAction,
	TerminalRecordingStartMetadata,
	TerminalRecordingState,
	WorktreePanelStatus,
} from './types/terminay';
import {
	confirmTerminalClose,
	observeTerminalClosePreflight,
} from './workspace/closeProtection';
import { settleUnsavedFiles, type UnsavedFile } from './workspace/unsavedFiles';
import { retainedDraftFiles } from './services/fileViewer/retainedDrafts';
import { FileExplorerTree } from './workspace/FileExplorerTree';
import { requestFrameOrTimeout } from './workspace/frameOrTimeout';
import {
	createTerminalNoteSync,
	decideTerminalNoteReconcile,
	type TerminalNoteSync,
} from './workspace/terminalNoteSync';
import {
	Button,
	CardPart,
	Choice,
	Code,
	DialogActions,
	Field,
	Form,
	Menu,
	type MenuItem,
	Popup,
	SidebarToggle,
	SwitchRow,
	Text,
} from '@terminay/design-system';
import { shellProfileSourceLabel } from './components/shellProfileSource';
import { ApplicationMenuButton } from './workspace/ApplicationMenuButton';
import {
	CompactChromeRow,
	type CompactTitle,
} from './workspace/CompactChromeRow';
import {
	type CompactHomeSectionItem,
	CompactSwitcher,
} from './workspace/CompactSwitcher';
import { serverRows } from './workspace/ConnectionsControl';
import type {
	CompactSwitcherFolderGroup,
	CompactSwitcherPanelRow,
	CompactSwitcherProjectGroup,
} from './workspace/compactSwitcherModel';
import { buildCompactSwitcherGroups } from './workspace/compactSwitcherModel';
import type { HomeFrontTab } from './workspace/HomeWorkspace';
import { useWhatsNew, whatsNewStore } from './workspace/whatsNew/latestWhatsNew';
import { ProjectTabList } from './workspace/ProjectTabList';
import {
	createProjectAcrossReconnects,
	isConnectionLoss,
	type ResynchronisedProject,
} from './workspace/projectCreationRecovery';
import {
	createPresentationPasses,
	type PresentationPasses,
} from './workspace/presentationPasses';
import { newProjectCreateRequest } from './workspace/projectCreationRequest';
import { projectAwaitsStartChoice } from './workspace/projectStart';
import { ProjectStartChooser } from './workspace/ProjectStartChooser';
import { NoRootFolderState } from './workspace/NoRootFolderState';
import { RootFolderBrowser } from './workspace/RootFolderBrowser';
import { useCompactChrome } from './workspace/useCompactChrome';
import {
	createProjectTab,
	isProjectFoldersTreeOpenOnDevice,
	type ProjectTab,
	collapsedFoldersAfterToggle,
	projectCollapsedFoldersOnDevice,
	projectFoldersColumnTabOnDevice,
	projectSidebarVisibilityKey,
	withProjectCollapsedFolders,
	withProjectFoldersColumnTab,
	withProjectFoldersTreeVisibility,
	withProjectSidebarActiveGroup,
	withProjectSidebarVisibility,
} from './workspace/projectTabModel';
import { generalFolderIdOf } from './workspace/folderTreeModel';
import {
	activeSessionMemoryKey,
	commandFolderId,
	type FolderInventories,
	folderFronts,
	FolderWorkspaceRegistry,
	folderIdOfInventoryPanel,
	folderOfSession,
	foldersToMount,
	folderWorkspaceKey,
	mergeProjectInventories,
	projectHoldsNoPanels,
	terminalToFollowOutOfDeletedFolder,
	withFolderInventory,
} from './workspace/folderWorkspaces';
import {
	holdTerminalFocus,
	keysAreFree,
} from './workspace/terminalFocusHold';
import {
	activePanelIdFromInventory,
	buildProjectFolderTree,
	folderNameFromStatus,
} from './workspace/folderTreeSources';
import {
	type FolderTerminalCapture,
	type FrontPanelHistory,
	recordFrontPanel,
	wasLookingAt,
} from './workspace/folderCapture';
import { folderChanges, isGitProject } from './workspace/folderWorktree';
import { ProjectTabPeek } from './workspace/ProjectTabPeek';
import { openTerminalTabMenuOnceDrawn } from './workspace/terminalTabMenu';
import { useFolderCaptureEvents } from './workspace/useFolderCaptureEvents';
import {
	type FolderMenuOrigin,
	useFolderMenuController,
} from './workspace/useFolderMenuController';
import {
	composeProjectTabs,
	type ComposedProjectTab,
	panelMoveTargets,
	projectTabAcceptsTerminalDrop,
	projectTabSourceFor,
	shouldNameServers,
} from './workspace/projectTabComposition';
import { useConnectionProjectTabs } from './workspace/useConnectionProjectTabs';
import {
	agentBadgesForOtherServers,
	useConnectionAgentSnapshots,
} from './workspace/useConnectionAgentSnapshots';
import {
	useConnections,
	useServerConnection,
} from './shared/connections/ConnectionsContext';
import {
	type CompositionTabHandle,
	compositionTabKey,
	insertCompositionTabBefore,
	parseCompositionTabKey,
} from './shared/connections/composition';
import {
	type ConnectionSwitcherEntry,
	RemoteAccessConnectionMenu,
} from './workspace/RemoteAccessConnectionMenu';
import {
	type ActivityCountBadge,
	formatActivityCount,
	summarizeActivityBadge,
} from './workspace/activityCountBadge';
import {
	buildTerminalActivityOverview,
	CompactNotifications,
	TerminalActivityOverview,
	type TerminalActivityOverviewItem,
} from './workspace/TerminalActivityOverview';
import {
	botUnreadCounts,
	botUnreadLabel,
	publishedNotificationItems,
} from './workspace/publishedNotifications';
import {
	bindPushHost,
	boundedNotificationCount,
	findNotificationTargetPanel,
	HELD_NOTIFICATION_TARGET_MS,
	type HeldNotificationTarget,
	maySessionReportCount,
	readSessionNotificationsHost,
	stepHeldNotificationTarget,
} from './workspace/pushHost';
import { usePublishedNotifications } from './workspace/usePublishedNotifications';
import { ServerUpgradeDialog } from './workspace/ServerUpgradeDialog';
import { ServerUpgradeMenuRows } from './workspace/ServerUpgradeMenuRows';
import { withSavedFileNotifications } from './workspace/savedFileNotifications';
import { withServerUpgradeNotifications } from './workspace/serverUpgradeNotifications';
import { useServerUpgrades } from './workspace/useServerUpgrades';
import {
	savedFileNotifications,
	useSavedFileNotifications,
} from './workspace/useSavedFileNotifications';
import {
	desktopTabs,
	desktopTabsIn,
	newDesktopTabId,
	SERVER_DESKTOP_PANEL_COMPONENT,
	SERVER_DESKTOP_TAB_COMPONENT,
	useDesktopTabs,
} from './workspace/serverDesktop/desktopTabs';
import { ServerDesktopHubProvider } from './workspace/serverDesktop/ServerDesktopHub';
import {
	type DesktopTabLocation,
	ServerDesktopDropdown,
	type ServerDesktopPlaces,
	ServerDesktopPlacesContext,
	ServerDesktopTabView,
} from './workspace/serverDesktop/ServerDesktopSurfaces';
import {
	ServerDesktopPanel,
	type ServerDesktopPanelParams,
	ServerDesktopTabChip,
} from './workspace/serverDesktop/ServerDesktopTab';
import {
	ServerDesktopButton,
	type ServerDesktopMoveTarget,
} from './workspace/serverDesktop/ServerDesktopViews';
import { serverDesktopButtonLabel } from './workspace/serverDesktop/serverDesktopModel';
import { HeaderPopup } from './workspace/HeaderPopup';
import {
	areTerminalActivityIndicatorsEnabled,
	buildProjectInventoryEntries,
	serverActivityPresentationState,
	getEffectiveTerminalTabColor,
	type InventoryPanelParams,
	type InventoryPanelSource,
	type PanelTabAppearance,
	selectNotableEntries,
	type WorkspaceInventoryEntry,
	type WorkspaceInventoryWorktreeFacts,
	worktreeFactsFromProperties,
} from './workspace/workspaceInventory';
import {
	activateTerminalPanel,
	findTerminalFocusTarget,
	findTerminalPanel,
	getActiveTerminalSessionId,
	saveActiveDockviewPanel,
} from './workspace/terminalDockviewCommands';
import {
	exportProjectPresentationsForMove,
	exportTerminalPresentationForMove,
	type MovedProject,
	type MovedTerminalTab,
	terminalRecordingParameters,
} from './workspace/terminalTransferOrchestration';
import {
	terminalTitleDraft,
	terminalTitleSubmission,
} from './workspace/terminalTitleEdit';
import { useDictationController } from './workspace/useDictationController';
import { useDockviewPanelLifecycle } from './workspace/useDockviewPanelLifecycle';
import { shouldAutoExpandDocumentationPane } from './workspace/documentationAutoExpand';
import { useDocumentationController } from './workspace/useDocumentationController';
import { useFileExplorerController } from './workspace/useFileExplorerController';
import {
	type GitPushMenuTarget,
	useGitPushMenuController,
} from './workspace/useGitPushMenuController';
import { useMacroLauncherController } from './workspace/useMacroLauncherController';
import { useMacroRunController } from './workspace/useMacroRunController';
import { useProjectCollection } from './workspace/useProjectCollection';
import { WorkspaceDashboard } from './workspace/WorkspaceDashboard';
import type {
	AutomationsData,
	AutomationsSectionServer,
} from './workspace/automations/AutomationPanels';
import {
	automationsOnShow,
	describeTrigger as describeAutomationTrigger,
	nextRunAt as nextAutomationRunAt,
	overviewOutcome as automationOverviewOutcome,
	selectAutomationServer,
} from './workspace/automations/automationsModel';
import { MissedRunsNotice } from './workspace/automations/MissedRunsNotice';
import {
	McpApprovalsContext,
	useServerMcpApprovals,
} from './workspace/mcpApprovals/useServerMcpApprovals';
import {
	APP_WINDOW_LAYOUT_EVENT,
	AppWindowHost,
} from './workspace/appWindows/AppWindowHost';
import {
	AppWindowsContext,
	useServerAppWindows,
} from './workspace/appWindows/useServerAppWindows';
import { useWorkflowCommands } from './workspace/workflows/commandBarWorkflows';
import {
	useServerWorkflows,
	WorkflowsContext,
} from './workspace/workflows/useServerWorkflows';
import { PullRequestFactsContext } from './workspace/workflows/WorkflowEmbed';
import { pullRequestFacts } from './workspace/workflows/workflowPullRequestModel';
import { WorkflowsHome } from './workspace/workflows/WorkflowsHome';
import {
	buildWorkflowRows,
	needsYouCount,
} from './workspace/workflows/workflowsHomeModel';
import {
	type AutomationConnectionEntry,
	useServerAutomations,
} from './workspace/automations/useServerAutomations';
import type { BotActionReveal } from './workspace/bots/botActions';
import { BotAttachmentPreview } from './workspace/bots/BotAttachmentPreview';
import { BotTab } from './workspace/bots/BotTab';
import { MessageTerminalProvider } from './workspace/bots/MessageTerminal';
import { resolveMessageTerminal } from './workspace/bots/messageTerminalTarget';
import { BotsSection } from './workspace/bots/BotsSection';
import { BotTabIcon, BotsSidebarList } from './workspace/bots/BotsSidebarList';
import { requestNewBot } from './workspace/bots/botFocus';
import {
	bookmarkTitle,
	withoutHeldBookmarks,
} from './workspace/bots/bookmarksModel';
import { useBotBookmarks } from './workspace/bots/useBotBookmarks';
import { botEntries, useServerBots } from './workspace/bots/useServerBots';
import {
	HomeOverview,
	type HomeOverviewAutomationTarget,
	type HomeWidgetActions,
} from './workspace/HomeOverview';
import {
	useHomeDashboardLayout,
	useHomeRecordings,
} from './workspace/useHomeOverviewState';
import type { HomeDashboardSettings } from './types/settings';
import {
	type HomeComposedSection,
	HomeWorkspace,
	type HomeWorkspaceHandle,
} from './workspace/HomeWorkspace';
import { HOME_SECTIONS, type HomeSection } from './workspace/homeSection.ts';
import {
	type CommandBarItem,
	CommandBarDialog,
	commandBarPlaceItems,
	filterCommandBarItems,
	macroCommandGroup,
	orderMacrosByCategory,
	useCommandBarNavigation,
	ViewCommandBar,
} from './workspace/CommandBar';
import {
	type CommandBarMessageSearch,
	type CommandBarMessageServer,
	CommandBarMessageSearchProvider,
	SEARCHING_MESSAGES,
	useCommandBarMessages,
} from './workspace/commandBarMessages';
import { buildCrossServerDashboardGroups } from './workspace/crossServerRows';
import {
	type HomeSearchAutomation,
	type HomeSearchBookmark,
	type HomeSearchBot,
	type HomeSearchResult,
	searchHome,
} from './workspace/homeSearchModel';
import { buildHomeOverview } from './workspace/homeOverviewModel';
import {
	COMPACT_SHELL_LAUNCHER,
	recallCompactLauncher,
	recallHomeSidebarVisible,
	recallSelectedFolder,
	rememberCompactLauncher,
	rememberHomeSidebarVisible,
	rememberSelectedFolder,
} from './workspace/localViewState';

/** A project on another server has no collapse this device knows of. */
const NO_COLLAPSED_FOLDERS: ReadonlySet<string> = new Set();
const NO_FOLDER_INVENTORIES: FolderInventories = Object.freeze({});
import {
	useWorkspaceViewController,
	type WorkspaceViewWindow,
} from './workspace/useWorkspaceViewController';
import { pathInsideRoot } from './workspace/workspaceView';
import {
	elsewhereTerminals,
	findElsewhereAgentPanel,
	findElsewherePanel,
	workspaceSurfaceSources,
} from './workspace/elsewhereTerminals';
import { useRememberedColumnWidth } from './workspace/useRememberedColumnWidth';
import {
	type DashboardActivation,
	type DashboardAgent,
	type DashboardRow,
	resolveAgentActivation,
	resolveDashboardActivation,
} from './workspace/dashboardRows';
import type { DashboardServerSource } from './workspace/crossServerRows';
import { useProjectEditor } from './workspace/useProjectEditor';
import { useProjectTabTransfer } from './workspace/useProjectTabTransfer';
import { useProjectTerminalCwd } from './workspace/useProjectTerminalCwd';
import { useRemoteAccessController } from './workspace/useRemoteAccessController';
import { shouldAcknowledgeInteractedActivity } from './workspace/terminalActivityAcknowledgement';
import { useTerminalActivityController } from './workspace/useTerminalActivityController';
import { useTerminalAdoptionController } from './workspace/useTerminalAdoptionController';
import {
	scheduleCreatedTerminalFocus,
	useTerminalCreationController,
} from './workspace/useTerminalCreationController';
import {
	type TerminalTabDrag,
	useTerminalDockviewWindowController,
} from './workspace/useTerminalDockviewWindowController';
import { useTerminalRecordingController } from './workspace/useTerminalRecordingController';
import { useTerminalSwitcherController } from './workspace/useTerminalSwitcherController';
import './App.css';
import { recordBootstrapDiagnostic } from './shared/rendererDiagnostics';

type GitPushAgentAction = QuickPushAction;
type GitPushAgentActionGroup = 'current' | 'new' | 'default';

type PendingProjectCreation = Readonly<{
	initialActiveProjectId: string;
	projectId?: string;
	tab: ProjectTab;
}>;

const GIT_PUSH_AGENT_ACTIONS: Array<{
	action: GitPushAgentAction;
	group: GitPushAgentActionGroup;
	label: string;
	task: string;
	quickPush?: boolean;
}> = [
	{
		action: 'current',
		group: 'current',
		label: 'Push to current branch',
		task: 'Commit all of my current changes and push them to the current branch.',
		quickPush: true,
	},
	{
		action: 'current-pr',
		group: 'current',
		label: 'Push to current branch + create PR',
		task: 'Commit all of my current changes, push them to the current branch, and open a pull request.',
		quickPush: true,
	},
	{
		action: 'new',
		group: 'new',
		label: 'Push to new branch',
		task: 'Commit all of my current changes onto a new, descriptively named branch and push it.',
		quickPush: true,
	},
	{
		action: 'new-pr',
		group: 'new',
		label: 'Push to new branch + create PR',
		task: 'Commit all of my current changes onto a new, descriptively named branch, push it, and open a pull request.',
		quickPush: true,
	},
	{
		action: 'default',
		group: 'default',
		label: 'Push to default branch',
		task: 'Commit all of my current changes onto the default branch and push it.',
		quickPush: true,
	},
];

function formatGitPushBranchLabel(branch: string | null | undefined): string {
	return branch?.trim() || 'unknown';
}

function getGitPushActionIcon(action: GitPushAgentAction): ReactNode {
	if (action === 'new') {
		return <GitBranchPlus size={14} aria-hidden="true" />;
	}

	if (action === 'current-pr' || action === 'new-pr') {
		return <GitPullRequestArrow size={14} aria-hidden="true" />;
	}

	return <GitBranch size={14} aria-hidden="true" />;
}

function buildGitPushMenuItems(options: {
	target: GitPushMenuTarget;
	onLaunchAgent: (
		action: GitPushAgentAction,
		target: GitPushMenuTarget,
	) => void;
}): ContextMenuItem[] {
	const { target, onLaunchAgent } = options;
	const currentBranch = formatGitPushBranchLabel(target.branch);
	const defaultBranch = formatGitPushBranchLabel(
		target.defaultBranch ?? 'main',
	);

	const headings: Record<GitPushAgentActionGroup, string> = {
		current: `Current Branch (${currentBranch})`,
		new: 'New Branch',
		default: `Default Branch (${defaultBranch})`,
	};
	const items: ContextMenuItem[] = [];

	for (const group of [
		'current',
		'new',
		'default',
	] as GitPushAgentActionGroup[]) {
		if (items.length > 0) {
			items.push({ key: `${group}-separator`, label: '', separator: true });
		}
		items.push({
			key: `${group}-heading`,
			label: headings[group],
			heading: true,
		});

		for (const entry of GIT_PUSH_AGENT_ACTIONS.filter(
			(action) => action.group === group,
		)) {
			items.push({
				key: entry.action,
				label: entry.label,
				icon: getGitPushActionIcon(entry.action),
				onClick: () => onLaunchAgent(entry.action, target),
			});
		}
	}

	return items;
}

function buildGitPushAgentPrompt(
	template: string,
	task: string,
	branch: string | null | undefined,
	defaultBranch: string | null | undefined,
): string {
	const safeBranch = branch?.trim() ? branch.trim() : 'the current branch';
	const safeDefaultBranch = defaultBranch?.trim()
		? defaultBranch.trim()
		: 'the default branch';
	const withTask = template.includes('{{task}}')
		? template.replace(/\{\{task\}\}/g, () => task)
		: `${template.trim()}\n\nTask: ${task}`;
	return withTask
		.replace(/\{\{branch\}\}/g, () => safeBranch)
		.replace(/\{\{defaultBranch\}\}/g, () => safeDefaultBranch);
}

function buildGitPushAgentCommand(
	provider: 'codex' | 'claudeCode',
	model: string,
	prompt: string,
): string {
	const binary = provider === 'claudeCode' ? 'claude' : 'codex';
	const trimmedModel = model.trim();
	const modelFlag = trimmedModel ? ` --model ${trimmedModel}` : '';
	const quotedPrompt = `'${prompt.replace(/'/g, "'\\''")}'`;
	return `${binary}${modelFlag} ${quotedPrompt}`;
}

/** The key a read-only grant tab is found by in a folder's file map. */
function grantPanelKey(filePath: string): string {
	return `grant:${filePath}`;
}

/** The directory a file is in, on either separator. */
function parentDirectory(filePath: string): string {
	const index = Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\'));
	if (index < 0) return '.';
	return index === 0 ? filePath.slice(0, 1) : filePath.slice(0, index);
}

function withOpenFileTab(
	context: TerminalPanelClientContextValue,
	openFileTab: NonNullable<TerminalPanelClientContextValue['openFileTab']>,
): TerminalPanelClientContextValue {
	return { ...context, openFileTab };
}

type OpenFileOptions = {
	initialMode?: FileViewerMode;
	/** A terminal-path read grant: the tab is read-only (ADR-0160). */
	grantId?: string;
};

type ProjectWorkspaceHandle = {
	acceptMovedTerminal: (
		terminal: MovedTerminalTab,
		options?: { activate?: boolean },
	) => boolean;
	acceptServerTerminal: (
		panel: ServerWorkspacePanel,
		sessionId: string,
		terminalSessionStatus: 'running' | 'exited' | 'interrupted',
	) => boolean;
	/**
	 * `canHandOver` says whether the workspace that now owns a panel can take
	 * its presentation. A panel that has left this folder is let go only once
	 * it can, so a terminal is never without a workspace presenting it.
	 */
	reconcileServerPanels: (
		panels: readonly ServerWorkspacePanel[],
		canHandOver?: (panel: ServerWorkspacePanel) => boolean,
	) => void;
	activatePanel: (panelId: string) => void;
	activateTerminal: (
		panelId: string,
		sessionId: string,
		options?: { keepError?: boolean },
	) => void;
	/** Acknowledge a terminal exactly as selecting its tab does, without selecting it. */
	acknowledgeTerminal: (sessionId: string) => void;
	executeCommand: (command: AppCommand) => Promise<void>;
	/**
	 * `handOver` marks a move this device did not ask for: the server placed
	 * the terminal elsewhere. Its departure from the front is then not this
	 * user's choice of the tab that replaces it.
	 */
	exportTerminalForMove: (
		panelId: string,
		options?: { handOver?: boolean },
	) => MovedTerminalTab | null;
	/**
	 * Export every terminal in this project for a cross-window move, flagging
	 * their sessions as "moving" so the later workspace unmount does not kill the
	 * live PTYs. Does not remove the project — the caller does that once the
	 * sessions have been re-homed to the receiving window.
	 */
	exportProjectForMove: () => MovedProject | null;
	focusActiveTerminal: () => void;
	/** True once this workspace's panel host exists and can be given a panel. */
	isReady: () => boolean;
	/** True when the given terminal session lives in this workspace's project. */
	ownsControlSession: (sessionId: string) => boolean;
	/** The session behind one of this workspace's terminal panels, if any. */
	terminalSessionForPanel: (panelId: string) => string | undefined;
	/** The panel through which this workspace presents a session, if any. */
	terminalPanelForSession: (sessionId: string) => string | undefined;
	/** Show a failure in this project's own error banner. */
	reportError: (message: string) => void;
	/**
	 * Close one of this workspace's panels as closing its tab does: with close
	 * protection for a busy terminal and a save for an unsaved document. It
	 * resolves once the panel has closed or the user has kept it. `confirmed`
	 * is for a caller that has already asked, and skips close protection.
	 * Unsaved file edits are asked about unless `discardUnsaved` says the caller
	 * has settled them.
	 */
	requestClosePanel: (
		panelId: string,
		options?: { confirmed?: boolean; discardUnsaved?: boolean },
	) => Promise<void>;
	/** This workspace's file panels with unsaved edits, by panel id. */
	unsavedFiles: () => (UnsavedFile & {
		panelId: string;
		/** Keep these edits out of the retained drafts: the panel is closing. */
		discard: () => void;
	})[];
	/** Put every autosaving view's pending edits on disk. Resolves the id of
	 * the first panel that could not, having said why. */
	flushAutosaves: () => Promise<string | undefined>;
	/** Create a terminal in this workspace's folder, starting in its root. */
	openShellAtFolderRoot: () => Promise<void>;
	/** Create a terminal in this workspace's folder that starts a launcher's
	 * program, as New terminal does otherwise (ADR-0073). */
	launchTerminal: (launcherId: string) => Promise<void>;
	/** Create a terminal in this folder for Start work or Review with agent:
	 * a launcher with its prompt, or a shell. Resolves whether it was created. */
	startForgeTerminal: (
		launcher: Readonly<{ launcherId: string; prompt: string }> | undefined,
	) => Promise<boolean>;
	/** The repository's worktree listing as this workspace last read it. */
	worktreeStatus: () => WorktreePanelStatus | null;
	/** This workspace's panes, for an MCP agent's view request (ADR-0070). */
	viewApi: () => DockviewApi | null;
	/** Open a file tab for a path inside this folder's root, or read-only
	 * through a grant the server issued for it (ADR-0212); its tab id, or
	 * undefined when it did not open. */
	openFileTab: (
		path: string,
		options?: { readonly grantId?: string },
	) => Promise<string | undefined>;
	/** A folder of this project's context menu: its entries and how to run
	 * one, as the Folders tree offers them. */
	folderMenu: (folderId: string) =>
		| Readonly<{
				entries: readonly FolderMenuEntry[];
				run: (action: FolderMenuActionId, origin: FolderMenuOrigin) => void;
		  }>
		| undefined;
};

type ProjectWorkspaceProps = {
	/** This workspace's panel host now exists and can be given a panel. */
	onWorkspaceReady: () => void;
	auxiliaryRoutes: AuxiliaryRouteController;
	isActive: boolean;
	isMac: boolean;
	macros: MacroDefinition[];
	macroCategories: readonly string[];
	onAddProject: () => Promise<void>;
	onShowTabs: () => void;
	/** Recordings live in Home, so a project hands this one back up too. */
	onShowRecordings: () => void;
	/** Workflows live in Home too. */
	onShowWorkflows: () => void;
	/** Closing the tab in front with no tab open closes the project, when no
	 * folder of it holds a panel either. */
	onCloseActiveWithNoPanel: (projectId: string) => void;
	/** The places the Command Bar offers for what has been typed. */
	searchPlaces: (query: string) => readonly CommandBarItem[];
	/** Toggles the device-local status bar; a window-wide preference. */
	onToggleStatusBar: () => void;
	isStatusBarVisible: boolean;
	/** Where the active project renders its focused-terminal summary. */
	statusBarSlot: HTMLElement | null;
	onEditProject: (projectId: string) => Promise<void>;
	onMoveTerminalToProject: (
		sourceProjectId: string,
		panelId: string,
		targetProjectId: string,
	) => void;
	/** Move a terminal to another folder of this project. */
	onMoveTerminalToFolder: (
		projectId: string,
		panelId: string,
		targetFolderId: string,
	) => void;
	onPopoutProject: (projectId: string) => Promise<void>;
	/** A terminal tab of this project started being dragged, or a drag ended. */
	onTerminalTabDrag?: (projectId: string, drag: TerminalTabDrag | null) => void;
	onWorkspaceInventoryChange: (
		projectId: string,
		folderId: string,
		entries: WorkspaceInventoryEntry[],
	) => void;
	/** This workspace read its repository's worktree listing again. The
	 * compact switcher names linked folders by branch from that listing, and
	 * reads it through the handle, so it has to be told to look again. */
	onWorktreeStatusChange?: () => void;
	/**
	 * The folder this workspace presents. A workspace is exactly one folder
	 * scope: its panel area, its Files pane, and its new-terminal action all
	 * mean this folder, and it presents no panel of any other.
	 */
	folder: ServerWorkspaceFolder;
	/** Every panel of the project, whichever folder holds it: what the Folders
	 * tree and the Agents pane show beyond this workspace's own panels. */
	projectInventory: readonly WorkspaceInventoryEntry[];
	/** Device-local; the same for every folder of the project. */
	isFoldersTreeOpen: boolean;
	/** Device-local; the same for every project. */
	foldersTreeWidth: number;
	onFoldersTreeWidthCommit: (width: number) => void;
	/** Device-local; the same for every project. */
	sidebarWidth: number;
	onSidebarWidthCommit: (width: number) => void;
	/** The folders of this project the tree draws collapsed, on this device. */
	collapsedFolderIds: ReadonlySet<string>;
	/** The window's last Git listing per project, which a folder shown for the
	 * first time starts from. */
	gitListingMemory: GitListingMemory;
	onToggleFolderCollapsed: (projectId: string, folderId: string) => void;
	foldersColumnTab: FoldersColumnTabId;
	onFoldersColumnTabChange: (
		projectId: string,
		tabId: FoldersColumnTabId,
	) => void;
	/** The project's Tabs list search, kept above the folder's workspace so
	 * selecting a tab in another folder keeps it. */
	foldersColumnSearch: FoldersColumnSearch;
	foldersColumnMemory: FoldersColumnMemory;
	onFoldersColumnSearchChange: (
		projectId: string,
		search: FoldersColumnSearch,
	) => void;
	/** Where the compact switcher shows this project's agents while its Agents
	 * tab is open. Only the workspace in front draws into it. */
	compactAgentsHost?: HTMLElement | null;
	/** An agent's row was pressed in the compact switcher. */
	onCompactAgentActivated?: () => void;
	/** True while a terminal of this project is being dragged. */
	acceptsFolderTerminalDrop: boolean;
	onSelectFolder: (projectId: string, folderId: string) => void;
	/** Select a folder of this project and bring one of its panels to the front. */
	onActivateFolderPanel: (
		projectId: string,
		folderId: string,
		panelId: string,
	) => void;
	/** The terminal being dragged was released on a folder of this project. */
	onDropTerminalOnFolder: (projectId: string, folderId: string) => void;
	/** Accept or decline a folder's offer to take the terminal that created
	 * its worktree. The device that accepts follows the terminal there. */
	onAnswerFolderOffer: (
		projectId: string,
		folderId: string,
		answer: 'accept' | 'decline',
	) => void;
	/** Create a terminal in a folder of this project, starting in its root. */
	onOpenShellInFolder: (projectId: string, folderId: string) => void;
	/** Create a terminal in a folder of this project as New terminal does. */
	onNewTerminalInFolder: (projectId: string, folderId: string) => void;
	/** The launchers this project's server offers on a folder's New terminal row. */
	terminalLaunchers: readonly TerminalLauncherView[];
	/** Pull requests and issues for this project's left column (ADR-0106). */
	forge?: ProjectForgeContext;
	/** Create a terminal in a folder of this project that starts a launcher. */
	onLaunchTerminalInFolder: (
		projectId: string,
		folderId: string,
		launcherId: string,
	) => void;
	/** Close a panel of another folder's workspace the ordinary way. */
	onCloseFolderPanel: (
		projectId: string,
		folderId: string,
		panelId: string,
		options?: { confirmed?: boolean; discardUnsaved?: boolean },
	) => Promise<void>;
	onSettleUnsaved: (
		projectId: string,
		panelIds: readonly string[],
	) => Promise<boolean>;
	onCommitProjectSidebar: (
		projectId: string,
		patch: Partial<
			Pick<
				ProjectTab,
				| 'sidebarExplorerHeight'
				| 'sidebarAgentsHeight'
				| 'sidebarGitHeight'
				| 'sidebarDocumentationHeight'
			>
		>,
	) => Promise<void>;
	onUpdateProject: (projectId: string, updates: Partial<ProjectTab>) => void;
	agentStatusSnapshot: AgentStatusSnapshot;
	popoutUrl: string;
	project: ProjectTab;
	projects: ProjectTab[];
	/** Decided once by the shell; hides the panel tab strip at phone width. */
	isCompactChrome?: boolean;
	/** Window-wide registry so surfaces outside this project can read a buffer
	 * this window already renders. Never a protocol read. */
	sharedTerminalContextReaders?: MutableRefObject<
		Map<string, TerminalContextReader>
	>;
	/** Optional connection-scoped client used by migrated terminal panels. */
	terminalClientContext?: Omit<TerminalPanelClientContextValue, 'projectId'>;
	/** Terminals to reattach instead of seeding a fresh terminal (adopted project). */
	adoptedTerminals?: MovedTerminalTab[];
};

const DOCKVIEW_SASH_ACTIVITY_DEFER_MS = 300;
/** Home's chrome: a neutral slate, never any project's colour. */
const HOME_CHROME_COLOR = '#5f6b7e';
const PROJECT_DEACTIVATION_ACTIVITY_SETTLE_MS = 1_500;

/** Terminal input is delivered only to the matching server-backed panel
 * attachment.  The renderer never falls back to a host-side terminal IPC
 * channel when a panel is unavailable. */
/** What a project's left column needs for its forge tabs. */
type ProjectForgeContext = Readonly<{
	client: NonNullable<ReturnType<typeof useForgeClient>>;
	claims: readonly ForgeClaimView[];
	bound: boolean;
	environment: ForgeEnvironment;
	openInHome: (focus: Omit<ForgeHomeFocus, 'nonce'>) => void;
}>;
const NO_FORGE_CLAIMS: readonly ForgeClaimView[] = Object.freeze([]);
const NO_FORGE_ENVIRONMENT: ForgeEnvironment = {
	projects: [],
	claims: new Map(),
	launchers: [],
	canWrite: false,
	displayNames: new Map(),
	actions: {
		openWorktree: () => undefined,
		planWorktree: async () => {
			throw new Error('Pull requests and issues are unavailable.');
		},
		openInWorktree: async () => ({
			ok: false,
			message: 'Pull requests and issues are unavailable.',
		}),
		openExternal: () => undefined,
		openSettings: () => undefined,
	},
};

function sendTerminalPanelInput(sessionId: string, data: string): void {
	if (!sessionId || data.length === 0) return;
	window.dispatchEvent(
		new CustomEvent(TERMINAL_PANEL_INPUT_EVENT, {
			detail: { data, sessionId },
		}),
	);
}

/** Presentation only: canonical activity has already been reduced by the
 * server. This mapping must not infer a transition or write local state. */
function serverActivityEvaluation(
	snapshot: ActivitySessionSnapshot,
): TerminalActivityEvaluation {
	return { nextDeadline: null, state: serverActivityPresentationState(snapshot) };
}

function clamp(value: number, min: number, max: number): number {
	return Math.min(Math.max(value, min), max);
}

function isAgentAttentionState(state: AgentState): boolean {
	return state === 'waiting' || state === 'blocked';
}

function ModalBackdrop({
	children,
	onClose,
}: {
	children: ReactNode;
	onClose: () => void;
}) {
	const pointerStartedOnBackdropRef = useRef(false);

	return (
		<div
			className="project-edit-modal-backdrop"
			onMouseDown={(event) => {
				pointerStartedOnBackdropRef.current =
					event.target === event.currentTarget;
			}}
			onMouseUp={(event) => {
				const shouldClose =
					pointerStartedOnBackdropRef.current &&
					event.target === event.currentTarget;
				pointerStartedOnBackdropRef.current = false;

				if (shouldClose) {
					onClose();
				}
			}}
		>
			{children}
		</div>
	);
}

function ModalTitlebar({
	title,
	titleId,
	onClose,
	onMouseDown,
}: {
	title: string;
	titleId: string;
	onClose: () => void;
	onMouseDown?: (event: MouseEvent<HTMLDivElement>) => void;
}) {
	return (
		<div className="project-edit-modal-titlebar" onMouseDown={onMouseDown}>
			<h2 id={titleId} className="project-edit-modal-title">
				{title}
			</h2>
			<button
				type="button"
				className="project-edit-modal-close"
				onClick={onClose}
				aria-label={`Close ${title}`}
				title={`Close ${title}`}
			>
				<svg
					aria-hidden="true"
					width="12"
					height="12"
					viewBox="0 0 12 12"
					fill="none"
					xmlns="http://www.w3.org/2000/svg"
				>
					<path
						d="M9 3L3 9M3 3L9 9"
						stroke="currentColor"
						strokeWidth="1.8"
						strokeLinecap="round"
						strokeLinejoin="round"
					/>
				</svg>
			</button>
		</div>
	);
}

type MacroFileFieldInputProps = {
	fileViewerClient?: FileViewerClient;
	id?: string;
	/** Spoken name, when no label element points at the input. */
	label?: string;
	name?: string;
	onChange: (value: string) => void;
	placeholder: string;
	projectId: string;
	projectRoot: string;
	rootPath: string;
	value: string;
};

const MacroFileFieldInput = forwardRef<
	HTMLInputElement,
	MacroFileFieldInputProps
>(
	(
		{
			fileViewerClient,
			id,
			label,
			name,
			onChange,
			placeholder,
			projectId,
			projectRoot,
			rootPath,
			value,
		},
		ref,
	) => {
		const [suggestions, setSuggestions] = useState<FileSearchResult[]>([]);
		const [highlightedIndex, setHighlightedIndex] = useState(0);
		const [isOpen, setIsOpen] = useState(false);
		const [isLoading, setIsLoading] = useState(false);
		const requestIdRef = useRef(0);
		const normalizedValue = value.trim();
		// A dropped or pasted file supplies its path as the value. The search
		// menu stays closed: the path is already complete.
		const pathDrop = useFilePathDrop(
			useCallback(
				(path: string) => {
					onChange(path);
					setIsOpen(false);
				},
				[onChange],
			),
		);

		useEffect(() => {
			requestIdRef.current += 1;
			const requestId = requestIdRef.current;

			if (!isOpen || normalizedValue.length === 0 || !rootPath.trim()) {
				setSuggestions([]);
				setIsLoading(false);
				return;
			}

			setIsLoading(true);
			const timeoutId = window.setTimeout(() => {
				if (fileViewerClient === undefined) {
					setSuggestions([]);
					setIsLoading(false);
					return;
				}
				void fileViewerClient
					.searchFolder(
						getPathRelativeToRoot(rootPath, projectRoot),
						normalizedValue,
						projectId,
						{ limit: 60 },
					)
					.then((results) => {
						if (requestIdRef.current !== requestId) {
							return;
						}

						setSuggestions(
							results.results.map((entry) => ({
								isDirectory: entry.kind === 'directory',
								path: joinFileExplorerPath(projectRoot, entry.relativePath),
								relativePath: entry.relativePath,
							})),
						);
						setHighlightedIndex(0);
					})
					.catch(() => {
						if (requestIdRef.current === requestId) {
							setSuggestions([]);
						}
					})
					.finally(() => {
						if (requestIdRef.current === requestId) {
							setIsLoading(false);
						}
					});
			}, 120);

			return () => {
				window.clearTimeout(timeoutId);
			};
		}, [
			fileViewerClient,
			isOpen,
			normalizedValue,
			projectId,
			projectRoot,
			rootPath,
		]);

		const commitSuggestion = useCallback(
			(result: FileSearchResult) => {
				onChange(result.relativePath);
				setSuggestions([]);
				setHighlightedIndex(0);
				setIsOpen(result.isDirectory);
			},
			[onChange],
		);

		const handleKeyDown = useCallback(
			(event: ReactKeyboardEvent<HTMLInputElement>) => {
				if (event.key === 'ArrowDown') {
					event.preventDefault();
					setIsOpen(true);
					setHighlightedIndex((current) =>
						suggestions.length === 0 ? 0 : (current + 1) % suggestions.length,
					);
					return;
				}

				if (event.key === 'ArrowUp') {
					event.preventDefault();
					setIsOpen(true);
					setHighlightedIndex((current) =>
						suggestions.length === 0
							? 0
							: (current - 1 + suggestions.length) % suggestions.length,
					);
					return;
				}

				if (
					(event.key === 'Enter' || event.key === 'Tab') &&
					isOpen &&
					suggestions[highlightedIndex]
				) {
					event.preventDefault();
					commitSuggestion(suggestions[highlightedIndex]);
					return;
				}

				if (event.key === 'Escape' && isOpen) {
					event.stopPropagation();
					setIsOpen(false);
				}
			},
			[commitSuggestion, highlightedIndex, isOpen, suggestions],
		);

		return (
			<div
				className={`macro-file-field${pathDrop.isDragOver ? ' macro-file-field--over' : ''}`}
				{...pathDrop.handlers}
			>
				<input
					id={id}
					ref={ref}
					className="tds-input"
					aria-label={label}
					name={name}
					type="text"
					value={value}
					placeholder={
						placeholder || 'Type a path, paste one, or drop a file here'
					}
					onChange={(event) => {
						pathDrop.clearNotice();
						onChange(event.target.value);
						setIsOpen(true);
					}}
					onFocus={() => setIsOpen(true)}
					onBlur={() => {
						window.setTimeout(() => setIsOpen(false), 100);
					}}
					onKeyDown={handleKeyDown}
					spellCheck={false}
					autoComplete="off"
				/>
				{pathDrop.notice !== null ? (
					<p className="macro-file-field-notice" role="status">
						{pathDrop.notice}
					</p>
				) : null}
				{isOpen && normalizedValue.length > 0 ? (
					<div className="macro-file-field-menu" role="listbox">
						{isLoading ? (
							<div className="macro-file-field-empty">Searching files…</div>
						) : suggestions.length === 0 ? (
							<div className="macro-file-field-empty">No matching files</div>
						) : (
							suggestions.map((result, index) => (
								<button
									key={result.path}
									type="button"
									className={`macro-file-field-option${index === highlightedIndex ? ' macro-file-field-option--active' : ''}`}
									onMouseDown={(event) => event.preventDefault()}
									onMouseEnter={() => setHighlightedIndex(index)}
									onClick={() => commitSuggestion(result)}
									role="option"
									aria-selected={index === highlightedIndex}
								>
									{result.relativePath}
								</button>
							))
						)}
					</div>
				) : null}
			</div>
		);
	},
);

MacroFileFieldInput.displayName = 'MacroFileFieldInput';

const NO_TERMINAL_DROP_TARGETS: readonly string[] = Object.freeze([]);
const NO_WORKSPACE_FOLDERS: Readonly<Record<string, ServerWorkspaceFolder>> =
	Object.freeze({});
const NO_INVENTORY: readonly WorkspaceInventoryEntry[] = Object.freeze([]);
const NO_MOUNTED_FOLDERS: ReadonlySet<string> = new Set();

function useDraggableModal(isOpen: boolean) {
	const modalRef = useRef<HTMLElement | null>(null);
	const positionRef = useRef({ x: 0, y: 0 });
	const [position, setPosition] = useState({ x: 0, y: 0 });

	useEffect(() => {
		if (!isOpen) {
			return;
		}

		const resetPosition = { x: 0, y: 0 };
		positionRef.current = resetPosition;
		setPosition(resetPosition);
	}, [isOpen]);

	const handleTitlebarPointerDown = useCallback(
		(event: MouseEvent<HTMLDivElement>) => {
			const target = event.target as HTMLElement;
			if (target.closest('button, input, select, textarea, a')) {
				return;
			}

			const modal = modalRef.current;
			if (!modal) {
				return;
			}

			event.preventDefault();

			const startPointerX = event.clientX;
			const startPointerY = event.clientY;
			const startPosition = positionRef.current;

			const handlePointerMove = (moveEvent: globalThis.MouseEvent) => {
				const rect = modal.getBoundingClientRect();
				const centeredLeft = (window.innerWidth - rect.width) / 2;
				const centeredTop = (window.innerHeight - rect.height) / 2;
				const margin = 16;

				const nextX = clamp(
					startPosition.x + (moveEvent.clientX - startPointerX),
					margin - centeredLeft,
					window.innerWidth - margin - rect.width - centeredLeft,
				);
				const nextY = clamp(
					startPosition.y + (moveEvent.clientY - startPointerY),
					margin - centeredTop,
					window.innerHeight - margin - rect.height - centeredTop,
				);
				const nextPosition = { x: nextX, y: nextY };

				positionRef.current = nextPosition;
				setPosition(nextPosition);
			};

			const handlePointerUp = () => {
				window.removeEventListener('mousemove', handlePointerMove);
				window.removeEventListener('mouseup', handlePointerUp);
			};

			window.addEventListener('mousemove', handlePointerMove);
			window.addEventListener('mouseup', handlePointerUp);
		},
		[],
	);

	return {
		handleTitlebarPointerDown,
		modalRef,
		modalStyle: {
			transform:
				position.x === 0 && position.y === 0
					? undefined
					: `translate(${position.x}px, ${position.y}px)`,
		} as CSSProperties,
	};
}

function createAbortError(): Error {
	const error = new Error('Macro execution canceled.');
	error.name = 'AbortError';
	return error;
}

function waitForSessionInactivity(
	sessionId: string,
	durationMs: number,
	signal: AbortSignal,
): Promise<void> {
	return new Promise((resolve, reject) => {
		if (signal.aborted) {
			reject(createAbortError());
			return;
		}

		let timeout = 0;

		const cleanup = () => {
			window.clearTimeout(timeout);
			dispose();
			signal.removeEventListener('abort', onAbort);
		};

		const finish = () => {
			cleanup();
			resolve();
		};

		const onAbort = () => {
			cleanup();
			reject(createAbortError());
		};

		const restartTimer = () => {
			window.clearTimeout(timeout);
			timeout = window.setTimeout(finish, durationMs);
		};

		const onTerminalOutput = (event: Event) => {
			const detail = (event as CustomEvent<{ sessionId?: string }>).detail;
			if (detail?.sessionId !== sessionId) {
				return;
			}

			restartTimer();
		};
		window.addEventListener(TERMINAL_PANEL_OUTPUT_EVENT, onTerminalOutput);
		const dispose = () =>
			window.removeEventListener(TERMINAL_PANEL_OUTPUT_EVENT, onTerminalOutput);

		signal.addEventListener('abort', onAbort, { once: true });
		restartTimer();
	});
}

type FileExplorerNameDialogOptions = {
	description?: string;
	initialValue?: string;
	label: string;
	submitLabel: string;
	title: string;
};

type FileExplorerNameDialogState = FileExplorerNameDialogOptions & {
	id: number;
	resolve: (value: string | null) => void;
};

function FileExplorerNameModal({
	dialog,
	modal,
	onCancel,
	onSubmit,
}: {
	dialog: FileExplorerNameDialogState;
	modal: ReturnType<typeof useDraggableModal>;
	onCancel: () => void;
	onSubmit: (value: string) => void;
}) {
	const [value, setValue] = useState(dialog.initialValue ?? '');
	// Said under the field once Create or Rename is pressed with no name.
	const [missing, setMissing] = useState(false);
	const inputRef = useRef<(HTMLInputElement & HTMLTextAreaElement) | null>(
		null,
	);
	const titleId = `file-explorer-name-modal-title-${dialog.id}`;
	const trimmedValue = value.trim();

	useEffect(() => {
		setValue(dialog.initialValue ?? '');
		setMissing(false);
		window.requestAnimationFrame(() => {
			inputRef.current?.focus();
			inputRef.current?.select();
		});

		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				onCancel();
			}
		};

		window.addEventListener('keydown', onKeyDown);
		return () => {
			window.removeEventListener('keydown', onKeyDown);
		};
	}, [dialog.initialValue, onCancel]);

	const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (!trimmedValue) {
			setMissing(true);
			inputRef.current?.focus();
			return;
		}
		onSubmit(trimmedValue);
	};

	return (
		<ModalBackdrop onClose={onCancel}>
			<form
				className="project-edit-modal file-explorer-name-modal"
				ref={(element) => {
					modal.modalRef.current = element;
				}}
				style={modal.modalStyle}
				onSubmit={handleSubmit}
				onClick={(event) => event.stopPropagation()}
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				noValidate
			>
				<ModalTitlebar
					title={dialog.title}
					titleId={titleId}
					onClose={onCancel}
					onMouseDown={modal.handleTitlebarPointerDown}
				/>
				<div className="file-explorer-name-modal__body">
					<Field
						label={dialog.label}
						value={value}
						onChange={(next) => {
							setValue(next);
							setMissing(false);
						}}
						inputRef={inputRef}
						spellCheck={false}
						help={dialog.description}
						error={missing ? 'Enter a name.' : undefined}
					/>
					<DialogActions inset>
						<Button onClick={onCancel}>Cancel</Button>
						<Button kind="primary" type="submit">
							{dialog.submitLabel}
						</Button>
					</DialogActions>
				</div>
			</form>
		</ModalBackdrop>
	);
}

function joinFileExplorerPath(dirPath: string, name: string): string {
	if (dirPath.endsWith('/') || dirPath.endsWith('\\')) {
		return `${dirPath}${name}`;
	}

	return `${dirPath}/${name}`;
}

function FeatureUnavailableState({ reason }: Readonly<{ reason: string }>) {
	return (
		<div className="sidebar-feature-unavailable" role="status">
			<strong>Unavailable</strong>
			<span>{reason}</span>
		</div>
	);
}

function unavailableFileViewerClient(reason: string): FileViewerClient {
	return new Proxy({} as FileViewerClient, {
		get: () => () => Promise.reject(new Error(reason)),
	});
}

/** A terminal with no macro runs is always given this same list. */
const NO_MACRO_RUNS: readonly never[] = Object.freeze([]);

/**
 * One folder of one project. It is memoised, and its props are kept stable
 * where they are made, so a workspace change that concerns another project
 * does not render it (ADR-0059). What it reads of the projection it
 * subscribes to itself, by project.
 */
/** The profile menu's width: room for a profile's name and where it was found. */
const PROFILE_MENU_WIDTH = 260;

const ProjectWorkspace = memo(forwardRef<
	ProjectWorkspaceHandle,
	ProjectWorkspaceProps
>(
	(
		{
			acceptsFolderTerminalDrop,
			agentStatusSnapshot,
			auxiliaryRoutes,
			folder,
			foldersColumnTab,
			foldersColumnSearch,
			foldersColumnMemory,
			onFoldersColumnSearchChange,
			collapsedFolderIds,
			gitListingMemory,
			onToggleFolderCollapsed,
			compactAgentsHost,
			onCompactAgentActivated,
			foldersTreeWidth,
			isActive,
			isCompactChrome = false,
			isFoldersTreeOpen,
			isMac,
			macros,
			macroCategories,
			onActivateFolderPanel,
			onAddProject,
			onAnswerFolderOffer,
			onCloseFolderPanel,
			onSettleUnsaved,
			onDropTerminalOnFolder,
			onNewTerminalInFolder,
			terminalLaunchers,
			forge,
			onLaunchTerminalInFolder,
			onOpenShellInFolder,
			onEditProject,
			onFoldersColumnTabChange,
			onFoldersTreeWidthCommit,
			onSidebarWidthCommit,
			onSelectFolder,
			onWorkspaceReady,
			onMoveTerminalToFolder,
			onMoveTerminalToProject,
			onPopoutProject,
			onTerminalTabDrag,
			onShowTabs,
			onShowRecordings,
			onShowWorkflows,
			onCloseActiveWithNoPanel,
			searchPlaces,
			sidebarWidth,
			onToggleStatusBar,
			isStatusBarVisible,
			statusBarSlot,
			onWorkspaceInventoryChange,
			onWorktreeStatusChange,
			onCommitProjectSidebar,
			onUpdateProject,
			popoutUrl,
			project,
			projectInventory,
			projects,
			sharedTerminalContextReaders,
			terminalClientContext,
		},
		ref,
	) => {
		// One count per workspace: a project's folders render together, and
		// sharing a key would read that as one workspace rendering in a loop.
		recordBoundedRendererRender(
			`project-workspace:${project.id}:${folder.id}`,
			`${terminalClientContext?.serverId ?? 'none'}:${terminalClientContext?.workspaceSnapshotStore?.snapshot?.revision ?? 'none'}:${project.rootFolder}`,
		);
		// Rendered again when this project, one of its folders, or one of its
		// panels changes in the projection, and not for any other project's.
		// The projection itself is then read whole: everything below that takes
		// it looks only at this project's part.
		useWorkspaceProjectSlice(
			terminalClientContext?.workspaceSnapshotStore,
			project.id,
		);
		const workspaceSnapshot =
			terminalClientContext?.workspaceSnapshotStore?.snapshot ?? null;
		// The folder as the server knows it. A project no projection describes
		// yet is shown through a stand-in, which is never named to the server.
		const projectedFolderId =
			workspaceSnapshot?.folders[folder.id]?.projectId === project.id
				? folder.id
				: undefined;
		// Only a linked folder has a root of its own. The server resolves it
		// from the folder id; the path here is for showing and for making the
		// paths this workspace sends relative to it.
		const linkedFolderId =
			projectedFolderId !== undefined &&
			folder.kind === 'linked' &&
			folder.worktree !== undefined
				? projectedFolderId
				: undefined;
		const linkedFolderRoot =
			linkedFolderId === undefined ? undefined : folder.worktree?.path;
		/** What this workspace's file and folder panels are rooted at. */
		const folderRootPath = linkedFolderRoot ?? project.rootFolder;
		// The authority is made of the connection and of what the projection
		// holds for this project: that it is loaded, whose project it is, and
		// its root. It is derived again when one of those changes and not when
		// the workspace revision does: the explorer, its watches, and Git are
		// keyed on it, and a revision that changed none of them is no reason to
		// load any of them again (ADR-0059).
		const projectionStore = terminalClientContext?.workspaceSnapshotStore;
		const isProjectionLoaded = useWorkspaceSelection(
			projectionStore,
			(snapshot) => snapshot !== null,
		);
		const projectedServerId = useWorkspaceSelection(
			projectionStore,
			(snapshot) => snapshot?.projects[project.id]?.serverId,
		);
		const projectedRoot = useWorkspaceSelection(
			projectionStore,
			(snapshot) => snapshot?.projects[project.id]?.root,
		);
		const projectedRootOrigin = useWorkspaceSelection(
			projectionStore,
			(snapshot) => snapshot?.projects[project.id]?.rootOrigin,
		);
		const featureAvailability = useMemo(
			() => resolveProjectFeatureAuthority(terminalClientContext, project.id),
			[
				project.id,
				terminalClientContext,
				isProjectionLoaded,
				projectedServerId,
				projectedRoot,
				projectedRootOrigin,
			],
		);
		const featureAuthority =
			featureAvailability.state === 'available'
				? featureAvailability.authority
				: undefined;
		// A project with no root folder keeps its terminals, agents, and
		// recordings; its Explorer, watches, Git, and Documentation get no
		// client at all, so none of them can ask the server anything.
		const isNoRootProject =
			linkedFolderRoot === undefined &&
			resolveFeatureProjectRoot(featureAvailability, project.rootFolder)
				.state === 'no-root';
		const rootScopedAuthority = rootScopedFeatureAuthority(featureAvailability);
		// Assigned once the Dockview it adds tabs to is in scope below.
		const openForgeItemRef = useRef<(target: ForgeItemTarget) => void>(
			() => undefined,
		);
		const forgeGitTab = useProjectGitTab({
			client: forge?.client,
			projectId: project.id,
			claims: forge?.claims ?? NO_FORGE_CLAIMS,
			visible: isActive && forge !== undefined,
			...(folder.worktree?.path === undefined
				? {}
				: { selectedWorktreePath: folder.worktree.path }),
			bound: forge?.bound ?? false,
			environment: forge?.environment ?? NO_FORGE_ENVIRONMENT,
			openInHome: forge?.openInHome ?? (() => undefined),
			openInTab: (target) => openForgeItemRef.current(target),
		});
		const forgeTabContext = useMemo<ForgeTabContextValue>(
			() => ({
				client: forge?.client,
				environment: forge?.environment ?? NO_FORGE_ENVIRONMENT,
			}),
			[forge?.client, forge?.environment],
		);
		const [isRootFolderBrowserOpen, setIsRootFolderBrowserOpen] =
			useState(false);
		const explorerProjectRoot =
			linkedFolderRoot ??
			featureProjectRoot(featureAvailability, project.rootFolder);
		const explorerProject = useMemo(
			() =>
				explorerProjectRoot === project.rootFolder
					? project
					: { ...project, rootFolder: explorerProjectRoot },
			[explorerProjectRoot, project],
		);
		// A terminal opens a selected path through this folder's `openFile`,
		// which is declared further down.
		const openFileRef = useRef<
			((path: string, options?: OpenFileOptions) => Promise<void>) | null
		>(null);
		const openSelectedFileTab = useCallback(
			(path: string, options?: { readonly grantId?: string }) => {
				void openFileRef.current?.(
					path,
					options?.grantId === undefined ? undefined : { grantId: options.grantId },
				);
			},
			[],
		);
		// Everything a file or folder panel of a linked folder reads goes through
		// clients that name the folder, so it reads that folder's worktree. Any
		// other folder uses the connection's clients unchanged.
		const terminalPanelClientContext =
			useMemo<TerminalPanelClientContextValue | null>(
				() =>
					terminalClientContext === undefined
						? null
						: withOpenFileTab(composeProjectTerminalClientContext(
								linkedFolderId === undefined
									? terminalClientContext
									: {
											...terminalClientContext,
											...(terminalClientContext.fileViewerClient === undefined
												? {}
												: {
														fileViewerClient:
															terminalClientContext.fileViewerClient.forFolder(
																linkedFolderId,
															),
													}),
											...(terminalClientContext.fileObservationClient ===
											undefined
												? {}
												: {
														fileObservationClient:
															terminalClientContext.fileObservationClient.forFolder(
																linkedFolderId,
															),
													}),
											// Documentation, MDX, and language intelligence
											// are still bound to the project root; a file
											// panel that knows it is in a linked folder
											// leaves them alone.
											linkedFolderId,
										},
								project.id,
								folderRootPath,
							), openSelectedFileTab),
				[folderRootPath, linkedFolderId, openSelectedFileTab, project.id, terminalClientContext],
			);
		const serverActivityClient = terminalClientContext?.activityClient;
		// Agent status is a selected-server projection, not a project-scoped
		// feature. A newly-created terminal can emit journal records before its
		// project feature snapshot is hydrated, so bind its presentation scope to
		// the canonical server client directly.
		const serverAgentStatusClient = terminalClientContext?.agentStatusClient;
		const serverMacroClient = useMemo(
			() =>
				terminalClientContext?.applicationClient === undefined
					? undefined
					: new MacroClient(
							new TerminayClientFacade(terminalClientContext.applicationClient),
						),
			[terminalClientContext?.applicationClient],
		);
		const mcpInstallClient = useMemo(
			() =>
				terminalClientContext?.applicationClient === undefined
					? undefined
					: createServerMcpInstallClient(
							terminalClientContext.applicationClient,
						),
			[terminalClientContext?.applicationClient],
		);
		const getServerTerminalCwd = useProjectTerminalCwd(
			terminalPanelClientContext,
		);
		const serverSettingsClient = useMemo(() => {
			if (terminalClientContext?.applicationClient === undefined)
				throw new Error('The selected server settings client is unavailable.');
			return createServerTerminalSettingsClient(
				new SettingsClient(
					new TerminayClientFacade(terminalClientContext.applicationClient),
				),
			);
		}, [terminalClientContext?.applicationClient]);
		const { settings, error: settingsError } =
			useTerminalSettings(serverSettingsClient);
		// The macro launcher searches the project, so it keeps the project's
		// client; the Files pane follows the folder.
		const projectFileViewerClient = rootScopedAuthority?.fileViewerClient;
		const serverFileViewerClient = useMemo(
			() => projectFileViewerClient?.forFolder(linkedFolderId),
			[linkedFolderId, projectFileViewerClient],
		);
		const explorerFileObservationClient = useMemo(
			() => rootScopedAuthority?.fileObservationClient?.forFolder(linkedFolderId),
			[rootScopedAuthority?.fileObservationClient, linkedFolderId],
		);
		const activeSidebarGroup = project.sidebarActiveGroup;
		const isDocumentationGroupVisible =
			project.isFileExplorerOpen && activeSidebarGroup === 'documentation';
		// Indexing latches on at the first visit and then belongs to the project:
		// collapsing the pane or switching sidebar group must not cancel a build.
		const [isDocumentationIndexingStarted, setDocumentationIndexingStarted] =
			useState(false);
		useEffect(() => {
			if (!isDocumentationGroupVisible) return;
			setDocumentationIndexingStarted(true);
			if (
				!shouldAutoExpandDocumentationPane(
					project.id,
					project.isDocumentationPaneCollapsed,
				)
			)
				return;
			onUpdateProject(project.id, { isDocumentationPaneCollapsed: false });
		}, [
			isDocumentationGroupVisible,
			onUpdateProject,
			project.id,
			project.isDocumentationPaneCollapsed,
		]);
		const documentation = useDocumentationController({
			enabled: isDocumentationIndexingStarted && !isNoRootProject,
			client: rootScopedAuthority?.documentationClient,
			observationClient: rootScopedAuthority?.fileObservationClient,
			projectId: project.id,
			scopeKey: featureAuthority?.scope.projectRoot ?? project.rootFolder,
			expandedFolderIds: project.expandedDocumentationFolderIds,
			onExpandedFolderIdsChange: (expandedDocumentationFolderIds) =>
				onUpdateProject(project.id, { expandedDocumentationFolderIds }),
		});
		const fileViewerClient = useMemo(
			() =>
				serverFileViewerClient ??
				unavailableFileViewerClient(
					featureAvailability.state === 'unavailable'
						? featureAvailability.reason
						: isNoRootProject
							? 'This project has no root folder.'
							: 'Explorer is unavailable on the selected server.',
				),
			[featureAvailability, isNoRootProject, serverFileViewerClient],
		);
		const fileClientPath = useCallback(
			(path: string) => getPathRelativeToRoot(path, explorerProjectRoot),
			[explorerProjectRoot],
		);
		const fileClientProjectId = project.id;
		const serverRecordingsClient = featureAuthority?.recordingsClient;
		const serverOwnsWorkspaceRecording =
			terminalClientContext?.serverCapabilities?.includes(
				FEATURE_CAPABILITIES.workspaceAutoRecording,
			) === true;
		const startRecordingAfterCreate =
			!serverOwnsWorkspaceRecording && settings.recording.recordNewTerminals;
		const serverAiClient = useMemo(
			() =>
				terminalClientContext?.applicationClient === undefined
					? undefined
					: new TerminayAiClient(
							new TerminayClientFacade(terminalClientContext.applicationClient),
						),
			[terminalClientContext?.applicationClient],
		);
		const settingsRef = useRef(settings);
		useEffect(() => {
			settingsRef.current = settings;
		}, [settings]);
		const dockviewApiRef = useRef<DockviewApi | null>(null);
		const panelSessionMapRef = useRef<Map<string, string>>(new Map());
		const ownTerminalContextReadersRef = useRef<
			Map<string, TerminalContextReader>
		>(new Map());
		const terminalContextReadersRef =
			sharedTerminalContextReaders ?? ownTerminalContextReadersRef;
		const aiGenerationInFlightRef = useRef<Set<string>>(new Set());
		const workspaceSnapshotStoreRef = useRef(
			terminalClientContext?.workspaceSnapshotStore,
		);
		workspaceSnapshotStoreRef.current =
			terminalClientContext?.workspaceSnapshotStore;
		const terminalNoteSyncRef = useRef<TerminalNoteSync | null>(null);
		if (terminalNoteSyncRef.current === null)
			terminalNoteSyncRef.current = createTerminalNoteSync({
				send: async (panelId, note) => {
					await workspaceSnapshotStoreRef.current?.updatePanel({
						panelId,
						patch: { note },
					});
				},
				onError: (error) =>
					setErrorText(
						`Unable to save the terminal note: ${error instanceof Error ? error.message : String(error)}`,
					),
			});
		const terminalNoteSync = terminalNoteSyncRef.current;
		// The debounce must not outlive the edit: leaving the note field or the
		// page sends whatever is still waiting.
		useEffect(() => {
			const flushOnNoteBlur = (event: FocusEvent) => {
				if (
					event.target instanceof Element &&
					event.target.closest('.terminal-note-editor')
				)
					terminalNoteSync.flushAll();
			};
			const flushOnPageHide = () => terminalNoteSync.flushAll();
			document.addEventListener('focusout', flushOnNoteBlur);
			window.addEventListener('pagehide', flushOnPageHide);
			return () => {
				document.removeEventListener('focusout', flushOnNoteBlur);
				window.removeEventListener('pagehide', flushOnPageHide);
			};
		}, [terminalNoteSync]);
		const movingTerminalSessionIdsRef = useRef<Set<string>>(new Set());
		const handingOverPanelRef = useRef(false);
		const frontMemoryKey = activeSessionMemoryKey(project.id, folder);
		/**
		 * Let go of a panel the server placed elsewhere. When it was the
		 * terminal in front, the panel Dockview brings forward in its place is
		 * not yet this user's choice: the record keeps the one that left.
		 */
		const handOverPanel = useCallback(
			<T,>(letGo: () => T): T => {
				const api = dockviewApiRef.current;
				const before = api?.activePanel;
				handingOverPanelRef.current = true;
				try {
					return letGo();
				} finally {
					handingOverPanelRef.current = false;
					const after = api?.activePanel;
					const departed = before?.params?.sessionId;
					if (
						before !== undefined &&
						after?.id !== before.id &&
						typeof departed === 'string' &&
						departed.length > 0
					) {
						const next = after?.params?.sessionId;
						folderFronts.handedOver(
							frontMemoryKey,
							departed,
							typeof next === 'string' && next.length > 0 ? next : null,
						);
					}
				}
			},
			[frontMemoryKey],
		);
		const [isMcpInstallModalOpen, setIsMcpInstallModalOpen] = useState(false);
		const terminalActivityStoreRef = useRef(new TerminalActivityStore());
		const terminalActivityTimersRef = useRef<Map<string, number>>(new Map());
		const evaluateTerminalActivityStateRef = useRef<
			(sessionId: string, now?: number) => void
		>(() => {});
		const focusedSessionIdRef = useRef<string | null>(null);
		// The terminal the user last clicked or typed in, until focus moves to
		// another or something arrives for it while they are away.
		const interactedSessionIdRef = useRef<string | null>(null);
		const filePathPanelMapRef = useRef<Map<string, string>>(new Map());
		const filePanelSaveHandlersRef = useRef<
			Map<string, FilePanelSaveRegistration>
		>(new Map());
		const filePanelSaveRegistry = useMemo(
			() => ({
				register: (
					panelId: string,
					registration: FilePanelSaveRegistration,
				) => {
					filePanelSaveHandlersRef.current.set(panelId, registration);
					return () => {
						if (filePanelSaveHandlersRef.current.get(panelId) === registration)
							filePanelSaveHandlersRef.current.delete(panelId);
					};
				},
			}),
			[],
		);
		const folderPathPanelMapRef = useRef<Map<string, string>>(new Map());
		const terminalCounterRef = useRef(0);
		const draggingTransferRef = useRef<{
			panelId?: string;
			groupId: string;
		} | null>(null);
		const workspaceRef = useRef<HTMLElement | null>(null);
		const isDockviewSashDraggingRef = useRef(false);
		const deferredTerminalActivitySessionIdsRef = useRef<Set<string>>(
			new Set(),
		);
		const deferredTerminalActivityFlushTimerRef = useRef<number | null>(null);
		const [errorText, setErrorText] = useState<string | null>(null);
		// A project with no root folder is given one from the server's own
		// folders, the same browser its start chooser opens (ADR-0066).
		const openRootFolderBrowser = useCallback(
			() => setIsRootFolderBrowserOpen(true),
			[],
		);
		const browseRootFolders = useCallback(
			(path?: string) => {
				const store = terminalClientContext?.workspaceSnapshotStore;
				if (store === undefined)
					return Promise.reject(
						new Error('The selected server workspace is not ready.'),
					);
				return store.browseRootFolders(path);
			},
			[terminalClientContext?.workspaceSnapshotStore],
		);
		const chooseProjectRoot = useCallback(
			async (root: string) => {
				setIsRootFolderBrowserOpen(false);
				const store = terminalClientContext?.workspaceSnapshotStore;
				if (store === undefined) return;
				try {
					await store.setProjectRoot({ projectId: project.id, root });
					setErrorText(null);
				} catch (error) {
					const message = error instanceof Error ? error.message : String(error);
					setErrorText(`Unable to set the project root folder: ${message}`);
				}
			},
			[project.id, terminalClientContext?.workspaceSnapshotStore],
		);
		const featureFailureRef = useRef<
			import('./shared/featureQueryAuthority').VisibleFeatureFailure | null
		>(null);
		// While the connection that owns this project is between transports,
		// the reconnecting surface is the one message. A refresh that hit the
		// dead transport is that same outage, not a feature failure to report.
		const connectionReconnecting = isConnectionReconnecting(
			useServerConnection(terminalClientContext?.serverId)?.phase,
		);
		const connectionReconnectingRef = useRef(connectionReconnecting);
		connectionReconnectingRef.current = connectionReconnecting;
		// A folder whose worktree directory is gone has nothing to list. Its
		// Files pane says so, and a listing that failed for that reason is not
		// reported a second time as an error.
		const worktreeMissingRef = useRef(false);
		const reportFeatureFailure = useCallback(
			(
				feature: 'Explorer' | 'Agents' | 'Git' | 'Settings',
				error: unknown,
				source: 'action' | 'refresh' = 'action',
			) => {
				if (feature === 'Explorer' && worktreeMissingRef.current) return '';
				if (featureAvailability.state === 'unavailable') {
					setErrorText(featureAvailability.reason);
					return featureAvailability.reason;
				}
				if (isCancelledFeatureFailure(error)) return '';
				if (isOptionalObservationFailure(error)) return '';
				const transport = isTransportFeatureFailure(error);
				if (transport && connectionReconnectingRef.current) return '';
				const failure = describeFeatureFailure(
					feature,
					error,
					featureAvailability.authority.scope,
				);
				const message = `${failure.title}. ${failure.detail}`;
				featureFailureRef.current = {
					feature,
					message,
					transport,
					refresh: source === 'refresh',
				};
				setErrorText(message);
				return message;
			},
			[featureAvailability],
		);
		useEffect(() => {
			// The transport can reject an in-flight refresh before the registry
			// has flipped to reconnecting. Once it has, that notice is stale.
			if (!connectionReconnecting) return;
			const failure = featureFailureRef.current;
			if (failure === null || !failure.transport) return;
			setErrorText((current) => {
				const next = clearTransportFeatureFailure(failure, current);
				featureFailureRef.current = next;
				return next === null ? null : current;
			});
		}, [connectionReconnecting]);
		const clearFeatureFailure = useCallback((feature: 'Explorer' | 'Git') => {
			const failure = featureFailureRef.current;
			if (failure === null) return;
			setErrorText((current) => {
				const next = clearSucceededFeatureFailure(failure, feature, current);
				featureFailureRef.current = next;
				return next === null ? null : current;
			});
		}, []);
		const dismissError = useCallback(() => {
			featureFailureRef.current = null;
			setErrorText(null);
		}, []);
		useEffect(() => {
			if (settingsError !== null)
				reportFeatureFailure('Settings', settingsError);
		}, [reportFeatureFailure, settingsError]);
		const [focusedSessionId, setFocusedSessionId] = useState<string | null>(
			null,
		);
		const [isDockviewReady, setIsDockviewReady] = useState(false);
		// Dockview treats its component registries as configuration. Keep their
		// identities stable across ordinary workspace state changes (for example,
		// opening the Explorer) so it does not recreate the layout and orphan the
		// terminal-to-agent ownership map.
		const dockviewComponents = useMemo(
			() => ({
				file: FilePanel,
				folder: FolderPanel,
				terminal: TerminalPanel,
				[FORGE_ITEM_PANEL_COMPONENT]: ForgeItemPanel,
				[SERVER_DESKTOP_PANEL_COMPONENT]: ServerDesktopPanel,
			}),
			[],
		);
		const dockviewTabComponents = useMemo(
			() => ({
				fileTab: FileTab,
				folderTab: FolderTab,
				terminalTab: TerminalTab,
				[FORGE_ITEM_TAB_COMPONENT]: ForgeItemTab,
				[SERVER_DESKTOP_TAB_COMPONENT]: ServerDesktopTabChip,
			}),
			[],
		);
		const projectAgentItems = useMemo<AgentsSidebarItem[]>(() => {
			if (!settings.agentIntegration.enabled) {
				return [];
			}

			const terminalSessionIds = new Set<string>();
			const terminalTitlesBySession = new Map<string, string>();
			const terminalPanelsBySession = new Map<string, string>();
			const dockviewApi = dockviewApiRef.current;
			for (const panel of dockviewApi?.panels ?? []) {
				const sessionId = panel.params?.sessionId;
				if (typeof sessionId !== 'string' || sessionId.length === 0) {
					continue;
				}
				terminalSessionIds.add(sessionId);
				// The index can lag during panel adoption/moves. Keep it in sync
				// from Dockview's live immutable terminal identity.
				panelSessionMapRef.current.set(panel.id, sessionId);
				terminalPanelsBySession.set(sessionId, panel.id);
				const title =
					typeof panel.title === 'string' && panel.title.trim().length > 0
						? panel.title
						: panel.params?.title;
				if (typeof title === 'string' && title.trim()) {
					terminalTitlesBySession.set(sessionId, title.trim());
				}
			}
			// Agents are the project's, not one folder's: a terminal in another
			// folder is still one of this project's terminals.
			const untrackedSessionIds = new Set<string>();
			for (const entry of projectInventory) {
				if (entry.sessionId === undefined) continue;
				terminalSessionIds.add(entry.sessionId);
				if (entry.untracked) untrackedSessionIds.add(entry.sessionId);
				if (!terminalPanelsBySession.has(entry.sessionId))
					terminalPanelsBySession.set(entry.sessionId, entry.panelId);
				if (!terminalTitlesBySession.has(entry.sessionId))
					terminalTitlesBySession.set(entry.sessionId, entry.title);
			}
			const priority: Record<AgentState, number> = {
				blocked: 0,
				waiting: 1,
				working: 2,
				done: 3,
				idle: 4,
			};
			// The server scopes each session to projects by directory and worktree,
			// including sessions started outside Terminay; a session bound to one of
			// this project's terminals belongs here wherever its directory is.
			return selectLiveAgentStatusesForProject(
				agentStatusSnapshot,
				project.id,
				terminalSessionIds,
			)
				.map((entry) => presentAgentForTracking(entry, untrackedSessionIds))
				.sort(
					(left, right) =>
						priority[left.state] - priority[right.state] ||
						right.updatedAt - left.updatedAt ||
						left.entryId.localeCompare(right.entryId),
				)
				.map((entry) => ({
					entry,
					projectId: project.id,
					model: entry.model?.displayName ?? entry.model?.id,
					prompt: entry.promptText,
					terminalTitle:
						entry.activationTerminalSessionId === null
							? undefined
							: terminalTitlesBySession.get(entry.activationTerminalSessionId),
					terminalPanelId:
						entry.activationTerminalSessionId === null
							? undefined
							: terminalPanelsBySession.get(entry.activationTerminalSessionId),
				}));
		}, [
			agentStatusSnapshot,
			focusedSessionId,
			isDockviewReady,
			project.id,
			projectInventory,
			settings.agentIntegration.enabled,
		]);

		useEffect(() => {
			terminalActivityStoreRef.current.configure(
				{
					amberDelayMs: settings.activityIndicators.amberDelaySeconds * 1000,
					greenDelayMs: settings.activityIndicators.greenDelaySeconds * 1000,
					tabSwitchSuppressionMs:
						settings.activityIndicators.tabSwitchSuppressionSeconds * 1000,
				},
				{ signalDetectionEnabled: settings.activityIndicators.signalDetection },
			);

			const now = Date.now();
			for (const sessionId of panelSessionMapRef.current.values()) {
				evaluateTerminalActivityStateRef.current(sessionId, now);
			}
		}, [
			settings.activityIndicators.amberDelaySeconds,
			settings.activityIndicators.greenDelaySeconds,
			settings.activityIndicators.tabSwitchSuppressionSeconds,
			settings.activityIndicators.signalDetection,
		]);

		const getProjectsForTerminalMove =
			useCallback((): TerminalTabMoveProject[] => {
				// Same server only. A panel cannot move to a project another server
				// owns, and that is enforced by never offering it as a target.
				return panelMoveTargets(project, projects).map((candidate) => ({
					emoji: candidate.emoji,
					id: candidate.id,
					title: candidate.title,
				}));
			}, [project, projects]);

		const getActiveSessionId = useCallback(() => {
			return getActiveTerminalSessionId(dockviewApiRef.current);
		}, []);

		const getPanelForSession = useCallback(
			(sessionId: string) =>
				findTerminalPanel(
					dockviewApiRef.current,
					panelSessionMapRef.current,
					sessionId,
				),
			[],
		);

		const { start: startDictation } = useDictationController({
			aiClient: serverAiClient,
			closeLauncher: () => {
				setIsMacroLauncherOpen(false);
				setMacroQuery('');
			},
			defaultLanguage: defaultTerminalSettings.dictation.language,
			focusTargetSession: (sessionId) => {
				const panel = getPanelForSession(sessionId);
				if (!panel) return;
				panel.api.setActive();
				focusedSessionIdRef.current = sessionId;
				setFocusedSessionId(sessionId);
				window.requestAnimationFrame(() => {
					window.dispatchEvent(
						new CustomEvent('terminay-focus-terminal', {
							detail: { sessionId },
						}),
					);
				});
			},
			getActiveSessionId,
			getOverlayTargets: () =>
				[...panelSessionMapRef.current.entries()].flatMap(
					([panelId, sessionId]) => {
						const panel = dockviewApiRef.current?.getPanel(panelId);
						return panel
							? [{ color: panel.params?.color ?? project.color, sessionId }]
							: [];
					},
				),
			getSettings: () => settingsRef.current.dictation,
			getDisclosure: () => {
				if (terminalClientContext === undefined) {
					throw new Error('The connected dictation server is unavailable.');
				}
				const provider = settingsRef.current.dictation.provider;
				return {
					audioDestination:
						provider === 'openai' ? 'openai' : provider === 'openai-compatible' ? 'custom-provider' : 'selected-server',
					...(provider !== 'openai-compatible' ? {} : {
						endpointUrl: settingsRef.current.dictation.endpointUrl,
						expectedConfiguration: JSON.stringify([provider, settingsRef.current.dictation.endpointUrl, settingsRef.current.dictation.customModel, settingsRef.current.dictation.bypassTlsVerification]),
					}),
					confirmed: true,
					credentialStatus: 'configured',
					provider,
					serverLabel:
						terminalClientContext.connectionLabel ??
						terminalClientContext.serverId,
				};
			},
			getTargetIdentity: (sessionId) => {
				const panel = getPanelForSession(sessionId);
				if (panel === null || terminalClientContext === undefined) {
					throw new Error('The connected dictation target is unavailable.');
				}
				return {
					serverId: terminalClientContext.serverId,
					projectId: project.id,
					panelId: panel.id,
					sessionId,
				};
			},
			hasTargetSession: (sessionId) => getPanelForSession(sessionId) !== null,
			openSettings: auxiliaryRoutes.openSettings,
			sendTerminalInput: sendTerminalPanelInput,
			setErrorText,
		});

		const getRecordingStartMetadataForSession = useCallback(
			(sessionId: string): TerminalRecordingStartMetadata => {
				const panel = getPanelForSession(sessionId);
				const params = panel?.params as TerminalPanelParams | undefined;
				const title =
					typeof panel?.title === 'string' && panel.title.trim().length > 0
						? panel.title
						: 'Terminal';

				return {
					color:
						typeof params?.color === 'string' ? params.color : project.color,
					emoji: typeof params?.emoji === 'string' ? params.emoji : '',
					inheritsProjectColor: params?.inheritsProjectColor === true,
					projectColor: project.color,
					projectEmoji: project.emoji,
					projectId: project.id,
					projectTitle: project.title,
					title,
				};
			},
			[
				getPanelForSession,
				project.color,
				project.emoji,
				project.id,
				project.title,
			],
		);

		const applyTerminalRecordingState = useCallback(
			(state: TerminalRecordingState) => {
				const panel = getPanelForSession(state.sessionId);
				if (!panel) return;

				panel.api.updateParameters({
					recordingError: state.errorMessage,
					recordingId:
						state.recordingId ??
						(panel.params as TerminalPanelParams | undefined)?.recordingId ??
						null,
					recordingStatus: state.status,
					titleUpdateNonce: Date.now(),
				});
			},
			[getPanelForSession],
		);

		const {
			revealRecording,
			startRecordingForSession,
			stopRecordingForSession,
		} = useTerminalRecordingController({
			applyLegacyState: serverOwnsWorkspaceRecording
				? undefined
				: applyTerminalRecordingState,
			getStartMetadata: getRecordingStartMetadataForSession,
			projectId: project.id,
			serverClient: serverRecordingsClient,
			setErrorText,
		});

		// The pull request and checks of this folder's worktree. Set once the
		// explorer has listed the worktree, below; every panel here carries them.
		const folderWorktreeFactsRef = useRef<
			WorkspaceInventoryWorktreeFacts | undefined
		>(undefined);
		const getWorkspaceInventoryItems =
			useCallback((): WorkspaceInventoryEntry[] => {
				const api = dockviewApiRef.current;
				if (!api) {
					return [];
				}

				const panels: InventoryPanelSource[] = [];
				for (const group of api.groups) {
					for (const panel of group.panels) {
						panels.push({
							id: panel.id,
							params: panel.params as InventoryPanelParams | undefined,
							...(panel.title === undefined ? {} : { title: panel.title }),
						});
					}
				}

				// Each entry names its folder, so a project's merged inventory can
				// still say where every panel is.
				// The panel in front is read off Dockview, not off a tab's own
				// focus flag: only a terminal announces its focus.
				const activePanelId = api.activePanel?.id;
				return buildProjectInventoryEntries({
					...(activePanelId === undefined ? {} : { activePanelId }),
					agentIntegrationEnabled: settings.agentIntegration.enabled,
					panels,
					project: {
						color: project.color,
						emoji: project.emoji,
						id: project.id,
						title: project.title,
					},
				}).map((entry) => {
					const worktree = folderWorktreeFactsRef.current;
					return {
						...entry,
						folderId: folder.id,
						...(worktree === undefined ? {} : { worktree }),
					};
				});
			}, [
				folder.id,
				project.color,
				project.emoji,
				project.id,
				project.title,
				settings.agentIntegration.enabled,
			]);

		const publishWorkspaceInventory = useCallback(() => {
			onWorkspaceInventoryChange(
				project.id,
				folder.id,
				getWorkspaceInventoryItems(),
			);
		}, [
			folder.id,
			getWorkspaceInventoryItems,
			onWorkspaceInventoryChange,
			project.id,
		]);

		const registerTerminalContextReader = useCallback(
			(sessionId: string, reader: TerminalContextReader) => {
				terminalContextReadersRef.current.set(sessionId, reader);

				return () => {
					if (terminalContextReadersRef.current.get(sessionId) === reader) {
						terminalContextReadersRef.current.delete(sessionId);
					}
				};
			},
			[],
		);

		const {
			applyEvaluation: applyTerminalActivityEvaluation,
			clearDeferredTimer: clearDeferredTerminalActivityFlushTimer,
			evaluate: evaluateTerminalActivityState,
			markViewed: markTerminalActivityViewed,
			scheduleDeferredFlush: scheduleDeferredTerminalActivityFlush,
		} = useTerminalActivityController({
			acknowledgeAgent: (sessionId) => {
				if (!settingsRef.current.agentIntegration.enabled) return;
				return serverAgentStatusClient
					?.acknowledge({ projectId: project.id, sessionId })
					.catch(() => undefined);
			},
			acknowledgeServerActivity:
				serverActivityClient === undefined
					? undefined
					: (sessionId) => {
							return serverActivityClient
								.acknowledge(
									{ projectId: project.id, sessionId },
									{ fence: false },
								)
								.catch(() => undefined);
						},
			applyPanelState: (sessionId, state) => {
				const panel = getPanelForSession(sessionId);
				if (!panel || panel.params?.terminalActivityState === state)
					return false;
				panel.api.updateParameters({
					terminalActivitySince: Date.now(),
					terminalActivityState: state,
					titleUpdateNonce: Date.now(),
				});
				return true;
			},
			deferredFlushMs: DOCKVIEW_SASH_ACTIVITY_DEFER_MS,
			deferredSessionsRef: deferredTerminalActivitySessionIdsRef,
			deferredTimerRef: deferredTerminalActivityFlushTimerRef,
			evaluateRef: evaluateTerminalActivityStateRef,
			getEvaluation: (sessionId, now) => {
				if (!getPanelForSession(sessionId)) return null;
				const snapshot =
					serverActivityClient?.store.snapshot.sessions[sessionId];
				return snapshot === undefined
					? terminalActivityStoreRef.current.evaluate(sessionId, now)
					: serverActivityEvaluation(snapshot);
			},
			isSashDraggingRef: isDockviewSashDraggingRef,
			markLocalViewed: (sessionId) =>
				terminalActivityStoreRef.current.markViewed(sessionId),
			onOverviewChanged: publishWorkspaceInventory,
			timersRef: terminalActivityTimersRef,
		});

		useEffect(() => {
			let didChange = false;
			const enabled = settings.agentIntegration.enabled;
			const dockviewApi = dockviewApiRef.current;

			for (const panel of dockviewApi?.panels ?? []) {
				const sessionId = panel.params?.sessionId;
				if (typeof sessionId !== 'string' || sessionId.length === 0) {
					continue;
				}

				const aggregate = enabled
					? aggregateAgentStatusForTerminal(agentStatusSnapshot, sessionId)
					: null;
				const nextState = aggregate?.state;
				const nextNeedsAttention =
					nextState !== undefined && isAgentAttentionState(nextState);
				const nextUnread = aggregate?.unread === true;
				const nextStateSince = aggregate?.stateSince;
				if (
					panel.params?.agentState === nextState &&
					panel.params?.agentNeedsAttention === nextNeedsAttention &&
					panel.params?.agentUnread === nextUnread &&
					panel.params?.agentStateSince === nextStateSince
				) {
					continue;
				}

				panel.api.updateParameters({
					agentState: nextState,
					agentNeedsAttention: nextNeedsAttention,
					agentStateSince: nextStateSince,
					agentUnread: nextUnread,
				});
				didChange = true;
			}

			if (didChange) {
				requestFrameOrTimeout(publishWorkspaceInventory);
			}
		}, [
			agentStatusSnapshot,
			isDockviewReady,
			publishWorkspaceInventory,
			settings.agentIntegration.enabled,
			project.id,
			serverAgentStatusClient,
		]);

		const suppressInitialTerminalActivity = useCallback(
			(sessionId: string) => {
				if (serverActivityClient !== undefined) {
					return;
				}
				terminalActivityStoreRef.current.recordInitialSuppression(sessionId);
			},
			[serverActivityClient],
		);

		useEffect(() => {
			if (serverAgentStatusClient === undefined || !isDockviewReady) {
				return;
			}

			// Desktop can create an initial terminal before the workspace snapshot
			// observes it. This shared client serves every project view in the
			// window, so a project with no panels must not clear another project's
			// already-rendered server-owned agent projection.
			serverAgentStatusClient.mergeSessionScope([
				...new Set(panelSessionMapRef.current.values()),
			]);
			// Sessions outside every terminal still belong to this project when the
			// server scoped them to it by directory or worktree.
			serverAgentStatusClient.mergeProjectScope([project.id]);
		}, [focusedSessionId, isDockviewReady, project.id, serverAgentStatusClient]);

		useEffect(() => {
			if (serverActivityClient === undefined) {
				return;
			}
			// Activity revisions belong to one server authority. A replacement
			// connection (including a server restart) begins from a fresh snapshot;
			// clear the old panel indicators and control facts before applying it so
			// an empty replacement snapshot cannot leave stale attention behind.
			for (const sessionId of panelSessionMapRef.current.values()) {
				applyTerminalActivityEvaluation(sessionId, {
					state: 'viewed',
					nextDeadline: null,
				});
			}
			const applySnapshot = () => {
				for (const snapshot of Object.values(
					serverActivityClient.store.snapshot.sessions,
				)) {
					if (
						snapshot.projectId !== project.id ||
						!getPanelForSession(snapshot.sessionId)
					) {
						continue;
					}
					const arrival = {
						acknowledged: snapshot.acknowledged,
						claimed: snapshot.claimed,
						focusedSessionId: focusedSessionIdRef.current,
						interactedSessionId: interactedSessionIdRef.current,
						sessionId: snapshot.sessionId,
						status: snapshot.status,
					};
					// A terminal moved to a window of its own is judged by that
					// window.
					const windowFocused = (
						getPanelForSession(snapshot.sessionId)?.view.content.element
							.ownerDocument ?? document
					).hasFocus();
					if (
						!windowFocused &&
						shouldAcknowledgeInteractedActivity({
							...arrival,
							windowFocused: true,
						})
					) {
						// It arrived while they were in another application. Coming
						// back is not acknowledgement, so the interaction ends here; a
						// click or a keystroke starts another.
						interactedSessionIdRef.current = null;
					}
					if (
						shouldAcknowledgeInteractedActivity({ ...arrival, windowFocused })
					) {
						// A plain shell's own finished or bell, in the terminal the user
						// is typing in, is not news to them. An agent's terminal never
						// takes this path: only what the user does in it clears it.
						applyTerminalActivityEvaluation(snapshot.sessionId, {
							state: 'viewed',
							nextDeadline: null,
						});
						// Passive: the user did nothing, so a notification a process
						// sent to this terminal is not theirs to have seen.
						void serverActivityClient
							.acknowledge(
								{ projectId: project.id, sessionId: snapshot.sessionId },
								{ fence: false, passive: true },
							)
							.catch(() => undefined);
					} else {
						applyTerminalActivityEvaluation(
							snapshot.sessionId,
							serverActivityEvaluation(snapshot),
						);
					}
				}
			};
			applySnapshot();
			const unsubscribe = serverActivityClient.store.subscribe(() =>
				applySnapshot(),
			);
			void serverActivityClient.refresh().catch(() => undefined);
			return unsubscribe;
		}, [
			applyTerminalActivityEvaluation,
			getPanelForSession,
			isActive,
			project.id,
			serverActivityClient,
		]);

		useEffect(() => {
			if (!isActive) interactedSessionIdRef.current = null;
			if (isActive || serverActivityClient === undefined) return;
			const sessionId = dockviewApiRef.current?.activePanel?.params?.sessionId;
			if (typeof sessionId !== 'string' || sessionId.length === 0) return;
			const acknowledgeVisibleFallback = () => {
				const snapshot =
					serverActivityClient.store.snapshot.sessions[sessionId];
				if (snapshot !== undefined && !snapshot.claimed) {
					markTerminalActivityViewed(sessionId);
				}
			};
			// Leaving a project is the last point at which its active shell was
			// visibly observed. Clear only fallback shell noise here; structured
			// completion remains meaningful and may still surface as finished. Shell
			// foreground detection can settle just after the project switch, so fold
			// that final lifecycle update into the same viewing acknowledgement.
			acknowledgeVisibleFallback();
			const settleTimer = window.setTimeout(
				acknowledgeVisibleFallback,
				PROJECT_DEACTIVATION_ACTIVITY_SETTLE_MS,
			);
			return () => window.clearTimeout(settleTimer);
		}, [isActive, markTerminalActivityViewed, serverActivityClient]);

		const focusActiveTerminal = useCallback(() => {
			const terminalPanel = findTerminalFocusTarget({
				api: dockviewApiRef.current,
				focusedSessionId: focusedSessionIdRef.current,
				panelSessions: panelSessionMapRef.current,
			});
			const sessionId = terminalPanel?.params?.sessionId ?? null;
			if (!terminalPanel || !sessionId) {
				return;
			}

			terminalPanel.api.setActive();
			focusedSessionIdRef.current = sessionId;
			setFocusedSessionId(sessionId);
			window.requestAnimationFrame(() => {
				window.dispatchEvent(
					new CustomEvent('terminay-focus-terminal', {
						detail: { sessionId },
					}),
				);
			});
		}, []);

		const {
			cancelRun: cancelMacroRun,
			cancelSessionRuns: cancelMacroRunsForSession,
			clearFinishedSessionRuns: clearFinishedMacroRunsForSession,
			clearRun: clearMacroRunForSession,
			clearSessionRuns: clearMacroRunsForSession,
			executeMacro: executeMacroRun,
			replaceSessionRuns: replaceMacroRunsForSession,
			runningMacroRunsBySession,
		} = useMacroRunController({
			focusActiveTerminal,
			getActiveSessionId,
			sendInput: sendTerminalPanelInput,
			setErrorText,
			waitForInactivity: waitForSessionInactivity,
			serverMacroClient,
			serverTargetForSession: (sessionId) => ({
				serverId: terminalClientContext?.serverId ?? 'desktop-local',
				projectId: project.id,
				sessionId,
			}),
		});

		const activateTerminal = useCallback(
			(
				panelId: string,
				sessionId: string,
				// Going to a terminal dismisses the error on screen. Being put
				// back on one is not that: an error raised meanwhile stays.
				options: { keepError?: boolean } = {},
			) => {
				const panel = activateTerminalPanel({
					api: dockviewApiRef.current,
					panelId,
					sessionId,
				});
				if (!panel) {
					return;
				}
				focusedSessionIdRef.current = sessionId;
				interactedSessionIdRef.current = sessionId;
				setFocusedSessionId(sessionId);
				markTerminalActivityViewed(sessionId);
				if (options.keepError !== true) setErrorText(null);
				window.requestAnimationFrame(() => {
					window.dispatchEvent(
						new CustomEvent('terminay-focus-terminal', {
							detail: { sessionId },
						}),
					);
				});
			},
			[markTerminalActivityViewed],
		);
		const activatePanel = useCallback((panelId: string) => {
			dockviewApiRef.current?.getPanel(panelId)?.api.setActive();
		}, []);
		const activateAgentTerminal = useCallback(
			(terminalSessionId: string) => {
				const panel = getPanelForSession(terminalSessionId);
				if (panel) {
					activateTerminal(panel.id, terminalSessionId);
					return;
				}
				// The agent's terminal is in another folder of this project: go
				// to that folder first, then to the terminal.
				const elsewhere = projectInventory.find(
					(entry) => entry.sessionId === terminalSessionId,
				);
				if (elsewhere?.folderId !== undefined)
					onActivateFolderPanel(
						project.id,
						elsewhere.folderId,
						elsewhere.panelId,
					);
			},
			[
				activateTerminal,
				getPanelForSession,
				onActivateFolderPanel,
				project.id,
				projectInventory,
			],
		);

		const syncPanelFocusState = useCallback(() => {
			const api = dockviewApiRef.current;
			if (!api) {
				return;
			}

			const activePanelId = api.activePanel?.id ?? null;

			for (const group of api.groups) {
				for (const panel of group.panels) {
					panel.api.updateParameters({
						...panel.params,
						isFocused: panel.id === activePanelId,
					});
				}
			}
		}, []);

		const grantHolderScopeRef = useRef<string | null>(null);
		grantHolderScopeRef.current ??= grantHolderScope();
		const grantTerminalClient = terminalClientContext?.client;
		// Give a grant back once no tab in this window holds it (ADR-0160).
		const giveBackGrant = useCallback(
			(grantId: string, panelId: string | null) => {
				if (
					panelId !== null &&
					!letGoOfGrant(grantId, `${grantHolderScopeRef.current}:${panelId}`)
				)
					return;
				void grantTerminalClient
					?.releasePath({ projectId: project.id, grantId })
					.catch(() => undefined);
			},
			[grantTerminalClient, project.id],
		);

		const openFile = useCallback(
			async (filePath: string, options?: OpenFileOptions) => {
				const api = dockviewApiRef.current;
				if (!api) {
					// No tab will hold the grant, so give it straight back.
					if (options?.grantId !== undefined) giveBackGrant(options.grantId, null);
					return;
				}

				// A read-only grant tab is a different tab from an editable one of
				// the same path, and the server returns the same grant for the same
				// file, so it is found by its path too.
				const grantId = options?.grantId;
				const panelKey = grantId === undefined ? filePath : grantPanelKey(filePath);
				const existingPanelId = filePathPanelMapRef.current.get(panelKey);
				if (existingPanelId) {
					const existingPanel = api.getPanel(existingPanelId);
					if (existingPanel) {
						// A tab whose grant was lost (a reconnect) takes the new one
						// and reads the file again.
						const heldGrantId = (
							existingPanel.params as { grantId?: unknown } | undefined
						)?.grantId;
						if (grantId !== undefined && heldGrantId !== grantId) {
							holdGrant(grantId, `${grantHolderScopeRef.current}:${existingPanel.id}`);
							existingPanel.api.updateParameters({
								...existingPanel.params,
								grantId,
							});
							if (typeof heldGrantId === 'string')
								giveBackGrant(heldGrantId, existingPanel.id);
						}
						// An open that names no view keeps the panel's current view. A
						// named view is switched to by the panel, which flushes a
						// pending Document autosave first.
						if (options?.initialMode) {
							existingPanel.api.updateParameters({
								...existingPanel.params,
								initialMode: options.initialMode,
							});
						}
						existingPanel.api.setActive();
						syncPanelFocusState();
						if (options?.initialMode) {
							window.requestAnimationFrame(() => {
								window.dispatchEvent(
									new CustomEvent('terminay-file-mode-request', {
										detail: {
											mode: options.initialMode,
											path: filePath,
										},
									}),
								);
							});
						}
						return;
					}
				}

				const panelId = nextWindowPanelId('file');
				const title = filePath.split(/[/\\]/).pop() || filePath;

				const panel = api.addPanel<FilePanelInstanceParams>({
					component: 'file',
					id: panelId,
					params: {
						color: project.color,
						filePath,
						folderId: projectedFolderId,
						initialMode: options?.initialMode,
						inheritsProjectColor: true,
						isFocused: false,
						preferredEngine: 'auto',
						projectColor: project.color,
						// A grant tab's paths are relative to its own file's
						// directory: the grant names that one file.
						projectRoot:
							grantId === undefined ? folderRootPath : parentDirectory(filePath),
						...(grantId === undefined ? {} : { grantId }),
					},
					position: api.activePanel
						? {
								direction: 'within',
								referenceGroup: api.activePanel.group.id,
							}
						: undefined,
					tabComponent: 'fileTab',
					title,
				});

				filePathPanelMapRef.current.set(panelKey, panel.id);
				if (grantId !== undefined)
					holdGrant(grantId, `${grantHolderScopeRef.current}:${panel.id}`);
				panel.api.setActive();
				syncPanelFocusState();
			},
			[
				folderRootPath,
				giveBackGrant,
				project.color,
				projectedFolderId,
				syncPanelFocusState,
			],
		);
		openFileRef.current = openFile;
		// File tabs are not part of the server's workspace. Those that held
		// unsaved edits when this workspace was last mounted are opened again.
		const draftServerId = terminalClientContext?.serverId;
		useEffect(() => {
			if (!isDockviewReady || draftServerId === undefined) return;
			for (const { filePath, mode } of retainedDraftFiles({
				folderId: projectedFolderId,
				projectId: project.id,
				projectRoot: folderRootPath,
				serverId: draftServerId,
			}))
				void openFile(filePath, { initialMode: mode });
		}, [
			draftServerId,
			folderRootPath,
			isDockviewReady,
			openFile,
			project.id,
			projectedFolderId,
		]);
		// A grant is given back when the last tab holding it closes. The server
		// also lets go of it when the connection closes.
		useEffect(() => {
			const api = dockviewApiRef.current;
			if (!api || !isDockviewReady) return;
			const subscription = api.onDidRemovePanel((panel) => {
				const grantId = (panel.params as { grantId?: unknown } | undefined)?.grantId;
				if (typeof grantId === 'string') giveBackGrant(grantId, panel.id);
			});
			return () => subscription.dispose();
		}, [giveBackGrant, isDockviewReady]);

		/** Open a pull request or issue as a tab in this folder, or bring its
		 * tab forward when it is already open here. */
		const openForgeItem = useCallback(
			(target: ForgeItemTarget) => {
				const api = dockviewApiRef.current;
				if (!api) {
					return;
				}
				const key = forgeItemKey(target.reference);
				const existing = api.panels.find((panel) => {
					const open = readForgeItemTarget(
						(panel.params as { forgeItem?: unknown } | undefined)?.forgeItem,
					);
					return open !== undefined && forgeItemKey(open.reference) === key;
				});
				if (existing) {
					existing.api.setActive();
					syncPanelFocusState();
					return;
				}
				const panel = api.addPanel<ForgeItemPanelParams>({
					component: FORGE_ITEM_PANEL_COMPONENT,
					id: nextWindowPanelId('forge-item'),
					params: {
						color: project.color,
						forgeItem: target,
						isFocused: false,
					},
					position: api.activePanel
						? {
								direction: 'within',
								referenceGroup: api.activePanel.group.id,
							}
						: undefined,
					tabComponent: FORGE_ITEM_TAB_COMPONENT,
					title: forgeItemPlaceholderTitle(target.reference),
				});
				panel.api.setActive();
				syncPanelFocusState();
			},
			[project.color, syncPanelFocusState],
		);
		openForgeItemRef.current = openForgeItem;

		// The server desktop tabs this device keeps in this folder: added where
		// they are missing, and let go of once they have moved or closed.
		const desktopTabEntries = useDesktopTabs();
		const desktopServerId = terminalClientContext?.serverId;
		const desktopTabsLetGoRef = useRef(new Set<string>());
		// A desktop tab closed here by any route (its chip, a close shortcut, or
		// closing its group) is forgotten, unless this folder let it go because it
		// moved somewhere else.
		useEffect(() => {
			const api = dockviewApiRef.current;
			if (!api || !isDockviewReady) return;
			const subscription = api.onDidRemovePanel((panel) => {
				const tabId = (panel.params as { tabId?: unknown } | undefined)?.tabId;
				if (!panel.id.startsWith('server-desktop-') || typeof tabId !== 'string')
					return;
				if (desktopTabsLetGoRef.current.delete(tabId)) return;
				const place = desktopTabs.placeOf(tabId);
				if (place?.projectId === project.id && place.folderId === folder.id)
					desktopTabs.remove(tabId);
			});
			return () => subscription.dispose();
		}, [isDockviewReady, project.id, folder.id]);
		useEffect(() => {
			const api = dockviewApiRef.current;
			if (!api || !isDockviewReady) return;
			const wanted = desktopTabsIn(desktopTabEntries, desktopServerId, {
				projectId: project.id,
				folderId: folder.id,
			});
			const wantedIds = new Set(wanted.map((entry) => entry.id));
			for (const panel of [...api.panels]) {
				const tabId = (panel.params as { tabId?: unknown } | undefined)?.tabId;
				if (
					panel.id.startsWith('server-desktop-') &&
					typeof tabId === 'string' &&
					!wantedIds.has(tabId)
				) {
					desktopTabsLetGoRef.current.add(tabId);
					api.removePanel(panel);
				}
			}
			let added: string | undefined;
			for (const entry of wanted) {
				if (api.getPanel(entry.id)) continue;
				api.addPanel<ServerDesktopPanelParams>({
					component: SERVER_DESKTOP_PANEL_COMPONENT,
					id: entry.id,
					params: {
						tabId: entry.id,
						serverId: entry.serverId,
						place: entry.place,
						color: project.color,
						isFocused: false,
					},
					position: api.activePanel
						? {
								direction: 'within',
								referenceGroup: api.activePanel.group.id,
							}
						: undefined,
					tabComponent: SERVER_DESKTOP_TAB_COMPONENT,
					title: 'Desktop',
				});
				added = entry.id;
			}
			// A tab opened or moved here while this folder is on screen comes to
			// the front.
			if (added !== undefined && isActive) {
				api.getPanel(added)?.api.setActive();
				syncPanelFocusState();
			}
		}, [
			desktopTabEntries,
			desktopServerId,
			project.id,
			project.color,
			folder.id,
			isDockviewReady,
			isActive,
			syncPanelFocusState,
		]);
		useEffect(() => {
			// A link is followed where it was clicked. Every folder of the project
			// hears this, and only the one on screen can have been clicked in.
			if (!isActive) return;
			const openDocumentationLink = (event: Event) => {
				const path = (event as CustomEvent<{ path?: unknown }>).detail?.path;
				if (
					typeof path !== 'string' ||
					!path ||
					path.startsWith('/') ||
					path.includes('\\') ||
					path.split('/').some((part) => !part || part === '.' || part === '..')
				)
					return;
				void openFile(path);
			};
			window.addEventListener(
				'terminay-documentation-open',
				openDocumentationLink,
			);
			return () =>
				window.removeEventListener(
					'terminay-documentation-open',
					openDocumentationLink,
				);
		}, [isActive, openFile]);

		const handleOpenTerminalAt = useCallback(
			async (path: string, isDirectory = false) => {
				const api = dockviewApiRef.current;
				if (!api) {
					return;
				}

				let cwd = path;
				if (!isDirectory) {
					// If it's a file, get the parent directory.
					try {
						const clientPath = fileClientPath(path);
						const info = await fileViewerClient.listFolder(
							clientPath,
							fileClientProjectId,
							{ singlePage: true },
						);
						if (info.root !== clientPath) {
							cwd = path.substring(
								0,
								Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')),
							);
						}
					} catch {
						cwd = path.substring(
							0,
							Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')),
						);
					}
				}

				try {
					if (terminalPanelClientContext === null) {
						throw new Error('The server terminal client is unavailable.');
					}
					const sessionId = (
						await terminalPanelClientContext.client.create({
							cwd,
							projectId: project.id,
							...(projectedFolderId === undefined
								? {}
								: { folderId: projectedFolderId }),
						})
					).sessionId;
					suppressInitialTerminalActivity(sessionId);
					if (startRecordingAfterCreate) {
						void startRecordingForSession(sessionId);
					}
					const synchronized =
						await terminalPanelClientContext.workspaceSnapshotStore?.waitForSnapshot(
							(snapshot) => hasTerminalPresentation(snapshot, sessionId),
						);
					if (synchronized === null) {
						throw new Error(
							'Server did not publish a terminal panel for the created session.',
						);
					}
					const startedAt = performance.now();
					await new Promise<void>((resolve) => {
						const activateServerPanel = () => {
							const reconciledPanel = getPanelForSession(sessionId);
							if (reconciledPanel !== null) {
								reconciledPanel.api.setActive();
								setFocusedSessionId(sessionId);
								scheduleCreatedTerminalFocus(sessionId);
								requestFrameOrTimeout(publishWorkspaceInventory);
								resolve();
								return;
							}
							if (performance.now() - startedAt >= 2_000) {
								resolve();
								return;
							}
							window.requestAnimationFrame(activateServerPanel);
						};
						activateServerPanel();
					});
				} catch (error) {
					setErrorText(`Failed to open terminal: ${String(error)}`);
				}
			},
			[
				fileClientPath,
				fileClientProjectId,
				fileViewerClient,
				getPanelForSession,
				project.id,
				projectedFolderId,
				publishWorkspaceInventory,
				startRecordingAfterCreate,
				startRecordingForSession,
				terminalPanelClientContext,
				suppressInitialTerminalActivity,
			],
		);

		const {
			cancelFileExplorerNameDialog,
			cleanWorktreeDeleteCount,
			deletingWorktreePaths,
			directoryChildren,
			directoryCuts,
			directoryErrors,
			expandedPaths,
			fileExplorerNameDialog,
			gitStatuses,
			handleCopyPath,
			handleCopyRelativePath,
			handleDelete,
			handleDeleteCleanWorktrees,
			handleDeleteWorktree,
			handleRespondWorktreeSignIn,
			handleNewFile,
			handleNewFolder,
			handleOpenGitEntry,
			handlePullWorktreeFromOrigin,
			handleRename,
			handleRenameWorktree,
			handleLoadWorktreeChecks,
			handleRevealFolder,
			loadingPaths,
			pullingWorktreePaths,
			refreshFileExplorerTree,
			refreshGitStatusesForRoot,
			submitFileExplorerNameDialog,
			toggleDirectory,
			worktreePanelStatus,
		} = useFileExplorerController({
			fileObservationClient: explorerFileObservationClient,
			fileViewerClient,
			gitClient: rootScopedAuthority?.gitClient,
			isServerFileViewer: true,
			onOpenFile: openFile,
			onOperationError: reportFeatureFailure,
			onOperationSucceeded: clearFeatureFailure,
			onSetError: setErrorText,
			project: explorerProject,
			listingMemory: gitListingMemory,
			...(project.rootFolder ? { listingRoot: project.rootFolder } : {}),
		});
		const worktreePanelStatusRef = useRef(worktreePanelStatus);
		worktreePanelStatusRef.current = worktreePanelStatus;
		useEffect(() => {
			onWorktreeStatusChange?.();
		}, [onWorktreeStatusChange, worktreePanelStatus]);
		// The one worktree this folder stands for: what Changes reports.
		const changes = useMemo(
			() => folderChanges(folder, project.rootFolder, worktreePanelStatus),
			[folder, project.rootFolder, worktreePanelStatus],
		);
		// The dashboard shows a folder's pull request and checks on each of its
		// panels, so a change to them is published with the inventory. Keyed by
		// value: a fresh listing with the same facts publishes nothing.
		const folderWorktreeFacts =
			changes.kind === 'worktree'
				? worktreeFactsFromProperties(changes.worktree.properties)
				: undefined;
		const folderWorktreeFactsKey =
			folderWorktreeFacts === undefined
				? ''
				: JSON.stringify(folderWorktreeFacts);
		folderWorktreeFactsRef.current = folderWorktreeFacts;
		const publishedWorktreeFactsKeyRef = useRef('');
		useEffect(() => {
			if (publishedWorktreeFactsKeyRef.current === folderWorktreeFactsKey)
				return;
			publishedWorktreeFactsKeyRef.current = folderWorktreeFactsKey;
			publishWorkspaceInventory();
		}, [folderWorktreeFactsKey, publishWorkspaceInventory]);
		const isWorktreeMissing =
			changes.kind === 'worktree' && changes.worktree.isPrunable === true;
		worktreeMissingRef.current = isWorktreeMissing;
		// The directory can vanish, and a listing fail for it, before Git has
		// reported the worktree missing. That failure is the same news the Files
		// pane now gives, so it is withdrawn rather than left standing beside it.
		useEffect(() => {
			if (!isWorktreeMissing) return;
			const failure = featureFailureRef.current;
			if (failure?.feature !== 'Explorer') return;
			setErrorText((current) => {
				if (current !== failure.message) return current;
				featureFailureRef.current = null;
				return null;
			});
		}, [isWorktreeMissing]);
		const isRenderingStatusBar =
			isActive && isStatusBarVisible && statusBarSlot !== null;
		const focusedTerminalStatus = useFocusedTerminalStatus({
			apiRef: dockviewApiRef,
			focusedSessionId,
			getCwd: getServerTerminalCwd,
			isActive: isRenderingStatusBar,
			isDockviewReady,
		});
		const focusedFileStatus = useFocusedFileStatus({
			apiRef: dockviewApiRef,
			isActive: isRenderingStatusBar,
			isDockviewReady,
		});
		// The Folders column's own menu: what is done to the folders as a list.
		// It joins the ⋯ button that opened it.
		const [foldersMenuButton, setFoldersMenuButton] =
			useState<HTMLElement | null>(null);
		const foldersMenuAnchor = useMemo(
			() => ({ current: foldersMenuButton }),
			[foldersMenuButton],
		);
		const openFolder = useCallback(
			(folderPath: string) => {
				const api = dockviewApiRef.current;
				if (!api) {
					return;
				}

				const existingPanelId = folderPathPanelMapRef.current.get(folderPath);
				if (existingPanelId) {
					const existingPanel = api.getPanel(existingPanelId);
					if (existingPanel) {
						existingPanel.api.setActive();
						syncPanelFocusState();
						return;
					}
				}

				const panelId = nextWindowPanelId('folder');
				const title =
					folderPath.split(/[/\\]/).filter(Boolean).pop() || folderPath;

				const panel = api.addPanel<
					FolderPanelInstanceParams & {
						onRename?: (path: string) => void;
						onDelete?: (path: string) => void;
						onNewFile?: (dirPath: string) => void;
						onNewFolder?: (dirPath: string) => void;
						onOpenTerminal?: (path: string) => void;
						onCopyPath?: (path: string) => void;
						onCopyRelativePath?: (path: string) => void;
						projectRootPath?: string;
					}
				>({
					component: 'folder',
					id: panelId,
					params: {
						color: project.color,
						folderPath,
						inheritsProjectColor: true,
						isFocused: false,
						onRename: handleRename,
						onDelete: handleDelete,
						onNewFile: handleNewFile,
						onNewFolder: handleNewFolder,
						onOpenTerminal: handleOpenTerminalAt,
						onCopyPath: handleCopyPath,
						onCopyRelativePath: handleCopyRelativePath,
						projectColor: project.color,
						projectId: project.id,
						projectRootPath: folderRootPath,
					},
					position: api.activePanel
						? {
								direction: 'within',
								referenceGroup: api.activePanel.group.id,
							}
						: undefined,
					tabComponent: 'folderTab',
					title,
				});

				folderPathPanelMapRef.current.set(folderPath, panel.id);
				panel.api.setActive();
				syncPanelFocusState();
			},
			[
				handleDelete,
				handleCopyPath,
				handleCopyRelativePath,
				handleNewFile,
				handleNewFolder,
				handleOpenTerminalAt,
				handleRename,
				folderRootPath,
				project.color,
				project.id,
				syncPanelFocusState,
			],
		);
		const setProjectRootFolderToWorkingDirectory = useCallback(async () => {
			const sessionId = getActiveSessionId();
			if (!sessionId) {
				setErrorText(
					'Open a terminal before setting the project root to its working directory.',
				);
				return;
			}

			try {
				const cwd = await getServerTerminalCwd(sessionId);
				if (!cwd) {
					setErrorText(
						'The active terminal does not have a working directory yet.',
					);
					return;
				}

				const nextRootFolder = cwd.trim();

				if (!nextRootFolder) {
					setErrorText(
						'The active terminal does not have a working directory yet.',
					);
					return;
				}

				const workspaceSnapshotStore =
					terminalPanelClientContext?.workspaceSnapshotStore;
				if (workspaceSnapshotStore === undefined) {
					onUpdateProject(project.id, { rootFolder: nextRootFolder });
					void refreshGitStatusesForRoot(nextRootFolder, true, undefined, 'root');
				} else {
					const committed = await workspaceSnapshotStore.setProjectRoot({
						projectId: project.id,
						root: nextRootFolder,
					});
					void refreshGitStatusesForRoot(committed.root, true, undefined, 'root');
				}
				setErrorText(null);
				setIsMacroLauncherOpen(false);
				setMacroQuery('');
			} catch (error) {
				const message = error instanceof Error ? error.message : String(error);
				setErrorText(`Unable to set the project root folder: ${message}`);
			}
		}, [
			getActiveSessionId,
			getServerTerminalCwd,
			onUpdateProject,
			project.id,
			refreshGitStatusesForRoot,
			terminalPanelClientContext?.workspaceSnapshotStore,
		]);

		const executeMacro = useCallback(
			async (
				macro: MacroDefinition,
				values: Record<string, MacroFieldValue>,
			) => {
				setMacroToRun(null);
				setMacroFieldValues({});
				setMacroFileSearchRootPath('');
				setIsMacroLauncherOpen(false);
				setMacroQuery('');
				setSelectedMacroIndex(0);
				await executeMacroRun(macro, values);
			},
			[executeMacroRun],
		);

		const {
			closeMacroLauncher,
			closeMacroParameterModal,
			isMacroLauncherOpen,
			macroFieldValues,
			macroFileSearchRootPath,
			macroLauncherInputRef,
			macroLauncherItemRefs,
			macroLauncherListRef,
			macroQuery,
			macroToRun,
			runMacro,
			selectedMacroIndex,
			setIsMacroLauncherOpen,
			setMacroFieldValues,
			setMacroFileSearchRootPath,
			setMacroQuery,
			setMacroToRun,
			setSelectedMacroIndex,
			validateMacroValues,
		} = useMacroLauncherController({
			executeMacro,
			focusActiveTerminal,
			getActiveSessionId,
			getServerTerminalCwd,
			projectRoot: project.rootFolder,
		});
		const shellProfilesClient = useMemo(
			() =>
				terminalPanelClientContext?.applicationClient === undefined
					? null
					: new ShellProfilesClient(
							new TerminayClientFacade(
								terminalPanelClientContext.applicationClient,
							),
						),
			[terminalPanelClientContext?.applicationClient],
		);
		// The profile menu grows out of a group's chevron (rule 27), or opens at
		// the top of the workspace when the project has no group to hold one.
		const [profileMenu, setProfileMenu] = useState<{
			entries: readonly ShellProfileCatalogueEntry[];
			groupId?: string;
			at: { x: number; y: number } | null;
		} | null>(null);
		const profileMenuAnchorRef = useRef<HTMLElement | null>(null);
		const profileMenuOpenRef = useRef(false);
		profileMenuOpenRef.current = profileMenu !== null;
		// Each open asks for the catalogue anew; only the latest answer is shown.
		const profileMenuRequestRef = useRef(0);
		// Opened by no element of the workspace (the Command Bar), focus has
		// nothing to go back to, so the active terminal takes it.
		const profileMenuFromCommandBarRef = useRef(false);
		const closeProfileMenu = useCallback(() => {
			profileMenuRequestRef.current += 1;
			setProfileMenu(null);
			const toTerminal = profileMenuFromCommandBarRef.current;
			// A menu in a popped-out window leaves focus to that window.
			const owner = profileMenuAnchorRef.current?.ownerDocument ?? document;
			if (owner !== document) return;
			window.requestAnimationFrame(() => {
				const now = document.activeElement;
				if (toTerminal || !now || now === document.body) focusActiveTerminal();
			});
		}, [focusActiveTerminal]);
		const openProfileChooser = useCallback(
			async (from?: Element | null) => {
				if (!shellProfilesClient) {
					setErrorText('Shell profiles are unavailable on this server.');
					return;
				}
				const api = dockviewApiRef.current;
				const group =
					(from
						? api?.groups.find((candidate) => candidate.element.contains(from))
						: undefined) ??
					api?.activeGroup ??
					undefined;
				// Looked up in the group itself: other projects' workspaces stay
				// mounted, each with chevrons of its own.
				const chevron =
					group?.element.querySelector<HTMLElement>(
						'.terminay-add-profile-tab-button',
					) ?? null;
				if (
					profileMenuOpenRef.current &&
					chevron !== null &&
					profileMenuAnchorRef.current === chevron
				) {
					// A second press on the chevron closes its menu.
					closeProfileMenu();
					return;
				}
				const request = ++profileMenuRequestRef.current;
				setIsMacroLauncherOpen(false);
				setMacroQuery('');
				try {
					const catalogue = await shellProfilesClient.catalogue();
					if (request !== profileMenuRequestRef.current) return;
					// A chevron hidden with its tab strip (the compact chrome) has no
					// box to grow out of.
					profileMenuAnchorRef.current =
						chevron?.isConnected && chevron.getClientRects().length > 0 ? chevron : null;
					profileMenuFromCommandBarRef.current = !from;
					const box = workspaceRef.current?.getBoundingClientRect();
					setProfileMenu({
						entries: catalogue.entries.filter(
							(entry) => entry.availability.available,
						),
						...(group ? { groupId: group.id } : {}),
						at:
							profileMenuAnchorRef.current || !box
								? null
								: {
										x: box.left + Math.max(0, box.width / 2 - PROFILE_MENU_WIDTH / 2),
										y: box.top,
									},
					});
					setErrorText(null);
				} catch (error) {
					if (request !== profileMenuRequestRef.current) return;
					setErrorText(
						`Unable to load shell profiles: ${error instanceof Error ? error.message : String(error)}`,
					);
				}
			},
			[closeProfileMenu, setIsMacroLauncherOpen, setMacroQuery, shellProfilesClient],
		);
		const profileMenuIsOpen = profileMenu !== null;
		useEffect(() => {
			// A project put behind another closes its menu and drops a load in flight.
			if (isActive) return;
			profileMenuRequestRef.current += 1;
			setProfileMenu(null);
		}, [isActive]);
		useEffect(() => {
			if (!profileMenuIsOpen) return;
			// Opened from the Command Bar, the terminal takes focus back as the
			// bar closes; the menu takes it once it has drawn, unless the person
			// has already moved within it.
			const frame = window.requestAnimationFrame(() => {
				const owner = profileMenuAnchorRef.current?.ownerDocument ?? document;
				const surface = owner
					.querySelector('[role="menu"][aria-label="New terminal with profile"]')
					?.closest<HTMLElement>('.tds-menu, .tds-sheet');
				if (!surface || surface.contains(owner.activeElement)) return;
				surface
					.querySelector<HTMLElement>('.tds-find-input, [role="menuitem"]')
					?.focus();
			});
			return () => window.cancelAnimationFrame(frame);
		}, [profileMenuIsOpen]);
		useEffect(() => {
			if (!profileMenu) return;
			// Dockview may draw the header anew; a menu whose chevron has gone
			// closes rather than jumping to the corner.
			const subscription = dockviewApiRef.current?.onDidLayoutChange(() => {
				const anchor = profileMenuAnchorRef.current;
				if (anchor && (!anchor.isConnected || anchor.getClientRects().length === 0))
					closeProfileMenu();
			});
			return () => subscription?.dispose();
		}, [closeProfileMenu, profileMenu]);
		const {
			isOpen: isTerminalSwitcherOpen,
			items: terminalSwitcherItems,
			select: selectTerminalSwitcherItem,
			selectAndCommit: selectAndCommitTerminalSwitcherItem,
			selectedIndex: terminalSwitcherIndex,
		} = useTerminalSwitcherController({
			apiRef: dockviewApiRef,
			blocked: isMacroLauncherOpen || macroToRun !== null,
			isActive,
			onClearError: () => setErrorText(null),
		});
		const macroParameterModal = useDraggableModal(macroToRun !== null);
		/** The required macro parameter that was left empty when Type macro was pressed. */
		const [macroMissingField, setMacroMissingField] = useState<string | null>(
			null,
		);
		const fileExplorerNameModal = useDraggableModal(
			fileExplorerNameDialog !== null,
		);

		const syncFocusedTerminalTabs = useCallback((sessionId: string | null) => {
			const api = dockviewApiRef.current;
			if (!api) {
				return;
			}

			for (const [
				panelId,
				panelSessionId,
			] of panelSessionMapRef.current.entries()) {
				const panel = api.getPanel(panelId);
				if (!panel) {
					continue;
				}

				const isFocused = panelSessionId === sessionId;
				if (panel.params?.isFocused === isFocused) {
					continue;
				}

				panel.api.updateParameters({ isFocused });
			}
		}, []);

		// The handlers a terminal's tab is given close over these. A new token
		// means every terminal needs them again; the same token means a
		// terminal that already has them keeps them.
		const macroTabHandlers = useMemo(
			() => ({}),
			[
				cancelMacroRun,
				clearFinishedMacroRunsForSession,
				clearMacroRunForSession,
				onMoveTerminalToProject,
				project.id,
			],
		);
		const macroTabHandlersRef = useRef(new Map<string, object>());
		const syncRunningMacroTabs = useCallback(() => {
			const api = dockviewApiRef.current;
			if (!api) {
				return;
			}
			const projectsForMove = getProjectsForTerminalMove();

			for (const [
				panelId,
				panelSessionId,
			] of panelSessionMapRef.current.entries()) {
				const panel = api.getPanel(panelId);
				if (!panel) {
					continue;
				}

				// Dockview renders a panel and its tab again for every parameter
				// update, changed or not, and this runs for every terminal each
				// time any of its inputs is replaced: only what differs is handed
				// over, and a terminal nothing changed for is left alone.
				const next: Record<string, unknown> = {};
				const macroRuns =
					runningMacroRunsBySession[panelSessionId] ?? NO_MACRO_RUNS;
				if (panel.params?.macroRuns !== macroRuns) next.macroRuns = macroRuns;
				if (!sameJsonValue(panel.params?.projectsForMove, projectsForMove))
					next.projectsForMove = projectsForMove;
				if (macroTabHandlersRef.current.get(panelId) !== macroTabHandlers) {
					macroTabHandlersRef.current.set(panelId, macroTabHandlers);
					next.onClearFinishedMacroRuns = () =>
						clearFinishedMacroRunsForSession(panelSessionId);
					next.onClearMacroRun = (runId: string) =>
						clearMacroRunForSession(panelSessionId, runId);
					next.onCancelMacroRun = cancelMacroRun;
					next.onMoveToProject = (targetProjectId: string) =>
						onMoveTerminalToProject(project.id, panelId, targetProjectId);
				}
				if (Object.keys(next).length > 0) panel.api.updateParameters(next);
			}
			for (const panelId of macroTabHandlersRef.current.keys())
				if (!panelSessionMapRef.current.has(panelId))
					macroTabHandlersRef.current.delete(panelId);
		}, [
			cancelMacroRun,
			clearFinishedMacroRunsForSession,
			clearMacroRunForSession,
			getProjectsForTerminalMove,
			macroTabHandlers,
			onMoveTerminalToProject,
			project.id,
			runningMacroRunsBySession,
		]);

		useEffect(() => {
			const api = dockviewApiRef.current;

			for (const group of api?.groups ?? []) {
				for (const panel of group.panels) {
					const params = panel.params as PanelTabAppearance | undefined;
					if (!params || !('inheritsProjectColor' in params)) {
						continue;
					}

					const inheritsProjectColor = params.inheritsProjectColor === true;
					panel.api.updateParameters({
						projectColor: project.color,
						...(inheritsProjectColor ? { color: project.color } : {}),
					});
				}
			}

			requestFrameOrTimeout(publishWorkspaceInventory);
		}, [
			project.id,
			project.title,
			project.emoji,
			project.color,
			publishWorkspaceInventory,
		]);

		useEffect(() => {
			const api = dockviewApiRef.current;
			if (!api) {
				return;
			}

			for (const [panelId] of panelSessionMapRef.current.entries()) {
				const panel = api.getPanel(panelId);
				if (!panel) {
					continue;
				}

				panel.api.updateParameters({
					showActiveTabActivityIndicator:
						settings.activityIndicators.showActiveTabs,
					showFinishedTabActivityIndicator:
						settings.activityIndicators.showFinishedTabs,
				});
			}

			requestFrameOrTimeout(publishWorkspaceInventory);
		}, [
			publishWorkspaceInventory,
			settings.activityIndicators.showActiveTabs,
			settings.activityIndicators.showFinishedTabs,
		]);

		const renameTerminal = useCallback(
			(panelId: string, title: string) => {
				// The server's panel record is the title. A terminal in a folder
				// that is not on screen has no tab here to follow it.
				terminalClientContext?.workspaceSnapshotStore
					?.updatePanel({ panelId, patch: { title } })
					.catch((error: unknown) =>
						setErrorText(
							`Unable to rename the terminal: ${error instanceof Error ? error.message : String(error)}`,
						),
					);
				const panel = dockviewApiRef.current?.getPanel(panelId);
				if (!panel) return;
				panel.api.setTitle(title);
				requestFrameOrTimeout(publishWorkspaceInventory);
			},
			[publishWorkspaceInventory, terminalClientContext],
		);

		// A save of the worktree choice, until this window's snapshot shows it.
		const worktreeChoiceSaveRef = useRef<Promise<void> | null>(null);

		const openTerminalEditWindow = useCallback(
			async (panelId: string) => {
				// The editor closes before its save arrives back. Opened again at
				// once it would show the earlier choice, and turning that round
				// would look like no change.
				if (worktreeChoiceSaveRef.current) await worktreeChoiceSaveRef.current;
				const api = dockviewApiRef.current;
				if (!api) {
					return;
				}

				const panel = api.getPanel(panelId);
				if (!panel) {
					return;
				}

				const sessionId = panel.params?.sessionId ?? null;
				const canonicalPanel =
					terminalClientContext?.workspaceSnapshotStore?.snapshot?.panels[
						panelId
					];
				const titleDraft = terminalTitleDraft(
					canonicalPanel,
					panel.title ?? 'Tab',
				);
				// File and folder tabs open this editor too; only a terminal
				// creates worktrees.
				const movesToCreatedWorktree = sessionId
					? canonicalPanel?.movesToCreatedWorktree !== false
					: undefined;

				try {
					const result = await auxiliaryRoutes.editTerminalTab({
						kind: 'terminal',
						draft: {
							activityIndicatorsEnabled: areTerminalActivityIndicatorsEnabled(
								panel.params,
							),
							color: getEffectiveTerminalTabColor(panel.params, project.color),
							emoji: panel.params?.emoji ?? '',
							inheritsProjectColor:
								panel.params?.inheritsProjectColor ??
								panel.params?.color === project.color,
							...(movesToCreatedWorktree === undefined
								? {}
								: { movesToCreatedWorktree }),
							projectColor: project.color,
							...titleDraft,
						},
					});
					if (!result) {
						return;
					}

					// An empty name returns the tab to its automatic title.
					const { patchTitle, shownTitle: nextTitle } =
						terminalTitleSubmission(
							titleDraft,
							result.title,
							panel.title ?? 'Tab',
						);
					const nextEmoji = result.emoji.trim();
					const nextColor = result.color;
					const workspaceStore = terminalClientContext?.workspaceSnapshotStore;
					const nextMoves = result.movesToCreatedWorktree;
					const movesChanged = nextMoves !== movesToCreatedWorktree;
					// A file or folder tab may be this window's alone. The server has
					// no such panel to update, and the edit is applied below.
					if (
						workspaceStore !== undefined &&
						(sessionId || canonicalPanel !== undefined)
					) {
						const saved = workspaceStore.updatePanel({
							panelId,
							patch: {
								title: patchTitle,
								emoji: nextEmoji,
								color: nextColor,
								inheritsProjectColor: result.inheritsProjectColor,
								activityIndicatorsEnabled: result.activityIndicatorsEnabled,
								// Sent only when changed here, so saving another edit
								// never writes back a choice another device has since
								// changed.
								...(movesChanged ? { movesToCreatedWorktree: nextMoves } : {}),
							},
						});
						if (movesChanged) {
							const shown = saved
								.then(() =>
									workspaceStore.waitForSnapshot(({ panels }) => {
										const current = panels[panelId];
										return (
											current === undefined ||
											(current.movesToCreatedWorktree !== false) === nextMoves
										);
									}),
								)
								.then(
									() => undefined,
									() => undefined,
								)
								.finally(() => {
									if (worktreeChoiceSaveRef.current === shown)
										worktreeChoiceSaveRef.current = null;
								});
							worktreeChoiceSaveRef.current = shown;
						}
						await saved;
					}

					// The title stream may already have delivered the resolved title
					// while updatePanel was in flight. Only older servers without
					// title sources need the editor's local display fallback.
					if (nextTitle !== undefined) panel.api.setTitle(nextTitle);
					panel.api.updateParameters({
						activityIndicatorsEnabled: result.activityIndicatorsEnabled,
						emoji: nextEmoji,
						color: nextColor,
						inheritsProjectColor: result.inheritsProjectColor,
						projectColor: project.color,
					});

					requestFrameOrTimeout(publishWorkspaceInventory);
				} finally {
					// Closing the editor returns the person to their terminal; it
					// must not dismiss an error that arrived while it was open.
					window.requestAnimationFrame(() => {
						if (sessionId) {
							activateTerminal(panelId, sessionId, { keepError: true });
							return;
						}

						focusActiveTerminal();
					});
				}
			},
			[
				activateTerminal,
				auxiliaryRoutes,
				focusActiveTerminal,
				project.color,
				project.id,
				project.title,
				project.emoji,
				publishWorkspaceInventory,
				terminalClientContext?.workspaceSnapshotStore,
			],
		);

		const clearActiveTerminal = useCallback(() => {
			const sessionId = getActiveSessionId();
			if (!sessionId) {
				setErrorText('Open a terminal before clearing it.');
				return;
			}

			setErrorText(null);
			window.dispatchEvent(
				new CustomEvent('terminay-clear-terminal', {
					detail: { sessionId },
				}),
			);
			setIsMacroLauncherOpen(false);
			setMacroQuery('');
		}, [getActiveSessionId]);

		const copyActiveTerminalSelection = useCallback(
			(event: ClipboardEvent) => {
				const sessionId = getActiveSessionId();
				if (
					!sessionId ||
					!isTerminalCopySource(
						event.target,
						document.getSelection(),
						sessionId,
					)
				) {
					return;
				}

				window.dispatchEvent(
					new CustomEvent('terminay-copy-terminal', {
						detail: { sessionId },
					}),
				);
			},
			[getActiveSessionId],
		);

		const openActiveTerminalSettings = useCallback(() => {
			const activePanel = dockviewApiRef.current?.activePanel;
			if (!activePanel) {
				setErrorText('Open a tab before editing its settings.');
				return;
			}

			setErrorText(null);
			setIsMacroLauncherOpen(false);
			setMacroQuery('');
			void openTerminalEditWindow(activePanel.id);
		}, [openTerminalEditWindow]);

		const openProjectSettings = useCallback(() => {
			setErrorText(null);
			setIsMacroLauncherOpen(false);
			setMacroQuery('');
			void onEditProject(project.id);
		}, [onEditProject, project.id]);

		const runAiTabMetadata = useCallback(
			async (target: AiTabMetadataTarget, targetPanelId?: string) => {
				setIsMacroLauncherOpen(false);
				setMacroQuery('');

				const api = dockviewApiRef.current;
				const activePanel = targetPanelId
					? api?.getPanel(targetPanelId)
					: api?.activePanel;
				const sessionId = activePanel?.params?.sessionId;
				if (!activePanel || !sessionId) {
					setErrorText('Open a terminal before generating tab metadata.');
					return;
				}

				const targetSettings = settings.aiTabMetadata[target];
				if (targetSettings.provider === 'disabled') {
					setErrorText(
						`Enable an AI provider for tab ${target === 'title' ? 'titles' : 'notes'} in Settings first.`,
					);
					return;
				}

				const provider = targetSettings.provider;
				const providerLabel = provider === 'codex' ? 'Codex' : 'Claude Code';
				const model =
					provider === 'codex'
						? targetSettings.codexModel
						: targetSettings.claudeCodeModel;
				if (!model.trim()) {
					setErrorText(
						`Choose a ${providerLabel} model in Settings before generating tab metadata.`,
					);
					return;
				}

				const inFlightKey = `${sessionId}:${target}`;
				if (aiGenerationInFlightRef.current.has(inFlightKey)) {
					setErrorText(`Already generating a tab ${target} for this terminal.`);
					return;
				}

				aiGenerationInFlightRef.current.add(inFlightKey);
				setErrorText(null);
				// The title itself is the server's. Show progress beside it rather
				// than writing a placeholder a reconcile would replace.
				if (target === 'title')
					activePanel.api.updateParameters({ aiTitlePending: true });

				try {
					if (
						serverAiClient === undefined ||
						terminalClientContext === undefined
					)
						throw new Error(
							'AI metadata is unavailable on the selected server.',
						);
					// A note still being typed must reach the server first, so the
					// revision this generation is checked against includes it.
					if (target === 'note')
						await terminalNoteSync.flush(activePanel.id);
					// The server applies the result to the panel; it arrives here as
					// workspace state, like a title or note set anywhere else.
					await serverAiClient.generateMetadata({
						model,
						provider: provider === 'claudeCode' ? 'claude-code' : provider,
						requestId: crypto.randomUUID(),
						target: {
							panelId: activePanel.id,
							projectId: project.id,
							serverId: terminalClientContext.serverId,
							sessionId,
						},
						targetType: target === 'title' ? 'title' : 'note',
					});
					setErrorText(null);
				} catch (error) {
					const cause =
						error instanceof Error &&
						typeof error.cause === 'object' &&
						error.cause !== null
							? (error.cause as { code?: unknown })
							: null;
					if (cause?.code === 'conflict') {
						setErrorText(
							`The tab ${target} was changed while AI was generating, so your edit was kept. Run the command again to generate a new ${target}.`,
						);
					} else {
						const message =
							error instanceof Error ? error.message : String(error);
						setErrorText(`Unable to generate tab ${target}: ${message}`);
					}
				} finally {
					if (target === 'title')
						activePanel.api.updateParameters({ aiTitlePending: false });
					aiGenerationInFlightRef.current.delete(inFlightKey);
				}
			},
			[
				project.id,
				serverAiClient,
				settings.aiTabMetadata,
				terminalClientContext,
				terminalNoteSync,
			],
		);

		const runAiTabMetadataRef = useRef(runAiTabMetadata);
		runAiTabMetadataRef.current = runAiTabMetadata;

		const createProject = useCallback(async () => {
			setErrorText(null);
			setIsMacroLauncherOpen(false);
			setMacroQuery('');
			await onAddProject();
		}, [onAddProject]);

		const toggleFileExplorerSidebar = useCallback(() => {
			setErrorText(null);
			setIsMacroLauncherOpen(false);
			setMacroQuery('');
			onUpdateProject(project.id, {
				isFileExplorerOpen: !project.isFileExplorerOpen,
			});
		}, [onUpdateProject, project.id, project.isFileExplorerOpen]);

		const addTerminal = useTerminalCreationController({
			apiRef: dockviewApiRef,
			createSession:
				terminalPanelClientContext === null
					? null
					: async (request) => {
							const session =
								await terminalPanelClientContext.client.create(request);
							// Admit the immutable server session before the creation command
							// resolves. Journal records may arrive as soon as the server creates
							// the PTY, before a focus-driven React effect observes its panel.
							serverAgentStatusClient?.mergeSessionScope([session.sessionId]);
							return session;
						},
			...(projectedFolderId === undefined
				? {}
				: { folderId: projectedFolderId }),
			onError: setErrorText,
			projectId: project.id,
			startRecordingAfterCreate,
			sendInput: sendTerminalPanelInput,
			startRecording: startRecordingForSession,
			splitPanel:
				terminalPanelClientContext?.workspaceSnapshotStore === undefined
					? undefined
					: (request) =>
							terminalPanelClientContext.workspaceSnapshotStore!.splitPanel(
								request,
							),
			suppressInitialActivity: suppressInitialTerminalActivity,
			waitForCreatedTerminal:
				terminalPanelClientContext === null
					? undefined
					: async (sessionId) =>
							(await terminalPanelClientContext.workspaceSnapshotStore?.waitForSnapshot(
								(snapshot) => hasTerminalPresentation(snapshot, sessionId),
							)) !== null,
		});
		const profileMenuItems = useMemo<MenuItem[]>(
			() =>
				(profileMenu?.entries ?? []).map((entry) => ({
					id: entry.id,
					label: entry.name,
					detail: shellProfileSourceLabel(entry.source),
					...(entry.icon ? { mark: <span aria-hidden="true">{entry.icon}</span> } : {}),
					group:
						entry.kind === 'system'
							? 'System default'
							: entry.kind === 'discovered'
								? 'Discovered on this server'
								: 'Custom profiles',
					onSelect: () => {
						// The server places a new terminal beside the active panel,
						// so the chevron's group is made active first.
						const groupId = profileMenu?.groupId;
						const group = groupId ? dockviewApiRef.current?.getGroup(groupId) : undefined;
						if (group?.activePanel && group !== dockviewApiRef.current?.activeGroup)
							group.activePanel.api.setActive();
						void addTerminal({
							profileId: entry.id,
							...(groupId ? { groupId } : {}),
						});
					},
				})),
			[addTerminal, profileMenu],
		);

		const runGitPushAgent = useCallback(
			(action: GitPushAgentAction, target: GitPushMenuTarget) => {
				const config = settings.gitPushAgent;
				if (config.provider === 'disabled') return;

				const actionMeta = GIT_PUSH_AGENT_ACTIONS.find(
					(entry) => entry.action === action,
				);
				if (!actionMeta) {
					return;
				}

				const task =
					actionMeta.action === 'default'
						? `Commit all of my current changes onto the default branch "${formatGitPushBranchLabel(target.defaultBranch ?? 'main')}" and push it. If that branch is already checked out in another worktree, make the commit from that worktree instead of checking it out here.`
						: actionMeta.task;
				const model =
					config.provider === 'claudeCode'
						? config.claudeCodeModel
						: config.codexModel;
				const prompt = buildGitPushAgentPrompt(
					config.prompt,
					task,
					target.branch,
					target.defaultBranch,
				);
				const command = buildGitPushAgentCommand(
					config.provider,
					model,
					prompt,
				);

				void addTerminal({
					cwd: target.cwd,
					title: 'Push agent',
					initialInput: command,
				});
			},
			[addTerminal, settings.gitPushAgent],
		);

		const {
			closeGitPushMenu,
			gitPushMenuPosition,
			handleOpenWorktreePushMenu,
			launchGitPushAgent,
			gitPushMenuAnchor,
		} = useGitPushMenuController({
			defaultBranch: worktreePanelStatus?.defaultBranch,
			isAgentEnabled: settings.gitPushAgent.provider !== 'disabled',
			onDisabled: () => {
				setErrorText(
					'Choose a Git Push agent in Settings → AI → Git push agent first.',
				);
				void auxiliaryRoutes.openSettings('git-push-agent');
			},
			onLaunchAgent: runGitPushAgent,
		});

		const exportTerminalForMove = useCallback(
			(
				panelId: string,
				options: { handOver?: boolean } = {},
			): MovedTerminalTab | null => {
				const exportIt = () =>
					exportTerminalPresentationForMove({
						api: dockviewApiRef.current,
						context: {
							defaultServerProjectId: terminalPanelClientContext?.projectId,
							runningMacroRunsBySession,
						},
						movingSessionIds: movingTerminalSessionIdsRef.current,
						panelId,
					});
				return options.handOver === true ? handOverPanel(exportIt) : exportIt();
			},
			[
				handOverPanel,
				runningMacroRunsBySession,
				terminalPanelClientContext?.projectId,
			],
		);

		const exportProjectForMove = useCallback(
			(): MovedProject | null =>
				exportProjectPresentationsForMove({
					api: dockviewApiRef.current,
					context: {
						defaultServerProjectId: terminalPanelClientContext?.projectId,
						runningMacroRunsBySession,
					},
					movingSessionIds: movingTerminalSessionIdsRef.current,
				}),
			[runningMacroRunsBySession, terminalPanelClientContext?.projectId],
		);

		const folderSessionMemoryKey = frontMemoryKey;
		const { acceptMovedTerminal, acceptServerTerminal } =
			useTerminalAdoptionController({
				activeSessionMemoryKey: folderSessionMemoryKey,
				apiRef: dockviewApiRef,
				cancelMacroRun,
				clearFinishedMacroRuns: clearFinishedMacroRunsForSession,
				clearMacroRun: clearMacroRunForSession,
				getProjectsForMove: getProjectsForTerminalMove,
				onError: setErrorText,
				onMoveToProject: onMoveTerminalToProject,
				onUpdateNote: terminalNoteSync.edit,
				panelSessionsRef: panelSessionMapRef,
				project,
				publishWorkspaceInventory,
				registerTerminalContextReader,
				replaceMacroRuns: replaceMacroRunsForSession,
				revealRecording,
				setFocusedSessionId,
				showActiveTabActivityIndicator:
					settings.activityIndicators.showActiveTabs,
				showFinishedTabActivityIndicator:
					settings.activityIndicators.showFinishedTabs,
				startRecording: startRecordingForSession,
				stopRecording: stopRecordingForSession,
				syncPanelFocusState,
				terminalCounterRef,
				terminalServerIdentity: terminalPanelClientContext,
			});

		const reconcileServerPanels = useCallback(
			(
				panels: readonly ServerWorkspacePanel[],
				canHandOver?: (panel: ServerWorkspacePanel) => boolean,
			) => {
				const api = dockviewApiRef.current;
				if (!api) return;
				const canonicalById = new Map(panels.map((panel) => [panel.id, panel]));
				const canonicalBySessionId = new Map(
					panels.flatMap((panel) =>
						panel.sessionId === undefined
							? []
							: [[panel.sessionId, panel] as const],
					),
				);
				for (const [panelId, sessionId] of panelSessionMapRef.current) {
					const canonical =
						canonicalById.get(panelId) ?? canonicalBySessionId.get(sessionId);
					const panel = api.getPanel(panelId);
					if (canonical === undefined) {
						terminalNoteSync.forget(panelId);
						if (panel) api.removePanel(panel);
						continue;
					}
					if (!panel) continue;
					// The server moved this terminal to another project, which now
					// presents it. Letting go of it here closes nothing: the panel
					// and its session stay live under the project that owns them.
					if (canonical.projectId !== project.id) {
						movingTerminalSessionIdsRef.current.add(sessionId);
						handOverPanel(() => api.removePanel(panel));
						continue;
					}
					// Likewise for another folder of this project, which changes
					// nothing about the terminal but where it is shown. It is kept
					// here until that folder's workspace can show it, so it is never
					// shown by neither.
					if (
						projectedFolderId !== undefined &&
						canonical.folderId !== projectedFolderId
					) {
						if (canHandOver?.(canonical) === false) continue;
						movingTerminalSessionIdsRef.current.add(sessionId);
						handOverPanel(() => api.removePanel(panel));
						continue;
					}
					// What the tab displays is the title the server published for
					// the terminal, when it publishes one; the workspace's own title
					// (its name, else its default) otherwise.
					const displayed =
						terminalClientContext?.terminalTitleStore?.title(panelId) ??
						canonical.title;
					if (displayed !== undefined && panel.title !== displayed) {
						panel.api.setTitle(displayed);
						requestFrameOrTimeout(publishWorkspaceInventory);
					}
					const localNote = panel.params?.terminalNote;
					const noteAction = decideTerminalNoteReconcile({
						canonicalNote: canonical.note,
						localNote,
						firstSeen: terminalNoteSync.markSeen(panelId),
						hasPendingEdit: terminalNoteSync.hasPendingEdit(panelId),
					});
					if (noteAction === 'adopt') terminalNoteSync.edit(panelId, localNote);
					else if (noteAction === 'apply')
						panel.api.updateParameters({ terminalNote: canonical.note });
					// Dockview re-renders a panel and its tab on every parameter
					// update, changed or not, and this runs for every panel at every
					// workspace revision: only what differs is handed over.
					const appearance = changedTerminalAppearance(panel.params, canonical);
					const recording = terminalRecordingParameters(canonical);
					const recordingChanged =
						(serverOwnsWorkspaceRecording || canonical.recording !== undefined) &&
						(recording.recordingStatus !== panel.params?.recordingStatus ||
							recording.recordingId !== (panel.params?.recordingId ?? null) ||
							recording.recordingError !== (panel.params?.recordingError ?? null));
					if (recordingChanged || Object.keys(appearance).length > 0)
						panel.api.updateParameters({
							...appearance,
							...(recordingChanged ? recording : {}),
						});
				}
			},
			[
				handOverPanel,
				project.id,
				projectedFolderId,
				publishWorkspaceInventory,
				serverOwnsWorkspaceRecording,
				terminalClientContext?.terminalTitleStore,
				terminalNoteSync,
			],
		);

		// The active terminal's server's workflow templates, and Resume.
		const workflowServers = useContext(WorkflowsContext);
		const reportWorkflowError = useCallback(
			(message: string) => setErrorText(message),
			[],
		);
		const workflowCommands = useWorkflowCommands({
			servers: workflowServers,
			serverId: terminalPanelClientContext?.serverId,
			projectId: project.id,
			isOpen: isMacroLauncherOpen,
			getActiveSessionId,
			close: closeMacroLauncher,
			focusTerminal: focusActiveTerminal,
			onError: reportWorkflowError,
		});

		const isDesktopHost = useIsDesktopHost();
		// Bot messages leave the Command Bar as places do: closed, with no
		// terminal focused, since Home comes to the front.
		const leaveCommandBarForMessage = useCallback(() => {
			setIsMacroLauncherOpen(false);
			setMacroQuery('');
		}, [setIsMacroLauncherOpen, setMacroQuery]);
		const commandBarMessages = useCommandBarMessages(
			macroQuery,
			isMacroLauncherOpen,
			leaveCommandBarForMessage,
		);
		const filteredMacros = useMemo(() => {
			const commandItems: CommandBarItem[] = [
				{
					group: 'Terminal',
					icon: <Terminal size={18} strokeWidth={2.1} />,
					id: 'create-terminal-tab',
					title: 'New terminal tab',
					description: 'Open a fresh terminal tab in the current project.',
					searchText: `create new terminal tab open fresh terminal ${getCommandShortcut(settings.keyboardShortcuts, 'new-terminal')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'new-terminal',
						isMac,
					),
					onSelect: () => {
						setErrorText(null);
						setIsMacroLauncherOpen(false);
						setMacroQuery('');
						void addTerminal({});
					},
				},
				{
					group: 'Terminal',
					icon: <Terminal size={18} strokeWidth={2.1} />,
					id: 'create-terminal-with-profile',
					title: 'New terminal with profile…',
					description:
						'Choose one shell profile for this terminal without changing defaults.',
					searchText: 'new terminal shell profile one time choose discovered',
					onSelect: () => {
						void openProfileChooser();
					},
				},
				{
					group: 'Workspace',
					icon: <Plug size={18} strokeWidth={2.1} />,
					id: 'install-terminay-mcp',
					title: 'Install Terminay MCP',
					description:
						'Let Claude Code, Codex, Cursor CLI, Antigravity CLI, Grok, or OpenCode control sibling terminals in this project.',
					searchText:
						'install terminay mcp model context protocol claude codex cursor antigravity agy grok opencode terminal control',
					onSelect: () => {
						setIsMacroLauncherOpen(false);
						setMacroQuery('');
						setIsMcpInstallModalOpen(true);
					},
				},
				{
					group: 'Workspace',
					icon: <FolderPlus size={18} strokeWidth={2.1} />,
					id: 'create-project',
					title: 'New project',
					description: 'Add a new project tab and switch to it.',
					searchText: `create new project add project tab ${getCommandShortcut(settings.keyboardShortcuts, 'new-project')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'new-project',
						isMac,
					),
					onSelect: () => {
						void createProject();
					},
				},
				{
					group: 'Terminal',
					icon: <Eraser size={18} strokeWidth={2.1} />,
					id: 'clear-terminal',
					title: 'Clear terminal',
					description: 'Clear the active terminal viewport and scrollback.',
					searchText: `clear terminal scrollback screen reset ${getCommandShortcut(settings.keyboardShortcuts, 'clear-terminal')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'clear-terminal',
						isMac,
					),
					onSelect: () => {
						clearActiveTerminal();
					},
				},
				{
					group: 'Terminal',
					icon: <Mic size={18} strokeWidth={2.1} />,
					id: 'start-dictation',
					title: 'Start dictation',
					description:
						'Record speech and type the transcript into the active terminal.',
					searchText: `start dictation voice speech microphone audio transcribe terminal input ${getCommandShortcut(settings.keyboardShortcuts, 'start-dictation')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'start-dictation',
						isMac,
					),
					onSelect: () => {
						void startDictation();
					},
				},
				{
					group: 'Terminal',
					icon: <Sparkles size={18} strokeWidth={2.1} />,
					id: 'set-tab-title-with-ai',
					title: 'Set tab title with AI',
					description: 'Generate a concise title for the active terminal tab.',
					searchText:
						'set tab title with ai codex rename generate terminal metadata',
					onSelect: () => {
						void runAiTabMetadata('title');
					},
				},
				{
					group: 'Terminal',
					icon: <Sparkles size={18} strokeWidth={2.1} />,
					id: 'set-tab-note-with-ai',
					title: 'Set tab note with AI',
					description: 'Generate a short note for the active terminal tab.',
					searchText:
						'set tab note with ai codex generate terminal note metadata',
					onSelect: () => {
						void runAiTabMetadata('note');
					},
				},
				{
					group: 'Terminal',
					icon: <Settings size={18} strokeWidth={2.1} />,
					id: 'edit-tab-settings',
					title: 'Edit active tab',
					description: 'Open settings for the active tab.',
					searchText: `edit tab settings rename emoji colour color file folder terminal ${getCommandShortcut(settings.keyboardShortcuts, 'edit-active-tab')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'edit-active-tab',
						isMac,
					),
					onSelect: () => {
						openActiveTerminalSettings();
					},
				},
				{
					group: 'Workspace',
					icon: <History size={18} strokeWidth={2.1} />,
					id: 'open-recordings',
					title: 'Show recordings',
					description: 'Browse and replay saved terminal recordings in Home.',
					searchText: `open recordings timeline terminal replay asciinema cast history ${getCommandShortcut(settings.keyboardShortcuts, 'open-recordings')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'open-recordings',
						isMac,
					),
					onSelect: () => {
						// The project stays mounted behind Home, so its Command Bar
						// has to close rather than wait to be seen again.
						setIsMacroLauncherOpen(false);
						setMacroQuery('');
						onShowRecordings();
					},
				},
				{
					group: 'Workspace',
					icon: <Settings size={18} strokeWidth={2.1} />,
					id: 'open-settings',
					title: 'Show settings',
					description: 'Configure Terminay and the selected server.',
					searchText: `open settings preferences configuration ${getCommandShortcut(settings.keyboardShortcuts, 'open-settings')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'open-settings',
						isMac,
					),
					onSelect: () => {
						setIsMacroLauncherOpen(false);
						setMacroQuery('');
						void auxiliaryRoutes.openSettings();
					},
				},
				{
					group: 'Workspace',
					icon: <Radio size={18} strokeWidth={2.1} />,
					id: 'open-remote-control',
					title: 'Show remote access',
					description: 'Expose this server and manage saved servers.',
					searchText: `remote access control connections pairing servers expose trusted devices ${getCommandShortcut(settings.keyboardShortcuts, 'open-remote-control')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'open-remote-control',
						isMac,
					),
					onSelect: () => {
						setIsMacroLauncherOpen(false);
						setMacroQuery('');
						void auxiliaryRoutes.openSettings('remote');
					},
				},
				{
					group: 'Workspace',
					icon: <Workflow size={18} strokeWidth={2.1} />,
					id: 'open-macros',
					title: 'Show macros',
					description: 'Manage reusable terminal macros.',
					searchText: `macros commands snippets automation ${getCommandShortcut(settings.keyboardShortcuts, 'open-macros')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'open-macros',
						isMac,
					),
					onSelect: () => {
						setIsMacroLauncherOpen(false);
						setMacroQuery('');
						void auxiliaryRoutes.openSettings('macros');
					},
				},
				{
					group: 'Workspace',
					icon: <Plug size={18} strokeWidth={2.1} />,
					id: 'open-extensions',
					title: 'Show extensions',
					description: 'Manage extensions on the selected server.',
					searchText: `extensions plugins npm providers ${getCommandShortcut(settings.keyboardShortcuts, 'open-extensions')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'open-extensions',
						isMac,
					),
					onSelect: () => {
						setIsMacroLauncherOpen(false);
						setMacroQuery('');
						void auxiliaryRoutes.openSettings('extensions');
					},
				},
				...(isDesktopHost
					? [
							{
								group: 'Workspace',
								icon: <ArrowLeftRight size={18} strokeWidth={2.1} />,
								id: 'open-import-export',
								title: 'Show import & export',
								description:
									'Copy macros, workflows, profiles, automations, and settings between servers.',
								searchText: `import export copy sync servers remotes bundle ${getCommandShortcut(settings.keyboardShortcuts, 'open-import-export')}`,
								shortcutLabel: getCommandShortcutLabel(
									settings.keyboardShortcuts,
									'open-import-export',
									isMac,
								),
								onSelect: () => {
									setIsMacroLauncherOpen(false);
									setMacroQuery('');
									void auxiliaryRoutes.openSettings('import-export');
								},
							} satisfies CommandBarItem,
						]
					: []),
				{
					group: 'Workspace',
					icon: <Settings size={18} strokeWidth={2.1} />,
					id: 'edit-project-settings',
					title: 'Edit active project',
					description: 'Open settings for the current project tab.',
					searchText: `edit project settings project tab root folder emoji colour color ${getCommandShortcut(settings.keyboardShortcuts, 'edit-active-project')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'edit-active-project',
						isMac,
					),
					onSelect: () => {
						openProjectSettings();
					},
				},
				{
					group: 'Workspace',
					icon: <LayoutDashboard size={18} strokeWidth={2.1} />,
					id: 'show-dashboard',
					title: 'Show tabs',
					description: 'See every project and tab in this workspace, in Home.',
					searchText: `show dashboard home overview projects tabs status at a glance ${getCommandShortcut(settings.keyboardShortcuts, 'show-dashboard')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'show-dashboard',
						isMac,
					),
					onSelect: () => {
						setIsMacroLauncherOpen(false);
						setMacroQuery('');
						onShowTabs();
					},
				},
				{
					group: 'Workspace',
					icon: <ListChecks size={18} strokeWidth={2.1} />,
					id: 'show-workflows',
					title: 'Show workflows',
					description: 'See every workflow and what needs you, in Home.',
					searchText: 'show workflows home checklist steps progress needs you',
					onSelect: () => {
						setIsMacroLauncherOpen(false);
						setMacroQuery('');
						onShowWorkflows();
					},
				},
				{
					group: 'Workspace',
					icon: <PanelBottom size={18} strokeWidth={2.1} />,
					id: 'toggle-status-bar',
					title: isStatusBarVisible ? 'Hide status bar' : 'Show status bar',
					description: isStatusBarVisible
						? 'Hide the status bar along the bottom of the window.'
						: 'Show the status bar along the bottom of the window.',
					searchText: `toggle show hide status bar footer working directory branch devices ${getCommandShortcut(settings.keyboardShortcuts, 'toggle-status-bar')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'toggle-status-bar',
						isMac,
					),
					onSelect: () => {
						onToggleStatusBar();
					},
				},
				{
					group: 'Workspace',
					icon: <Sidebar size={18} strokeWidth={2.1} />,
					id: 'toggle-file-explorer-sidebar',
					title: project.isFileExplorerOpen
						? 'Hide file explorer sidebar'
						: 'Show file explorer sidebar',
					description: project.isFileExplorerOpen
						? 'Hide the file explorer sidebar for this project.'
						: 'Show the file explorer sidebar for this project.',
					searchText: `toggle file explorer sidebar show hide explorer sidebar project ${getCommandShortcut(settings.keyboardShortcuts, 'toggle-file-explorer-sidebar')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'toggle-file-explorer-sidebar',
						isMac,
					),
					onSelect: () => {
						toggleFileExplorerSidebar();
					},
				},
				{
					group: 'Workspace',
					icon: <FolderSync size={18} strokeWidth={2.1} />,
					id: 'set-project-root-folder-to-working-directory',
					title: 'Set project root folder to working directory',
					description:
						'Use the active terminal working directory as this project root folder.',
					searchText: `set project root folder working directory cwd active terminal root folder ${getCommandShortcut(settings.keyboardShortcuts, 'set-project-root-folder-to-working-directory')}`,
					shortcutLabel: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'set-project-root-folder-to-working-directory',
						isMac,
					),
					onSelect: () => {
						void setProjectRootFolderToWorkingDirectory();
					},
				},
				...orderMacrosByCategory(macros, macroCategories).map(
					(macro): CommandBarItem => ({
						...macroCommandGroup(macro.category, macroCategories),
						icon: <Play size={18} strokeWidth={2.1} />,
						id: macro.id,
						title: macro.title,
						description:
							macro.description ||
							(macro.steps[0]?.type === 'type'
								? macro.steps[0].content
								: 'Multi-step macro'),
						searchText: [
							macro.title,
							macro.description,
							...macro.fields.map((field) => `${field.label} ${field.name}`),
							...macro.steps.map((step) =>
								step.type === 'type' ? step.content : '',
							),
						]
							.join(' ')
							.toLowerCase(),
						shortcutLabel: '',
						onSelect: () => runMacro(macro),
					}),
				),
				...workflowCommands.items,
			];

			// Places come after commands and macros, and only once something is
			// typed. Choosing one leaves the Command Bar.
			return [
				...filterCommandBarItems(commandItems, macroQuery),
				...searchPlaces(macroQuery).map((place) => ({
					...place,
					onSelect: () => {
						setIsMacroLauncherOpen(false);
						setMacroQuery('');
						place.onSelect();
					},
				})),
				...commandBarMessages.items,
			];
		}, [
			commandBarMessages.items,
			addTerminal,
			auxiliaryRoutes,
			clearActiveTerminal,
			createProject,
			isMac,
			macroQuery,
			macros,
			macroCategories,
			openActiveTerminalSettings,
			openProjectSettings,
			project.isFileExplorerOpen,
			runAiTabMetadata,
			runMacro,
			settings.keyboardShortcuts,
			setProjectRootFolderToWorkingDirectory,
			onShowTabs,
			onShowRecordings,
			onShowWorkflows,
			onToggleStatusBar,
			isStatusBarVisible,
			openProfileChooser,
			searchPlaces,
			startDictation,
			toggleFileExplorerSidebar,
			workflowCommands.items,
			isDesktopHost,
		]);
		const unsavedFiles = useCallback(
			() =>
				[...filePanelSaveHandlersRef.current].flatMap(
					([panelId, registration]) => {
						const panel = dockviewApiRef.current?.getPanel(panelId);
						if (!panel || registration.autosaves || !registration.isDirty())
							return [];
						const filePath = panel.params?.filePath;
						return [
							{
								panelId,
								name:
									(typeof filePath === 'string'
										? filePath.split(/[\\/]/).pop()
										: undefined) ??
									panel.title ??
									'this file',
								// Nothing may be typed while the panel is being saved to
								// close: a large file's save would drop it.
								save: async () => {
									const content = panel.view.content.element;
									content.inert = true;
									try {
										return await registration.save();
									} finally {
										content.inert = false;
									}
								},
								reportError: setErrorText,
								isDirty: registration.isDirty,
								discard: registration.discard,
								show: () => panel.api.setActive(),
							},
						];
					},
				),
			[],
		);
		const flushAutosaves = useCallback(async () => {
			for (const [panelId, registration] of filePanelSaveHandlersRef.current) {
				if (!registration.autosaves) continue;
				try {
					if (!(await registration.save())) return panelId;
				} catch (error) {
					setErrorText(error instanceof Error ? error.message : String(error));
					return panelId;
				}
			}
			return undefined;
		}, []);
		const requestClosePanel = useCallback(
			async (
				panelId: string,
				options?: { confirmed?: boolean; discardUnsaved?: boolean },
			) => {
				window.terminayTest?.reportAppCommandStage(`close:${panelId}:started`);
				const api = dockviewApiRef.current;
				const panel = api?.getPanel(panelId);
				if (!api || !panel) return;
				const workspaceStore = terminalClientContext?.workspaceSnapshotStore;
				const canonicalPanel = workspaceStore?.snapshot?.panels[panelId];
				const registration = filePanelSaveHandlersRef.current.get(panelId);
				// An autosaving view puts its pending edits on disk before it goes.
				if (registration?.autosaves === true) {
					try {
						await registration.save();
					} catch (error) {
						setErrorText(
							error instanceof Error ? error.message : String(error),
						);
						return;
					}
				}
				if (
					options?.discardUnsaved !== true &&
					unsavedFiles().some((file) => file.panelId === panelId)
				) {
					panel.api.setActive();
					if (!(await onSettleUnsaved(project.id, [panelId]))) return;
					// It may have left while the question was open.
					if (!api.getPanel(panelId)) return;
				}
				const sessionId = panelSessionMapRef.current.get(panelId);
				if (sessionId !== undefined && options?.confirmed !== true) {
					const preflight = await observeTerminalClosePreflight(
						serverActivityClient,
						{ projectId: project.id, sessionId },
					);
					if (!(await confirmTerminalClose('terminal', preflight))) {
						return;
					}
				}
				if (
					workspaceStore !== undefined &&
					canonicalPanel?.projectId === project.id
				) {
					window.terminayTest?.reportAppCommandStage(
						`close:${panelId}:command-started`,
					);
					await workspaceStore.closePanel(panelId);
					window.terminayTest?.reportAppCommandStage(
						`close:${panelId}:command-completed`,
					);
					const reconciled = await workspaceStore.waitForSnapshot(
						(snapshot) => snapshot.panels[panelId] === undefined,
						{ timeoutMs: 10_000 },
					);
					window.terminayTest?.reportAppCommandStage(
						`close:${panelId}:snapshot-completed`,
					);
					if (reconciled === null) {
						const reconciliationError = workspaceStore.status.error;
						throw new Error(
							reconciliationError === undefined
								? 'Timed out waiting for the closed panel to reconcile.'
								: `Unable to reconcile the closed panel. ${reconciliationError.message}`,
						);
					}
					return;
				}
				// Every question is answered: what is still unsaved was discarded.
				registration?.discard();
				panel.api.close();
			},
			[
				project.id,
				serverActivityClient,
				terminalClientContext?.workspaceSnapshotStore,
				onSettleUnsaved,
				unsavedFiles,
			],
		);

		useEffect(() => {
			const listener = (event: Event) => {
				const detail = (event as CustomEvent).detail as
					| { panelId?: unknown; sessionId?: unknown }
					| undefined;
				if (
					typeof detail?.panelId !== 'string' ||
					typeof detail.sessionId !== 'string'
				)
					return;
				const api = dockviewApiRef.current;
				const panel = api?.getPanel(detail.panelId);
				const mappedSessionId = panelSessionMapRef.current.get(detail.panelId);
				const liveSessionId =
					typeof panel?.params?.sessionId === 'string'
						? panel.params.sessionId
						: mappedSessionId;
				if (liveSessionId !== detail.sessionId) return;
				void requestClosePanel(detail.panelId);
			};
			window.addEventListener('terminay-request-close-terminal', listener);
			return () =>
				window.removeEventListener('terminay-request-close-terminal', listener);
		}, [requestClosePanel]);

		useEffect(() => {
			const listener = (event: Event) => {
				const panelId = (event as CustomEvent<{ panelId?: unknown }>).detail
					?.panelId;
				if (typeof panelId === 'string') void requestClosePanel(panelId);
			};
			window.addEventListener('terminay-request-close-file', listener);
			return () =>
				window.removeEventListener('terminay-request-close-file', listener);
		}, [requestClosePanel]);

		const closeActivePanel = useCallback(async () => {
			const panelId = dockviewApiRef.current?.activePanel?.id;
			if (panelId === undefined) {
				onCloseActiveWithNoPanel(project.id);
				return;
			}
			await requestClosePanel(panelId);
		}, [onCloseActiveWithNoPanel, project.id, requestClosePanel]);

		const saveActivePanel = useCallback(async () => {
			const activePanel = dockviewApiRef.current?.activePanel;
			const registeredSave =
				activePanel === undefined
					? undefined
					: filePanelSaveHandlersRef.current.get(activePanel.id)?.save;
			if (registeredSave !== undefined) {
				try {
					await registeredSave();
				} catch (error) {
					setErrorText(error instanceof Error ? error.message : String(error));
				}
				return;
			}
			await saveActiveDockviewPanel({
				api: dockviewApiRef.current,
				onError: setErrorText,
				onSaved: () => undefined,
			});
		}, []);

		const popoutActivePanel = useCallback(
			() => onPopoutProject(project.id),
			[onPopoutProject, project.id],
		);

		const executeAppCommand = useCallback(
			async (command: AppCommand): Promise<void> => {
				switch (command) {
					case 'new-terminal':
						await addTerminal({});
						break;
					case 'new-project':
						await onAddProject();
						break;
					case 'split-horizontal':
						await addTerminal({ direction: 'below' });
						break;
					case 'split-vertical':
						await addTerminal({ direction: 'right' });
						break;
					case 'save-active':
						await saveActivePanel();
						break;
					case 'popout-active':
						await popoutActivePanel();
						break;
					case 'close-active':
						await closeActivePanel();
						break;
					case 'clear-terminal':
						clearActiveTerminal();
						break;
					case 'edit-active-tab':
						openActiveTerminalSettings();
						break;
					case 'edit-active-project':
						openProjectSettings();
						break;
					case 'open-command-bar':
						setMacroQuery('');
						setSelectedMacroIndex(0);
						setIsMacroLauncherOpen(true);
						setMacroToRun(null);
						setMacroFieldValues({});
						break;
					case 'start-dictation':
						await startDictation();
						break;
					case 'open-recordings':
						onShowRecordings();
						break;
					// Management lives in Settings; a key bound to one of its
					// categories opens it there, as the Command Bar does.
					case 'open-settings':
						await auxiliaryRoutes.openSettings();
						break;
					case 'open-macros':
						await auxiliaryRoutes.openSettings('macros');
						break;
					case 'open-remote-control':
						await auxiliaryRoutes.openSettings('remote');
						break;
					case 'open-extensions':
						await auxiliaryRoutes.openSettings('extensions');
						break;
					case 'open-import-export':
						await auxiliaryRoutes.openSettings('import-export');
						break;
					case 'toggle-file-explorer-sidebar':
						toggleFileExplorerSidebar();
						break;
					case 'set-project-root-folder-to-working-directory':
						await setProjectRootFolderToWorkingDirectory();
						break;
					// The dashboard is a view of the whole workspace, so a project
					// hands this one back up rather than answering it itself.
					case 'show-dashboard':
						onShowTabs();
						break;
					// The status bar belongs to the window, so it is handed back up too.
					case 'toggle-status-bar':
						onToggleStatusBar();
						break;
					default:
						break;
				}
			},
			[
				addTerminal,
				auxiliaryRoutes,
				clearActiveTerminal,
				closeActivePanel,
				onAddProject,
				onShowTabs,
				onShowRecordings,
				onToggleStatusBar,
				openActiveTerminalSettings,
				openProjectSettings,
				popoutActivePanel,
				saveActivePanel,
				setProjectRootFolderToWorkingDirectory,
				startDictation,
				toggleFileExplorerSidebar,
			],
		);

		useEffect(() => {
			if (!isActive) {
				return;
			}

			const onCopyRequest = (event: ClipboardEvent) =>
				copyActiveTerminalSelection(event);
			document.addEventListener('copy', onCopyRequest);

			return () => {
				document.removeEventListener('copy', onCopyRequest);
			};
		}, [copyActiveTerminalSelection, isActive]);

		useEffect(() => {
			if (!isActive) {
				return;
			}

			const onKeyDown = (event: KeyboardEvent) => {
				if (event.defaultPrevented) {
					return;
				}

				const command = findCommandForKeyboardEvent(
					event,
					settings.keyboardShortcuts,
					isMac,
				);
				if (!command) {
					return;
				}

				event.preventDefault();
				event.stopPropagation();

				if (!event.repeat) {
					void executeAppCommand(command);
				}
			};

			window.addEventListener('keydown', onKeyDown, true);
			return () => {
				window.removeEventListener('keydown', onKeyDown, true);
			};
		}, [executeAppCommand, isActive, isMac, settings.keyboardShortcuts]);

		const ownsControlSession = useCallback(
			(sessionId: string) =>
				dockviewApiRef.current?.panels.some(
					(panel) =>
						(panel.params as { sessionId?: unknown } | undefined)
							?.sessionId === sessionId,
				) ?? false,
			[],
		);
		const openFileTab = useCallback(
			async (
				path: string,
				options?: { readonly grantId?: string },
			): Promise<string | undefined> => {
				// A grant names one file the server checked; its tab reads only
				// that file, wherever it is, whatever this folder's root.
				if (options?.grantId !== undefined) {
					await openFile(path, { grantId: options.grantId });
					return filePathPanelMapRef.current.get(grantPanelKey(path));
				}
				if (folderRootPath === undefined || folderRootPath === null)
					return undefined;
				const resolved = pathInsideRoot(folderRootPath, path);
				if (resolved === undefined) return undefined;
				await openFile(resolved);
				return filePathPanelMapRef.current.get(resolved);
			},
			[folderRootPath, openFile],
		);
		// Assigned once the folder menu controller below has run.
		const describeFolderMenuRef = useRef<
			ProjectWorkspaceHandle['folderMenu'] | null
		>(null);
		useImperativeHandle(
			ref,
			() => ({
				folderMenu: (folderId: string) =>
					describeFolderMenuRef.current?.(folderId),
				acceptMovedTerminal,
				acceptServerTerminal,
				reconcileServerPanels,
				activatePanel,
				activateTerminal,
				acknowledgeTerminal: markTerminalActivityViewed,
				executeCommand(command: AppCommand) {
					return executeAppCommand(command);
				},
				exportTerminalForMove,
				exportProjectForMove,
				focusActiveTerminal,
				isReady: () => dockviewApiRef.current !== null,
				ownsControlSession,
				terminalSessionForPanel: (panelId: string) =>
					panelSessionMapRef.current.get(panelId),
				terminalPanelForSession: (sessionId: string) =>
					[...panelSessionMapRef.current].find(
						([, mapped]) => mapped === sessionId,
					)?.[0],
				reportError: setErrorText,
				requestClosePanel,
				unsavedFiles,
				flushAutosaves,
				openShellAtFolderRoot: async () => {
					setErrorText(null);
					await addTerminal({ atFolderRoot: true });
				},
				launchTerminal: async (launcherId: string) => {
					setErrorText(null);
					await addTerminal({ launcherId });
				},
				startForgeTerminal: async (launcher) => {
					setErrorText(null);
					const created = await addTerminal(
						launcher === undefined
							? { atFolderRoot: true }
							: {
									atFolderRoot: true,
									launcherId: launcher.launcherId,
									prompt: launcher.prompt,
								},
					);
					return created !== null;
				},
				worktreeStatus: () => worktreePanelStatusRef.current,
				viewApi: () => dockviewApiRef.current,
				openFileTab,
			}),
			[
				addTerminal,
				requestClosePanel,
				unsavedFiles,
				flushAutosaves,
				acceptMovedTerminal,
				acceptServerTerminal,
				reconcileServerPanels,
				activatePanel,
				activateTerminal,
				markTerminalActivityViewed,
				executeAppCommand,
				exportTerminalForMove,
				exportProjectForMove,
				focusActiveTerminal,
				ownsControlSession,
				openFileTab,
			],
		);

		useEffect(() => {
			publishWorkspaceInventory();
		}, [publishWorkspaceInventory]);

		// A tab shows the title the server publishes for its terminal
		// (ADR-0058). That title changes as often as a program rewrites it, so
		// it is handed straight to the one tab it belongs to: nothing here is
		// rendered for it, and no list is rebuilt. The lists that name terminals
		// read the same title themselves, each for its own row.
		const terminalTitleStore = terminalClientContext?.terminalTitleStore;
		useEffect(() => {
			if (terminalTitleStore === undefined) return;
			return terminalTitleStore.subscribeChanges((panelId) => {
				const panel = dockviewApiRef.current?.getPanel(panelId);
				if (panel === undefined || !panelSessionMapRef.current.has(panelId))
					return;
				const title = terminalTitleStore.title(panelId);
				if (title !== undefined && panel.title !== title)
					panel.api.setTitle(title);
			});
		}, [terminalTitleStore]);

		useEffect(() => {
			focusedSessionIdRef.current = focusedSessionId;
			for (const sessionId of panelSessionMapRef.current.values()) {
				evaluateTerminalActivityState(sessionId);
			}
		}, [evaluateTerminalActivityState, focusedSessionId]);

		useEffect(() => {
			syncFocusedTerminalTabs(focusedSessionId);
			// The panel in front is what the compact breadcrumb names, so a focus
			// change has to reach the published inventory too.
			publishWorkspaceInventory();
		}, [focusedSessionId, publishWorkspaceInventory, syncFocusedTerminalTabs]);

		useEffect(() => {
			syncRunningMacroTabs();
		}, [syncRunningMacroTabs]);

		const closeServerPanel = useCallback(
			(panelId: string) => {
				const store = terminalClientContext?.workspaceSnapshotStore;
				const panel = store?.snapshot?.panels[panelId];
				if (store === undefined || panel?.projectId !== project.id) return;
				// A panel the server has placed in another folder is that folder's.
				// Whatever removed it from this layout, it is not being closed.
				if (panel.folderId !== projectedFolderId) return;
				void store.closePanel(panelId).catch((error: unknown) => {
					const message =
						error instanceof Error
							? error.message
							: 'Unable to close this panel on the server.';
					setErrorText(message);
				});
			},
			[
				project.id,
				projectedFolderId,
				terminalClientContext?.workspaceSnapshotStore,
			],
		);

		const commitServerPanelOrder = useCallback(
			(layoutIds: readonly string[], movedId: string) => {
				const store = terminalClientContext?.workspaceSnapshotStore;
				// A reorder is of this folder's own panels and of no other's.
				const canonicalIds =
					projectedFolderId === undefined
						? undefined
						: store?.snapshot?.folders[projectedFolderId]?.panelIds;
				if (store === undefined || canonicalIds === undefined) return;
				const panelIds = droppedPanelOrder(layoutIds, movedId, canonicalIds);
				if (panelIds === undefined) return;
				void store
					.reorderPanels({
						projectId: project.id,
						...(projectedFolderId === undefined
							? {}
							: { folderId: projectedFolderId }),
						panelIds,
					})
					.catch((error: unknown) => {
						setErrorText(
							error instanceof Error
								? error.message
								: 'Unable to reorder these tabs on the server.',
						);
					});
			},
			[
				project.id,
				projectedFolderId,
				terminalClientContext?.workspaceSnapshotStore,
			],
		);

		const handleDockviewReady = useDockviewPanelLifecycle({
			apiRef: dockviewApiRef,
			cancelMacroRunsForSession,
			clearActivitySession: (sessionId) =>
				terminalActivityStoreRef.current.deleteSession(sessionId),
			clearMacroRunsForSession,
			closeServerPanel,
			commitPanelOrder: commitServerPanelOrder,
			filePathPanelMapRef,
			focusedSessionIdRef,
			folderPathPanelMapRef,
			markTerminalActivityViewed,
			movingTerminalSessionIdsRef,
			handingOverPanelRef,
			panelSessionMapRef,
			activeSessionMemoryKey: folderSessionMemoryKey,
			publishWorkspaceInventory,
			setFocusedSessionId,
			setIsDockviewReady,
			syncPanelFocusState,
			terminalActivityTimersRef,
		});

		useEffect(() => {
			// As with a documentation link: opened in the folder on screen.
			if (!isActive) return;
			const onOpenFileEvent = (event: Event) => {
				const customEvent = event as CustomEvent<{
					initialMode?: FileViewerMode;
					path?: string;
				}>;
				const filePath = customEvent.detail?.path;
				if (!filePath) {
					return;
				}
				void openFile(filePath, {
					initialMode: customEvent.detail.initialMode,
				});
			};

			window.addEventListener('terminay-open-file', onOpenFileEvent);
			return () => {
				window.removeEventListener('terminay-open-file', onOpenFileEvent);
			};
		}, [isActive, openFile]);

		useEffect(() => {
			const handlePointerDown = (event: PointerEvent) => {
				const target = event.target;
				const workspace = workspaceRef.current;
				if (
					!(target instanceof Element) ||
					!workspace?.contains(target) ||
					!target.closest('.dv-sash') ||
					isDockviewSashDraggingRef.current
				) {
					return;
				}

				isDockviewSashDraggingRef.current = true;
				clearDeferredTerminalActivityFlushTimer();

				const ownerWindow = target.ownerDocument.defaultView ?? window;
				const ownerDocument = target.ownerDocument;
				let didEnd = false;

				const endSashDrag = () => {
					if (didEnd) {
						return;
					}

					didEnd = true;
					isDockviewSashDraggingRef.current = false;
					ownerDocument.removeEventListener('pointerup', endSashDrag, true);
					ownerDocument.removeEventListener('pointercancel', endSashDrag, true);
					ownerDocument.removeEventListener('contextmenu', endSashDrag, true);
					ownerWindow.removeEventListener('blur', endSashDrag);
					scheduleDeferredTerminalActivityFlush();
				};

				ownerDocument.addEventListener('pointerup', endSashDrag, true);
				ownerDocument.addEventListener('pointercancel', endSashDrag, true);
				ownerDocument.addEventListener('contextmenu', endSashDrag, true);
				ownerWindow.addEventListener('blur', endSashDrag);
			};

			window.addEventListener('pointerdown', handlePointerDown, true);
			return () => {
				window.removeEventListener('pointerdown', handlePointerDown, true);
				isDockviewSashDraggingRef.current = false;
				clearDeferredTerminalActivityFlushTimer();
				deferredTerminalActivitySessionIdsRef.current.clear();
			};
		}, [
			clearDeferredTerminalActivityFlushTimer,
			scheduleDeferredTerminalActivityFlush,
		]);

		useEffect(() => {
			const onTerminalFocused = (event: Event) => {
				if (!isActive) {
					return;
				}
				const customEvent = event as CustomEvent<{ sessionId?: string }>;
				const sessionId = customEvent.detail?.sessionId ?? null;
				if (sessionId !== null && !getPanelForSession(sessionId)) {
					return;
				}
				const previousSessionId = focusedSessionIdRef.current;
				if (
					serverActivityClient === undefined &&
					previousSessionId &&
					previousSessionId !== sessionId &&
					getPanelForSession(previousSessionId)
				) {
					applyTerminalActivityEvaluation(
						previousSessionId,
						terminalActivityStoreRef.current.suppressTerminalActivity(
							previousSessionId,
						),
					);
				}
				// Focus moving to another terminal ends the interaction with the one
				// the user was typing in; its later activity is news again.
				if (interactedSessionIdRef.current !== sessionId) {
					interactedSessionIdRef.current = null;
				}
				focusedSessionIdRef.current = sessionId;
				setFocusedSessionId(sessionId);
			};

			window.addEventListener('terminay-terminal-focused', onTerminalFocused);
			return () => {
				window.removeEventListener(
					'terminay-terminal-focused',
					onTerminalFocused,
				);
			};
		}, [
			applyTerminalActivityEvaluation,
			getPanelForSession,
			isActive,
			serverActivityClient,
		]);

		useEffect(() => {
			if (serverActivityClient !== undefined) {
				return;
			}
			const onTerminalOutput = (event: Event) => {
				const sessionId = (event as CustomEvent<{ sessionId?: string }>).detail
					?.sessionId;
				if (!sessionId || !getPanelForSession(sessionId)) {
					return;
				}

				const now = Date.now();
				terminalActivityStoreRef.current.recordTerminalActivity(sessionId, now);
				if (
					isDockviewSashDraggingRef.current ||
					deferredTerminalActivityFlushTimerRef.current !== null
				) {
					deferredTerminalActivitySessionIdsRef.current.add(sessionId);
					scheduleDeferredTerminalActivityFlush();
					return;
				}

				applyTerminalActivityEvaluation(
					sessionId,
					terminalActivityStoreRef.current.evaluate(sessionId, now),
				);
			};
			window.addEventListener(TERMINAL_PANEL_OUTPUT_EVENT, onTerminalOutput);
			return () =>
				window.removeEventListener(
					TERMINAL_PANEL_OUTPUT_EVENT,
					onTerminalOutput,
				);
		}, [
			applyTerminalActivityEvaluation,
			getPanelForSession,
			scheduleDeferredTerminalActivityFlush,
			serverActivityClient,
		]);

		useEffect(() => {
			if (serverActivityClient !== undefined) {
				return;
			}
			// Server activity is required by the connected workspace. There is no
			// renderer subscription to a host terminal-activity IPC fallback.
			return;
		}, [
			applyTerminalActivityEvaluation,
			getPanelForSession,
			serverActivityClient,
		]);

		useEffect(() => {
			const onTerminalUserInput = (event: Event) => {
				const customEvent = event as CustomEvent<{ sessionId?: string }>;
				const sessionId = customEvent.detail?.sessionId;
				if (!sessionId || !getPanelForSession(sessionId)) {
					return;
				}

				interactedSessionIdRef.current = sessionId;
				markTerminalActivityViewed(sessionId);
				// Working in a terminal is choosing it, even when it came to the
				// front on its own because the one before it left.
				folderFronts.shown(folderSessionMemoryKey, sessionId);
			};

			window.addEventListener(
				'terminay-terminal-user-input',
				onTerminalUserInput,
			);
			return () => {
				window.removeEventListener(
					'terminay-terminal-user-input',
					onTerminalUserInput,
				);
			};
		}, [folderSessionMemoryKey, getPanelForSession, markTerminalActivityViewed]);

		useEffect(() => {
			return () => {
				onWorkspaceInventoryChange(project.id, folder.id, []);
				for (const timer of terminalActivityTimersRef.current.values()) {
					window.clearTimeout(timer);
				}
				terminalActivityTimersRef.current.clear();
				terminalActivityStoreRef.current.clear();
			};
		}, [folder.id, onWorkspaceInventoryChange, project.id]);

		useEffect(() => {
			const onTerminalExit = (event: Event) => {
				const detail = (
					event as CustomEvent<{
						autoCloseOnSuccessfulExit?: boolean;
						exitCode?: number;
						sessionId?: string;
						signal?: number | null;
					}>
				).detail;
				if (!detail?.sessionId || typeof detail.exitCode !== 'number') return;
				cancelMacroRunsForSession(detail.sessionId);

				const panel = getPanelForSession(detail.sessionId);
				panel?.api.updateParameters({ terminalSessionStatus: 'exited' });

				if (
					detail.autoCloseOnSuccessfulExit === true &&
					detail.exitCode === 0 &&
					detail.signal == null
				) {
					if (panel !== null && panel !== undefined) {
						// The session has already exited, so this is not a destructive user
						// close and must not wait for the activity/confirmation path.  Persist
						// the canonical panel removal directly; a Dockview-only close would
						// immediately be restored by workspace reconciliation.
						const store = terminalClientContext?.workspaceSnapshotStore;
						const canonicalPanel = store?.snapshot?.panels[panel.id];
						if (
							store !== undefined &&
							canonicalPanel?.projectId === project.id
						) {
							void store
								.closePanel(panel.id)
								.catch((error: unknown) =>
									setErrorText(
										error instanceof Error
											? error.message
											: 'Unable to close the completed terminal tab.',
									),
								);
						} else {
							panel.api.close();
						}
					}
				}
			};
			window.addEventListener(TERMINAL_PANEL_EXIT_EVENT, onTerminalExit);
			return () =>
				window.removeEventListener(TERMINAL_PANEL_EXIT_EVENT, onTerminalExit);
		}, [
			cancelMacroRunsForSession,
			getPanelForSession,
			project.id,
			terminalClientContext?.workspaceSnapshotStore,
		]);

		const reportTerminalTabDrag = useCallback(
			(drag: TerminalTabDrag | null) => onTerminalTabDrag?.(project.id, drag),
			[onTerminalTabDrag, project.id],
		);
		useTerminalDockviewWindowController({
			addTerminal,
			apiRef: dockviewApiRef,
			draggingTransferRef,
			isActive,
			onTerminalTabDrag: reportTerminalTabDrag,
			openTerminalEditWindow,
			openProfileChooser,
			popoutUrl,
			runAiTabMetadataRef,
		});
		useEffect(() => {
			if (!isActive) {
				return;
			}

			const api = dockviewApiRef.current;
			const workspace = workspaceRef.current;
			if (!api || !workspace) {
				return;
			}

			const { clientWidth, clientHeight } = workspace;
			if (clientWidth > 0 && clientHeight > 0) {
				api.layout(clientWidth, clientHeight);
			}

			if (
				isMacroLauncherOpen ||
				macroToRun ||
				isTerminalSwitcherOpen ||
				profileMenuOpenRef.current
			) {
				return;
			}

			const frame = window.requestAnimationFrame(() => {
				focusActiveTerminal();
			});

			return () => {
				window.cancelAnimationFrame(frame);
			};
		}, [
			focusActiveTerminal,
			isActive,
			isMacroLauncherOpen,
			isTerminalSwitcherOpen,
			macroToRun,
		]);

		useEffect(() => {
			if (!isActive) {
				return;
			}

			const frame = window.requestAnimationFrame(() => {
				const api = dockviewApiRef.current;
				const workspace = workspaceRef.current;
				if (!api || !workspace) {
					return;
				}

				const { clientWidth, clientHeight } = workspace;
				if (clientWidth > 0 && clientHeight > 0) {
					api.layout(clientWidth, clientHeight);
				}
			});

			return () => {
				window.cancelAnimationFrame(frame);
			};
		}, [
			foldersTreeWidth,
			isActive,
			isFoldersTreeOpen,
			sidebarWidth,
			project.isFileExplorerOpen,
		]);

		useCommandBarNavigation({
			inputRef: macroLauncherInputRef,
			isOpen: isMacroLauncherOpen,
			itemRefs: macroLauncherItemRefs,
			items: filteredMacros,
			listRef: macroLauncherListRef,
			onClose: closeMacroLauncher,
			selectedIndex: selectedMacroIndex,
			setSelectedIndex: setSelectedMacroIndex,
		});

		useEffect(() => {
			if (!macroToRun) {
				return;
			}

			setMacroMissingField(null);
			// The first field takes focus, whichever kind of control it is.
			window.requestAnimationFrame(() => {
				macroParameterModal.modalRef.current
					?.querySelector<HTMLElement>(
						'.tds-card :is(input, textarea, button)',
					)
					?.focus();
			});

			const onKeyDown = (event: KeyboardEvent) => {
				if (event.key === 'Escape') {
					event.preventDefault();
					closeMacroParameterModal();
				}
			};

			window.addEventListener('keydown', onKeyDown);
			return () => {
				window.removeEventListener('keydown', onKeyDown);
			};
		}, [closeMacroParameterModal, macroToRun]);

		// The Folders tree is drawn by the workspace on screen. It reads the
		// projection, the project's whole inventory, and the worktree listing
		// the Changes pane already keeps; a workspace behind another builds nothing.
		const folderTreeRows = useMemo(
			() =>
				!isActive || workspaceSnapshot === null
					? []
					: buildProjectFolderTree({
							project: workspaceSnapshot.projects[project.id],
							folders: workspaceSnapshot.folders,
							panels: workspaceSnapshot.panels,
							selectedFolderId: folder.id,
							inventory: projectInventory,
							worktreeStatus: worktreePanelStatus,
							deletingWorktreePaths,
							pullingWorktreePaths,
						}),
			[
				deletingWorktreePaths,
				pullingWorktreePaths,
				folder.id,
				isActive,
				project.id,
				projectInventory,
				workspaceSnapshot,
				worktreePanelStatus,
			],
		);
		// A panel's menu offers the other folders of its project. They are named
		// by a key, so a new projection with the same folders changes no tab.
		const foldersForMoveKey = useMemo(() => {
			const projected = workspaceSnapshot?.projects[project.id];
			if (projected === undefined || workspaceSnapshot === null) return '[]';
			return JSON.stringify(
				projected.folderIds.flatMap((folderId) => {
					const candidate = workspaceSnapshot.folders[folderId];
					return candidate === undefined || folderId === folder.id
						? []
						: [
								{
									id: folderId,
									name: folderNameFromStatus(candidate, worktreePanelStatus),
								},
							];
				}),
			);
		}, [folder.id, project.id, workspaceSnapshot, worktreePanelStatus]);
		useEffect(() => {
			const api = dockviewApiRef.current;
			if (api === null || !isDockviewReady) return;
			const foldersForMove = JSON.parse(foldersForMoveKey) as {
				id: string;
				name: string;
			}[];
			const offer = (panel: IDockviewPanel) =>
				panel.api.updateParameters({
					foldersForMove,
					onMoveToFolder: (targetFolderId: string) =>
						onMoveTerminalToFolder(project.id, panel.id, targetFolderId),
				});
			for (const panel of api.panels) offer(panel);
			// A panel that arrives later is offered the same folders.
			const added = api.onDidAddPanel(offer);
			return () => added.dispose();
		}, [foldersForMoveKey, isDockviewReady, onMoveTerminalToFolder, project.id]);
		const [newFolderDialog, setNewFolderDialog] =
			useState<FileExplorerNameDialogState | null>(null);
		const newFolderModal = useDraggableModal(newFolderDialog !== null);
		const newFolderDialogIdRef = useRef(0);
		const cancelNewFolderDialog = useCallback(
			() => setNewFolderDialog(null),
			[],
		);
		const requestNewFolder = useCallback(() => {
			newFolderDialogIdRef.current += 1;
			setNewFolderDialog({
				id: newFolderDialogIdRef.current,
				label: 'Folder name',
				// The modal reports through its own submit and cancel handlers.
				resolve: () => undefined,
				submitLabel: 'Create folder',
				title: 'New folder',
			});
		}, []);
		const submitNewFolderDialog = useCallback(
			(name: string) => {
				setNewFolderDialog(null);
				const store = terminalClientContext?.workspaceSnapshotStore;
				if (store === undefined) {
					setErrorText('The selected server workspace is not ready.');
					return;
				}
				// The folder is shown once the server has created it.
				void store
					.createFolder({ projectId: project.id, name })
					.catch((error: unknown) => {
						setErrorText(
							`Unable to create the folder: ${error instanceof Error ? error.message : String(error)}`,
						);
					});
			},
			[project.id, terminalClientContext?.workspaceSnapshotStore],
		);
		// The folder menu runs each worktree action on the worktree of whichever
		// folder was right-clicked, which need not be the one on screen.
		const {
			cancelFolderNameDialog,
			describeFolderMenu,
			folderMenuElement,
			folderNameDialog,
			menuFolderId,
			openFolderMenu,
			submitFolderNameDialog,
		} = useFolderMenuController({
			project: { id: project.id, rootFolder: project.rootFolder },
			snapshot: workspaceSnapshot,
			store: terminalClientContext?.workspaceSnapshotStore,
			projectInventory,
			worktreeStatus: worktreePanelStatus,
			deletingWorktreePaths,
			pullingWorktreePaths,
			onCommitAndPush: handleOpenWorktreePushMenu,
			onPullFromOrigin: handlePullWorktreeFromOrigin,
			onRenameWorktree: handleRenameWorktree,
			onDeleteWorktree: handleDeleteWorktree,
			onRevealFolder: handleRevealFolder,
			onOpenShell: (folderId) => onOpenShellInFolder(project.id, folderId),
			onClosePanel: (folderId, panelId) =>
				onCloseFolderPanel(project.id, folderId, panelId, {
					confirmed: true,
					discardUnsaved: true,
				}),
			onSettleUnsaved: (panelIds) => onSettleUnsaved(project.id, panelIds),
			onCountRunningTerminals: async (sessionIds) => {
				const preflights = await Promise.all(
					sessionIds.map((sessionId) =>
						observeTerminalClosePreflight(serverActivityClient, {
							projectId: project.id,
							sessionId,
						}),
					),
				);
				return {
					count: preflights.reduce(
						(total, preflight) => total + preflight.runningSessionIds.length,
						0,
					),
					limited: preflights.some(
						(preflight) => preflight.observation === 'limited',
					),
				};
			},
			onError: setErrorText,
		});
		describeFolderMenuRef.current = describeFolderMenu;
		const folderNameModal = useDraggableModal(folderNameDialog !== null);
		// The order is the server's. The tree shows what it asked for until the
		// server answers, and goes back to the server's order if it refuses.
		const reorderFolders = useCallback(
			async (folderIds: string[]) => {
				const store = terminalClientContext?.workspaceSnapshotStore;
				try {
					if (store === undefined)
						throw new Error('The selected server workspace is not ready.');
					await store.reorderFolders({ projectId: project.id, folderIds });
				} catch (error) {
					setErrorText(
						`Unable to reorder the folders: ${error instanceof Error ? error.message : String(error)}`,
					);
					throw error;
				}
			},
			[project.id, terminalClientContext?.workspaceSnapshotStore],
		);
		// What the panel area says while this folder holds no panels.
		const newTerminalShortcutLabel = getCommandShortcutLabel(
			settings.keyboardShortcuts,
			'new-terminal',
			isMac,
		);
		const folderName = folderNameFromStatus(folder, worktreePanelStatus);
		const emptyFolderDescription = useMemo<EmptyFolderDescription>(
			() => ({
				name: folderName,
				...(linkedFolderRoot === undefined
					? {}
					: { worktreePath: linkedFolderRoot }),
				onNewTerminal: () => {
					setErrorText(null);
					void addTerminal({});
				},
				...(newTerminalShortcutLabel
					? { newTerminalShortcutLabel }
					: {}),
			}),
			[addTerminal, folderName, linkedFolderRoot, newTerminalShortcutLabel],
		);

		// One Agents pane, drawn by the left column and, on a compact
		// workspace, by the switcher, which also wants to hear of a press.
		const renderAgentsPane = (onActivated?: () => void) =>
			featureAvailability.state === 'unavailable' ? (
				<FeatureUnavailableState reason={featureAvailability.reason} />
			) : (
				<AgentsSidebar
					projectId={project.id}
					agents={projectAgentItems}
					expandedEntryIds={project.expandedAgentEntryIds}
					onToggleEntryExpanded={(entryId) => {
						const expanded =
							project.expandedAgentEntryIds.includes(entryId);
						onUpdateProject(project.id, {
							expandedAgentEntryIds: expanded
								? project.expandedAgentEntryIds.filter(
										(candidate) => candidate !== entryId,
									)
								: [...project.expandedAgentEntryIds, entryId],
						});
					}}
					onActivateTerminal={(terminalSessionId) => {
						activateAgentTerminal(terminalSessionId);
						onActivated?.();
					}}
					onAcknowledgeEntry={(entryId) => {
						const entry = agentStatusSnapshot.entries[entryId];
						if (
							entry !== undefined &&
							!entry.external &&
							entry.activationTerminalSessionId !== null
						) {
							void serverAgentStatusClient
								?.acknowledge({
									projectId: project.id,
									sessionId: entry.activationTerminalSessionId,
									entryId,
								})
								.catch((error) => reportFeatureFailure('Agents', error));
						}
					}}
				/>
			);

		const sidebarPanelItemsById: Record<
			Exclude<SidebarPanelId, 'agents'>,
			SidebarPanelStackItem
		> =
			{
				explorer: {
					id: 'explorer',
					// Named when the root shown is a folder's worktree, not the project's.
					title:
						linkedFolderId === undefined ? 'Files' : `Files — ${folderName}`,
					height: project.sidebarExplorerHeight,
					collapsed: project.isExplorerPaneCollapsed,
					onToggleCollapsed: () => {
						const next = !project.isExplorerPaneCollapsed;
						onUpdateProject(project.id, {
							isExplorerPaneCollapsed: next,
						});
					},
					actions: isNoRootProject ? undefined : (
						<button
							type="button"
							className="sidebar-pane__action-button"
							onClick={() => {
								refreshFileExplorerTree();
								// The user asked: measure Git rather than trust the
								// server's cached listing.
								if (folderRootPath)
									void refreshGitStatusesForRoot(
										folderRootPath,
										true,
										undefined,
										'refresh',
									);
							}}
							aria-label="Reload explorer"
						>
							Reload
						</button>
					),
					children:
						featureAvailability.state === 'unavailable' ? (
							<FeatureUnavailableState reason={featureAvailability.reason} />
						) : isNoRootProject ? (
							<NoRootFolderState
								pane="explorer"
								onOpenFolder={openRootFolderBrowser}
							/>
						) : isWorktreeMissing ? (
							<div className="git-panel__message">
								This worktree&apos;s directory is missing.
							</div>
						) : (
							<FileExplorerTree
								directoryChildren={directoryChildren}
								directoryCuts={directoryCuts}
								directoryErrors={directoryErrors}
								expandedPaths={expandedPaths}
								gitStatuses={gitStatuses}
								loadingPaths={loadingPaths}
								onOpenFile={openFile}
								onOpenFolder={openFolder}
								onToggleDirectory={toggleDirectory}
								onRename={handleRename}
								onDelete={handleDelete}
								onNewFile={handleNewFile}
								onNewFolder={handleNewFolder}
								onOpenTerminal={handleOpenTerminalAt}
								onCopyPath={handleCopyPath}
								onCopyRelativePath={handleCopyRelativePath}
								rootPath={explorerProjectRoot}
							/>
						),
				},
				git: {
					id: 'git',
					// The pane keeps the id it has always been stored under, so its
					// place, height, and collapse state carry over. What it shows
					// is the changes of this folder's worktree and of no other.
					title: 'Changes',
					height: project.sidebarGitHeight,
					collapsed: project.isGitPaneCollapsed,
					onToggleCollapsed: () => {
						const next = !project.isGitPaneCollapsed;
						onUpdateProject(project.id, {
							isGitPaneCollapsed: next,
						});
					},
					count:
						changes.kind === 'worktree'
							? changes.worktree.entries.length
							: undefined,
					children:
						featureAvailability.state === 'unavailable' ? (
							<FeatureUnavailableState reason={featureAvailability.reason} />
						) : isNoRootProject ? (
							<NoRootFolderState
								pane="git"
								onOpenFolder={openRootFolderBrowser}
							/>
						) : (
							<ChangesPane
								changes={changes}
								viewMode={settings.sidebar.gitPanelViewMode}
								isDeleting={
									changes.kind === 'worktree' &&
									deletingWorktreePaths.has(changes.worktree.path)
								}
								isPulling={
									changes.kind === 'worktree' &&
									pullingWorktreePaths.has(changes.worktree.path)
								}
								onDelete={handleDelete}
								onNewFile={handleNewFile}
								onNewFolder={handleNewFolder}
								onOpenEntry={handleOpenGitEntry}
								// Every row is in this folder's own worktree, so a
								// changed directory opens as a panel of this folder.
								onOpenFolder={openFolder}
								onOpenTerminal={handleOpenTerminalAt}
								onRename={handleRename}
							/>
						),
				},
				documentation: {
					id: 'documentation',
					title: 'Documentation',
					height: project.sidebarDocumentationHeight,
					collapsed: project.isDocumentationPaneCollapsed,
					onToggleCollapsed: () =>
						onUpdateProject(project.id, {
							isDocumentationPaneCollapsed:
								!project.isDocumentationPaneCollapsed,
						}),
					actions: isNoRootProject ? undefined : documentation.loading ? (
						<>
							<span
								className="sidebar-pane__action-spinner"
								role="status"
								aria-label="Indexing documentation"
								title="Indexing documentation"
							>
								<Loader2 size={14} aria-hidden="true" />
							</span>
							<button
								type="button"
								className="sidebar-pane__action-button"
								onClick={documentation.stop}
								aria-label="Stop indexing documentation"
							>
								Stop
							</button>
						</>
					) : (
						<button
							type="button"
							className="sidebar-pane__action-button"
							onClick={documentation.refresh}
							aria-label="Reload documentation"
						>
							Reload
						</button>
					),
					count: isNoRootProject
						? undefined
						: documentation.catalog?.documents.length,
					children: isNoRootProject ? (
						<NoRootFolderState
							pane="documentation"
							onOpenFolder={openRootFolderBrowser}
						/>
					) : (
						<DocumentationTree
							catalog={documentation.catalog}
							error={documentation.error}
							expandedFolders={documentation.expandedFolders}
							loading={documentation.loading}
							onToggleFolder={documentation.toggleFolder}
							onOpen={(path) => openFile(path)}
						/>
					),
				},
			};
		// The Agents pane is a tab of the left column; workspace state still
		// names it in the order, and no sidebar group draws it.
		const groupedSidebarPanelIds = panelsInSidebarGroup(
			activeSidebarGroup,
			project.sidebarPanelOrder,
		).filter(
			(id): id is Exclude<SidebarPanelId, 'agents'> => id !== 'agents',
		);
		const sidebarPanelItems = groupedSidebarPanelIds.map(
			(id) => sidebarPanelItemsById[id],
		);
		const commitSidebarHeights = (
			heights: Readonly<Record<string, number>>,
		): Promise<void> => {
			const patch: Partial<
				Pick<
					ProjectTab,
					| 'sidebarExplorerHeight'
					| 'sidebarAgentsHeight'
					| 'sidebarGitHeight'
					| 'sidebarDocumentationHeight'
				>
			> = {};
			for (const [id, height] of Object.entries(heights)) {
				const persistedHeight = Math.min(
					2_000,
					Math.max(30, Math.round(height)),
				);
				if (id === 'explorer') patch.sidebarExplorerHeight = persistedHeight;
				else if (id === 'agents') patch.sidebarAgentsHeight = persistedHeight;
				else if (id === 'git') patch.sidebarGitHeight = persistedHeight;
				else if (id === 'documentation')
					patch.sidebarDocumentationHeight = persistedHeight;
			}
			if (Object.keys(patch).length === 0) return Promise.resolve();
			return onCommitProjectSidebar(project.id, patch).catch((error) => {
				setErrorText(
					`Unable to save sidebar size: ${
						error instanceof Error ? error.message : String(error)
					}`,
				);
				throw error;
			});
		};

		return (
			<section
				className={`project-workspace${isActive ? ' project-workspace--active' : ''}${isMac ? ' project-workspace--macos' : ''}`}
				data-terminay-project-id={project.id}
				data-terminay-folder-id={folder.id}
				data-terminay-folder-kind={folder.kind}
				data-terminay-git-client={
					featureAuthority?.gitClient === undefined ? 'unavailable' : 'server'
				}
				data-terminay-project-root={project.rootFolder}
				data-new-terminal-shortcut={getCommandShortcut(
					settings.keyboardShortcuts,
					'new-terminal',
				)}
				style={{ '--project-color': project.color } as CSSProperties}
			>
				{errorText ? (
					<ErrorBanner onDismiss={dismissError}>
						Operation failed: {errorText}
					</ErrorBanner>
				) : null}
				{isActive && compactAgentsHost != null
					? createPortal(
							renderAgentsPane(onCompactAgentActivated),
							compactAgentsHost,
						)
					: null}
				{isRenderingStatusBar && focusedFileStatus !== null
					? createPortal(
							<FocusedFileSummary
								status={focusedFileStatus}
								worktrees={worktreePanelStatus?.worktrees ?? []}
							/>,
							statusBarSlot,
						)
					: isRenderingStatusBar && focusedTerminalStatus !== null
						? createPortal(
								<FocusedTerminalSummary
									status={focusedTerminalStatus}
									worktrees={worktreePanelStatus?.worktrees ?? []}
								/>,
								statusBarSlot,
							)
						: null}

				<WorkspaceSplitLayout
					className="project-workspace-body"
					navigationSide="trailing"
					isFoldersVisible={isFoldersTreeOpen}
					foldersWidth={foldersTreeWidth}
					onFoldersWidthCommit={onFoldersTreeWidthCommit}
					// A workspace behind another keeps the column's width without
					// drawing the tree, so its terminals are not resized when it
					// comes to the front.
					folders={
						isActive ? (
							<FoldersColumn
								folders={folderTreeRows}
								{...(terminalClientContext?.serverId === undefined
									? {}
									: { serverId: terminalClientContext.serverId })}
								idPrefix={`folders-column-${project.id}`}
								collapsedFolderIds={collapsedFolderIds}
								onToggleFolderCollapsed={(folderId) =>
									onToggleFolderCollapsed(project.id, folderId)
								}
								selectedTab={foldersColumnTab}
								onSelectTab={(tabId) =>
									onFoldersColumnTabChange(project.id, tabId)
								}
								search={foldersColumnSearch}
								memory={foldersColumnMemory}
								onSearchChange={(next) =>
									onFoldersColumnSearchChange(project.id, next)
								}
								agents={
									settings.agentIntegration.enabled
										? renderAgentsPane()
										: undefined
								}
								{...(forgeGitTab === undefined ? {} : { git: forgeGitTab })}
								acceptsTerminalDrop={acceptsFolderTerminalDrop}
								isMenuOpen={foldersMenuButton !== null}
								onOpenMenu={setFoldersMenuButton}
								onOpenLink={(url) => void openExternalUrl(url)}
								onLoadChecks={handleLoadWorktreeChecks}
								onAnswerOffer={(folderId, answer) =>
									onAnswerFolderOffer(project.id, folderId, answer)
								}
								onCreateFolder={requestNewFolder}
								onNewTerminal={(folderId) =>
									onNewTerminalInFolder(project.id, folderId)
								}
								launchers={terminalLaunchers}
								onLaunchTerminal={(folderId, launcherId) =>
									onLaunchTerminalInFolder(project.id, folderId, launcherId)
								}
								onReorderFolders={reorderFolders}
								onFolderMenu={openFolderMenu}
								menuFolderId={menuFolderId}
								onDropTerminal={(folderId) =>
									onDropTerminalOnFolder(project.id, folderId)
								}
								onSelectFolder={(folderId) =>
									onSelectFolder(project.id, folderId)
								}
								onSelectPanel={(folderId, panelId) =>
									onActivateFolderPanel(project.id, folderId, panelId)
								}
								onTerminalMenu={(folderId, panelId, anchor) =>
									openTerminalTabMenuOnceDrawn(panelId, anchor, () =>
										onActivateFolderPanel(project.id, folderId, panelId),
									)
								}
								onRenameTerminal={(_folderId, panelId, title) =>
									renameTerminal(panelId, title)
								}
								onTerminalDrag={(drag) =>
									reportTerminalTabDrag(
										drag === null ? null : { panelId: drag.panelId },
									)
								}
							/>
						) : (
							<div className="folders-column" />
						)
					}
					isNavigationVisible={project.isFileExplorerOpen}
					onNavigationDismiss={() => {
						onUpdateProject(project.id, { isFileExplorerOpen: false });
					}}
					navigationWidth={sidebarWidth}
					onNavigationWidthCommit={onSidebarWidthCommit}
					navigation={
						project.isFileExplorerOpen ? (
							<div className="file-explorer-sidebar">
								<SidebarGroupTabs
									activeTab={activeSidebarGroup}
									tabs={SIDEBAR_GROUP_TABS}
									idPrefix={`sidebar-group-${project.id}`}
									label="Sidebar"
									onSelect={(groupId) =>
										onUpdateProject(project.id, {
											sidebarActiveGroup: groupId,
										})
									}
								/>
								<div
									className="file-explorer-sidebar__group"
									id={`sidebar-group-${project.id}-panel`}
									role="tabpanel"
									aria-labelledby={`sidebar-group-${project.id}-tab-${activeSidebarGroup}`}
								>
									<SidebarPanelStack
										items={sidebarPanelItems}
										onHeightsCommit={commitSidebarHeights}
										onReorder={(orderedIds) => {
											const reorderedVisibleIds = orderedIds.filter(
												(id): id is SidebarPanelId =>
													(groupedSidebarPanelIds as readonly string[]).includes(id),
											);
											closeGitPushMenu();
											onUpdateProject(project.id, {
												sidebarPanelOrder: applySidebarGroupReorder(
													project.sidebarPanelOrder,
													activeSidebarGroup,
													reorderedVisibleIds,
												),
											});
										}}
									/>
								</div>

							</div>
						) : null
					}
					content={
						<div
							ref={(element) => {
								workspaceRef.current = element;
							}}
							className={`workspace dockview-theme-dark${isCompactChrome ? ' workspace--compact-chrome' : ''}`}
						>
							<TerminalPanelClientContext.Provider
								value={terminalPanelClientContext}
							>
								<TerminalWorkspaceVisibleContext.Provider value={isActive}>
								<FilePanelSaveRegistryProvider registry={filePanelSaveRegistry}>
									<EmptyFolderContext.Provider value={emptyFolderDescription}>
									<ForgeTabContext.Provider value={forgeTabContext}>
									<DockviewReact
										components={dockviewComponents}
										tabComponents={dockviewTabComponents}
										watermarkComponent={EmptyFolderPlaceholder}
										popoutUrl={popoutUrl}
										onReady={(event) => {
											handleDockviewReady(event);
											// App windows follow their pane; a layout change can
											// move a pane without resizing it.
											const notify = (): void => {
												window.dispatchEvent(new Event(APP_WINDOW_LAYOUT_EVENT));
											};
											event.api.onDidLayoutChange(notify);
											event.api.onDidActivePanelChange(notify);
											onWorkspaceReady();
										}}
										floatingGroupBounds="boundedWithinViewport"
									/>
									</ForgeTabContext.Provider>
									</EmptyFolderContext.Provider>
								</FilePanelSaveRegistryProvider>
								</TerminalWorkspaceVisibleContext.Provider>
							</TerminalPanelClientContext.Provider>
						</div>
					}
				/>
				<McpInstallModal
					client={mcpInstallClient}
					open={isMcpInstallModalOpen}
					onClose={() => setIsMcpInstallModalOpen(false)}
				/>
				<Menu
						open={profileMenu !== null}
						onClose={closeProfileMenu}
						anchor={profileMenuAnchorRef}
						at={profileMenu?.at ?? null}
						label="New terminal with profile"
						items={profileMenuItems}
						width={PROFILE_MENU_WIDTH}
					/>
				<CommandBarDialog
					inputRef={macroLauncherInputRef}
					isOpen={isMacroLauncherOpen}
					itemRefs={macroLauncherItemRefs}
					items={filteredMacros}
					listRef={macroLauncherListRef}
					onClose={closeMacroLauncher}
					onQueryChange={setMacroQuery}
					onSelectIndex={setSelectedMacroIndex}
					pendingMessage={
						commandBarMessages.searching ? SEARCHING_MESSAGES : undefined
					}
					query={macroQuery}
					selectedIndex={selectedMacroIndex}
				/>

				{isTerminalSwitcherOpen ? (
					<div
						className="terminal-switcher"
						role="dialog"
						aria-modal="true"
						aria-label="Terminal switcher"
					>
						<div className="terminal-switcher-panel">
							<div className="terminal-switcher-header">
								<p className="terminal-switcher-kicker">
									{terminalSwitcherHeading.chord}
								</p>
								<span className="terminal-switcher-hint">
									{terminalSwitcherHeading.hint}
								</span>
							</div>
							<div className="terminal-switcher-list">
								{terminalSwitcherItems.map((item, index) => (
									<button
										key={item.panelId}
										type="button"
										className={`terminal-switcher-item${index === terminalSwitcherIndex ? ' terminal-switcher-item--active' : ''}`}
										onMouseEnter={() => selectTerminalSwitcherItem(index)}
										onClick={() => selectAndCommitTerminalSwitcherItem(index)}
									>
										<span
											className="terminal-switcher-item-preview"
											style={{ '--tab-color': item.color } as CSSProperties}
										>
											<span className="terminal-switcher-item-dot" />
											<span
												className="terminal-switcher-item-emoji"
												aria-hidden="true"
											>
												{item.emoji || '>'}
											</span>
										</span>
										<span className="terminal-switcher-item-title">
											{item.title}
										</span>
									</button>
								))}
							</div>
						</div>
					</div>
				) : null}

				{fileExplorerNameDialog ? (
					<FileExplorerNameModal
						dialog={fileExplorerNameDialog}
						modal={fileExplorerNameModal}
						onCancel={cancelFileExplorerNameDialog}
						onSubmit={submitFileExplorerNameDialog}
					/>
				) : null}

				{newFolderDialog ? (
					<FileExplorerNameModal
						dialog={newFolderDialog}
						modal={newFolderModal}
						onCancel={cancelNewFolderDialog}
						onSubmit={submitNewFolderDialog}
					/>
				) : null}

				{folderNameDialog ? (
					<FileExplorerNameModal
						dialog={folderNameDialog}
						modal={folderNameModal}
						onCancel={cancelFolderNameDialog}
						onSubmit={submitFolderNameDialog}
					/>
				) : null}
				{folderMenuElement}
				{isRootFolderBrowserOpen ? (
					<RootFolderBrowser
						browse={browseRootFolders}
						onCancel={() => setIsRootFolderBrowserOpen(false)}
						onChoose={(root) => void chooseProjectRoot(root)}
					/>
				) : null}
				{/* A forge an extension recognised asks to be signed in to. The
				    pull requests and checks it would bring are shown on the Folders
				    tree, so the question does not wait for the sidebar to be open.
				    One prompt for the window, asked by the workspace on screen;
				    every folder of a project hears of the same one. */}
				{isActive && worktreePanelStatus?.signIn !== undefined ? (
					<WorktreeSignInDialog
						key={worktreePanelStatus.signIn.origin}
						prompt={worktreePanelStatus.signIn}
						onRespond={handleRespondWorktreeSignIn}
					/>
				) : null}
				{foldersMenuButton ? (
					<ContextMenu
						x={0}
						y={0}
						anchor={foldersMenuAnchor}
						label="Tabs actions"
						onClose={() => setFoldersMenuButton(null)}
						items={[
							{
								label: 'New folder…',
								icon: <FolderPlus size={14} aria-hidden="true" />,
								onClick: requestNewFolder,
							},
							// A project outside a repository has no worktrees to sweep.
							...(isGitProject(worktreePanelStatus)
								? [
										{ separator: true, label: '', onClick: () => {} },
										{
											label: 'Delete all clean worktrees…',
											icon: <Trash2 size={14} aria-hidden="true" />,
											danger: true,
											disabled: cleanWorktreeDeleteCount === 0,
											onClick: () => void handleDeleteCleanWorktrees(),
										},
									]
								: []),
						]}
					/>
				) : null}
				{/* Opened from a folder's menu, so it is drawn whether or not the
				    sidebar is. */}
				{gitPushMenuPosition ? (
					<ContextMenu
						x={gitPushMenuPosition.x}
						y={gitPushMenuPosition.y}
						anchor={gitPushMenuAnchor}
						label="Commit & push"
						onClose={closeGitPushMenu}
						items={buildGitPushMenuItems({
							target: gitPushMenuPosition.target,
							onLaunchAgent: launchGitPushAgent,
						})}
					/>
				) : null}

				{macroToRun ? (
					<ModalBackdrop onClose={closeMacroParameterModal}>
						<div
							className="project-edit-modal project-edit-modal--wide macro-parameter-modal tds-alone"
							ref={(element) => {
								macroParameterModal.modalRef.current = element;
							}}
							style={macroParameterModal.modalStyle}
							onClick={(event) => event.stopPropagation()}
							role="dialog"
							aria-modal="true"
							aria-labelledby="macro-parameter-modal-title"
						>
							<ModalTitlebar
								title={macroToRun.title}
								titleId="macro-parameter-modal-title"
								onClose={closeMacroParameterModal}
								onMouseDown={macroParameterModal.handleTitlebarPointerDown}
							/>
							<div className="macro-parameter-content">
								{macroToRun.description ? (
									<Text>{macroToRun.description}</Text>
								) : null}
								<Form
									card
									label={macroToRun.title}
									onSubmit={() => {
										const missing = validateMacroValues(
											macroToRun,
											macroFieldValues,
										);
										setMacroMissingField(missing?.name ?? null);
										if (missing) return missing.name;
										void executeMacro(macroToRun, macroFieldValues);
										return undefined;
									}}
								>
									{macroToRun.fields.map((field) => {
										const value = macroFieldValues[field.name];
										const setValue = (next: MacroFieldValue) => {
											setMacroMissingField((current) =>
												current === field.name ? null : current,
											);
											setMacroFieldValues((current) => ({
												...current,
												[field.name]: next,
											}));
										};
										const help = field.description || undefined;
										const error =
											macroMissingField === field.name
												? 'Enter a value to run this macro.'
												: undefined;
										const data = {
											'data-macro-parameter': field.name,
										} as const;
										if (field.type === 'select')
											return (
												<Choice
													key={field.id}
													label={field.label}
													value={String(value ?? '')}
													options={field.options.map((option) => ({
														value: option.value,
														label: option.label,
													}))}
													onChange={setValue}
													help={help}
													error={error}
													data={data}
												/>
											);
										if (field.type === 'checkbox')
											return (
												<SwitchRow
													key={field.id}
													label={field.label}
													detail={help}
													checked={Boolean(value)}
													onChange={setValue}
													data={data}
												/>
											);
										if (field.type === 'file')
											return (
												<CardPart
													key={field.id}
													label={field.label}
													help={error ? undefined : help}
													data={data}
												>
													<MacroFileFieldInput
														fileViewerClient={projectFileViewerClient}
														label={field.label}
														name={field.name}
														projectId={project.id}
														projectRoot={project.rootFolder}
														rootPath={
															isNoRootProject
																? ''
																: macroFileSearchRootPath || project.rootFolder
														}
														value={String(value ?? '')}
														placeholder={field.placeholder}
														onChange={setValue}
													/>
													{error ? (
														<div className="tds-msg" role="alert">
															{error}
														</div>
													) : null}
												</CardPart>
											);
										return (
											<Field
												key={field.id}
												label={field.label}
												name={field.name}
												type={field.type === 'number' ? 'number' : 'text'}
												rows={field.type === 'textarea' ? 4 : 1}
												value={String(value ?? '')}
												placeholder={field.placeholder || undefined}
												onChange={(next) =>
													setValue(
														field.type === 'number' ? Number(next || 0) : next,
													)
												}
												help={help}
												error={error}
												data={data}
											/>
										);
									})}
									<CardPart label="Preview" className="macro-parameter-preview">
										<Code>
											{tryRenderMacroTemplate(
												macroPreviewTemplate(macroToRun),
												macroFieldValues,
											)}
										</Code>
									</CardPart>
									<DialogActions inset>
										<Button onClick={closeMacroParameterModal}>Cancel</Button>
										<Button kind="primary" type="submit">
											Type macro
										</Button>
									</DialogActions>
								</Form>
							</div>
						</div>
					</ModalBackdrop>
				) : null}
			</section>
		);
	},
));

ProjectWorkspace.displayName = 'ProjectWorkspace';

const requestedWorkspaceViewId =
	new URLSearchParams(window.location.search).get('view') ??
	new URLSearchParams(window.location.hash.slice(1)).get('view');

/** Set by the host for a window that presents a view of its own on a server
 * another window is already showing: the window creates the view if the
 * server does not have it, and stays open while it is empty. */
const requestedOwnWorkspaceView =
	requestedWorkspaceViewId !== null &&
	new URLSearchParams(window.location.search).get('ownView') === '1';

/** The switcher's chord and release hint, as this platform's host spells them. */
const terminalSwitcherHeading = terminalSwitcherLabels(
	currentTerminalSwitcherModifier(),
);

export type AppProps = {
	onActiveProjectChange?: (project: Readonly<{
		serverId: string;
		viewId: string;
		projectId: string;
	}> | undefined) => void;
	auxiliaryRoutes?: AuxiliaryRouteController;
	hostPresentation?: Readonly<{
		nativeMenus: boolean;
		nativeWindowControls: boolean;
		/**
		 * Drawn by hosts that render their own application menu in-page, so the
		 * compact switcher can hold it without the shared workspace learning any
		 * host-only command. Absent on hosts with native menus.
		 */
		renderCompactApplicationMenu?: (
			options: Readonly<{ onCommand: () => void }>,
		) => ReactNode;
		/** See `RendererHostAdapters`: the host's own menu, below a point. */
		openApplicationMenu?: (point: { x: number; y: number }) => Promise<boolean>;
	}>;
	subscribeAppCommands?: (
		listener: (command: AppCommand) => Promise<void> | void,
	) => () => void;
	/** Connection-scoped shared client supplied by a migrated host shell. */
	terminalClientContext?: Omit<TerminalPanelClientContextValue, 'projectId'>;
	onDisconnect?: () => void;
	onOpenConnectionManager?: () => void;
	onSwitchConnections?: () => void;
};

export const TERMINAY_APP_COMPONENT_ID =
	'src/App.tsx#App/ProjectWorkspace/Dockview@1';

function normalizeConnectionSwitcherEntries(
	value: unknown,
): ConnectionSwitcherEntry[] {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return [];
	}
	const context = value as {
		profile?: { id?: unknown };
		profiles?: readonly unknown[];
	};
	const selectedId =
		typeof context.profile?.id === 'string' ? context.profile.id : null;
	if (!Array.isArray(context.profiles)) return [];
	return context.profiles
		.flatMap((profile): ConnectionSwitcherEntry[] => {
			if (
				typeof profile !== 'object' ||
				profile === null ||
				Array.isArray(profile)
			) {
				return [];
			}
			const candidate = profile as {
				id?: unknown;
				isLocal?: unknown;
				label?: unknown;
				selected?: unknown;
				status?: unknown;
			};
			if (
				typeof candidate.id !== 'string' ||
				typeof candidate.label !== 'string'
			) {
				return [];
			}
			return [
				{
					id: candidate.id,
					isLocal: candidate.isLocal === true,
					label: candidate.isLocal === true ? 'Local' : candidate.label,
					selected:
						candidate.selected === true ||
						(selectedId !== null && candidate.id === selectedId),
					status:
						typeof candidate.status === 'string' ? candidate.status : 'known',
				},
			];
		})
		.sort(
			(left, right) =>
				Number(right.isLocal) - Number(left.isLocal) ||
				left.label.localeCompare(right.label),
		);
}

function describeConnectionHostError(cause: unknown): string {
	return cause instanceof Error
		? cause.message
		: 'Unable to switch Terminay servers.';
}

function App({
	auxiliaryRoutes,
	onActiveProjectChange,
	hostPresentation,
	onOpenConnectionManager,
	onSwitchConnections,
	subscribeAppCommands,
	terminalClientContext: primaryClientContext,
}: AppProps) {
	const {
		connections,
		byServerId,
		primary,
		profiles: connectionProfiles,
		tabOrder: rememberedTabOrder,
		setTabOrder,
		setActiveServerId,
		currentProfileId: windowProfileId,
		selectServer: switchWindowServer,
	} = useConnections();
	// At phone width the header's connection menu is not drawn, so the compact
	// switcher lists the servers and switches between them.
	const [compactSwitchingProfileId, setCompactSwitchingProfileId] =
		useState<string>();
	const compactSwitcherServers = useMemo(
		() =>
			serverRows(
				connectionProfiles,
				windowProfileId,
				compactSwitchingProfileId,
			),
		[compactSwitchingProfileId, connectionProfiles, windowProfileId],
	);
	// The window works in one server at a time: the one whose tab is active.
	// Every surface below reads its client from here, so switching tabs across
	// servers rebinds the whole workspace to the server that owns what is
	// shown, and nothing has to be told twice.
	const [requestedServerId, setRequestedServerId] = useState<string>();
	const activeConnection =
		(requestedServerId === undefined
			? undefined
			: byServerId.get(requestedServerId)) ?? primary;
	// The registry's context is the raw client context; the workspace also needs
	// the connection's label and retry so the header and terminal banners name
	// the server the active tab belongs to instead of a generic remote.
	const terminalClientContext = useMemo<
		typeof primaryClientContext
	>(() => {
		// A connection that crosses a network carries only the terminals on
		// screen (ADR-0168). One not known to be remote keeps them all.
		const parkOffscreenTerminals = shouldParkOffscreenTerminals(
			activeConnection?.hostContext,
		);
		const withParking = <T extends object>(context: T): T =>
			parkOffscreenTerminals
				? Object.freeze({ ...context, parkOffscreenTerminals })
				: context;
		if (activeConnection?.context === undefined)
			return primaryClientContext === undefined
				? undefined
				: withParking(primaryClientContext);
		if (activeConnection === primary && primaryClientContext !== undefined)
			return withParking(primaryClientContext);
		return withParking({
			...activeConnection.context,
			connectionLabel: activeConnection.label,
			retryConnection: () => activeConnection.retry(),
			canRetryConnection: () => true,
		});
	}, [activeConnection, primary, primaryClientContext]);
	const activeServerId = activeConnection?.serverId ?? terminalClientContext?.serverId;
	// Each attached server's own upgrade, never Local's. The header warns for
	// the active tab's server; the menu lists every server that has one.
	const serverUpgrades = useServerUpgrades({
		connections,
		profiles: connectionProfiles,
		...(windowProfileId === undefined
			? {}
			: { currentProfileId: windowProfileId }),
		activeProfileId: activeConnection?.profileId,
	});
	// A pending activation survives the remount that switching servers causes:
	// the target project only exists once its collection has mounted.
	const pendingServerActivationRef = useRef<CompositionTabHandle | null>(null);
	// One per window: every folder workspace of a project starts from what
	// the window last listed for it.
	const [gitListingMemory] = useState(createGitListingMemory);
	const auxiliaryRouteController = useMemo(
		() => auxiliaryRoutes ?? createAuxiliaryRouteController(),
		[auxiliaryRoutes],
	);
	recordBoundedRendererRender(
		'app',
		`${terminalClientContext?.serverId ?? 'none'}:${terminalClientContext?.workspaceSnapshotStore?.snapshot?.revision ?? 'none'}`,
	);
	recordBootstrapDiagnostic('app.render');
	useEffect(() => {
		recordBootstrapDiagnostic('app.commit');
	}, []);
	const isMac = useMemo(() => navigator.userAgent.includes('Mac'), []);
	const isWindows = useMemo(() => navigator.userAgent.includes('Windows'), []);
	const hasNativeWindowControls =
		hostPresentation?.nativeWindowControls ?? false;
	// Fullscreen hides the traffic lights and squares the window corners, so the
	// macOS title-bar adjustments no longer apply.
	const [isWindowFullScreen, setIsWindowFullScreen] = useState(false);
	useEffect(() => subscribeWindowFullScreenState(setIsWindowFullScreen), []);
	const currentServerId = terminalClientContext?.serverId ?? 'desktop-local';
	const currentServerLabel =
		terminalClientContext?.connectionLabel ??
		(currentServerId === 'desktop-local'
			? 'Local'
			: `Remote · ${currentServerId}`);
	// The server desktop of the server this window is on: one window, opened
	// from the header. A server that offers no desktop has no client and so no
	// control; switching to one closes the window.
	const serverDesktopClient = terminalClientContext?.serverDesktopClient;
	const [isServerDesktopOpen, setIsServerDesktopOpen] = useState(false);
	useEffect(() => {
		if (serverDesktopClient === undefined) setIsServerDesktopOpen(false);
	}, [serverDesktopClient]);
	const [workspaceSynchronizationError, setWorkspaceSynchronizationError] =
		useState<string | null>(null);
	const popoutUrl = useMemo(
		() => new URL('popout.html', window.location.href).toString(),
		[],
	);
	const serverMacroSettingsClient = useMemo(() => {
		if (terminalClientContext?.applicationClient === undefined)
			throw new Error('The selected server macro client is unavailable.');
		return createServerMacroSettingsClient(
			new MacroClient(
				new TerminayClientFacade(terminalClientContext.applicationClient),
			),
		);
	}, [terminalClientContext?.applicationClient]);
	const {
		macros,
		categories: macroCategories,
		error: macroSettingsError,
	} = useMacroSettings(
		serverMacroSettingsClient,
	);
	const serverSettingsClient = useMemo(() => {
		if (terminalClientContext?.applicationClient === undefined)
			throw new Error('The selected server settings client is unavailable.');
		return createServerTerminalSettingsClient(
			new SettingsClient(
				new TerminayClientFacade(terminalClientContext.applicationClient),
			),
		);
	}, [terminalClientContext?.applicationClient]);
	const remoteAccessClients = useMemo(
		() =>
			terminalClientContext?.applicationClient === undefined
				? undefined
				: createServerRemoteAccessClients(
						terminalClientContext.applicationClient,
					),
		[terminalClientContext?.applicationClient],
	);
	const {
		settings,
		error: terminalSettingsError,
		isLoading: isTerminalSettingsLoading,
		settingsClient,
	} = useTerminalSettings(serverSettingsClient);
	const appearance = useResolvedAppearance();
	const settingsRef = useRef(settings);
	useEffect(() => {
		settingsRef.current = settings;
	}, [settings]);
	const persistProjectSidebarVisibility = useCallback(
		(projectId: string, isOpen: boolean) => {
			const nextSettings = {
				...settingsRef.current,
				sidebar: withProjectSidebarVisibility(
					settingsRef.current.sidebar,
					currentServerId,
					projectId,
					isOpen,
				),
			};
			settingsRef.current = nextSettings;
			void settingsClient
				.update<typeof nextSettings>(nextSettings as unknown as JsonValue)
				.then((updated) => {
					settingsRef.current = updated;
				})
				.catch(() => {
					// The local presentation already reflects the interaction. A later
					// device-settings update or reload reconciles a failed persistence.
				});
		},
		[currentServerId, settingsClient],
	);
	const [statusBarSlot, setStatusBarSlot] = useState<HTMLDivElement | null>(
		null,
	);
	const persistProjectSidebarActiveGroup = useCallback(
		(projectId: string, groupId: SidebarGroupId) => {
			const nextSettings = {
				...settingsRef.current,
				sidebar: withProjectSidebarActiveGroup(
					settingsRef.current.sidebar,
					currentServerId,
					projectId,
					groupId,
				),
			};
			settingsRef.current = nextSettings;
			void settingsClient
				.update<typeof nextSettings>(nextSettings as unknown as JsonValue)
				.then((updated) => {
					settingsRef.current = updated;
				})
				.catch(() => {
					// The local presentation already reflects the interaction. A later
					// device-settings update or reload reconciles a failed persistence.
				});
		},
		[currentServerId, settingsClient],
	);
	// The Folders tree and the sidebar each have one width on this device,
	// shared by every project: resizing either in one project resizes it in all.
	const [foldersColumnWidth, commitFoldersColumnWidth] =
		useRememberedColumnWidth('folders');
	const [sidebarWidth, commitSidebarWidth] =
		useRememberedColumnWidth('sidebar');
	/**
	 * The Folders tree's open state, per server and project, on this device. It
	 * is kept with the sidebar's device preferences and is independent of the
	 * sidebar's own visibility. What this window has changed is shown at once
	 * from here rather than after the settings round trip.
	 */
	const [foldersTreeChanges, setFoldersTreeChanges] = useState<
		Readonly<{
			visibility: Readonly<Record<string, boolean>>;
			tab: Readonly<Record<string, FoldersColumnTabId>>;
			collapsed: Readonly<Record<string, readonly string[]>>;
		}>
	>({ visibility: {}, tab: {}, collapsed: {} });
	const foldersTreeChangesRef = useRef(foldersTreeChanges);
	foldersTreeChangesRef.current = foldersTreeChanges;
	const persistFoldersTree = useCallback(
		(update: (sidebar: SidebarSettings) => SidebarSettings) => {
			const nextSettings = {
				...settingsRef.current,
				sidebar: update(settingsRef.current.sidebar),
			};
			settingsRef.current = nextSettings;
			void settingsClient
				.update<typeof nextSettings>(nextSettings as unknown as JsonValue)
				.then((updated) => {
					settingsRef.current = updated;
				})
				.catch(() => {
					// The local presentation already reflects the interaction. A later
					// device-settings update or reload reconciles a failed persistence.
				});
		},
		[settingsClient],
	);
	const isFoldersTreeOpenFor = (projectId: string): boolean =>
		foldersTreeChanges.visibility[
			projectSidebarVisibilityKey(currentServerId, projectId)
		] ??
		isProjectFoldersTreeOpenOnDevice(
			settings.sidebar,
			currentServerId,
			projectId,
		);
	const foldersColumnTabFor = (projectId: string): FoldersColumnTabId =>
		foldersTreeChanges.tab[
			projectSidebarVisibilityKey(currentServerId, projectId)
		] ??
		projectFoldersColumnTabOnDevice(
			settings.sidebar,
			currentServerId,
			projectId,
		);
	// The same set for a project until its collapsed folders change.
	const collapsedFolderSets = useRef(
		new Map<string, { ids: readonly string[]; set: ReadonlySet<string> }>(),
	);
	const collapsedFolderSetFor = (projectId: string): ReadonlySet<string> => {
		const ids = collapsedFoldersFor(projectId);
		const held = collapsedFolderSets.current.get(projectId);
		if (held !== undefined && sameJsonValue(held.ids, ids)) return held.set;
		const set: ReadonlySet<string> = new Set(ids);
		collapsedFolderSets.current.set(projectId, { ids, set });
		return set;
	};
	const collapsedFoldersFor = (projectId: string): readonly string[] =>
		foldersTreeChanges.collapsed[
			projectSidebarVisibilityKey(currentServerId, projectId)
		] ??
		projectCollapsedFoldersOnDevice(
			settings.sidebar,
			currentServerId,
			projectId,
		);
	const toggleFolderCollapsed = useCallback(
		(projectId: string, folderId: string) => {
			const key = projectSidebarVisibilityKey(currentServerId, projectId);
			const next = collapsedFoldersAfterToggle(
				foldersTreeChangesRef.current.collapsed[key] ??
					projectCollapsedFoldersOnDevice(
						settingsRef.current.sidebar,
						currentServerId,
						projectId,
					),
				folderId,
			);
			setFoldersTreeChanges((current) => ({
				...current,
				collapsed: { ...current.collapsed, [key]: next },
			}));
			persistFoldersTree((sidebar) =>
				withProjectCollapsedFolders(sidebar, currentServerId, projectId, next),
			);
		},
		[currentServerId, persistFoldersTree],
	);
	// Each project's Tabs list search, for as long as the window is open. It
	// is never stored: a search is what this window is looking for now.
	const [foldersColumnSearches, setFoldersColumnSearches] = useState<
		Readonly<Record<string, FoldersColumnSearch>>
	>({});
	const foldersColumnSearchFor = (projectId: string): FoldersColumnSearch =>
		foldersColumnSearches[
			projectSidebarVisibilityKey(currentServerId, projectId)
		] ?? CLOSED_FOLDERS_COLUMN_SEARCH;
	// Where each project's left column stands, kept the same way.
	const foldersColumnMemoriesRef = useRef(
		new Map<string, FoldersColumnMemory>(),
	);
	const foldersColumnMemoryFor = (projectId: string): FoldersColumnMemory => {
		const key = projectSidebarVisibilityKey(currentServerId, projectId);
		let memory = foldersColumnMemoriesRef.current.get(key);
		if (memory === undefined) {
			memory = createFoldersColumnMemory();
			foldersColumnMemoriesRef.current.set(key, memory);
		}
		return memory;
	};
	const changeFoldersColumnSearch = useCallback(
		(projectId: string, search: FoldersColumnSearch) => {
			const key = projectSidebarVisibilityKey(currentServerId, projectId);
			setFoldersColumnSearches((current) => ({ ...current, [key]: search }));
		},
		[currentServerId],
	);
	const selectFoldersColumnTab = useCallback(
		(projectId: string, tabId: FoldersColumnTabId) => {
			const key = projectSidebarVisibilityKey(currentServerId, projectId);
			setFoldersTreeChanges((current) => ({
				...current,
				tab: { ...current.tab, [key]: tabId },
			}));
			persistFoldersTree((sidebar) =>
				withProjectFoldersColumnTab(
					sidebar,
					currentServerId,
					projectId,
					tabId,
				),
			);
		},
		[currentServerId, persistFoldersTree],
	);
	const setFoldersTreeOpen = useCallback(
		(projectId: string, isOpen: boolean) => {
			const key = projectSidebarVisibilityKey(currentServerId, projectId);
			setFoldersTreeChanges((current) => ({
				...current,
				visibility: { ...current.visibility, [key]: isOpen },
			}));
			persistFoldersTree((sidebar) =>
				withProjectFoldersTreeVisibility(
					sidebar,
					currentServerId,
					projectId,
					isOpen,
				),
			);
		},
		[currentServerId, persistFoldersTree],
	);
	const connectionFeatureError = useMemo(() => {
		const failed =
			macroSettingsError === null
				? terminalSettingsError === null
					? null
					: (['Settings', terminalSettingsError] as const)
				: (['Macros', macroSettingsError] as const);
		if (failed === null) return null;
		const failure = describeServerFeatureFailure(
			failed[0],
			failed[1],
			currentServerId,
		);
		return `${failure.title}. ${failure.detail}`;
	}, [currentServerId, macroSettingsError, terminalSettingsError]);
	// One workspace per folder of each project, found by project and folder.
	const workspaceRefs = useRef(
		new FolderWorkspaceRegistry<ProjectWorkspaceHandle>(),
	);
	// Looks again for terminals to show whenever a workspace can take them.
	const presentationPassesRef = useRef<PresentationPasses | null>(null);
	const presentWaitingTerminals = useCallback(
		() => presentationPassesRef.current?.workspaceReady(),
		[],
	);
	// One ref callback per workspace for as long as it is mounted. A new
	// function on every render would be a new prop on every render.
	const workspaceRefCallbacks = useRef(
		new Map<string, (instance: ProjectWorkspaceHandle | null) => void>(),
	);
	const workspaceRefFor = (projectId: string, folderId: string) => {
		const key = folderWorkspaceKey(projectId, folderId);
		const held = workspaceRefCallbacks.current.get(key);
		if (held !== undefined) return held;
		const callback = (instance: ProjectWorkspaceHandle | null): void => {
			workspaceRefs.current.set(projectId, folderId, instance);
			if (instance === null) workspaceRefCallbacks.current.delete(key);
		};
		workspaceRefCallbacks.current.set(key, callback);
		return callback;
	};
	/**
	 * Terminal moves this device asked the server for and has not yet seen in a
	 * confirmed projection, by session id, with the project each is headed to
	 * and, for a move between folders, the folder.
	 * It decides one thing: whether this device follows the terminal there.
	 */
	const pendingTerminalMovesRef = useRef(
		new Map<string, Readonly<{ projectId: string; folderId?: string }>>(),
	);
	/**
	 * The folder each project shows on this device. Which folder is in front is
	 * this device's own business, exactly as the tab in front is: it is kept
	 * here and in local storage, and never sent to the server. A project with
	 * no answer shows General.
	 */
	const [selectedFolders, setSelectedFolders] = useState<
		Readonly<Record<string, string>>
	>({});
	const selectedFoldersRef = useRef(selectedFolders);
	const recalledFoldersRef = useRef(new Map<string, string | undefined>());
	const rememberedFolderId = useCallback(
		(projectId: string): string | undefined => {
			const selected = selectedFoldersRef.current[projectId];
			if (selected !== undefined) return selected;
			// Read from storage once per project; what this window selects
			// afterwards is in the map above.
			if (!recalledFoldersRef.current.has(projectId))
				recalledFoldersRef.current.set(
					projectId,
					recallSelectedFolder(projectId),
				);
			return recalledFoldersRef.current.get(projectId);
		},
		[],
	);
	const selectFolder = useCallback((projectId: string, folderId: string) => {
		if (selectedFoldersRef.current[projectId] === folderId) return;
		// The ref is what a callback run after this one reads; the state is what
		// makes the selection render.
		selectedFoldersRef.current = {
			...selectedFoldersRef.current,
			[projectId]: folderId,
		};
		setSelectedFolders(selectedFoldersRef.current);
		rememberSelectedFolder(projectId, folderId);
	}, []);
	const draggingProjectIdRef = useRef<string | null>(null);
	const heldActiveProjectIdRef = useRef<string | null>(null);
	const projectCreationInFlightRef = useRef(false);
	// Set once the panels it brings forward can be found, further down.
	const settleUnsavedRef = useRef<
		(projectId: string, panelIds?: readonly string[]) => Promise<boolean>
	>(async () => false);
	const settleUnsaved = useCallback(
		(projectId: string, panelIds?: readonly string[]) =>
			settleUnsavedRef.current(projectId, panelIds),
		[],
	);
	const confirmProjectClose = useCallback(
		async (projectId: string) => {
			if (!(await settleUnsaved(projectId))) return false;
			const preflight = await observeTerminalClosePreflight(
				terminalClientContext?.activityClient,
				{ projectId },
			);
			if (!(await confirmTerminalClose('project', preflight))) return false;
			// The project now closes: what is still unsaved in it was discarded.
			for (const workspace of workspaceRefs.current.ofProject(projectId))
				for (const file of workspace.unsavedFiles()) file.discard();
			return true;
		},
		[settleUnsaved, terminalClientContext?.activityClient],
	);
	const workspaceSnapshot =
		terminalClientContext?.workspaceSnapshotStore?.snapshot;
	// A folder can appear, empty, or go without any project tab changing, so
	// the window renders for every projection, not only those that move a tab.
	const [, setWorkspaceRevision] = useState(-1);
	useEffect(() => {
		const store = terminalClientContext?.workspaceSnapshotStore;
		if (store === undefined) return;
		const unsubscribe = store.subscribe((snapshot) =>
			setWorkspaceRevision(snapshot.revision),
		);
		return () => {
			unsubscribe();
		};
	}, [terminalClientContext?.workspaceSnapshotStore]);
	// A workspace window deleted on the server (ADR-0072) ends this window's
	// presentation of it: Desktop closes the window, and a presentation the
	// host cannot close shows the server's first window instead. A view this
	// window has not yet seen may be one it is still creating.
	const [deletedPresentedViewId, setDeletedPresentedViewId] = useState<
		string | null
	>(null);
	const presentedWorkspaceViewId =
		requestedWorkspaceViewId !== null &&
		requestedWorkspaceViewId === deletedPresentedViewId
			? null
			: requestedWorkspaceViewId;
	const presentedViewSeenRef = useRef(false);
	const presentedViewExists =
		requestedWorkspaceViewId === null ||
		workspaceSnapshot === null ||
		workspaceSnapshot === undefined
			? undefined
			: workspaceSnapshot.views[requestedWorkspaceViewId] !== undefined;
	useEffect(() => {
		if (presentedViewExists === undefined) return;
		if (presentedViewExists) {
			presentedViewSeenRef.current = true;
			return;
		}
		if (!presentedViewSeenRef.current || deletedPresentedViewId !== null)
			return;
		setDeletedPresentedViewId(requestedWorkspaceViewId);
		if (hasNativeWindowControls) void closeHostPresentation();
	}, [deletedPresentedViewId, hasNativeWindowControls, presentedViewExists]);
	const boundWorkspaceViewId =
		presentedWorkspaceViewId ?? workspaceSnapshot?.viewOrder[0] ?? null;
	const {
		activeProjectId,
		activeProjectIdRef,
		activateProject,
		addProject,
		adoptedTerminalsByProject,
		canAddProject,
		closeProject,
		commitProjectSidebar,
		homePath,
		isHomeSelected,
		isWorkspaceHydrating,
		projectCreationError,
		projects,
		projectsRef,
		selectHome,
		setActiveProjectId,
		setProjects,
		updateProject,
	} = useProjectCollection<MovedTerminalTab>({
		confirmProjectClose,
		// No default root: a new project never takes another project's folder.
		holdProjectOrderRef: draggingProjectIdRef,
		holdActiveProjectIdRef: heldActiveProjectIdRef,
		isAdoptWindow: false,
		onProjectSidebarVisibilityChange: persistProjectSidebarVisibility,
		onProjectSidebarActiveGroupChange: persistProjectSidebarActiveGroup,
		projectColorScope: currentServerId,
		sidebarSettings: settings.sidebar,
		// Sidebar visibility and group are this device's saved preferences: no
		// project is presented, or can be toggled, until they have loaded.
		sidebarSettingsKnown: !isTerminalSettingsLoading,
		sidebarVisibilityScope: currentServerId,
		// The main window shows the workspace's first view; it stays open on
		// Home when its last project closes. A popped-out view's window does not.
		stayOpenWhenEmpty:
			presentedWorkspaceViewId === null ||
			requestedOwnWorkspaceView ||
			presentedWorkspaceViewId === workspaceSnapshot?.viewOrder[0],
		// Only Desktop has several windows; a browser holds every view's projects.
		presentsEveryView: !hasNativeWindowControls,
		workspaceSnapshotStore: terminalClientContext?.workspaceSnapshotStore,
		workspaceViewId: boundWorkspaceViewId,
	});
	const activateProjectRef = useRef(activateProject);
	activateProjectRef.current = activateProject;
	// A window with a view of its own makes that view on the server the first
	// time it is needed. It starts with no projects; they are dragged in.
	const ownViewRequestedRef = useRef(false);
	const ownViewStore = terminalClientContext?.workspaceSnapshotStore;
	const ownViewMissing =
		requestedOwnWorkspaceView &&
		presentedWorkspaceViewId !== null &&
		workspaceSnapshot !== null &&
		workspaceSnapshot !== undefined &&
		workspaceSnapshot.views[presentedWorkspaceViewId] === undefined;
	useEffect(() => {
		if (
			!ownViewMissing ||
			ownViewStore === undefined ||
			presentedWorkspaceViewId === null ||
			ownViewRequestedRef.current
		)
			return;
		ownViewRequestedRef.current = true;
		void ownViewStore
			.createView({ viewId: presentedWorkspaceViewId, name: 'Window' })
			.catch(() => {
				// Another window may have made it first; if it is still missing
				// the next snapshot asks again.
				ownViewRequestedRef.current = false;
			});
	}, [ownViewMissing, ownViewStore]);
	// The host titles the window by its server and adds what the page says it
	// holds: the projects in this window.
	// A window with no projects is showing Home.
	const windowTitleDetail =
		projects.map((project) => project.title).join(', ') || 'Home';
	const hostTitlesWindow = hostPresentation?.nativeWindowControls === true;
	useEffect(() => {
		// A browser tab keeps the page's own title.
		if (hostTitlesWindow) document.title = windowTitleDetail;
	}, [hostTitlesWindow, windowTitleDetail]);
	const [pendingProjectCreation, setPendingProjectCreation] =
		useState<PendingProjectCreation | null>(null);
	// A failed creation is a tab like any other: shown while it is the one
	// selected, and left behind the moment another project is. It records the
	// project it was selected over, so activating any other project by any
	// route deselects it without that route knowing it exists.
	const [failedCreationSelectedOver, setFailedCreationSelectedOver] = useState<
		string | null
	>(null);
	// Home's sidebar is this device's, and it is nobody's project: its
	// visibility is kept apart from every project's sidebar, so toggling one
	// never moves the other.
	const [isHomeSidebarVisible, setIsHomeSidebarVisible] = useState(
		recallHomeSidebarVisible,
	);
	const homeRef = useRef<HomeWorkspaceHandle | null>(null);
	// Home is mounted the first time it is shown and kept from then on, so a
	// window that never visits Home never builds it. A tab asked for before
	// that is opened as soon as Home exists.
	const pendingHomeOpensRef = useRef<
		Parameters<HomeWorkspaceHandle['open']>[0][]
	>([]);
	const openInHome = useCallback(
		(target: Parameters<HomeWorkspaceHandle['open']>[0]) => {
			if (homeRef.current === null) pendingHomeOpensRef.current.push(target);
			else homeRef.current.open(target);
		},
		[],
	);
	const attachHome = useCallback((handle: HomeWorkspaceHandle | null) => {
		homeRef.current = handle;
		if (handle === null) return;
		for (const target of pendingHomeOpensRef.current.splice(0))
			handle.open(target);
	}, []);
	// The Command Bar as the workspace view draws it: with Home in front, or
	// with no project in the window to draw it.
	const [isViewCommandBarOpen, setIsViewCommandBarOpen] = useState(false);
	// Home's sidebar has its own width on this device, apart from the project
	// columns.
	const [homeSidebarWidth, setHomeSidebarWidth] =
		useRememberedColumnWidth('home');
	const setHomeSidebarVisibility = useCallback((visible: boolean) => {
		setIsHomeSidebarVisible(visible);
		rememberHomeSidebarVisible(visible);
	}, []);
	const toggleHomeSidebar = useCallback(() => {
		setHomeSidebarVisibility(!isHomeSidebarVisible);
	}, [isHomeSidebarVisible, setHomeSidebarVisibility]);
	// Switching servers rebinds every workspace surface, so the project the
	// person clicked is only reachable once this server's collection has it.
	useEffect(() => {
		const pending = pendingServerActivationRef.current;
		if (pending === null || pending.serverId !== currentServerId) return;
		if (!projects.some((project) => project.id === pending.projectId)) return;
		pendingServerActivationRef.current = null;
		activateProject(pending.projectId);
	}, [activateProject, currentServerId, projects]);
	const ownProjects = (pendingProjectCreation
		? [
				...projects.filter(
					(project) => project.id !== pendingProjectCreation.projectId,
				),
				pendingProjectCreation.tab,
			]
		: projects
	).map((project) => {
		return { ...project, hydrating: false, serverId: currentServerId };
	});
	// The strip is one composition over every attached server: this server's
	// live collection, plus each other connection's projects read from its own
	// workspace projection.
	const activeTabSource = useMemo(
		() =>
			activeConnection === undefined
				? undefined
				: projectTabSourceFor(activeConnection, ownProjects),
		// `ownProjects` is rebuilt every render by design; the identity of what
		// it describes is the project list and the pending creation.
		// eslint-disable-next-line react-hooks/exhaustive-deps
		[activeConnection, projects, pendingProjectCreation],
	);
	const projectTabSources = useConnectionProjectTabs(
		connections,
		activeServerId,
		activeTabSource,
		settings.sidebar,
	);
	const namesServers = shouldNameServers(projectTabSources);
	const activeProjectViewId =
		workspaceSnapshot?.serverId === currentServerId
			? workspaceSnapshot.projects[activeProjectId]?.viewId
			: undefined;
	useEffect(() => {
		onActiveProjectChange?.(
			isHomeSelected || activeProjectViewId === undefined
				? undefined
				: { serverId: currentServerId, projectId: activeProjectId, viewId: activeProjectViewId },
		);
	}, [activeProjectId, activeProjectViewId, currentServerId, isHomeSelected, onActiveProjectChange]);
	// Every per-server surface — Settings, Macros, Recordings, Shell profiles,
	// Extensions — defaults to the server the window is working in.
	useEffect(() => {
		setActiveServerId(currentServerId);
	}, [currentServerId, setActiveServerId]);
	// Creating a project chooses which attached server will own it. The
	// default is the active tab's server; choosing another one goes there
	// first, because a project is created in the workspace of its own server.
	const pendingServerCreationRef = useRef<string | null>(null);
	// Which server to create a project on: a menu joined to the + button.
	const [isProjectServerMenuOpen, setIsProjectServerMenuOpen] = useState(false);
	// The chooser exists only while several servers are named; when it goes,
	// it is closed, so it never reopens by itself when they come back.
	useEffect(() => {
		if (!namesServers) setIsProjectServerMenuOpen(false);
	}, [namesServers]);
	const projectServerMenuButtonRef = useRef<HTMLButtonElement>(null);
	const serverDesktopButtonRef = useRef<HTMLButtonElement>(null);
	const projectServerMenuRef = useRef<HTMLDivElement>(null);
	const projectServerMenuItems = () => [
		...(projectServerMenuRef.current?.querySelectorAll<HTMLElement>(
			'[role="menuitem"]:not(:disabled)',
		) ?? []),
	];
	const createProjectOnServer = useCallback(
		(serverId: string) => {
			setIsProjectServerMenuOpen(false);
			if (serverId === currentServerId) {
				void createServerProjectRef.current();
				return;
			}
			if (byServerId.get(serverId)?.context === undefined) return;
			pendingServerCreationRef.current = serverId;
			setRequestedServerId(serverId);
		},
		[byServerId, currentServerId],
	);
	useEffect(() => {
		if (pendingServerCreationRef.current !== currentServerId) return;
		pendingServerCreationRef.current = null;
		void createServerProjectRef.current();
	}, [currentServerId]);
	// A detached server takes its tabs with it. The window falls back to the
	// connection it always has, rather than showing an empty workspace bound to
	// a server that is gone.
	useEffect(() => {
		if (requestedServerId === undefined) return;
		if (byServerId.has(requestedServerId)) return;
		pendingServerActivationRef.current = null;
		setRequestedServerId(undefined);
	}, [byServerId, requestedServerId]);
	const {
		clearIncomingProjectDrop,
		draggingProjectId,
		handleProjectTabDragEnd,
		handleProjectTabDragMove,
		handleProjectTabDragStart,
		incomingProjectDrop,
		isDraggingTabTornOff,
		popoutProject,
		projectTabBarRef,
	} = useProjectTabTransfer({
		draggingProjectIdRef,
		projectsRef,
		workspaceSnapshotStore: terminalClientContext?.workspaceSnapshotStore,
		workspaceViewId: boundWorkspaceViewId,
	});
	const {
		actionError: remoteActionError,
		approveDevice: approvePairingDevice,
		busyApprovalId: busyPairingApprovalId,
		closePairingModal,
		denyDevice: denyPairingDevice,
		isMenuOpen: isRemoteMenuOpen,
		isPairingModalOpen,
		isToggling: isTogglingRemoteAccess,
		keepDevice: keepRemoteDevice,
		menuRef: remoteMenuRef,
		openPairingQr,
		pairingExpiresAt: selectedPairingExpiresAt,
		pairingOutcome,
		pairingUrl: selectedPairingUrl,
		pendingApproval: pendingPairingApproval,
		revokeDevice: revokeRemoteDevice,
		setIsMenuOpen: setIsRemoteMenuOpen,
		status: remoteStatus,
		toggleExposure: toggleRemoteAccess,
		tone: remoteButtonTone,
		visibleQrCodeDataUrl: visiblePairingQrCodeDataUrl,
	} = useRemoteAccessController(
		remoteAccessClients?.status,
		auxiliaryRouteController.openSettings,
	);
	const [connectionSwitcherEntries, setConnectionSwitcherEntries] = useState<
		ConnectionSwitcherEntry[]
	>([]);
	const [connectionSwitcherError, setConnectionSwitcherError] = useState<
		string | null
	>(null);
	const refreshConnectionSwitcherEntries = useCallback(() => {
		void (async () => {
			try {
				if (window.terminayHost !== undefined) {
					const entries = normalizeConnectionSwitcherEntries(
						await window.terminayHost.getContext(),
					);
					if (entries.length > 0) {
						setConnectionSwitcherEntries(entries);
						return;
					}
				}
			} catch {
				// Fall through to the empty web/unsupported state.
			}
			setConnectionSwitcherEntries([]);
		})();
	}, []);
	useEffect(() => {
		if (!isRemoteMenuOpen) return;
		refreshConnectionSwitcherEntries();
	}, [isRemoteMenuOpen, refreshConnectionSwitcherEntries]);
	const selectConnectionProfile = useCallback(
		(profileId: string) => {
			setConnectionSwitcherError(null);
			const select = (id: string) =>
				window.terminayHost?.requestAction({
					type: 'connection.select',
					profileId: id,
				}) ??
				Promise.reject(
					new Error('Connection switching is unavailable in this host.'),
				);
			void select(profileId)
				.then(() => {
					setIsRemoteMenuOpen(false);
					setConnectionSwitcherError(null);
					refreshConnectionSwitcherEntries();
				})
				.catch((cause: unknown) => {
					setConnectionSwitcherError(describeConnectionHostError(cause));
					setIsRemoteMenuOpen(true);
					refreshConnectionSwitcherEntries();
				});
		},
		[refreshConnectionSwitcherEntries, setIsRemoteMenuOpen],
	);
	const [appUpdateStatus, setAppUpdateStatus] =
		useState<AppUpdateStatus | null>(null);
	const [isAppUpdateDialogOpen, setIsAppUpdateDialogOpen] = useState(false);
	const [isInstallingAppUpdate, setIsInstallingAppUpdate] = useState(false);
	const [appUpdateInstallError, setAppUpdateInstallError] = useState<
		string | null
	>(null);
	const closeAppUpdateDialog = useCallback(() => {
		setIsAppUpdateDialogOpen(false);
		setAppUpdateInstallError(null);
	}, []);
	const activityMenuRef = useRef<HTMLDivElement | null>(null);
	const [isActivityMenuOpen, setIsActivityMenuOpen] = useState(false);
	// One observation of the bar decides compact chrome for every surface that
	// changes at phone width, so a row and the strip under it cannot disagree.
	const isCompactChrome = useCompactChrome(projectTabBarRef);
	const isSoftwareKeyboardVisible = useSoftwareKeyboardVisible();
	const isTouchScreen = useTouchScreen();
	const [compactHeaderHeight, setCompactHeaderHeight] = useState(0);
	useEffect(() => {
		const element = projectTabBarRef.current;
		if (!element) return;
		const measure = () => setCompactHeaderHeight(element.offsetHeight);
		const observer = new ResizeObserver(measure);
		observer.observe(element, { box: 'border-box' });
		measure();
		return () => observer.disconnect();
	}, [projectTabBarRef]);
	// The header that holds the desktop dropdown is not drawn at phone width,
	// so a dropdown left open would come back when the window widens.
	useEffect(() => {
		if (isCompactChrome) setIsServerDesktopOpen(false);
	}, [isCompactChrome]);
	// Only the compact switcher reads the worktree listings through the
	// handles, so only the compact layout re-renders when one is read again.
	const [, noteWorktreeStatusChange] = useReducer(
		(revision: number) => revision + 1,
		0,
	);
	// Each layout keeps its own preference: phones default to hidden, and
	// toggling one layout never changes what the other shows. Optimistic, so
	// the bar changes the moment the command runs rather than after the
	// device-settings round trip; settings changes reconcile it.
	const statusBarPreferenceKey = isCompactChrome
		? 'showStatusBarCompact'
		: 'showStatusBar';
	const [statusBarPreference, setStatusBarPreference] = useState({
		showStatusBar: settings.showStatusBar,
		showStatusBarCompact: settings.showStatusBarCompact,
	});
	useEffect(() => {
		setStatusBarPreference({
			showStatusBar: settings.showStatusBar,
			showStatusBarCompact: settings.showStatusBarCompact,
		});
	}, [settings.showStatusBar, settings.showStatusBarCompact]);
	const isStatusBarVisible = statusBarPreference[statusBarPreferenceKey];
	useEffect(() => {
		publishStatusBarVisibility(isStatusBarVisible);
	}, [isStatusBarVisible]);
	const toggleStatusBar = useCallback(() => {
		const nextSettings = {
			...settingsRef.current,
			[statusBarPreferenceKey]: !settingsRef.current[statusBarPreferenceKey],
		};
		settingsRef.current = nextSettings;
		setStatusBarPreference({
			showStatusBar: nextSettings.showStatusBar,
			showStatusBarCompact: nextSettings.showStatusBarCompact,
		});
		void settingsClient
			.update<typeof nextSettings>(nextSettings as unknown as JsonValue)
			.then((updated) => {
				settingsRef.current = updated;
			})
			.catch(() => {
				// The local presentation already reflects the interaction. A later
				// device-settings update or reload reconciles a failed persistence.
			});
	}, [settingsClient, statusBarPreferenceKey]);
	// Only this machine's own server can be "not exposed"; any other server is
	// one this window already reached remotely.
	const isDesktopLocalServer =
		hasNativeWindowControls &&
		(currentServerId === 'desktop-local' ||
			connectionProfiles.some(
				(profile) =>
					profile.isLocal === true && profile.serverId === currentServerId,
			));
	const remoteIndicator = useMemo(
		() =>
			remoteIndicatorState({
				isDesktopLocal: isDesktopLocalServer,
				isExposed: Boolean(remoteStatus?.isRunning),
				connections: remoteStatus?.connections ?? [],
			}),
		[isDesktopLocalServer, remoteStatus],
	);
	// Every mounted terminal panel in this window registers its buffer reader
	// here. The switcher reads it; nothing leaves the window.
	const sharedTerminalContextReadersRef = useRef<
		Map<string, TerminalContextReader>
	>(new Map());
	const pendingCompactTerminalRef = useRef<{
		projectId: string;
		serverId: string;
	} | null>(null);
	const [isCompactSwitcherOpen, setIsCompactSwitcherOpen] = useState(false);
	// What Home has in front, for the compact title block and the drawer.
	const [homeFrontTab, setHomeFrontTab] = useState<HomeFrontTab>();
	// Bumped when the switcher remembers a launcher, so the next open reads it.
	const [compactLauncherVersion, setCompactLauncherVersion] = useState(0);
	// The switcher's Agents tab is filled by the workspace in front, which is
	// what holds the project's agents; the shell only gives it somewhere to draw.
	const [compactAgentsHost, setCompactAgentsHost] =
		useState<HTMLElement | null>(null);
	const compactBreadcrumbRef = useRef<HTMLButtonElement | null>(null);
	const compactNotificationsRef = useRef<HTMLButtonElement | null>(null);
	const closeCompactNotifications = useCallback(() => {
		setIsActivityMenuOpen(false);
		compactNotificationsRef.current?.focus();
	}, []);
	const openCompactSwitcher = useCallback(() => {
		setIsRemoteMenuOpen(false);
		setIsActivityMenuOpen(false);
		setIsCompactSwitcherOpen(true);
	}, [setIsRemoteMenuOpen]);
	const closeCompactSwitcher = useCallback(() => {
		setIsCompactSwitcherOpen(false);
		compactBreadcrumbRef.current?.focus();
	}, []);
	// Two overlays must never stack: opening either header menu closes this one.
	useEffect(() => {
		if (isRemoteMenuOpen || isActivityMenuOpen) setIsCompactSwitcherOpen(false);
	}, [isActivityMenuOpen, isRemoteMenuOpen]);
	// One compact drawer at a time (ADR-0125): a Home section page's View
	// options sheet closes whenever the switcher, the Command Bar, or a header
	// menu opens. Each opening raises the epoch the pages watch.
	const [compactDrawerEpoch, setCompactDrawerEpoch] = useState(0);
	useEffect(() => {
		if (
			isCompactSwitcherOpen ||
			isViewCommandBarOpen ||
			isActivityMenuOpen ||
			isRemoteMenuOpen
		)
			setCompactDrawerEpoch((epoch) => epoch + 1);
	}, [
		isActivityMenuOpen,
		isCompactSwitcherOpen,
		isRemoteMenuOpen,
		isViewCommandBarOpen,
	]);
	const createInitialTerminalForProject = useCallback(
		async (projectId: string) => {
			const terminalClient = terminalClientContext?.client;
			const workspace = terminalClientContext?.workspaceSnapshotStore;
			if (terminalClient === undefined || workspace === undefined) {
				throw new Error('The selected server workspace is not ready.');
			}
			const { sessionId } = await terminalClient.create({ projectId });
			const snapshot = await workspace.waitForSnapshot((candidate) =>
				hasTerminalPresentation(candidate, sessionId),
			);
			if (snapshot === null) {
				throw new Error('The server did not publish the new project terminal.');
			}
			const startedAt = performance.now();
			await new Promise<void>((resolve, reject) => {
				const waitForCreatedPresentation = () => {
					const terminalPanel = document.querySelector(
						`.project-workspace[data-terminay-project-id="${CSS.escape(projectId)}"] .terminal-panel[data-terminay-terminal-session-id="${CSS.escape(sessionId)}"]`,
					);
					const attachmentError = terminalPanel?.querySelector(
						'.terminal-panel-connection-error',
					);
					if (attachmentError?.textContent) {
						reject(new Error(attachmentError.textContent.trim()));
						return;
					}
					if (
						terminalPanel?.querySelector('.xterm-helper-textarea') &&
						!terminalPanel.querySelector('.terminal-panel-loading')
					) {
						resolve();
						return;
					}
					if (performance.now() - startedAt >= 30_000) {
						reject(new Error('The new project terminal did not become ready.'));
						return;
					}
					window.requestAnimationFrame(waitForCreatedPresentation);
				};
				waitForCreatedPresentation();
			});
			return sessionId;
		},
		[
			terminalClientContext?.client,
			terminalClientContext?.workspaceSnapshotStore,
		],
	);
	// A creation outlives the connection it began on. These let it read the
	// connection that is current when it resumes, and be woken when that changes.
	const creationConnectionRef = useRef({
		context: terminalClientContext,
		phase: activeConnection?.phase,
		version: 0,
	});
	const creationConnectionWaitersRef = useRef(new Set<() => void>());
	const activeConnectionPhase = activeConnection?.phase;
	useEffect(() => {
		creationConnectionRef.current = {
			context: terminalClientContext,
			phase: activeConnectionPhase,
			version: creationConnectionRef.current.version + 1,
		};
		const waiters = [...creationConnectionWaitersRef.current];
		creationConnectionWaitersRef.current.clear();
		for (const wake of waiters) wake();
	}, [terminalClientContext, activeConnectionPhase]);
	const createInitialTerminalForProjectRef = useRef(
		createInitialTerminalForProject,
	);
	createInitialTerminalForProjectRef.current = createInitialTerminalForProject;
	const resynchroniseCreatedProject = useCallback(
		async (projectId: string): Promise<ResynchronisedProject> => {
			for (;;) {
				const { context, phase, version } = creationConnectionRef.current;
				if (phase === 'unreachable' || phase === 'incompatible') return null;
				const store = context?.workspaceSnapshotStore;
				if (store !== undefined && (phase === undefined || phase === 'ready')) {
					try {
						const snapshot = await store.refresh();
						const terminal = Object.values(snapshot.terminalSessions).find(
							(session) => session.projectId === projectId,
						);
						return {
							exists: snapshot.projects[projectId] !== undefined,
							...(terminal === undefined
								? {}
								: { terminalSessionId: terminal.id }),
						};
					} catch (error) {
						if (!isConnectionLoss(error)) throw error;
					}
					// The connection moved on while that was being read.
					if (creationConnectionRef.current.version !== version) continue;
				}
				await new Promise<void>((resolve) => {
					creationConnectionWaitersRef.current.add(resolve);
				});
			}
		},
		[],
	);
	const createServerProjectRef = useRef<() => Promise<void>>(async () => undefined);
	const createServerProject = useCallback(async () => {
		const workspaceStore = terminalClientContext?.workspaceSnapshotStore;
		if (workspaceStore === undefined || boundWorkspaceViewId === null) {
			// Disconnected workspaces retain their existing local-only
			// creation path; authenticated server workspaces never bypass validation.
			addProject();
			return;
		}
		if (projectCreationInFlightRef.current) return;
		if (pendingProjectCreation !== null) {
			if (pendingProjectCreation.tab.creationStatus !== 'failed') return;
			// Starting again replaces the failed attempt, along with any
			// project it got as far as creating.
			if (pendingProjectCreation.projectId !== undefined) {
				closeProject(pendingProjectCreation.projectId, {
					skipConfirmation: true,
					keepWindow: true,
				});
			}
			setFailedCreationSelectedOver(null);
		}
		projectCreationInFlightRef.current = true;
		const initialActiveProjectId = activeProjectIdRef.current;
		heldActiveProjectIdRef.current = initialActiveProjectId;
		const projectNumber =
			Object.keys(workspaceStore.snapshot?.projects ?? {}).length + 1;
		const pendingId = `pending-project-${Date.now().toString(36)}`;
		const projectId = `project-${Date.now().toString(36)}-${projectNumber}`;
		const presentation = createProjectTab(
			projectNumber,
			'',
			projectsRef.current.map((project) => project.color),
			settings.sidebar,
			currentServerId,
			Math.random,
		);
		const pendingTab: ProjectTab = {
			...presentation,
			creationStatus: 'loading',
			id: pendingId,
			title: `Project ${projectNumber}`,
		};
		const pending: PendingProjectCreation = {
			initialActiveProjectId,
			tab: pendingTab,
		};
		setPendingProjectCreation(pending);
		try {
			const currentStore = () => {
				const store =
					creationConnectionRef.current.context?.workspaceSnapshotStore;
				if (store === undefined)
					throw new Error('The selected server workspace is not ready.');
				return store;
			};
			// A connection lost underneath either step is not a failure: the
			// tab keeps loading and the creation resumes once the workspace
			// has resynchronised, from what the server says it already has.
			const sessionId = await createProjectAcrossReconnects({
				// No root, whatever else is open: the server holds the project
				// awaiting a start choice, or, for a server without one, puts it
				// in its own default folder.
				create: () =>
					currentStore().createProject(
						newProjectCreateRequest({
							projectId,
							viewId: boundWorkspaceViewId,
							color: presentation.color,
							icon: presentation.emoji,
						}),
					),
				// A server that negotiated start choices holds the project
				// awaiting one: it is ready as soon as it is committed, and its
				// chooser, not this creation, launches its first terminal.
				awaitsStartChoice: async () => {
					const snapshot = await currentStore().waitForSnapshot(
						(candidate) => candidate.projects[projectId] !== undefined,
						{ timeoutMs: 10_000 },
					);
					return projectAwaitsStartChoice(
						snapshot ?? currentStore().snapshot,
						projectId,
					);
				},
				launchTerminal: () =>
					createInitialTerminalForProjectRef.current(projectId),
				resynchronise: () => resynchroniseCreatedProject(projectId),
				onProjectCreated: () =>
					setPendingProjectCreation({ ...pending, projectId }),
			});
			await currentStore()
				.refresh()
				.catch((error: unknown) => {
					// A reconnect resynchronises the workspace on its own.
					if (!isConnectionLoss(error)) throw error;
				});
			const desiredProjectId = heldActiveProjectIdRef.current;
			heldActiveProjectIdRef.current = null;
			projectCreationInFlightRef.current = false;
			setPendingProjectCreation(null);
			if (desiredProjectId === initialActiveProjectId) {
				// Show the project just created, including when it was created
				// from Home.
				activateProject(projectId);
				// A project awaiting its start choice focuses its chooser's
				// first start when it is shown.
				if (sessionId !== null)
					window.requestAnimationFrame(() =>
						scheduleCreatedTerminalFocus(sessionId),
					);
			} else if (desiredProjectId !== null) {
				activateProject(desiredProjectId);
			}
		} catch (error) {
			heldActiveProjectIdRef.current = null;
			projectCreationInFlightRef.current = false;
			setPendingProjectCreation((current) => ({
				...(current ?? pending),
				tab: {
					...(current?.tab ?? pendingTab),
					creationError:
						error instanceof Error ? error.message : String(error),
					creationStatus: 'failed',
				},
			}));
			// A failure is shown where the person will see it: its own tab.
			setFailedCreationSelectedOver(activeProjectIdRef.current);
			// Leaves Home, if that is where the creation was started from.
			activateProject(activeProjectIdRef.current);
		}
	}, [
		activateProject,
		activeProjectIdRef,
		addProject,
		boundWorkspaceViewId,
		closeProject,
		currentServerId,
		pendingProjectCreation,
		resynchroniseCreatedProject,
		projectsRef,
		settings.sidebar,
		setActiveProjectId,
		terminalClientContext?.workspaceSnapshotStore,
	]);
	createServerProjectRef.current = createServerProject;
	// The client that made a project's start choice launches its first
	// terminal, through the same path a new project's first terminal takes,
	// and puts the person in it.
	const [projectStartError, setProjectStartError] = useState<string | null>(
		null,
	);
	const launchStartedProjectTerminal = useCallback((projectId: string) => {
		setProjectStartError(null);
		void (async () => {
			const store =
				creationConnectionRef.current.context?.workspaceSnapshotStore;
			await store?.waitForSnapshot(
				(snapshot) => !projectAwaitsStartChoice(snapshot, projectId),
			);
			const sessionId =
				await createInitialTerminalForProjectRef.current(projectId);
			window.requestAnimationFrame(() =>
				scheduleCreatedTerminalFocus(sessionId),
			);
		})().catch((error: unknown) => {
			setProjectStartError(
				`The project started, but its terminal did not: ${
					error instanceof Error ? error.message : String(error)
				}`,
			);
		});
	}, []);
	// A recent folder another project here already has opens that project.
	// The one awaiting its start has no terminal, so it closes with no warning.
	const shownProjectIds = useMemo(
		() => projects.map((project) => project.id),
		[projects],
	);
	const reuseOpenProject = useCallback(
		(existingProjectId: string, projectId: string) => {
			activateProject(existingProjectId);
			closeProject(projectId, { skipConfirmation: true });
		},
		[activateProject, closeProject],
	);
	// Each folder's workspace publishes its own panels. The dashboard, the
	// switcher, and the badges read a project as one list, so the folders'
	// inventories are merged per project, in folder order, below.
	// Kept per server: the workspace tree remounts when the window changes
	// server, and until the new server's folders publish, nothing of the
	// previous server's inventory may be read as this one's, since project and
	// session ids are per server and can coincide.
	const [inventoryByServer, setInventoryByServer] = useState<
		Readonly<Record<string, FolderInventories>>
	>({});
	const inventoryByFolder = inventoryByServer[currentServerId] ?? NO_FOLDER_INVENTORIES;
	// A projection is a new object every revision; the folder order within it
	// rarely changes. Keying on the order keeps the merged inventory, and
	// everything derived from it, from being rebuilt for an unrelated change.
	const folderOrderKey = JSON.stringify(
		projects.map((project) => {
			const projected = workspaceSnapshot?.projects[project.id];
			return [
				project.id,
				projected?.folderIds ?? null,
				projected === undefined
					? null
					: (generalFolderIdOf(projected, workspaceSnapshot?.folders ?? {}) ??
						null),
			];
		}),
	);
	const mergedInventoriesRef = useRef<
		Record<string, WorkspaceInventoryEntry[]>
	>({});
	const inventoryByProject = useMemo(() => {
		const folderOrder = new Map(
			(
				JSON.parse(folderOrderKey) as [
					string,
					string[] | null,
					string | null,
				][]
			).map(([projectId, folderIds, generalId]) => [
				projectId,
				{ folderIds, generalId },
			]),
		);
		const merged = mergeProjectInventories(
			inventoryByFolder,
			(projectId) => folderOrder.get(projectId)?.folderIds ?? undefined,
			rememberedFolderId,
			(projectId) => folderOrder.get(projectId)?.generalId ?? undefined,
		);
		// One folder publishing merges every project again. A project whose
		// list comes out the same keeps the list it had, so only the project
		// that published is handed a new one.
		const held = mergedInventoriesRef.current;
		let same = Object.keys(held).length === Object.keys(merged).length;
		for (const [projectId, entries] of Object.entries(merged)) {
			const before = held[projectId];
			if (before !== undefined && sameJsonValue(before, entries))
				merged[projectId] = before;
			else same = false;
		}
		mergedInventoriesRef.current = same ? held : merged;
		return mergedInventoriesRef.current;
		// `selectedFolders` is what `rememberedFolderId` reads.
	}, [folderOrderKey, inventoryByFolder, rememberedFolderId, selectedFolders]);
	const [agentStatusSnapshot, setAgentStatusSnapshot] =
		useState<AgentStatusSnapshot>(EMPTY_AGENT_STATUS_SNAPSHOT);

	useEffect(() => {
		let disposed = false;
		const acceptSnapshot = (snapshot: AgentStatusSnapshot) => {
			if (!disposed) setAgentStatusSnapshot(snapshot);
		};
		const agentStatusClient = terminalClientContext?.agentStatusClient;
		if (agentStatusClient === undefined) {
			setAgentStatusSnapshot(EMPTY_AGENT_STATUS_SNAPSHOT);
			return () => {
				disposed = true;
			};
		}
		const unsubscribe = subscribeServerAgentSnapshots(
			agentStatusClient,
			acceptSnapshot,
		);
		void agentStatusClient.refresh().then(
			() =>
				acceptSnapshot(adaptServerAgentSnapshot(agentStatusClient.snapshot)),
			() => {},
		);
		return () => {
			disposed = true;
			unsubscribe();
		};
	}, [terminalClientContext?.agentStatusClient]);

	useEffect(() => {
		const store = terminalClientContext?.workspaceSnapshotStore;
		if (store === undefined) return;
		const serverOwnsWorkspaceRecording =
			terminalClientContext?.serverCapabilities?.includes(
				FEATURE_CAPABILITIES.workspaceAutoRecording,
			) === true;

		// A published projection decides only *that* a pass is due. What the pass
		// sees is read here, when it runs. A pass that replayed the projection it
		// was scheduled with would remove panels this client has since adopted
		// from a newer one — and removing a canonical panel closes the terminal
		// session behind it, so a stale pass would destroy live shells.
		const runPass = () => {
			recordBootstrapDiagnostic('app.workspace.reconcile-frame');
			const snapshot = store.snapshot;
			if (snapshot === null) return 0;
			let pendingPresentations = 0;
			// The terminal this device had in front of a folder that is now gone,
			// by session. It is read before anything below lets go of a panel.
			const followed = new Map<string, string>();
			for (const projectId of Object.keys(snapshot.projects)) {
				if (isReservedWorkspaceProject(snapshot.projects[projectId])) continue;
				const follow = terminalToFollowOutOfDeletedFolder({
					projectId,
					project: snapshot.projects[projectId],
					folders: snapshot.folders,
					panels: snapshot.panels,
					rememberedFolderId: rememberedFolderId(projectId),
					// Only what this window saw: storage remembers what Dockview
					// last showed, which after a reload may long predate the
					// deletion, and a file tab in front is not in it at all.
					frontOf: (key) => folderFronts.front(key),
				});
				if (follow !== undefined) followed.set(follow.sessionId, follow.folderId);
			}
			// Once the terminal is shown where it was moved to, its folder is the
			// one this device shows and the terminal is in front. It takes the
			// keys only from the project on screen, and only when no other input
			// has them; in a project behind, it is only brought forward.
			const followInto = (
				workspace: ProjectWorkspaceHandle,
				projectId: string,
				panel: ServerWorkspacePanel,
				sessionId: string,
			) => {
				if (followed.get(sessionId) !== panel.folderId) return;
				followed.delete(sessionId);
				selectFolder(projectId, panel.folderId);
				if (
					!isHomeSelectedRef.current &&
					activeProjectIdRef.current === projectId &&
					keysAreFree(
						document.activeElement === document.body
							? null
							: document.activeElement,
					)
				) {
					workspace.activateTerminal(panel.id, sessionId, { keepError: true });
					return;
				}
				// A terminal brought to the front focuses itself a frame later, and
				// again when its folder's workspace comes on screen. Here it must
				// not: the keys stay where they are.
				holdTerminalFocus(sessionId);
				workspace.activatePanel(panel.id);
			};
			const panelBySessionId = new Map(
				Object.values(snapshot.panels).flatMap((panel) =>
					panel.type === 'terminal' && panel.sessionId !== undefined
						? [[panel.sessionId, panel] as const]
						: [],
				),
			);
			const placeInFolder = (sessionId: string): number => {
				const panel = panelBySessionId.get(sessionId);
				if (panel === undefined) return 0;
				return (
					snapshot.folders[panel.folderId]?.panelIds.indexOf(panel.id) ?? 0
				);
			};
			// Each tab is added after the ones before it, so terminals are adopted
			// in their folder's panel order rather than the order they were created.
			for (const session of Object.values(snapshot.terminalSessions).sort(
				(a, b) => placeInFolder(a.id) - placeInFolder(b.id),
			)) {
				// The automation space's terminals are the Automations section's to
				// render; no project workspace will ever present them.
				if (isReservedWorkspaceProject(snapshot.projects[session.projectId]))
					continue;
				const panel = panelBySessionId.get(session.id);
				if (panel === undefined) {
					pendingPresentations += 1;
					continue;
				}
				// A terminal is presented by the workspace of the folder the server
				// places it in. A folder that has just gained its first panel has
				// no workspace until the next render; a pass follows once it is
				// ready.
				const workspace = workspaceRefs.current.get(
					session.projectId,
					panel.folderId,
				);
				if (workspace === undefined || !workspace.isReady()) {
					pendingPresentations += 1;
					continue;
				}
				if (workspace.ownsControlSession(session.id)) {
					followInto(workspace, session.projectId, panel, session.id);
					continue;
				}
				// Another project, or another folder of this one, still presents a
				// terminal the server has moved. Hand the same presentation over,
				// so the terminal is shown once and keeps what is local to its tab.
				const pendingMove = pendingTerminalMovesRef.current.get(session.id);
				const requestedHere =
					pendingMove !== undefined &&
					pendingMove.projectId === session.projectId &&
					(pendingMove.folderId === undefined ||
						pendingMove.folderId === panel.folderId);
				pendingTerminalMovesRef.current.delete(session.id);
				let relocated: MovedTerminalTab | null = null;
				for (const presenter of workspaceRefs.current.all()) {
					if (presenter === workspace) continue;
					const presentedPanelId = presenter.terminalPanelForSession(
						session.id,
					);
					if (presentedPanelId === undefined) continue;
					relocated = presenter.exportTerminalForMove(presentedPanelId, {
						handOver: !requestedHere,
					});
					break;
				}
				// Only the device that asked for the move follows the terminal: to
				// its project, and to the folder it is now in.
				if (requestedHere) {
					selectFolder(session.projectId, panel.folderId);
					activateProjectRef.current(session.projectId);
				}
				const accepted =
					relocated === null
						? workspace.acceptServerTerminal(
								panel,
								session.id,
								session.status,
							)
						: workspace.acceptMovedTerminal(
								{
									...relocated,
									...(serverOwnsWorkspaceRecording || panel.recording !== undefined
										? terminalRecordingParameters(panel)
										: {}),
									panelId: panel.id,
									serverProjectId: session.projectId,
									terminalSessionStatus: session.status,
									title: panel.title ?? relocated.title,
								},
								{ activate: requestedHere },
							);
				if (!accepted) {
					pendingPresentations += 1;
				} else {
					followInto(workspace, session.projectId, panel, session.id);
				}
			}
			const canonicalTerminalPanels = Object.values(snapshot.panels).filter(
				(panel) => panel.type === 'terminal',
			);
			// Desktop moves and popouts can present a live server panel in another
			// local workspace without changing its canonical project ownership.
			// Reconcile against global panel existence so those presentations survive;
			// a real close removes the canonical panel from this complete list.
			// A panel that has changed folder is let go by its old workspace only
			// once the new folder's workspace exists to show it.
			const canHandOver = (panel: ServerWorkspacePanel) =>
				workspaceRefs.current.get(panel.projectId, panel.folderId)?.isReady() ===
				true;
			for (const workspace of workspaceRefs.current.all()) {
				workspace.reconcileServerPanels(canonicalTerminalPanels, canHandOver);
			}
			return pendingPresentations;
		};
		const passes = createPresentationPasses({
			run: runPass,
			requestFrame: (callback) => window.requestAnimationFrame(callback),
			cancelFrame: (handle) => window.cancelAnimationFrame(handle),
			setTimer: (callback, delayMs) => window.setTimeout(callback, delayMs),
			clearTimer: (handle) => window.clearTimeout(handle),
			now: () => performance.now(),
		});
		presentationPassesRef.current = passes;
		const reconcile = (snapshot: NonNullable<typeof store.snapshot>) => {
			recordBootstrapDiagnostic(
				'app.workspace.reconcile',
				Object.keys(snapshot.terminalSessions).length,
			);
			passes.projectionChanged(snapshot.revision);
			recordBootstrapDiagnostic('app.workspace.reconcile.end');
		};
		const unsubscribe = store.subscribe(reconcile);
		return () => {
			unsubscribe();
			passes.dispose();
			if (presentationPassesRef.current === passes)
				presentationPassesRef.current = null;
		};
	}, [
		rememberedFolderId,
		selectFolder,
		terminalClientContext?.serverCapabilities,
		terminalClientContext?.workspaceSnapshotStore,
	]);

	useEffect(() => {
		const store = terminalClientContext?.workspaceSnapshotStore;
		if (store === undefined) return;
		return store.subscribeStatus((status) => {
			if (status.state === 'current') {
				setWorkspaceSynchronizationError(null);
				return;
			}
			setWorkspaceSynchronizationError(
				status.state === 'stale'
					? 'Workspace synchronization is stale while Terminay securely resynchronizes it.'
					: 'Workspace synchronization failed. The last confirmed workspace remains visible; reconnect to retry.',
			);
		});
	}, [terminalClientContext?.workspaceSnapshotStore]);

	const onReorder = (newOrder: ProjectTab[]) => {
		projectsRef.current = newOrder;
		setProjects(newOrder);
	};
	const persistMovedProject = useCallback(
		(movedId: string) => {
			const store = terminalClientContext?.workspaceSnapshotStore;
			if (store === undefined || boundWorkspaceViewId === null) return;
			const index = projectsRef.current.findIndex(
				(project) => project.id === movedId,
			);
			if (index < 0) return;
			const snapshot = store.snapshot;
			if (snapshot === null) return;
			const reorder = projectReorderInOwnView(
				snapshot,
				projectsRef.current.map((project) => project.id),
				movedId,
			);
			if (reorder === null) return;
			void store.moveProject({ ...reorder, projectId: movedId });
		},
		[
			boundWorkspaceViewId,
			projectsRef,
			terminalClientContext?.workspaceSnapshotStore,
		],
	);

	const workspaceSnapshotStoreRef = useRef(
		terminalClientContext?.workspaceSnapshotStore,
	);
	workspaceSnapshotStoreRef.current =
		terminalClientContext?.workspaceSnapshotStore;
	const inventoryByProjectRef = useRef(inventoryByProject);
	inventoryByProjectRef.current = inventoryByProject;
	const inventoryByFolderRef = useRef(inventoryByFolder);
	inventoryByFolderRef.current = inventoryByFolder;
	const closeProjectWithNoPanels = useCallback(
		(projectId: string) => {
			const snapshot = workspaceSnapshotStoreRef.current?.snapshot;
			if (
				projectHoldsNoPanels(
					snapshot?.projects[projectId],
					snapshot?.folders ?? NO_WORKSPACE_FOLDERS,
					inventoryByFolderRef.current,
					projectId,
				)
			)
				closeProject(projectId);
		},
		[closeProject],
	);
	/**
	 * The workspace that answers a project-level command, such as the
	 * new-terminal shortcut: the one for the folder this device has selected.
	 */
	const commandWorkspace = useCallback(
		(projectId: string): ProjectWorkspaceHandle | undefined => {
			const snapshot = workspaceSnapshotStoreRef.current?.snapshot;
			return workspaceRefs.current.get(
				projectId,
				commandFolderId(
					snapshot?.projects[projectId],
					snapshot?.folders ?? NO_WORKSPACE_FOLDERS,
					rememberedFolderId(projectId),
				),
			);
		},
		[rememberedFolderId],
	);
	/**
	 * The folder that holds a panel. The projection knows every terminal; a
	 * file or folder opened on this device is known only to the inventory.
	 */
	const folderIdOfPanel = useCallback(
		(projectId: string, panelId: string): string | undefined => {
			const panel = workspaceSnapshotStoreRef.current?.snapshot?.panels[panelId];
			return panel?.projectId === projectId
				? panel.folderId
				: folderIdOfInventoryPanel(
						inventoryByProjectRef.current[projectId],
						panelId,
					);
		},
		[],
	);
	/** The workspace presenting a panel: its folder's, whichever is selected. */
	const workspaceOfPanel = useCallback(
		(projectId: string, panelId: string): ProjectWorkspaceHandle | undefined =>
			workspaceRefs.current.get(projectId, folderIdOfPanel(projectId, panelId)) ??
			workspaceRefs.current
				.ofProject(projectId)
				.find(
					(workspace) => workspace.terminalSessionForPanel(panelId) !== undefined,
				),
		[folderIdOfPanel],
	);
	/**
	 * Bring a panel to the front from anywhere: select its folder, show its
	 * project, then activate it. Every route that activates a panel from
	 * outside its folder goes through here, so none can focus a panel behind
	 * the folder on screen.
	 */
	const activatePanelInProject = useCallback(
		(
			projectId: string,
			panelId: string,
			knownFolderId?: string,
			stillAvailable?: () => boolean,
		) => {
			if (stillAvailable?.() === false) return;
			const folderId = knownFolderId ?? folderIdOfPanel(projectId, panelId);
			if (folderId !== undefined) selectFolder(projectId, folderId);
			activateProjectRef.current(projectId);
			window.requestAnimationFrame(() => {
				if (stillAvailable?.() === false) return;
				const workspace =
					workspaceRefs.current.get(projectId, folderId) ??
					workspaceOfPanel(projectId, panelId);
				if (workspace === undefined) return;
				const sessionId = workspace.terminalSessionForPanel(panelId);
				if (sessionId === undefined) workspace.activatePanel(panelId);
				else workspace.activateTerminal(panelId, sessionId);
			});
		},
		[folderIdOfPanel, selectFolder, workspaceOfPanel],
	);
	/**
	 * Ask about the unsaved files of a project, or of those of its panels named,
	 * across all of its folders. With none named the project itself is closing,
	 * so pending autosaves then go to disk; Cancel writes nothing.
	 */
	settleUnsavedRef.current = async (projectId, panelIds) => {
		const folders = workspaceRefs.current.ofProject(projectId);
		const show = (panelId: string) =>
			activatePanelInProject(projectId, panelId);
		const files = folders
			.flatMap((workspace) => workspace.unsavedFiles())
			.filter((file) => panelIds?.includes(file.panelId) ?? true)
			.map((file) => ({ ...file, show: () => show(file.panelId) }));
		if (!(await settleUnsavedFiles(files))) return false;
		if (panelIds !== undefined) return true;
		for (const workspace of folders) {
			const failed = await workspace.flushAutosaves();
			if (failed !== undefined) {
				show(failed);
				return false;
			}
		}
		return true;
	};
	const activateFolderPanel = useCallback(
		(projectId: string, folderId: string, panelId: string) =>
			activatePanelInProject(projectId, panelId, folderId),
		[activatePanelInProject],
	);
	const focusProjectTerminal = useCallback(
		(projectId: string) => commandWorkspace(projectId)?.focusActiveTerminal(),
		[commandWorkspace],
	);
	const reportProjectSaveError = useCallback(
		(projectId: string, message: string) =>
			commandWorkspace(projectId)?.reportError(message),
		[commandWorkspace],
	);
	const openEditProjectWindow = useProjectEditor({
		applicationClient: terminalClientContext?.applicationClient,
		auxiliaryRoutes: auxiliaryRouteController,
		focusProject: focusProjectTerminal,
		homePath,
		onSaveError: reportProjectSaveError,
		projects,
		updateProject,
		workspaceSnapshotStore: terminalClientContext?.workspaceSnapshotStore,
	});
	const moveTerminalToProject = useCallback(
		(sourceProjectId: string, panelId: string, targetProjectId: string) => {
			if (sourceProjectId === targetProjectId) {
				return;
			}

			// The target shows the terminal in its General folder, whose workspace
			// exists once it holds a panel; the project only has to be here.
			const sourceWorkspace = workspaceOfPanel(sourceProjectId, panelId);
			if (
				!sourceWorkspace ||
				!projectsRef.current.some((project) => project.id === targetProjectId)
			) {
				return;
			}

			const store = terminalClientContext?.workspaceSnapshotStore;
			const sessionId = sourceWorkspace.terminalSessionForPanel(panelId);
			const canonicalPanel =
				sessionId === undefined
					? undefined
					: Object.values(store?.snapshot?.panels ?? {}).find(
							(candidate) => candidate.sessionId === sessionId,
						);
			if (
				store === undefined ||
				sessionId === undefined ||
				canonicalPanel === undefined
			) {
				return;
			}

			// The server moves the terminal. Nothing changes here until it has:
			// reconciliation relocates the tab once the move is the confirmed
			// projection, and a refused move leaves the tab exactly where it is.
			const pendingMove = { projectId: targetProjectId };
			pendingTerminalMovesRef.current.set(sessionId, pendingMove);
			void store
				.movePanel({ panelId: canonicalPanel.id, targetProjectId })
				.catch((error: unknown) => {
					if (pendingTerminalMovesRef.current.get(sessionId) === pendingMove)
						pendingTerminalMovesRef.current.delete(sessionId);
					(commandWorkspace(sourceProjectId) ?? sourceWorkspace).reportError(
						error instanceof Error
							? error.message
							: 'Unable to move this terminal to that project.',
					);
				});
		},
		[
			commandWorkspace,
			projectsRef,
			terminalClientContext?.workspaceSnapshotStore,
			workspaceOfPanel,
		],
	);
	/**
	 * Move a terminal to another folder of its own project.
	 *
	 * As with a move between projects, the server makes the move and nothing
	 * changes here until it has. Unlike one, nothing about the terminal changes
	 * but where it is shown: its session, scrollback, and process are untouched.
	 */
	const moveTerminalToFolder = useCallback(
		(projectId: string, panelId: string, targetFolderId: string) => {
			const sourceWorkspace = workspaceOfPanel(projectId, panelId);
			const store = terminalClientContext?.workspaceSnapshotStore;
			const sessionId = sourceWorkspace?.terminalSessionForPanel(panelId);
			const canonicalPanel =
				sessionId === undefined || store?.snapshot == null
					? undefined
					: folderOfSession(store.snapshot.panels, sessionId);
			if (
				sourceWorkspace === undefined ||
				store === undefined ||
				sessionId === undefined ||
				canonicalPanel === undefined ||
				canonicalPanel.projectId !== projectId ||
				canonicalPanel.folderId === targetFolderId
			) {
				return;
			}
			const pendingMove = { projectId, folderId: targetFolderId };
			pendingTerminalMovesRef.current.set(sessionId, pendingMove);
			void store
				.movePanelToFolder({
					panelId: canonicalPanel.id,
					folderId: targetFolderId,
				})
				.catch((error: unknown) => {
					if (pendingTerminalMovesRef.current.get(sessionId) === pendingMove)
						pendingTerminalMovesRef.current.delete(sessionId);
					// Refused: the terminal stays where it is, and the folder on screen
					// says why.
					(commandWorkspace(projectId) ?? sourceWorkspace).reportError(
						error instanceof Error
							? error.message
							: 'Unable to move this terminal to that folder.',
					);
				});
		},
		[
			commandWorkspace,
			terminalClientContext?.workspaceSnapshotStore,
			workspaceOfPanel,
		],
	);
	/**
	 * The terminal being dragged toward the project bar or a folder, if any:
	 * a panel tab, or a row of the Folders tree.
	 *
	 * A drop on a project tab or a folder row only names the target. The move itself waits for
	 * the drag to end: moving the terminal removes the very tab being dragged,
	 * and a drag whose source has left the document never reports its end to
	 * the window, which would strand Dockview's drag bookkeeping.
	 */
	const [terminalTabDrag, setTerminalTabDrag] = useState<{
		panelId: string;
		sourceProjectId: string;
	} | null>(null);
	const terminalTabDragRef = useRef<typeof terminalTabDrag>(null);
	const terminalDropTargetProjectIdRef = useRef<string | null>(null);
	const terminalDropTargetFolderIdRef = useRef<string | null>(null);
	const reportTerminalTabDrag = useCallback(
		(sourceProjectId: string, drag: TerminalTabDrag | null) => {
			if (drag !== null) {
				const started = { panelId: drag.panelId, sourceProjectId };
				terminalDropTargetProjectIdRef.current = null;
				terminalDropTargetFolderIdRef.current = null;
				terminalTabDragRef.current = started;
				setTerminalTabDrag(started);
				return;
			}
			const ended = terminalTabDragRef.current;
			const targetProjectId = terminalDropTargetProjectIdRef.current;
			const targetFolderId = terminalDropTargetFolderIdRef.current;
			terminalTabDragRef.current = null;
			terminalDropTargetProjectIdRef.current = null;
			terminalDropTargetFolderIdRef.current = null;
			setTerminalTabDrag(null);
			if (ended === null) return;
			if (targetProjectId !== null) {
				moveTerminalToProject(
					ended.sourceProjectId,
					ended.panelId,
					targetProjectId,
				);
			} else if (targetFolderId !== null) {
				moveTerminalToFolder(
					ended.sourceProjectId,
					ended.panelId,
					targetFolderId,
				);
			}
		},
		[moveTerminalToFolder, moveTerminalToProject],
	);
	/** A folder takes a terminal only from its own project. Like a project tab,
	 * it names the target and leaves the move to the end of the drag. */
	const dropTerminalOnFolder = useCallback(
		(projectId: string, folderId: string) => {
			if (terminalTabDragRef.current?.sourceProjectId !== projectId) return;
			terminalDropTargetProjectIdRef.current = null;
			terminalDropTargetFolderIdRef.current = folderId;
			setTerminalTabDrag(null);
		},
		[],
	);

	const toggleActiveProjectExplorer = useCallback(() => {
		// On Home the toggle is Home's own; the project kept as command target
		// behind Home keeps its sidebar exactly as it was.
		if (isHomeSelected) {
			// A compact Home has no sidebar, so there is nothing to toggle.
			if (!isCompactChrome) toggleHomeSidebar();
			return;
		}
		const project = projectsRef.current.find(
			(candidate) => candidate.id === activeProjectId,
		);
		if (project === undefined) return;
		updateProject(project.id, {
			isFileExplorerOpen: !project.isFileExplorerOpen,
		});
	}, [
		activeProjectId,
		isCompactChrome,
		isHomeSelected,
		projectsRef,
		toggleHomeSidebar,
		updateProject,
	]);

	const toggleActiveProjectFolders = () => {
		const project = projectsRef.current.find(
			(candidate) => candidate.id === activeProjectId,
		);
		if (project === undefined) return;
		setFoldersTreeOpen(project.id, !isFoldersTreeOpenFor(project.id));
	};
	/**
	 * Answer a folder's offer to take the terminal that created its worktree.
	 * Accepting is a move this device asked for, so it follows the terminal to
	 * its folder once the server has made the move, as with any other.
	 */
	const answerFolderOffer = useCallback(
		(projectId: string, folderId: string, answer: 'accept' | 'decline') => {
			const store = terminalClientContext?.workspaceSnapshotStore;
			if (store === undefined) return;
			const offeredPanelId =
				store.snapshot?.folders[folderId]?.captureOffer?.panelId;
			const sessionId =
				offeredPanelId === undefined
					? undefined
					: store.snapshot?.panels[offeredPanelId]?.sessionId;
			const pendingMove = { projectId, folderId };
			if (answer === 'accept' && sessionId !== undefined)
				pendingTerminalMovesRef.current.set(sessionId, pendingMove);
			void store
				.answerFolderOffer(folderId, answer)
				.catch((error: unknown) => {
					if (
						sessionId !== undefined &&
						pendingTerminalMovesRef.current.get(sessionId) === pendingMove
					)
						pendingTerminalMovesRef.current.delete(sessionId);
					commandWorkspace(projectId)?.reportError(
						error instanceof Error
							? error.message
							: 'Unable to answer that offer.',
					);
				});
		},
		[commandWorkspace, terminalClientContext?.workspaceSnapshotStore],
	);
	/**
	 * Bring a folder forward and act on its workspace once it is ready.
	 *
	 * A folder's own workspace creates its terminals, naming the folder by id,
	 * and a folder with no panels has no workspace until it is the one selected.
	 */
	const runInFolderWorkspace = useCallback(
		(
			projectId: string,
			folderId: string,
			act: (workspace: ProjectWorkspaceHandle) => void,
		) => {
			selectFolder(projectId, folderId);
			activateProjectRef.current(projectId);
			const startedAt = performance.now();
			const dispatch = () => {
				const workspace = workspaceRefs.current.get(projectId, folderId);
				if (workspace?.isReady() === true) {
					act(workspace);
					return;
				}
				if (performance.now() - startedAt >= 2_000) {
					commandWorkspace(projectId)?.reportError(
						'That folder is not ready for a new terminal.',
					);
					return;
				}
				window.requestAnimationFrame(dispatch);
			};
			dispatch();
		},
		[commandWorkspace, selectFolder],
	);
	/** Create a terminal in a folder, starting in that folder's root. */
	const openShellInFolder = useCallback(
		(projectId: string, folderId: string) =>
			runInFolderWorkspace(projectId, folderId, (workspace) => {
				void workspace.openShellAtFolderRoot();
			}),
		[runInFolderWorkspace],
	);
	/** New terminal, in a folder chosen from the tree instead of the one on
	 * screen: the folder comes forward and its own new-terminal command runs. */
	const newTerminalInFolder = useCallback(
		(projectId: string, folderId: string) =>
			runInFolderWorkspace(projectId, folderId, (workspace) => {
				void workspace.executeCommand('new-terminal');
			}),
		[runInFolderWorkspace],
	);
	/** As New terminal in a folder, starting a launcher's program in it. */
	const launchTerminalInFolder = useCallback(
		(projectId: string, folderId: string, launcherId: string) =>
			runInFolderWorkspace(projectId, folderId, (workspace) => {
				void workspace.launchTerminal(launcherId);
			}),
		[runInFolderWorkspace],
	);
	/** Close a panel through its own workspace, as closing its tab does. */
	const closeFolderPanel = useCallback(
		async (
			projectId: string,
			folderId: string,
			panelId: string,
			options?: { confirmed?: boolean; discardUnsaved?: boolean },
		) => {
			const workspace =
				workspaceRefs.current.get(projectId, folderId) ??
				workspaceOfPanel(projectId, panelId);
			if (workspace === undefined)
				throw new Error('That panel is not open on this device.');
			await workspace.requestClosePanel(panelId, options);
		},
		[workspaceOfPanel],
	);
	// The panel in front of this window, and the one it replaced: a capture
	// can be heard of just after the terminal has left the folder on screen.
	const frontPanelHistoryRef = useRef<FrontPanelHistory>({});
	useEffect(() => {
		const panelId =
			isHomeSelected || !activeProjectId
				? undefined
				: activePanelIdFromInventory(
						inventoryByProject[activeProjectId] ?? NO_INVENTORY,
					);
		frontPanelHistoryRef.current = recordFrontPanel(
			frontPanelHistoryRef.current,
			panelId === undefined || !activeProjectId
				? undefined
				: { projectId: activeProjectId, panelId },
			performance.now(),
		);
	}, [activeProjectId, inventoryByProject, isHomeSelected]);
	const handleTerminalCaptured = useCallback(
		(capture: FolderTerminalCapture) => {
			if (
				!projectsRef.current.some((project) => project.id === capture.projectId)
			)
				return;
			// The device that was looking at the terminal goes on looking at it.
			// On every other device the tree alone shows that it moved.
			if (
				!wasLookingAt(frontPanelHistoryRef.current, capture, performance.now())
			)
				return;
			const sessionId =
				workspaceSnapshotStoreRef.current?.snapshot?.panels[capture.panelId]
					?.sessionId;
			const hasArrived =
				sessionId !== undefined &&
				workspaceRefs.current
					.get(capture.projectId, capture.folderId)
					?.terminalPanelForSession(sessionId) !== undefined;
			if (hasArrived) {
				activatePanelInProject(
					capture.projectId,
					capture.panelId,
					capture.folderId,
				);
				return;
			}
			// The move is not on screen yet. Following it is what reconciliation
			// already does for a move this device is waiting on: it brings the
			// folder forward and hands the tab over focused.
			if (sessionId !== undefined)
				pendingTerminalMovesRef.current.set(sessionId, {
					projectId: capture.projectId,
					folderId: capture.folderId,
				});
			selectFolder(capture.projectId, capture.folderId);
		},
		[activatePanelInProject, projectsRef, selectFolder],
	);
	useFolderCaptureEvents(
		terminalClientContext?.applicationClient,
		handleTerminalCaptured,
	);
	const executeCommandOnActiveProject = useCallback(
		(command: AppCommand): Promise<void> => {
			if (command === 'new-project') {
				return createServerProject();
			}
			// Tabs is a Home section, not a project's, so it opens with no active
			// panel and with no projects open at all.
			if (command === 'show-dashboard') {
				openHomeSectionRef.current('tabs');
				return Promise.resolve();
			}
			// Recordings are a Home section, so they open there in any project.
			if (command === 'open-recordings') {
				openHomeSectionRef.current('recordings');
				return Promise.resolve();
			}
			// The status bar belongs to the window, not to a project.
			if (command === 'toggle-status-bar') {
				toggleStatusBar();
				return Promise.resolve();
			}
			// The sidebar command, like the toggle, answers for Home's sidebar
			// while Home is shown rather than for the project behind it.
			if (command === 'toggle-file-explorer-sidebar' && isHomeSelected) {
				if (!isCompactChrome) toggleHomeSidebar();
				return Promise.resolve();
			}
			// With Home in front, or no project to draw it, the Command Bar is the
			// workspace view's own.
			if (
				command === 'open-command-bar' &&
				(isHomeSelected || !commandWorkspace(activeProjectId))
			) {
				setIsViewCommandBarOpen(true);
				return Promise.resolve();
			}
			// Closing the tab in front means Home's tab while Home is in front,
			// never a panel of the project behind it.
			if (command === 'close-active' && isHomeSelected) {
				homeRef.current?.requestCloseActiveTab();
				return Promise.resolve();
			}
			// A project awaiting its start choice has no tab to close, so closing
			// the tab in front closes the project.
			if (
				command === 'close-active' &&
				projectAwaitsStartChoice(
					workspaceSnapshotStoreRef.current?.snapshot,
					activeProjectId,
				)
			) {
				closeProject(activeProjectId);
				return Promise.resolve();
			}
			if (command === 'open-extensions') {
				return auxiliaryRouteController.openSettings('extensions');
			}
			if (command === 'open-import-export') {
				return auxiliaryRouteController.openSettings('import-export');
			}
			if (command === 'open-settings') {
				return auxiliaryRouteController.openSettings();
			}
			if (command === 'open-macros') {
				return auxiliaryRouteController.openSettings('macros');
			}
			if (command === 'open-remote-control') {
				return auxiliaryRouteController.openSettings('remote');
			}
			if (command === 'open-performance-log') {
				return auxiliaryRouteController.openPerformanceLog();
			}
			return (
				commandWorkspace(activeProjectId)?.executeCommand(command) ??
				Promise.resolve()
			);
		},
		[
			activeProjectId,
			auxiliaryRouteController,
			closeProject,
			commandWorkspace,
			createServerProject,
			isCompactChrome,
			isHomeSelected,
			toggleHomeSidebar,
			toggleStatusBar,
		],
	);

	// Bound to the server whose workspace tree it is handed to, so a folder
	// that unmounts after a switch still publishes into its own server.
	const updateWorkspaceInventory = useCallback(
		(projectId: string, folderId: string, entries: WorkspaceInventoryEntry[]) => {
			setInventoryByServer((current) => {
				const folders = current[currentServerId] ?? NO_FOLDER_INVENTORIES;
				const next = withFolderInventory(folders, projectId, folderId, entries);
				return next === folders
					? current
					: { ...current, [currentServerId]: next };
			});
		},
		[currentServerId],
	);

	/** Every attached server that serves automations, kept current. */
	const automationEntries = useMemo<readonly AutomationConnectionEntry[]>(
		() =>
			connections.flatMap((connection) => {
				const context =
					connection === primary && primaryClientContext !== undefined
						? primaryClientContext
						: connection.context;
				const serverId = connection.serverId ?? context?.serverId;
				if (serverId === undefined || context === undefined) return [];
				return [
					{
						serverId,
						label: connection.label,
						...(context.applicationClient === undefined
							? {}
							: { applicationClient: context.applicationClient }),
						...(context.serverCapabilities === undefined
							? {}
							: { capabilities: context.serverCapabilities }),
					},
				];
			}),
		[connections, primary, primaryClientContext],
	);
	// The automation and bot projections also keep an attached server whose
	// connection has dropped, without a client, so what they read stays on
	// show and tabs keep their unsaved state until it reconnects (#1063).
	const projectionEntries = useMemo<readonly AutomationConnectionEntry[]>(
		() =>
			connections.flatMap((connection) => {
				const context =
					connection === primary && primaryClientContext !== undefined
						? primaryClientContext
						: connection.context;
				const serverId = connection.serverId ?? context?.serverId;
				if (serverId === undefined) return [];
				return [
					{
						serverId,
						label: connection.label,
						...(context?.applicationClient === undefined
							? {}
							: { applicationClient: context.applicationClient }),
						...(context?.serverCapabilities === undefined
							? {}
							: { capabilities: context.serverCapabilities }),
					},
				];
			}),
		[connections, primary, primaryClientContext],
	);
	const serverAutomations = useServerAutomations(projectionEntries);
	const serverBots = useServerBots(projectionEntries);
	// Each server's bot bookmarks, for the Command Bar, the Home widget and
	// each bot's tab (bot-bookmarks).
	const readBookmarks = useBotBookmarks(serverBots);
	const heldRemovals = useSyncExternalStore(
		undoableRemovals.subscribe,
		undoableRemovals.held,
	);
	const serverBookmarks = useMemo(
		() => withoutHeldBookmarks(readBookmarks, heldRemovals),
		[readBookmarks, heldRemovals],
	);
	// The server decides what a notification is and when it is shown; this
	// window lists what it published. A server that does not publish them
	// leaves the window reading terminal activity itself.
	const notificationClient =
		byServerId.get(currentServerId)?.context?.notificationClient;
	const publishedNotifications = usePublishedNotifications(notificationClient);
	// The bots of the server that published the list, so a bot's row can name
	// it. Bot ids are per server, so the row keeps the server with it.
	const currentServerBotList = serverBots.get(currentServerId)?.bots;
	const notificationBots = useMemo(
		() =>
			currentServerBotList === undefined
				? undefined
				: {
						serverId: currentServerId,
						bots: new Map(
							currentServerBotList.map((bot) => [
								bot.id,
								{
									name: bot.name,
									avatar: bot.avatar,
									avatarStyle: bot.avatarStyle,
									colour: bot.colour,
								},
							]),
						),
					},
		[currentServerBotList, currentServerId],
	);
	// Unread bot posts, counted on Home's control, its Bots item and each bot.
	const botUnread = useMemo(
		() => botUnreadCounts(publishedNotifications, notificationBots),
		[notificationBots, publishedNotifications],
	);
	const botUnreadTotal = botUnread?.total ?? 0;
	const savedFiles = useSavedFileNotifications();
	const terminalActivityItems = useMemo(() => {
		const entries = projects.flatMap(
			(project) => inventoryByProject[project.id] ?? [],
		);
		if (publishedNotifications !== undefined) {
			const notifications = publishedNotificationItems(
				publishedNotifications,
				entries,
				notificationBots,
			);
			return withSavedFileNotifications(
				withServerUpgradeNotifications(
					{
						items: notifications,
						notifications,
						notificationCount: notifications.length,
					},
					serverUpgrades.notices,
				),
				savedFiles,
			);
		}
		return withSavedFileNotifications(
			withServerUpgradeNotifications(
				buildTerminalActivityOverview(selectNotableEntries(entries)),
				serverUpgrades.notices,
			),
			savedFiles,
		);
	}, [
		inventoryByProject,
		notificationBots,
		projects,
		publishedNotifications,
		savedFiles,
		serverUpgrades.notices,
	]);

	// The application icon carries the same number as the Notifications control.
	const notificationCount = terminalActivityItems.notificationCount;
	useEffect(() => {
		void setApplicationBadgeCount(notificationCount);
	}, [notificationCount]);

	// The installed PWA's manager, when it frames this session. It is told a
	// count and nothing about what is counted, and carries this server's push
	// enrolment, which only this server's own session ever receives.
	const sessionNotifications = useMemo(
		() => readSessionNotificationsHost(),
		[],
	);
	// All of that belongs to the server whose session origin the manager
	// framed: the window's primary connection. It never follows the active
	// tab, which may belong to an attached server (ADR-0060: one server's key,
	// token and count slot are reachable only by that server's origin).
	const pushConnection = primaryClientContext ?? primary?.context;
	const sessionServerId = pushConnection?.serverId ?? 'desktop-local';
	const workingInSessionServer =
		pushConnection !== undefined && currentServerId === sessionServerId;
	const sessionProjection =
		pushConnection?.workspaceSnapshotStore?.snapshot?.projects;
	const projectIds = useMemo(
		() => projects.map((project) => project.id),
		[projects],
	);
	// The count is the working server's; while that is an attached server, or
	// in the render that still holds one's projects, the session reports
	// nothing and its own slot keeps its last count.
	const reportsSessionCount = maySessionReportCount({
		workingInSessionServer,
		projectIds,
		sessionProjectIds:
			sessionProjection === undefined
				? undefined
				: new Set(Object.keys(sessionProjection)),
	});
	useEffect(() => {
		if (!reportsSessionCount) return;
		sessionNotifications?.setNotificationCount(
			boundedNotificationCount(notificationCount),
		);
	}, [notificationCount, reportsSessionCount, sessionNotifications]);
	const pushClient = pushConnection?.applicationClient;
	const serverPushes =
		pushConnection?.serverCapabilities?.includes(FEATURE_CAPABILITIES.push) ===
		true;
	useEffect(() => {
		if (
			sessionNotifications === undefined ||
			pushClient === undefined ||
			!serverPushes
		)
			return;
		return bindPushHost({
			host: sessionNotifications,
			command: (operation, payload) =>
				pushClient.command(operation, payload as JsonValue),
			isVisible: () => document.visibilityState === 'visible',
			onVisibilityChange: (listener) => {
				document.addEventListener('visibilitychange', listener);
				return () =>
					document.removeEventListener('visibilitychange', listener);
			},
		});
	}, [pushClient, serverPushes, sessionNotifications]);

	// Which project a terminal belongs to, on any attached server. Session ids
	// are per-server, so the server has to be part of the question.
	const projectForSession = useCallback(
		(serverId: string, sessionId: string): string | undefined =>
			byServerId.get(serverId)?.context?.workspaceSnapshotStore?.snapshot
				?.terminalSessions[sessionId]?.projectId,
		[byServerId],
	);
	// One subscription to every attached server's agent projection, read by two
	// surfaces: the tab badges for the servers this window is not working in,
	// and the dashboard, which shows every server's agents.
	const liveAgentSnapshotsByServer = useConnectionAgentSnapshots(connections);
	// An agent in an untracked terminal is listed but reads idle on every
	// surface below. The working server's live inventory says which terminals
	// are untracked; another server's workspace projection says it for its own.
	const agentSnapshotsByServer = useMemo(() => {
		const currentUntracked = new Set<string>();
		for (const entries of Object.values(inventoryByProject))
			for (const entry of entries)
				if (entry.untracked && entry.sessionId)
					currentUntracked.add(entry.sessionId);
		const presented: Record<string, AgentStatusSnapshot> = {};
		for (const [serverId, snapshot] of Object.entries(
			liveAgentSnapshotsByServer,
		)) {
			const untracked =
				serverId === currentServerId
					? currentUntracked
					: untrackedSessionIdsFromPanels(
							byServerId.get(serverId)?.context?.workspaceSnapshotStore
								?.snapshot?.panels,
						);
			presented[serverId] = presentAgentSnapshotForTracking(
				snapshot,
				untracked,
			);
		}
		return presented;
	}, [byServerId, currentServerId, inventoryByProject, liveAgentSnapshotsByServer]);
	// Another attached server has no live panel inventory in this window, but
	// its agent projection still says which of its projects are waiting on a
	// person — which is the thing worth showing across a server boundary.
	const otherServerBadges = useMemo(
		() =>
			agentBadgesForOtherServers(
				agentSnapshotsByServer,
				currentServerId,
				projectForSession,
				{
					showActiveTabActivityIndicator:
						settings.activityIndicators.showActiveTabs,
					showFinishedTabActivityIndicator:
						settings.activityIndicators.showFinishedTabs,
				},
			),
		[
			agentSnapshotsByServer,
			currentServerId,
			projectForSession,
			settings.activityIndicators.showActiveTabs,
			settings.activityIndicators.showFinishedTabs,
		],
	);
	/**
	 * Every server's live agents, assigned to the project that owns the terminal
	 * they were started in. Keyed by server first: an agent entry id is unique
	 * only inside one server's projection, and two servers restored from one
	 * data root produce the same project ids for different projects.
	 */
	const agentsByServerProject = useMemo(() => {
		const byServer: Record<
			string,
			Record<string, AgentStatusEntry[]>
		> = {};
		for (const [serverId, snapshot] of Object.entries(agentSnapshotsByServer)) {
			const byProject: Record<string, AgentStatusEntry[]> = {};
			for (const entry of selectLiveAgentStatusEntries(snapshot)) {
				// A bound agent belongs to its terminal's project; an external one to
				// the projects the server scoped it to by directory or worktree.
				const terminalProjectId =
					entry.activationTerminalSessionId === null
						? undefined
						: projectForSession(serverId, entry.activationTerminalSessionId);
				// An agent this window cannot place in a project is not dropped into
				// the wrong one.
				const projectIds =
					terminalProjectId !== undefined
						? [terminalProjectId]
						: entry.external
							? entry.projectIds
							: [];
				for (const projectId of projectIds) {
					const bucket = byProject[projectId] ?? [];
					bucket.push(entry);
					byProject[projectId] = bucket;
				}
			}
			byServer[serverId] = byProject;
		}
		return byServer;
	}, [agentSnapshotsByServer, projectForSession]);
	// Badges are keyed by `(serverId, projectId)`: the strip holds tabs from
	// several servers whose project ids can be the same string.
	const activityBadgesByProject = useMemo(() => {
		const badges: Record<string, ActivityCountBadge> = {
			...otherServerBadges,
		};
		for (const [projectId, entries] of Object.entries(inventoryByProject)) {
			const badge = summarizeActivityBadge(
				selectNotableEntries(entries).map((item) => item.state),
			);
			if (badge) badges[compositionTabKey(currentServerId, projectId)] = badge;
		}
		return badges;
	}, [currentServerId, inventoryByProject, otherServerBadges]);

	/**
	 * Home aggregates every attached server.
	 *
	 * The server the window is working in contributes its live inventory —
	 * what each panel is doing right now. Every attached server, that one
	 * included, contributes its agents: a server whose panels this window does
	 * not hold can still say which of its projects has an agent waiting.
	 * Nothing is summed across servers: each row still belongs to one.
	 */
	// Terminals this window does not show — the automation space, and projects
	// of views no window here presents — are listed too, so a running terminal
	// is never out of sight (ADR-0071).
	const elsewhere = useMemo(
		() =>
			workspaceSnapshot === null || workspaceSnapshot === undefined
				? undefined
				: elsewhereTerminals(
						workspaceSnapshot,
						new Set(projects.map((project) => project.id)),
					),
		[projects, workspaceSnapshot],
	);
	const elsewhereRef = useRef(elsewhere);
	elsewhereRef.current = elsewhere;
	const { window: windowSources, everywhere: dashboardSources } = useMemo(
		() =>
			workspaceSurfaceSources(
				projectTabSources.map(
					(source): DashboardServerSource => ({
						serverId: source.serverId,
						serverLabel: source.serverLabel,
						projects: source.projects,
						inventoryByProject:
							source.serverId === currentServerId ? inventoryByProject : {},
						agentsByProject: agentsByServerProject[source.serverId] ?? {},
					}),
				),
				currentServerId,
				elsewhere,
			),
		[
			agentsByServerProject,
			currentServerId,
			elsewhere,
			inventoryByProject,
			projectTabSources,
		],
	);
	/**
	 * Home's overview counts from the same sources the dashboard renders, so a
	 * number there can never disagree with a row here.
	 */
	// One projection per server; every terminal pane and tab reads its own
	// pending approvals from it.
	const serverMcpApprovals = useServerMcpApprovals(automationEntries);
	// Pixel belongs to the server this window shows; it is off unless that
	// server's Enable Pixel setting is on.
	const pixelServer = usePixelServer(
		automationEntries.find((entry) => entry.serverId === activeServerId),
	);
	// The launchers a folder's New terminal row offers come from the server
	// this window shows (ADR-0073).
	const terminalLaunchersFor = useServerTerminalLaunchers(automationEntries);
	const terminalLaunchers = terminalLaunchersFor(activeServerId);
	const [pixelSlot, setPixelSlot] = useState<HTMLDivElement | null>(null);
	// At phone width Pixel docks in the compact row instead, just before the
	// sidebar toggle.
	const [compactPixelSlot, setCompactPixelSlot] =
		useState<HTMLSpanElement | null>(null);
	const isPixelShown =
		pixelServer.state?.enabled === true && activeServerId !== undefined;
	// Each person arranges the bar (rule 54). An item kept in the popup is in
	// view only while the popup is open, and one that is not used never is.
	const statusBarItems = settings.statusBarItems;
	const [isStatusBarPopupOpen, setIsStatusBarPopupOpen] = useState(false);
	const isHostStatsInView =
		statusBarItems.bar.includes('host') ||
		(isStatusBarPopupOpen && statusBarItems.popup.includes('host'));
	// Pixel that is not used has no dock on this device while the bar is shown.
	const isPixelInStatusBar = statusBarItems.bar.includes('pixel');
	// Host stats describe the machine running the active tab's server, and
	// are watched only while this device shows them (host-stats-in-status-bar).
	const hostStatsServer = useHostStats(
		automationEntries.find((entry) => entry.serverId === activeServerId),
		{
			shown: settings.hostStats.enabled && isStatusBarVisible && isHostStatsInView,
			intervalSeconds: settings.hostStats.intervalSeconds,
		},
	);
	const hostStatsServerLabel = automationEntries.find(
		(entry) => entry.serverId === activeServerId,
	)?.label;
	const hostStatsItemsShown = useMemo(
		() =>
			settings.hostStats.enabled && hostStatsServer.supported
				? hostStatsItems(hostStatsServer.history, hostStatsServerLabel ?? 'Host')
				: undefined,
		[
			hostStatsServer.history,
			hostStatsServer.supported,
			hostStatsServerLabel,
			settings.hostStats.enabled,
		],
	);
	// Likewise one projection of app windows per server; the host below lays
	// them out over the terminal panes that own them.
	const serverAppWindows = useServerAppWindows(automationEntries);
	// Workflows and their templates, one projection per server (ADR-0097).
	const serverWorkflows = useServerWorkflows(automationEntries);
	// Loading until every server that serves workflows has been read once.
	const workflowsLoading = automationEntries.some(
		(entry) =>
			entry.applicationClient !== undefined &&
			entry.capabilities?.includes(WORKFLOWS_CAPABILITY) === true &&
			!serverWorkflows.has(entry.serverId),
	);
	// The time Home's sections are drawn at, followed while Home shows.
	const [automationClock, setAutomationClock] = useState(() => Date.now());
	// Home's Workflows section: each workflow named by the dashboard's row for
	// its terminal, or by its bot, so it shows only terminals this window lists.
	const workflowRows = useMemo(
		() =>
			buildWorkflowRows(
				dashboardSources,
				serverWorkflows,
				botEntries(serverBots),
				automationClock,
			),
		[automationClock, dashboardSources, serverBots, serverWorkflows],
	);
	const workflowsNeedingYou = needsYouCount(workflowRows);
	const workflowPullRequests = useMemo(
		() => pullRequestFacts(inventoryByProject),
		[inventoryByProject],
	);
	// Pull requests and issues come from the server this window shows, asked
	// for when a view needs them and never on a timer (ADR-0106).
	const forgeClient = useForgeClient(
		terminalClientContext?.applicationClient,
		terminalClientContext?.serverCapabilities,
	);
	const forgeSources = useForgeSources(forgeClient);
	const forgeProjectIds = useMemo(
		() => projects.map((project) => project.id),
		[projects],
	);
	const forgeClaims = useForgeClaims(forgeClient, forgeProjectIds);
	const forgeHome = useForgeHomeAvailability(forgeClient, isHomeSelected);
	const hiddenHomeSections = useMemo(() => {
		const offers = (
			kind: 'pullRequest' | 'issue',
			key: 'pullRequestsOnHome' | 'issuesOnHome',
		) =>
			forgeHome?.unbound !== false &&
			forgeSources.some(
				(source) =>
					source.kinds.includes(kind) && source.settings?.[key] !== false,
			);
		const hidden = new Set<HomeSection>();
		if (!offers('pullRequest', 'pullRequestsOnHome')) hidden.add('pullRequests');
		if (!offers('issue', 'issuesOnHome')) hidden.add('issues');
		return hidden;
	}, [forgeHome?.unbound, forgeSources]);
	const forgeReviewCount = forgeHome?.counts.pullRequests ?? 0;
	const forgeAssignedCount = forgeHome?.counts.issues ?? 0;
	// What's New is announced on terminay.com and read on demand: when the
	// window starts and whenever Home is selected, never on a timer (ADR-0028,
	// ADR-0137).
	const whatsNew = useWhatsNew();
	useEffect(() => {
		if (isHomeSelected) void whatsNewStore().check();
	}, [isHomeSelected]);
	useEffect(() => {
		void whatsNewStore().check();
	}, []);
	const homeSectionBadges = useMemo(
		() => ({
			whatsNew: {
				count: whatsNew.unread ? 1 : 0,
				label: 'new post',
				dot: true,
			},
			bots: { count: botUnreadTotal, label: botUnreadLabel(botUnreadTotal) },
			workflows: {
				count: workflowsNeedingYou,
				label: `${workflowsNeedingYou} ${workflowsNeedingYou === 1 ? 'workflow needs' : 'workflows need'} you`,
			},
			pullRequests: {
				count: forgeReviewCount,
				label: `${forgeReviewCount} ${forgeReviewCount === 1 ? 'pull request needs' : 'pull requests need'} your review`,
				tone: 'neutral' as const,
			},
			issues: {
				count: forgeAssignedCount,
				label: `${forgeAssignedCount} ${forgeAssignedCount === 1 ? 'issue' : 'issues'} assigned to you`,
				tone: 'neutral' as const,
			},
		}),
		[
			botUnreadTotal,
			forgeAssignedCount,
			forgeReviewCount,
			whatsNew.unread,
			workflowsNeedingYou,
		],
	);
	// An MCP agent the user is talking to here reads and arranges this
	// window's panes through the server (ADR-0070). The window is described
	// afresh for each request, so a request always sees what is on screen.
	const isHomeSelectedRef = useRef(isHomeSelected);
	isHomeSelectedRef.current = isHomeSelected;
	// Defined further down; an agent's request to show Home reaches it here.
	const openHomeSectionRef = useRef<(section: HomeSection) => void>(
		() => undefined,
	);
	const workspaceViewWindow: WorkspaceViewWindow<ProjectWorkspaceHandle> = {
		projectIds: () => projectsRef.current.map((project) => project.id),
		shownProjectId: () =>
			isHomeSelectedRef.current
				? undefined
				: (activeProjectIdRef.current ?? undefined),
		targetProjectId: () => activeProjectIdRef.current ?? undefined,
		selectedFolderId: (projectId) => {
			const snapshot = workspaceSnapshotStoreRef.current?.snapshot;
			return commandFolderId(
				snapshot?.projects[projectId],
				snapshot?.folders ?? NO_WORKSPACE_FOLDERS,
				rememberedFolderId(projectId),
			);
		},
		folderIds: (projectId) => {
			const snapshot = workspaceSnapshotStoreRef.current?.snapshot;
			const folderIds = snapshot?.projects[projectId]?.folderIds;
			return folderIds === undefined || folderIds.length === 0
				? [
						commandFolderId(
							snapshot?.projects[projectId],
							snapshot?.folders ?? NO_WORKSPACE_FOLDERS,
							rememberedFolderId(projectId),
						),
					]
				: folderIds;
		},
		workspace: (projectId, folderId) =>
			workspaceRefs.current.get(projectId, folderId),
		showProject: (projectId) => activateProjectRef.current(projectId),
		selectFolder,
		presentView: async (viewId) => {
			if (hasNativeWindowControls) {
				await presentWorkspaceView(viewId, { x: 120, y: 120 });
				return;
			}
			// A browser holds every window's projects: showing the window is
			// showing its first project.
			const first =
				workspaceSnapshotStoreRef.current?.snapshot?.views[viewId]
					?.projectIds[0];
			if (first !== undefined) activateProjectRef.current(first);
		},
		showHome: (section) => openHomeSectionRef.current(section),
		shownHomeSection: () =>
			isHomeSelectedRef.current
				? (homeRef.current?.activeSection() ?? undefined)
				: undefined,
		// The id a folder's desktop tabs are kept under; a window with no
		// server connection shows no desktop.
		currentServerId: () => terminalClientContext?.serverId,
		openDesktopTab: (projectId, folderId) => {
			const serverId = terminalClientContext?.serverId;
			if (serverId === undefined || terminalClientContext?.serverDesktopClient === undefined)
				return undefined;
			const tabId = newDesktopTabId();
			desktopTabs.add({ id: tabId, serverId, place: { projectId, folderId } });
			return tabId;
		},
		closeDesktopTab: (tabId) => desktopTabs.remove(tabId),
	};
	const workspaceViewWindowRef = useRef(workspaceViewWindow);
	workspaceViewWindowRef.current = workspaceViewWindow;
	useWorkspaceViewController(automationEntries, workspaceViewWindowRef);
	useEffect(() => {
		window.dispatchEvent(new Event(APP_WINDOW_LAYOUT_EVENT));
	}, [activeProjectId, isHomeSelected]);
	const automationSectionServers = useMemo<
		readonly AutomationsSectionServer[]
	>(
		() =>
			connections.map((connection) => {
				const context =
					connection === primary && primaryClientContext !== undefined
						? primaryClientContext
						: connection.context;
				const serverId = connection.serverId ?? context?.serverId;
				return {
					label: connection.label,
					usable: context !== undefined,
					...(serverId === undefined ? {} : { serverId }),
					...(context?.serverCapabilities === undefined
						? {}
						: { capabilities: context.serverCapabilities }),
					...(context === undefined ? {} : { context }),
				};
			}),
		[connections, primary, primaryClientContext],
	);
	// Next-run times and "today" phrasing move with the clock, not with state.
	// Presentation driven only by the passage of time, and only while Home is
	// shown (ADR-0028 allows it; it reads no external state).
	useEffect(() => {
		if (!isHomeSelected) return;
		setAutomationClock(Date.now());
		const timer = window.setInterval(
			() => setAutomationClock(Date.now()),
			30_000,
		);
		return () => window.clearInterval(timer);
	}, [isHomeSelected]);
	const automationSources = useMemo(
		() =>
			[...serverAutomations.values()].map((server) => {
				const names = new Map(
					server.automations.map((automation) => [
						automation.id,
						automation.name,
					]),
				);
				return {
					serverId: server.serverId,
					serverLabel: server.label,
					available: automationsOnShow(server),
					automations: server.automations.map((automation) => {
						const next = nextAutomationRunAt(
							automation,
							automationClock,
							server.timeZone,
						);
						return {
							automationId: automation.id,
							name: automation.name,
							enabled: automation.enabled,
							...(next === undefined ? {} : { nextRunAt: next }),
						};
					}),
					runs: server.runs.map((run) => ({
						runId: run.runId,
						automationId: run.automationId,
						automationName: names.get(run.automationId) ?? 'Deleted automation',
						startedAt: run.startedAt,
						outcome: automationOverviewOutcome(run),
					})),
				};
			}),
		[automationClock, serverAutomations],
	);
	const homeOverview = useMemo(
		() =>
			buildHomeOverview({
				automationSources,
				sources: dashboardSources.map((source, index) => ({
					...source,
					available: projectTabSources[index]?.usable === true,
					hasInventory: source.serverId === currentServerId,
				})),
				remoteAccess:
					remoteStatus === null || remoteStatus === undefined
						? null
						: {
								connections: remoteStatus.connections,
								isRunning: remoteStatus.isRunning,
								pairedDeviceCount: remoteStatus.pairedDeviceCount,
							},
				bots: botEntries(serverBots),
				bookmarks: serverBookmarks,
				botServers: [...serverBots.values()].map((server) => ({
					serverId: server.serverId,
					serverLabel: server.label,
					available: server.status !== 'error',
				})),
				workflowRows,
				notifications: terminalActivityItems.notifications,
				now: automationClock,
			}),
		[
			automationClock,
			automationSources,
			currentServerId,
			dashboardSources,
			projectTabSources,
			remoteStatus,
			serverBookmarks,
			serverBots,
			workflowRows,
			terminalActivityItems.notifications,
		],
	);
	// Something elsewhere — an overview widget, the Command Bar, the missed-run
	// notice — asking Home to show an automation, a run, or a new automation.
	// It opens that tab, or brings it to the front, and shows Home.
	const openAutomationsFromOverview = useCallback(
		(target: HomeOverviewAutomationTarget) => {
			selectHome();
			if (target.kind !== 'create') {
				openInHome(target);
				return;
			}
			const serverId = selectAutomationServer(
				automationSectionServers,
				undefined,
				currentServerId,
			).selected?.serverId;
			openInHome(
				serverId === undefined ? { kind: 'list' } : { kind: 'new', serverId },
			);
		},
		[automationSectionServers, currentServerId, openInHome, selectHome],
	);
	const openHomeSection = useCallback(
		(section: HomeSection) => {
			selectHome();
			openInHome({ kind: 'section', section });
		},
		[openInHome, selectHome],
	);
	openHomeSectionRef.current = openHomeSection;

	// Server desktop tabs: opened wherever the window is showing, and moved
	// between Home and this server's projects. A project's tabs are kept in
	// desktopTabs; Home keeps its own.
	const serverDesktopPlaces = useMemo<ServerDesktopPlaces>(() => {
		// The folder a project shows now; a project with none yet uses its own
		// id, as its stand-in folder does.
		const folderFor = (projectId: string): string =>
			workspaceViewWindowRef.current.selectedFolderId(projectId) ??
			workspaceViewWindowRef.current.folderIds(projectId)[0] ??
			projectId;
		return {
			targets: (from: DesktopTabLocation) => {
				const list: ServerDesktopMoveTarget[] = [];
				if (from !== 'home') list.push({ kind: 'home' });
				for (const candidate of projectsRef.current) {
					if (from !== 'home' && candidate.id === from.projectId) continue;
					list.push({
						kind: 'project',
						projectId: candidate.id,
						title: candidate.title,
						...(candidate.emoji ? { emoji: candidate.emoji } : {}),
					});
				}
				return list;
			},
			move: (tabId, from, to, closeHere) => {
				if (to.kind === 'home') {
					if (from === 'home') return;
					desktopTabs.remove(tabId);
					openInHome({ kind: 'server-desktop', serverId: currentServerId, tabId });
					selectHome();
					return;
				}
				const place = { projectId: to.projectId, folderId: folderFor(to.projectId) };
				if (from === 'home') {
					closeHere();
					desktopTabs.add({ id: tabId, serverId: currentServerId, place });
				} else desktopTabs.move(tabId, place);
				activateProjectRef.current(to.projectId);
			},
			openHere: () => {
				const tabId = newDesktopTabId();
				const projectId = isHomeSelectedRef.current
					? undefined
					: (activeProjectIdRef.current ?? undefined);
				if (projectId === undefined) {
					openInHome({ kind: 'server-desktop', serverId: currentServerId, tabId });
					return;
				}
				desktopTabs.add({
					id: tabId,
					serverId: currentServerId,
					place: { projectId, folderId: folderFor(projectId) },
				});
			},
		};
	}, [currentServerId, openInHome, selectHome, projectsRef]);
	const showTabs = useCallback(
		() => openHomeSection('tabs'),
		[openHomeSection],
	);
	const showRecordings = useCallback(
		() => openHomeSection('recordings'),
		[openHomeSection],
	);
	const showWorkflows = useCallback(
		() => openHomeSection('workflows'),
		[openHomeSection],
	);
	// A project tab's row or Show all on Home: Home's section, narrowed to
	// that repository, with the item selected.
	const [forgeFocus, setForgeFocus] = useState<ForgeHomeFocus>();
	const forgeFocusNonceRef = useRef(0);
	const openForgeInHome = useCallback(
		(focus: Omit<ForgeHomeFocus, 'nonce'>) => {
			forgeFocusNonceRef.current += 1;
			setForgeFocus({ ...focus, nonce: forgeFocusNonceRef.current });
			openHomeSection(focus.kind === 'pullRequest' ? 'pullRequests' : 'issues');
		},
		[openHomeSection],
	);
	// A Home row's double click or the detail's Open in tab: the item as a
	// Home tab of its own, on this window's server.
	const openForgeItemInHome = useCallback(
		({ sourceId, reference }: ForgeItemTarget) =>
			openInHome({
				kind: 'forge-item',
				serverId: currentServerId,
				sourceId,
				itemKind: reference.kind,
				origin: reference.origin,
				owner: reference.owner,
				name: reference.name,
				number: reference.number,
			}),
		[currentServerId, openInHome],
	);
	const forgeGitClient = useMemo(
		() =>
			terminalClientContext?.applicationClient === undefined
				? undefined
				: new TerminayGitClient(
						new TerminayClientFacade(terminalClientContext.applicationClient),
					),
		[terminalClientContext?.applicationClient],
	);
	/** The linked folder the server made for a worktree, once it has. */
	const folderForWorktree = useCallback(
		async (projectId: string, path: string): Promise<string | undefined> => {
			const store = workspaceSnapshotStoreRef.current;
			if (store === undefined) return undefined;
			const find = (snapshot: NonNullable<typeof store.snapshot>) =>
				Object.values(snapshot.folders).find(
					(candidate) =>
						candidate.projectId === projectId &&
						candidate.worktree?.path === path,
				)?.id;
			const known = store.snapshot === null ? undefined : find(store.snapshot);
			if (known !== undefined) return known;
			const snapshot = await store.waitForSnapshot(
				(candidate) => find(candidate) !== undefined,
				{ timeoutMs: 15_000 },
			);
			return snapshot === null ? undefined : find(snapshot);
		},
		[],
	);
	/** Select a folder and create a terminal in it, resolving whether it was made. */
	const startTerminalInFolder = useCallback(
		(
			projectId: string,
			folderId: string,
			launcher: Readonly<{ launcherId: string; prompt: string }> | undefined,
		) =>
			new Promise<boolean>((resolve) => {
				let settled = false;
				const finish = (created: boolean) => {
					if (settled) return;
					settled = true;
					window.clearTimeout(timeout);
					resolve(created);
				};
				// The folder's workspace reports a folder that never became ready.
				const timeout = window.setTimeout(() => finish(false), 20_000);
				runInFolderWorkspace(projectId, folderId, (workspace) => {
					void workspace
						.startForgeTerminal(launcher)
						.then(finish, () => finish(false));
				});
			}),
		[runInFolderWorkspace],
	);
	const forgeEnvironment = useMemo<ForgeEnvironment>(() => {
		const gitClient = forgeGitClient;
		const plan = async (
			request: Parameters<ForgeEnvironment['actions']['planWorktree']>[0],
		): Promise<ForgeWorktreePlan> => {
			if (gitClient === undefined)
				throw new Error('The server cannot create worktrees.');
			return gitClient.createWorktree({ ...request, plan: true });
		};
		return {
			projects: projects.map((project) => ({
				projectId: project.id,
				title: project.title,
			})),
			claims: forgeClaims,
			launchers: terminalLaunchers
				.filter((launcher) => launcher.initialPrompt === 'positional')
				.map((launcher) => ({ id: launcher.id, label: launcher.displayName })),
			canWrite: gitClient !== undefined,
			displayNames: new Map(
				forgeSources.map((source) => [source.sourceId, source.displayName]),
			),
			actions: {
				openWorktree: (match) => {
					if (match.path === undefined) return;
					void folderForWorktree(match.projectId, match.path).then(
						(folderId) => {
							if (folderId === undefined) return;
							selectFolder(match.projectId, folderId);
							activateProjectRef.current(match.projectId);
						},
					);
				},
				planWorktree: plan,
				openInWorktree: (target, terminal) =>
					openForgeWorktree(
						{
							...(gitClient === undefined
								? {}
								: {
										createWorktree: (request) =>
											gitClient.createWorktree(request),
									}),
							folderForWorktree,
							selectFolder: (projectId, folderId) => {
								selectFolder(projectId, folderId);
								activateProjectRef.current(projectId);
							},
							startTerminal: startTerminalInFolder,
						},
						target,
						terminal,
					),
				openExternal: (url) => void openExternalUrl(url),
				openSettings: () =>
					void auxiliaryRouteController.openSettings('extensions'),
				...(forgeClient === undefined
					? {}
					: {
							loadImage: async (sourceId, reference, url, signal) => {
								const image = await forgeClient.image(sourceId, reference, url);
								signal.throwIfAborted();
								return new Blob([image.bytes as Uint8Array<ArrayBuffer>], { type: image.mediaType });
							},
						}),
			},
		};
	}, [
		auxiliaryRouteController,
		forgeClient,
		folderForWorktree,
		forgeClaims,
		forgeGitClient,
		forgeSources,
		projects,
		selectFolder,
		startTerminalInFolder,
		terminalLaunchers,
	]);
	const projectForgeContexts = useMemo(() => {
		const contexts = new Map<string, ProjectForgeContext>();
		if (forgeClient === undefined) return contexts;
		for (const project of projects) {
			const claims = forgeClaims.get(project.id) ?? NO_FORGE_CLAIMS;
			if (claims.length === 0) continue;
			contexts.set(project.id, {
				client: forgeClient,
				claims,
				bound: forgeHome?.unbound === false,
				environment: forgeEnvironment,
				openInHome: openForgeInHome,
			});
		}
		return contexts;
	}, [
		forgeClaims,
		forgeClient,
		forgeEnvironment,
		forgeHome?.unbound,
		openForgeInHome,
		projects,
	]);
	const automationsData = useMemo<AutomationsData>(
		() => ({
			automations: serverAutomations,
			now: automationClock,
			servers: automationSectionServers,
			...(currentServerId === undefined
				? {}
				: { workingServerId: currentServerId }),
		}),
		[
			automationClock,
			automationSectionServers,
			currentServerId,
			serverAutomations,
		],
	);
	const homeSearchAutomations = useMemo<readonly HomeSearchAutomation[]>(
		() =>
			[...serverAutomations.values()].flatMap((server) =>
				server.automations.map((automation) => ({
					serverId: server.serverId,
					id: automation.id,
					name: automation.name,
					detail: describeAutomationTrigger(automation.trigger),
				})),
			),
		[serverAutomations],
	);
	// The bots Home's sidebar lists, in its order, as places to go.
	const homeSearchBots = useMemo<readonly HomeSearchBot[]>(
		() =>
			botEntries(serverBots).map((entry) => ({
				serverId: entry.serverId,
				id: entry.bot.id,
				name: entry.bot.name,
				detail: entry.agentName ?? '',
			})),
		[serverBots],
	);
	// Every bookmark across servers, as places to go: by name and excerpt.
	const homeSearchBookmarks = useMemo<readonly HomeSearchBookmark[]>(() => {
		const found: HomeSearchBookmark[] = [];
		for (const [serverId, connection] of serverBookmarks) {
			const bots = serverBots.get(serverId)?.bots ?? [];
			for (const bookmark of connection.items) {
				const bot = bots.find((each) => each.id === bookmark.botId);
				if (bot === undefined) continue;
				found.push({
					serverId,
					botId: bookmark.botId,
					messageId: bookmark.messageId,
					name: bookmark.name,
					excerpt: bookmark.excerpt,
					thread: bookmark.thread,
					title: bookmarkTitle(bookmark),
					detail: bookmark.thread ? `${bot.name} · Thread` : bot.name,
				});
			}
		}
		return found;
	}, [serverBookmarks, serverBots]);
	/**
	 * A dashboard activation on another server is a place to go: bind the
	 * workspace there first, and let the tab activation land once its projects
	 * arrive. Returns whether it took the activation.
	 */
	const activateAnotherServer = useCallback(
		(serverId: string, projectId: string): boolean => {
			if (serverId === currentServerId) return false;
			const connection = byServerId.get(serverId);
			if (connection?.context !== undefined) {
				pendingServerActivationRef.current = { serverId, projectId };
				setRequestedServerId(serverId);
			}
			return true;
		},
		[byServerId, currentServerId],
	);
	const applyDashboardActivation = useCallback(
		(activation: DashboardActivation) => {
			if (activation.kind === 'stale') return;
			if (activation.kind === 'project') {
				activateProject(activation.projectId);
				return;
			}
			activatePanelInProject(activation.projectId, activation.panelId);
		},
		[activatePanelInProject, activateProject],
	);
	// At phone width there is no Folders column; the switcher lists each
	// project's folders instead. Named from every attached server's own
	// projection, and keyed like the badges, by server and project.
	const compactSwitcherFolderKey = JSON.stringify(
		// Only the compact layout draws the switcher.
		(isCompactChrome ? connections : []).flatMap((connection) => {
			const snapshot = connection.context?.workspaceSnapshotStore?.snapshot;
			const serverId = connection.serverId ?? connection.context?.serverId;
			if (snapshot == null || serverId === undefined) return [];
			return Object.values(snapshot.projects).map((project) => {
				// A worktree listing is held only for a project this window has
				// open on its own server; elsewhere a linked folder is named by
				// its worktree's directory.
				const worktreeStatus =
					serverId === currentServerId
						? commandWorkspace(project.id)?.worktreeStatus()
						: undefined;
				return [
					compositionTabKey(serverId, project.id),
					project.folderIds.flatMap((folderId) => {
						const folder = snapshot.folders[folderId];
						return folder === undefined
							? []
							: [
									{
										id: folder.id,
										name: folderNameFromStatus(folder, worktreeStatus),
										...(folder.kind === 'general' ? { isGeneral: true } : {}),
										...(folder.kind === 'linked' ? { isLinked: true } : {}),
										panelIds: folder.panelIds,
									},
								];
					}),
				];
			});
		}),
	);
	const compactSwitcherFolders = useMemo(
		() =>
			Object.fromEntries(
				JSON.parse(compactSwitcherFolderKey) as [
					string,
					{
						id: string;
						name: string;
						isGeneral?: boolean;
						isLinked?: boolean;
						panelIds?: string[];
					}[],
				][],
			),
		[compactSwitcherFolderKey],
	);
	/**
	 * The compact switcher's list: the projects this window presents, and no
	 * terminal elsewhere, because every project it lists can be closed, edited,
	 * and given terminals. Preview text is read from buffers this window already
	 * holds — a terminal on another connection simply has none.
	 */
	const compactSwitcherGroups = useMemo(
		() =>
			buildCompactSwitcherGroups({
				foldersByProject: compactSwitcherFolders,
				previewForSession: (sessionId) =>
					sharedTerminalContextReadersRef.current
						.get(sessionId)
						?.().recentOutput,
				sources: windowSources,
			}),
		[compactSwitcherFolders, windowSources],
	);
	const activeCompactPanel = useMemo(() => {
		if (isHomeSelected || activeProjectId === undefined) return undefined;
		const entries = inventoryByProject[activeProjectId] ?? [];
		return entries.find((entry) => entry.isActivePanel === true);
	}, [activeProjectId, inventoryByProject, isHomeSelected]);
	const currentServerReachable =
		byServerId.get(currentServerId)?.context !== undefined;
	const activateDashboardRow = useCallback(
		(serverId: string, row: DashboardRow) => {
			const where =
				serverId === currentServerId
					? elsewhereRef.current?.placement[row.projectId]
					: undefined;
			// A terminal elsewhere that has gone since its row was drawn is not a
			// place to go.
			if (
				where !== undefined &&
				row.kind === 'panel' &&
				findElsewherePanel(elsewhereRef.current, row.projectId, row.panelId) ===
					undefined
			)
				return;
			if (where === 'automations') {
				// The automation space is shown in Home's Automations section,
				// whatever view the row was activated from.
				if (row.kind !== 'panel') {
					openHomeSection('automations');
					return;
				}
				selectHome();
				openInHome({ kind: 'terminal', serverId, panelId: row.panelId });
				return;
			}
			if (where === 'other-view') {
				// A project no window here shows is brought into this one.
				const store = terminalClientContext?.workspaceSnapshotStore;
				if (store === undefined || boundWorkspaceViewId === null) return;
				void store
					.moveProject({
						projectId: row.projectId,
						targetViewId: boundWorkspaceViewId,
					})
					.then(() => activateProjectRef.current(row.projectId))
					.catch(() => undefined);
				return;
			}
			if (activateAnotherServer(serverId, row.projectId)) return;
			// Resolve at click time: a row rendered before a project or panel went
			// away must not act on it.
			applyDashboardActivation(
				resolveDashboardActivation(
					row,
					projectsRef.current,
					inventoryByProject,
				),
			);
		},
		[
			activateAnotherServer,
			applyDashboardActivation,
			boundWorkspaceViewId,
			currentServerId,
			inventoryByProject,
			openHomeSection,
			openInHome,
			projectsRef,
			selectHome,
			terminalClientContext?.workspaceSnapshotStore,
		],
	);
	const [terminalLink, setTerminalLink] = useState<{
		serverId: string;
		reference: MessageTerminalReference;
	}>();
	const adoptingTerminalLink = useRef<typeof terminalLink>(undefined);
	const openMessageTerminal = useCallback(
		(serverId: string, reference: MessageTerminalReference) => {
			const source = byServerId.get(serverId)?.context?.workspaceSnapshotStore;
			if (resolveMessageTerminal(source?.snapshot, serverId, reference) === undefined)
				return;
			setTerminalLink({ serverId, reference });
			if (serverId !== currentServerId) {
				pendingServerActivationRef.current = null;
				setRequestedServerId(serverId);
			}
		},
		[byServerId, currentServerId],
	);
	useEffect(() => {
		if (terminalLink === undefined) return;
		const timer = window.setTimeout(() => {
			setTerminalLink((current) => current === terminalLink ? undefined : current);
		}, 10_000);
		return () => window.clearTimeout(timer);
	}, [terminalLink]);
	useEffect(() => {
		if (terminalLink === undefined || terminalLink.serverId !== currentServerId) return;
		const { serverId, reference } = terminalLink;
		const store = workspaceSnapshotStoreRef.current;
		if (store?.snapshot?.serverId !== serverId) return;
		const target = resolveMessageTerminal(store.snapshot, serverId, reference);
		if (target === undefined) {
			setTerminalLink(undefined);
			return;
		}
		const { panel, project } = target;
		if (project.kind === 'automations') {
			setTerminalLink(undefined);
			selectHome();
			openInHome({ kind: 'terminal', serverId, panelId: panel.id });
			return;
		}
		if (elsewhere?.placement[project.id] === 'other-view') {
			if (boundWorkspaceViewId === null || adoptingTerminalLink.current === terminalLink) return;
			adoptingTerminalLink.current = terminalLink;
			void store.moveProject({ projectId: project.id, targetViewId: boundWorkspaceViewId })
				.catch(() => setTerminalLink((current) => current === terminalLink ? undefined : current));
			return;
		}
		const workspace = workspaceOfPanel(project.id, panel.id);
		if (workspace?.terminalSessionForPanel(panel.id) !== reference.sessionId) return;
		setTerminalLink(undefined);
		activatePanelInProject(project.id, panel.id, panel.folderId, () => {
			const latest = resolveMessageTerminal(workspaceSnapshotStoreRef.current?.snapshot, serverId, reference);
			return latest?.panel.id === panel.id &&
				latest.panel.folderId === panel.folderId &&
				latest.project.id === project.id;
		});
	}, [
		activatePanelInProject,
		boundWorkspaceViewId,
		currentServerId,
		elsewhere,
		inventoryByProject,
		openInHome,
		selectHome,
		terminalLink,
		workspaceOfPanel,
		workspaceSnapshot,
	]);

	/**
	 * Reveal what a bot's recorded Terminay action touched (ADR-0134), through
	 * the same navigation the rest of the workspace uses. Only server IDs the
	 * server recorded reach here; each is resolved against what exists now.
	 */
	const revealBotAction = useCallback(
		async (
			serverId: string,
			target: BotActionTarget,
		): Promise<BotActionReveal> => {
			const here = serverId === currentServerId;
			const projectRow = (projectId: string) => ({
				color: '',
				counts: {
					attention: 0,
					done: 0,
					idle: 0,
					panels: 0,
					untracked: 0,
					working: 0,
				},
				emoji: '',
				kind: 'project' as const,
				projectId,
				title: '',
			});
			const known = (projectId: string) =>
				projectsRef.current.some((project) => project.id === projectId);
			switch (target.kind) {
				case 'project':
					if (here && !known(target.projectId)) return 'missing';
					activateDashboardRow(serverId, projectRow(target.projectId));
					return 'shown';
				case 'terminal':
				case 'workflow': {
					if (!here) {
						// Another server's panels are not held here: go to its project.
						activateDashboardRow(serverId, projectRow(target.projectId));
						return 'shown';
					}
					const entry = Object.values(inventoryByProject)
						.flat()
						.find((item) => item.sessionId === target.sessionId);
					if (entry === undefined || !known(entry.projectId)) return 'missing';
					activateDashboardRow(serverId, {
						agents: [],
						color: entry.color ?? '',
						emoji: entry.emoji ?? '',
						isAgentStatus: entry.isAgentStatus ?? false,
						kind: 'panel',
						panelId: entry.panelId,
						panelKind: entry.kind,
						projectId: entry.projectId,
						status: 'idle',
						title: entry.title ?? '',
						sessionId: target.sessionId,
						...(entry.folderId === undefined
							? {}
							: { folderId: entry.folderId }),
					});
					return 'shown';
				}
				case 'automation':
					openAutomationsFromOverview({
						kind: 'automation',
						serverId,
						automationId: target.automationId,
					});
					return 'shown';
				case 'workflowTemplate':
					if (!here) return 'elsewhere';
					await auxiliaryRouteController.openSettings(
						'workflows',
						target.templateId,
					);
					return 'shown';
				case 'settings':
					if (!here) return 'elsewhere';
					await auxiliaryRouteController.openSettings();
					return 'shown';
				// The bot's own tab opens its triggers and its memory index.
				case 'trigger':
				case 'memory':
					return 'elsewhere';
				// A post in another bot's channel: open that channel at the post.
				case 'botMessage':
					openInHome({
						kind: 'bot',
						serverId,
						botId: target.botId,
						mode: 'chat',
						messageId: target.messageId,
					});
					return 'shown';
			}
		},
		[
			activateDashboardRow,
			auxiliaryRouteController,
			currentServerId,
			inventoryByProject,
			openAutomationsFromOverview,
			openInHome,
			projectsRef,
		],
	);
	// Activating an agent is activating the panel it runs in, resolved the same
	// way and at the same moment, so a finished agent is as safe as a stale row.
	/**
	 * A switcher row activates exactly the way a dashboard row does — the path
	 * that already knows how to cross to another server and select the project
	 * before the panel. There is no second activation route to keep honest.
	 */
	const activateCompactSwitcherPanel = useCallback(
		(row: CompactSwitcherPanelRow) => {
			activateDashboardRow(row.serverId, {
				agents: [],
				color: '',
				emoji: '',
				isAgentStatus: row.isAgentStatus,
				kind: 'panel',
				panelId: row.panelId,
				panelKind: row.panelKind,
				projectId: row.projectId,
				status: row.state,
				title: row.title,
				...(row.sessionId === undefined ? {} : { sessionId: row.sessionId }),
			});
			if (
				row.panelKind === 'terminal' ||
				row.panelKind === 'server-desktop' ||
				row.serverId !== currentServerId
			)
				return;
			// A file or folder panel has no session for the dashboard path to
			// activate, so it is brought to the front by its panel id.
			activatePanelInProject(row.projectId, row.panelId, row.folderId);
		},
		[activateDashboardRow, activatePanelInProject, currentServerId],
	);
	/**
	 * Editing a panel from the switcher names the panel rather than relying
	 * on it having become active: a project whose dockview does not hold that
	 * panel ignores the event, so exactly one panel answers and no ordering
	 * between activation and edit has to hold. That also draws the same line
	 * the hidden tab strip drew — it only ever showed this window's own panels,
	 * so a row on another server activates, as a press always did, and its
	 * editor opens once this window is working in that server.
	 */
	const editCompactSwitcherPanel = useCallback(
		(row: CompactSwitcherPanelRow) => {
			activateCompactSwitcherPanel(row);
			window.dispatchEvent(
				new CustomEvent('terminay-edit-terminal', {
					detail: { panelId: row.panelId },
				}),
			);
		},
		[activateCompactSwitcherPanel],
	);
	/**
	 * Close is the path the hidden tab already used: terminals go through
	 * `terminay-request-close-terminal`, files and folders through
	 * `terminay-request-close-file`, both of which land in requestClosePanel.
	 * A row on another server activates first, the same as create and edit.
	 */
	const closeCompactSwitcherPanel = useCallback(
		(row: CompactSwitcherPanelRow) => {
			if (row.serverId !== currentServerId) {
				activateCompactSwitcherPanel(row);
				return;
			}
			if (row.panelKind === 'terminal' && row.sessionId !== undefined) {
				window.dispatchEvent(
					new CustomEvent('terminay-request-close-terminal', {
						detail: { panelId: row.panelId, sessionId: row.sessionId },
					}),
				);
				return;
			}
			window.dispatchEvent(
				new CustomEvent('terminay-request-close-file', {
					detail: { panelId: row.panelId },
				}),
			);
		},
		[activateCompactSwitcherPanel, currentServerId],
	);
	/**
	 * A switcher create is the project's own new-terminal command, so the
	 * terminal it makes is shown and focused like any other. The workspace of a
	 * project that was just selected may mount a frame or more later, so the
	 * dispatch waits for its handle rather than dropping the request.
	 */
	const createTerminalInProject = useCallback((projectId: string) => {
		const startedAt = performance.now();
		const dispatch = () => {
			const workspace = commandWorkspace(projectId);
			if (workspace) {
				void workspace.executeCommand('new-terminal');
				return;
			}
			if (performance.now() - startedAt >= 1_000) return;
			window.requestAnimationFrame(dispatch);
		};
		dispatch();
	}, [commandWorkspace]);
	/**
	 * Creating in a project the window is not working in means going to its
	 * server first; the intent is held until that binding lands, the same way a
	 * cross-server tab activation waits for its projects to arrive.
	 */
	const createCompactSwitcherTerminal = useCallback(
		(group: CompactSwitcherProjectGroup) => {
			if (group.serverId !== currentServerId) {
				pendingCompactTerminalRef.current = {
					projectId: group.projectId,
					serverId: group.serverId,
				};
				activateAnotherServer(group.serverId, group.projectId);
				return;
			}
			activateProject(group.projectId);
			window.requestAnimationFrame(() => {
				createTerminalInProject(group.projectId);
			});
		},
		[
			activateAnotherServer,
			activateProject,
			createTerminalInProject,
			currentServerId,
		],
	);
	useEffect(() => {
		const pending = pendingCompactTerminalRef.current;
		if (pending === null || pending.serverId !== currentServerId) return;
		if (!projects.some((project) => project.id === pending.projectId)) return;
		pendingCompactTerminalRef.current = null;
		activateProject(pending.projectId);
		window.requestAnimationFrame(() => {
			createTerminalInProject(pending.projectId);
		});
	}, [activateProject, createTerminalInProject, currentServerId, projects]);
	/**
	 * A create from the compact drawer: in the folder it names, with the
	 * launcher it names. Another server's project is reached by going there,
	 * and only its default shell is this window's to start (design 3a).
	 */
	const createCompactTerminal = useCallback(
		(
			group: CompactSwitcherProjectGroup,
			folder: CompactSwitcherFolderGroup | undefined,
			launcherId: string,
		) => {
			if (group.serverId !== currentServerId || folder === undefined) {
				createCompactSwitcherTerminal(group);
				return;
			}
			rememberCompactLauncher(group.serverId, launcherId);
			setCompactLauncherVersion((version) => version + 1);
			if (launcherId === COMPACT_SHELL_LAUNCHER)
				newTerminalInFolder(group.projectId, folder.folderId);
			else launchTerminalInFolder(group.projectId, folder.folderId, launcherId);
		},
		[
			createCompactSwitcherTerminal,
			currentServerId,
			launchTerminalInFolder,
			newTerminalInFolder,
		],
	);
	/**
	 * A folder context-menu entry chosen in the drawer runs in that folder's
	 * own workspace, brought to the front first so whatever it asks — a delete
	 * confirmation, a rename — is shown over the folder it is about.
	 */
	const runCompactFolderAction = useCallback(
		(
			group: CompactSwitcherProjectGroup,
			folder: CompactSwitcherFolderGroup,
			action: FolderMenuActionId,
		) => {
			if (group.serverId !== currentServerId) return;
			// The drawer's menu was a sheet, so what it opens is placed mid-window.
			const origin = {
				at: {
					x: Math.round(window.innerWidth / 2),
					y: Math.round(window.innerHeight / 3),
				},
			};
			runInFolderWorkspace(group.projectId, folder.folderId, (workspace) =>
				workspace.folderMenu(folder.folderId)?.run(action, origin),
			);
		},
		[currentServerId, runInFolderWorkspace],
	);
	const reportCompactError = useCallback(
		(projectId: string, message: string) =>
			commandWorkspace(projectId)?.reportError(message),
		[commandWorkspace],
	);
	/** The order is the server's; the drawer shows it once committed. */
	const reorderCompactFolders = useCallback(
		(group: CompactSwitcherProjectGroup, folderIds: readonly string[]) => {
			const store = terminalClientContext?.workspaceSnapshotStore;
			if (store === undefined || group.serverId !== currentServerId) return;
			void store
				.reorderFolders({
					projectId: group.projectId,
					folderIds: [...folderIds],
				})
				.catch((error: unknown) =>
					reportCompactError(
						group.projectId,
						`Unable to reorder the folders: ${error instanceof Error ? error.message : String(error)}`,
					),
				);
		},
		[
			currentServerId,
			reportCompactError,
			terminalClientContext?.workspaceSnapshotStore,
		],
	);
	/**
	 * A folder's panels in a new order, committed as a dropped tab commits it.
	 * The server orders only the panels it holds, so a panel only this device
	 * knows is left out and any the drawer did not list keep their place last.
	 */
	const reorderCompactPanels = useCallback(
		(
			group: CompactSwitcherProjectGroup,
			folder: CompactSwitcherFolderGroup,
			panelIds: readonly string[],
		) => {
			const store = terminalClientContext?.workspaceSnapshotStore;
			const canonical = store?.snapshot?.folders[folder.folderId]?.panelIds;
			if (
				store === undefined ||
				canonical === undefined ||
				group.serverId !== currentServerId
			)
				return;
			const listed = panelIds.filter((panelId) => canonical.includes(panelId));
			const order = [
				...listed,
				...canonical.filter((panelId) => !listed.includes(panelId)),
			];
			if (order.every((panelId, index) => panelId === canonical[index])) return;
			void store
				.reorderPanels({
					projectId: group.projectId,
					folderId: folder.folderId,
					panelIds: order,
				})
				.catch((error: unknown) =>
					reportCompactError(
						group.projectId,
						error instanceof Error
							? error.message
							: 'Unable to reorder these tabs on the server.',
					),
				);
		},
		[
			currentServerId,
			reportCompactError,
			terminalClientContext?.workspaceSnapshotStore,
		],
	);
	const compactRememberedLauncher = useMemo(() => {
		// Read again whenever this device remembers a new choice.
		void compactLauncherVersion;
		return recallCompactLauncher(
			currentServerId,
			terminalLaunchers.map((launcher) => launcher.id),
		);
	}, [compactLauncherVersion, currentServerId, terminalLaunchers]);
	const dashboardGroups = useMemo(
		() => buildCrossServerDashboardGroups(dashboardSources),
		[dashboardSources],
	);
	const compactHomeSections = useMemo<readonly CompactHomeSectionItem[]>(() => {
		// What the Tabs section lists, terminals elsewhere included.
		const tabCount = dashboardGroups.reduce(
			(total, group) => total + group.row.panels.length,
			0,
		);
		const summaries: Record<HomeSection, string> = {
			home: 'Overview of every project',
			whatsNew: whatsNew.unread
				? 'New post: see what changed this month'
				: 'What changed in Terminay each month',
			tabs: `${tabCount} ${tabCount === 1 ? 'tab' : 'tabs'} open`,
			bots: 'Bots and their sessions',
			automations: 'Scheduled and triggered runs',
			workflows: 'Checklists agents work through',
			recordings: 'Saved terminal recordings',
			pullRequests: 'Pull requests on your forges',
			issues: 'Issues on your forges',
		};
		return HOME_SECTIONS.filter(
			(section) => !hiddenHomeSections.has(section),
		).map((section) => ({
			section,
			summary: summaries[section],
		}));
	}, [dashboardGroups, hiddenHomeSections, whatsNew.unread]);
	const activateDashboardAgent = useCallback(
		(serverId: string, projectId: string, agent: DashboardAgent) => {
			// External agents run outside Terminay: nothing to activate.
			if (agent.external) return;
			// An agent in a terminal elsewhere is reached as its terminal is.
			if (
				serverId === currentServerId &&
				elsewhereRef.current?.placement[projectId] !== undefined
			) {
				const entry = findElsewhereAgentPanel(
					elsewhereRef.current,
					projectId,
					agent,
				);
				if (entry === undefined) return;
				activateDashboardRow(serverId, {
					agents: [],
					color: entry.color,
					emoji: entry.emoji,
					isAgentStatus: entry.isAgentStatus,
					kind: 'panel',
					panelId: entry.panelId,
					panelKind: entry.kind,
					projectId,
					status: 'idle',
					title: entry.title,
					...(entry.sessionId === undefined
						? {}
						: { sessionId: entry.sessionId }),
				});
				return;
			}
			if (activateAnotherServer(serverId, projectId)) return;
			applyDashboardActivation(
				resolveAgentActivation(
					agent,
					projectId,
					projectsRef.current,
					inventoryByProject,
				),
			);
		},
		[
			activateAnotherServer,
			activateDashboardRow,
			applyDashboardActivation,
			currentServerId,
			inventoryByProject,
			projectsRef,
		],
	);
	// A bookmark opens its message in its bot's chat, and a thread bookmark
	// its thread; a bookmark of a bot since deleted does nothing.
	const openBookmark = useCallback(
		(
			serverId: string,
			bookmark: Readonly<{ botId: string; messageId: string; thread: boolean }>,
		) => {
			const bots = serverBots.get(serverId)?.bots;
			if (!bots?.some((bot) => bot.id === bookmark.botId)) return;
			selectHome();
			openInHome({
				kind: 'bot',
				serverId,
				botId: bookmark.botId,
				mode: 'chat',
				messageId: bookmark.messageId,
				openThread: bookmark.thread,
				focusNonce: Date.now(),
			});
		},
		[openInHome, selectHome, serverBots],
	);
	// A search result is a place to go: it opens the thing it names, exactly
	// as activating it in the Tabs or Automations section would.
	const chooseHomeSearchResult = useCallback(
		(result: HomeSearchResult) => {
			switch (result.kind) {
				case 'section':
					openHomeSection(result.section);
					return;
				case 'project':
				case 'panel':
					activateDashboardRow(result.serverId, result.row);
					return;
				case 'agent':
					activateDashboardAgent(result.serverId, result.projectId, result.agent);
					return;
				case 'bot':
					// As the bot's row in Home's sidebar does: its chat tab.
					selectHome();
					openInHome({
						kind: 'bot',
						serverId: result.serverId,
						botId: result.botId,
					});
					return;
				case 'bookmark':
					openBookmark(result.serverId, result);
					return;
				case 'automation':
					openAutomationsFromOverview({
						kind: 'automation',
						serverId: result.serverId,
						automationId: result.automationId,
					});
					return;
			}
		},
		[
			activateDashboardAgent,
			activateDashboardRow,
			openAutomationsFromOverview,
			openBookmark,
			openHomeSection,
			openInHome,
			selectHome,
		],
	);
	const placeServerLabels = useMemo(() => {
		const labels = new Map(
			dashboardSources.map((source) => [
				source.serverId,
				source.serverLabel ?? source.serverId,
			]),
		);
		// A server that serves bots names its bots' places too.
		for (const server of serverBots.values())
			if (!labels.has(server.serverId))
				labels.set(server.serverId, server.label);
		return labels;
	}, [dashboardSources, serverBots]);
	// The places the Command Bar offers for what has been typed: nothing until
	// something is.
	const searchPlaces = useCallback(
		(query: string) =>
			commandBarPlaceItems(
				searchHome(
					dashboardGroups,
					homeSearchAutomations,
					query,
					homeSearchBots,
					homeSearchBookmarks,
				),
				chooseHomeSearchResult,
				placeServerLabels,
			),
		[
			chooseHomeSearchResult,
			dashboardGroups,
			homeSearchAutomations,
			homeSearchBookmarks,
			homeSearchBots,
			placeServerLabels,
		],
	);
	// Bot messages for the Command Bar: every attached server that searches
	// its bots' logs itself (ADR-0191). Choosing one opens the bot's chat on
	// that message, as a notification opens the bot's chat.
	const messageSearchClients = useRef(
		new WeakMap<object, BotMessagesClient>(),
	);
	const messageSearchServers = useMemo(() => {
		const servers: CommandBarMessageServer[] = [];
		for (const server of serverBots.values()) {
			if (server.messageSearchSupported !== true) continue;
			let client = messageSearchClients.current.get(server.transport);
			if (client === undefined) {
				client = new BotMessagesClient(server.transport as never);
				messageSearchClients.current.set(server.transport, client);
			}
			const messages = client;
			servers.push({
				serverId: server.serverId,
				label: placeServerLabels.get(server.serverId) ?? server.label,
				namesServer: placeServerLabels.size > 1,
				botNames: new Map(server.bots.map((bot) => [bot.id, bot.name])),
				search: (query, options) => messages.search(query, options),
			});
		}
		return servers;
	}, [placeServerLabels, serverBots]);
	// Handed out once for the life of the window, like searchPlacesNow: bot
	// activity changes the servers above often, and must not re-render every
	// workspace. The Command Bar reads them as it searches.
	const messageSearchServersRef = useRef(messageSearchServers);
	messageSearchServersRef.current = messageSearchServers;
	const openMessageRef = useRef(
		(_target: Parameters<CommandBarMessageSearch['open']>[0]) => {},
	);
	openMessageRef.current = ({ serverId, botId, messageId }) => {
		selectHome();
		openInHome({ kind: 'bot', serverId, botId, mode: 'chat', messageId });
	};
	const commandBarMessageSearch = useMemo<CommandBarMessageSearch>(
		() => ({
			servers: () => messageSearchServersRef.current,
			open: (target) => openMessageRef.current(target),
		}),
		[],
	);
	// A workspace searches when a person types. It is handed one function
	// for the life of the window, which searches the places as they are then,
	// so that the places changing is not a reason to render every workspace.
	const searchPlacesRef = useRef(searchPlaces);
	searchPlacesRef.current = searchPlaces;
	const searchPlacesNow = useCallback(
		(query: string) => searchPlacesRef.current(query),
		[],
	);
	const closeViewCommandBar = useCallback(
		() => setIsViewCommandBarOpen(false),
		[],
	);
	const searchViewPlaces = useCallback(
		(query: string) =>
			searchPlaces(query).map((place) => ({
				...place,
				onSelect: () => {
					setIsViewCommandBarOpen(false);
					place.onSelect();
				},
			})),
		[searchPlaces],
	);

	// The compact row's only route into the command set. It takes the same
	// dispatch as the accelerator and the native menu rather than reaching for
	// the launcher state directly, so there stays one definition of what
	// opening the Command Bar means.
	const openCompactCommandBar = useCallback(() => {
		void executeCommandOnActiveProject('open-command-bar');
	}, [executeCommandOnActiveProject]);

	const activateTerminalFromOverview = useCallback(
		(item: TerminalActivityOverviewItem) => {
			// An upgrade outcome is its own news; there is nothing to go to.
			// A saved file is reached only through its own actions.
			if (item.serverUpgrade !== undefined || item.savedFile !== undefined)
				return;
			setIsActivityMenuOpen(false);
			if (item.bot !== undefined) {
				// The bot's tab, in Chat, on the server that published the row.
				// Showing Chat is what acknowledges its posts.
				selectHome();
				openInHome({
					kind: 'bot',
					serverId: item.bot.serverId,
					botId: item.bot.botId,
					mode: 'chat',
				});
				return;
			}
			activatePanelInProject(item.projectId, item.panelId);
		},
		[activatePanelInProject, openInHome, selectHome],
	);

	// Dismissing is the acknowledgement selecting the tab would report, routed
	// to the workspace that owns the terminal; nothing is selected or activated.
	const dismissNotification = useCallback(
		(item: TerminalActivityOverviewItem) => {
			if (item.serverUpgrade !== undefined) {
				serverUpgrades.dismissNotice(item.serverUpgrade.id);
				return;
			}
			// A saved file lives in this window only (ADR-0203): no server is told.
			if (item.savedFile !== undefined) {
				savedFileNotifications.dismiss(item.savedFile.id);
				return;
			}
			if (item.notificationId !== undefined && notificationClient !== undefined) {
				// The server removes exactly this notification: an activity one by
				// acknowledging its terminal, one a process sent by itself, a bot's
				// by acknowledging the posts it covers.
				void notificationClient
					.dismiss(
						item.bot === undefined
							? {
									id: item.notificationId,
									projectId: item.projectId,
									sessionId: item.sessionId,
								}
							: {
									id: item.notificationId,
									botId: item.bot.botId,
									throughSequence: item.bot.throughSequence,
								},
					)
					.catch(() => undefined);
				return;
			}
			if (item.bot !== undefined) return;
			const workspace = workspaceOfPanel(item.projectId, item.panelId);
			workspace?.acknowledgeTerminal(item.sessionId);
		},
		[notificationClient, serverUpgrades.dismissNotice, workspaceOfPanel],
	);
	// A banner the user opened names a terminal. Selecting it is what clears
	// its notification, exactly as activating its row in the list does.
	// The banner came from the session's own server, so its identifiers name a
	// terminal there and are looked up only among that server's terminals.
	const inventoryByProjectForTargetRef = useRef(inventoryByProject);
	inventoryByProjectForTargetRef.current = inventoryByProject;
	const workingInSessionServerRef = useRef(workingInSessionServer);
	workingInSessionServerRef.current = workingInSessionServer;
	// A banner opened while an attached server's tab is active, held until the
	// window is back on the session's server and the terminal has arrived.
	const heldNotificationTargetRef = useRef<HeldNotificationTarget | null>(null);
	const selectNotificationPanel = useCallback(
		(projectId: string, panelId: string) => {
			setIsActivityMenuOpen(false);
			activatePanelInProject(projectId, panelId);
		},
		[activatePanelInProject],
	);
	const sessionServerIdRef = useRef(sessionServerId);
	sessionServerIdRef.current = sessionServerId;
	useEffect(() => {
		if (sessionNotifications === undefined) return;
		return sessionNotifications.subscribeNotificationTarget((target) => {
			heldNotificationTargetRef.current = null;
			if (workingInSessionServerRef.current) {
				const panel = findNotificationTargetPanel(
					inventoryByProjectForTargetRef.current,
					target,
				);
				// A terminal that has since closed leaves the selection as it is.
				if (panel === undefined) return;
				selectNotificationPanel(panel.projectId, panel.panelId);
				return;
			}
			// Go back to the session's server first, as a cross-server tab
			// activation does, and select the terminal once it is there.
			heldNotificationTargetRef.current = {
				target,
				until: Date.now() + HELD_NOTIFICATION_TARGET_MS,
			};
			pendingServerActivationRef.current = {
				serverId: sessionServerIdRef.current,
				projectId: target.projectId,
			};
			setRequestedServerId(undefined);
		});
	}, [selectNotificationPanel, sessionNotifications]);
	useEffect(() => {
		const held = heldNotificationTargetRef.current;
		if (held === null) return;
		const step = stepHeldNotificationTarget(held, {
			now: Date.now(),
			workingInSessionServer,
			projectIds,
			inventoryByProject,
		});
		if (step.kind === 'wait') return;
		heldNotificationTargetRef.current = null;
		if (step.kind === 'select')
			selectNotificationPanel(step.projectId, step.panelId);
	}, [
		inventoryByProject,
		projectIds,
		selectNotificationPanel,
		workingInSessionServer,
	]);

	const dismissAllNotifications = useCallback(() => {
		for (const item of terminalActivityItems.notifications)
			dismissNotification(item);
	}, [dismissNotification, terminalActivityItems.notifications]);

	useEffect(() => {
		const unsubscribeCommand = subscribeAppCommands?.(
			executeCommandOnActiveProject,
		);

		return () => {
			unsubscribeCommand?.();
		};
	}, [executeCommandOnActiveProject, subscribeAppCommands]);

	// A host that draws its menu in-page has no accelerator to lean on for a
	// command that ships unbound, and synthesising a keystroke for one would
	// invent a binding the user never chose. It names the command instead, and
	// lands on the same dispatch the native menu and the accelerator take.
	useEffect(() => {
		const onHostCommand = (event: Event) => {
			const { command } = (event as CustomEvent<{ command: AppCommand }>)
				.detail;
			if (!command) return;
			void executeCommandOnActiveProject(command);
		};
		window.addEventListener('terminay-app-command', onHostCommand);
		return () => {
			window.removeEventListener('terminay-app-command', onHostCommand);
		};
	}, [executeCommandOnActiveProject]);

	useEffect(() => {
		let isMounted = true;

		let timeoutId: number | undefined;

		// The host paces its own network checks and downloads in the background;
		// this only reads its status, often while a download is in progress.
		const refreshUpdateStatus = async () => {
			let status: AppUpdateStatus | null = null;
			try {
				status = await checkForAppUpdate();
			} catch {
				status = null;
			}
			if (!isMounted) return;
			if (status) setAppUpdateStatus(status);
			const isBusy =
				status?.state === 'checking' || status?.state === 'downloading';
			window.clearTimeout(timeoutId);
			timeoutId = window.setTimeout(
				() => void refreshUpdateStatus(),
				isBusy ? 5_000 : 5 * 60 * 1000,
			);
		};

		void refreshUpdateStatus();
		const unsubscribe = subscribeAppUpdateStatusChanged(
			() => void refreshUpdateStatus(),
		);

		return () => {
			isMounted = false;
			unsubscribe();
			window.clearTimeout(timeoutId);
		};
	}, []);

	// The overview layout is a server setting of the server this window works
	// in (ADR-0101); edits are saved in order and a failed save rolls back.
	const saveHomeDashboard = useCallback(
		async (layout: HomeDashboardSettings) => {
			const nextSettings = { ...settingsRef.current, homeDashboard: layout };
			settingsRef.current = nextSettings;
			const updated = await settingsClient.update<typeof nextSettings>(
				nextSettings as unknown as JsonValue,
			);
			settingsRef.current = updated;
			return updated.homeDashboard;
		},
		[settingsClient],
	);
	const homeDashboard = useHomeDashboardLayout(
		settings.homeDashboard,
		saveHomeDashboard,
	);
	const homeRecordings = useHomeRecordings(
		automationSectionServers.find(
			(server) => server.serverId === currentServerId,
		),
		isHomeSelected,
	);
	// An overview row names a panel by server, project, and id. It is resolved
	// now, so a row drawn before its panel closed activates nothing.
	const activatePanelFromOverview = useCallback(
		(
			serverId: string,
			projectId: string,
			panelId: string,
			sessionId?: string,
		) => {
			const here = serverId === currentServerId;
			const entry = here
				? (inventoryByProject[projectId]?.find(
						(item) => item.panelId === panelId,
					) ?? findElsewherePanel(elsewhereRef.current, projectId, panelId))
				: undefined;
			if (here && entry === undefined) return;
			const session = sessionId ?? entry?.sessionId;
			activateDashboardRow(serverId, {
				agents: [],
				color: entry?.color ?? '',
				emoji: entry?.emoji ?? '',
				isAgentStatus: entry?.isAgentStatus ?? false,
				kind: 'panel',
				panelId,
				panelKind: entry?.kind ?? 'terminal',
				projectId,
				status: 'idle',
				title: entry?.title ?? '',
				...(session === undefined ? {} : { sessionId: session }),
				...(entry?.folderId === undefined ? {} : { folderId: entry.folderId }),
			});
			// A file or folder panel has no session for that path to activate.
			if (entry !== undefined && entry.kind !== 'terminal')
				activatePanelInProject(projectId, panelId, entry.folderId);
		},
		[
			activateDashboardRow,
			activatePanelInProject,
			currentServerId,
			inventoryByProject,
		],
	);
	const openBotWorkflows = useCallback(
		(serverId: string, botId: string) => {
			selectHome();
			openInHome({
				kind: 'bot',
				serverId,
				botId,
				mode: 'configure',
				configTab: 'workflows',
			});
		},
		[openInHome, selectHome],
	);
	const homeOverviewActions = useMemo<HomeWidgetActions>(
		() => ({
			onOpenTabs: () => openHomeSection('tabs'),
			onOpenAutomations: openAutomationsFromOverview,
			onActivatePanel: activatePanelFromOverview,
			onActivateAgent: activateDashboardAgent,
			onOpenBot: (serverId, botId, sessionId) => {
				selectHome();
				// With a session waiting on the user, this opens the bot's settings
				// tab on that session.
				openInHome({ kind: 'bot', serverId, botId, sessionId });
			},
			onOpenBotWorkflows: openBotWorkflows,
			onOpenBookmark: openBookmark,
			onActivateNotification: activateTerminalFromOverview,
			onDismissNotification: dismissNotification,
			onDismissAllNotifications: dismissAllNotifications,
			onOpenRecording: (recordingId) => {
				selectHome();
				openInHome({ kind: 'recording', serverId: currentServerId, recordingId });
			},
			onOpenSettings: (categoryId) =>
				void auxiliaryRouteController.openSettings(categoryId),
			quickActions: {
				onNewProject: () => void createServerProject(),
				onNewBot: () => {
					openHomeSection('bots');
					requestNewBot();
				},
				onNewAutomation: () => openAutomationsFromOverview({ kind: 'create' }),
				onOpenCommandBar: () => setIsViewCommandBarOpen(true),
				onOpenSettings: () => void auxiliaryRouteController.openSettings(),
				shortcuts: {
					newProject: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'new-project',
						isMac,
					),
					commandBar: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'open-command-bar',
						isMac,
					),
					settings: getCommandShortcutLabel(
						settings.keyboardShortcuts,
						'open-settings',
						isMac,
					),
				},
			},
		}),
		[
			activateDashboardAgent,
			activatePanelFromOverview,
			activateTerminalFromOverview,
			auxiliaryRouteController,
			createServerProject,
			currentServerId,
			dismissAllNotifications,
			dismissNotification,
			isMac,
			openAutomationsFromOverview,
			openBookmark,
			openHomeSection,
			openInHome,
			selectHome,
			settings.keyboardShortcuts,
		],
	);

	const [hasShownHome, setHasShownHome] = useState(isHomeSelected);
	if (isHomeSelected && !hasShownHome) setHasShownHome(true);
	const renderHomeSection = useCallback(
		(section: HomeComposedSection, isVisible: boolean) =>
			section === 'pullRequests' || section === 'issues' ? (
				forgeClient === undefined ? (
					<FeatureUnavailableState reason="This server does not offer pull requests and issues." />
				) : (
					<ForgeHomeSection
						client={forgeClient}
						kind={section === 'pullRequests' ? 'pullRequest' : 'issue'}
						environment={forgeEnvironment}
						sources={forgeSources}
						{...(forgeFocus === undefined ? {} : { focus: forgeFocus })}
						visible={isVisible}
						onOpenItem={openForgeItemInHome}
					/>
				)
			) : section === 'workflows' ? (
				<WorkflowsHome
					rows={workflowRows}
					loading={workflowsLoading}
					onOpen={(row) => {
						if (row.botId !== undefined)
							openBotWorkflows(row.serverId, row.botId);
						else if (row.panel !== undefined)
							activateDashboardRow(row.serverId, row.panel);
					}}
					onDelete={async (row) => {
						const client = serverWorkflows.get(row.serverId)?.client;
						if (client === undefined) throw new Error('server unavailable');
						await client.removeById(row.view.id);
					}}
					onOpenPullRequest={(url) => void openExternalUrl(url)}
					onOpenSettings={() =>
						void auxiliaryRouteController.openSettings('workflows')
					}
				/>
			) : section === 'home' ? (
				<HomeOverview
					actions={homeOverviewActions}
					layout={homeDashboard.layout}
					layoutSaveFailed={homeDashboard.saveFailed}
					now={automationClock}
					onLayoutChange={homeDashboard.change}
					overview={homeOverview}
					recordings={homeRecordings}
				/>
			) : (
				<WorkspaceDashboard
					onActivate={activateDashboardRow}
					onActivateAgent={activateDashboardAgent}
					sources={dashboardSources}
				/>
			),
		[
			activateDashboardAgent,
			activateDashboardRow,
			automationClock,
			auxiliaryRouteController,
			dashboardSources,
			forgeClient,
			forgeEnvironment,
			forgeFocus,
			forgeSources,
			homeDashboard.change,
			homeDashboard.layout,
			homeDashboard.saveFailed,
			homeOverview,
			homeOverviewActions,
			homeRecordings,
			openAutomationsFromOverview,
			openBotWorkflows,
			openForgeItemInHome,
			openHomeSection,
			serverWorkflows,
			workflowRows,
			workflowsLoading,
		],
	);
	// The commands that are the workspace view's own. None needs a project, so
	// these are what the Command Bar lists with Home in front or with no
	// project in the window.
	const isDesktopHost = useIsDesktopHost();
	const viewCommands = useMemo<readonly CommandBarItem[]>(() => {
		const run = (work: () => void) => () => {
			setIsViewCommandBarOpen(false);
			work();
		};
		return [
			{
				group: 'Workspace',
				icon: <FolderPlus size={18} strokeWidth={2.1} />,
				id: 'new-project',
				title: 'New project',
				description: 'Open a new project in this window.',
				searchText: `new project create open ${getCommandShortcut(settings.keyboardShortcuts, 'new-project')}`,
				shortcutLabel: getCommandShortcutLabel(
					settings.keyboardShortcuts,
					'new-project',
					isMac,
				),
				onSelect: run(() => void createServerProject()),
			},
			{
				group: 'Workspace',
				icon: <Workflow size={18} strokeWidth={2.1} />,
				id: 'new-automation',
				title: 'New automation',
				description: 'Run something on a schedule or when something happens.',
				searchText: 'new automation create schedule trigger cron',
				onSelect: run(() => openAutomationsFromOverview({ kind: 'create' })),
			},
			{
				group: 'Workspace',
				icon: <BotIcon size={18} strokeWidth={2.1} />,
				id: 'new-bot',
				title: 'New bot',
				description: 'Make a bot that works on your behalf.',
				searchText: 'new bot create agent assistant',
				onSelect: run(() => {
					openHomeSection('bots');
					requestNewBot();
				}),
			},
			{
				group: 'Workspace',
				icon: <LayoutDashboard size={18} strokeWidth={2.1} />,
				id: 'show-dashboard',
				title: 'Show tabs',
				description: 'See every project and tab in this workspace, in Home.',
				searchText: `show dashboard home overview projects tabs status at a glance ${getCommandShortcut(settings.keyboardShortcuts, 'show-dashboard')}`,
				shortcutLabel: getCommandShortcutLabel(
					settings.keyboardShortcuts,
					'show-dashboard',
					isMac,
				),
				onSelect: run(() => openHomeSection('tabs')),
			},
			{
				group: 'Workspace',
				icon: <ListChecks size={18} strokeWidth={2.1} />,
				id: 'show-workflows',
				title: 'Show workflows',
				description: 'See every workflow and what needs you, in Home.',
				searchText: 'show workflows home checklist steps progress needs you',
				onSelect: run(() => openHomeSection('workflows')),
			},
			{
				group: 'Workspace',
				icon: <History size={18} strokeWidth={2.1} />,
				id: 'open-recordings',
				title: 'Show recordings',
				description: 'Browse and replay saved terminal recordings in Home.',
				searchText: `open recordings timeline terminal replay asciinema cast history ${getCommandShortcut(settings.keyboardShortcuts, 'open-recordings')}`,
				shortcutLabel: getCommandShortcutLabel(
					settings.keyboardShortcuts,
					'open-recordings',
					isMac,
				),
				onSelect: run(() => openHomeSection('recordings')),
			},
			{
				group: 'Workspace',
				icon: <Sidebar size={18} strokeWidth={2.1} />,
				id: 'toggle-home-sidebar',
				title: isHomeSidebarVisible ? 'Hide sidebar' : 'Show sidebar',
				description: 'Show or hide the Home sidebar.',
				searchText: `toggle sidebar show hide home sections ${getCommandShortcut(settings.keyboardShortcuts, 'toggle-file-explorer-sidebar')}`,
				shortcutLabel: getCommandShortcutLabel(
					settings.keyboardShortcuts,
					'toggle-file-explorer-sidebar',
					isMac,
				),
				onSelect: run(() => {
					selectHome();
					if (!isCompactChrome) toggleHomeSidebar();
				}),
			},
			{
				group: 'Workspace',
				icon: <PanelBottom size={18} strokeWidth={2.1} />,
				id: 'toggle-status-bar',
				title: isStatusBarVisible ? 'Hide status bar' : 'Show status bar',
				description: 'Show or hide the status bar at the bottom of the window.',
				searchText: `toggle status bar show hide ${getCommandShortcut(settings.keyboardShortcuts, 'toggle-status-bar')}`,
				shortcutLabel: getCommandShortcutLabel(
					settings.keyboardShortcuts,
					'toggle-status-bar',
					isMac,
				),
				onSelect: run(toggleStatusBar),
			},
			{
				group: 'Workspace',
				icon: <Settings size={18} strokeWidth={2.1} />,
				id: 'open-settings',
				title: 'Show settings',
				description: 'Change how Terminay looks and behaves.',
				searchText: `open settings preferences ${getCommandShortcut(settings.keyboardShortcuts, 'open-settings')}`,
				shortcutLabel: getCommandShortcutLabel(
					settings.keyboardShortcuts,
					'open-settings',
					isMac,
				),
				onSelect: run(() => void auxiliaryRouteController.openSettings()),
			},
			...(isDesktopHost
				? [
						{
							group: 'Workspace',
							icon: <ArrowLeftRight size={18} strokeWidth={2.1} />,
							id: 'open-import-export',
							title: 'Show import & export',
							description:
								'Copy macros, workflows, profiles, automations, and settings between servers.',
							searchText: `import export copy sync servers remotes bundle ${getCommandShortcut(settings.keyboardShortcuts, 'open-import-export')}`,
							shortcutLabel: getCommandShortcutLabel(
								settings.keyboardShortcuts,
								'open-import-export',
								isMac,
							),
							onSelect: run(
								() => void auxiliaryRouteController.openSettings('import-export'),
							),
						} satisfies CommandBarItem,
					]
				: []),
		];
	}, [
		isDesktopHost,
		auxiliaryRouteController,
		createServerProject,
		isCompactChrome,
		isHomeSidebarVisible,
		isMac,
		isStatusBarVisible,
		openAutomationsFromOverview,
		openHomeSection,
		selectHome,
		settings.keyboardShortcuts,
		toggleHomeSidebar,
		toggleStatusBar,
	]);

	// A project workspace owns the keyboard while it is on screen. When none is —
	// the dashboard is showing, or this view holds no projects — the workspace
	// view answers for the commands that are its own rather than a project's.
	// A project is presented by one workspace per folder: the folder this
	// device has selected, and every folder that holds a panel. An empty folder
	// nobody is looking at has none, so a repository with dozens of worktrees
	// costs what its open folders cost.
	const mountedFoldersRef = useRef(new Map<string, ReadonlySet<string>>());
	const nextMountedFolders = new Map<string, ReadonlySet<string>>();
	const projectFolderWorkspaces = projects.map((project) => {
		const canonical = workspaceSnapshot?.projects[project.id];
		const folders = workspaceSnapshot?.folders ?? NO_WORKSPACE_FOLDERS;
		const remembered = rememberedFolderId(project.id);
		const mounted = foldersToMount({
			projectId: project.id,
			project: canonical,
			folders,
			rememberedFolderId: remembered,
			mounted: mountedFoldersRef.current.get(project.id) ?? NO_MOUNTED_FOLDERS,
			holdsLocalPanels: (folderId) =>
				(inventoryByFolder[project.id]?.[folderId]?.length ?? 0) > 0,
		});
		nextMountedFolders.set(project.id, new Set(mounted.map(({ id }) => id)));
		return {
			project,
			folders: mounted,
			selectedFolderId: commandFolderId(canonical, folders, remembered),
		};
	});
	mountedFoldersRef.current = nextMountedFolders;

	// A project awaiting its start choice draws no workspace to take the
	// window's shortcuts, so they are taken here as they are on Home.
	const hasActiveProjectWorkspace =
		!isHomeSelected &&
		projects.some((project) => project.id === activeProjectId) &&
		!projectAwaitsStartChoice(workspaceSnapshot, activeProjectId);

	useEffect(() => {
		if (hasActiveProjectWorkspace) return;

		const onKeyDown = (event: KeyboardEvent) => {
			if (event.defaultPrevented) return;
			const command = findCommandForKeyboardEvent(
				event,
				settings.keyboardShortcuts,
				isMac,
			);
			if (
				command !== 'new-project' &&
				command !== 'show-dashboard' &&
				command !== 'open-recordings' &&
				command !== 'toggle-status-bar' &&
				command !== 'open-command-bar' &&
				command !== 'close-active' &&
				!(isHomeSelected && command === 'toggle-file-explorer-sidebar')
			)
				return;
			event.preventDefault();
			event.stopPropagation();
			if (!event.repeat) void executeCommandOnActiveProject(command);
		};

		window.addEventListener('keydown', onKeyDown, true);
		return () => {
			window.removeEventListener('keydown', onKeyDown, true);
		};
	}, [
		executeCommandOnActiveProject,
		hasActiveProjectWorkspace,
		isHomeSelected,
		isMac,
		settings.keyboardShortcuts,
	]);

	const failedProjectCreation =
		pendingProjectCreation?.tab.creationStatus === 'failed'
			? pendingProjectCreation
			: null;
	// The failed tab is in front only while it is the selected one. Every
	// other tab and Home stay selectable, and selecting one shows it.
	const isPendingProjectFailure =
		failedProjectCreation !== null &&
		!isHomeSelected &&
		failedCreationSelectedOver === activeProjectId;
	const activeProject = isPendingProjectFailure
		? null
		: (projects.find((project) => project.id === activeProjectId) ?? null);
	// Where the compact switcher's create bar will put a terminal: the project in
	// front and the folder this device shows in it.
	const compactSwitcherFrontFolderId =
		activeProject === null
			? undefined
			: projectFolderWorkspaces.find(
					({ project }) => project.id === activeProject.id,
				)?.selectedFolderId;
	const compactSwitcherFrontFolder =
		compactSwitcherFrontFolderId === undefined
			? undefined
			: workspaceSnapshot?.folders[compactSwitcherFrontFolderId];
	const compactSwitcherFrontFolderName =
		compactSwitcherFrontFolder === undefined || activeProject === null
			? undefined
			: folderNameFromStatus(
					compactSwitcherFrontFolder,
					commandWorkspace(activeProject.id)?.worktreeStatus(),
				);
	const compactTitleFor = (
		displayedActiveProject: { title: string; color: string } | null | undefined,
	): CompactTitle =>
		isHomeSelected
			? { kind: 'home', tabTitle: homeFrontTab?.title ?? 'Home' }
			: displayedActiveProject == null
				? { kind: 'none' }
				: {
						kind: 'project',
						projectTitle: displayedActiveProject.title,
						color: displayedActiveProject.color,
						...(compactSwitcherFrontFolderName === undefined
							? {}
							: { folderName: compactSwitcherFrontFolderName }),
						...(activeCompactPanel === undefined
							? {}
							: {
									panel: {
										title: activeCompactPanel.title,
										panelId: activeCompactPanel.panelId,
										isTerminal: activeCompactPanel.kind === 'terminal',
										serverId: currentServerId,
										...(activeCompactPanel.sessionId === undefined
											? {}
											: { sessionId: activeCompactPanel.sessionId }),
									},
								}),
					};
	const displayedActiveProjectId =
		isPendingProjectFailure && failedProjectCreation !== null
			? failedProjectCreation.tab.id
			: activeProjectId;
	const displayedProjects: ComposedProjectTab[] = useMemo(
		() => [...composeProjectTabs(projectTabSources, rememberedTabOrder)],
		[projectTabSources, rememberedTabOrder],
	);
	/** The drawer's rail follows the project tab order, reorders included. */
	const orderedCompactSwitcherGroups = useMemo(() => {
		const rank = new Map(
			displayedProjects.map((tab, index) => [tab.handle, index]),
		);
		return compactSwitcherGroups.map((connection) => ({
			...connection,
			projects: connection.projects
				.map((project, index) => ({ project, index }))
				.sort(
					(left, right) =>
						(rank.get(left.project.key) ?? rank.size + left.index) -
						(rank.get(right.project.key) ?? rank.size + right.index),
				)
				.map(({ project }) => project),
		}));
	}, [compactSwitcherGroups, displayedProjects]);
	const displayedActiveHandle = compositionTabKey(
		currentServerId,
		displayedActiveProjectId,
	);
	/** The tabs that take the terminal tab being dragged: the projects its
	 * move menu offers, and nothing while no terminal tab is in flight. */
	const terminalDropTargetIds = useMemo(() => {
		if (terminalTabDrag === null) return NO_TERMINAL_DROP_TARGETS;
		const from = {
			id: terminalTabDrag.sourceProjectId,
			serverId: currentServerId,
		};
		return displayedProjects
			.filter((candidate) =>
				projectTabAcceptsTerminalDrop(from, displayedProjects, candidate),
			)
			.map((candidate) => candidate.handle);
	}, [currentServerId, displayedProjects, terminalTabDrag]);
	const displayedActiveProject =
		displayedProjects.find(
			(project) => project.handle === displayedActiveHandle,
		) ?? activeProject;
	// The compact title block names what is on screen and nothing else: the
	// active panel of whatever kind, or the project when it has none in front.
	const compactTitle = compactTitleFor(displayedActiveProject);
	/** Going to a tab on another server is what binds the workspace to it. */
	/** A strip control always hands back a `(serverId, projectId)` handle. A
	 * caller that still speaks a bare project id means one on this server,
	 * which is the only server it could have been looking at. */
	const resolveTabHandle = (handle: string): CompositionTabHandle =>
		parseCompositionTabKey(handle) ?? {
			serverId: currentServerId,
			projectId: handle,
		};
	/** Go to a server the window already holds, without naming a project: the
	 * connections list does this, and it is the same binding a cross-server tab
	 * activation performs. */
	const goToServer = (serverId: string) => {
		if (serverId === currentServerId) return;
		const connection = byServerId.get(serverId);
		// An unreachable or incompatible server takes no operations.
		if (connection?.context === undefined) return;
		setRequestedServerId(serverId);
	};
	const dropTerminalOnComposedTab = (handle: string) => {
		const target = resolveTabHandle(handle);
		if (target.serverId !== currentServerId) return;
		if (terminalTabDragRef.current === null) return;
		terminalDropTargetProjectIdRef.current = target.projectId;
		setTerminalTabDrag(null);
	};
	const activateComposedTab = (handle: string) => {
		const target = resolveTabHandle(handle);
		if (target.projectId === pendingProjectCreation?.tab.id) {
			// A creation still in flight has nothing to show yet; a failed
			// one shows its error.
			if (failedProjectCreation === null) return;
			setFailedCreationSelectedOver(activeProjectId);
			activateProject(activeProjectId);
			return;
		}
		setFailedCreationSelectedOver(null);
		if (target.serverId !== currentServerId) {
			const connection = byServerId.get(target.serverId);
			// An unreachable or incompatible server takes no operations, so its
			// tabs are visible and inert rather than a way to a blank workspace.
			if (connection?.context === undefined) return;
			pendingServerActivationRef.current = target;
			setRequestedServerId(target.serverId);
			return;
		}
		activateProject(target.projectId);
	};
	/**
	 * The Folders tree a tab's peek shows: the one that project's own Folders
	 * column draws, from the same projection, inventory, and worktree listing.
	 * A tab of another attached server reads that server's projection, which
	 * names its folders and terminals; their status and branches are known only
	 * to the server the window is working in.
	 */
	const peekFoldersOf = (handle: string) => {
		const target = resolveTabHandle(handle);
		const isOwn = target.serverId === currentServerId;
		const snapshot = isOwn
			? workspaceSnapshot
			: byServerId.get(target.serverId)?.context?.workspaceSnapshotStore
					?.snapshot;
		const project = snapshot?.projects[target.projectId];
		if (snapshot == null || project === undefined) return null;
		return buildProjectFolderTree({
			project,
			folders: snapshot.folders,
			panels: snapshot.panels,
			selectedFolderId: isOwn ? rememberedFolderId(target.projectId) : undefined,
			inventory: isOwn
				? (inventoryByProject[target.projectId] ?? NO_INVENTORY)
				: NO_INVENTORY,
			worktreeStatus: isOwn
				? commandWorkspace(target.projectId)?.worktreeStatus()
				: undefined,
		});
	};
	const choosePeekFolder = (handle: string, folderId: string) => {
		const target = resolveTabHandle(handle);
		setFailedCreationSelectedOver(null);
		// A folder on another server is reached by going there; which folder is
		// in front is then that visit's own choice.
		if (activateAnotherServer(target.serverId, target.projectId)) return;
		selectFolder(target.projectId, folderId);
		activateProject(target.projectId);
	};
	const choosePeekTerminal = (
		handle: string,
		folderId: string,
		panelId: string,
	) => {
		const target = resolveTabHandle(handle);
		setFailedCreationSelectedOver(null);
		if (activateAnotherServer(target.serverId, target.projectId)) return;
		activatePanelInProject(target.projectId, panelId, folderId);
	};
	/** A handle that belongs to the server the window is currently working in,
	 * or nothing: an operation on another server's tab has to go there first. */
	const ownProjectIdFor = (handle: string): string | undefined => {
		const target = resolveTabHandle(handle);
		return target.serverId === currentServerId ? target.projectId : undefined;
	};
	const openEditComposedTab = async (handle: string) => {
		const projectId = ownProjectIdFor(handle);
		if (projectId === undefined) {
			activateComposedTab(handle);
			return;
		}
		await openEditProjectWindow(projectId);
	};
	// Tearing a tab into its own native window binds that window to one
	// profile, so it is offered only for the server this window is working in.
	const startComposedTabDrag = (handle: string) => {
		const projectId = ownProjectIdFor(handle);
		if (projectId !== undefined) handleProjectTabDragStart(projectId);
	};
	const moveComposedTabDrag = (handle: string, offsetY: number) => {
		const projectId = ownProjectIdFor(handle);
		if (projectId !== undefined) handleProjectTabDragMove(projectId, offsetY);
	};
	const endComposedTabDrag = async (handle: string) => {
		const projectId = ownProjectIdFor(handle);
		if (projectId !== undefined) await handleProjectTabDragEnd(projectId);
	};
	/**
	 * Reordering writes the window's composition, which is client-owned and
	 * spans servers. When the window is showing one server, the same order is
	 * also the server's own project order, so it keeps being persisted there.
	 */
	const onReorderComposed = (nextTabs: readonly ProjectTab[]) => {
		const order = nextTabs.map((tab) => ({
			serverId: tab.serverId,
			projectId: tab.id,
		}));
		setTabOrder(order);
		if (namesServers) return;
		onReorder(
			nextTabs.filter((tab) => tab.serverId === currentServerId) as ProjectTab[],
		);
	};
	const persistMovedComposedTab = (handle: string) => {
		const projectId = ownProjectIdFor(handle);
		if (projectId === undefined || namesServers) return;
		persistMovedProject(projectId);
	};
	// A project tab from another window, held over or released on this bar.
	// It is shown where it will land; once released and arrived it takes that
	// place by the path a strip reorder takes, and becomes the active tab.
	const isProjectDropTarget = incomingProjectDrop !== null;
	const incomingDropBeforeIndex =
		incomingProjectDrop?.before == null
			? -1
			: displayedProjects.findIndex(
					(tab) =>
						tab.serverId === incomingProjectDrop.before?.serverId &&
						tab.id === incomingProjectDrop.before?.projectId,
				);
	const dropPreview =
		incomingProjectDrop === null
			? null
			: {
					index:
						incomingDropBeforeIndex < 0
							? displayedProjects.length
							: incomingDropBeforeIndex,
					preview: incomingProjectDrop.preview,
				};
	const placeDroppedProject = () => {
		if (incomingProjectDrop === null || !incomingProjectDrop.dropped) return;
		const moved = {
			serverId: incomingProjectDrop.serverId,
			projectId: incomingProjectDrop.projectId,
		};
		const byHandle = new Map(displayedProjects.map((tab) => [tab.handle, tab]));
		const movedHandle = compositionTabKey(moved.serverId, moved.projectId);
		if (!byHandle.has(movedHandle)) return;
		clearIncomingProjectDrop();
		onReorderComposed(
			insertCompositionTabBefore(
				displayedProjects.map((tab) => ({
					serverId: tab.serverId,
					projectId: tab.id,
				})),
				moved,
				incomingProjectDrop.before,
			).flatMap((handle) => {
				const tab = byHandle.get(
					compositionTabKey(handle.serverId, handle.projectId),
				);
				return tab === undefined || tab.creationStatus !== undefined
					? []
					: [tab];
			}),
		);
		persistMovedComposedTab(movedHandle);
		activateComposedTab(movedHandle);
	};
	const placeDroppedProjectRef = useRef(placeDroppedProject);
	placeDroppedProjectRef.current = placeDroppedProject;
	// The drop and the tabs it waits for are the triggers; the placement reads
	// everything else fresh.
	useEffect(() => {
		placeDroppedProjectRef.current();
	}, [incomingProjectDrop, displayedProjects]);
	const closeComposedTab = (handle: string) => {
		const target = resolveTabHandle(handle);
		// Closing belongs to the server that owns the project; go there first.
		if (target.serverId !== currentServerId) {
			activateComposedTab(handle);
			return;
		}
		const projectId = target.projectId;
		if (projectId !== pendingProjectCreation?.tab.id) {
			closeProject(projectId);
			return;
		}
		if (pendingProjectCreation.projectId !== undefined) {
			closeProject(pendingProjectCreation.projectId, {
				skipConfirmation: true,
			});
		}
		heldActiveProjectIdRef.current = null;
		projectCreationInFlightRef.current = false;
		setFailedCreationSelectedOver(null);
		setPendingProjectCreation(null);
	};
	const hasAppUpdate =
		appUpdateStatus?.hasUpdate === true &&
		typeof appUpdateStatus.releaseUrl === 'string';
	const isAppUpdateReady = appUpdateStatus?.state === 'ready';
	// An older host reports no state; it can only link to the release page.
	const canShowWhatsNew = appUpdateStatus?.state !== undefined;
	const updateVersionSuffix = appUpdateStatus?.latestVersion
		? ` (${appUpdateStatus.latestVersion})`
		: '';
	const updateLabel = isAppUpdateReady
		? `Restart to Update${updateVersionSuffix}`
		: appUpdateStatus?.state === 'downloading'
			? `Downloading Update${updateVersionSuffix}`
			: `Update Available${updateVersionSuffix}`;
	const installDownloadedUpdate = async () => {
		setIsInstallingAppUpdate(true);
		setAppUpdateInstallError(null);
		try {
			await installAppUpdate();
		} catch (error) {
			setAppUpdateInstallError(
				error instanceof Error ? error.message : 'The update could not be installed.',
			);
		} finally {
			// Cancelling the quit confirmation leaves the app running.
			setIsInstallingAppUpdate(false);
		}
	};
	// The application menu sits across the top of the compact switcher, where
	// choosing a command closes the switcher before the command runs.
	const compactApplicationMenu: ReactNode | undefined =
		hostPresentation?.renderCompactApplicationMenu?.({
			onCommand: closeCompactSwitcher,
		}) ??
		(hostPresentation?.openApplicationMenu === undefined ? undefined : (
			<ApplicationMenuButton
				openApplicationMenu={hostPresentation.openApplicationMenu}
			/>
		));
	const appUpdateAction = hasAppUpdate ? (
		<div className="app-update-status">
			<button
				type="button"
				className="app-update-button"
				onClick={() => {
					if (canShowWhatsNew) setIsAppUpdateDialogOpen(true);
					else void openExternalUrl(appUpdateStatus.releaseUrl as string);
				}}
				title={
					canShowWhatsNew
						? `See what's new in ${appUpdateStatus?.latestVersion}`
						: `Open release page for v${appUpdateStatus?.latestVersion}`
				}
				data-terminay-app-update-state={appUpdateStatus?.state ?? 'available'}
			>
				<span className="app-update-button__dot" aria-hidden="true" />
				<span className="app-update-button__label">{updateLabel}</span>
			</button>
			{appUpdateStatus !== null ? (
				<AppUpdateDialog
					status={appUpdateStatus}
					open={isAppUpdateDialogOpen}
					isInstalling={isInstallingAppUpdate}
					installError={appUpdateInstallError}
					onClose={closeAppUpdateDialog}
					onInstall={() => void installDownloadedUpdate()}
				/>
			) : null}
		</div>
	) : null;

	// A phone user may keep the compact row at the bottom, in thumb reach. A
	// Desktop window whose native controls sit over the row keeps it on top,
	// clear of them. While a software keyboard is up the row steps aside (on
	// a touch screen; see App.css) so the terminal's accessory row still meets
	// the keyboard.
	const hasNativeControlsOverRow =
		hasNativeWindowControls && (isWindows || (isMac && !isWindowFullScreen));
	const isCompactHeaderAtBottom =
		isCompactChrome &&
		!hasNativeControlsOverRow &&
		settings.compactHeaderPosition === 'bottom';
	const isCompactHeaderStowed =
		isCompactHeaderAtBottom && isTouchScreen && isSoftwareKeyboardVisible;
	// Pixel keeps clear of a bottom row by its measured height, which includes
	// the safe-area inset; a stowed row (and status bar) has none.
	const pixelBottomChromeInset =
		isCompactHeaderAtBottom && !isCompactHeaderStowed
			? compactHeaderHeight
			: 0;

	return (
		<TerminalTitleStoreContext.Provider
			value={terminalClientContext?.terminalTitleStore}
		>
		<AppWindowsContext.Provider value={serverAppWindows}>
		<WorkflowsContext.Provider value={serverWorkflows}>
		<PullRequestFactsContext.Provider value={workflowPullRequests}>
		<CommandBarMessageSearchProvider value={commandBarMessageSearch}>
		<ServerDesktopHubProvider
			key={currentServerId}
			client={serverDesktopClient}
			serverId={currentServerId}
			serverLabel={currentServerLabel}
		>
		<ServerDesktopPlacesContext.Provider value={serverDesktopPlaces}>
		<div
			className={`app-shell${isMac && hasNativeWindowControls && !isWindowFullScreen ? ' app-shell--macos' : ''}${isWindows && hasNativeWindowControls ? ' app-shell--windows' : ''}${isCompactHeaderAtBottom ? ' app-shell--compact-header-bottom' : ''}${isCompactHeaderStowed ? ' app-shell--compact-header-stowed' : ''}`}
			data-terminay-app-component={TERMINAY_APP_COMPONENT_ID}
			data-terminay-compact-chrome={isCompactChrome ? 'true' : 'false'}
			data-terminay-compact-header={
				isCompactChrome ? (isCompactHeaderAtBottom ? 'bottom' : 'top') : undefined
			}
			data-terminay-active-project-id={displayedActiveProjectId}
			data-terminay-selected-view={isHomeSelected ? 'home' : 'project'}
			data-terminay-server-id={terminalClientContext?.serverId}
			data-terminay-workspace-revision={
				terminalClientContext?.workspaceSnapshotStore?.snapshot?.revision
			}
			style={
				{
					'--terminal-panel-surface': resolveTerminalTheme(
						themeForAppearance(settings, appearance),
					).background,
					...(isHomeSelected
						? { '--project-color': HOME_CHROME_COLOR }
						: !displayedActiveProject?.color
							? {}
							: { '--project-color': displayedActiveProject.color }),
				} as CSSProperties
			}
		>
			<header
				ref={projectTabBarRef}
				className={`project-tabbar${isProjectDropTarget ? ' project-tabbar--drop-target' : ''}${isCompactChrome ? ' project-tabbar--compact' : ''}`}
			>
				{isCompactChrome ? (
					<CompactChromeRow
						breadcrumbButtonRef={compactBreadcrumbRef}
						connection={{
							isReachable: currentServerReachable,
							serverLabel: currentServerLabel,
							...(serverUpgrades.activeVersion === undefined
								? {}
								: { upgradeVersion: serverUpgrades.activeVersion }),
						}}
						isExplorerOpen={
							!isHomeSelected && activeProject?.isFileExplorerOpen === true
						}
						showSidebarToggle={!isHomeSelected}
						isNotificationsOpen={isActivityMenuOpen}
						isSwitcherOpen={isCompactSwitcherOpen}
						notificationCount={notificationCount}
						notificationsButtonRef={compactNotificationsRef}
						onOpenCommandBar={openCompactCommandBar}
						onToggleNotifications={() => {
							setIsRemoteMenuOpen(false);
							setIsActivityMenuOpen((current) => !current);
						}}
						onOpenSwitcher={openCompactSwitcher}
						onToggleExplorer={toggleActiveProjectExplorer}
						{...(isPixelShown ? { pixelSlotRef: setCompactPixelSlot } : {})}
						title={compactTitle}
						updateAction={appUpdateAction}
					/>
				) : (
					<>
				{hostPresentation?.openApplicationMenu === undefined ? null : (
					<ApplicationMenuButton
						openApplicationMenu={hostPresentation.openApplicationMenu}
					/>
				)}
				{/* The leading toggle answers for the column on the leading side: a
				    project's Folders tree, or Home's own sidebar while Home is shown. */}
				<div
					className={
						isHomeSelected
							? 'project-tab-sidebar-toggle-box project-tab-sidebar-toggle-box--home'
							: 'project-tab-sidebar-toggle-box'
					}
				>
					{isHomeSelected ? (
						<SidebarToggle
							open={isHomeSidebarVisible}
							side="leading"
							label="Toggle Home sidebar"
							onClick={toggleHomeSidebar}
						/>
					) : (
						<button
							type="button"
							className={`project-tab-folders-toggle${activeProject && isFoldersTreeOpenFor(activeProject.id) ? ' project-tab-folders-toggle--active' : ''}`}
							onClick={toggleActiveProjectFolders}
							disabled={!activeProject}
							aria-label="Toggle folders"
							title="Toggle folders"
						>
							<svg
								aria-hidden="true"
								width="14"
								height="14"
								viewBox="0 0 14 14"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M2.25 2.25H11.75V11.75H2.25V2.25Z"
									stroke="currentColor"
									strokeWidth="1.4"
								/>
								<path d="M5 2.25V11.75" stroke="currentColor" strokeWidth="1.4" />
							</svg>
						</button>
					)}
				</div>
				<div className="project-tab-home-box">
					<button
						type="button"
						className={`project-tab-home${isHomeSelected ? ' project-tab-home--active' : ''}`}
						onClick={selectHome}
						aria-label={
							botUnreadTotal > 0
								? `Home, ${botUnreadLabel(botUnreadTotal)}`
								: 'Home'
						}
						aria-pressed={isHomeSelected}
						title="Home"
						data-terminay-home-control="true"
					>
						<House size={14} aria-hidden="true" />
						{botUnreadTotal > 0 ? (
							<span
								className="project-tab-home__badge"
								aria-hidden="true"
								data-terminay-home-control-unread="true"
							>
								{formatActivityCount(botUnreadTotal)}
							</span>
						) : null}
					</button>
				</div>
				<ProjectTabList
					activeProjectId={isHomeSelected ? '' : displayedActiveHandle}
					activityBadgesByProject={activityBadgesByProject}
					draggingProjectId={
						draggingProjectId === null
							? null
							: compositionTabKey(currentServerId, draggingProjectId)
					}
					dropPreview={dropPreview}
					isDraggingTabTornOff={isDraggingTabTornOff}
					onActivate={activateComposedTab}
					onClose={closeComposedTab}
					onDragEnd={endComposedTabDrag}
					onDragMove={moveComposedTabDrag}
					onDragStart={startComposedTabDrag}
					onEdit={openEditComposedTab}
					onReorder={(nextProjects) =>
						onReorderComposed(
							nextProjects.filter(
								(project) => project.creationStatus === undefined,
							),
						)
					}
					onReorderCommit={persistMovedComposedTab}
					onSwitcherOpen={() => {
						setIsRemoteMenuOpen(false);
						setIsActivityMenuOpen(false);
					}}
					onTerminalDrop={dropTerminalOnComposedTab}
					terminalDropTargetIds={terminalDropTargetIds}
					canCreateProject={
						canAddProject &&
						(pendingProjectCreation === null || failedProjectCreation !== null)
					}
					onCreateProject={() => void createServerProject()}
					projects={displayedProjects}
				/>
				<ProjectTabPeek
					activeTabId={isHomeSelected ? null : displayedActiveHandle}
					isDragging={draggingProjectId !== null || terminalTabDrag !== null}
					foldersOf={peekFoldersOf}
					onChooseFolder={choosePeekFolder}
					onChooseTerminal={choosePeekTerminal}
				/>
				<div className="project-tab-add-box">
					<button
						ref={projectServerMenuButtonRef}
						type="button"
						className="project-tab-add"
						aria-expanded={namesServers ? isProjectServerMenuOpen : undefined}
						aria-label={
							namesServers ? 'Create project on a server' : 'Create project'
						}
						title={
							namesServers
								? 'Create project — choose a server'
								: 'Create project'
						}
						aria-haspopup={namesServers ? 'menu' : undefined}
						disabled={
							!canAddProject ||
							(pendingProjectCreation !== null &&
								failedProjectCreation === null)
						}
						onClick={() => {
							// A project belongs to one server. With several attached the
							// window asks which, defaulting to the tab in front.
							if (!namesServers) {
								void createServerProject();
								return;
							}
							setIsProjectServerMenuOpen((open) => !open);
						}}
					>
						+
					</button>
					<Popup
							anchor={projectServerMenuButtonRef}
							open={namesServers && isProjectServerMenuOpen}
							onClose={() => setIsProjectServerMenuOpen(false)}
							title="New project on"
							width={220}
							focus={() => projectServerMenuItems()[0]}
							onKeyDown={(event) => {
								if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')
									return;
								event.preventDefault();
								const list = projectServerMenuItems();
								const at = list.indexOf(event.target as HTMLElement);
								const step = event.key === 'ArrowDown' ? 1 : -1;
								list[(at + step + list.length) % list.length]?.focus();
							}}
						>
							<div
								ref={projectServerMenuRef}
								role="menu"
								aria-label="New project on"
							>
								<div className="context-menu__heading" aria-hidden="true">
									New project on
								</div>
								{projectTabSources.map((source) => (
									<button
										key={source.serverId}
										type="button"
										role="menuitem"
										className="tds-item"
										tabIndex={-1}
										disabled={!source.usable}
										onClick={() => {
											setIsProjectServerMenuOpen(false);
											createProjectOnServer(source.serverId);
										}}
									>
										<span className="tds-item-text">
											<span className="tds-item-label">
												{source.serverId === currentServerId
													? `${source.serverLabel} (current)`
													: source.serverLabel}
											</span>
										</span>
									</button>
								))}
							</div>
						</Popup>
				</div>
				<div className="header-actions">
					{appUpdateAction}
					<TerminalActivityOverview
						activityMenuRef={activityMenuRef}
						isOpen={isActivityMenuOpen}
						notifications={terminalActivityItems.notifications}
						onActivate={activateTerminalFromOverview}
						onDismiss={dismissNotification}
						onDismissAll={dismissAllNotifications}
						onToggle={() => {
							setIsRemoteMenuOpen(false);
							setIsActivityMenuOpen((current) => !current);
						}}
						onClose={() => setIsActivityMenuOpen(false)}
					/>
					{serverDesktopClient === undefined ? null : (
						<ServerDesktopButton
							serverLabel={currentServerLabel}
							isOpen={isServerDesktopOpen}
							buttonRef={serverDesktopButtonRef}
							onActivate={() => {
								setIsRemoteMenuOpen(false);
								setIsActivityMenuOpen(false);
								setIsServerDesktopOpen((open) => !open);
							}}
						>
							<HeaderPopup
								anchor={serverDesktopButtonRef}
								open={isServerDesktopOpen}
								onClose={() => setIsServerDesktopOpen(false)}
								title={serverDesktopButtonLabel(currentServerLabel)}
								width={380}
							>
								{isServerDesktopOpen ? (
									<ServerDesktopDropdown
										onOpenTab={() => {
											setIsServerDesktopOpen(false);
											serverDesktopPlaces.openHere();
										}}
									/>
								) : null}
							</HeaderPopup>
						</ServerDesktopButton>
					)}
					<RemoteAccessConnectionMenu
						connectionSwitcherEntries={connectionSwitcherEntries}
						currentServerLabel={currentServerLabel}
						errorMessage={connectionSwitcherError}
						remoteActionError={remoteActionError}
						// The header says what the status bar says about exposure.
						isDesktopLocal={isDesktopLocalServer}
						isOpen={isRemoteMenuOpen}
						isToggling={isTogglingRemoteAccess}
						menuRef={remoteMenuRef}
						onKeepDevice={keepRemoteDevice}
						onRevokeDevice={revokeRemoteDevice}
						onOpenConnection={
							onOpenConnectionManager ??
							(() =>
								setConnectionSwitcherError(
									'Connection management is unavailable in this host.',
								))
						}
						onOpenPairingQr={() => void openPairingQr()}
						onSelectConnection={selectConnectionProfile}
						onSelectServer={goToServer}
						onSwitchConnections={onSwitchConnections}
						onToggleExposure={() => void toggleRemoteAccess()}
						onToggleMenu={() => {
							setIsActivityMenuOpen(false);
							setConnectionSwitcherError(null);
							refreshConnectionSwitcherEntries();
							setIsRemoteMenuOpen((current) => !current);
						}}
						onCloseMenu={() => setIsRemoteMenuOpen(false)}
						{...(serverUpgrades.activeVersion === undefined
							? {}
							: { serverUpgradeVersion: serverUpgrades.activeVersion })}
						{...(serverUpgrades.rows.length === 0
							? {}
							: {
									serverUpgrades: (
										<ServerUpgradeMenuRows
											rows={serverUpgrades.rows}
											namesServers={serverUpgrades.namesServers}
											onCheck={serverUpgrades.checkForUpgrade}
											onUpgrade={(profileId) => {
												setIsRemoteMenuOpen(false);
												serverUpgrades.requestUpgrade(profileId);
											}}
											variant="menu"
										/>
									),
								})}
						status={remoteStatus}
						tone={remoteButtonTone}
					/>
				</div>
				{/* A project's sidebar is on the trailing side, and so is its toggle.
				    Home has one column, toggled from the leading end. */}
				{isHomeSelected ? null : (
					<div className="project-tab-sidebar-toggle-box project-tab-sidebar-toggle-box--trailing">
						<button
							type="button"
							className={`project-tab-sidebar-toggle${activeProject?.isFileExplorerOpen ? ' project-tab-sidebar-toggle--active' : ''}`}
							onClick={toggleActiveProjectExplorer}
							disabled={!activeProject}
							aria-label="Toggle file explorer"
							title="Toggle file explorer"
						>
							<svg
								aria-hidden="true"
								width="14"
								height="14"
								viewBox="0 0 14 14"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<path
									d="M2.25 2.25H11.75V11.75H2.25V2.25Z"
									stroke="currentColor"
									strokeWidth="1.4"
								/>
								<path d="M9 2.25V11.75" stroke="currentColor" strokeWidth="1.4" />
							</svg>
						</button>
					</div>
				)}
					</>
				)}
			</header>
			{isCompactChrome && isActivityMenuOpen ? (
				<CompactNotifications
					notifications={terminalActivityItems.notifications}
					onActivate={activateTerminalFromOverview}
					onClose={closeCompactNotifications}
					onDismiss={dismissNotification}
					onDismissAll={dismissAllNotifications}
				/>
			) : null}
			{isCompactChrome && isCompactSwitcherOpen ? (
				<CompactSwitcher
					{...(compactApplicationMenu === undefined
						? {}
						: { applicationMenu: compactApplicationMenu })}
					groups={orderedCompactSwitcherGroups}
					isHomeSelected={isHomeSelected}
					currentServer={{
						id: currentServerId,
						label: currentServerLabel,
						isReachable: currentServerReachable,
					}}
					{...(isHomeSelected || activeProjectId === undefined
						? {}
						: {
								frontProjectKey: compositionTabKey(
									currentServerId,
									activeProjectId,
								),
							})}
					{...(homeFrontTab?.section === undefined
						? {}
						: { homeFrontSection: homeFrontTab.section })}
					homeSections={compactHomeSections}
					launchers={terminalLaunchers}
					rememberedLauncherId={compactRememberedLauncher}
					collapsedFolderIdsFor={(group) =>
						group.serverId === currentServerId
							? collapsedFolderSetFor(group.projectId)
							: NO_COLLAPSED_FOLDERS
					}
					selectedFolderIdFor={(group) =>
						group.serverId === currentServerId
							? rememberedFolderId(group.projectId)
							: undefined
					}
					folderMenuFor={(group, folder) =>
						group.serverId === currentServerId
							? (
									workspaceRefs.current.get(group.projectId, folder.folderId) ??
									commandWorkspace(group.projectId)
								)?.folderMenu(folder.folderId)?.entries
							: undefined
					}
					{...(settings.agentIntegration.enabled &&
					!isHomeSelected &&
					activeProject !== null
						? {
								agents: (
									<div
										ref={setCompactAgentsHost}
										className="compact-switcher__agents-host"
									/>
								),
							}
						: {})}
					onActivatePanel={(row) => {
						closeCompactSwitcher();
						activateCompactSwitcherPanel(row);
					}}
					onAddConnection={() => {
						closeCompactSwitcher();
						if (onOpenConnectionManager === undefined) {
							setConnectionSwitcherError(
								'Connection management is unavailable in this host.',
							);
							return;
						}
						onOpenConnectionManager();
					}}
					onClosePanel={closeCompactSwitcherPanel}
					{...(serverDesktopClient === undefined
						? {}
						: {
								onShowDesktop: () => {
									closeCompactSwitcher();
									serverDesktopPlaces.openHere();
								},
							})}
					onCloseProject={(group) => {
						closeComposedTab(
							compositionTabKey(group.serverId, group.projectId),
						);
					}}
					onDismiss={closeCompactSwitcher}
					{...(serverUpgrades.rows.length === 0
						? {}
						: {
								serverUpgrades: (
									<ServerUpgradeMenuRows
										rows={serverUpgrades.rows}
										namesServers={serverUpgrades.namesServers}
										onCheck={serverUpgrades.checkForUpgrade}
										onUpgrade={(profileId) => {
											closeCompactSwitcher();
											serverUpgrades.requestUpgrade(profileId);
										}}
										variant="sheet"
									/>
								),
							})}
					{...(switchWindowServer === undefined
						? {}
						: {
								servers: compactSwitcherServers,
								onSwitchServer: (profileId: string) => {
									setConnectionSwitcherError(null);
									setCompactSwitchingProfileId(profileId);
									// A switch that succeeds replaces this document; only a
									// failure comes back here.
									void switchWindowServer(profileId)
										.catch((cause: unknown) => {
											closeCompactSwitcher();
											setConnectionSwitcherError(
												cause instanceof Error
													? cause.message
													: 'Terminay could not switch to that server.',
											);
										})
										.finally(() => setCompactSwitchingProfileId(undefined));
								},
							})}
					onEditProject={(group) => {
						closeCompactSwitcher();
						void openEditComposedTab(
							compositionTabKey(group.serverId, group.projectId),
						);
					}}
					onRenamePanel={(row) => {
						closeCompactSwitcher();
						editCompactSwitcherPanel(row);
					}}
					onMovePanelToFolder={(row, folderId) =>
						moveTerminalToFolder(row.projectId, row.panelId, folderId)
					}
					onNewProject={() => {
						closeCompactSwitcher();
						void createProjectOnServer(currentServerId);
					}}
					onCreateTerminal={(group, folder, launcherId) => {
						closeCompactSwitcher();
						createCompactTerminal(group, folder, launcherId);
					}}
					onFolderMenuAction={(group, folder, action) => {
						closeCompactSwitcher();
						runCompactFolderAction(group, folder, action);
					}}
					onActivateFolder={(group, folder) => {
						closeCompactSwitcher();
						// A folder on another server is reached by going there; which
						// folder is in front is then that visit's own choice.
						if (activateAnotherServer(group.serverId, group.projectId)) return;
						selectFolder(group.projectId, folder.folderId);
						activateProject(group.projectId);
					}}
					onOpenHomeSection={(section) => {
						closeCompactSwitcher();
						openHomeSection(section);
					}}
					onReorderFolders={reorderCompactFolders}
					onReorderPanels={reorderCompactPanels}
					onReorderProjects={(projectIds) => {
						// The current server's tabs take the new order in the places
						// they already hold; every other tab stays where it is.
						const own = new Map(
							displayedProjects
								.filter((tab) => tab.serverId === currentServerId)
								.map((tab) => [tab.id, tab]),
						);
						const ordered = projectIds.flatMap((projectId) => {
							const tab = own.get(projectId);
							return tab === undefined ? [] : [tab];
						});
						let next = 0;
						onReorderComposed(
							displayedProjects.map((tab) =>
								tab.serverId === currentServerId
									? (ordered[next++] ?? tab)
									: tab,
							),
						);
						// The one project that moved is committed to the server, as a
						// dropped tab is; the reorder above has already updated the
						// order it is committed against.
						const before = [...own.keys()];
						const after = ordered.map((tab) => tab.id);
						const first = after.findIndex((id, index) => id !== before[index]);
						if (first < 0) return;
						let last = after.length - 1;
						while (last > first && after[last] === before[last]) last -= 1;
						const moved =
							after[first] === before[last] ? after[first] : after[last];
						const movedTab = own.get(moved);
						if (movedTab !== undefined) persistMovedComposedTab(movedTab.handle);
					}}
					onToggleFolderCollapsed={(group, folder) => {
						if (group.serverId === currentServerId)
							toggleFolderCollapsed(group.projectId, folder.folderId);
					}}
					{...(activeCompactPanel === undefined
						? {}
						: {
								activePanelKey: compositionTabKey(
									currentServerId,
									activeCompactPanel.panelId,
								),
							})}
				/>
			) : null}

			<div className="workspace-stack">
				{isPendingProjectFailure && failedProjectCreation !== null ? (
					<div
						className="workspace-empty-state workspace-empty-state--error workspace-empty-state--actionable"
						role="alert"
					>
						<span>
							{failedProjectCreation.tab.creationError ??
								'Project creation failed.'}
						</span>
						<span className="workspace-empty-state__actions">
							<button type="button" onClick={() => void createServerProject()}>
								Retry
							</button>
							<button
								type="button"
								onClick={() =>
									closeComposedTab(
										compositionTabKey(
											currentServerId,
											failedProjectCreation.tab.id,
										),
									)
								}
							>
								Dismiss
							</button>
						</span>
					</div>
				) : null}
				{isWorkspaceHydrating ? (
					<div className="workspace-empty-state" role="status">
						Loading workspace...
					</div>
				) : null}
				{projectCreationError !== null ? (
					<div
						className="workspace-empty-state workspace-empty-state--error"
						role="alert"
					>
						{projectCreationError}
					</div>
				) : null}
				{workspaceSynchronizationError !== null ? (
					<div
						className="workspace-empty-state workspace-empty-state--error"
						role="alert"
					>
						{workspaceSynchronizationError}
					</div>
				) : null}
				{projectStartError !== null ? (
					<div
						className="workspace-empty-state workspace-empty-state--error"
						role="alert"
					>
						{projectStartError}
					</div>
				) : null}
				{connectionFeatureError !== null ? (
					<div
						className="workspace-empty-state workspace-empty-state--error"
						role="alert"
					>
						{connectionFeatureError}
					</div>
				) : null}
				<McpApprovalsContext.Provider value={serverMcpApprovals}>
					{hasShownHome ? (
					<HomeWorkspace
						ref={attachHome}
						automations={automationsData}
						commandBarShortcutLabel={getCommandShortcutLabel(
							settings.keyboardShortcuts,
							'open-command-bar',
							isMac,
						)}
						isActive={isHomeSelected}
						isCompact={isCompactChrome}
						compactDrawerEpoch={compactDrawerEpoch}
						// A compact workspace has no Home sidebar; the switcher's
						// Home panel opens sections, and the remembered choice is
						// left for the next wide window.
						isSidebarVisible={!isCompactChrome && isHomeSidebarVisible}
						onDismissSidebar={() => setHomeSidebarVisibility(false)}
						onOpenCommandBar={() => setIsViewCommandBarOpen(true)}
						onOpenSettings={(categoryId) =>
							void auxiliaryRouteController.openSettings(categoryId)
						}
						onSectionChosenInDrawer={() => setIsHomeSidebarVisible(false)}
						onActiveTabChange={setHomeFrontTab}
						onSidebarWidthCommit={setHomeSidebarWidth}
						renderSection={renderHomeSection}
						sectionBadges={homeSectionBadges}
						hiddenSections={hiddenHomeSections}
						renderBots={(host) => (
							<BotsSection
								servers={serverBots}
								host={host}
								onOpenSettings={(categoryId) =>
									void auxiliaryRouteController.openSettings(categoryId)
								}
							/>
						)}
						renderBotAttachment={(target, host) => (
							<BotAttachmentPreview
								target={target}
								transport={
									serverBots.get(target.serverId)?.transport
								}
								host={host}
							/>
						)}
						renderBot={(target, host) => (
							<MessageTerminalProvider
								serverId={target.serverId}
								connection={byServerId.get(target.serverId)?.context}
								inventory={target.serverId === currentServerId ? inventoryByProject : undefined}
								localSettings={target.serverId === currentServerId ? settings : undefined}
								agents={liveAgentSnapshotsByServer[target.serverId]}
								open={openMessageTerminal}
							>
								<BotTab
									server={serverBots.get(target.serverId)}
									botId={target.botId}
									view={target.view}
									host={host}
									onRevealAction={revealBotAction}
								/>
							</MessageTerminalProvider>
						)}
						renderSidebarBots={({ activeBot, openBot, openBots }) => (
							<BotsSidebarList
								servers={serverBots}
								activeBot={activeBot}
								onOpenBot={openBot}
								unread={botUnread}
								onNewBot={() => {
									openBots();
									requestNewBot();
								}}
							/>
						)}
						renderForgeItem={(target, host) =>
							target.serverId === currentServerId ? (
								<ForgeItemView
									client={forgeClient}
									environment={forgeEnvironment}
									target={{
										sourceId: target.sourceId,
										reference: {
											kind: target.itemKind,
											origin: target.origin,
											owner: target.owner,
											name: target.name,
											number: target.number,
										},
									}}
									setTitle={host.setTitle}
								/>
							) : (
								<FeatureUnavailableState reason="This pull request or issue is on another server. Switch to that server to see it." />
							)
						}
						renderServerDesktop={(target, host) => (
							<ServerDesktopTabView
								tabId={target.tabId}
								serverId={target.serverId}
								location="home"
								isVisible={host.isVisible}
								isActive={host.isVisible}
								closeHere={host.close}
								setTitle={host.setTitle}
								{...(host.compact ? { onBack: host.close } : {})}
							/>
						)}
						renderBotIcon={(target) =>
							serverBots.get(target.serverId)?.bots.some(
								(bot) => bot.id === target.botId,
							) ? (
								<BotTabIcon servers={serverBots} target={target} />
							) : undefined
						}
						sidebarWidth={homeSidebarWidth}
					/>
					) : null}
					<ViewCommandBar
						commands={viewCommands}
						isOpen={isViewCommandBarOpen}
						onClose={closeViewCommandBar}
						searchPlaces={searchViewPlaces}
					/>
					<MissedRunsNotice automations={serverAutomations} />
					{projectFolderWorkspaces.flatMap(
						({ project, folders, selectedFolderId }) =>
							// A project awaiting its start choice has no panels and no
							// sidebar: its chooser stands in for the whole workspace.
							projectAwaitsStartChoice(workspaceSnapshot, project.id) &&
							terminalClientContext?.workspaceSnapshotStore !== undefined ? (
								<ProjectStartChooser
									key={`start:${project.id}`}
									projectId={project.id}
									projectTitle={project.title}
									projectColor={project.color}
									isActive={
										!isHomeSelected &&
										!isPendingProjectFailure &&
										project.id === activeProjectId
									}
									isCompact={isCompactChrome}
									{...(connections.length > 1
										? { serverLabel: currentServerLabel }
										: {})}
									store={terminalClientContext.workspaceSnapshotStore}
									recentFoldersKey={workspaceSnapshot?.recentProjectFolders}
									onStarted={launchStartedProjectTerminal}
									shownProjectIds={shownProjectIds}
									onReuseProject={reuseOpenProject}
								/>
							) :
							folders.map((folder) => (
						<ProjectWorkspace
							key={folderWorkspaceKey(project.id, folder.id)}
							ref={workspaceRefFor(project.id, folder.id)}
							onWorkspaceReady={presentWaitingTerminals}
							agentStatusSnapshot={agentStatusSnapshot}
							auxiliaryRoutes={auxiliaryRouteController}
							folder={folder}
							// On screen only as the selected folder of the project in front.
							// Every other workspace keeps its terminals running behind it.
							isActive={
								!isHomeSelected &&
								!isPendingProjectFailure &&
								project.id === activeProjectId &&
								folder.id === selectedFolderId
							}
							projectInventory={inventoryByProject[project.id] ?? NO_INVENTORY}
							isFoldersTreeOpen={isFoldersTreeOpenFor(project.id)}
							foldersTreeWidth={foldersColumnWidth}
							onFoldersTreeWidthCommit={commitFoldersColumnWidth}
							sidebarWidth={sidebarWidth}
							onSidebarWidthCommit={commitSidebarWidth}
							foldersColumnTab={foldersColumnTabFor(project.id)}
							collapsedFolderIds={collapsedFolderSetFor(project.id)}
							gitListingMemory={gitListingMemory}
							onToggleFolderCollapsed={toggleFolderCollapsed}
							onFoldersColumnTabChange={selectFoldersColumnTab}
							foldersColumnSearch={foldersColumnSearchFor(project.id)}
							foldersColumnMemory={foldersColumnMemoryFor(project.id)}
							onFoldersColumnSearchChange={changeFoldersColumnSearch}
							compactAgentsHost={compactAgentsHost}
							onCompactAgentActivated={closeCompactSwitcher}
							acceptsFolderTerminalDrop={
								terminalTabDrag?.sourceProjectId === project.id
							}
							onSelectFolder={selectFolder}
							onActivateFolderPanel={activateFolderPanel}
							onDropTerminalOnFolder={dropTerminalOnFolder}
							onAnswerFolderOffer={answerFolderOffer}
							onOpenShellInFolder={openShellInFolder}
							onNewTerminalInFolder={newTerminalInFolder}
							terminalLaunchers={terminalLaunchers}
							{...(projectForgeContexts.get(project.id) === undefined
								? {}
								: { forge: projectForgeContexts.get(project.id) })}
							onLaunchTerminalInFolder={launchTerminalInFolder}
							onCloseFolderPanel={closeFolderPanel}
							onSettleUnsaved={settleUnsaved}
							isCompactChrome={isCompactChrome}
							sharedTerminalContextReaders={sharedTerminalContextReadersRef}
							isMac={isMac}
							macros={macros}
							macroCategories={macroCategories}
							onAddProject={createServerProject}
							onShowTabs={showTabs}
							onShowRecordings={showRecordings}
							onShowWorkflows={showWorkflows}
							onCloseActiveWithNoPanel={closeProjectWithNoPanels}
							searchPlaces={searchPlacesNow}
							onToggleStatusBar={toggleStatusBar}
							isStatusBarVisible={isStatusBarVisible}
							statusBarSlot={statusBarSlot}
							onEditProject={openEditProjectWindow}
							onMoveTerminalToFolder={moveTerminalToFolder}
							onMoveTerminalToProject={moveTerminalToProject}
							onPopoutProject={popoutProject}
							onTerminalTabDrag={reportTerminalTabDrag}
							onWorkspaceInventoryChange={updateWorkspaceInventory}
							onWorktreeStatusChange={
								isCompactChrome ? noteWorktreeStatusChange : undefined
							}
							onCommitProjectSidebar={commitProjectSidebar}
							onUpdateProject={updateProject}
							popoutUrl={popoutUrl}
							project={project}
							projects={projects}
							terminalClientContext={terminalClientContext}
							adoptedTerminals={adoptedTerminalsByProject[project.id]}
						/>
							)),
					)}
				<AppWindowHost />
				</McpApprovalsContext.Provider>
			</div>
			{isStatusBarVisible ? (
				<WorkspaceStatusBar
					{...(hostStatsItemsShown === undefined ? {} : { hostStats: hostStatsItemsShown })}
					arrangement={statusBarItems}
					popupOpen={isStatusBarPopupOpen}
					onPopupOpenChange={setIsStatusBarPopupOpen}
					onToggleConnectionMenu={() => {
						setIsActivityMenuOpen(false);
						setConnectionSwitcherError(null);
						refreshConnectionSwitcherEntries();
						setIsRemoteMenuOpen((current) => !current);
					}}
					remote={remoteIndicator}
					slotRef={setStatusBarSlot}
					pixelSlotRef={setPixelSlot}
				/>
			) : null}
			{isPixelShown &&
			activeServerId !== undefined &&
			(isCompactChrome
				? compactPixelSlot !== null
				: !isStatusBarVisible || (isPixelInStatusBar && pixelSlot !== null)) ? (
				<PixelCompanion
					server={pixelServer}
					serverId={activeServerId}
					headerDock={isCompactChrome ? compactPixelSlot : null}
					statusBarDock={
						isStatusBarVisible && !isCompactHeaderStowed ? pixelSlot : null
					}
					bottomChromeInset={pixelBottomChromeInset}
				/>
			) : null}

			{serverUpgrades.confirmation === undefined ? null : (
				<ServerUpgradeDialog
					key={serverUpgrades.confirmation.entry.profileId}
					confirmation={serverUpgrades.confirmation}
				/>
			)}
			{isPairingModalOpen ? (
				<RemotePairingModal
					expiresAt={selectedPairingExpiresAt}
					busy={busyPairingApprovalId !== null}
					onApprove={(approvalId) => void approvePairingDevice(approvalId)}
					onClose={closePairingModal}
					onDeny={(approvalId) => void denyPairingDevice(approvalId)}
					pairingUrl={selectedPairingUrl}
					pendingApproval={pendingPairingApproval}
					qrCodeDataUrl={visiblePairingQrCodeDataUrl}
					statusMessage={remoteStatus?.webRtcStatusMessage}
					success={pairingOutcome === 'success'}
				/>
			) : null}
		</div>
		</ServerDesktopPlacesContext.Provider>
		</ServerDesktopHubProvider>
		</CommandBarMessageSearchProvider>
		</PullRequestFactsContext.Provider>
		</WorkflowsContext.Provider>
		</AppWindowsContext.Provider>
		</TerminalTitleStoreContext.Provider>
	);
}

export default App;
