import './headlessBootstrap';
import { DesktopClipboardSync } from './desktopClipboardSync';
import {
	FolderLaunchQueue,
	folderLaunchOperands,
	folderLaunchRelaunchArgs,
	forwardedFolderLaunch,
	parseFolderLaunch,
} from './folderLaunch';
import { presentLocalFolderLaunch } from './nativeFolderPresentation';
import { writeFileAtomically } from '../packages/server-core/src/fileService/atomicFileWrite';
import { openLocalFolder } from '../packages/server-core/src/localFolderLaunch';
import {
	removeLegacyDesktopClipboardImages,
	sweepDesktopClipboardImages,
	writeDesktopClipboardImage,
} from './desktopClipboardImage';
import { randomUUID } from 'node:crypto';
import {
	accessSync,
	chmodSync,
	existsSync,
	type FSWatcher,
	constants as fsConstants,
	mkdirSync,
	readFileSync,
	rmSync,
	statSync,
	watch as watchFileSystemPath,
} from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
	type ByteTransport,
	createTerminayHostBytePacket,
	type HostedEndpoints,
	PRODUCTION_HOSTED_ENDPOINTS,
	sameHostedEndpoints,
	parseHostedEndpoints,
	parseTerminayHostBytePacket,
	TERMINAY_BUNDLE_SAVE_MAX_BYTES,
	type TerminalPathQuoting,
	type TerminayHostActionRequest,
	type TerminayHostConnectionProfile,
	type TerminayHostContext,
	type TerminayPairingProgressState,
} from '@terminay/protocol';
import {
	app,
	autoUpdater as nativeAutoUpdater,
	BrowserWindow,
	clipboard,
	contentTracing,
	crashReporter,
	dialog,
	ipcMain,
	Menu,
	MessageChannelMain,
	Notification,
	nativeImage,
	nativeTheme,
	powerMonitor,
	safeStorage,
	screen,
	shell,
	webContents,
} from 'electron';
import {
	aboutWindowBackground,
	applyNativeAppearance,
	windowBackground,
	titleBarOverlayColors,
} from './nativeAppearance';
import {
	AUXILIARY_WINDOW_PREFERRED_SIZE,
	closesAuxiliaryWindow,
	fitAuxiliaryWindowBounds,
} from './auxiliaryWindowPlacement';
import { LocalServerUiSession } from '../apps/terminay-desktop/src/main/localServerUiSession';
import {
	type DesktopBundleLaunch,
	DesktopServerBundleHost,
} from '../apps/terminay-desktop/src/main/serverBundleHost';
import { serverUiPartitionKey } from '../apps/terminay-desktop/src/main/serverUiPartition';
import {
	ControlSocketPlacementError,
	createMcpHost,
	type McpHost,
	type McpHostServer,
} from '../apps/terminay-server/src/index';
import { createProtectedHostKeyStore } from '../apps/terminay-server/src/remote/hostedHostKey';
import { parseHostedIceServers } from '../apps/terminay-server/src/remote/hostedPeerLifecycle';
import { loadOrCreateSessionOrigin } from '../apps/terminay-server/src/remote/sessionOrigin';
import type { McpServerCommand } from '../packages/extension-api/src/index';
import { ParakeetRuntime } from '../packages/server-core/src/aiService/parakeetRuntime';
import { APP_WINDOW_STORE_DIRECTORY_NAME } from '../packages/server-core/src/appWindows/store';
import {
	createFilePushEnrolmentPersistence,
	PushEnrolmentStore,
} from '../packages/server-core/src/push/enrolments';
import { pushOriginForSessionOrigin } from '../packages/server-core/src/push/sender';
import { launchDetachedSessionHolder } from '../packages/server-core/src/sessionHolder/factory';
import { sessionHolderEnabled as isSessionHolderEnabled } from '../packages/server-core/src/sessionHolder/paths';
import { currentHolderAddressing } from './windowsUser';
import {
	TerminalClipboardUploadReader,
	type TerminalClipboardForUpload,
} from './terminalClipboardUpload';
import {
	readClipboardFilePaths,
	readTerminalClipboardPaste,
	type TerminalClipboardPaste,
} from './terminalClipboardPaste';
import { singleInstanceRefusalMessage } from './singleInstanceRefusal';
import { prepareHolderRuntime, pruneHolderRuntimes } from './sessionHolderRuntime';
import { backgroundTerminalLimitMs } from '../packages/server-core/src/settings/backgroundTerminals';
import {
	createAutomationFileBackends,
	createJsonFileBackend,
} from '../packages/server-core/src/automationService/fileBackend';
import { AutomationRepository } from '../packages/server-core/src/automationService/repository';
import { AutomationRunLog } from '../packages/server-core/src/automationService/runLog';
import {
	agentHarnessSwitchesFromSettings,
	agentIntegrationEnabledFromSettings,
} from '../packages/server-core/src/extensions/sessionSources';
import { MacroRepository } from '../packages/server-core/src/macroService/repository';
import { WORKFLOW_RECORDS_DIRECTORY } from '../packages/server-core/src/workflowService/store';
import {
	createWorkflowTemplateFileBackend,
	WorkflowTemplateRepository,
} from '../packages/server-core/src/workflowService/templateRepository';
import {
	RecordingService,
	recordNewTerminalsFrom,
	ServerRecordingAdapter,
	startHostTerminalRecording,
} from '../packages/server-core/src/recordingService/index';
import { ServerSettingsRepository } from '../packages/server-core/src/settings/repository';
import {
	isStateReadError,
	isStateUnreadableError,
	type StateReadError,
	StateUnreadableError,
	type StateStoreName,
	takeStateRecoveryNotices,
} from '../packages/server-core/src/durableFile.ts';
import { RemoteDeviceAuthentication } from '../packages/server-core/src/remote/deviceAuthentication';
import {
	parseServerInviteState,
	ServerInviteAuthority,
} from '@terminay/server-core/remote';
import { createServerVaultComposition } from '../packages/server-core/src/settings/vaultComposition';
import {
	createNodeShellDiscoveryHost,
	ShellProfileCatalogueService,
	ShellProfileDiscoveryService,
} from '../packages/server-core/src/shellProfiles/index';
import { RootFolderBrowser } from '../packages/server-core/src/rootFolderBrowser';
import { nodeTerminalLaunchPathAuthority } from '../packages/server-core/src/terminalService/launchResolver';
import type { TerminalEvent } from '../packages/server-core/src/terminalService/index';
import { openCanonicalWorkspace } from '../packages/server-core/src/workspaceHydration';
import {
	findCommandForKeyboardEvent,
	getCommandShortcut,
	isReservedSystemAccelerator,
} from '../src/keyboardShortcuts';
import { defaultMacros, normalizeMacros } from '../src/macroSettings';
import { distanceToRect, pointInRect } from '../src/projectTabDrag';
import {
	aboutWindowDocument,
	aboutWindowExternalUrl,
} from '../src/shared/aboutWindowDocument';
import { type ServerMessagePort } from '../src/shared/serverPortTransport';
import {
	defaultTerminalSettings,
	normalizeTerminalSettings,
	selectDeviceTerminalSettings,
} from '../src/terminalSettings';
import type { MacroDefinition } from '../src/types/macros';
import type { TerminalSettings } from '../src/types/settings';
import type {
	AiTabMetadataModel,
	AppCommand,
	RemoteAccessStatus,
} from '../src/types/terminay';
import {
	AiTabMetadataService,
	warmAiTabMetadataProviderEnv,
} from './aiTabMetadata/service';
import {
	type AppUpdater,
	createAppUpdater,
	describeManualCheck,
	UPDATE_CHECK_INTERVAL_MS,
} from './appUpdater';
import { showCanonicalLaunchRecovery } from './canonicalLaunchRecovery';
import {
	CARRIED_NOTICES_FILE,
	carryStateRecoveryNotices,
	restoreCarriedStateRecoveryNotices,
	stateRecoveryNoticeText,
} from './stateRecoveryNotices';
import {
	desktopEmbeddedStorePaths,
	desktopLocalServerUiPartitionKey,
	migrateLegacyEmbeddedRecordingServerId,
	migrateLegacyEmbeddedWorkspaceServerId,
	resolveDesktopInstanceIdentity,
	unreadableDesktopInstanceIdentity,
} from './desktopInstanceIdentity';
import {
	backupDesktopServerSettings,
	commitDesktopMacros,
	commitDesktopServerSettings,
	loadDesktopMacros,
	loadDesktopServerSettings,
	loadMcpCapabilityDigests,
	loadRemoteDeviceList,
	readConnectionProfilesFile,
	readDeviceSettingsFile,
	readRemoteAccessSettingsFile,
	readWindowServerMemory,
	saveMcpCapabilityDigests,
	saveRemoteDeviceList,
	loadServerInvites,
	saveServerInvites,
	writeConnectionProfilesFile,
	writeDeviceSettingsFile,
	writeRemoteAccessSettingsFile,
	writeWindowServerMemory,
} from './desktopStateFiles';
import {
	DesktopWindowCompositionStore,
	desktopWindowCompositionKey,
} from './desktopWindowComposition';
import {
	type DesktopConnectionLane,
	type DesktopConnectionProfileRecord,
	DesktopWindowConnections,
	releaseOnDocumentLoss,
} from './desktopWindowConnections';
import {
	assertNoWindowShows,
	forgetRememberedConnection,
} from './forgetRememberedConnection';
import {
	openStartupWindowServer,
	pairingTargetWindow,
	switchWindowServer,
} from './windowServerSwitch';
import {
	chooseWindowView,
	type WindowViewKey,
	workspaceWindowTitle,
} from './windowWorkspaceView';
import {
	createProfileConnectQueue,
	DesktopWindowIds,
} from './remote/desktopWindowIdentity';
import {
	bindAppChildDiagnostics,
	bindWebContentsDiagnostics,
} from './diagnostics/electronEvents';
import { gitObservationDiagnosticEvent } from './diagnostics/gitObservation';
import { worktreeCaptureDiagnosticEvent } from './diagnostics/worktreeCapture';
import { createSessionHolderDiagnostics } from './diagnostics/sessionHolderObservation';
import { createDiagnosticsHelpMenuItems } from './diagnostics/menu';
import { DesktopPerformanceLogging } from './diagnostics/performance';
import {
	localConnectionEvent,
	windowConnectionEvent,
} from './diagnostics/connectionMilestones';
import { createLocalServerDiagnosticsSink } from './diagnostics/localServerSink';
import { removeDiagnosticsPreferences } from './diagnostics/preferences';
import { DesktopRuntimeMetrics } from './diagnostics/runtimeMetrics';
import {
	bindFatalProcessDiagnostics,
	initializeDesktopDiagnostics,
} from './diagnostics/service';
import {
	type StartupPhaseId,
	type StartupSubPhaseId,
	StartupTimeline,
} from './diagnostics/startupTimeline';
import { TerminalResourceSampler } from '../packages/server-core/src/serverPerformance/terminalResources';
import { normalizeExternalUrl } from './externalUrl';
import { FileBufferService } from './fileViewer/fileBufferService';
import { abandonDesktopShutdown, runDesktopShutdown } from './desktopShutdown';
import { createUnloadGrace } from './unloadGrace';
import { createUnsavedEditsQuitGate } from './unsavedEditsQuitGate';
import {
	createGracefulQuitHandler,
	GracefulQuitDeadlineError,
} from './gracefulQuit';
import {
	appQuitChoice,
	createAppQuitConfirmationDialog,
	planAppQuit,
} from './appQuitPlan';
import { createAppBadgeTracker } from './appBadge';
import {
	bindMainWindowCloseConfirmation,
	createCloseConfirmationDialog,
} from './mainWindowCloseConfirmation';
import {
	connectDesktopHostedRemote,
	type DesktopHostedSignalOptions,
	type DesktopInviteRequest,
	enrolDesktopByInvite,
	isHostedDesktopOrigin,
	requestDesktopInvite,
} from './remote/desktopHostedConnection';
import { ACCOUNT_STATE_FILE, AccountStateStore } from './account/accountStateStore';
import {
	type AccountInviteAnswer,
	type AccountServer,
	AccountSync,
} from './account/accountSync';
import {
	refuseAccountUse,
} from './account/accountWindowAccess';
import { establishDesktopDevicePairing } from './remote/desktopPairing';
import {
	DesktopPairingAttempts,
	runDesktopPairingAttempt,
} from './remote/desktopPairingAttempt';
import {
	createDesktopReconnectTransport,
	type DesktopReconnectTransport,
} from './remote/desktopReconnect';
import { createDesktopBootstrappedWebRtcConnection } from './remote/desktopWebRtcBootstrap';
import { resolveDesktopWebRtcRuntimeRoot } from './remote/desktopWebRtcRuntimeRoot';
import {
	createEphemeralTestProtectedValueCodec,
	DesktopDeviceCredentialStore,
	type ProtectedValueCodec,
} from './remote/deviceCredentialStore';
import { exposeOnStartup } from './remote/exposeOnStartup';
import { hostedPairingDiagnosticEvent } from './remote/hostedPairingDiagnostics';
import { DesktopServerOwnedExposure } from './remote/serverOwnedExposure';
import { buildServerUiArchive } from './remote/serverUiArchive';
import {
	ServerTerminalAuthority,
	writePortDiagnostic,
} from './serverTerminalAuthority';
import {
	bindLocalServerUiDocumentEndpoint,
	bindRemoteServerUiDocumentEndpoint,
	resumeRemoteServerUiDocumentEndpoints,
	setRemoteEndpointTestStall,
} from './serverUiDocumentEndpoint';
import {
	assertBoundServerUiEvent,
	bindServerUiWindow,
	getServerUiPartitionName,
	forgetServerUiContextMenu,
	grantServerUiClipboardRead,
	releaseServerUiWindowBinding,
	showsBoundServerUi,
} from './serverUiHost';
import { secureSession, trustedAudioCapturePolicy } from './sessionSecurity';
import {
	desktopStartupLoadingDocument,
	STARTUP_SWITCH_TO_LOCAL_FRAGMENT,
	startupPhaseVisibilityCss,
	startupSwitchToLocalCss,
} from './startupLoadingDocument';
import {
	embeddedNotificationSettleMsOverride,
	embeddedTerminalReplayBytesOverride,
} from './testTerminalLimits';
import {
	embeddedManualServerClock,
	type ManualServerClock,
} from './testServerClock';
import { installTestTerminalHandoff } from './testTerminalHandoff';
import { installTestTerminalPresentation } from './testTerminalPresentation';
import { NOTIFICATION_SETTLE_MS } from '../packages/server-core/src/notifications/types';
import { assertTrustedIpcSender } from './trustedIpcSender';
import { resolveDesktopUserDataPath } from './userDataNamespace';
import {
	ElectronSafeStorageVaultAdapter,
	FileSafeStorageVaultRepository,
} from './vault/safeStorageVault';
import {
	applyWindowMenu,
	applyWindowMenus,
	isMenuLessCopyInput,
} from './windowMenuPolicy';
import {
	BARE_ALT_MENU_POINT,
	clampMenuPopupPoint,
	createBareAltTracker,
	opensApplicationMenuPopup,
} from './applicationMenuPopup';
import { canonicalAuxiliaryRequest } from './auxiliaryRouteAllowList';
import { buildTerminayMenu } from './terminayMenu';
import { buildTextFieldMenu } from './textFieldMenu';
import {
	createEmbeddedWorkspaceStateBackend,
	embeddedBuiltInExtensionArtifactRoot,
	embeddedWorkspacePersistenceFault,
	isEmbeddedWorkspacePersistenceError,
} from './workspacePersistence';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
/**
 * Leaves room for the project tab bar, sidebar group tabs, the active group's
 * pane titles, and a usable workspace body. The flat sidebar solver treats
 * anything smaller as an explicitly unsupported embedded/web presentation
 * rather than clipping titles.
 */
const MAIN_PROJECT_WINDOW_MIN_HEIGHT = 260;
const desktopTestCredentialCodec =
	process.env.TERMINAY_TEST === '1'
		? createEphemeralTestProtectedValueCodec(
				process.env.TERMINAY_TEST_CREDENTIAL_KEY,
			)
		: undefined;

process.env.APP_ROOT = path.join(__dirname, '..');
app.setName('Terminay');

const customUserDataPath = process.env.TERMINAY_USER_DATA_DIR?.trim();
const resolvedUserDataPath = resolveDesktopUserDataPath({
	appDataPath: app.getPath('appData'),
	...(customUserDataPath ? { customPath: customUserDataPath } : {}),
	isDevelopmentBuild:
		process.env.TERMINAY_DEVELOPMENT_SOURCE_WORKSPACES === '1',
	isPackaged: app.isPackaged,
});
if (resolvedUserDataPath) {
	app.setPath('userData', resolvedUserDataPath);
}
const nativeFolderQueue = new FolderLaunchQueue(reportNativeFolderError);
const nativeFolderInvocation = {
	kind: 'terminay-folder-launch',
	args: folderLaunchOperands(process.argv, app.isPackaged),
	cwd: process.cwd(),
};
// Register before ready: Launch Services can deliver the opening document early.
app.on('open-file', (event, folder) => {
	event.preventDefault();
	submitNativeFolders([folder], process.cwd());
});
if (!app.requestSingleInstanceLock(nativeFolderInvocation)) {
	// The primary owns completion; a folder invocation acknowledges submission.
	try {
		if (parseFolderLaunch(nativeFolderInvocation.args, nativeFolderInvocation.cwd).length > 0) {
			app.exit(0);
			process.exit(0);
		}
	} catch (error) {
		console.error('[Terminay] Folder launch failed:', error instanceof Error ? error.message : 'Invalid arguments.');
		app.exit(2);
		process.exit(2);
	}
	console.error(singleInstanceRefusalMessage(app.getPath('userData')));
	app.exit(1);
	process.exit(1);
}
// Notifications and taskbar grouping are keyed by this id on Windows. It is
// electron-builder's appId, which the installer's shortcut carries too.
if (process.platform === 'win32') app.setAppUserModelId('com.terminay.app');
// A second launch exits above; the first brings its window forward.
app.on('second-instance', (_event, argv, workingDirectory, data) => {
	const invocation = forwardedFolderLaunch(data);
	const folders = submitNativeFolders(
		invocation?.args ?? folderLaunchOperands(argv, app.isPackaged),
		invocation?.cwd ?? workingDirectory,
	);
	if (folders) return;
	const window =
		BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().at(-1);
	if (window === undefined || window.isDestroyed()) return;
	if (window.isMinimized()) window.restore();
	window.show();
	window.focus();
});
submitNativeFolders(nativeFolderInvocation.args, nativeFolderInvocation.cwd);

function submitNativeFolders(args: readonly string[], cwd: string): boolean {
	try {
		const folders = parseFolderLaunch(args, cwd);
		nativeFolderQueue.submit(folders);
		return folders.length > 0;
	} catch (error) {
		reportNativeFolderError(error);
		return true;
	}
}
function reportNativeFolderError(error: unknown): void {
	const message = (
		error instanceof Error ? error.message : 'The folder could not be opened.'
	).slice(0, 500);
	console.error('[Terminay] Folder launch failed:', message);
	void app
		.whenReady()
		.then(() =>
			dialog.showMessageBox({
				type: 'error',
				title: 'Could not open folder in Terminay',
				message,
				detail:
					'Check that the folder exists and is accessible, then try again.',
			}),
		);
}

/** The settings files are read on nearly every host interaction. Re-reading
 * them from disk each time is invisible in this process's own CPU numbers but
 * shows up as sustained load in any endpoint-security agent that authorizes
 * every open. Cache the parsed value and let a directory watch invalidate it,
 * so an external edit is still picked up without a read per call.
 *
 * These live here, above every module-scope construction below, because the
 * first `readTerminalSettings()` can run while this module is still
 * evaluating. Declared further
 * down, the bundler hoists them as uninitialised bindings, the watch is armed
 * against them anyway, and the first event the app's own startup writes trips
 * over a value that is still `undefined`. */
let cachedTerminalSettings: TerminalSettings | undefined;
let terminalSettingsWatcher: FSWatcher | undefined;

/**
 * Canonical stores read while this module is still evaluating: the instance
 * id and the device and remote-access settings. A StateUnreadableError there
 * would abort the main process before any window exists, so it is held here
 * and raised by `prepareEmbeddedRuntime` once the startup window can show the
 * recovery document. Until then nothing writes a held store, so a corrupt
 * file is never replaced by the in-memory stand-in used meanwhile. A file that
 * could not be read at all is held as its StateReadError (ADR-0173): the
 * recovery offers Retry only, never Start fresh, because nothing is corrupt.
 */
const unreadableStartupStores = new Map<
	StateStoreName,
	StateUnreadableError | StateReadError
>();

function carriedStateRecoveryNoticesPath(): string {
	return path.join(app.getPath('userData'), CARRIED_NOTICES_FILE);
}
// Notices a recovery relaunch carried over are told by this run, if it opens.
try {
	restoreCarriedStateRecoveryNotices(carriedStateRecoveryNoticesPath());
} catch {
	/* a lost notice never stops startup */
}

function holdStartupStateError(
	error: unknown,
	store: StateStoreName,
): StateUnreadableError | StateReadError {
	// Any other failure to read the store is held the same way: it must not
	// abort module evaluation, and it must not stand in as saved state either.
	if (isStateReadError(error)) {
		if (!unreadableStartupStores.has(store))
			unreadableStartupStores.set(store, error);
		return error;
	}
	const held = isStateUnreadableError(error)
		? error
		: new StateUnreadableError(store);
	if (!unreadableStartupStores.has(held.store))
		unreadableStartupStores.set(held.store, held);
	return held;
}

function assertStartupStoreWritable(store: StateStoreName): void {
	const held = unreadableStartupStores.get(store);
	if (held !== undefined) throw held;
}

/** Startup has raised (or cleared) the held store errors. A read error
 * after this point is passing, not a startup failure: it is not held. */
let heldStartupStatesRaised = false;

/** Raise the first held store error, so it reaches the bootstrap recovery. */
function raiseHeldStartupStateError(): void {
	heldStartupStatesRaised = true;
	for (const held of unreadableStartupStores.values()) throw held;
}

const embeddedDesktopInstance = (() => {
	try {
		return resolveDesktopInstanceIdentity(app.getPath('userData'));
	} catch (error) {
		holdStartupStateError(error, 'desktop-identity');
		// Never written. Startup stops at recovery before anything is stored
		// under it.
		return unreadableDesktopInstanceIdentity(app.getPath('userData'));
	}
})();
const embeddedServerId = embeddedDesktopInstance.id;
const embeddedStorePaths = desktopEmbeddedStorePaths(embeddedDesktopInstance);
const embeddedLocalProfileId =
	LocalServerUiSession.profileIdFor(embeddedServerId);

// Desktop runs the bundle packaged with it for every connection, so the
// per-server verified bundle cache written by older versions is dead material.
// Remove it rather than leave verified remote code on disk.
try {
	rmSync(embeddedStorePaths.retiredUiBundleCache, {
		force: true,
		recursive: true,
	});
} catch {
	// A cache directory that cannot be removed must never prevent startup.
}

try {
	if (process.env.TERMINAY_TEST === '1' && resolvedUserDataPath) {
		app.setAppLogsPath(path.join(resolvedUserDataPath, 'logs'));
	} else {
		app.setAppLogsPath();
	}
} catch {
	process.stderr.write(
		'[Terminay diagnostics] application log path setup failed\n',
	);
}
app.commandLine.appendSwitch(
	'enable-features',
	'DocumentPolicyIncludeJSCallStacksInCrashReports',
);
const desktopDiagnostics = await initializeDesktopDiagnostics({
	app,
	crashReporter,
});
const unbindFatalProcessDiagnostics =
	bindFatalProcessDiagnostics(desktopDiagnostics);
const unbindAppChildDiagnostics = bindAppChildDiagnostics({
	app,
	diagnostics: desktopDiagnostics,
});
const desktopPerformanceLogging = new DesktopPerformanceLogging({
	app,
	contentTracing,
	diagnostics: desktopDiagnostics,
	listWebContents: () => webContents.getAllWebContents(),
});

/** Always-on, in-memory only. Never reaches the diagnostics writer. */
const desktopStartupTimeline = new StartupTimeline();
/** The window painting the pre-server loading document, while it is doing so. */
let startupPhaseWindow: BrowserWindow | null = null;
/** Repaints are dropped once the verified bundle navigation has begun, so the
 * phase line can never race the handoff that replaces the whole document. */
let startupPhasePaintingStopped = false;
/** Keys of inserted phase rules, newest last, so superseded ones are removed. */
let startupPhaseCssKeys: string[] = [];
/** Reveals run one at a time. */
let startupPhaseReveals: Promise<void> = Promise.resolve();

/** Windows currently presenting the Performance Log route, and the release
 * handle each one holds on the lightweight collector. Sampling runs only while
 * this map is non-empty. */
const performanceLogWindows = new Map<number, () => void>();

const desktopRuntimeMetrics = new DesktopRuntimeMetrics({
	app,
	onSample: () => {
		void broadcastPerformanceSnapshot();
	},
});
const desktopTerminalResources = new TerminalResourceSampler();

/** Open a startup phase and reveal its line on the loading document.
 * Revealing is a style insertion, never a navigation, so it cannot destroy the
 * renderer's execution context or interrupt the dot animation. It is also not
 * awaited: a phase is never delayed by the line that names it. */
function beginStartupPhase(id: StartupPhaseId | StartupSubPhaseId): void {
	desktopStartupTimeline.begin(id);
	revealStartupPhaseLine(id);
}

function endStartupPhase(id: StartupPhaseId | StartupSubPhaseId): void {
	desktopStartupTimeline.end(id);
}

function revealStartupPhaseLine(id: StartupPhaseId | StartupSubPhaseId): void {
	const window = startupPhaseWindow;
	if (window === null || startupPhasePaintingStopped || window.isDestroyed())
		return;
	// Serialize so two phases cannot interleave their insert/remove pairs.
	// Correctness does not depend on this: the rule form makes the newest rule
	// win regardless. Serializing only keeps the stylesheet from growing.
	startupPhaseReveals = startupPhaseReveals
		.then(async () => {
			if (startupPhasePaintingStopped || window.isDestroyed()) return;
			const key = await window.webContents.insertCSS(
				startupPhaseVisibilityCss(id),
			);
			const stale = startupPhaseCssKeys;
			startupPhaseCssKeys = [key];
			for (const previous of stale) {
				if (window.isDestroyed()) return;
				await window.webContents
					.removeInsertedCSS(previous)
					.catch(() => undefined);
			}
		})
		.catch(() => {
			// A failed reveal leaves the previously shown line in place.
		});
}

/** Called once the verified bundle navigation owns the window. */
function stopStartupPhasePainting(): void {
	startupPhasePaintingStopped = true;
	startupPhaseWindow = null;
	startupPhaseCssKeys = [];
}

export const VITE_DEV_SERVER_URL = process.env['VITE_DEV_SERVER_URL'];
export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron');
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist');
export const SERVER_UI_DIST = path.join(process.env.APP_ROOT, 'dist-web');

let localServerUiSession: LocalServerUiSession;
let remoteServerUiBundleHost: DesktopServerBundleHost;
let embeddedStartupWindowForRecovery: BrowserWindow | null = null;

/** A window can be closed while Local startup is deliberately paused on the
 * host-owned recovery document. The UI session does not exist yet in that
 * state, so teardown must be a no-op instead of throwing from Electron's
 * `closed` callback. */
function releaseLocalServerUiSessionSafely(webContentsId: number): void {
	try {
		localServerUiSession?.release(webContentsId);
	} catch (error) {
		void desktopDiagnostics
			.record(
				{
					component: 'renderer',
					event: 'renderer.bootstrap.failed',
					message: error,
					severity: 'warning',
					source: 'canonical-window-teardown',
				},
				{ channel: 'lifecycle' },
			)
			.catch(() => undefined);
	}
}

/** Recovery diagnostics are intentionally best effort: their writer may be
 * the failed dependency, and must never make a caught startup failure fatal. */
function recordCanonicalRecoveryDiagnostic(message: unknown): Promise<void> {
	return desktopDiagnostics
		.record(
			{
				component: 'renderer',
				event: 'renderer.bootstrap.failed',
				message,
				severity: 'error',
				source: 'canonical-launch-recovery',
			},
			{ channel: 'lifecycle' },
		)
		.catch(() => undefined);
}

function recordDesktopHostedPeerDiagnostic(
	type: 'candidate-pair' | 'connection-failed' | 'connection-status',
	fields: Readonly<Record<string, string | number>>,
): void {
	void desktopDiagnostics
		.record(
			{
				component: 'renderer',
				event: `remote.hosted-peer.${type}`,
				fields,
				severity: type === 'connection-failed' ? 'warning' : 'info',
				source: 'desktop-hosted-peer',
			},
			{ channel: 'lifecycle' },
		)
		.catch(() => undefined);
}
const localServerUiPartitionKey = desktopLocalServerUiPartitionKey(
	embeddedServerId,
	embeddedLocalProfileId,
);

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
	? path.join(process.env.APP_ROOT, 'public')
	: RENDERER_DIST;

async function openInBrowser(url: unknown): Promise<void> {
	await shell.openExternal(normalizeExternalUrl(url));
}


async function readClipboardItemText(
	item: Electron.ClipboardItem,
	type: string,
): Promise<string | null> {
	if (!item.types.includes(type)) return null;
	try {
		const payload = await item.getType(type);
		if (!(payload instanceof Blob)) return null;
		const text = await payload.text();
		return text.length > 0 ? text : null;
	} catch {
		return null;
	}
}

/** Each clipboard item's `text/uri-list`, in order. */
async function readClipboardUriLists(
	items: Electron.ClipboardItem[],
): Promise<string[]> {
	const lists: string[] = [];
	for (const item of items) {
		const value = await readClipboardItemText(item, 'text/uri-list');
		if (value) lists.push(value);
	}
	return lists;
}

async function readClipboardImagePath(
	items: Electron.ClipboardItem[],
): Promise<string | null> {
	const item = items.find((candidate) => candidate.types.includes('image/png'));
	if (!item) return null;
	const payload = await item.getType('image/png').catch(() => null);
	if (!(payload instanceof Blob)) return null;
	const imageBytes = Buffer.from(await payload.arrayBuffer());
	if (imageBytes.length === 0) return null;
	try {
		return await writeDesktopClipboardImage(imageBytes, app.getPath('userData'));
	} catch (error) {
		process.stderr.write(
			`[Terminay] clipboard image not written: ${error instanceof Error ? error.message : String(error)}\n`,
		);
		throw error;
	}
}

/** Terminal-ready clipboard contents, with any path quoted for the
 * terminal's shell (ADR-0190). */
async function readTerminalClipboard(
	pathQuoting: TerminalPathQuoting,
): Promise<TerminalClipboardPaste> {
	const items = await clipboard.read();
	return readTerminalClipboardPaste(
		{
			readUriLists: () => readClipboardUriLists(items),
			readText: () => clipboard.readText(),
			readImagePath: () => readClipboardImagePath(items),
		},
		pathQuoting,
	);
}

const terminalClipboardUploadReader = new TerminalClipboardUploadReader();
const desktopClipboardSync = new DesktopClipboardSync({
	read: async () => {
		const items = await clipboard.read();
		if (
			(await readClipboardFilePaths(() => readClipboardUriLists(items)))
				.length > 0
		)
			return undefined;
		return clipboard.readText();
	},
	write: (text) => clipboard.writeText(text),
	schedule: (callback, ms) => {
		const timer = setTimeout(callback, ms);
		timer.unref();
		return () => clearTimeout(timer);
	},
});

/** A paste bound for a terminal on another server: copied files are named here
 * and their bytes read back in parts, so only the terminal's server paths are
 * ever inserted. */
async function readTerminalClipboardForUpload(): Promise<TerminalClipboardForUpload> {
	const items = await clipboard.read();
	return terminalClipboardUploadReader.read({
		readUriList: async () => {
			for (const item of items) {
				const value = await readClipboardItemText(item, 'text/uri-list');
				if (value) return value;
			}
			return null;
		},
		readText: () => clipboard.readText(),
		readPng: async () => {
			const item = items.find((candidate) => candidate.types.includes('image/png'));
			if (!item) return null;
			const payload = await item.getType('image/png').catch(() => null);
			return payload instanceof Blob ? new Uint8Array(await payload.arrayBuffer()) : null;
		},
	});
}

function isAppNavigation(url: string): boolean {
	try {
		const parsedUrl = new URL(url);

		if (VITE_DEV_SERVER_URL) {
			return parsedUrl.origin === new URL(VITE_DEV_SERVER_URL).origin;
		}

		if (parsedUrl.protocol !== 'file:') {
			return false;
		}

		const filePath = fileURLToPath(parsedUrl);
		const relativePath = path.relative(RENDERER_DIST, filePath);

		return (
			relativePath.length > 0 &&
			!relativePath.startsWith('..') &&
			!path.isAbsolute(relativePath)
		);
	} catch {
		return false;
	}
}

/** Privileged IPC is accepted only from the top-level, known Terminay app
 * renderer. Payload validation alone is insufficient because a subframe or
 * foreign document could otherwise invoke the same preload-exposed channel. */
function assertTrustedAppSender(
	event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent,
): void {
	assertTrustedIpcSender(event, {
		isAllowedNavigation: isAppNavigation,
		isKnownWindow: (sender) => {
			const window = BrowserWindow.fromWebContents(
				sender as Electron.WebContents,
			);
			return (
				window !== null && !window.isDestroyed() && isTrustedAppWindow(window)
			);
		},
	});
}

function isTrustedAppWindow(window: BrowserWindow): boolean {
	return appWindows.has(window);
}

function isTrustedDictationWindow(window: BrowserWindow): boolean {
	return appWindows.has(window);
}

const allowPrimaryWindowPermission = trustedAudioCapturePolicy(
	(requestingWebContents) => {
		const contents = requestingWebContents as Electron.WebContents;
		if (contents.isDestroyed()) return false;
		const window = BrowserWindow.fromWebContents(contents);
		return (
			window !== null && !window.isDestroyed() && isTrustedDictationWindow(window)
		);
	},
	(requestingWebContents) =>
		(requestingWebContents as Electron.WebContents).getURL(),
);

/** Apply the process-wide, renderer-agnostic hardening shared by every native
 * shell. The exact navigation allowlist belongs to the current server-UI
 * document binding in `bindServerUiWindow`: a Desktop window can legitimately
 * switch from the embedded bundle to a verified remote bundle, whose file root
 * is not this application's static `dist` directory. Keeping the old
 * application-root allowlist here silently prevented that committed switch and
 * left the Connections dialog mounted. */
function securePrimaryWindow(window: BrowserWindow): void {
	const contents = window.webContents;
	contents.setWindowOpenHandler(() => ({ action: 'deny' }));
	contents.on('will-attach-webview', (event) => event.preventDefault());
	secureSession(contents.session, allowPrimaryWindowPermission);
	bindTextFieldMenu(window);
}

/** Open a text field's context menu, with the spell checker's corrections. */
function bindTextFieldMenu(window: BrowserWindow): void {
	const contents = window.webContents;
	contents.on('context-menu', (_event, params) => {
		if (window.isDestroyed()) return;
		const template = buildTextFieldMenu(params, contents);
		if (template === null) return;
		const [width, height] = window.getContentSize();
		const menu = Menu.buildFromTemplate(template);
		// A reload or a server switch keeps these contents, and the menu belongs
		// to the page it was opened on.
		const closeWithPage = (
			_navigation: unknown,
			_url: string,
			isInPlace: boolean,
			isMainFrame: boolean,
		) => {
			if (!isMainFrame || isInPlace) return;
			for (const item of menu.items) item.enabled = false;
			menu.closePopup(window);
		};
		contents.on('did-start-navigation', closeWithPage);
		forgetServerUiContextMenu(contents);
		menu.popup({
			window,
			callback: () => {
				if (contents.isDestroyed()) return;
				contents.off('did-start-navigation', closeWithPage);
				forgetServerUiContextMenu(contents);
			},
			sourceType: params.menuSourceType,
			// The event's own point: the keyboard, a pen and touch leave the
			// pointer elsewhere.
			...clampMenuPopupPoint(params, { width, height }),
		});
	});
}

function getBrandAssetPath(filename: string): string | null {
	const candidates = [
		path.join(process.env.VITE_PUBLIC, filename),
		path.join(process.cwd(), 'public', filename),
		path.join(app.getAppPath(), 'public', filename),
		path.join(process.env.APP_ROOT, 'public', filename),
	];

	for (const candidate of candidates) {
		if (existsSync(candidate)) {
			return candidate;
		}
	}

	return null;
}

function getWindowIconPath(): string | undefined {
	if (process.platform === 'win32') {
		return (
			getBrandAssetPath('icon.ico') ??
			getBrandAssetPath('terminay.png') ??
			undefined
		);
	}

	if (process.platform === 'darwin') {
		return (
			getBrandAssetPath('icon.icns') ??
			getBrandAssetPath('terminay.png') ??
			undefined
		);
	}

	return (
		getBrandAssetPath('terminay.png') ??
		getBrandAssetPath('terminay.svg') ??
		undefined
	);
}

let terminalZoomLevel = 0;

function sendTerminalZoom(webContents: Electron.WebContents): void {
	if (webContents.isDestroyed()) return;
	webContents.send('server-ui-host:event', {
		type: 'terminal.zoom',
		zoomLevel: terminalZoomLevel,
	});
}

function broadcastZoomChange(): void {
	for (const window of BrowserWindow.getAllWindows()) {
		sendTerminalZoom(window.webContents);
	}
}

function zoomIn(): void {
	if (terminalZoomLevel < 10) {
		terminalZoomLevel++;
		broadcastZoomChange();
	}
}

function zoomOut(): void {
	if (terminalZoomLevel > -5) {
		terminalZoomLevel--;
		broadcastZoomChange();
	}
}

function resetZoom(): void {
	terminalZoomLevel = 0;
	broadcastZoomChange();
}

// Shell-profile discovery is constructed before the embedded authority. Keep
// that lifecycle state explicit so its reference callback cannot mistake an
// uninitialised binding for a published workspace authority.
let serverTerminalAuthority: ServerTerminalAuthority | null = null;
// The Terminay MCP host every server composes (ADR-0108): the control
// endpoint, capability store, tools, permission gate, and connected-server
// gateway. Made once the server settings are loaded, so a stored "MCP off"
// governs every terminal launched from then on.
let mcpHost: McpHost | null = null;
let removeAgentSettingsObserver: (() => void) | undefined;
let desktopRemoteExposure: DesktopServerOwnedExposure;
let appliedAgentIntegrationSetting: boolean | null = null;
let applyAgentIntegrationPromise = Promise.resolve();

function applyAgentIntegrationSetting(
	settings: TerminalSettings,
): Promise<void> {
	const enabled = settings.agentIntegration.enabled;
	applyAgentIntegrationPromise = applyAgentIntegrationPromise
		.catch(() => undefined)
		.then(async () => {
			if (appliedAgentIntegrationSetting === enabled) {
				return;
			}

			const serverAgents = serverTerminalAuthority?.agents;
			if (serverAgents !== undefined) {
				await serverTerminalAuthority?.composition.start();
				serverAgents.setIntegrationEnabled(enabled);
			}
			appliedAgentIntegrationSetting = enabled;
		})
		.catch((error) => {
			appliedAgentIntegrationSetting = null;
			console.error(
				'[agent-status] failed to apply integration setting',
				error,
			);
		});
	return applyAgentIntegrationPromise;
}

// BrowserWindow identity outlives a renderer document and its transferred
// MessagePort. Keep the selected authority separately so a reload reconnects
// the same profile instead of allowing the Local load hook to take over.
const remoteProfileBindingsByWebContents = new Map<number, string>();
// Each native window is its own client window to a remote server.
const desktopWindowIds = new DesktopWindowIds();
const desktopProfileConnects = createProfileConnectQueue();
const auxiliaryWindowsByPresentation = new Map<string, BrowserWindow>();
/** The route each auxiliary window opens on. A request made while the window
 * is still on its loading document replaces it; the mount reads it. */
const auxiliaryRouteByWebContents = new Map<number, string>();
const mountingAuxiliaryWebContents = new Set<number>();
/** Settings-family windows, as opposed to torn-off workspace windows. */
const auxiliaryWindows = new WeakSet<BrowserWindow>();
const launchRecoveryWebContents = new Set<number>();
const deferredCanonicalLaunches = new Map<number, () => Promise<void>>();

type RememberedRemoteConnection = {
	id: string;
	kind: 'device' | 'standalone';
	label: string;
	origin: string;
	/** Server identity learned from the authenticated pairing transcript. */
	serverId?: string;
};

const rememberedRemoteConnections = new Map<
	string,
	RememberedRemoteConnection
>();
let rememberedRemoteConnectionsLoaded = false;

function rememberedRemoteConnectionsPath(): string {
	return path.join(app.getPath('userData'), 'connection-profiles.json');
}

/** Throws StateUnreadableError when the profile list is corrupt and has no
 * good earlier copy; it is then left unloaded, so nothing overwrites it. */
function loadRememberedRemoteConnections(): void {
	if (rememberedRemoteConnectionsLoaded) return;
	const raw = readConnectionProfilesFile(rememberedRemoteConnectionsPath());
	rememberedRemoteConnectionsLoaded = true;
	if (raw === undefined) return;
	for (const candidate of raw) {
		try {
			if (
				typeof candidate !== 'object' ||
				candidate === null ||
				Array.isArray(candidate)
			)
				continue;
			const value = candidate as Record<string, unknown>;
			if (
				typeof value.id !== 'string' ||
				typeof value.label !== 'string' ||
				typeof value.origin !== 'string' ||
				(value.kind !== 'device' && value.kind !== 'standalone')
			)
				continue;
			const origin = new URL(value.origin);
			if (
				(origin.protocol !== 'https:' &&
					!(
						origin.protocol === 'http:' &&
						['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
					)) ||
				origin.username ||
				origin.password ||
				origin.pathname !== '/' ||
				origin.search ||
				origin.hash
			)
				continue;
			rememberedRemoteConnections.set(value.id, {
				id: value.id,
				kind: value.kind,
				label: value.label,
				origin: origin.origin,
				...(typeof value.serverId === 'string' &&
				/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(value.serverId)
					? { serverId: value.serverId }
					: {}),
			});
		} catch {
			// One malformed profile entry is skipped; the others still load.
		}
	}
}

/** The connection menu contains only non-secret profile metadata. Write it as
 * one replacement so a reconnect never observes half a newly paired profile. */
function rememberRemoteConnection(profile: RememberedRemoteConnection): void {
	loadRememberedRemoteConnections();
	rememberedRemoteConnections.set(profile.id, profile);
	persistRememberedRemoteConnections();
	publishRememberedRemoteConnections();
}

function persistRememberedRemoteConnections(): void {
	// A list that could not be read is never replaced by a partial one.
	loadRememberedRemoteConnections();
	writeConnectionProfilesFile(rememberedRemoteConnectionsPath(), [
		...rememberedRemoteConnections.values(),
	]);
}

/** What encrypts this device's own secrets: the operating system. */
function desktopSecretCodec(): ProtectedValueCodec {
	return (
		desktopTestCredentialCodec ?? {
			backend: selectedSafeStorageBackend,
			decrypt: (encrypted) => safeStorage.decryptString(encrypted),
			encrypt: (plainText) => safeStorage.encryptString(plainText),
			isAvailable: () => safeStorage.isEncryptionAvailable(),
		}
	);
}

function createDesktopDeviceCredentialStore(): DesktopDeviceCredentialStore {
	return new DesktopDeviceCredentialStore({
		codec: desktopSecretCodec(),
		directory: path.join(app.getPath('userData'), 'remote-device-credentials'),
	});
}

/** Optional account sync (ADR-0230, ADR-0231). It does nothing until the user
 * signs in, and every secret it holds stays in here. */
const accountSync = new AccountSync({
	store: new AccountStateStore({
		file: path.join(app.getPath('userData'), ACCOUNT_STATE_FILE),
		codec: {
			backend: () => desktopSecretCodec().backend?.(),
			decrypt: (encrypted) => desktopSecretCodec().decrypt(encrypted),
			encrypt: (plainText) => desktopSecretCodec().encrypt(plainText),
			isAvailable: () => desktopSecretCodec().isAvailable(),
		},
	}),
	endpoints: () => configuredHostedEndpoints(),
	servers: () => {
		loadRememberedRemoteConnections();
		return [
			{
				profileId: embeddedLocalProfileId,
				label: 'Local',
				recordName: os.hostname().replace(/\.local$/iu, ''),
				embedded: true,
				exposed: localServerIsExposed(),
				serverId: embeddedServerId,
			},
			...[...rememberedRemoteConnections.values()]
				.sort((left, right) => left.label.localeCompare(right.label))
				.map((remote) => ({
					profileId: remote.id,
					label: remote.label,
					embedded: false,
					origin: remote.origin,
					...(remote.serverId === undefined
						? {}
						: { serverId: remote.serverId }),
				})),
		];
	},
	openBrowser: (url) => openInBrowser(url),
	confirmRemoteAccess: ({ label, origin, displayName, appServer }) =>
		confirmAccountAction({
			title: 'Account access',
			message: `Allow access to ${label} through your Puzed account?`,
			detail: `Server: ${origin}\nSigned in as ${displayName} on ${appServer}.\n\nDevices signed in to this account can join without a pairing link or match code. Anyone who gains access to your account could add a device. Turning access off later leaves existing devices authorised until you revoke them.`,
			verb: 'Enable account access',
		}),
	confirmKeyChange: (displayName) =>
		confirmAccountAction({
			title: 'Account key changed',
			message: `The key for ${displayName} changed. Did you change or reset your password?`,
			detail:
				'Continue only if you did. This computer’s servers will be saved again under the new key. If you did not, choose Cancel and sign out.',
			verb: 'Continue',
		}),
	confirmDeleteRecords: () =>
		confirmAccountAction({
			title: 'Delete account data',
			message: 'Delete every server from your account?',
			detail:
				'This does not revoke any device’s access to a server. The servers stay on this computer and on every device that has opened them. Devices that have not opened them yet stop finding them. An invite that was already copied can work for up to 30 days. This cannot be undone.',
			verb: 'Delete',
		}),
	invites: askServerAboutInvites,
	identity: accountServerIdentity,
	consent: {
		choice: () =>
			(desktopRemoteExposure as DesktopServerOwnedExposure | undefined)
				?.accountConsent,
		allow: (proof) => desktopRemoteExposure.allowAccount(proof),
		decline: () => desktopRemoteExposure.declineAccount(),
	},
	rename: renameRememberedRemoteConnection,
	forget: forgetOnThisComputer,
	hasCredential: async (origin) =>
		(await createDesktopDeviceCredentialStore().loadDevice(origin)) !== null,
	enrol: (record) =>
		enrolDesktopByInvite({
			...desktopHostedPeerOptions(),
			origin: record.sessionOrigin,
			serverId: record.serverId,
			hostPublicKey: record.hostPublicKey,
			invite: record.invite,
			deviceName: 'Terminay Desktop',
		}),
	remember: ({ label, origin, serverId }) => {
		loadRememberedRemoteConnections();
		const existing = [...rememberedRemoteConnections.values()].find(
			(candidate) => candidate.origin === origin,
		);
		const id = existing?.id ?? `remote:${randomUUID()}`;
		rememberRemoteConnection({
			id,
			kind: 'standalone',
			label: existing?.label ?? label,
			origin,
			serverId,
		});
		return id;
	},
	onChanged: publishAccountState,
	onBackgroundError: (error) => {
		console.warn(
			'[account-sync] background work failed:',
			error instanceof Error ? error.message : 'unknown error',
		);
	},
});

/** Whether other devices can reach this computer's own server now. */
function localServerIsExposed(): boolean {
	const exposure = desktopRemoteExposure as
		| DesktopServerOwnedExposure
		| undefined;
	return exposure?.getStatus().isRunning === true;
}

/** What this computer recorded of a server when it paired with it. */
async function accountServerIdentity(server: AccountServer) {
	if (server.embedded) return desktopRemoteExposure.syncIdentity();
	if (server.origin === undefined || server.serverId === undefined)
		return undefined;
	const pinned = await createDesktopDeviceCredentialStore().loadPinnedHostKey(
		server.origin,
	);
	return pinned === null
		? undefined
		: {
				serverId: server.serverId,
				sessionOrigin: server.origin,
				hostPublicKey: pinned.publicKey,
			};
}

/** A synced server becomes an ordinary connection the first time it is opened;
 * any other profile is already one. */
async function ordinaryProfileId(profileId: string): Promise<string> {
	return accountSync.isSyncedProfile(profileId)
		? accountSync.open(profileId)
		: profileId;
}

/** Asked in Desktop's own dialog: a window runs a bundle a server supplied,
 * so its word is not enough for either of these. */
async function confirmAccountAction(
	question: Readonly<{
		title: string;
		message: string;
		detail: string;
		verb: string;
	}>,
): Promise<boolean> {
	const options: Electron.MessageBoxOptions = {
		type: 'warning',
		title: question.title,
		message: question.message,
		detail: question.detail,
		buttons: ['Cancel', question.verb],
		defaultId: 0,
		cancelId: 0,
		noLink: true,
	};
	const parent = BrowserWindow.getFocusedWindow();
	const { response } =
		parent === null
			? await dialog.showMessageBox(options)
			: await dialog.showMessageBox(parent, options);
	return response === 1;
}

/** Every window on the Local bundle shows the same account and the same synced
 * servers. No other window is told that anything changed. */
function publishAccountState(): void {
	const state = accountSync.snapshot();
	for (const window of BrowserWindow.getAllWindows()) {
		const connections = windowConnectionsByWebContents.get(
			window.webContents.id,
		);
		if (
			connections?.primaryProfileId !== embeddedLocalProfileId ||
			!showsBoundServerUi(window.webContents)
		)
			continue;
		window.webContents.send('server-ui-host:event', {
			type: 'account.changed',
			state,
		});
		connections.refresh();
	}
}

/** What a short hosted peer of Desktop's own needs. */
function desktopHostedPeerOptions() {
	const webrtcRuntimeRoot = resolveDesktopWebRtcRuntimeRoot({
		isPackaged: app.isPackaged,
		resourcesPath: process.resourcesPath,
		environment: process.env,
	});
	if (webrtcRuntimeRoot === undefined)
		throw new Error(
			'This build of Terminay cannot open remote connections, so it cannot sync servers.',
		);
	return {
		webrtcRuntimeRoot,
		store: createDesktopDeviceCredentialStore(),
		hostedEndpoints: configuredHostedEndpoints(),
		iceServers: parseHostedIceServers(
			readEmbeddedRemoteAccessSettings().webRtcIceServers,
		),
		signal: desktopHostedSignalOptions(),
	};
}

async function askServerAboutInvites(
	server: AccountServer,
	request: DesktopInviteRequest,
): Promise<AccountInviteAnswer> {
	if (server.embedded) return askEmbeddedServerAboutInvites(request);
	const { origin } = server;
	if (origin === undefined)
		throw new Error('That server is no longer saved on this computer.');
	const answered = await desktopProfileConnects.run(server.profileId, () =>
		requestDesktopInvite({
			...desktopHostedPeerOptions(),
			origin,
			...(server.serverId === undefined
				? {}
				: { expectedServerId: server.serverId }),
			request,
		}),
	);
	return { ...answered, sessionOrigin: origin };
}

/** The Local server is in this process, so it is asked directly. */
function askEmbeddedServerAboutInvites(
	request: DesktopInviteRequest,
): AccountInviteAnswer {
	const exposure = desktopRemoteExposure as
		| DesktopServerOwnedExposure
		| undefined;
	if (exposure === undefined)
		throw new Error('The Local server is still starting. Try again.');
	if (request.action === 'end') {
		const identity = exposure.syncIdentity();
		const deviceRemoved =
			!exposure.endSyncInvites(request.chainId) &&
			exposure.syncEndedByRevocation;
		return { ...identity, answer: { status: 'ended', deviceRemoved } };
	}
	if (request.action === 'enable')
		throw new Error('Use Local settings to allow account access.');
	if (request.action === 'access')
		return {
			...exposure.syncIdentity(),
			answer: {
				status: 'access',
				access: exposure.accountAccessFor(request.accountProof),
			},
		};
	try {
		const { invite, ...identity } =
			request.action === 'start'
				? exposure.createSyncInvite(
						undefined,
						undefined,
						request.again,
						request.accountProof,
					)
				: exposure.createSyncInvite(
						request.chainId,
						request.inviteId,
						false,
						request.accountProof,
					);
		return {
			...identity,
			answer: { status: 'live', ...(invite === undefined ? {} : { invite }) },
		};
	} catch (error) {
		if ((error as { code?: unknown }).code === 'consent-required')
			return {
				...exposure.syncIdentity(),
				answer: { status: 'consent-required' },
			};
		if ((error as { code?: unknown }).code !== 'chain-ended') throw error;
		return {
			...exposure.syncIdentity(),
			answer: {
				status: 'ended',
				deviceRemoved: exposure.syncEndedByRevocation,
			},
		};
	}
}

/** The renderer supplies a bounded opaque payload only. The native host owns
 * destination selection and writes through a same-directory temporary file so
 * cancellation/failure cannot leave a partial requested destination. */
async function savePreviewDownload(
	window: BrowserWindow,
	action: Extract<
		TerminayHostActionRequest['action'],
		{ type: 'preview.download' }
	>,
): Promise<{ canceled: boolean }> {
	// The renderer names the file; it never picks the folder.
	const result = await dialog.showSaveDialog(window, {
		defaultPath: path.basename(action.filename),
		title: 'Save preview download',
	});
	if (result.canceled || result.filePath === undefined)
		return { canceled: true };
	const bytes = Buffer.from(action.bytesBase64, 'base64');
	if (bytes.byteLength === 0 || bytes.byteLength > 16 * 1024 * 1024)
		throw new Error('Preview download payload is invalid.');
	// Keeps a replaced file's mode and fits any name (ADR-0204).
	await writeFileAtomically(result.filePath, bytes);
	return { canceled: false };
}

/** An Import & Export bundle: bounded bytes and a plain .json name, never a
 * path. The user picks the destination in the save dialog. */
async function saveImportExportBundle(
	window: BrowserWindow,
	action: Extract<
		TerminayHostActionRequest['action'],
		{ type: 'import-export.bundle.save' }
	>,
): Promise<{ canceled: boolean }> {
	const bytes = Buffer.from(action.bytesBase64, 'base64');
	if (bytes.byteLength === 0 || bytes.byteLength > TERMINAY_BUNDLE_SAVE_MAX_BYTES)
		throw new Error('Bundle payload is invalid.');
	const result = await dialog.showSaveDialog(window, {
		defaultPath: path.basename(action.filename),
		title: 'Export Terminay bundle',
		filters: [{ name: 'Terminay bundle', extensions: ['json'] }],
	});
	if (result.canceled || result.filePath === undefined)
		return { canceled: true };
	// A bundle holds item content as plain text: it stays owner-only.
	await writeFileAtomically(result.filePath, bytes, { mode: 0o600 });
	return { canceled: false };
}

function selectedSafeStorageBackend(): string | undefined {
	const backend = (
		safeStorage as typeof safeStorage & {
			getSelectedStorageBackend?: () => string | undefined;
		}
	).getSelectedStorageBackend;
	return typeof backend === 'function' ? backend.call(safeStorage) : undefined;
}

// A project torn off into its own window (or merged into another) travels as an
// opaque payload built by the renderer. Main only needs the terminal session
// ids so it can re-home ownership of the live PTYs to the receiving window.
// Project-host (index.html) windows, as opposed to the auxiliary settings /
// macros / recordings / edit windows. Multi-window project tabs are peers.
const appWindows = new Set<BrowserWindow>();
const workspaceViewByWebContents = new Map<number, string>();
// A server-UI document has exactly one opaque byte endpoint.  Rebinding a
// Desktop window from Local to a paired server must retire the Local endpoint
// before the new preload announces readiness; otherwise both endpoint owners
// can race to deliver a port and the new document can reconnect to Local.
const documentEndpointUnbindByWebContents = new Map<number, () => void>();

// One window holds one primary connection plus an attached set. The registry
// is per native window and is torn down with it, so no attached transport can
// outlive the document that asked for it.
const windowConnectionsByWebContents = new Map<
	number,
	DesktopWindowConnections
>();

/** How main shows a server in one window. Each window registers its own. */
type WindowServerController = Readonly<{
	window: BrowserWindow;
	isAuxiliary: boolean;
	/** True for a window that is not a torn-off workspace view. */
	isMainWorkspace: boolean;
	currentProfileId: () => string;
	/** What the window is presenting, once it has mounted a workspace. */
	currentViewKey: () => WindowViewKey | undefined;
	mountRemote: (
		profile: RememberedRemoteConnection,
		remote: Readonly<{ launch: DesktopBundleLaunch; transport: ByteTransport }>,
	) => Promise<void>;
	mountLocal: () => Promise<void>;
}>;

const windowServerControllers = new Map<number, WindowServerController>();

function windowServerMemoryPath(): string {
	return path.join(app.getPath('userData'), 'window-server.v1.json');
}

/** Which server the workspace window last showed. Device-local presentation
 * state: a profile id and nothing else. */
function rememberWindowServer(profileId: string): void {
	try {
		writeWindowServerMemory(windowServerMemoryPath(), profileId);
	} catch {
		// Where the window reopens is a convenience; failing to record it must
		// not fail the switch that just happened.
	}
}

function readRememberedWindowServer(): string | undefined {
	try {
		return readWindowServerMemory(windowServerMemoryPath());
	} catch {
		// A cache that cannot even be set aside reopens on Local.
		return undefined;
	}
}

/**
 * Show a remembered server, or Local, in one window. The window keeps its
 * current server until the next one's transport is open.
 */
async function switchWindowToServer(
	requestingWebContentsId: number,
	profileId: string,
	options?: Readonly<{ keepAuxiliary?: BrowserWindow }>,
): Promise<void> {
	const requesting = windowServerControllers.get(requestingWebContentsId);
	// A choice made in an auxiliary window is about its workspace window.
	const parent = requesting?.isAuxiliary
		? requesting.window.getParentWindow()
		: null;
	const controller =
		requesting?.isAuxiliary && parent !== null && !parent.isDestroyed()
			? windowServerControllers.get(parent.webContents.id)
			: requesting;
	if (
		controller === undefined ||
		controller.isAuxiliary ||
		controller.window.isDestroyed()
	)
		throw new Error('There is no workspace window to show that server in.');
	const targetId = controller.window.webContents.id;
	profileId = await ordinaryProfileId(profileId);
	loadRememberedRemoteConnections();
	const outcome = await switchWindowServer({
		profileId,
		currentProfileId: controller.currentProfileId(),
		localProfileId: embeddedLocalProfileId,
		isRemembered: (id) => rememberedRemoteConnections.has(id),
		connectRemote: (id) => {
			const profile = rememberedRemoteConnections.get(id);
			if (profile === undefined)
				throw new Error('That server is no longer saved on this computer.');
			return prepareCanonicalDesktopRemoteConnection(
				profile,
				desktopWindowIds.for(targetId),
			);
		},
		mountRemote: (id, remote) => {
			const profile = rememberedRemoteConnections.get(id);
			if (profile === undefined)
				throw new Error('That server is no longer saved on this computer.');
			return controller.mountRemote(profile, remote);
		},
		discardRemote: (remote) =>
			remote.transport.close({ code: 'normal' }).then(() => undefined),
		mountLocal: controller.mountLocal,
		// Settings, Macros and the like present the server of the window they
		// were opened from, so they go when that window shows another.
		beforeMount: () => {
			for (const child of controller.window.getChildWindows())
				if (child !== options?.keepAuxiliary && !child.isDestroyed())
					child.close();
		},
	});
	if (outcome === 'switched' && controller.isMainWorkspace)
		rememberWindowServer(profileId);
}

/** How long the server the window is returning to may take before the
 * loading state offers Local instead. */
const STARTUP_OFFER_LOCAL_AFTER_MS = 2_000;

/**
 * Open the startup window on the server it last showed. The loading state
 * stays up until that server answers, so the window never shows Local on its
 * way to another server.
 */
async function openStartupWindow(window: BrowserWindow): Promise<void> {
	const targetId = window.webContents.id;
	const controller = windowServerControllers.get(targetId);
	loadRememberedRemoteConnections();
	let requestLocal: () => void = () => undefined;
	const localRequested = new Promise<void>((resolve) => {
		requestLocal = resolve;
	});
	// The loading document runs no script: its one link is a fragment, and
	// following it is the request.
	const onInPageNavigation = (_event: unknown, url: string) => {
		if (url.endsWith(STARTUP_SWITCH_TO_LOCAL_FRAGMENT)) requestLocal();
	};
	window.webContents.on('did-navigate-in-page', onInPageNavigation);
	try {
		const outcome = await openStartupWindowServer({
			rememberedProfileId: readRememberedWindowServer(),
			localProfileId: embeddedLocalProfileId,
			isRemembered: (id) =>
				controller !== undefined && rememberedRemoteConnections.has(id),
			connectRemote: (id) => {
				const profile = rememberedRemoteConnections.get(id);
				if (profile === undefined)
					throw new Error('That server is no longer saved on this computer.');
				beginStartupPhase('last-server-connect');
				return prepareCanonicalDesktopRemoteConnection(
					profile,
					desktopWindowIds.for(targetId),
				).catch((error: unknown) => {
					console.error('[main] The last server did not answer', error);
					throw error;
				});
			},
			mountRemote: async (id, remote) => {
				const profile = rememberedRemoteConnections.get(id);
				if (profile === undefined || controller === undefined)
					throw new Error('That server is no longer saved on this computer.');
				await controller.mountRemote(profile, remote).catch((error: unknown) => {
					console.error('[main] The last server failed to open', error);
					throw error;
				});
				deferredCanonicalLaunches.delete(targetId);
			},
			discardRemote: (remote) =>
				remote.transport.close({ code: 'normal' }).then(() => undefined),
			mountLocal: () => launchDeferredCanonicalWindow(window),
			localRequested,
			offerLocalAfterMs: STARTUP_OFFER_LOCAL_AFTER_MS,
			offerLocal: () => {
				if (startupPhasePaintingStopped || window.isDestroyed()) return;
				void window.webContents
					.insertCSS(startupSwitchToLocalCss())
					.catch(() => undefined);
			},
			// The verified bundle navigation now owns the window; stop repainting
			// the loading document so a phase line can never race the handoff.
			beforeMount: () => {
				endStartupPhase('last-server-connect');
				stopStartupPhasePainting();
			},
		});
		// Choosing Local is a choice of server like any other, so the window
		// reopens there. A server that merely did not answer stays remembered.
		if (outcome === 'local-requested')
			rememberWindowServer(embeddedLocalProfileId);
	} finally {
		if (!window.isDestroyed())
			window.webContents.off('did-navigate-in-page', onInPageNavigation);
	}
}

/** Open a new window showing a remembered server, or Local. */
async function openServerInNewWindow(profileId: string): Promise<void> {
	let opened: BrowserWindow | null;
	profileId = await ordinaryProfileId(profileId);
	if (profileId === embeddedLocalProfileId) {
		opened = createWindow();
	} else {
		loadRememberedRemoteConnections();
		const profile = rememberedRemoteConnections.get(profileId);
		if (profile === undefined)
			throw new Error('That server is no longer saved on this computer.');
		// The window does not exist yet; it adopts this id once it does.
		const windowId = desktopWindowIds.mint();
		const lanes = await openDesktopRemoteLanes(profile, windowId);
		try {
			opened = createWindow({
				serverUiLaunch: await prepareCanonicalRemoteLaunch(profile, lanes),
				serverUiTransport: lanes.transport,
			});
		} catch (error) {
			await lanes.transport.close({ code: 'normal' }).catch(() => undefined);
			throw error;
		}
		if (opened !== null) {
			desktopWindowIds.adopt(opened.webContents.id, windowId);
			remoteProfileBindingsByWebContents.set(opened.webContents.id, profile.id);
		}
	}
	if (opened === null) throw new Error('Desktop is closing.');
	const window = opened;
	window.once('ready-to-show', () => {
		if (window.isDestroyed()) return;
		window.show();
		window.focus();
	});
}

/** Every window lists the same remembered set, so each is told when it changes. */
function publishRememberedRemoteConnections(): void {
	for (const connections of windowConnectionsByWebContents.values())
		connections.refresh();
}

/** Rename changes display metadata only. Local is not a remembered profile. */
function renameRememberedRemoteConnection(
	profileId: string,
	label: string,
): void {
	loadRememberedRemoteConnections();
	const profile = rememberedRemoteConnections.get(profileId);
	if (profile === undefined)
		throw new Error('That connection profile is no longer available.');
	rememberedRemoteConnections.set(profileId, { ...profile, label });
	persistRememberedRemoteConnections();
	publishRememberedRemoteConnections();
}

/**
 * Rename a connection everywhere it is listed: here, and on the user's other
 * devices when it is in their account.
 */
async function renameConnection(
	profileId: string,
	label: string,
): Promise<void> {
	if (accountSync.isSyncedProfile(profileId)) {
		await accountSync.renameServer(profileId, label);
		return;
	}
	renameRememberedRemoteConnection(profileId, label);
	accountSync.changed(profileId);
}

/** Forget a connection here, and in the account when it is there. */
async function forgetConnection(profileId: string): Promise<void> {
	assertNoWindowShows(profileId, [...windowConnectionsByWebContents.values()]);
	await accountSync.removeServer(profileId);
	if (!accountSync.isSyncedProfile(profileId))
		await forgetOnThisComputer(profileId);
}

/** A bundle that a server supplied may ask for either, so Desktop asks the
 * user itself before a change reaches their other devices. */
async function confirmAccountWideChange(
	profileId: string,
	verb: 'Rename' | 'Forget',
): Promise<void> {
	if (!accountSync.inAccount(profileId)) return;
	loadRememberedRemoteConnections();
	const label = rememberedRemoteConnections.get(profileId)?.label ?? 'this server';
	const confirmed = await confirmAccountAction({
		title: `${verb} server`,
		message: `${verb} ${label} on all your devices?`,
		detail:
			verb === 'Forget'
				? 'It is in your account, so every device signed in to your account changes too. This does not revoke server access: a device that already opened it keeps access until you revoke it on that server.'
				: 'It is in your account, so every device signed in to your account changes too.',
		verb,
	});
	if (!confirmed) throw new Error('Nothing was changed.');
}

/**
 * Forget removes this device's credential and metadata for a remembered
 * server. It changes nothing on that server: the device stays authorized there
 * until it is revoked.
 */
async function forgetOnThisComputer(
	profileId: string,
): Promise<void> {
	loadRememberedRemoteConnections();
	const forgotten = await forgetRememberedConnection({
		profileId,
		localProfileId: embeddedLocalProfileId,
		profiles: rememberedRemoteConnections,
		windows: [...windowConnectionsByWebContents.values()],
		removeCredential: (origin) =>
			createDesktopDeviceCredentialStore().remove(origin),
		removeProfile: (id) => {
			rememberedRemoteConnections.delete(id);
			persistRememberedRemoteConnections();
		},
	});
	if (forgotten) publishRememberedRemoteConnections();
}

/** Device-local window composition, persisted beside geometry. */
const desktopWindowCompositions = new DesktopWindowCompositionStore(
	path.join(app.getPath('userData'), 'window-composition.v1.json'),
);

/**
 * Two open windows can share a presentation identity — two Local windows show
 * the same profile and the same default view — and their compositions must not
 * overwrite each other. Each window takes the lowest free slot beside that
 * identity and gives it back when it closes, so reopening the same windows
 * finds the same records rather than a BrowserWindow id that no restart keeps.
 */
const desktopCompositionSlotsInUse = new Map<string, Set<number>>();
const desktopCompositionSlotByWebContents = new Map<
	number,
	Readonly<{ identity: string; slot: number }>
>();

function claimDesktopCompositionSlot(
	webContentsId: number,
	identity: string,
): number {
	releaseDesktopCompositionSlot(webContentsId);
	let used = desktopCompositionSlotsInUse.get(identity);
	if (used === undefined) {
		used = new Set<number>();
		desktopCompositionSlotsInUse.set(identity, used);
	}
	let slot = 0;
	while (used.has(slot)) slot += 1;
	used.add(slot);
	desktopCompositionSlotByWebContents.set(webContentsId, { identity, slot });
	return slot;
}

function releaseDesktopCompositionSlot(webContentsId: number): void {
	const held = desktopCompositionSlotByWebContents.get(webContentsId);
	if (held === undefined) return;
	desktopCompositionSlotByWebContents.delete(webContentsId);
	const used = desktopCompositionSlotsInUse.get(held.identity);
	if (used === undefined) return;
	used.delete(held.slot);
	if (used.size === 0) desktopCompositionSlotsInUse.delete(held.identity);
}

/** The non-secret profile records the `connections` capability may name. Synced
 * servers are named only to a window that may use the account. */
function desktopConnectionProfileRecords(
	withSynced: boolean,
): readonly DesktopConnectionProfileRecord[] {
	loadRememberedRemoteConnections();
	return Object.freeze([
		Object.freeze({
			id: embeddedLocalProfileId,
			isLocal: true,
			label: 'Local',
			serverId: embeddedServerId,
		}),
		...[...rememberedRemoteConnections.values()]
			.sort((left, right) => left.label.localeCompare(right.label))
			.map((remote) =>
				Object.freeze({
					id: remote.id,
					isLocal: false,
					label: remote.label,
					...(remote.serverId === undefined
						? {}
						: { serverId: remote.serverId }),
				}),
			),
		...(withSynced ? accountSync.syncedProfiles() : []).map((synced) =>
			Object.freeze({
				id: synced.id,
				isLocal: false,
				label: synced.label,
				serverId: synced.serverId,
				synced: true,
			}),
		),
	]);
}

/**
 * Open one attached connection for a window and hand its document a dedicated
 * byte endpoint.
 *
 * Local uses the same private MessagePort the embedded authority already
 * speaks; a remote profile reuses the existing per-profile transport
 * establishment, so its device credential is consumed here in main and never
 * reaches the renderer. The renderer receives an opaque `MessagePort` and the
 * sanitized server identity that binds every packet on it.
 */
async function openDesktopConnectionLane(
	target: BrowserWindow,
	ownerId: number,
	profile: DesktopConnectionProfileRecord,
	connectionId: string,
	onLost: () => void,
	signal: AbortSignal,
): Promise<DesktopConnectionLane> {
	const deliver = (serverId: string, port: Electron.MessagePortMain) => {
		if (target.isDestroyed()) throw new Error('Desktop window is closed.');
		// An attachment released with its document, detached, or replaced
		// while it opened must not post a stale endpoint to the next document.
		signal.throwIfAborted();
		target.webContents.postMessage(
			'server-ui-host:connection-endpoint',
			{ connectionId, serverId },
			[port],
		);
	};
	if (profile.isLocal) {
		if (serverTerminalAuthority === null)
			throw new Error('The Local server is unavailable.');
		signal.throwIfAborted();
		const channel = new MessageChannelMain();
		// One window holds several Local lanes at once — its primary document
		// endpoint and every attached connection — and the authority evicts an
		// owner slot when it is claimed again. Each connection owns its own slot,
		// so replacing one endpoint never closes another connection's port.
		serverTerminalAuthority.acceptRendererPort(
			channel.port1 as unknown as ServerMessagePort,
			{
				ownerId: `${ownerId}:${connectionId}`,
				lane: 'attached',
				webContentsId: ownerId,
			},
		);
		try {
			deliver(embeddedServerId, channel.port2);
		} catch (error) {
			channel.port1.close();
			channel.port2.close();
			throw error;
		}
		return Object.freeze({
			serverId: embeddedServerId,
			close: () => channel.port1.close(),
		});
	}
	loadRememberedRemoteConnections();
	const remote = rememberedRemoteConnections.get(profile.id);
	if (remote === undefined)
		throw new Error('That connection profile is no longer available.');
	const lanes = await openDesktopRemoteLanes(
		remote,
		desktopWindowIds.for(ownerId),
		undefined,
		undefined,
		signal,
	);
	try {
		const serverId =
			lanes.serverId ??
			remote.serverId ??
			(await readRemoteServerIdentity(remote.origin, signal));
		const channel = new MessageChannelMain();
		let closed = false;
		const close = async () => {
			if (closed) return;
			closed = true;
			channel.port1.close();
			await lanes.transport.close({ code: 'normal' }).catch(() => undefined);
		};
		channel.port1.on('message', ({ data }) => {
			if (closed) return;
			try {
				const packet = parseTerminayHostBytePacket(data, serverId);
				void lanes.transport.send(packet.frame).catch(() => {
					void close().finally(onLost);
				});
			} catch {
				void close().finally(onLost);
			}
		});
		channel.port1.start();
		try {
			await lanes.transport.open(signal);
		} catch (error) {
			closed = true;
			channel.port1.close();
			channel.port2.close();
			throw error;
		}
		void (async () => {
			for await (const frame of lanes.transport.incoming) {
				if (closed) return;
				channel.port1.postMessage(
					createTerminayHostBytePacket(serverId, frame),
				);
			}
		})()
			.catch(() => undefined)
			.finally(() => {
				if (closed) return;
				void close().finally(onLost);
			});
		try {
			deliver(serverId, channel.port2);
		} catch (error) {
			closed = true;
			channel.port1.close();
			channel.port2.close();
			await lanes.transport.close({ code: 'normal' }).catch(() => undefined);
			throw error;
		}
		return Object.freeze({ serverId, close });
	} catch (error) {
		await lanes.transport.close({ code: 'normal' }).catch(() => undefined);
		throw error;
	}
}

function sanitizedDesktopConnectionProfiles(
	selectedProfileId: string,
): Readonly<{
	profile: Readonly<{
		id: string;
		isLocal: boolean;
		label: string;
		status: 'connected' | 'offline' | 'unavailable';
	}>;
	profiles: readonly Readonly<{
		id: string;
		isLocal: boolean;
		label: string;
		status: 'connected' | 'offline' | 'unavailable';
	}>[];
}> {
	loadRememberedRemoteConnections();
	const profiles = [
		{
			id: embeddedLocalProfileId,
			isLocal: true,
			label: 'Local',
			status:
				selectedProfileId === embeddedLocalProfileId
					? ('connected' as const)
					: ('offline' as const),
		},
		...[...rememberedRemoteConnections.values()]
			.sort((left, right) => left.label.localeCompare(right.label))
			.map((remote) => ({
				id: remote.id,
				isLocal: false,
				label: remote.label,
				status:
					remote.id === selectedProfileId
						? ('connected' as const)
						: ('offline' as const),
			})),
	];
	const profile = profiles.find(
		(candidate) => candidate.id === selectedProfileId,
	);
	if (profile === undefined)
		throw new Error('The Desktop window profile is unavailable.');
	return Object.freeze({
		profile: Object.freeze(profile),
		profiles: Object.freeze(
			profiles.map((candidate) => Object.freeze(candidate)),
		),
	});
}

function getRunningTerminalCount(): number {
	const authority = serverTerminalAuthority;
	if (authority === null) return 0;
	return authority.list().filter((session) => {
		// A session can be listed while its activity is not registered, and
		// asking then throws. This runs while the application is quitting,
		// where an uncaught error aborts the process instead of quitting it.
		try {
			return (
				authority.activity.get({
					serverId: session.serverId,
					projectId: session.projectId,
					sessionId: session.id,
				})?.foregroundBusy === true
			);
		} catch {
			return false;
		}
	}).length;
}

async function getRunningTerminalCountForWindow(
	webContentsId: number,
): Promise<number> {
	const authority = serverTerminalAuthority;
	if (authority === null) return 0;
	// A torn-off window owns a logical workspace view.  Its terminal stream can
	// still be replaying into the new renderer when the user closes the window,
	// so a transient renderer subscription is not a safe destructive-close
	// boundary.  Resolve the terminal scope from the canonical view instead.
	const viewId = workspaceViewByWebContents.get(webContentsId);
	const projectIds = authority.workspace.state.views[viewId ?? '']?.projectIds;
	if (projectIds === undefined) return 0;
	const observations = await Promise.all(
		[...new Set(projectIds)].map(async (projectId) => {
			try {
				return await authority.service.observeProjectForegroundProcesses(
					projectId,
				);
			} catch {
				// Missing observation is not a running process.
				return [];
			}
		}),
	);
	return observations.flat().filter((observation) => observation.foregroundBusy)
		.length;
}

if (process.env.TERMINAY_TEST === '1') {
	Object.defineProperty(
		globalThis,
		'__terminayTestRunningTerminalCountForWindow',
		{
			configurable: true,
			value: getRunningTerminalCountForWindow,
		},
	);
	// The revision of the workspace the embedded server holds now, so a test
	// can wait until a window has drawn everything committed so far.
	Object.defineProperty(globalThis, '__terminayTestWorkspaceRevision', {
		configurable: true,
		value: () => serverTerminalAuthority?.workspace.state.revision ?? 0,
	});
}

// macOS Dock tile, and on Linux the launcher count of desktops that read one.
// Elsewhere Electron reports failure, which is the specified outcome.
const appBadge = createAppBadgeTracker((count) => {
	app.setBadgeCount(count);
});
app.on('will-quit', () => appBadge.reset());

if (process.env.TERMINAY_TEST === '1') {
	Object.defineProperty(globalThis, '__terminayTestAppBadgeTotal', {
		configurable: true,
		value: () => appBadge.total(),
	});
}

/**
 * E2E-only: the embedded server's held clock, and what a test needs to see to
 * know which period it is in. Nothing here acts on the workspace.
 */
function exposeTestServerClock(
	authority: ServerTerminalAuthority,
	clock: ManualServerClock,
): void {
	const decoder = new TextDecoder();
	// What each terminal has been sent, in order. Activity hears each write
	// before this does, so what is here has been judged as input.
	const inputs = new Map<string, string>();
	const inputDecoder = new TextDecoder();
	authority.service.onInput((identity, bytes) => {
		const previous = inputs.get(identity.sessionId) ?? '';
		inputs.set(
			identity.sessionId,
			(previous + inputDecoder.decode(bytes)).slice(-65_536),
		);
	});
	Object.defineProperty(globalThis, '__terminayTestServerClock', {
		configurable: true,
		value: Object.freeze({
			advance: (milliseconds: number) => clock.advance(milliseconds),
			notificationSettleMs: NOTIFICATION_SETTLE_MS,
			notifications: () => {
				const manager = authority.composition.notifications;
				return {
					pending: manager?.pendingCount ?? 0,
					published: Object.keys(manager?.snapshot().notifications ?? {})
						.length,
					revision: manager?.revision ?? 0,
				};
			},
			activity: (sessionId: string) => {
				const snapshot = authority.activity.snapshot().sessions[sessionId];
				return snapshot === undefined
					? undefined
					: {
							acknowledged: snapshot.acknowledged,
							attention: snapshot.attention,
							revision: authority.activity.revision,
							source: snapshot.source,
							status: snapshot.status,
						};
			},
			input: (sessionId: string) => inputs.get(sessionId) ?? '',
			// The output the server has taken in. Activity reads each chunk in the
			// same turn that retains it, so what is here has been judged.
			output: (sessionId: string) => {
				let text = '';
				let fromPosition: number | undefined;
				for (;;) {
					const read = authority.service.readRetainedOutput(sessionId, {
						maxBytes: 1 << 20,
						...(fromPosition === undefined ? {} : { fromPosition }),
					});
					text += decoder.decode(read.bytes, { stream: read.hasMore });
					if (!read.hasMore) return text;
					fromPosition = read.nextPosition;
				}
			},
		}),
	});
}

function getOpenProjectWindowCount(): number {
	let count = 0;
	for (const window of appWindows) {
		if (!window.isDestroyed()) count += 1;
	}
	return count;
}
const fileBufferService = new FileBufferService(() => app.getPath('home'));
const aiTabMetadataService = new AiTabMetadataService(app.getPath('home'));
const parakeetRuntime = new ParakeetRuntime({
	rootDirectory: path.join(app.getPath('userData'), 'dictation', 'parakeet'),
});
warmAiTabMetadataProviderEnv();

function handleServerTerminalEvent(event: TerminalEvent): void {
	if (event.type === 'exit') mcpHost?.onTerminalExit(event.sessionId);
}

const serverRecordingService = new RecordingService({
	serverId: embeddedServerId,
	recordingRoot: embeddedStorePaths.recordings,
	homeDirectory: app.getPath('home'),
	libraryIndexPath: embeddedStorePaths.recordingLibrary,
	migrateStoredMetadata: (metadata) =>
		migrateLegacyEmbeddedRecordingServerId(metadata, embeddedServerId),
	// Terminals the host opens for itself follow the server's own setting,
	// read when each is created (`startIfEnabled`).
	defaultRecordNewTerminals: () =>
		recordNewTerminalsFrom(embeddedServerSettings.settings),
});
const serverRecordingAdapter = new ServerRecordingAdapter(
	serverRecordingService,
	{
		serverId: embeddedServerId,
	},
);

const embeddedServerSettingsPath = path.join(
	app.getPath('userData'),
	'server-settings.v1.json',
);
const embeddedServerSettings = new ServerSettingsRepository({
	// A first run migrates from the device settings. Those must have been
	// read, not stood in for: defaults are never migrated as the user's.
	load: () =>
		loadDesktopServerSettings(embeddedServerSettingsPath, () => {
			assertStartupStoreWritable('device-settings');
			assertStartupStoreWritable('remote-access-settings');
			return readTerminalSettings();
		}),
	backup: (source) =>
		backupDesktopServerSettings(embeddedServerSettingsPath, source),
	commit: (state) =>
		commitDesktopServerSettings(embeddedServerSettingsPath, state),
});

/**
 * Remote exposure is a selected-server feature. Its non-secret configuration
 * therefore comes from the embedded server repository, not the Desktop
 * device-settings projection. The pairing-PIN verifier remains local and is
 * deliberately not included in the server settings snapshot.
 */
/** The configured App Server and Session Server, or production when the
 * stored pair does not validate (Settings shows why beside the field). */
function configuredHostedEndpoints(): HostedEndpoints {
	try {
		return parseHostedEndpoints(readEmbeddedRemoteAccessSettings());
	} catch {
		return PRODUCTION_HOSTED_ENDPOINTS;
	}
}

function readEmbeddedRemoteAccessSettings(): TerminalSettings['remoteAccess'] {
	const serverSettings =
		embeddedServerSettings.settings as Partial<TerminalSettings>;
	return normalizeTerminalSettings({
		...defaultTerminalSettings,
		...serverSettings,
	}).remoteAccess;
}

/** The paired devices. A list that is corrupt, or that the device registry
 * would refuse, admits nobody: it is set aside and every device pairs again
 * (ADR-0088). A list that could not be read is left in place and the load
 * fails, so no device loses its pairing to a failed read (ADR-0173). */
function loadEmbeddedRemoteDevices(
	dataRoot: string,
	serverId: string,
): ReturnType<RemoteDeviceAuthentication['listDevices']> {
	return loadRemoteDeviceList(
		path.join(dataRoot, 'remote-devices.v1.json'),
		(devices) =>
			new RemoteDeviceAuthentication({
				serverId,
				sessionOrigin: 'https://restore-check.invalid',
			}).restore(
				devices as ReturnType<RemoteDeviceAuthentication['listDevices']>,
			),
	) as ReturnType<RemoteDeviceAuthentication['listDevices']>;
}

function saveEmbeddedRemoteDevices(dataRoot: string, records: unknown): void {
	saveRemoteDeviceList(path.join(dataRoot, 'remote-devices.v1.json'), records);
}

const embeddedShellProfiles = new ShellProfileCatalogueService({
	settings: embeddedServerSettings,
	discovery: new ShellProfileDiscoveryService(
		await createNodeShellDiscoveryHost(process.env),
	),
	projectReferences: (profileId) =>
		serverTerminalAuthority === null
			? []
			: Object.values(serverTerminalAuthority.workspace.state.projects)
					.filter((project) => project.defaultShellProfileId === profileId)
					.map((project) => project.id),
});
const embeddedMacroPath = path.join(
	app.getPath('userData'),
	'server-macros.v1.json',
);
const embeddedMacros = new MacroRepository({
	load: () =>
		loadDesktopMacros(embeddedMacroPath, () => ({ macros: readMacros() })),
	commit: (state) => commitDesktopMacros(embeddedMacroPath, state),
});

// Automations: automations.v1.json + automation-runs.v1.json in userData.
const embeddedAutomationBackends = createAutomationFileBackends(
	app.getPath('userData'),
);
// Connected MCP servers: mcp-connected-servers.v1.json in userData. The file
// holds no credential; those are in the vault.
const embeddedConnectedServersBackend = createJsonFileBackend<unknown>(
	path.join(app.getPath('userData'), 'mcp-connected-servers.v1.json'),
	{ store: 'connected-servers' },
);

const embeddedAutomations = new AutomationRepository(
	embeddedAutomationBackends.definitions,
	{
		resolveMacro: async (macroId) =>
			(await embeddedMacros.load()).macros.find(
				(macro) => macro.id === macroId,
			),
	},
);
const embeddedWorkflowTemplates = new WorkflowTemplateRepository(
	createWorkflowTemplateFileBackend(app.getPath('userData')),
);
const embeddedAutomationRuns = new AutomationRunLog(
	embeddedAutomationBackends.runs,
);

/** The embedded runtime's authorities for trusted main-process callers. */
export function embeddedDesktopServices() {
	const terminal = serverTerminalAuthority;
	if (terminal === null) throw new Error('The Local server is unavailable.');
	return {
		terminal,
		settings: embeddedServerSettings,
		deviceSettings: {
			read: readTerminalSettings,
			update: updateDeviceTerminalSettings,
		},
		macros: embeddedMacros,
		workflowTemplates: embeddedWorkflowTemplates,
		automations: embeddedAutomations,
		automationRuns: embeddedAutomationRuns,
	};
}

function embeddedMacroKeyBytes(key: string): Uint8Array {
	const value = (
		{
			Enter: '\r',
			Tab: '\t',
			Escape: '\x1b',
			Backspace: '\x7f',
			ArrowUp: '\x1b[A',
			ArrowDown: '\x1b[B',
			ArrowRight: '\x1b[C',
			ArrowLeft: '\x1b[D',
		} as Readonly<Record<string, string>>
	)[key];
	if (value === undefined) throw new Error(`Unsupported macro key: ${key}`);
	return new TextEncoder().encode(value);
}

await desktopDiagnostics.record(
	{
		component: 'local-server',
		event: 'local-server.starting',
		severity: 'info',
		source: 'local-server',
	},
	{ channel: 'lifecycle' },
);
const embeddedVaultAdapter = await ElectronSafeStorageVaultAdapter.open({
	repository: new FileSafeStorageVaultRepository(
		path.join(app.getPath('userData'), 'vault', 'safe-storage.v1.json'),
	),
	codec:
		desktopTestCredentialCodec === undefined
			? {
					backend: selectedSafeStorageBackend,
					decrypt: (encrypted) => safeStorage.decryptString(encrypted),
					encrypt: (plainText) => safeStorage.encryptString(plainText),
					isAvailable: () => safeStorage.isEncryptionAvailable(),
				}
			: {
					backend:
						desktopTestCredentialCodec.backend ??
						(() => 'terminay_test_ephemeral'),
					decrypt: desktopTestCredentialCodec.decrypt,
					encrypt: desktopTestCredentialCodec.encrypt,
					isAvailable: desktopTestCredentialCodec.isAvailable,
				},
});
const embeddedVault = createServerVaultComposition(embeddedVaultAdapter);
const embeddedRuntimeReady = prepareEmbeddedRuntime();

async function prepareEmbeddedRuntime(): Promise<BrowserWindow> {
	process.stderr.write('[Terminay] waiting for app.whenReady()\n');
	desktopStartupTimeline.begin('electron-ready');
	await app.whenReady();
	desktopStartupTimeline.end('electron-ready');
	process.stderr.write('[Terminay] app.whenReady resolved\n');
	followDeviceAppearance();
	// Clipboard images older than a day go now, not only at the next paste.
	void sweepDesktopClipboardImages(app.getPath('userData'));
	// Earlier versions wrote them into the shared temporary folder (#737).
	void removeLegacyDesktopClipboardImages(app.getPath('temp'));
	desktopStartupTimeline.begin('startup-window');
	const embeddedStartupWindow = createWindow({ deferCanonicalLaunch: true });
	if (embeddedStartupWindow === null)
		throw new Error('The embedded workspace window could not be created.');
	embeddedStartupWindowForRecovery = embeddedStartupWindow;
	desktopStartupTimeline.end('startup-window');
	// Paint a self-contained loading document before any workspace, extension, or
	// server initialization. The verified server UI replaces it only once its
	// local session and document endpoint are ready. Awaiting the paint avoids
	// overlapping `loadURL` with persistence recovery, which leaves Chromium
	// pending and Playwright waiting forever for the first window.
	desktopStartupTimeline.begin('first-paint');
	try {
		await embeddedStartupWindow.loadURL(desktopStartupLoadingDocument());
		if (!embeddedStartupWindow.isDestroyed()) embeddedStartupWindow.show();
	} catch (error) {
		if (!embeddedStartupWindow.isDestroyed())
			console.error('[window] startup loading document failed', error);
	}
	desktopStartupTimeline.end('first-paint');
	// This is the only navigation the loading document ever receives. Every
	// phase, including this one, reveals its line with an inserted style rule.
	startupPhaseWindow = embeddedStartupWindow;
	revealStartupPhaseLine('first-paint');
	// Canonical Desktop stores that are corrupt with no good earlier copy stop
	// startup here, where the window can show recovery (ADR-0088): the ones
	// read during module evaluation were held until now, and the lazily read
	// ones are read now so they cannot fail later, mid-session.
	raiseHeldStartupStateError();
	loadRememberedRemoteConnections();
	desktopWindowCompositions.load();
	await embeddedMacros.load();
	beginStartupPhase('workspace-restore');
	const embeddedWorkspace = await openEmbeddedWorkspaceWithRecovery(
		embeddedStartupWindow,
	);
	endStartupPhase('workspace-restore');
	beginStartupPhase('server-compose');
	// The harness switches below are read at construction, so the settings
	// must be loaded first. Composition's own load is idempotent after this.
	await embeddedServerSettings.load();
	// Desktop keeps no switch of its own any more. It is not carried over:
	// agreeing to log this computer was not agreeing to take reports from phones.
	removeDiagnosticsPreferences(app.getPath('userData'));
	followLocalDiagnostics(embeddedServerSettings.settings);
	removeLocalDiagnosticsObserver?.();
	removeLocalDiagnosticsObserver = embeddedServerSettings.onChange((state) =>
		followLocalDiagnostics(state.settings),
	);
	const host = createMcpHost({
		serverId: embeddedServerId,
		dataRoot: app.getPath('userData'),
		placement: mcpControlSocketPlacementOptions(),
		serverCommand: getMcpServerCommand,
		clientVersion: app.getVersion(),
		homeDirectory: app.getPath('home'),
		initialSettings: embeddedServerSettings.settings,
		onSettingsChange: (listener) =>
			embeddedServerSettings.onChange((state) => listener(state.settings)),
		openTerminal: createServerOwnedTerminalSession,
		// Desktop's own state files, so a reset credential store is among the
		// recovery notices Desktop shows.
		capabilityDigests: {
			load: loadMcpCapabilityDigests,
			save: saveMcpCapabilityDigests,
		},
	});
	mcpHost = host;
	// E2E-only: a smaller retained replay window so a suite can outrun it during
	// a real Local transport loss. Inert without the E2E marker.
	const replayBytesOverride = embeddedTerminalReplayBytesOverride(process.env);
	// E2E-only: a shorter notification settle period. Inert without the marker.
	const notificationSettleOverride =
		embeddedNotificationSettleMsOverride(process.env);
	// E2E-only: activity and notifications keep the test's time. Inert without
	// the marker.
	const serverClock = embeddedManualServerClock(process.env);
	const sessionHolderDiagnosticEvent = createSessionHolderDiagnostics();
	const authority: ServerTerminalAuthority = new ServerTerminalAuthority({
		...(serverClock === undefined ? {} : { clock: serverClock }),
		serverId: embeddedServerId,
		dataRoot: app.getPath('userData'),
		...(sessionHolderEnabled()
			? {
					sessionHolder: {
						buildId: sessionHolderBuildId(),
						launch: ({ env }) => {
							const runtime = sessionHolderRuntime();
							return launchDetachedSessionHolder(
								runtime.executablePath,
								[runtime.entryPath],
								// Electron's binary runs the holder as plain Node. The holder
								// is not an application instance and opens no window.
								{ ...process.env, ELECTRON_RUN_AS_NODE: '1', ...env },
							);
						},
						limitMs: backgroundTerminalLimitMs(
							embeddedServerSettings.settings.keepTerminalsAfterQuit,
						),
					},
				}
			: {}),
		...(replayBytesOverride === undefined
			? {}
			: { maxReplayBytes: replayBytesOverride }),
		...(notificationSettleOverride === undefined
			? {}
			: { notificationSettleMs: notificationSettleOverride }),
		push: {
			enrolments: new PushEnrolmentStore(
				createFilePushEnrolmentPersistence(
					path.join(app.getPath('userData'), 'push-enrolments.v1.json'),
				),
			),
			// Posted to the manager host beside this server's own session origin.
			origin: () => {
				const sessionOrigin = desktopRemoteExposure?.currentSessionOrigin;
				return sessionOrigin === undefined
					? undefined
					: pushOriginForSessionOrigin(sessionOrigin);
			},
		},
		extensionHostChildEntrypoint: path.join(MAIN_DIST, 'extensionHostEntry.js'),
		installerWorkerEntrypoint: path.join(MAIN_DIST, 'installerWorkerEntry.js'),
		builtInExtensionArtifactRoot: embeddedBuiltInExtensionArtifactRoot({
			appRoot: process.env.APP_ROOT,
			isPackaged: app.isPackaged,
			resourcesPath: process.resourcesPath,
		}),
		botImageContextPath: app.isPackaged
			? path.join(process.resourcesPath, 'bot-image')
			: path.join(process.env.APP_ROOT ?? process.cwd(), 'docker', 'terminay-bot'),
		vault: embeddedVault,
		parakeetRuntime,
		diagnosticsSink: createLocalServerDiagnosticsSink(desktopDiagnostics),
		defaultProjectRoot: () => app.getPath('home'),
		shellProfiles: embeddedShellProfiles,
		terminalLaunchEnvironmentFor: (intent, placement) =>
			host.terminalLaunchEnvironmentFor(intent, placement),
		aiMetadata: aiTabMetadataService,
		saveSparseFile: (request) => fileBufferService.saveSparseFile(request),
		recordings: serverRecordingAdapter,
		settings: embeddedServerSettings,
		workspaceRepository: embeddedWorkspace,
		applicationFeatures: {
			mcpInstall: { serverCommand: getMcpServerCommand },
			remoteAccess: {
				getStatus: () => currentRemoteAccessStatus(),
				command: async (operation, value, readerDeviceId) => {
					switch (operation) {
						case 'toggle-server':
							return toggleRemoteServer();
						case 'create-pairing-link':
							return createRemotePairingLink();
						case 'revoke-device':
							return revokeRemoteDevice(value ?? '');
						case 'close-connection':
							return closeRemoteConnection(value ?? '');
						case 'approve-device':
							return desktopRemoteExposure.approveDevice(value ?? '');
						case 'deny-device':
							return desktopRemoteExposure.denyDevice(value ?? '');
						case 'keep-device':
							return desktopRemoteExposure.keepDevice(
								value ?? '',
								readerDeviceId,
							);
						case 'reset-identity': {
							const status = await desktopRemoteExposure.resetIdentity();
							void accountSync.connected(embeddedLocalProfileId);
							return status;
						}
						default:
							throw new Error('Remote access operation is unavailable.');
					}
				},
			},
		},
		automations: {
			repository: embeddedAutomations,
			runLog: embeddedAutomationRuns,
		},
		// A chat's and a bot execution's capability are minted where the
		// control socket lives, and only their services are handed these
		// (ADR-0068, ADR-0100).
		agentChatMcp: host.agentChatMcp,
		botTerminayMcp: host.botTerminayMcp,
		connectedServers: {
			backend: embeddedConnectedServersBackend,
			vault: embeddedVault.vault,
		},
		appWindows: {
			terminalTitle: (terminalSessionId) =>
				authority?.composition.terminalTitles?.displayedTitleForSession(
					terminalSessionId,
				),
			// Windows last as long as their terminals, across restarts (ADR-0076).
			storeDirectory: path.join(
				app.getPath('userData'),
				APP_WINDOW_STORE_DIRECTORY_NAME,
			),
			onStoreError: (error, windowId) =>
				console.warn('[app-windows] record not kept', windowId ?? '', error),
		},
		// Workflow templates, and one file per terminal session (ADR-0097).
		workflows: {
			templates: embeddedWorkflowTemplates,
			directory: path.join(
				app.getPath('userData'),
				WORKFLOW_RECORDS_DIRECTORY,
			),
		},
		macros: {
			repository: embeddedMacros,
			environmentFor: (request, target) => {
				const terminalAuthority = authority;
				const authorization = {
					...target,
					clientId: request.context.clientId,
					scope:
						request.context.authScope === 'admin'
							? ('admin' as const)
							: ('write' as const),
				};
				return {
					target,
					write: async (_candidate, bytes) => {
						await terminalAuthority.composition.terminalInputSources.write({ identity: target, clientId: request.context.clientId, source: 'macro', data: bytes, authorization });
					},
					key: async (_candidate, key) => {
						await terminalAuthority.composition.terminalInputSources.write({ identity: target, clientId: request.context.clientId, source: 'macro', data: embeddedMacroKeyBytes(key), authorization });
					},
					waitForInactivity: (_candidate, milliseconds, signal) =>
						terminalAuthority.service.waitForInactivity(target, milliseconds, {
							authorization,
							signal,
						}),
				};
			},
		},
		onEvent: handleServerTerminalEvent,
		// The token lives in the running shell and cannot be replaced, so the
		// capability follows its terminal to the new project (ADR-0074). Entering
		// the automation space would widen it to workspace reach, so that revokes.
		onTerminalRehomed: (move) => host.onTerminalRehomed(move),
		// An extension host that dies is otherwise invisible: the child suppresses
		// Node's own stack print so it can report the error itself, and a packaged
		// child has no readable stderr. Extensions are trusted code and this
		// history is local and never uploaded automatically, so the reported error
		// is recorded as it was raised.
		onExtensionHostDiagnostic: (diagnostic) => {
			void desktopDiagnostics.record(
				{
					component: 'local-server',
					event: `local-server.extension.${diagnostic.transition}`,
					fields: {
						extensionId: diagnostic.extensionId,
						...(diagnostic.exitCode === undefined
							? {}
							: { exitCode: diagnostic.exitCode }),
						...(diagnostic.signal === undefined
							? {}
							: { signal: diagnostic.signal }),
						...(diagnostic.consecutiveFailures === undefined
							? {}
							: { consecutiveFailures: diagnostic.consecutiveFailures }),
						...(diagnostic.restartAt === undefined
							? {}
							: { restartAt: diagnostic.restartAt }),
						...(diagnostic.deliberate === undefined
							? {}
							: { deliberate: diagnostic.deliberate }),
						...(diagnostic.afterChildGone === undefined
							? {}
							: { afterChildGone: diagnostic.afterChildGone }),
						...(diagnostic.errorCode === undefined
							? {}
							: { errorCode: diagnostic.errorCode }),
						...(diagnostic.failedWrites === undefined
							? {}
							: { failedWrites: diagnostic.failedWrites }),
						...(diagnostic.pendingCalls === undefined
							? {}
							: { pendingCalls: diagnostic.pendingCalls }),
						...(diagnostic.activeAgentPublications === undefined
							? {}
							: {
									activeAgentPublications: diagnostic.activeAgentPublications,
								}),
						...(diagnostic.error === undefined
							? {}
							: {
									errorName: diagnostic.error.name,
									errorMessage: diagnostic.error.message,
									...(diagnostic.error.stack === undefined
										? {}
										: { errorStack: diagnostic.error.stack }),
								}),
					},
					severity:
						diagnostic.transition === 'failed' ||
						diagnostic.transition === 'quarantined'
							? 'error'
							: diagnostic.transition === 'channel-write-failed' ||
									diagnostic.transition === 'child-error' ||
									(diagnostic.transition === 'child-exited' &&
										diagnostic.deliberate !== true)
								? 'warning'
								: 'info',
					source: 'local-server-extensions',
				},
				{ channel: 'lifecycle' },
			);
		},
		agentHarnessSwitches: agentHarnessSwitchesFromSettings(
			embeddedServerSettings.settings,
		),
		// A session source's own account of what went wrong, such as a provider
		// it could not read or a process watch running degraded. It carries no
		// path or conversation content.
		onAgentSessionSourceDiagnostic: (record) => {
			void desktopDiagnostics.record(
				{
					component: 'local-server',
					event: 'local-server.agent.source-diagnostic',
					fields: {
						sourceId: record.sourceId,
						extensionId: record.extensionId,
						code: record.diagnostic.code,
						message: record.diagnostic.message,
					},
					severity: 'warning',
					source: 'local-server-agents',
				},
				{ channel: 'lifecycle' },
			);
		},
		onAgentSessionSourceStartFailure: (sourceId, error) => {
			void desktopDiagnostics.record(
				{
					component: 'local-server',
					event: 'local-server.agent.source-start-failed',
					fields: {
						sourceId,
						errorMessage:
							error instanceof Error ? error.message : String(error),
					},
					severity: 'warning',
					source: 'local-server-agents',
				},
				{ channel: 'lifecycle' },
			);
		},
		onRendererConnection: (observation) => {
			void desktopDiagnostics
				.record(localConnectionEvent(observation), { channel: 'lifecycle' })
				.catch(() => undefined);
		},
		onDeliveryDiagnostic: (diagnostic) => {
			if (diagnostic.phase !== 'terminal_congestion') return;
			void desktopDiagnostics.record(
				{
					component: 'local-server',
					event: 'local-server.terminal-congestion',
					fields: {
						code: diagnostic.code,
						queuedBytes: diagnostic.queuedBytes,
						queuedFrames: diagnostic.queuedFrames,
						confirmedPosition: diagnostic.confirmedPosition,
						headPosition: diagnostic.headPosition,
					},
					severity: 'warning',
					source: 'local-server-protocol',
				},
				{ channel: 'lifecycle' },
			);
		},
		revealPathOnHost: (target) => shell.showItemInFolder(target),
		onFileOperationFailure: (failure) => {
			void desktopDiagnostics.record(
				{
					component: 'local-server',
					event: 'local-server.file-operation.failed',
					fields: {
						operation: failure.operation,
						code: failure.code,
					},
					severity: 'warning',
					source: 'local-server-files',
				},
				{ channel: 'lifecycle' },
			);
		},
		onGitObservation: (report) => {
			void desktopDiagnostics.record(gitObservationDiagnosticEvent(report), {
				channel: 'lifecycle',
			});
		},
		onWorktreeCaptureObservation: (report) => {
			void desktopDiagnostics.record(worktreeCaptureDiagnosticEvent(report), {
				channel: 'lifecycle',
			});
		},
		onSessionHolderObservation: (report) => {
			void desktopDiagnostics.record(sessionHolderDiagnosticEvent(report), {
				channel: 'lifecycle',
			});
		},
	});
	endStartupPhase('server-compose');
	beginStartupPhase('workspace-init');
	await recoverEmbeddedWorkspaceOperation(embeddedStartupWindow, () =>
		authority.initializeWorkspace(),
	);
	serverTerminalAuthority = authority;
	if (serverClock !== undefined) exposeTestServerClock(authority, serverClock);
	if (process.env.TERMINAY_TEST === '1') {
		Object.defineProperty(globalThis, '__terminayTestTerminalHandoff', {
			configurable: true,
			value: installTestTerminalHandoff(authority.service),
		});
		Object.defineProperty(globalThis, '__terminayTestTerminalPresentation', {
			configurable: true,
			value: installTestTerminalPresentation(
				authority.service,
				authority.composition.terminalOperations,
			),
		});
	}
	endStartupPhase('workspace-init');
	beginStartupPhase('mcp-endpoint');
	removeAgentSettingsObserver?.();
	let accountEndpoints = configuredHostedEndpoints();
	removeAgentSettingsObserver = embeddedServerSettings.onChange((state) => {
		applyServerAgentSettings(state.settings);
		// A sign-in belongs to one App Server, so another one shows its own.
		const endpoints = configuredHostedEndpoints();
		if (sameHostedEndpoints(endpoints, accountEndpoints)) return;
		accountEndpoints = endpoints;
		accountSync.endpointsChanged();
	});
	// Desktop compiles Server Core from source and the MCP host types it from
	// the built package: one class, two declarations of its private members.
	await host.bind(authority as unknown as McpHostServer);
	endStartupPhase('mcp-endpoint');
	beginStartupPhase('bundle-hosts');
	localServerUiSession = new LocalServerUiSession({
		bundleRoot: SERVER_UI_DIST,
		serverId: authority.service.serverId,
	});
	remoteServerUiBundleHost = new DesktopServerBundleHost({
		capabilities: {
			clipboardWrite: 1,
			clipboardSync: 1,
			filePicker: 1,
			nativeMenus: 1,
			nativeWindows: 1,
			notifications: 1,
			osIntegration: 1,
			updater: 1,
			connections: 1,
			// No `account`: a server supplied this bundle (ADR-0230). It may only
			// ask for the account page, which opens on the Local server's bundle.
			accountPage: 1,
		},
	});
	endStartupPhase('bundle-hosts');
	beginStartupPhase('remote-exposure');
	const desktopWebRtcRuntimeRoot = resolveDesktopWebRtcRuntimeRoot({
		isPackaged: app.isPackaged,
		resourcesPath: process.resourcesPath,
		environment: process.env,
	});
	const dataRoot = app.getPath('userData');
	// The pairing PIN is gone: any verifier left by an earlier build is dead
	// material and is removed rather than read.
	rmSync(getRemotePairingPinVerifierPath(), { force: true });
	desktopRemoteExposure = new DesktopServerOwnedExposure({
		serverId: authority.service.serverId,
		hostKeyStore: createProtectedHostKeyStore({
			file: path.join(dataRoot, 'remote-host-key.v2.protected.json'),
			legacyPlaintextFile: path.join(dataRoot, 'remote-host-key.v1.json'),
			codec: {
				isAvailable: () =>
					safeStorage.isEncryptionAvailable() &&
					selectedSafeStorageBackend() !== 'basic_text',
				encrypt: (plainText) => safeStorage.encryptString(plainText),
				decrypt: (encrypted) => safeStorage.decryptString(encrypted),
			},
		}),
		initialDevices: loadEmbeddedRemoteDevices(
			dataRoot,
			authority.service.serverId,
		),
		invites: new ServerInviteAuthority({
			initial: loadServerInvites(
				path.join(dataRoot, 'remote-invites.v1.json'),
				parseServerInviteState,
			),
			persist: (state) =>
				saveServerInvites(path.join(dataRoot, 'remote-invites.v1.json'), state),
		}),
		persistDevices: (devices) => {
			saveEmbeddedRemoteDevices(dataRoot, devices);
			// A device that is no longer trusted is sent no further push.
			serverTerminalAuthority?.composition.push?.retainDevices(
				devices
					.filter((device) => device.revokedAt === null)
					.map((device) => device.deviceId),
			);
		},
		onApprovalRequested: (approval) => {
			const notification = new Notification({
				title: `${approval.deviceName} wants to pair`,
				body: `Match code ${approval.matchCode}. Open Settings › Remote access to approve or deny.`,
			});
			notification.on('click', () => {
				sendCommandToFocusedWindow('open-remote-control');
			});
			notification.show();
		},
		onDeviceJoined: (device) => {
			const notification = new Notification({
				title: `${device.deviceName} joined through sync`,
				body: 'If this was not you, open Settings › Remote access and revoke it.',
			});
			notification.on('click', () => {
				sendCommandToFocusedWindow('open-remote-control');
			});
			notification.show();
		},
		resolveIceServers: () =>
			parseHostedIceServers(
				readEmbeddedRemoteAccessSettings().webRtcIceServers,
			),
		onAccountAllowed: () => {
			void accountSync.connected(embeddedLocalProfileId);
		},
		onStatusChanged: () => {
			authority.notifyRemoteAccessChanged();
		},
		// Remote device connected trigger (automations).
		onConnectionAdmitted: (admission) => {
			serverTerminalAuthority?.composition.onConnectionAdmitted(admission);
		},
		onDiagnostic: (event) => {
			void desktopDiagnostics.record(hostedPairingDiagnosticEvent(event), {
				channel: 'lifecycle',
			});
		},
		acceptApplication: (transport, authenticatedClient) => {
			if (serverTerminalAuthority === null) {
				throw new Error('The embedded server is unavailable.');
			}
			return serverTerminalAuthority.composition.core.accept(transport, {
				authenticatedClient,
				// The hosted route crosses a network (ADR-0168).
				compressFrames: true,
			});
		},
		readSummary: () => {
			if (serverTerminalAuthority === null)
				throw new Error('The embedded server is unavailable.');
			return serverTerminalAuthority.composition.serverSummary.read();
		},
		getUiArchive: async () => {
			const archive = await buildServerUiArchive({
				entryPath: 'server.html',
				protocolVersion: '1',
				publicDirectory: SERVER_UI_DIST,
				rendererDirectory: SERVER_UI_DIST,
			});
			return { bundleId: archive.bundleId, bytes: archive.bytes };
		},
		resolveHostedEndpoints: () =>
			configuredHostedEndpoints(),
		resolveSessionOrigin: () =>
			loadOrCreateSessionOrigin(
				dataRoot,
				configuredHostedEndpoints(),
			),
		...(desktopWebRtcRuntimeRoot === undefined &&
		!(
			process.env.TERMINAY_TEST === '1' &&
			process.env.TERMINAY_TEST_ALLOW_UNAVAILABLE_WEBRTC_UI === '1'
		)
			? {
					webRtcUnavailableReason:
						'Desktop WebRTC Relay is unavailable in this build because its authenticated hosted signaling runtime is not installed.',
					ensureWebRtcRuntimeAvailable: () => {
						throw new Error(
							'Desktop WebRTC runtime is unavailable in this build. Install a build with an approved production WebRTC runtime before enabling WebRTC Remote access.',
						);
					},
				}
			: desktopWebRtcRuntimeRoot === undefined
				? {}
				: { webrtcRuntimeRoot: desktopWebRtcRuntimeRoot }),
	});
	endStartupPhase('remote-exposure');
	// Once per start, and only when the user is signed in.
	void accountSync.refreshList(true);
	return embeddedStartupWindow;
}

async function createServerOwnedTerminalSession(
	projectId: string,
	cwd?: string,
	projectRootOrigin?: 'explicit' | 'server-default',
	activePanelId?: string,
	folderId?: string,
	profileId?: string,
): Promise<Awaited<ReturnType<ServerTerminalAuthority['create']>>> {
	const id = randomUUID();
	let recording = false;
	try {
		const session = await serverTerminalAuthority!.create({
			sessionId: id,
			projectId,
			...(cwd === undefined ? {} : { cwd }),
			...(projectRootOrigin === undefined ? {} : { projectRootOrigin }),
			...(activePanelId === undefined ? {} : { activePanelId }),
			...(folderId === undefined ? {} : { folderId }),
			...(profileId === undefined ? {} : { profileId }),
			env: getTerminalSpawnEnv(),
			cols: 80,
			rows: 24,
			// Started before the spawn, like an automation's, so the cast holds
			// the shell's first output; exit finalizes it like any other.
			beforeSpawn: (launch) => {
				recording = startHostTerminalRecording(
					serverRecordingService,
					launch,
					{
						serverId: embeddedServerId,
						project:
							serverTerminalAuthority?.workspace.state.projects[projectId],
					},
				);
			},
		});
		return session;
	} catch (error) {
		mcpHost?.revokeTerminal(id);
		if (recording) {
			try {
				serverRecordingService.finalize(id, null, null, 'failed');
			} catch {
				// Recording is optional and never masks why the terminal failed.
			}
		}
		throw error;
	}
}

function serverTerminalRendererListener(
	rendererId: number,
):
	| ((
			event: import('./serverTerminalAuthority').ServerTerminalRendererEvent,
	  ) => void)
	| null {
	const target = webContents.fromId(rendererId);
	if (!target || target.isDestroyed()) return null;
	return (event) => {
		if (target.isDestroyed()) return;
		try {
			if (event.type === 'output') {
				target.send('terminal:data', { id: event.id, data: event.data ?? '' });
			} else if (event.type === 'exit') {
				target.send('terminal:exit', {
					id: event.id,
					exitCode: event.exitCode ?? 0,
					signal: event.signal ?? null,
				});
			}
		} catch {
			// Window is shutting down; the subscription is detached by destroyed.
		}
	};
}

function attachServerTerminalRenderer(
	sessionId: string,
	rendererId: number,
	fromPosition = 0,
): void {
	if (!serverTerminalAuthority) return;
	const listener = serverTerminalRendererListener(rendererId);
	if (!listener) return;
	serverTerminalAuthority.attachRenderer(
		sessionId,
		rendererId,
		listener,
		fromPosition,
	);
}

let appUpdater: AppUpdater | null = null;

function getAppUpdater(): AppUpdater {
	if (appUpdater === null) {
		// The Windows update probe serves the next build from a local feed in
		// the Nightly channel's shape (scripts/build-windows-update-probe.sh).
		const testFeedUrl =
			process.env.TERMINAY_TEST === '1'
				? process.env.TERMINAY_TEST_UPDATE_FEED_URL
				: undefined;
		appUpdater = createAppUpdater({
			currentVersion: app.getVersion(),
			isPackaged: app.isPackaged,
			platform: process.platform,
			appImagePath: process.env.APPIMAGE,
			executablePath: process.execPath,
			localAppData: process.env.LOCALAPPDATA,
			isWritable: (target) => {
				try {
					accessSync(target, fsConstants.W_OK);
					return true;
				} catch {
					return false;
				}
			},
			channel:
				testFeedUrl === undefined
					? readTerminalSettings().updateChannel
					: 'nightly',
			loadUpdater: async () => {
				const { default: electronUpdater } = await import('electron-updater');
				return electronUpdater.autoUpdater;
			},
			nativeMacUpdater: process.platform === 'darwin' ? nativeAutoUpdater : undefined,
			fetch: (url, init) => fetch(url, { ...init, redirect: 'follow' }),
			log: (message, error) => console.warn(message, error ?? ''),
			onStatusChanged: () => broadcastAppUpdateStatusChanged(),
			// Install latest restarts as soon as its download is verified: the
			// graceful quit ends in finishQuit, which installs it.
			onRestartRequested: () => app.quit(),
			testFeedUrl,
		});
		setInterval(() => {
			void appUpdater?.check({ force: true });
		}, UPDATE_CHECK_INTERVAL_MS).unref();
	}
	return appUpdater;
}

function broadcastAppUpdateStatusChanged(): void {
	for (const window of BrowserWindow.getAllWindows()) {
		if (window.webContents.isDestroyed()) continue;
		window.webContents.send('server-ui-host:event', {
			type: 'updater.status.changed',
		});
	}
}

let aboutWindow: BrowserWindow | null = null;

/** About Terminay: one sandboxed, script-free window. Its only way out is the
 * three links it renders, which open in the default browser. */
function showAboutWindow(): void {
	if (aboutWindow && !aboutWindow.isDestroyed()) {
		aboutWindow.show();
		aboutWindow.focus();
		return;
	}
	const isMac = process.platform === 'darwin';
	const window = new BrowserWindow({
		width: 440,
		height: 500,
		useContentSize: true,
		resizable: false,
		minimizable: false,
		maximizable: false,
		fullscreenable: false,
		show: false,
		title: 'About Terminay',
		backgroundColor: aboutWindowBackground(nativeTheme.shouldUseDarkColors),
		icon: getWindowIconPath(),
		autoHideMenuBar: true,
		// Windows and Linux give it an ordinary frame, like every window but a
		// project window.
		titleBarStyle: isMac ? 'hidden' : 'default',
		trafficLightPosition: isMac ? { x: 14, y: 14 } : undefined,
		webPreferences: {
			// An in-memory partition of its own, so its policy never touches a
			// workspace session.
			partition: 'terminay-about',
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
			webSecurity: true,
			webviewTag: false,
		},
	});
	const contents = window.webContents;
	secureSession(contents.session);
	contents.on('will-attach-webview', (event) => event.preventDefault());
	const openLink = (url: string): void => {
		const allowed = aboutWindowExternalUrl(url);
		if (allowed !== null) void openInBrowser(allowed).catch(() => undefined);
	};
	contents.setWindowOpenHandler(({ url }) => {
		openLink(url);
		return { action: 'deny' };
	});
	contents.on('will-navigate', (event, url) => {
		event.preventDefault();
		openLink(url);
	});
	contents.on('will-redirect', (event) => event.preventDefault());
	window.once('ready-to-show', () => window.show());
	window.on('closed', () => {
		if (aboutWindow === window) aboutWindow = null;
	});
	aboutWindow = window;
	void window.loadURL(aboutWindowDocument({ version: app.getVersion() }));
}

let manualUpdateCheck: Promise<void> | null = null;

/** Help > Check for Updates…: checks now, whatever the hourly pacing says. */
function checkForUpdatesFromMenu(): void {
	if (manualUpdateCheck !== null) return;
	manualUpdateCheck = getAppUpdater()
		.check({ manual: true })
		.then(async (status) => {
			broadcastAppUpdateStatusChanged();
			const { message, detail } = describeManualCheck(status);
			await dialog.showMessageBox({
				type:
					status.errorMessage !== null && !status.hasUpdate
						? 'warning'
						: 'info',
				buttons: ['OK'],
				noLink: true,
				title: 'Check for updates',
				message,
				detail,
			});
		})
		.catch((error) => console.warn('[updater] manual check failed', error))
		.finally(() => {
			manualUpdateCheck = null;
		});
}

function getTerminalSettingsPath(): string {
	return path.join(app.getPath('userData'), 'terminal-settings.json');
}

function getRemotePairingPinVerifierPath(): string {
	return path.join(app.getPath('userData'), 'remote-pairing-pin-verifier');
}

function getRemoteAccessSettingsPath(): string {
	return path.join(app.getPath('userData'), 'remote-access-settings.json');
}

/** Throws StateUnreadableError when the file is corrupt with no good copy. */
function readRemoteAccessSettings(): TerminalSettings['remoteAccess'] {
	const candidate = readRemoteAccessSettingsFile(getRemoteAccessSettingsPath());
	return normalizeTerminalSettings({
		...defaultTerminalSettings,
		remoteAccess: candidate,
	}).remoteAccess;
}

function writeRemoteAccessSettings(
	settings: TerminalSettings['remoteAccess'],
): void {
	assertStartupStoreWritable('remote-access-settings');
	invalidateTerminalSettingsCache();
	writeRemoteAccessSettingsFile(getRemoteAccessSettingsPath(), settings);
}

function getMacrosPath(): string {
	return path.join(app.getPath('userData'), 'macros.json');
}

function invalidateTerminalSettingsCache(): void {
	cachedTerminalSettings = undefined;
}

/** Arm the watch that makes caching safe. Caching only happens once this has
 * produced a live watcher: without one, a stale value could never be noticed.
 *
 * Nothing reached from here may read a module binding declared below the first
 * call site, and no callback may throw: this runs during module evaluation, and
 * an uncaught exception in the main process aborts the app. */
function ensureTerminalSettingsWatcher(): void {
	if (terminalSettingsWatcher !== undefined) return;
	try {
		const directory = app.getPath('userData');
		mkdirSync(directory, { recursive: true });
		// Held in the closure rather than at module scope, so the set exists
		// whenever the watch can fire.
		const watchedNames = new Set([
			'terminal-settings.json',
			'remote-access-settings.json',
		]);
		const watcher = watchFileSystemPath(
			directory,
			{ persistent: false },
			(_event, name) => {
				try {
					if (name === null || watchedNames.has(String(name))) {
						invalidateTerminalSettingsCache();
						// Read later, never during module evaluation.
						setImmediate(() => {
							try {
								if (app.isReady())
									applyNativeAppearance(nativeTheme, readTerminalSettings().appearance);
							} catch {
								/* the next save applies it */
							}
						});
					}
				} catch {
					/* a settings read falls back to disk rather than take the app down */
				}
			},
		);
		watcher.on('error', () => {
			try {
				terminalSettingsWatcher = undefined;
				cachedTerminalSettings = undefined;
				watcher.close();
			} catch {
				/* a faulted watcher may already be closed */
			}
		});
		terminalSettingsWatcher = watcher;
	} catch {
		terminalSettingsWatcher = undefined;
	}
}

/** The settings last read in full, for a passing read error mid-session. */
let lastReadTerminalSettings: TerminalSettings | undefined;
/** The last load fell back to lastReadTerminalSettings, so it is not cached. */
let terminalSettingsReadFellBack = false;

function readTerminalSettings(): TerminalSettings {
	ensureTerminalSettingsWatcher();
	if (cachedTerminalSettings !== undefined) return cachedTerminalSettings;
	const settings = loadTerminalSettingsFromDisk();
	if (
		terminalSettingsWatcher !== undefined &&
		!terminalSettingsReadFellBack &&
		!unreadableStartupStores.has('device-settings') &&
		!unreadableStartupStores.has('remote-access-settings')
	)
		cachedTerminalSettings = settings;
	return settings;
}

/**
 * The device settings as saved. A file with no saved state yet gives the
 * defaults. A corrupt one with no good earlier copy is held for the startup
 * recovery document (ADR-0088): this is read during module evaluation, where
 * throwing would abort the app, so the defaults stand in, in memory only and
 * never written, until startup stops at recovery. A file that cannot be read
 * after startup is a passing fault (ADR-0173): the settings last read stand,
 * nothing is held, and saving is not blocked.
 */
function loadTerminalSettingsFromDisk(): TerminalSettings {
	const previous = heldStartupStatesRaised ? lastReadTerminalSettings : undefined;
	terminalSettingsReadFellBack = false;
	let remoteAccess: TerminalSettings['remoteAccess'];
	try {
		remoteAccess = readRemoteAccessSettings();
	} catch (error) {
		if (previous !== undefined && isStateReadError(error)) {
			terminalSettingsReadFellBack = true;
			remoteAccess = previous.remoteAccess;
		} else {
			holdStartupStateError(error, 'remote-access-settings');
			remoteAccess = defaultTerminalSettings.remoteAccess;
		}
	}
	let stored: unknown;
	try {
		stored = readDeviceSettingsFile(getTerminalSettingsPath());
	} catch (error) {
		if (previous !== undefined && isStateReadError(error)) {
			terminalSettingsReadFellBack = true;
			return { ...previous, remoteAccess };
		}
		holdStartupStateError(error, 'device-settings');
	}
	const settings = {
		...(stored === undefined
			? defaultTerminalSettings
			: normalizeTerminalSettings(stored)),
		remoteAccess,
	};
	if (
		!terminalSettingsReadFellBack &&
		!unreadableStartupStores.has('device-settings') &&
		!unreadableStartupStores.has('remote-access-settings')
	)
		lastReadTerminalSettings = settings;
	return settings;
}

function writeTerminalSettings(settings: TerminalSettings): TerminalSettings {
	assertStartupStoreWritable('device-settings');
	const normalized = normalizeTerminalSettings(settings);
	invalidateTerminalSettingsCache();
	writeRemoteAccessSettings(normalized.remoteAccess);
	writeDeviceSettingsFile(
		getTerminalSettingsPath(),
		selectDeviceTerminalSettings(normalized),
	);
	return normalized;
}

/** Native chrome follows the device's appearance from startup on: the
 * setting, an edit to the settings file, and the system's own change. */
function followDeviceAppearance(): void {
	applyNativeAppearance(nativeTheme, readTerminalSettings().appearance);
	nativeTheme.on('updated', () => {
		const dark = nativeTheme.shouldUseDarkColors;
		const colors = titleBarOverlayColors(dark);
		for (const window of BrowserWindow.getAllWindows()) {
			if (window.isDestroyed()) continue;
			window.setBackgroundColor(
				window === aboutWindow ? aboutWindowBackground(dark) : windowBackground(dark),
			);
			if (process.platform !== 'win32') continue;
			try {
				window.setTitleBarOverlay(colors);
			} catch {
				// A window without an overlay title bar has nothing to repaint.
			}
		}
	});
}

function updateDeviceTerminalSettings(patch: Partial<TerminalSettings>): TerminalSettings {
	const current = readTerminalSettings();
	const settings = writeTerminalSettings({ ...current, ...patch });
	applyNativeAppearance(nativeTheme, settings.appearance);
	createAppMenu(settings);
	broadcastDeviceTerminalSettings();
	if (settings.updateChannel !== current.updateChannel)
		void getAppUpdater().setChannel(settings.updateChannel);
	return settings;
}

function sendDeviceTerminalSettings(webContents: Electron.WebContents): void {
	if (webContents.isDestroyed()) return;
	webContents.send('server-ui-host:event', {
		type: 'device.settings.changed',
		settings: selectDeviceTerminalSettings(readTerminalSettings()),
	});
}

function broadcastDeviceTerminalSettings(): void {
	for (const window of BrowserWindow.getAllWindows()) {
		sendDeviceTerminalSettings(window.webContents);
	}
}

function sendWindowFullScreenState(webContents: Electron.WebContents): void {
	const window = BrowserWindow.fromWebContents(webContents);
	if (window === null || webContents.isDestroyed()) return;
	webContents.send('server-ui-host:event', {
		type: 'window.fullscreen-state',
		fullScreen: window.isFullScreen(),
	});
}

/** Windows whose end already drops their diagnostics report. */
const diagnosticsReportWindows = new Set<number>();

/** One window's word on its connected servers. It lasts as long as the page
 * that gave it: a closed, navigated or crashed window says nothing. */
async function reportConnectedDiagnostics(
	webContents: Electron.WebContents,
	enabled: boolean,
): Promise<void> {
	const { id } = webContents;
	const source = `window:${id}`;
	if (!diagnosticsReportWindows.has(id)) {
		diagnosticsReportWindows.add(id);
		const drop = () => void desktopPerformanceLogging.setSource(source, false);
		webContents.on('did-start-navigation', (details) => {
			if (details.isMainFrame && !details.isSameDocument) drop();
		});
		webContents.on('render-process-gone', drop);
		webContents.once('destroyed', () => {
			diagnosticsReportWindows.delete(id);
			drop();
		});
	}
	await desktopPerformanceLogging.setSource(source, enabled);
}

let removeLocalDiagnosticsObserver: (() => void) | undefined;

/** Local's switch is read here, so it governs collection with no window. */
function followLocalDiagnostics(settings: unknown): void {
	const diagnostics = (settings as { diagnostics?: { enabled?: unknown } })
		.diagnostics;
	void desktopPerformanceLogging.setSource(
		'local',
		diagnostics?.enabled === true,
	);
}

/** The bounded projection the Performance Log window may receive. Values only:
 * no file path, handle, directory listing, or log-reading capability. */
async function buildPerformanceSnapshot(): Promise<Record<string, unknown>> {
	const sessions = (serverTerminalAuthority?.service.listSessions() ?? []).map(
		(session) => ({
			sessionId: session.sessionId,
			projectId: session.projectId,
			status: session.status,
			...(session.pid === undefined ? {} : { pid: session.pid }),
		}),
	);
	const terminals = await desktopTerminalResources.sample(sessions);
	return {
		startup: desktopStartupTimeline.snapshot(),
		samples: desktopRuntimeMetrics.samples(),
		terminals: {
			at: terminals.at,
			diskAvailable: terminals.diskAvailable,
			// Session identity only; the window resolves names from its own
			// workspace state, so no title crosses the boundary.
			sessions: sessions.map((session) => ({
				sessionId: session.sessionId,
				projectId: session.projectId,
				usage: terminals.sessions[session.sessionId] ?? {
					available: false,
					reason: 'unreadable',
				},
			})),
		},
	};
}

async function broadcastPerformanceSnapshot(): Promise<void> {
	if (performanceLogWindows.size === 0) return;
	let snapshot: Record<string, unknown>;
	try {
		snapshot = await buildPerformanceSnapshot();
	} catch {
		// A sampling failure must never take down the window or the collector.
		return;
	}
	for (const window of BrowserWindow.getAllWindows()) {
		if (!performanceLogWindows.has(window.webContents.id)) continue;
		if (window.webContents.isDestroyed()) continue;
		window.webContents.send('server-ui-host:event', {
			type: 'diagnostics.performance-snapshot.changed',
			snapshot,
		});
	}
}

/** Begin sampling for one Performance Log window and release it on close. */
function bindPerformanceLogWindow(window: BrowserWindow): void {
	const id = window.webContents.id;
	if (performanceLogWindows.has(id)) return;
	performanceLogWindows.set(id, desktopRuntimeMetrics.subscribe());
	const release = () => {
		const stop = performanceLogWindows.get(id);
		if (stop === undefined) return;
		performanceLogWindows.delete(id);
		stop();
	};
	window.once('closed', release);
	window.webContents.once('destroyed', release);
}

function readMacros(): MacroDefinition[] {
	const macrosPath = getMacrosPath();

	try {
		if (!existsSync(macrosPath)) {
			return defaultMacros;
		}

		const fileContents = readFileSync(macrosPath, 'utf8');
		return normalizeMacros(JSON.parse(fileContents));
	} catch {
		return defaultMacros;
	}
}

function resolveNodePtyRoot(): string {
	try {
		return path.dirname(
			createRequire(import.meta.url).resolve('node-pty/package.json'),
		);
	} catch {
		return path.join(process.cwd(), 'node_modules', 'node-pty');
	}
}

function ensureNodePtySpawnHelperIsExecutable(): void {
	if (process.platform === 'win32') {
		return;
	}

	const nodePtyRoot = resolveNodePtyRoot();
	const helperPaths = [
		path.join(nodePtyRoot, 'build', 'Release', 'spawn-helper'),
		path.join(nodePtyRoot, 'build', 'Debug', 'spawn-helper'),
		path.join(
			nodePtyRoot,
			'prebuilds',
			`${process.platform}-${process.arch}`,
			'spawn-helper',
		),
	];

	for (const helperPath of helperPaths) {
		if (!existsSync(helperPath)) {
			continue;
		}

		try {
			chmodSync(helperPath, 0o755);
		} catch {
			// If chmod fails we continue and let the normal spawn error surface.
		}
	}
}

function getTerminalSpawnEnv(): Record<string, string | undefined> {
	// The canonical resolver already starts from the host environment and then
	// applies the selected profile. Keep this overlay to server-protected,
	// per-session values so it cannot accidentally overwrite profile variables.
	const env: Record<string, string | undefined> = {};

	// xterm.js renders true color, but many CLI tools only enable 24-bit output
	// when COLORTERM explicitly advertises it.
	env.COLORTERM = 'truecolor';
	// xterm.js follows OSC 8 hyperlinks, which keep a URL whole when a program
	// hard-wraps it across rows. Tools using supports-hyperlinks, Claude Code
	// among them, only emit them for terminals they recognise or when told to.
	env.FORCE_HYPERLINK = process.env.FORCE_HYPERLINK ?? '1';

	if (process.platform !== 'darwin') {
		return env;
	}

	const utf8Locale =
		process.env.LC_ALL ||
		process.env.LC_CTYPE ||
		process.env.LANG ||
		'en_US.UTF-8';
	const normalizedLocale = utf8Locale.toUpperCase().includes('UTF-8')
		? utf8Locale
		: 'en_US.UTF-8';

	// GUI-launched macOS apps may not inherit a UTF-8 locale, which breaks non-ASCII PTY I/O like emoji.
	env.LANG = normalizedLocale;
	env.LC_CTYPE = normalizedLocale;

	return env;
}

function mcpControlSocketPlacementOptions() {
	return {
		dataDirectory: app.getPath('userData'),
		temporaryDirectory: os.tmpdir(),
		...(process.env.XDG_RUNTIME_DIR
			? { runtimeDirectory: process.env.XDG_RUNTIME_DIR }
			: {}),
		...currentHolderAddressing(),
	};
}

/** Whether this Desktop keeps its terminals in a session holder (ADR-0035). */
function sessionHolderEnabled(): boolean {
	return isSessionHolderEnabled({
		dataRoot: app.getPath('userData'),
		env: process.env,
		...currentHolderAddressing(),
	});
}

/**
 * The holder entry, addressed through `app.asar` in a packaged app, never
 * through `app.asar.unpacked`. The holder runs under Electron's own binary, so
 * it reads the archive as the main process does, and it must: node-pty derives
 * its spawn helper's location by replacing `app.asar` with `app.asar.unpacked`
 * in its own path. Loaded from the unpacked directory, that path already
 * contains the replacement and becomes `app.asar.unpacked.unpacked`, and every
 * shell fails to start.
 */
function getSessionHolderEntryPath(): string {
	return path.join(MAIN_DIST, 'sessionHolderEntry.js');
}

/**
 * What a holder runs. An installed Windows build runs it from a copy in the
 * data root, so the installation can be replaced while it holds terminals;
 * copies nothing runs from are removed as this one is made (ADR-0189).
 * The copy is made once per build, on the first terminal after an update.
 */
function sessionHolderRuntime(): { executablePath: string; entryPath: string } {
	if (process.platform !== 'win32' || !app.isPackaged)
		return {
			executablePath: process.execPath,
			entryPath: getSessionHolderEntryPath(),
		};
	const dataRoot = app.getPath('userData');
	const buildId = sessionHolderBuildId();
	const runtime = prepareHolderRuntime({
		executablePath: process.execPath,
		resourcesPath: process.resourcesPath,
		dataRoot,
		buildId,
	});
	pruneHolderRuntimes(dataRoot, buildId, runtime.directory);
	// ADR-0088: the copy proved itself, or was made again; say which and how
	// long the check took, so a slow disk or a recurring corruption shows.
	void desktopDiagnostics
		.record(
			{
				component: 'main',
				event: 'main.holder-runtime.prepared',
				fields: {
					outcome: runtime.verification.outcome,
					durationMs: runtime.verification.durationMs,
					beside: runtime.verification.beside,
				},
				severity:
					runtime.verification.outcome === 'recopied-corrupt' ? 'warning' : 'info',
				source: 'session-holder-runtime',
			},
			{ channel: 'lifecycle' },
		)
		.catch(() => undefined);
	return runtime;
}

/** Changes whenever the holder this build would start changes. */
function sessionHolderBuildId(): string {
	let stamp = 'unbuilt';
	try {
		stamp = String(statSync(getSessionHolderEntryPath()).mtimeMs);
	} catch {
		/* a missing entry fails at launch, with a clearer error */
	}
	return `${app.getVersion()}:${stamp}`;
}

function getMcpEntryPath(): string {
	const entry = path.join(MAIN_DIST, 'serverMcpEntry.js');
	return entry.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
}

function getMcpServerCommand(): McpServerCommand {
	return {
		command: process.execPath,
		args: [getMcpEntryPath()],
		env: { ELECTRON_RUN_AS_NODE: '1' },
	};
}

/** Agent status and per-harness switches, as the server settings hold them.
 * Sources stop when agent status is off and drop a harness switched off. */
function applyServerAgentSettings(settings: Record<string, unknown>): void {
	const authority = serverTerminalAuthority;
	if (authority === null) return;
	authority.agents.setIntegrationEnabled(
		agentIntegrationEnabledFromSettings(settings),
	);
	authority.agentSources.setHarnessSwitches(
		agentHarnessSwitchesFromSettings(settings),
	);
}

function detachSessionsForWebContents(webContentsId: number): void {
	// A renderer closing is a client lifecycle event, never a PTY lifecycle.
	serverTerminalAuthority?.detachRendererAll(webContentsId);
}

let isQuitting = false;
let isQuitConfirmed = false;
let quitConfirmationPending = false;
/** The user chose to end their terminals rather than keep them running. */
let endTerminalsOnQuit = false;
/** Where an accepted quit is in closing auxiliary windows before shutdown. */
let unsavedEditsQuitState: 'idle' | 'closing' | 'passed' = 'idle';
const unsavedEditsQuitGate = createUnsavedEditsQuitGate();
const unloadGrace = createUnloadGrace<BrowserWindow>();

/**
 * Closes every auxiliary window, including any opened while earlier ones were
 * closing. False when the person keeps one open.
 */
async function closeAuxiliaryWindowsForQuit(): Promise<boolean> {
	for (;;) {
		const open = BrowserWindow.getAllWindows().filter(
			(window) => auxiliaryWindows.has(window) && !window.isDestroyed(),
		);
		if (open.length === 0) return true;
		if (!(await unsavedEditsQuitGate.closeAll(open))) return false;
	}
}

/** Keep Editing during a quit: forget the quit as though it was never asked. */
function cancelAcceptedQuit(): void {
	isQuitConfirmed = false;
	endTerminalsOnQuit = false;
	appUpdater?.cancelRestartToUpdate();
}

function getFirstAppWindow(): BrowserWindow | null {
	for (const window of appWindows) {
		if (!window.isDestroyed()) {
			return window;
		}
	}
	return null;
}

function sendCommandToWindow(
	targetWindow: BrowserWindow,
	command: AppCommand,
): void {
	if (isQuitting) {
		return;
	}

	if (targetWindow.isDestroyed()) {
		return;
	}

	targetWindow.webContents.send('server-ui-host:event', {
		type: 'menu.command',
		command,
	});
}

function sendCommandToFocusedWindow(command: AppCommand): void {
	const targetWindow = BrowserWindow.getFocusedWindow() ?? getFirstAppWindow();
	if (targetWindow === null) return;
	if (closeAuxiliaryWindowForCommand(targetWindow, command)) return;
	sendCommandToWindow(targetWindow, command);
}

/** Settings and its siblings have no terminal to close, so the close
 * shortcut closes the window. Edits that cannot be saved still ask first. */
function closeAuxiliaryWindowForCommand(
	window: BrowserWindow,
	command: AppCommand,
): boolean {
	if (!closesAuxiliaryWindow(command) || !auxiliaryWindows.has(window))
		return false;
	window.close();
	return true;
}

function isMacQuitInput(input: Electron.Input): boolean {
	return (
		process.platform === 'darwin' &&
		input.meta &&
		!input.control &&
		!input.alt &&
		!input.shift &&
		input.key.toLowerCase() === 'q'
	);
}

/** Open the application menu as a dropdown in a Windows project window, at a
 * point in CSS pixels. Any other window, or platform, has no such menu. */
function popUpApplicationMenu(
	window: BrowserWindow,
	point: { x: number; y: number },
): void {
	if (
		window.isDestroyed() ||
		!opensApplicationMenuPopup(process.platform, appWindows.has(window))
	)
		return;
	const menu = Menu.getApplicationMenu();
	if (!menu) return;
	const zoom = window.webContents.getZoomFactor();
	const [width, height] = window.getContentSize();
	const { x, y } = clampMenuPopupPoint(
		{ x: point.x * zoom, y: point.y * zoom },
		{ width, height },
	);
	menu.popup({ window, x, y });
}

function bindAppShortcuts(webContents: Electron.WebContents): void {
	const bareAlt = createBareAltTracker();
	webContents.on('before-input-event', (event, input) => {
		if (bareAlt(input)) {
			const owner = BrowserWindow.fromWebContents(webContents);
			if (
				owner &&
				opensApplicationMenuPopup(process.platform, appWindows.has(owner))
			) {
				event.preventDefault();
				// Outside the input handler: the dropdown runs a modal menu loop.
				setImmediate(() => popUpApplicationMenu(owner, BARE_ALT_MENU_POINT));
				return;
			}
		}
		if (input.type === 'keyDown' && isMacQuitInput(input)) {
			event.preventDefault();
			app.quit();
			return;
		}

		if (input.type !== 'keyDown') {
			return;
		}

		const command = findCommandForKeyboardEvent(
			{
				altKey: input.alt,
				code: input.code,
				ctrlKey: input.control,
				key: input.key,
				metaKey: input.meta,
				shiftKey: input.shift,
			},
			readTerminalSettings().keyboardShortcuts,
			process.platform === 'darwin',
		);

		if (!command) {
			// Project windows receive terminal Copy from their Edit menu
			// accelerator; menu-less windows handle it here instead.
			const owner = BrowserWindow.fromWebContents(webContents);
			if (
				owner &&
				!appWindows.has(owner) &&
				isMenuLessCopyInput(input, process.platform)
			) {
				event.preventDefault();
				sendCopyRequestToFocusedWindow(owner);
			}
			return;
		}

		event.preventDefault();
		// Like the renderer, run a command once per press, not per key repeat.
		if (input.isAutoRepeat) return;
		const owner = BrowserWindow.fromWebContents(webContents);
		if (owner && closeAuxiliaryWindowForCommand(owner, command)) return;
		webContents.send('server-ui-host:event', {
			type: 'menu.command',
			command,
		});
	});
}

function getMenuShortcut(
	settings: TerminalSettings,
	command: AppCommand,
): string | undefined {
	const shortcut = getCommandShortcut(settings.keyboardShortcuts, command);
	if (isReservedSystemAccelerator(shortcut, process.platform === 'darwin')) {
		return undefined;
	}

	return shortcut.length > 0 ? shortcut : undefined;
}

function sendCopyRequestToFocusedWindow(
	browserWindow?: Electron.BaseWindow,
): void {
	const target =
		browserWindow instanceof BrowserWindow
			? browserWindow
			: BrowserWindow.getFocusedWindow();
	target?.webContents.copy();
	target?.webContents.send('terminal:copy-requested');
}

function createAppMenu(
	settings: TerminalSettings = readTerminalSettings(),
): void {
	const template: Electron.MenuItemConstructorOptions[] = [
		buildTerminayMenu({
			platform: process.platform,
			shortcut: (command) => getMenuShortcut(settings, command),
			dispatch: (command) => sendCommandToFocusedWindow(command),
			showAbout: () => showAboutWindow(),
		}),
		{
			label: 'Terminal',
			submenu: [
				{
					label: 'Split horizontally',
					accelerator: getMenuShortcut(settings, 'split-horizontal'),
					click: () => sendCommandToFocusedWindow('split-horizontal'),
				},
				{
					label: 'Split vertically',
					accelerator: getMenuShortcut(settings, 'split-vertical'),
					click: () => sendCommandToFocusedWindow('split-vertical'),
				},
				{
					label: 'Pop out active terminal',
					accelerator: getMenuShortcut(settings, 'popout-active'),
					click: () => sendCommandToFocusedWindow('popout-active'),
				},
				{
					label: 'Edit active tab…',
					accelerator: getMenuShortcut(settings, 'edit-active-tab'),
					click: () => sendCommandToFocusedWindow('edit-active-tab'),
				},
				{
					label: 'Open command bar',
					accelerator: getMenuShortcut(settings, 'open-command-bar'),
					click: () => sendCommandToFocusedWindow('open-command-bar'),
				},
				{
					label: 'Start dictation',
					accelerator: getMenuShortcut(settings, 'start-dictation'),
					click: () => sendCommandToFocusedWindow('start-dictation'),
				},
				{
					label: 'Clear terminal',
					accelerator: getMenuShortcut(settings, 'clear-terminal'),
					click: () => sendCommandToFocusedWindow('clear-terminal'),
				},
				{ type: 'separator' },
				{
					label: 'Close terminal',
					accelerator: getMenuShortcut(settings, 'close-active'),
					click: () => sendCommandToFocusedWindow('close-active'),
				},
			],
		},
		{
			label: 'Edit',
			submenu: [
				{ role: 'undo' },
				{ role: 'redo' },
				{ type: 'separator' },
				{ role: 'cut' },
				{
					label: 'Copy',
					accelerator:
						process.platform === 'darwin' ? 'CmdOrCtrl+C' : 'CmdOrCtrl+Shift+C',
					click: (_menuItem, browserWindow) =>
						sendCopyRequestToFocusedWindow(browserWindow ?? undefined),
				},
				{
					// A server UI reads the clipboard only for a paste the host saw
					// (ADR-0162), so this is the host's own paste, not a role.
					label: 'Paste',
					accelerator: 'CmdOrCtrl+V',
					click: (_menuItem, browserWindow) => {
						const focused =
							webContents.getFocusedWebContents() ??
							(browserWindow instanceof BrowserWindow
								? browserWindow.webContents
								: undefined);
						const target =
							focused === undefined || focused.isDestroyed()
								? undefined
								: focused;
						if (target !== undefined) grantServerUiClipboardRead(target);
						// macOS sends paste: to the first responder, so a native
						// dialog's field over the page still receives it.
						if (process.platform === 'darwin')
							Menu.sendActionToFirstResponder('paste:');
						else target?.paste();
					},
				},
				{ role: 'selectAll' },
			],
		},
		{
			label: 'View',
			submenu: [
				{
					label: 'Reset zoom',
					accelerator: 'CmdOrCtrl+0',
					click: () => resetZoom(),
				},
				{
					label: 'Zoom in',
					accelerator: 'CmdOrCtrl+=',
					click: () => zoomIn(),
				},
				{
					label: 'Zoom out',
					accelerator: 'CmdOrCtrl+-',
					click: () => zoomOut(),
				},
				{ type: 'separator' },
				{
					label: 'Show tabs',
					accelerator: getMenuShortcut(settings, 'show-dashboard'),
					click: () => sendCommandToFocusedWindow('show-dashboard'),
				},
				{
					// The renderer owns the setting; toggling it writes the device
					// settings, which rebuilds this menu with the new checked state.
					label: 'Show status bar',
					type: 'checkbox',
					checked: settings.showStatusBar,
					accelerator: getMenuShortcut(settings, 'toggle-status-bar'),
					click: () => sendCommandToFocusedWindow('toggle-status-bar'),
				},
				{ type: 'separator' },
				{
					label: 'Edit active project…',
					accelerator: getMenuShortcut(settings, 'edit-active-project'),
					click: () => sendCommandToFocusedWindow('edit-active-project'),
				},
				{
					label: 'Set project root to working directory',
					accelerator: getMenuShortcut(
						settings,
						'set-project-root-folder-to-working-directory',
					),
					click: () =>
						sendCommandToFocusedWindow(
							'set-project-root-folder-to-working-directory',
						),
				},
				{
					label: 'Toggle file explorer sidebar',
					accelerator: getMenuShortcut(
						settings,
						'toggle-file-explorer-sidebar',
					),
					click: () =>
						sendCommandToFocusedWindow('toggle-file-explorer-sidebar'),
				},
				{
					label: 'Force reload',
					click: (_menuItem, browserWindow) => {
						if (browserWindow instanceof BrowserWindow) {
							browserWindow.webContents.reloadIgnoringCache();
						}
					},
				},
				{ role: 'toggleDevTools' },
			],
		},
		// Standard multi-window menu (Minimise, Zoom, Bring All to Front, window
		// list / cycling). macOS injects its own extras (Fill, Centre, etc.).
		{ role: 'windowMenu' },
		{
			label: 'Help',
			submenu: [
				{
					label: 'Check for updates',
					click: () => checkForUpdatesFromMenu(),
				},
				{ type: 'separator' },
				...createDiagnosticsHelpMenuItems({
					directory: desktopDiagnostics.directory,
					clearManagedArtifacts: () =>
						desktopDiagnostics.clearManagedArtifacts(),
					recordCleared: () => desktopDiagnostics.recordCleared(),
					performanceLog: {
						// The window is a route on the workspace bundle; without a local
						// workspace window there is nothing to present it.
						canOpen: () =>
							(BrowserWindow.getFocusedWindow() ?? getFirstAppWindow()) !==
							null,
						open: () => sendCommandToFocusedWindow('open-performance-log'),
					},
					reportFailure: (operation, error) => {
						void desktopDiagnostics.record(
							{
								component: 'diagnostics',
								event: 'diagnostics.writer.degraded',
								fields: { operation },
								severity: 'warning',
								source: 'diagnostics-menu',
								message: error,
							},
							{ channel: 'lifecycle' },
						);
					},
				}),
				...(process.platform === 'darwin'
					? []
					: [
							{ type: 'separator' as const },
							{ label: 'About Terminay', click: () => showAboutWindow() },
						]),
			],
		},
	];

	const menu = Menu.buildFromTemplate(template);
	Menu.setApplicationMenu(menu);
	// setApplicationMenu re-attaches the menu to every window on Windows and
	// Linux; only project-host windows keep it.
	applyWindowMenus(BrowserWindow.getAllWindows(), {
		isProjectHost: (window) => appWindows.has(window),
		menu,
		platform: process.platform,
	});
}

async function presentCanonicalAuxiliaryRoute(
	sourceWindow: BrowserWindow,
	request: TerminayHostActionRequest,
	context: TerminayHostContext,
): Promise<void> {
	if (request.action.type !== 'route.present') return;
	const workspaceRoute = new URL(
		request.action.route,
		'https://terminay.invalid',
	);
	const workspaceViewId = workspaceRoute.searchParams.get('view');
	if (
		request.action.disposition === 'native-window' &&
		workspaceRoute.pathname === '/' &&
		workspaceViewId !== null &&
		request.action.logicalViewId === `workspace:${workspaceViewId}` &&
		/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(workspaceViewId)
	) {
		const x = Number(workspaceRoute.searchParams.get('x'));
		const y = Number(workspaceRoute.searchParams.get('y'));
		if (!Number.isFinite(x) || !Number.isFinite(y))
			throw new Error('The workspace window position is invalid.');
		const presentationId = `${context.profileId}:workspace:${workspaceViewId}`;
		const existing = auxiliaryWindowsByPresentation.get(presentationId);
		if (existing !== undefined && !existing.isDestroyed()) {
			existing.show();
			existing.focus();
			return;
		}
		let workspaceWindow: BrowserWindow | null;
		if (context.profileId === embeddedLocalProfileId) {
			workspaceWindow = createWindow({
				bounds: { x, y },
				workspaceViewId,
			});
		} else {
			const profile = rememberedRemoteConnections.get(context.profileId);
			if (profile === undefined)
				throw new Error('The selected remote profile is no longer available.');
			// The window does not exist yet; it adopts this id once it does.
			const windowId = desktopWindowIds.mint();
			const lanes = await openDesktopRemoteLanes(profile, windowId);
			try {
				workspaceWindow = createWindow({
					bounds: { x, y },
					workspaceViewId,
					serverUiLaunch: await prepareCanonicalRemoteLaunch(profile, lanes),
					serverUiTransport: lanes.transport,
				});
			} catch (error) {
				await lanes.transport.close({ code: 'normal' }).catch(() => undefined);
				throw error;
			}
			if (workspaceWindow !== null) {
				desktopWindowIds.adopt(workspaceWindow.webContents.id, windowId);
				remoteProfileBindingsByWebContents.set(
					workspaceWindow.webContents.id,
					profile.id,
				);
			}
		}
		if (workspaceWindow === null) throw new Error('Desktop is closing.');
		auxiliaryWindowsByPresentation.set(presentationId, workspaceWindow);
		// Do not let the source renderer tear down its only presentation while the
		// destination is still only a BrowserWindow shell.  A workspace move is
		// authoritative before this call, but the destination must have loaded its
		// canonical document before the source may close its view.
		try {
			await waitForCanonicalWorkspaceDocument(workspaceWindow);
		} catch (error) {
			auxiliaryWindowsByPresentation.delete(presentationId);
			if (!workspaceWindow.isDestroyed()) workspaceWindow.close();
			throw error;
		}
		workspaceWindow.once('ready-to-show', () => {
			if (!workspaceWindow.isDestroyed()) {
				workspaceWindow.show();
				workspaceWindow.focus();
			}
		});
		return;
	}
	const auxiliary = canonicalAuxiliaryRequest(request.action);
	const presentationId = `${context.profileId}:${auxiliary.logicalViewId}`;
	const existing = auxiliaryWindowsByPresentation.get(presentationId);
	if (existing !== undefined && !existing.isDestroyed()) {
		const currentUrl = existing.webContents.getURL();
		const requested = new URL(auxiliary.route, 'https://terminay.invalid');
		// The latest request decides the page. A window that has no document
		// yet, or is still on its loading (or recovery) document, opens on it
		// when it mounts; navigating now would replace the loader, so only
		// record it.
		auxiliaryRouteByWebContents.set(existing.webContents.id, auxiliary.route);
		const current = URL.canParse(currentUrl) ? new URL(currentUrl) : undefined;
		if (
			current !== undefined &&
			current.protocol !== 'data:' &&
			!mountingAuxiliaryWebContents.has(existing.webContents.id) &&
			current.search !== requested.search
		) {
			current.search = requested.search;
			// Settings may keep its page to protect unsaved edits.
			await existing.loadURL(current.toString()).catch(() => undefined);
		}
		if (existing.isMinimized()) existing.restore();
		existing.show();
		existing.focus();
		return;
	}
	auxiliaryWindowsByPresentation.delete(presentationId);
	const auxiliaryWorkArea = screen.getDisplayMatching(
		sourceWindow.getBounds(),
	).workArea;

	let remoteProfile: RememberedRemoteConnection | undefined;
	if (context.profileId !== embeddedLocalProfileId) {
		loadRememberedRemoteConnections();
		remoteProfile = rememberedRemoteConnections.get(context.profileId);
		if (remoteProfile === undefined)
			throw new Error('The selected remote profile is no longer available.');
	}
	// The window opens at once on the loading document and connects from
	// there, so a slow remote handshake is spent with the window on screen.
	const auxiliaryWindow = createWindow({
		auxiliary: { ...auxiliary, presentationId },
		auxiliaryWorkArea,
		...(remoteProfile === undefined ? {} : { remoteProfile }),
	});
	if (auxiliaryWindow === null) throw new Error('Desktop is closing.');
	auxiliaryWindowsByPresentation.set(presentationId, auxiliaryWindow);
	auxiliaryWindow.setParentWindow(sourceWindow);
	auxiliaryWindow.once('ready-to-show', () => {
		if (auxiliaryWindow.isDestroyed()) return;
		auxiliaryWindow.show();
		auxiliaryWindow.focus();
	});
}

function waitForCanonicalWorkspaceDocument(
	window: BrowserWindow,
): Promise<void> {
	return new Promise((resolve, reject) => {
		// A popout's logical view is already authoritative before this call.  Do
		// not close/rebind the source window merely because the child has finished
		// parsing HTML: its server port and React workspace projection still need
		// to mount.  Waiting for the canonical root keeps the move atomic from the
		// user's point of view and prevents a blank secondary presentation.
		let settled = false;
		let retry: ReturnType<typeof setTimeout> | undefined;
		let timeout: ReturnType<typeof setTimeout> | undefined;
		const cleanup = () => {
			if (timeout !== undefined) clearTimeout(timeout);
			if (retry !== undefined) clearTimeout(retry);
			window.webContents.off('did-finish-load', onLoaded);
			window.webContents.off('did-fail-load', onFailed);
			window.off('closed', onClosed);
		};
		const settle = (error?: Error) => {
			if (settled) return;
			settled = true;
			cleanup();
			if (error === undefined) resolve();
			else reject(error);
		};
		const waitForMountedRoot = () => {
			if (settled || window.isDestroyed()) return;
			const currentUrl = window.webContents.getURL();
			if (
				currentUrl.length === 0 ||
				currentUrl === 'about:blank' ||
				window.webContents.isLoadingMainFrame()
			) {
				retry = setTimeout(waitForMountedRoot, 25);
				return;
			}
			void window.webContents
				.executeJavaScript(
					'Boolean(document.querySelector("[data-terminay-app-component]"))',
				)
				.then((mounted) => {
					if (settled) return;
					if (mounted === true) settle();
					else retry = setTimeout(waitForMountedRoot, 25);
				})
				.catch(() => {
					if (!settled) retry = setTimeout(waitForMountedRoot, 25);
				});
		};
		const onLoaded = () => waitForMountedRoot();
		const onFailed = (
			_event: Electron.Event,
			errorCode: number,
			errorDescription: string,
			_validatedURL: string,
			isMainFrame: boolean,
		) => {
			if (!isMainFrame || errorCode === -3) return;
			settle(
				new Error(
					`Unable to load the canonical workspace window: ${errorDescription}.`,
				),
			);
		};
		const onClosed = () => {
			settle(
				new Error('The canonical workspace window closed before mounting.'),
			);
		};
		window.webContents.on('did-finish-load', onLoaded);
		window.webContents.on('did-fail-load', onFailed);
		window.once('closed', onClosed);
		timeout = setTimeout(() => {
			settle(new Error('Timed out mounting the canonical workspace window.'));
		}, 15_000);
		waitForMountedRoot();
	});
}

async function openEmbeddedWorkspaceWithRecovery(
	window: BrowserWindow,
): Promise<Awaited<ReturnType<typeof openCanonicalWorkspace>>> {
	const openWorkspace = () =>
		openCanonicalWorkspace({
			backend: createEmbeddedWorkspaceStateBackend({
				filePath: embeddedStorePaths.workspace,
				migrate: (state) =>
					migrateLegacyEmbeddedWorkspaceServerId(state, embeddedServerId),
				testFault: embeddedWorkspacePersistenceFault(process.env),
			}),
			serverId: embeddedServerId,
			defaultProjectRoot: app.getPath('home'),
		});
	return recoverEmbeddedWorkspaceOperation(window, openWorkspace);
}

async function recoverEmbeddedWorkspaceOperation<T>(
	window: BrowserWindow,
	operation: () => Promise<T>,
): Promise<T> {
	try {
		return await operation();
	} catch (initialError) {
		// This recovery surface is specifically for the canonical workspace
		// persistence boundary.  Do not disguise extension activation, server
		// composition, or a torn application build as damaged application storage.
		// Those failures must escape to the desktop bootstrap recovery path, which
		// records the real startup failure and offers a clean process relaunch.
		if (!isEmbeddedWorkspacePersistenceError(initialError)) {
			throw initialError;
		}
		return new Promise((resolve, reject) => {
			const renderRecovery = async (cause: unknown): Promise<void> => {
				console.error('[workspace] canonical persistence unavailable', cause);
				// A damaged workspace with no good earlier copy is the user's call
				// (ADR-0088): pass it through so the document offers Start fresh.
				const unreadable = isStateUnreadableError(cause)
					? cause
					: isStateUnreadableError((cause as { cause?: unknown })?.cause)
						? ((cause as { cause?: unknown }).cause as StateUnreadableError)
						: undefined;
				await showCanonicalLaunchRecovery({
					window,
					error:
						unreadable ??
						new Error(
							'Terminay could not read or update its saved workspace. Retry after checking that application storage is available.',
						),
					retry: async () => {
						try {
							resolve(await operation());
						} catch (error) {
							if (!isEmbeddedWorkspacePersistenceError(error)) {
								reject(error);
								return;
							}
							await renderRecovery(error);
						}
					},
					onRecoveryState: (active) => {
						if (active) launchRecoveryWebContents.add(window.webContents.id);
						else launchRecoveryWebContents.delete(window.webContents.id);
					},
					onDiagnostic: recordCanonicalRecoveryDiagnostic,
				});
			};
			void renderRecovery(initialError);
		});
	}
}

function createWindow(options?: {
	auxiliary?: Readonly<{
		presentationId: string;
		route: string;
		title: string;
	}>;
	/** The work area an auxiliary window must fit inside. */
	auxiliaryWorkArea?: Electron.Rectangle;
	bounds?: { x: number; y: number };
	initialServerConnection?: 'local' | 'deferred';
	deferCanonicalLaunch?: boolean;
	workspaceViewId?: string;
	serverUiLaunch?: DesktopBundleLaunch;
	serverUiTransport?: ByteTransport;
	/** Connect to this remembered server after the window exists, showing the
	 * loading document meanwhile. Excludes `serverUiLaunch`. */
	remoteProfile?: RememberedRemoteConnection;
}): BrowserWindow | null {
	if (isQuitting) {
		return null;
	}

	// Normal workspace windows always execute the selected server's verified UI
	// bundle. Development changes where those bytes are built, never which
	// renderer, preload, transport, or state owner is selected.
	const preloadPath = path.join(__dirname, 'serverUiPreload.cjs');
	const isMac = process.platform === 'darwin';
	const isAuxiliary = options?.auxiliary !== undefined;
	// On Windows a project window draws its own title bar over the tab row; an
	// auxiliary window (Settings, Macros, editors) keeps the ordinary frame.
	const usesOverlayTitlebar = process.platform === 'win32' && !isAuxiliary;
	const windowIconPath = getWindowIconPath();
	const auxiliaryBounds =
		options?.auxiliaryWorkArea === undefined
			? undefined
			: fitAuxiliaryWindowBounds(
					AUXILIARY_WINDOW_PREFERRED_SIZE,
					options.auxiliaryWorkArea,
				);

	const window = new BrowserWindow({
		// A project window opens on its dark loading page (appearance spec:
		// loading stays dark); an auxiliary window opens on the appearance's ground.
		backgroundColor: isAuxiliary ? windowBackground(nativeTheme.shouldUseDarkColors) : '#0d1117',
		icon: windowIconPath,
		...(auxiliaryBounds ?? {
			width: isAuxiliary ? AUXILIARY_WINDOW_PREFERRED_SIZE.width : 1400,
			height: isAuxiliary ? AUXILIARY_WINDOW_PREFERRED_SIZE.height : 900,
		}),
		minHeight: isAuxiliary ? undefined : MAIN_PROJECT_WINDOW_MIN_HEIGHT,
		// Place a torn-off window's title bar near the drop point, like a browser.
		...(options?.bounds
			? {
					x: Math.round(options.bounds.x) - 120,
					y: Math.round(options.bounds.y) - 12,
				}
			: {}),
		title: options?.auxiliary?.title ?? 'Terminay',
		show: !isAuxiliary && options?.deferCanonicalLaunch !== true,
		// Deliver the first click on an inactive window to the web contents instead of
		// letting macOS swallow it purely to activate the window (electron/electron#212).
		// Without this, clicking a background tab focuses the window but the click never
		// reaches that tab, so keystrokes go to the previously active terminal.
		acceptFirstMouse: true,
		titleBarStyle: isMac || usesOverlayTitlebar ? 'hidden' : 'default',
		titleBarOverlay: usesOverlayTitlebar
			? {
					...titleBarOverlayColors(nativeTheme.shouldUseDarkColors),
					height: 38,
				}
			: false,
		trafficLightPosition: isMac
			? {
					x: 14,
					y: 12,
				}
			: undefined,
		webPreferences: {
			preload: preloadPath,
			contextIsolation: true,
			nodeIntegration: false,
			partition: getServerUiPartitionName(
				options?.serverUiLaunch?.partitionKey ??
					// Remote launch metadata is not available yet. Never put its
					// document in Local's persistent storage partition.
					(options?.remoteProfile === undefined
						? localServerUiPartitionKey
						: serverUiPartitionKey(
								options.remoteProfile.serverId ?? options.remoteProfile.origin,
								options.remoteProfile.id,
							)),
			),
			sandbox: true,
			webSecurity: true,
			webviewTag: false,
		},
	});
	securePrimaryWindow(window);
	if (isAuxiliary) auxiliaryWindows.add(window);
	else appWindows.add(window);
	// Once a page is up, the ground behind it (seen while resizing) is the
	// appearance's, as the page above it is.
	window.webContents.on('did-finish-load', () => {
		if (!window.isDestroyed())
			window.setBackgroundColor(windowBackground(nativeTheme.shouldUseDarkColors));
	});
	applyWindowMenu(window, {
		isProjectHost: !isAuxiliary,
		menu: Menu.getApplicationMenu(),
		platform: process.platform,
	});
	// Capture the webContents id now; it's unreadable once the window is closed
	// (accessing window.webContents after destruction throws).
	const windowWebContentsId = window.webContents.id;
	if (isAuxiliary) {
		// Settings refuses to unload while it holds unsaved macro or workflow
		// edits. A close first gives them a moment to save. What could not be
		// saved is asked about here, since a native window cannot draw the
		// in-page confirmation.
		window.on('close', () => unloadGrace.closing(window));
		window.once('closed', () => unloadGrace.closed(window));
		window.webContents.on('will-prevent-unload', (event) => {
			if (unloadGrace.refused(window)) return;
			unsavedEditsQuitGate.recordUnloadQuestion(window);
			let discard = false;
			try {
				const choice = dialog.showMessageBoxSync(window, {
					type: 'question',
					buttons: ['Discard Changes', 'Keep Editing'],
					defaultId: 1,
					cancelId: 1,
					message: 'Discard changes that are not saved?',
					detail:
						'Some edits to macros or workflows are not saved. Settings says why.',
				});
				discard = choice === 0;
				// Preventing the event lets the unload go ahead.
				if (discard) event.preventDefault();
			} finally {
				// A question that could not be asked keeps the edits.
				unsavedEditsQuitGate.recordUnloadAnswer(window, discard);
			}
		});
	}
	if (!isAuxiliary)
		bindMainWindowCloseConfirmation({
			window,
			isQuitting: () => isQuitting,
			getRunningTerminalCount: () =>
				getRunningTerminalCountForWindow(windowWebContentsId),
			isLastWindow: () => getOpenProjectWindowCount() <= 1,
			quitConfirmsItself: () =>
				serverTerminalAuthority?.keepsTerminalsAcrossRestart === true,
			showConfirmation: (target, dialogOptions) =>
				dialog.showMessageBox(target as BrowserWindow, dialogOptions),
			requestQuit: () => {
				// With held terminals the quit itself asks whether to keep or end
				// them, so it must not arrive already confirmed.
				if (serverTerminalAuthority?.keepsTerminalsAcrossRestart !== true) {
					isQuitConfirmed = true;
				}
				app.quit();
			},
			requestClose: () => window.close(),
			onError: (error) =>
				console.error('[window] close confirmation failed', error),
		});

	if (options?.workspaceViewId) {
		workspaceViewByWebContents.set(
			windowWebContentsId,
			options.workspaceViewId,
		);
		// A project tear-off is an explicit request to work in the destination.
		// Creating the BrowserWindow from a drag-end callback does not reliably
		// activate it on macOS, where the first click would otherwise be consumed
		// solely to focus the window instead of reaching the terminal-tab + button.
		window.once('ready-to-show', () => {
			if (window.isDestroyed()) return;
			window.show();
			window.focus();
		});
	} else if (!isAuxiliary && options?.serverUiLaunch === undefined) {
		const defaultViewId = serverTerminalAuthority?.workspace.state.viewOrder[0];
		if (defaultViewId !== undefined) {
			workspaceViewByWebContents.set(windowWebContentsId, defaultViewId);
		}
	}

	// macOS hides the traffic lights in fullscreen; the renderer drops the
	// space it reserves for them.
	window.on('enter-full-screen', () =>
		sendWindowFullScreenState(window.webContents),
	);
	window.on('leave-full-screen', () =>
		sendWindowFullScreenState(window.webContents),
	);

	// A document that is replaced or lost reports again once it is back; until
	// then its last count must not linger in the application icon badge.
	window.webContents.on(
		'did-start-navigation',
		(_event, _url, isInPlace, isMainFrame) => {
			if (isMainFrame && !isInPlace) appBadge.clear(windowWebContentsId);
		},
	);
	window.webContents.on('render-process-gone', () => {
		appBadge.clear(windowWebContentsId);
	});
	// The previous document's attached endpoints die with it: release their
	// lanes so the next document's attach opens fresh ones and no stale lane
	// keeps a server window slot.
	releaseOnDocumentLoss(window.webContents, () => {
		void windowConnectionsByWebContents
			.get(windowWebContentsId)
			?.releaseDocument()
			.catch(() => undefined);
	});

	window.on('closed', () => {
		appBadge.clear(windowWebContentsId);
		documentEndpointUnbindByWebContents.get(windowWebContentsId)?.();
		documentEndpointUnbindByWebContents.delete(windowWebContentsId);
		void windowConnectionsByWebContents
			.get(windowWebContentsId)
			?.dispose()
			.catch(() => undefined);
		windowConnectionsByWebContents.delete(windowWebContentsId);
		releaseDesktopCompositionSlot(windowWebContentsId);
		releaseServerUiWindowBinding(
			windowWebContentsId,
			isQuitting ? 'application-quit' : 'window-close',
		);
		releaseLocalServerUiSessionSafely(windowWebContentsId);
		appWindows.delete(window);
		workspaceViewByWebContents.delete(windowWebContentsId);
		if (options?.auxiliary !== undefined) {
			const key = options.auxiliary.presentationId;
			if (auxiliaryWindowsByPresentation.get(key) === window)
				auxiliaryWindowsByPresentation.delete(key);
		}
		remoteProfileBindingsByWebContents.delete(windowWebContentsId);
		auxiliaryRouteByWebContents.delete(windowWebContentsId);
		mountingAuxiliaryWebContents.delete(windowWebContentsId);
		desktopWindowIds.release(windowWebContentsId);
		windowServerControllers.delete(windowWebContentsId);
		launchRecoveryWebContents.delete(windowWebContentsId);
		deferredCanonicalLaunches.delete(windowWebContentsId);
	});

	window.on('page-title-updated', (event, title) => {
		// The page does not set the title. A workspace window is titled by its
		// server, which the host knows, followed by what the page says it holds.
		event.preventDefault();
		if (window.isDestroyed()) return;
		if (options?.auxiliary !== undefined) {
			window.setTitle(options.auxiliary.title);
			return;
		}
		pageTitleDetail = title;
		applyWindowTitle();
	});

	window.webContents.setWindowOpenHandler(({ url }) => {
		const isPopout = isAppNavigation(url) && url.includes('popout.html');

		if (!isPopout) {
			void openInBrowser(url).catch((error) =>
				console.error('Failed to open external link', error),
			);
			return { action: 'deny' };
		}

		return {
			action: 'allow',
			overrideBrowserWindowOptions: {
				icon: windowIconPath,
				title: 'Terminay',
				width: 1000,
				height: 700,
				titleBarStyle: isMac || usesOverlayTitlebar ? 'hidden' : 'default',
				trafficLightPosition: isMac
					? {
							x: 14,
							y: 12,
						}
					: undefined,
				webPreferences: {
					preload: preloadPath,
					contextIsolation: true,
					nodeIntegration: false,
					sandbox: true,
					webSecurity: true,
					webviewTag: false,
				},
			},
		};
	});

	window.webContents.on('did-create-window', (childWindow) => {
		securePrimaryWindow(childWindow);
	});

	// Startup resolves and verifies the selected server's exact UI artifact
	// before any workspace renderer executes. A successful Desktop pairing can
	// replace this window's selected server, so the same mounting transaction is
	// reusable without returning credentials to the renderer.
	let switchToPairedDesktopServer: (
		pairingUrl: string,
		attemptId: string,
	) => Promise<void>;
	let cancelDesktopPairing: (attemptId: string) => void;
	// The server this window shows. It changes only when a launch is mounted.
	let boundProfileId: string =
		options?.serverUiLaunch?.context.profileId ??
		options?.remoteProfile?.id ??
		embeddedLocalProfileId;
	// The view it presents there, and the server a torn-off view belongs to.
	let boundViewKey: WindowViewKey | undefined;
	let tornOffProfileId: string | undefined;
	// What the page last asked the title to say about its contents.
	let pageTitleDetail = '';
	const applyWindowTitle = () => {
		if (window.isDestroyed() || options?.auxiliary !== undefined) return;
		window.setTitle(
			workspaceWindowTitle(
				boundProfileId === embeddedLocalProfileId
					? 'Local'
					: (rememberedRemoteConnections.get(boundProfileId)?.label ??
							'Terminay'),
				pageTitleDetail,
			),
		);
	};
	const mountCanonicalLaunch = async (
		launch: DesktopBundleLaunch,
		transport?: ByteTransport,
	): Promise<void> => {
		if (window.isDestroyed()) return;
		boundProfileId = launch.context.profileId;
		tornOffProfileId ??= launch.context.profileId;
		// A project is in one window. The first window on a server presents its
		// default view; a further one presents a view of its own.
		const view =
			options?.auxiliary !== undefined
				? Object.freeze({ ownView: false, viewId: undefined })
				: chooseWindowView({
						...(options?.workspaceViewId !== undefined &&
						launch.context.profileId === tornOffProfileId
							? { tornOffViewId: options.workspaceViewId }
							: {}),
						othersOnServer: [...windowServerControllers.values()]
							.filter(
								(other) =>
									other.window !== window &&
									!other.isAuxiliary &&
									other.currentProfileId() === launch.context.profileId,
							)
							.map((other) => other.currentViewKey())
							.filter((key): key is WindowViewKey => key !== undefined),
					});
		boundViewKey = view.viewId ?? 'default';
		pageTitleDetail = '';
		applyWindowTitle();
		documentEndpointUnbindByWebContents.get(windowWebContentsId)?.();
		documentEndpointUnbindByWebContents.delete(windowWebContentsId);
		const entryUrl = pathToFileURL(
			path.join(launch.assetRoot, launch.entryPath),
		);
		if (options?.auxiliary !== undefined) {
			const requested = new URL(
				auxiliaryRouteByWebContents.get(windowWebContentsId) ??
					options.auxiliary.route,
				'https://terminay.invalid',
			);
			entryUrl.search = requested.search;
		}
		// `route.present` is a canonical application route, whose logical view
		// lives in the query string.  Preserve that route when Desktop opens a
		// second workspace presentation instead of translating it into a hash:
		// the server bundle's route shell (and not only App's workspace picker)
		// then mounts the intended view before the source presentation closes.
		if (options?.auxiliary === undefined) {
			if (view.viewId !== undefined) {
				entryUrl.searchParams.set('view', view.viewId);
				// The window creates this view if the server does not have it yet.
				if (view.ownView) entryUrl.searchParams.set('ownView', '1');
				workspaceViewByWebContents.set(windowWebContentsId, view.viewId);
			} else {
				const localDefault =
					launch.context.profileId === embeddedLocalProfileId
						? serverTerminalAuthority?.workspace.state.viewOrder[0]
						: undefined;
				if (localDefault === undefined)
					workspaceViewByWebContents.delete(windowWebContentsId);
				else workspaceViewByWebContents.set(windowWebContentsId, localDefault);
			}
		}
		void windowConnectionsByWebContents.get(windowWebContentsId)?.dispose();
		const compositionKey = desktopWindowCompositionKey(
			launch.context.profileId,
			options?.workspaceViewId,
			claimDesktopCompositionSlot(
				windowWebContentsId,
				desktopWindowCompositionKey(
					launch.context.profileId,
					options?.workspaceViewId,
				),
			),
		);
		const restoredComposition = desktopWindowCompositions.read(compositionKey);
		// The window's primary stays the profile it was bound with; `attach`
		// only ever adds to the attached set beside it.
		const mayUseAccount = launch.context.profileId === embeddedLocalProfileId;
		const connections = new DesktopWindowConnections({
			primaryProfileId: launch.context.profileId,
			primaryServerId: launch.context.serverId,
			listProfiles: () => desktopConnectionProfileRecords(mayUseAccount),
			openLane: (profile, connectionId, onLost, signal) =>
				openDesktopConnectionLane(
					window,
					windowWebContentsId,
					profile,
					connectionId,
					onLost,
					signal,
				),
			onChanged: (profiles) => {
				if (window.isDestroyed() || !showsBoundServerUi(window.webContents))
					return;
				window.webContents.send('server-ui-host:event', {
					type: 'connections.changed',
					profiles,
				});
			},
			persistComposition: (composition) =>
				desktopWindowCompositions.write(compositionKey, composition),
			...(restoredComposition === undefined
				? {}
				: { composition: restoredComposition }),
		});
		windowConnectionsByWebContents.set(windowWebContentsId, connections);
		const profiles = connections.list();
		const primaryProfile: TerminayHostConnectionProfile | undefined =
			profiles.find((candidate) => candidate.id === launch.context.profileId);
		const fallbackProfiles = sanitizedDesktopConnectionProfiles(
			launch.context.profileId,
		);
		bindServerUiWindow({
			window,
			context: {
				...launch.context,
				profile: primaryProfile ?? fallbackProfiles.profile,
				profiles:
					primaryProfile === undefined ? fallbackProfiles.profiles : profiles,
				...(restoredComposition === undefined
					? {}
					: { composition: restoredComposition }),
			},
			expectedOrigin: entryUrl.toString(),
			hostPartitionKey: launch.partitionKey,
			initialUrl: entryUrl.toString(),
			preloadPath,
			clipboardSync: desktopClipboardSync,
			readTerminalClipboard,
			readTerminalClipboardForUpload,
			readTerminalClipboardFilePart: (token, file, offset, length) =>
				terminalClipboardUploadReader.readPart(token, file, offset, length),
			onLifecycleDiagnostic: (event) => {
				void desktopDiagnostics.record(
					{
						component: 'renderer',
						event: 'diagnostics.cleanup.failed',
						fields: {
							reason: event.reason,
							resource: event.resource,
							webContentsId: windowWebContentsId,
						},
						message: event.message,
						severity: 'warning',
						source: 'server-ui-lifecycle',
					},
					{ channel: 'lifecycle' },
				);
			},
			// On the text allowance, so a page cannot use up lifecycle's.
			onConnectionMilestone: (milestone) => {
				void desktopDiagnostics
					.record(windowConnectionEvent(milestone, windowWebContentsId))
					.catch(() => undefined);
			},
			onHostAction: async (request) => {
				const action = request.action;
				if (!mayUseAccount)
					refuseAccountUse(action, (id) => accountSync.isSyncedProfile(id));
				switch (action.type) {
					case 'connection.pair':
						await switchToPairedDesktopServer(
							action.pairingUrl,
							action.attemptId,
						);
						return;
					case 'connection.pair-cancel':
						cancelDesktopPairing(action.attemptId);
						return;
					case 'clipboard.write':
						await clipboard.writeText(action.text);
						return;
					case 'file.choose': {
						const result = await dialog.showOpenDialog(window, {
							properties: action.multiple
								? ['openFile', 'multiSelections']
								: ['openFile'],
						});
						return result.canceled ? [] : result.filePaths;
					}
					case 'notification.show':
						new Notification({
							title: action.title,
							...(action.body === undefined ? {} : { body: action.body }),
						}).show();
						return;
					case 'badge.count.set':
						appBadge.set(windowWebContentsId, action.count);
						return;
					case 'updater.check':
						// Renderers poll for status; the host's own timer paces the network.
						return getAppUpdater().check();
					case 'updater.install':
						if (!getAppUpdater().requestRestartToUpdate())
							throw new Error('No downloaded update is ready to install.');
						app.quit();
						return;
					case 'updater.install-latest':
						// The version is only the one the user confirmed; the updater
						// resolves the build from its own channel (ADR-0117).
						return getAppUpdater().installLatest(action.version);
					case 'preview.download':
						return savePreviewDownload(window, action);
					case 'import-export.bundle.save':
						return saveImportExportBundle(window, action);
					case 'os.open-external':
						await openInBrowser(action.url);
						return;
					case 'route.close': {
						const target =
							action.presentationId === undefined
								? window
								: auxiliaryWindowsByPresentation.get(
										`${launch.context.profileId}:${action.presentationId}`,
									);
						target?.close();
						return;
					}
					case 'route.focus':
						auxiliaryWindowsByPresentation
							.get(`${launch.context.profileId}:${action.presentationId}`)
							?.focus();
						return;
					case 'menu.invoke':
						sendCommandToWindow(window, action.command as AppCommand);
						return;
					case 'menu.popup':
						if (
							!opensApplicationMenuPopup(
								process.platform,
								appWindows.has(window),
							)
						)
							throw new Error('This window has no application menu to open.');
						popUpApplicationMenu(window, action);
						return;
					case 'menu.accelerators.update': {
						const current = readTerminalSettings();
						const shortcuts = { ...current.keyboardShortcuts };
						for (const entry of action.accelerators)
							shortcuts[entry.command as AppCommand] = entry.accelerator;
						const settings = writeTerminalSettings({
							...current,
							keyboardShortcuts: shortcuts,
						});
						createAppMenu(settings);
						return;
					}
					case 'device.settings.update': {
						if (
							typeof action.settings !== 'object' ||
							action.settings === null ||
							Array.isArray(action.settings)
						)
							throw new TypeError('Device settings must be an object.');
						return selectDeviceTerminalSettings(
							updateDeviceTerminalSettings(action.settings),
						);
					}
					case 'route.present':
						await presentCanonicalAuxiliaryRoute(
							window,
							request,
							launch.context,
						);
						return;
					case 'workspace.drag.start':
						beginCanonicalProjectDrag(
							window.webContents.id,
							action.viewId,
							action.preview,
							{
								serverId: launch.context.serverId,
								projectId: action.projectId,
							},
						);
						return;
					case 'workspace.drag.end':
						return endCanonicalProjectDrag();
					case 'connections.list':
						if (mayUseAccount) void accountSync.refreshList();
						return { profiles: connections.list() };
					case 'connections.attach':
						return await connections.attach(action.profileId);
					case 'connections.detach':
						await connections.detach(action.profileId);
						return;
					case 'connections.select':
						await switchWindowToServer(windowWebContentsId, action.profileId);
						return;
					case 'connections.open-window':
						await openServerInNewWindow(action.profileId);
						return;
					case 'connections.rename':
						if (!mayUseAccount)
							await confirmAccountWideChange(action.profileId, 'Rename');
						await renameConnection(action.profileId, action.label);
						return;
					case 'connections.forget':
						if (!mayUseAccount)
							await confirmAccountWideChange(action.profileId, 'Forget');
						await forgetConnection(action.profileId);
						return;
					case 'account-page.open':
						await presentCanonicalAuxiliaryRoute(
							window,
							{
								...request,
								action: {
									type: 'route.present',
									disposition: 'native-window',
									logicalViewId: 'settings',
									route: '/?auxiliary=settings&section=sync',
								},
							},
							{ ...launch.context, profileId: embeddedLocalProfileId },
						);
						return;
					case 'account.read':
						return accountSync.look();
					case 'account.sign-in':
						// The browser may take minutes; the state says how it went.
						void accountSync.signIn();
						return;
					case 'account.sign-in-cancel':
						accountSync.cancelSignIn();
						return;
					case 'account.sign-out':
						// What it promised to end is lost with a record nobody can read.
						if (
							accountSync.look().status === 'unavailable' &&
							!(await confirmAccountAction({
								title: 'Sign out',
								message:
									'Sign out without reading this computer’s account record?',
								detail:
									'This revokes no server access. The record is deleted. A server you forgot while your account could not be reached stays on your other devices.',
								verb: 'Sign Out',
							}))
						)
							return;
						accountSync.signOut();
						return;
					case 'account.key-confirm':
						await accountSync.confirmKeyChange();
						return;
					case 'account.key-decline':
						accountSync.declineKeyChange();
						return;
					case 'account.server-add':
						await accountSync.addServer(action.profileId);
						return;
					case 'account.access-allow':
						await accountSync.allowAccess();
						return;
					case 'account.access-stop':
						await accountSync.stopAccess();
						return;
					case 'account.access-later':
						accountSync.askLater();
						return;
					case 'account.records-delete':
						await accountSync.deleteRecords();
						return;
					case 'connections.composition.write':
						connections.writeComposition(action.composition);
						return;
					case 'diagnostics.connected-servers.report':
						await reportConnectedDiagnostics(window.webContents, action.enabled);
						return;
					case 'diagnostics.performance-snapshot.read': {
						// Desktop-local evidence about this process and its local
						// terminals. A window bound to a remote profile is refused.
						if (launch.context.profileId !== embeddedLocalProfileId)
							throw new Error(
								'The performance snapshot is only available for the Local server.',
							);
						bindPerformanceLogWindow(window);
						return await buildPerformanceSnapshot();
					}
				}
			},
		});
		const endpointDiagnostic = (resource: string, message: string) => {
			void desktopDiagnostics.record(
				{
					component: 'renderer',
					event: 'diagnostics.cleanup.failed',
					fields: { resource, webContentsId: windowWebContentsId },
					message,
					severity: 'warning',
					source: 'server-ui-document-endpoint',
				},
				{ channel: 'lifecycle' },
			);
		};
		const targetWebContents = window.webContents;
		if (transport !== undefined) {
			const unbindEndpoint = bindRemoteServerUiDocumentEndpoint({
				diagnostic: endpointDiagnostic,
				validateSender: assertBoundServerUiEvent,
				launch,
				onLaneReplaced: (reason) => {
					void desktopDiagnostics
						.record(
							{
								component: 'renderer',
								event: 'remote.document-lane.replaced',
								fields: { reason, webContentsId: windowWebContentsId },
								severity: reason === 'document-reload' ? 'info' : 'warning',
								source: 'server-ui-document-endpoint',
							},
							{ channel: 'lifecycle' },
						)
						.catch(() => undefined);
				},
				onRecovery: (event) => {
					void desktopDiagnostics
						.record(
							{
								component: 'main',
								event: 'remote.document-recovery',
								fields: { ...event, webContentsId: windowWebContentsId },
								severity: 'info',
								source: 'server-ui-document-endpoint',
							},
							{ channel: 'lifecycle' },
						)
						.catch(() => undefined);
				},
				reconnect: (abort) =>
					reconnectCanonicalDesktopRemoteTransport(
						launch.context.profileId,
						desktopWindowIds.for(windowWebContentsId),
						abort,
					),
				sender: targetWebContents,
				transport,
			});
			documentEndpointUnbindByWebContents.set(
				windowWebContentsId,
				unbindEndpoint,
			);
		} else if (serverTerminalAuthority !== null) {
			const unbindEndpoint = bindLocalServerUiDocumentEndpoint({
				acceptPort: (port) =>
					serverTerminalAuthority?.acceptRendererPort(
						port as unknown as ServerMessagePort,
						{
							ownerId: windowWebContentsId,
							webContentsId: windowWebContentsId,
						},
					),
				diagnostic: endpointDiagnostic,
				handle: launch.byteEndpointHandle,
				sender: targetWebContents,
			});
			documentEndpointUnbindByWebContents.set(
				windowWebContentsId,
				unbindEndpoint,
			);
		}
		if (isAuxiliary) mountingAuxiliaryWebContents.add(windowWebContentsId);
		try {
			await window.loadURL(entryUrl.toString());
			// A later request can arrive after loadURL starts but before the new
			// document commits, while getURL still names the loader. Apply that
			// request too; it could not navigate the uncommitted document itself.
			while (!window.isDestroyed() && options?.auxiliary !== undefined) {
				const requested = new URL(
					auxiliaryRouteByWebContents.get(windowWebContentsId) ??
						options.auxiliary.route,
					'https://terminay.invalid',
				);
				if (entryUrl.search === requested.search) break;
				entryUrl.search = requested.search;
				await window.loadURL(entryUrl.toString());
			}
		} finally {
			mountingAuxiliaryWebContents.delete(windowWebContentsId);
		}
		if (options?.deferCanonicalLaunch === true && !window.isDestroyed())
			window.show();
	};
	const desktopPairingAttempts = new DesktopPairingAttempts();
	window.once('closed', () => desktopPairingAttempts.cancelAll());
	cancelDesktopPairing = (attemptId) => {
		desktopPairingAttempts.cancel(attemptId);
	};
	let desktopPairingGeneration = 0;
	switchToPairedDesktopServer = async (pairingUrl, attemptId) => {
		const generation = ++desktopPairingGeneration;
		const abort = desktopPairingAttempts.begin(attemptId);
		// The renderer never sees the fragment or the device key: only the match
		// code to compare with the exposing computer, and where the attempt is.
		const sendPairingEvent = (
			event:
				| Readonly<{
						type: 'connection.pairing-approval';
						deviceName: string;
						matchCode: string;
						expiresAt: string;
				  }>
				| Readonly<{
						type: 'connection.pairing-progress';
						state: TerminayPairingProgressState;
				  }>,
		) => {
			if (window.isDestroyed() || generation !== desktopPairingGeneration)
				return;
			window.webContents.send('server-ui-host:event', { ...event, attemptId });
		};
		let afterPairing: (() => Promise<void>) | undefined;
		try {
			await runDesktopPairingAttempt({
				abort,
				enroll: (hooks) =>
					enrollPairedDesktopRemoteProfile(
						pairingUrl,
						hooks.onMatchCode,
						hooks.onConnectionStatus,
						hooks.abort,
					),
				rememberProfile: (profile) => {
					rememberRemoteConnection(profile);
					afterPairing = accountSync.paired(profile.id);
				},
				connect: async (profile, hooks) => {
					// The server is shown in the workspace window, so the connection
					// is that window's. With no workspace window left there is
					// nothing to connect for: the server is saved and that is all.
					const target = pairingTarget();
					if (target === undefined) return undefined;
					return prepareCanonicalDesktopRemoteConnection(
						profile,
						desktopWindowIds.for(target.window.webContents.id),
						hooks.onConnectionFailure,
						hooks.onConnectionStatus,
						hooks.abort,
					);
				},
				discard: async (remote) => {
					await remote?.transport
						.close({ code: 'normal' })
						.catch(() => undefined);
				},
				mount: async (profile, remote) => {
					if (remote === undefined) return;
					const target = pairingTarget();
					if (target === undefined) {
						await remote.transport
							.close({ code: 'normal' })
							.catch(() => undefined);
						return;
					}
					// The workspace now takes ownership of this transport. A late
					// cancel or pairing-window close must not abort it during load.
					desktopPairingAttempts.end(attemptId, abort);
					// Remote Control stays Remote Control; the workspace window's
					// other auxiliary windows presented the server it is leaving.
					for (const child of target.window.getChildWindows())
						if (child !== window && !child.isDestroyed()) child.close();
					await target.mountRemote(profile, remote);
					if (target.isMainWorkspace) rememberWindowServer(profile.id);
					if (!abort.aborted && generation === desktopPairingGeneration)
						void afterPairing?.();
				},
				emitApproval: (approval) =>
					sendPairingEvent({
						type: 'connection.pairing-approval',
						deviceName: approval.deviceName,
						matchCode: approval.matchCode,
						expiresAt: new Date(approval.expiresAt).toISOString(),
					}),
				emitProgress: (state) =>
					sendPairingEvent({ type: 'connection.pairing-progress', state }),
			});
		} finally {
			desktopPairingAttempts.end(attemptId, abort);
		}
	};
	const serverController: WindowServerController = {
		window,
		isAuxiliary: options?.auxiliary !== undefined,
		isMainWorkspace:
			options?.auxiliary === undefined && options?.workspaceViewId === undefined,
		currentProfileId: () => boundProfileId,
		currentViewKey: () => boundViewKey,
		mountRemote: async (profile, remote) => {
			releaseServerUiWindowBinding(windowWebContentsId, 'server-switch');
			releaseLocalServerUiSessionSafely(windowWebContentsId);
			remoteProfileBindingsByWebContents.set(windowWebContentsId, profile.id);
			try {
				await mountCanonicalLaunch(remote.launch, remote.transport);
			} catch (error) {
				remoteProfileBindingsByWebContents.delete(windowWebContentsId);
				throw error;
			}
		},
		mountLocal: async () => {
			releaseServerUiWindowBinding(windowWebContentsId, 'server-switch');
			remoteProfileBindingsByWebContents.delete(windowWebContentsId);
			await mountCanonicalLaunch(
				await localServerUiSession.prepare(windowWebContentsId),
			);
		},
	};
	windowServerControllers.set(windowWebContentsId, serverController);
	const pairingTarget = (): WindowServerController | undefined => {
		const parent = window.getParentWindow();
		const target = pairingTargetWindow({
			pairingWindow: window,
			pairingWindowIsAuxiliary: options?.auxiliary !== undefined,
			parentWindow: parent === null || parent.isDestroyed() ? undefined : parent,
		});
		if (target === undefined || target.isDestroyed()) return undefined;
		const controller = windowServerControllers.get(target.webContents.id);
		return controller === undefined || controller.isAuxiliary
			? undefined
			: controller;
	};
	const remoteProfile = options?.remoteProfile;
	if (remoteProfile !== undefined)
		remoteProfileBindingsByWebContents.set(
			windowWebContentsId,
			remoteProfile.id,
		);
	if (options?.auxiliary !== undefined)
		auxiliaryRouteByWebContents.set(
			windowWebContentsId,
			options.auxiliary.route,
		);
	// Closing the window cancels a connection attempt still queued behind
	// another window's handshake, or still handshaking.
	const windowClosed = new AbortController();
	window.once('closed', () => windowClosed.abort());
	// loadURL resolves at did-finish-load, which can precede the first paint.
	// Keep the first ready-to-show promise for retries, when it will not fire again.
	const auxiliaryReady = isAuxiliary
		? new Promise<void>((resolve) => {
				const ready = () => {
					window.off('ready-to-show', ready);
					window.off('closed', ready);
					resolve();
				};
				window.once('ready-to-show', ready);
				window.once('closed', ready);
			})
		: Promise.resolve();
	const launchCanonical = async (): Promise<void> => {
		if (window.isDestroyed()) return;
		if (isAuxiliary) {
			// Paint the loading document first; its ready-to-show reveals the
			// window before any connection work for it starts.
			await window.loadURL(desktopStartupLoadingDocument());
			await auxiliaryReady;
			if (window.isDestroyed()) return;
			window.show();
		}
		if (remoteProfile !== undefined) {
			let lanes: DesktopRemoteLanes;
			try {
				lanes = await openDesktopRemoteLanes(
					remoteProfile,
					desktopWindowIds.for(windowWebContentsId),
					undefined,
					undefined,
					windowClosed.signal,
				);
			} catch (error) {
				if (window.isDestroyed()) return;
				throw error;
			}
			const closeLanes = () =>
				lanes.transport.close({ code: 'normal' }).catch(() => undefined);
			if (window.isDestroyed()) {
				await closeLanes();
				return;
			}
			// Identity discovery is connection work, not packaged-bundle
			// verification: network failures must recover with Retry, and close
			// must abort this fetch just as it aborts the handshake.
			try {
				if (
					lanes.serverId === undefined &&
					remoteProfile.serverId === undefined
				)
					lanes = {
						...lanes,
						serverId: await readRemoteServerIdentity(
							remoteProfile.origin,
							windowClosed.signal,
						),
					};
			} catch (error) {
				await closeLanes();
				if (window.isDestroyed()) return;
				throw error;
			}
			if (window.isDestroyed()) {
				await closeLanes();
				return;
			}
			let launch: DesktopBundleLaunch;
			try {
				launch = await prepareCanonicalRemoteLaunch(remoteProfile, lanes);
			} catch (error) {
				// A bundle Desktop cannot safely prepare leaves no window open.
				await closeLanes();
				console.error('[window] workspace bundle could not be prepared', error);
				try {
					await recordCanonicalRecoveryDiagnostic(
						error instanceof Error ? error.message : String(error),
					);
				} finally {
					if (!window.isDestroyed()) window.close();
				}
				return;
			}
			try {
				if (window.isDestroyed()) throw new Error('The window was closed.');
				await mountCanonicalLaunch(launch, lanes.transport);
			} catch (error) {
				await closeLanes();
				if (window.isDestroyed()) return;
				throw error;
			}
			return;
		}
		const launch = await (options?.serverUiLaunch === undefined
			? localServerUiSession.prepare(windowWebContentsId)
			: Promise.resolve(options.serverUiLaunch));
		await mountCanonicalLaunch(launch, options?.serverUiTransport);
	};
	const launchWithRecovery = async (): Promise<void> => {
		try {
			await launchCanonical();
		} catch (error) {
			console.error('[window] canonical server UI launch failed', error);
			documentEndpointUnbindByWebContents.get(windowWebContentsId)?.();
			documentEndpointUnbindByWebContents.delete(windowWebContentsId);
			releaseServerUiWindowBinding(windowWebContentsId, 'failed-launch');
			releaseLocalServerUiSessionSafely(windowWebContentsId);
			await showCanonicalLaunchRecovery({
				window,
				error,
				retry: launchWithRecovery,
				onRecoveryState: (active) => {
					if (active) launchRecoveryWebContents.add(windowWebContentsId);
					else launchRecoveryWebContents.delete(windowWebContentsId);
				},
				onDiagnostic: recordCanonicalRecoveryDiagnostic,
			});
		}
	};
	if (options?.deferCanonicalLaunch === true)
		deferredCanonicalLaunches.set(windowWebContentsId, launchWithRecovery);
	else void launchWithRecovery();

	void getAppUpdater().check();

	return window;
}

async function launchDeferredCanonicalWindow(
	window: BrowserWindow,
): Promise<void> {
	const launch = deferredCanonicalLaunches.get(window.webContents.id);
	if (launch === undefined)
		throw new Error('The embedded workspace launch was not prepared.');
	deferredCanonicalLaunches.delete(window.webContents.id);
	await launch();
}

const REMOTE_SERVER_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

/** Learn a standalone server's stable identity from its unauthenticated host
 * bootstrap. Only identity is read: Desktop never downloads a remote bundle. */
async function readRemoteServerIdentity(
	origin: string,
	abort?: AbortSignal,
): Promise<string> {
	const bootstrapUrl = new URL('/host-bootstrap.json', origin);
	const response = await fetch(bootstrapUrl, {
		headers: { accept: 'application/json' },
		redirect: 'error',
		...(abort === undefined ? {} : { signal: abort }),
	});
	if (!response.ok)
		throw new Error('The remote server host bootstrap is unavailable.');
	const bootstrap = (await response.json()) as Record<string, unknown>;
	if (
		bootstrap.schemaVersion !== 1 ||
		typeof bootstrap.serverId !== 'string' ||
		!REMOTE_SERVER_ID.test(bootstrap.serverId) ||
		bootstrap.streamPath !== '/protocol/stream'
	) {
		throw new Error('The remote server host bootstrap is invalid.');
	}
	return bootstrap.serverId;
}

/** Desktop runs the workspace bundle packaged with it for every connection, so
 * a remote profile supplies a transport and a server identity and never bundle
 * bytes. The packaged artifact keeps its own verification; there is no remote
 * download lane and no per-server bundle cache. */
async function prepareCanonicalRemoteLaunch(
	profile: RememberedRemoteConnection,
	lanes: DesktopRemoteLanes,
	abort?: AbortSignal,
): Promise<DesktopBundleLaunch> {
	const serverId =
		lanes.serverId ??
		profile.serverId ??
		(await readRemoteServerIdentity(profile.origin, abort));
	return remoteServerUiBundleHost.prepareLocal({
		artifact: { rootDirectory: SERVER_UI_DIST },
		origin: profile.origin,
		profileId: profile.id,
		serverId,
		windowId: `window-${randomUUID()}`,
	});
}

/** Consume a one-time pairing URL only in Electron. The resulting profile is
 * intentionally just origin/id/label metadata; the protected device key stays
 * inside DesktopDeviceCredentialStore. */
async function enrollPairedDesktopRemoteProfile(
	pairingUrl: string,
	onMatchCode: (
		approval: Readonly<{
			deviceName: string;
			matchCode: string;
			expiresAt: number;
		}>,
	) => void,
	onConnectionStatus: (status: 'degraded' | 'recovered') => void,
	abort: AbortSignal,
): Promise<RememberedRemoteConnection> {
	const deviceName = 'Terminay Desktop';
	const enrolled = await establishDesktopDevicePairing({
		deviceName,
		pairingUrl,
		store: createDesktopDeviceCredentialStore(),
		hosted: {
			webrtcRuntimeRoot: resolveDesktopWebRtcRuntimeRoot({
				isPackaged: app.isPackaged,
				resourcesPath: process.resourcesPath,
				environment: process.env,
			}),
			hostedEndpoints: configuredHostedEndpoints(),
			iceServers: parseHostedIceServers(
				readEmbeddedRemoteAccessSettings().webRtcIceServers,
			),
			signal: desktopHostedSignalOptions(),
			abort,
			onMatchCode: (code) => onMatchCode({ deviceName, ...code }),
			// Nothing is saved yet, so a lost pairing peer is recorded here and
			// reaches the user as the rejected attempt, not as a saved server.
			onConnectionFailure: (reason) =>
				recordDesktopHostedPeerDiagnostic('connection-failed', { reason }),
			onCandidatePair: (pair) =>
				recordDesktopHostedPeerDiagnostic('candidate-pair', {
					localType: pair.localType,
					protocol: pair.protocol,
					remoteType: pair.remoteType,
					pairState: pair.state,
				}),
			onConnectionStatus: (status) => {
				recordDesktopHostedPeerDiagnostic('connection-status', { status });
				onConnectionStatus(status);
			},
		},
	});
	const origin = enrolled.origin;
	loadRememberedRemoteConnections();
	const existing = [...rememberedRemoteConnections.values()].find(
		(candidate) => candidate.origin === origin,
	);
	return Object.freeze({
		id: existing?.id ?? `remote:${randomUUID()}`,
		kind: 'standalone',
		label: existing?.label ?? enrolled.label ?? new URL(origin).host,
		origin,
		...(enrolled.serverId === undefined ? {} : { serverId: enrolled.serverId }),
	});
}

/** One authenticated remote lane. A remote profile supplies a transport and,
 * where the peer proved it, the stable server identity it is bound to. */
type DesktopRemoteLanes = Readonly<{
	kind: 'http' | 'webrtc';
	transport: ByteTransport;
	serverId?: string;
}>;

/** Hosted signaling overrides for development relays; production uses none. */
function desktopHostedSignalOptions(): DesktopHostedSignalOptions | undefined {
	const connectHost = process.env.TERMINAY_SIGNAL_CONNECT_HOST?.trim();
	const insecureTls = process.env.TERMINAY_SIGNAL_INSECURE_TLS === '1';
	if (!connectHost && !insecureTls) return undefined;
	return Object.freeze({
		...(connectHost ? { connectHost } : {}),
		...(insecureTls ? { insecureTls: true } : {}),
	});
}

/**
 * Open the authenticated lanes for a remembered remote profile. A hosted
 * origin runs the device challenge and ticket on the transcript-verified
 * WebRTC peer; only a loopback embedded server still uses local HTTP.
 */
async function openDesktopRemoteLanes(
	profile: RememberedRemoteConnection,
	windowId: string,
	onConnectionFailure?: () => void,
	onConnectionStatus?: (status: 'degraded' | 'recovered') => void,
	abort?: AbortSignal,
): Promise<DesktopRemoteLanes> {
	// One attempt at a time per server: two windows connecting together would
	// otherwise retire each other's handshake.
	const lanes = await desktopProfileConnects.run(profile.id, () =>
		openDesktopRemoteLanesNow(
			profile,
			windowId,
			onConnectionFailure,
			onConnectionStatus,
			abort,
		),
	);
	// The server answered, so an invite that is ageing can be replaced.
	void accountSync.connected(profile.id);
	return lanes;
}

async function openDesktopRemoteLanesNow(
	profile: RememberedRemoteConnection,
	windowId: string,
	onConnectionFailure?: () => void,
	onConnectionStatus?: (status: 'degraded' | 'recovered') => void,
	abort?: AbortSignal,
): Promise<DesktopRemoteLanes> {
	abort?.throwIfAborted();
	if (isHostedDesktopOrigin(profile.origin)) {
		const webrtcRuntimeRoot = resolveDesktopWebRtcRuntimeRoot({
			isPackaged: app.isPackaged,
			resourcesPath: process.resourcesPath,
			environment: process.env,
		});
		if (webrtcRuntimeRoot === undefined) {
			throw new Error(
				'The selected WebRTC runtime directory is unavailable, so Desktop cannot open a remote connection. Package the runtime, or set TERMINAY_WEBRTC_RUNTIME_ROOT in development.',
			);
		}
		const signal = desktopHostedSignalOptions();
		const webRtc = await connectDesktopHostedRemote({
			origin: profile.origin,
			store: createDesktopDeviceCredentialStore(),
			webrtcRuntimeRoot,
			hostedEndpoints: configuredHostedEndpoints(),
			windowId,
			iceServers: parseHostedIceServers(
				readEmbeddedRemoteAccessSettings().webRtcIceServers,
			),
			...(profile.serverId === undefined
				? {}
				: { expectedServerId: profile.serverId }),
			...(signal === undefined ? {} : { signal }),
			...(abort === undefined ? {} : { abort }),
			onConnectionFailure: (reason) => {
				recordDesktopHostedPeerDiagnostic('connection-failed', { reason });
				onConnectionFailure?.();
			},
			onConnectionStatus: (status) => {
				recordDesktopHostedPeerDiagnostic('connection-status', { status });
				onConnectionStatus?.(status);
			},
			onCandidatePair: (pair) =>
				recordDesktopHostedPeerDiagnostic('candidate-pair', {
					localType: pair.localType,
					protocol: pair.protocol,
					remoteType: pair.remoteType,
					pairState: pair.state,
				}),
		});
		return Object.freeze({
			kind: 'webrtc' as const,
			transport: webRtc.transport,
			serverId: webRtc.serverId,
		});
	}
	const connected = await createDesktopReconnectTransport({
		origin: profile.origin,
		store: createDesktopDeviceCredentialStore(),
		...(abort === undefined ? {} : { abort }),
	});
	if (connected.signalingBootstrap === undefined) {
		return Object.freeze({
			kind: 'http' as const,
			transport: connected.transport,
			...(profile.serverId === undefined ? {} : { serverId: profile.serverId }),
		});
	}
	try {
		const remoteWebRtcRuntimeRoot = resolveDesktopWebRtcRuntimeRoot({
			isPackaged: app.isPackaged,
			resourcesPath: process.resourcesPath,
			environment: process.env,
		});
		const webRtc = await createDesktopBootstrappedWebRtcConnection({
			bootstrap: connected.signalingBootstrap,
			expectedOrigin: profile.origin,
			transportAuth: desktopWebRtcReconnectAuth(connected),
			...(abort === undefined ? {} : { abort }),
			...(remoteWebRtcRuntimeRoot === undefined
				? {}
				: { webrtcRuntimeRoot: remoteWebRtcRuntimeRoot }),
		});
		await connected.transport.close({ code: 'normal' });
		return Object.freeze({
			kind: 'webrtc' as const,
			transport: webRtc.transport,
			serverId: webRtc.serverId,
		});
	} catch (error) {
		await connected.transport.close({ code: 'normal' }).catch(() => undefined);
		throw error;
	}
}

function desktopWebRtcReconnectAuth(connected: DesktopReconnectTransport) {
	if (connected.pinnedHostKey === undefined) {
		throw new Error(
			'Server host identity is not pinned; explicit re-pairing is required.',
		);
	}
	return Object.freeze({
		scope: 'reconnect' as const,
		pinnedHostKey: connected.pinnedHostKey,
		scopeId: connected.deviceId,
	});
}

/** Prepare one authenticated remote lane and bind Desktop's packaged bundle to
 * it. This is shared by initial pairing, auxiliary windows and reconnection;
 * the renderer never sees enrollment or reconnect material. */
async function prepareCanonicalDesktopRemoteConnection(
	profile: RememberedRemoteConnection,
	windowId: string,
	onConnectionFailure?: () => void,
	onConnectionStatus?: (status: 'degraded' | 'recovered') => void,
	abort?: AbortSignal,
): Promise<
	Readonly<{ launch: DesktopBundleLaunch; transport: ByteTransport }>
> {
	const lanes = await openDesktopRemoteLanes(
		profile,
		windowId,
		onConnectionFailure,
		onConnectionStatus,
		abort,
	);
	try {
		abort?.throwIfAborted();
		const launch = await prepareCanonicalRemoteLaunch(profile, lanes, abort);
		abort?.throwIfAborted();
		return Object.freeze({ launch, transport: lanes.transport });
	} catch (error) {
		await lanes.transport.close({ code: 'normal' }).catch(() => undefined);
		throw error;
	}
}

/** Reconnect a Desktop-owned remote byte lane without reloading the selected
 * server bundle.  The renderer receives a fresh document MessagePort only
 * after this authenticated transport has been established. */
async function reconnectCanonicalDesktopRemoteTransport(
	profileId: string,
	windowId: string,
	abort: AbortSignal,
): Promise<ByteTransport> {
	loadRememberedRemoteConnections();
	const profile = rememberedRemoteConnections.get(profileId);
	if (profile === undefined)
		throw new Error('The selected remote profile is no longer available.');
	return (
		await openDesktopRemoteLanes(profile, windowId, undefined, undefined, abort)
	).transport;
}

function setDockIcon(): void {
	if (process.platform !== 'darwin') return;
	const iconPath =
		getBrandAssetPath('icon.icns') ?? getBrandAssetPath('terminay.png');
	if (!iconPath) return;
	const icon = nativeImage.createFromPath(iconPath);
	if (!icon.isEmpty()) app.dock?.setIcon(icon);
}

if (process.env.TERMINAY_TEST === '1') {
	ipcMain.handle('test:set-remote-recovery-stall', (event, active: unknown, onResume = false) => {
		assertBoundServerUiEvent(event);
		if (typeof active !== 'boolean' || typeof onResume !== 'boolean')
			throw new TypeError('stall state must be a boolean');
		setRemoteEndpointTestStall(event.sender.id, active, onResume);
	});
	ipcMain.on(
		'test:renderer-bootstrap-diagnostic',
		(event, payload: unknown) => {
			assertTrustedAppSender(event);
			if (
				typeof payload !== 'object' ||
				payload === null ||
				Array.isArray(payload)
			)
				return;
			const phase = (payload as { phase?: unknown }).phase;
			const count = (payload as { count?: unknown }).count;
			if (
				typeof phase !== 'string' ||
				phase.length === 0 ||
				phase.length > 96 ||
				(count !== undefined &&
					(!Number.isSafeInteger(count) ||
						(count as number) < 0 ||
						(count as number) > 1_000_000))
			)
				return;
			writePortDiagnostic({
				phase: 'renderer-bootstrap',
				rendererPhase: phase,
				...(count === undefined ? {} : { count }),
			});
		},
	);
}

// Orphaned renderer feature IPC was removed; canonical server authority owns these operations.
ipcMain.on('server-ui-host:subscribe-events', (event) => {
	assertBoundServerUiEvent(event);
	sendTerminalZoom(event.sender);
	sendDeviceTerminalSettings(event.sender);
	sendWindowFullScreenState(event.sender);
});

// Cross-window drag tracking with Chrome-style tear-off. While a project tab is
// being dragged, framer-motion keeps it x-locked in its own bar (reorder). The
// main process polls the cursor; once the cursor is dragged past a threshold
// away from the source bar, the tab "tears off" into a floating ghost window
// that follows the cursor and magnetically snaps onto any window's tab bar. The
// outcome (reorder / merge / popout) is decided on release.
type ProjectDragPreview = {
	title: string;
	emoji: string;
	color: string;
	width: number;
};

const PROJECT_TAB_TEAR_OFF_DISTANCE = 100;
const PROJECT_TAB_BAR_HEIGHT = 48;
// Transparent padding around the ghost card so its drop shadow isn't clipped.
const GHOST_PADDING = 24;
const GHOST_HEIGHT = 56;

let projectDragPollTimer: ReturnType<typeof setInterval> | null = null;
let projectDragSourceWebContentsId: number | null = null;
let projectDragPreview: ProjectDragPreview | null = null;
let projectDragProject: { serverId: string; projectId: string } | null = null;
let projectDragTornOff = false;
// The other window whose bar the torn-off tab is held over, and where.
let projectDropTargetWebContentsId: number | null = null;
let projectDropTargetX: number | null = null;
let tabGhostWindow: BrowserWindow | null = null;
let ghostWindowWidth = 0;

type ScreenRect = { x: number; y: number; width: number; height: number };

function getBarScreenRect(webContentsId: number | null): ScreenRect | null {
	if (webContentsId === null) {
		return null;
	}
	for (const window of appWindows) {
		if (window.isDestroyed() || window.isMinimized()) {
			continue;
		}
		if (window.webContents.id !== webContentsId) {
			continue;
		}
		const content = window.getContentBounds();
		return {
			x: content.x,
			y: content.y,
			width: content.width,
			height: Math.min(PROJECT_TAB_BAR_HEIGHT, content.height),
		};
	}
	return null;
}

function findAppWindowTabBarAtPoint(point: {
	x: number;
	y: number;
}): number | null {
	for (const window of appWindows) {
		if (window.isDestroyed() || window.isMinimized()) {
			continue;
		}
		const rect = getBarScreenRect(window.webContents.id);
		if (rect && pointInRect(point, rect)) {
			return window.webContents.id;
		}
	}
	return null;
}

function escapeGhostHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

function buildTabGhostUrl(preview: ProjectDragPreview): string {
	const title = escapeGhostHtml(preview.title || 'Project');
	const emoji = escapeGhostHtml(preview.emoji);
	const color = /^#[0-9a-fA-F]{3,8}$/.test(preview.color)
		? preview.color
		: '#4db5ff';
	// Match the in-app active project tab: a project-color tint over the active
	// tab background (--tab-bg-active #0d1014), white bold label, no border.
	const badge = emoji ? `<span class="em">${emoji}</span>` : '';
	const cardWidth = Math.max(80, Math.round(preview.width));
	const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;height:100%;background:transparent;overflow:hidden;cursor:grabbing;
      display:flex;align-items:center;justify-content:center;
      font-family:'Open Sans','Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif;}
    .tab{display:flex;align-items:center;gap:8px;box-sizing:border-box;
      width:${cardWidth}px;height:30px;padding:0 12px;
      border-radius:6px;color:#ffffff;font-size:13px;font-weight:700;letter-spacing:.01em;
      white-space:nowrap;background:color-mix(in srgb, ${color} 45%, #0d1014);
      box-shadow:0 10px 28px rgba(0,0,0,.55), 0 2px 8px rgba(0,0,0,.35);}
    .em{font-size:14px;line-height:1;flex:none;}
    .ti{overflow:hidden;text-overflow:ellipsis;}
  </style></head><body><div class="tab">${badge}<span class="ti">${title}</span></div></body></html>`;
	return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}

function showTabGhostWindow(preview: ProjectDragPreview): void {
	ghostWindowWidth =
		Math.max(80, Math.round(preview.width)) + GHOST_PADDING * 2;
	if (!tabGhostWindow || tabGhostWindow.isDestroyed()) {
		tabGhostWindow = new BrowserWindow({
			width: ghostWindowWidth,
			height: GHOST_HEIGHT,
			frame: false,
			transparent: true,
			resizable: false,
			movable: false,
			minimizable: false,
			maximizable: false,
			fullscreenable: false,
			focusable: false,
			skipTaskbar: true,
			hasShadow: false,
			alwaysOnTop: true,
			show: false,
			// This window displays only a generated drag preview, not application
			// content. Keep that isolation explicit so a future preview change
			// cannot accidentally inherit a privileged renderer configuration.
			webPreferences: {
				contextIsolation: true,
				nodeIntegration: false,
				sandbox: true,
				webSecurity: true,
				webviewTag: false,
			},
		});
		tabGhostWindow.setIgnoreMouseEvents(true);
	}
	tabGhostWindow.setSize(ghostWindowWidth, GHOST_HEIGHT);
	tabGhostWindow.loadURL(buildTabGhostUrl(preview));
	tabGhostWindow.showInactive();
}

// Center the ghost card under the cursor.
function moveTabGhostToCursor(point: { x: number; y: number }): void {
	if (tabGhostWindow && !tabGhostWindow.isDestroyed()) {
		if (!tabGhostWindow.isVisible()) {
			tabGhostWindow.showInactive();
		}
		tabGhostWindow.setBounds({
			x: Math.round(point.x - ghostWindowWidth / 2),
			y: Math.round(point.y - GHOST_HEIGHT / 2),
			width: ghostWindowWidth,
			height: GHOST_HEIGHT,
		});
	}
}

function destroyTabGhostWindow(): void {
	if (tabGhostWindow && !tabGhostWindow.isDestroyed()) {
		tabGhostWindow.destroy();
	}
	tabGhostWindow = null;
}

function setProjectTabTornOff(tornOff: boolean): void {
	if (tornOff === projectDragTornOff) {
		return;
	}
	projectDragTornOff = tornOff;
	const source = webContents.fromId(projectDragSourceWebContentsId ?? -1);
	if (tornOff) {
		if (projectDragPreview) {
			showTabGhostWindow(projectDragPreview);
		}
		source?.send('server-ui-host:event', {
			type: 'workspace.drag-state',
			active: true,
		});
	} else {
		destroyTabGhostWindow();
		source?.send('server-ui-host:event', {
			type: 'workspace.drag-state',
			active: false,
		});
	}
}

/** End the drag session however it ended. The source window was told when its
 * tab tore off, so it is told here that the tear-off is over. */
function stopProjectDragTracking(): void {
	if (projectDragPollTimer) {
		clearInterval(projectDragPollTimer);
		projectDragPollTimer = null;
	}
	setProjectDropTarget(null);
	setProjectTabTornOff(false);
	destroyTabGhostWindow();
	projectDragSourceWebContentsId = null;
	projectDragPreview = null;
	projectDragProject = null;
}

function sendProjectDropTarget(
	webContentsId: number,
	phase: 'hover' | 'leave' | 'drop',
	x: number,
): void {
	if (projectDragProject === null || projectDragPreview === null) return;
	webContents.fromId(webContentsId)?.send('server-ui-host:event', {
		type: 'workspace.drop-target',
		phase,
		x,
		serverId: projectDragProject.serverId,
		projectId: projectDragProject.projectId,
		title: projectDragPreview.title,
		emoji: projectDragPreview.emoji,
		color: projectDragPreview.color,
	});
}

/** The pointer's distance from the left edge of a window's content. */
function projectDropX(
	webContentsId: number,
	point: { x: number; y: number },
): number {
	const bar = getBarScreenRect(webContentsId);
	if (bar === null) return 0;
	return Math.max(0, Math.min(Math.round(point.x - bar.x), bar.width));
}

/** Tell the window the tab is held over where it is, and the window it has
 * left that it has gone. */
function setProjectDropTarget(
	webContentsId: number | null,
	point?: { x: number; y: number },
): void {
	const previous = projectDropTargetWebContentsId;
	if (previous !== null && previous !== webContentsId)
		sendProjectDropTarget(previous, 'leave', 0);
	if (webContentsId === null || point === undefined) {
		projectDropTargetWebContentsId = null;
		projectDropTargetX = null;
		return;
	}
	const x = projectDropX(webContentsId, point);
	if (previous === webContentsId && projectDropTargetX === x) return;
	projectDropTargetWebContentsId = webContentsId;
	projectDropTargetX = x;
	sendProjectDropTarget(webContentsId, 'hover', x);
}

function beginCanonicalProjectDrag(
	senderId: number,
	viewId: string,
	preview: ProjectDragPreview,
	project: { serverId: string; projectId: string },
): void {
	workspaceViewByWebContents.set(senderId, viewId);
	projectDragSourceWebContentsId = senderId;
	projectDragPreview = preview;
	projectDragProject = project;
	projectDragTornOff = false;
	if (projectDragPollTimer) clearInterval(projectDragPollTimer);
	projectDragPollTimer = setInterval(() => {
		const point = screen.getCursorScreenPoint();
		const sourceBar = getBarScreenRect(projectDragSourceWebContentsId);
		if (!projectDragTornOff) {
			if (
				sourceBar &&
				distanceToRect(point, sourceBar) > PROJECT_TAB_TEAR_OFF_DISTANCE
			)
				setProjectTabTornOff(true);
			return;
		}
		if (sourceBar && pointInRect(point, sourceBar)) {
			setProjectDropTarget(null);
			setProjectTabTornOff(false);
			return;
		}
		const target = projectDropWindowAt(point);
		setProjectDropTarget(target, point);
		// A strip showing the tab stands in for the floating preview.
		if (target === null) moveTabGhostToCursor(point);
		else if (tabGhostWindow && !tabGhostWindow.isDestroyed())
			tabGhostWindow.hide();
	}, 16);
}

/** The window, other than the drag's source, whose project bar is at the
 * point and which presents a workspace view a project can move into. A
 * project stays on its server, so a window showing another server is never
 * one: view ids are only unique within a server. */
function projectDropWindowAt(point: { x: number; y: number }): number | null {
	const hit = findAppWindowTabBarAtPoint(point);
	if (hit === null || hit === projectDragSourceWebContentsId) return null;
	const sourceProfileId =
		projectDragSourceWebContentsId === null
			? undefined
			: windowServerControllers
					.get(projectDragSourceWebContentsId)
					?.currentProfileId();
	if (
		sourceProfileId === undefined ||
		windowServerControllers.get(hit)?.currentProfileId() !== sourceProfileId
	)
		return null;
	return workspaceViewByWebContents.has(hit) ? hit : null;
}

function endCanonicalProjectDrag():
	| { action: 'reorder' }
	| { action: 'merge'; targetViewId: string }
	| { action: 'popout'; x: number; y: number } {
	const sourceId = projectDragSourceWebContentsId;
	const wasTornOff = projectDragTornOff;
	const point = screen.getCursorScreenPoint();
	const hit = findAppWindowTabBarAtPoint(point);
	const target = wasTornOff ? projectDropWindowAt(point) : null;
	const targetViewId =
		target === null ? undefined : workspaceViewByWebContents.get(target);
	if (target !== null && targetViewId !== undefined) {
		// The drop replaces the hover, so the window is not also told the tab
		// left; it takes the tab, the front, and the keyboard.
		sendProjectDropTarget(target, 'drop', projectDropX(target, point));
		projectDropTargetWebContentsId = null;
		projectDropTargetX = null;
		const contents = webContents.fromId(target);
		const targetWindow =
			contents === undefined ? null : BrowserWindow.fromWebContents(contents);
		targetWindow?.show();
		targetWindow?.focus();
	}
	stopProjectDragTracking();
	if (!wasTornOff || hit === sourceId) return { action: 'reorder' };
	if (targetViewId !== undefined) return { action: 'merge', targetViewId };
	if (hit !== null) return { action: 'reorder' };
	return { action: 'popout', x: point.x, y: point.y };
}

function currentRemoteAccessStatus(): RemoteAccessStatus {
	return desktopRemoteExposure.getStatus();
}

async function toggleRemoteServer(): Promise<RemoteAccessStatus> {
	const status = await desktopRemoteExposure.toggle();
	// Exposing it is what asks for other devices to find it.
	if (status.isRunning) accountSync.exposed(embeddedLocalProfileId);
	return status;
}

async function createRemotePairingLink(): Promise<RemoteAccessStatus> {
	return desktopRemoteExposure.createPairingLink();
}

async function revokeRemoteDevice(
	deviceId: string,
): Promise<RemoteAccessStatus> {
	const status = await desktopRemoteExposure.revokeDevice(deviceId);
	// Revoking ends this server's invites, and the account page says so.
	void accountSync.connected(embeddedLocalProfileId);
	return status;
}

async function closeRemoteConnection(
	connectionId: string,
): Promise<RemoteAccessStatus> {
	return desktopRemoteExposure.closeConnection(connectionId);
}

if (process.env.TERMINAY_TEST === '1') {
	ipcMain.handle(
		'test:create-server-terminal',
		async (event, payload?: { cwd?: unknown; projectId?: unknown }) => {
			assertTrustedAppSender(event);
			if (!serverTerminalAuthority)
				throw new Error('embedded server is unavailable');
			const cwd =
				typeof payload?.cwd === 'string' && payload.cwd.length > 0
					? payload.cwd
					: undefined;
			const projectId =
				typeof payload?.projectId === 'string' &&
				payload.projectId.trim().length > 0
					? payload.projectId.trim()
					: 'desktop';
			const session = await createServerOwnedTerminalSession(projectId, cwd);
			attachServerTerminalRenderer(session.id, event.sender.id);
			return { id: session.id };
		},
	);

	ipcMain.handle(
		'test:write-server-terminal',
		async (event, payload?: { data?: unknown; sessionId?: unknown }) => {
			assertTrustedAppSender(event);
			if (!serverTerminalAuthority)
				throw new Error('embedded server is unavailable');
			const sessionId = payload?.sessionId;
			const data = payload?.data;
			if (
				typeof sessionId !== 'string' ||
				sessionId.length === 0 ||
				sessionId.length > 512
			) {
				throw new TypeError('test terminal session id is invalid');
			}
			if (
				typeof data !== 'string' ||
				data.length === 0 ||
				data.length > 1_048_576
			) {
				throw new TypeError('test terminal input is invalid');
			}
			if (serverTerminalAuthority.get(sessionId)?.status !== 'running') {
				throw new Error('The requested terminal session is not available.');
			}
			await serverTerminalAuthority.write(sessionId, data);
		},
	);

	ipcMain.handle(
		'test:get-server-terminal-cwd',
		async (event, payload?: { sessionId?: unknown }) => {
			assertTrustedAppSender(event);
			if (!serverTerminalAuthority)
				throw new Error('embedded server is unavailable');
			const sessionId = payload?.sessionId;
			if (
				typeof sessionId !== 'string' ||
				sessionId.length === 0 ||
				sessionId.length > 512
			) {
				throw new TypeError('test terminal session id is invalid');
			}
			return serverTerminalAuthority.currentCwd(sessionId);
		},
	);

	ipcMain.handle(
		'test:get-server-git-workspace',
		async (event, payload?: { sessionId?: unknown }) => {
			assertTrustedAppSender(event);
			if (!serverTerminalAuthority)
				throw new Error('embedded server is unavailable');
			const sessionId = payload?.sessionId;
			if (
				typeof sessionId !== 'string' ||
				sessionId.length === 0 ||
				sessionId.length > 512
			) {
				throw new TypeError('test terminal session id is invalid');
			}
			const session = serverTerminalAuthority.get(sessionId);
			if (session === undefined) return null;
			const project =
				serverTerminalAuthority.workspace.state.projects[session.projectId];
			const binding = serverTerminalAuthority.git.getBinding(session.projectId);
			const worktrees = await serverTerminalAuthority.git.worktrees({
				projectId: session.projectId,
			});
			return {
				projectId: session.projectId,
				projectRoot: project?.root ?? null,
				binding: binding
					? {
							projectRoot: binding.projectRoot,
							repositoryRoot: binding.repositoryRoot,
							state: binding.state,
							worktreeRoot: binding.worktreeRoot,
						}
					: null,
				worktrees: {
					repositoryRoot: worktrees.repositoryRoot,
					state: worktrees.state,
					paths: worktrees.worktrees.map((worktree) => worktree.path),
				},
			};
		},
	);

	ipcMain.handle(
		'test:get-server-terminal-activity',
		(event, payload?: { sessionId?: unknown }) => {
			assertTrustedAppSender(event);
			if (!serverTerminalAuthority)
				throw new Error('embedded server is unavailable');
			const sessionId = payload?.sessionId;
			if (
				typeof sessionId !== 'string' ||
				sessionId.length === 0 ||
				sessionId.length > 512
			) {
				throw new TypeError('test terminal session id is invalid');
			}
			const session = serverTerminalAuthority.get(sessionId);
			if (session === undefined) return null;
			const snapshot = serverTerminalAuthority.activity.get({
				serverId: session.serverId,
				projectId: session.projectId,
				sessionId,
			});
			return snapshot === undefined
				? null
				: {
						foregroundBusy: snapshot.foregroundBusy,
						foregroundObservation: snapshot.foregroundObservation,
						status: snapshot.status,
						acknowledged: snapshot.acknowledged,
						claimed: snapshot.claimed,
						source: snapshot.source,
					};
		},
	);

	const appCommandStagesBySender = new Map<number, string>();
	ipcMain.on('test:app-command-stage', (event, stage: unknown) => {
		assertTrustedAppSender(event);
		if (typeof stage === 'string' && stage.length <= 200) {
			appCommandStagesBySender.set(event.sender.id, stage);
		}
	});

	ipcMain.handle(
		'test:send-app-command',
		async (event, command: AppCommand) => {
			assertTrustedAppSender(event);
			const requestId = randomUUID();
			const requestSenderId = event.sender.id;
			appCommandStagesBySender.set(requestSenderId, `dispatched:${command}`);
			await new Promise<void>((resolve, reject) => {
				const timeout = setTimeout(() => {
					const stage =
						appCommandStagesBySender.get(requestSenderId) ?? 'unknown';
					cleanup();
					reject(
						new Error(
							`renderer app command completion timed out (last stage: ${stage})`,
						),
					);
					// App commands acknowledge their real asynchronous completion. Large
					// sparse saves and other bounded host operations can legitimately exceed
					// Playwright's per-action timeout on a loaded CI runner, so this test-only
					// transport deadline follows the enclosing 30-second scenario budget.
				}, 20_000);
				const onComplete = (
					event: Electron.IpcMainEvent,
					replyRequestId: unknown,
					errorMessage: unknown,
				) => {
					assertTrustedAppSender(event);
					if (
						event.sender.id !== requestSenderId ||
						replyRequestId !== requestId
					) {
						return;
					}
					cleanup();
					if (typeof errorMessage === 'string' && errorMessage.length > 0) {
						reject(new Error(errorMessage));
					} else {
						resolve();
					}
				};
				const cleanup = () => {
					clearTimeout(timeout);
					ipcMain.removeListener('test:app-command-complete', onComplete);
					appCommandStagesBySender.delete(requestSenderId);
				};
				ipcMain.on('test:app-command-complete', onComplete);
				event.sender.send('app:command', command, requestId);
			});
		},
	);

	ipcMain.handle('test:reset-workspace-command-records', (event) => {
		assertBoundServerUiEvent(event);
		if (!serverTerminalAuthority)
			throw new Error('embedded server is unavailable');
		serverTerminalAuthority.resetWorkspaceCommandTestRecords();
	});

	ipcMain.handle(
		'test:refuse-project-creations',
		(event, count: unknown) => {
			assertBoundServerUiEvent(event);
			if (!serverTerminalAuthority)
				throw new Error('embedded server is unavailable');
			if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0)
				throw new TypeError('refusal count is invalid');
			serverTerminalAuthority.refuseProjectCreationsForTest(count);
		},
	);

	ipcMain.handle(
		'test:refuse-terminal-attaches',
		(event, sessionId: unknown) => {
			assertBoundServerUiEvent(event);
			if (!serverTerminalAuthority)
				throw new Error('embedded server is unavailable');
			if (
				sessionId !== null &&
				(typeof sessionId !== 'string' ||
					!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,255}$/u.test(sessionId))
			)
				throw new TypeError('terminal session id is invalid');
			serverTerminalAuthority.refuseTerminalAttachesForTest(sessionId);
		},
	);

	ipcMain.handle('test:close-renderer-connections', async (event) => {
		assertBoundServerUiEvent(event);
		if (!serverTerminalAuthority)
			throw new Error('embedded server is unavailable');
		return await serverTerminalAuthority.closeRendererConnectionsForTest();
	});

	ipcMain.handle('test:get-workspace-command-records', (event) => {
		assertBoundServerUiEvent(event);
		if (!serverTerminalAuthority)
			throw new Error('embedded server is unavailable');
		return serverTerminalAuthority.getWorkspaceCommandTestRecords();
	});

	ipcMain.handle(
		'test:set-ai-tab-metadata-mock',
		(
			event,
			mock: {
				error?: string | null;
				models?: AiTabMetadataModel[];
				hold?: boolean;
				noteResult?: string;
				titleResult?: string;
			},
		) => {
			assertBoundServerUiEvent(event);
			aiTabMetadataService.setTestMock(mock);
		},
	);

	// Test-only session source: e2e publishes snapshots through the same bridge
	// the extension host uses, so binding, scoping, and mapping are real.
	ipcMain.handle(
		'test:publish-agent-sessions',
		async (
			event,
			payload?: {
				sourceId?: unknown;
				harnesses?: unknown;
				publication?: unknown;
			},
		) => {
			assertBoundServerUiEvent(event);
			const bridge = serverTerminalAuthority?.agentBridge;
			if (bridge === undefined)
				throw new Error('The server agent bridge is not available.');
			const sourceId =
				typeof payload?.sourceId === 'string'
					? payload.sourceId
					: 'com.terminay.e2e/agents';
			const extensionId = sourceId.slice(0, sourceId.indexOf('/'));
			const harnesses = Array.isArray(payload?.harnesses)
				? (payload.harnesses as { id: string; displayName: string }[])
				: [{ id: 'fixture', displayName: 'Fixture Agent' }];
			if (!bridge.hasSource(sourceId))
				bridge.registerSource(
					{ id: sourceId, extensionId, harnesses },
					harnesses.map((harness) => harness.id),
				);
			const result = await bridge.publish({
				extensionId,
				sourceId,
				publication: (payload?.publication ?? {}) as Record<string, unknown[]>,
			});
			await bridge.settled();
			return result.ok;
		},
	);
	ipcMain.handle(
		'test:agent-terminal-shell-pid',
		(event, terminalSessionId?: unknown) => {
			assertBoundServerUiEvent(event);
			if (typeof terminalSessionId !== 'string') return null;
			return (
				serverTerminalAuthority?.agents.terminal(terminalSessionId)?.shellPid ??
				null
			);
		},
	);
}

app.on('browser-window-created', (_event, window) => {
	// Windows are menu-less by default; createWindow opts project hosts back in.
	applyWindowMenu(window, {
		isProjectHost: false,
		menu: null,
		platform: process.platform,
	});
	void desktopDiagnostics.record(
		{
			component: 'main',
			event: 'main.window.created',
			fields: { windowId: window.id },
			severity: 'info',
			source: 'window-lifecycle',
		},
		{ channel: 'lifecycle' },
	);
});

app.on('web-contents-created', (_event, contents) => {
	const webContentsId = contents.id;
	bindWebContentsDiagnostics({
		app,
		contents,
		diagnostics: desktopDiagnostics,
	});
	bindAppShortcuts(contents);

	contents.once('destroyed', () => {
		if (webContentsId === projectDragSourceWebContentsId) {
			stopProjectDragTracking();
		}
		detachSessionsForWebContents(webContentsId);
	});
});

const handleBeforeQuit = createGracefulQuitHandler({
	app: {
		// After shutdown settles, a requested restart to update hands the final
		// quit to the updater so it installs and relaunches.
		quit: () =>
			appUpdater === null
				? app.quit()
				: appUpdater.finishQuit(() => app.quit()),
	},
	shutdown: () =>
		runDesktopShutdown({
			closeLast: async () => {
				unbindFatalProcessDiagnostics();
				unbindAppChildDiagnostics();
				await desktopPerformanceLogging.close();
			},
			diagnostics: desktopDiagnostics,
			endTerminals: endTerminalsOnQuit,
			mcpHost,
			recordings: null,
			remoteExposure: desktopRemoteExposure,
			terminalAuthority: serverTerminalAuthority,
		}),
	// A step that never settles must not keep Terminay from quitting; saved
	// MCP capabilities still go when the person chose to end terminals.
	onDeadline: () =>
		abandonDesktopShutdown({ endTerminals: endTerminalsOnQuit, mcpHost }),
	onShutdownError: (error) => {
		if (error instanceof GracefulQuitDeadlineError) {
			console.error(`[shutdown] graceful shutdown overran its deadline: ${error.message}`);
			return;
		}
		console.error('[shutdown] graceful cleanup failed', error);
	},
});

app.on('will-quit', () => appUpdater?.notifyWillQuit());

app.on('before-quit', (event) => {
	const runningTerminalCount = getRunningTerminalCount();
	const keepsTerminals =
		serverTerminalAuthority?.keepsTerminalsAcrossRestart === true;
	const plan = isQuitConfirmed
		? 'quit'
		: planAppQuit({
				keepsTerminals,
				restartToUpdate: appUpdater?.isRestartToUpdateRequested() === true,
				runningTerminalCount,
			});
	if (plan === 'ask-keep-or-end' || plan === 'ask-before-ending') {
		event.preventDefault();
		if (quitConfirmationPending) return;
		quitConfirmationPending = true;
		const target = BrowserWindow.getFocusedWindow() ?? getFirstAppWindow();
		const dialogOptions =
			plan === 'ask-keep-or-end'
				? createAppQuitConfirmationDialog(
						runningTerminalCount,
						backgroundTerminalLimitMs(
							embeddedServerSettings.settings.keepTerminalsAfterQuit,
						),
					)
				: createCloseConfirmationDialog('app', runningTerminalCount);
		const confirmation = target
			? dialog.showMessageBox(target, dialogOptions)
			: dialog.showMessageBox(dialogOptions);
		void confirmation
			.then(({ response }) => {
				if (plan === 'ask-keep-or-end') {
					const choice = appQuitChoice(response);
					if (choice === 'cancel') {
						appUpdater?.cancelRestartToUpdate();
						return;
					}
					endTerminalsOnQuit = choice === 'end';
				} else if (response !== 0) {
					appUpdater?.cancelRestartToUpdate();
					return;
				}
				isQuitConfirmed = true;
				app.quit();
			})
			.catch((error) => console.error('[app] quit confirmation failed', error))
			.finally(() => {
				quitConfirmationPending = false;
			});
		return;
	}
	isQuitConfirmed = true;
	// Settings asks about unsaved edits while everything still runs, and
	// Keep Editing cancels the quit before anything has shut down.
	if (unsavedEditsQuitState !== 'passed') {
		event.preventDefault();
		if (unsavedEditsQuitState === 'closing') return;
		unsavedEditsQuitState = 'closing';
		void closeAuxiliaryWindowsForQuit()
			.catch((error) => {
				console.error('[app] closing auxiliary windows for quit failed', error);
				return false;
			})
			.then((closed) => {
				if (!closed) {
					unsavedEditsQuitState = 'idle';
					cancelAcceptedQuit();
					return;
				}
				unsavedEditsQuitState = 'passed';
				app.quit();
			});
		return;
	}
	isQuitting = true;
	parakeetRuntime.stop();
	handleBeforeQuit(event);
});

app.on('window-all-closed', () => {
	if (process.platform !== 'darwin') {
		app.quit();
	}
});

app.on('activate', () => {
	if (!isQuitting && BrowserWindow.getAllWindows().length === 0) {
		createWindow();
	}
});

// A folder opened from the OS is validated against the same verified home the
// composition's start chooser and terminals use. It canonicalises; it lists
// nothing.
const localRootFolders = new RootFolderBrowser({
	homeDirectory: nodeTerminalLaunchPathAuthority.homeDirectory,
});

/** Native OS intent only: no IPC/protocol registration exposes this function. */
async function openNativeFolder(folder: string): Promise<void> {
	const authority = serverTerminalAuthority;
	if (authority === null) throw new Error('The Local workspace is unavailable.');
	const operations = authority.composition.workspaceOperations;
	const defaultViewId = authority.workspace.state.viewOrder[0];
	if (!operations || !defaultViewId)
		throw new Error('The Local workspace is unavailable.');
	const presentation = (
		viewId: string,
		present: (ownerId: number, signal: AbortSignal) => Promise<void>,
	) =>
		presentLocalFolderLaunch({
			localProfileId: embeddedLocalProfileId,
			viewId,
			candidates: [...windowServerControllers.values()].map((controller) => ({
				window: controller.window,
				profileId: controller.currentProfileId(),
				viewId: workspaceViewByWebContents.get(
					controller.window.webContents.id,
				),
				auxiliary: controller.isAuxiliary,
			})),
			createLocalWindow: (viewId) => createWindow({ workspaceViewId: viewId }),
			present,
		});
	const opened = await openLocalFolder({
		folder,
		canonicalDirectory: (value) => localRootFolders.canonicalDirectory(value),
		state: () => authority.workspace.state,
		defaultViewId,
		beforeCreate: (viewId) =>
			presentation(viewId, async (ownerId, signal) => {
				await authority.waitForNativeFolderWindow(ownerId, signal);
			}),
		apply: (command) => {
			const result = operations.applyHostCommand(
				`native-folder:${randomUUID()}`,
				command,
				authority.workspace.state.revision,
			);
			if (!result.ok) throw new Error(result.conflict.message);
		},
		createTerminal: (projectId, cwd) =>
			createServerOwnedTerminalSession(projectId, cwd, 'explicit'),
	});
	await presentation(opened.viewId, (ownerId, signal) =>
		authority.presentNativeFolder(
			ownerId,
			opened.projectId,
			opened.sessionId,
			signal,
		),
	);
}

async function completeDesktopStartup(): Promise<void> {
	const embeddedStartupWindow = await embeddedRuntimeReady;
	app.setName('Terminay');
	// Electron safeStorage can report unavailable before app readiness even when
	// the OS-backed protector is available immediately afterwards. Keep the
	// server vault locked during module composition, then unlock it inside the
	// readiness gate before admitting any renderer or reporting the Local server
	// ready. safeStorage owns the OS interaction; no reusable passphrase or key
	// material is supplied by Terminay in embedded mode.
	beginStartupPhase('vault-unlock');
	if (embeddedVault.status().state === 'locked') {
		await embeddedVault.unlock({ secret: new Uint8Array() });
	}
	endStartupPhase('vault-unlock');
	powerMonitor.on('resume', () => {
		resumeRemoteServerUiDocumentEndpoints();
		void desktopDiagnostics.cleanup();
		// The scheduler arms one timer and never polls, so a machine that slept
		// through a due time is told here rather than waiting for that timer.
		void serverTerminalAuthority?.composition.automationScheduler?.wake();
	});
	await desktopDiagnostics.record(
		{
			component: 'main',
			event: 'main.ready',
			severity: 'info',
			source: 'main-lifecycle',
		},
		{ channel: 'lifecycle' },
	);
	beginStartupPhase('native-menu');
	ensureNodePtySpawnHelperIsExecutable();
	setDockIcon();
	createAppMenu();
	endStartupPhase('native-menu');
	beginStartupPhase('agent-integration');
	try {
		await applyAgentIntegrationSetting(readTerminalSettings());
		await desktopDiagnostics.record(
			{
				component: 'local-server',
				event: 'local-server.ready',
				severity: 'info',
				source: 'local-server',
			},
			{ channel: 'lifecycle' },
		);
	} catch (error) {
		await desktopDiagnostics.record(
			{
				component: 'local-server',
				event: 'local-server.failed',
				message: error,
				severity: 'error',
				source: 'local-server',
			},
			{ channel: 'lifecycle' },
		);
		throw error;
	}
	endStartupPhase('agent-integration');
	desktopStartupTimeline.begin('ui-handoff');
	await openStartupWindow(embeddedStartupWindow);
	nativeFolderQueue.ready(openNativeFolder);
	desktopStartupTimeline.end('ui-handoff');
	presentStateRecoveryNotices(embeddedStartupWindow);
	// Hosted signaling is a network round-trip, so it never delays the window.
	void exposeOnStartup(
		readEmbeddedRemoteAccessSettings().exposeOnStartup,
		desktopRemoteExposure,
	).catch((error: unknown) => {
		console.error('[main] Automatic remote exposure failed', error);
	});
}

/** Notices shown this run, for E2E only. */
const shownStateRecoveryNotices: { message: string; detail: string }[] = [];
if (process.env.TERMINAY_TEST === '1') {
	Object.defineProperty(globalThis, '__terminayTestStateRecoveryNotices', {
		configurable: true,
		value: () => [...shownStateRecoveryNotices],
	});
}

/** Tell the user, once, what startup did about corrupt state (ADR-0088). The
 * notice never blocks the workspace, which is already open behind it. */
function presentStateRecoveryNotices(window: BrowserWindow): void {
	const notices = takeStateRecoveryNotices();
	const text = stateRecoveryNoticeText(notices);
	if (text === undefined) return;
	shownStateRecoveryNotices.push(text);
	void desktopDiagnostics
		.record(
			{
				component: 'main',
				event: 'main.state.recovered',
				fields: {
					restored: notices.filter((notice) => notice.kind === 'restored').length,
					startedFresh: notices.filter((notice) => notice.kind === 'started-fresh').length,
					secretReset: notices.filter((notice) => notice.kind === 'secret-reset').length,
				},
				severity: 'warning',
				source: 'state-recovery',
			},
			{ channel: 'lifecycle' },
		)
		.catch(() => undefined);
	const options = {
		type: 'info' as const,
		buttons: ['OK'],
		message: text.message,
		detail: text.detail,
	};
	void (window.isDestroyed()
		? dialog.showMessageBox(options)
		: dialog.showMessageBox(window, options)
	).catch(() => undefined);
}

async function recoverFailedDesktopBootstrap(error: unknown): Promise<void> {
	console.error('[main] Desktop bootstrap failed', error);
	// Close the phase that was running so the timeline identifies where startup
	// failed, and stop repainting before the recovery document takes the window.
	desktopStartupTimeline.fail('startup failed');
	stopStartupPhasePainting();
	const window = embeddedStartupWindowForRecovery;
	if (window === null || window.isDestroyed()) {
		// There is no native surface on which a recovery state could be rendered.
		// Contain the rejected readiness chain rather than allowing Electron to
		// produce its own uncaught-error dialog.
		void recordCanonicalRecoveryDiagnostic(error);
		return;
	}
	const windowWebContentsId = window.webContents.id;
	// A cause the user can act on is said in full. It names paths, so it is
	// given more room than the general message.
	const placementFailure =
		error instanceof ControlSocketPlacementError ? error : undefined;
	// A corrupt store with no good copy is passed through as it is: the
	// recovery document names the store and offers Start fresh (ADR-0088).
	const unreadableState = isStateUnreadableError(error) ? error : undefined;
	// The recovery state records the message it shows, which for this cause
	// carries the paths, the lengths, and the reason.
	await showCanonicalLaunchRecovery({
		window,
		error:
			placementFailure ??
			unreadableState ??
			new Error(
				'Terminay could not finish starting. Relaunch to retry. Technical details were recorded in Terminay diagnostics.',
			),
		...(placementFailure === undefined ? {} : { messageLimit: 2_000 }),
		retry: async () => {
			// A failed main-process composition may have partially initialized native
			// services. Relaunching is the bounded recovery boundary; it avoids
			// reusing those services or presenting a blank native shell.
			// E2E-only: the suite relaunches itself, so a process it does not
			// own never holds the data directory. Inert without the marker.
			// What this run already recovered is told by the run that opens.
			try {
				carryStateRecoveryNotices(carriedStateRecoveryNoticesPath());
			} catch {
				/* the recovery itself stands; only its notice is lost */
			}
			if (
				process.env.TERMINAY_TEST !== '1' ||
				process.env.TERMINAY_TEST_EXIT_INSTEAD_OF_RELAUNCH !== '1'
			)
				app.relaunch({ args: folderLaunchRelaunchArgs(process.argv, app.isPackaged) });
			app.exit(0);
		},
		onDiagnostic: recordCanonicalRecoveryDiagnostic,
		onRecoveryState: (active) => {
			if (active) launchRecoveryWebContents.add(windowWebContentsId);
			else launchRecoveryWebContents.delete(windowWebContentsId);
		},
	});
}

void app
	.whenReady()
	.then(completeDesktopStartup)
	.catch((error) => {
		nativeFolderQueue.fail(error);
		return recoverFailedDesktopBootstrap(error);
	});
