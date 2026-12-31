import { hasUnsavedLibraries } from '../components/settings/retainedLibraries';
import { resolveSettingsConnection } from '../shared/connections/serverSelection';
import { useResolvedAppearance } from '../shared/appearance';
import {
	RecordingsClient,
	SettingsClient,
	ShellProfilesClient,
	TerminayAiClient,
	TerminayClientFacade,
	TerminayTerminalPanelClient,
} from '@terminay/client-core';
import {
	FEATURE_CAPABILITIES,
	type TerminayHostContext,
} from '@terminay/protocol';
import type { AppCommand } from '../types/terminay';
import { Fragment } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { Popup } from '@terminay/design-system';
import 'dockview/dist/styles/dockview.css';
import '@xterm/xterm/css/xterm.css';
import '../index.css';
import { PerformanceLogWindow } from '../components/PerformanceLogWindow';
import { RecordingsWindow } from '../components/RecordingsWindow';
import { type SettingsPlacesProps, SettingsWindow } from '../components/SettingsWindow';
import type { TerminalPanelClientContextValue } from '../components/TerminalPanel';
import {
	createServerTerminalSettingsClient,
	TerminalSettingsClientProvider,
	useTerminalSettings,
} from '../hooks/useTerminalSettings';
import {
	formatAccelerator,
	formatAriaAccelerator,
	getCommandShortcut,
} from '../keyboardShortcuts';
import type { RemoteAccessStatusClient } from '../services/remoteAccessStatusClient';
import { createServerRemoteAccessClients } from '../services/serverApplicationFeatureClients';
import { aboutWindowDocumentHtml } from '../shared/aboutWindowDocument';
import type { WindowSize } from '../shared/inPageWindow/geometry';
import {
	InPageWindow,
	type InPageWindowKind,
} from '../shared/inPageWindow/InPageWindow';
import {
	type AuxiliaryRouteRequest,
	type AuxiliaryRouteRequestHandler,
	createAuxiliaryRouteController,
} from '../shared/auxiliaryRoutes';
import { openApplicationMenu } from '../host/nativeActions';
import { ConnectedRendererWorkspace } from '../shared/ConnectedRendererWorkspace';
import type { ShellProfilesSettingsProps } from '../components/ShellProfilesSettings';
import { useWorkspaceSelection } from '../shared/useWorkspaceProjection';
import { settingsShellLaunchProject, type ShellLaunchSelection } from './settingsShellLaunch';
import { useSelectedServerConnection } from '../shared/ServerSelector';
import { useConnections } from '../shared/connections/ConnectionsContext';
import { deviceHostKind } from '../components/settings/settingsPlaces';
import { isLocalConnection } from '../workspace/serverUpgradeModel.ts';
import { SettingsServerUpdates } from '../workspace/SettingsServerUpdates';
import { BotEngineSettings } from '../workspace/bots/BotEngineSummary';
import { supportsBots } from '../workspace/bots/useServerBots';
import {
	ResponsiveWorkspaceEntry,
	sharedRouteForView,
} from '../shared/ResponsiveWorkspaceEntry';
import { SharedAgentRouteBody } from '../shared/SharedAgentRouteBody';
import {
	type ConnectionsSettingsPresentation,
	type SharedConnectionsRouteBodyProps,
} from '../shared/SharedConnectionsRouteBody';
import {
	type SharedEditTabResult,
	SharedEditTabRouteBody,
} from '../shared/SharedEditTabRouteBody';
import { setEditTabAwaitingInput, isEditTabAwaitingInput } from '../shared/editTabInputHold';
import { SharedFolderRouteBody } from '../shared/SharedFolderRouteBody';
import { SharedGitRouteBody } from '../shared/SharedGitRouteBody';
import { RemoteAccessCategory } from '../shared/RemoteAccessCategory';
import {
	createSettingsLeaveGuardRegistry,
	SettingsLeaveGuardProvider,
} from '../shared/settingsLeaveGuard';
import { RemoteExposurePanel } from '../shared/RemoteExposurePanel';
import { SharedTerminalRouteBody } from '../shared/SharedTerminalRouteBody';
import type { RemoteAccessStatus } from '../types/terminay';
import { createBrowserMacroSettingsClient } from './browserRendererHostAdapters';
import './connectedRendererWorkspace.css';
import {
	isTouchTextSelectionEnabled,
	setTouchTextSelectionEnabled,
	subscribeTouchTextSelectionEnabled,
} from '../shared/touchTextSelectionPreference';
import {
	currentStatusBarVisibility,
	subscribeStatusBarVisibility,
} from '../shared/statusBarVisibility';
import {
	isProjectEditCommitted,
	settleEditTabSubmission,
} from './projectEditSettlement';
import { canLeaveManagerSession } from './sessionTransportHost';
import { subscribeWindowFullScreenState } from '../host/nativeEvents';

export type ConnectedWebRendererWorkspaceProps = Readonly<{
	terminalClientContext: Omit<TerminalPanelClientContextValue, 'projectId'>;
	connectionRoute: Omit<SharedConnectionsRouteBodyProps, 'state'>;
	onBack: () => void;
	hostContext?: TerminayHostContext;
	subscribeAppCommands?: (
		listener: (command: AppCommand) => Promise<void> | void,
	) => () => void;
}>;

type BrowserAuxiliaryRoute = 'settings' | 'about';

const refuse = async (): Promise<never> => {
	throw new Error('The server is out of reach.');
};
/** What Settings asks while the server it shows has no connection: nothing is
 * sent, to that server or to any other. */
const OUT_OF_REACH_CLIENT = Object.freeze({
	query: refuse,
	command: refuse,
	queryWithBody: refuse,
	subscribe: refuse,
	onStateChange: () => () => undefined,
	snapshot: Object.freeze({}),
}) as unknown as NonNullable<TerminalPanelClientContextValue['applicationClient']>;

type EditTabRouteRequest = Extract<AuxiliaryRouteRequest, { kind: 'edit-tab' }>;
type ManagementRouteRequest = Exclude<AuxiliaryRouteRequest, EditTabRouteRequest>;
/** An open management window, and how many times it has been asked for again. */
type OpenManagementWindow = Readonly<{
	route: ManagementRouteRequest;
	front: number;
}>;

/** Which native title bar a Desktop auxiliary window draws over its content. */
function nativeTitlebarKind(): 'mac' | 'overlay' | undefined {
	if (!window.terminayHost) return undefined;
	const platform = navigator.platform.toLowerCase();
	if (platform.includes('mac')) return 'mac';
	// Windows draws its caption buttons over the page only where the host asked
	// for a title-bar overlay: project windows. Other windows have a frame.
	if (platform.includes('win'))
		return (
			navigator as Navigator & {
				windowControlsOverlay?: { visible: boolean };
			}
		).windowControlsOverlay?.visible === true
			? 'overlay'
			: undefined;
	return undefined;
}

function initialAuxiliaryRoute(): AuxiliaryRouteRequest | null {
	const params = new URLSearchParams(window.location.search);
	switch (params.get('auxiliary')) {
		case 'settings': {
			const sectionId = params.get('section');
			const itemId = params.get('item');
			return {
				kind: 'settings',
				...(sectionId === null ? {} : { sectionId }),
				...(itemId === null ? {} : { itemId }),
			};
		}
		case 'performance-log':
			return { kind: 'performance-log' };
		default:
			return null;
	}
}

function nativeShellLaunchSelection(): ShellLaunchSelection | undefined {
	const params = new URLSearchParams(window.location.search);
	const serverId = params.get('launchServer');
	const projectId = params.get('launchProject');
	const viewId = params.get('launchView');
	return serverId && projectId && viewId ? { serverId, projectId, viewId } : undefined;
}

function nativeAuxiliaryRoute(
	request: AuxiliaryRouteRequest,
	selection: ShellLaunchSelection | undefined,
): string | null {
	const params = new URLSearchParams();
	switch (request.kind) {
		case 'settings':
			params.set('auxiliary', 'settings');
			if (selection !== undefined) {
				params.set('launchServer', selection.serverId);
				params.set('launchProject', selection.projectId);
				params.set('launchView', selection.viewId);
			}
			if (request.sectionId !== undefined)
				params.set('section', request.sectionId);
			if (request.itemId !== undefined) params.set('item', request.itemId);
			break;
		case 'performance-log':
			params.set('auxiliary', request.kind);
			break;
		case 'edit-tab':
			return null;
	}
	return `/?${params.toString()}`;
}

type BrowserMenuId = 'terminay' | 'edit' | 'view' | 'help';

type BrowserMenuItem = Readonly<
	{
		id: string;
		label: string;
		startsGroup?: boolean;
		/** Present only on items that toggle; renders and announces as a check. */
		checked?: boolean;
	} & (
		| { command: AppCommand; onSelect?: never; accelerator?: never }
		| { command?: never; onSelect: () => void; accelerator?: string }
	)
>;

const menuOrder: readonly BrowserMenuId[] = [
	'terminay',
	'edit',
	'view',
	'help',
];

const menuLabels: Readonly<Record<BrowserMenuId, string>> = Object.freeze({
	edit: 'Edit',
	help: 'Help',
	terminay: 'Terminay',
	view: 'View',
});

/** Browser composition for the real connected renderer feature tree.
 * Native Desktop capabilities are omitted rather than emulated on `window`. */
export function ConnectedWebRendererWorkspace({
	connectionRoute,
	hostContext,
	subscribeAppCommands,
	onBack,
	terminalClientContext,
}: ConnectedWebRendererWorkspaceProps) {
	const hasNativeMenus = hostContext?.capabilities.nativeMenus !== undefined;
	const hasNativeWindowControls =
		hostContext?.capabilities.nativeWindows !== undefined;
	const nativeAuxiliaryDocument = useMemo(initialAuxiliaryRoute, []);
	const nativeLaunchSelection = useMemo(nativeShellLaunchSelection, []);
	const [activeProject, setActiveProject] = useState<ShellLaunchSelection>();
	const launchSelection = nativeAuxiliaryDocument === null ? activeProject : nativeLaunchSelection;
	const nativeTitlebarKindValue = useMemo(nativeTitlebarKind, []);
	// macOS hides the traffic lights in full screen, so the band they need goes.
	const [isWindowFullScreen, setIsWindowFullScreen] = useState(false);
	useEffect(
		() =>
			nativeTitlebarKindValue === 'mac'
				? subscribeWindowFullScreenState(setIsWindowFullScreen)
				: undefined,
		[nativeTitlebarKindValue],
	);
	const nativeTitlebar =
		nativeTitlebarKindValue === 'mac' && isWindowFullScreen
			? undefined
			: nativeTitlebarKindValue;
	const requestedView = useMemo(() => {
		// Canonical route presentations use the query form.  Retain fragment
		// compatibility for documents opened by older Desktop versions rather
		// than rendering those child windows as the unscoped default workspace.
		const query = new URLSearchParams(window.location.search);
		return (
			query.get('view') ??
			new URLSearchParams(window.location.hash.slice(1)).get('view')
		);
	}, []);
	const sharedRoute = useMemo(
		() => sharedRouteForView(requestedView),
		[requestedView],
	);
	const responsiveCapabilities = useMemo(() => {
		if (hostContext === undefined) return undefined;
		return Object.freeze({
			clipboard: hostContext.capabilities.clipboardWrite !== undefined,
			filePicker: hostContext.capabilities.filePicker !== undefined,
			nativeWindows: hostContext.capabilities.nativeWindows !== undefined,
			notifications: hostContext.capabilities.notifications !== undefined,
			osIntegration: hostContext.capabilities.osIntegration !== undefined,
			updater: hostContext.capabilities.updater !== undefined,
		});
	}, [hostContext]);
	// Settings and the performance log are windows: one of each kind, open
	// side by side over a workspace that stays usable (rule 56). Edit Tab is a
	// dialog: one at a time, above them.
	const [managementWindows, setManagementWindows] = useState<
		readonly OpenManagementWindow[]
	>([]);
	const [editRoute, setEditRoute] = useState<EditTabRouteRequest | null>(null);
	const [editRouteGeneration, setEditRouteGeneration] = useState(0);
	const [aboutOpen, setAboutOpen] = useState(false);
	const pendingEditRef = useRef<{
		request: Extract<AuxiliaryRouteRequest, { kind: 'edit-tab' }>;
		resolve: (result: SharedEditTabResult | null) => void;
	} | null>(null);
	const auxiliaryFocusReturnRef = useRef<HTMLElement | null>(null);
	// Settings, Macros, Recordings, Shell profiles, and Extensions each belong
	// to one server. They select a connection — defaulting to the active tab's
	// — and show only that server's state; they never merge two servers' rows.
	const selectedServer = useSelectedServerConnection(nativeLaunchSelection?.serverId);
	// Settings' places rail lists every attached connection, ready or not. A
	// tile chosen while its connection cannot answer stays chosen and shows
	// that connection's state; nothing is asked of it (ADR-0115).
	const {
		activeServerId: workingServerId,
		connections: attachedConnections,
		profiles: connectionProfiles,
	} = useConnections();
	const [settingsServerPlaceId, setSettingsServerPlaceId] = useState<string>();
	const settingsPlaceConnection = attachedConnections.find(
		(connection) => connection.profileId === settingsServerPlaceId,
	);
	// The server Settings last showed, and one it stays on because it dropped.
	const shownSettingsProfileId = useRef<string | undefined>(undefined);
	const heldSettingsProfileId = useRef<string | undefined>(undefined);
	const lastShownSettingsConnection = attachedConnections.find(
		(connection) => connection.profileId === shownSettingsProfileId.current,
	);
	if (
		lastShownSettingsConnection !== undefined &&
		lastShownSettingsConnection.context === undefined
	)
		heldSettingsProfileId.current = lastShownSettingsConnection.profileId;
	// Settings opens on the active tab's server, even one out of reach. Once
	// open it moves only as the selection or the rail does.
	const openingSettingsConnection =
		shownSettingsProfileId.current === undefined && workingServerId !== undefined
			? attachedConnections.find(
					(connection) => connection.serverId === workingServerId,
				)
			: undefined;
	const shownSettingsConnection = resolveSettingsConnection(
		attachedConnections,
		settingsServerPlaceId,
		heldSettingsProfileId.current,
		openingSettingsConnection ?? selectedServer.connection,
	);
	// Closed, Settings has no server to stay on. In a window of its own it is
	// asked for by the window's address.
	const isSettingsOpen =
		managementWindows.some((open) => open.route.kind === 'settings') ||
		nativeAuxiliaryDocument?.kind === 'settings' ||
		sharedRoute === 'settings' ||
		sharedRoute === 'macros' ||
		requestedView === 'connections';
	shownSettingsProfileId.current = isSettingsOpen
		? shownSettingsConnection?.profileId
		: undefined;
	if (!isSettingsOpen || settingsServerPlaceId !== undefined)
		heldSettingsProfileId.current = undefined;
	// The rail's choice, or the server Settings stayed on through a drop, is the
	// selector's choice whenever that connection can answer, even after the
	// active tab moves to another server.
	const pinnedSettingsConnection =
		settingsPlaceConnection ??
		(heldSettingsProfileId.current === undefined ? undefined : shownSettingsConnection);
	useEffect(() => {
		const serverId = pinnedSettingsConnection?.serverId;
		if (
			pinnedSettingsConnection?.context !== undefined &&
			serverId !== undefined &&
			selectedServer.connection?.serverId !== serverId
		)
			selectedServer.select(serverId);
	}, [selectedServer, pinnedSettingsConnection]);
	// Mounted again over unsaved library edits, Settings comes back on their
	// server to show them.
	useEffect(() => {
		const unsaved = attachedConnections.find((connection) =>
			hasUnsavedLibraries(connection.serverId ?? connection.profileId),
		);
		if (unsaved === undefined) return;
		setSettingsServerPlaceId(unsaved.profileId);
		setManagementWindows((current) =>
			current.some((open) => open.route.kind === 'settings')
				? current
				: [...current, { route: { kind: 'settings' }, front: 0 }],
		);
		// Only the mount asks: an edit made later is already on show.
	}, []);
	const isDesktopHost = hostContext?.hostKind === 'desktop';
	const settingsPlaces = useMemo((): SettingsPlacesProps => {
		const activeConnection = attachedConnections.find(
			(connection) => connection.serverId === workingServerId,
		);
		const selectedProfileId = shownSettingsConnection?.profileId;
		return {
			deviceKind: deviceHostKind(
				isDesktopHost,
				typeof navigator === 'undefined' ? '' : navigator.platform,
			),
			desktop: isDesktopHost,
			deviceSubtitle: isDesktopHost ? 'Terminay Desktop' : 'This browser',
			servers: attachedConnections.map((connection) => {
				const local = isLocalConnection(connection, connectionProfiles);
				const state =
					connection.phase === 'ready'
						? undefined
						: connection.phase === 'incompatible'
							? 'incompatible'
							: connection.phase === 'unreachable'
								? 'unreachable'
								: 'reconnecting';
				return {
					id: connection.profileId,
					name: connection.label,
					identity: connection.serverId ?? connection.profileId,
					online: connection.phase === 'ready',
					subtitle: local
						? 'Built into Terminay Desktop'
						: (connection.serverId ?? connection.origin ?? 'Server'),
					...(connection.context === undefined && state !== undefined
						? { unavailable: state }
						: {}),
				};
			}),
			...(selectedProfileId === undefined ? {} : { selectedServerId: selectedProfileId }),
			...(activeConnection === undefined
				? {}
				: { activeServerId: activeConnection.profileId }),
			onSelectServer: (profileId: string) => {
				setSettingsServerPlaceId(profileId);
				const connection = attachedConnections.find(
					(candidate) => candidate.profileId === profileId,
				);
				if (connection?.context !== undefined && connection.serverId !== undefined)
					selectedServer.select(connection.serverId);
			},
		};
	}, [
		attachedConnections,
		connectionProfiles,
		isDesktopHost,
		selectedServer,
		shownSettingsConnection,
		workingServerId,
	]);
	const renderSettingsServerUpdates = (controls: { openDeviceUpdates: () => void }) => {
		const connection = shownSettingsConnection;
		if (connection === undefined) return null;
		return (
			<SettingsServerUpdates
				key={connection.profileId}
				connection={connection}
				isLocal={isLocalConnection(connection, connectionProfiles)}
				onOpenDeviceUpdates={controls.openDeviceUpdates}
			/>
		);
	};
	// Settings › Bots: the selected server's container engine, when it serves bots.
	const settingsBotsConnection = shownSettingsConnection;
	const settingsBotsContext =
		settingsBotsConnection?.context ??
		(settingsBotsConnection?.role === 'primary' ? terminalClientContext : undefined);
	// Unknown until the server has said what it offers: the page waits rather
	// than leaving, so a request for it is not lost.
	const settingsBotsKnown = settingsBotsContext?.serverCapabilities !== undefined;
	const settingsBotsClient = supportsBots(settingsBotsContext?.serverCapabilities)
		? settingsBotsContext?.applicationClient
		: undefined;
	const settingsBotsServerId =
		settingsBotsConnection?.serverId ?? settingsBotsContext?.serverId;
	const settingsBotsServer = useMemo(
		() =>
			settingsBotsClient === undefined || settingsBotsServerId === undefined
				? undefined
				: {
						serverId: settingsBotsServerId,
						transport: new TerminayClientFacade(settingsBotsClient),
					},
		[settingsBotsClient, settingsBotsServerId],
	);
	const renderSettingsServerBots =
		settingsBotsConnection === undefined ||
		(settingsBotsKnown && settingsBotsServer === undefined)
			? undefined
			: () => (
					<BotEngineSettings
						key={settingsBotsServer?.serverId ?? 'waiting'}
						server={settingsBotsServer}
					/>
				);
	// Settings › Diagnostics waits the same way for a server still to say.
	const settingsServerDiagnostics =
		settingsBotsConnection !== undefined &&
		(!settingsBotsKnown ||
			settingsBotsContext?.serverCapabilities?.includes(
				FEATURE_CAPABILITIES.serverDiagnostics,
			) === true);
	const applicationClient =
		selectedServer.connection?.context?.applicationClient ??
		terminalClientContext.applicationClient;
	// Settings asks the server it shows and no other. While that server has no
	// connection, what Settings asks is refused rather than sent elsewhere.
	const settingsApplicationClient =
		shownSettingsConnection !== undefined &&
		shownSettingsConnection.context === undefined
			? OUT_OF_REACH_CLIENT
			: (shownSettingsConnection?.context?.applicationClient ??
				applicationClient);
	// Macros and workflows act on the server Settings shows and no other: its id
	// and its own connection, or none while it is out of reach.
	const libraryServerId =
		shownSettingsConnection?.serverId ??
		shownSettingsConnection?.profileId ??
		terminalClientContext.serverId;
	const libraryClient =
		shownSettingsConnection === undefined
			? terminalClientContext.applicationClient
			: settingsBotsContext?.applicationClient;
	const settingsLibrary = useMemo(
		() => ({
			serverId: libraryServerId,
			...(libraryClient === undefined ? {} : { applicationClient: libraryClient }),
		}),
		[libraryClient, libraryServerId],
	);
	const macroSettingsClient = useMemo(
		() =>
			libraryClient === undefined
				? undefined
				: createBrowserMacroSettingsClient(libraryClient),
		[libraryClient],
	);
	const recordingsClient = useMemo(() => {
		if (applicationClient === undefined) {
			throw new Error(
				'Connected browser workspace requires its canonical application client',
			);
		}
		return new RecordingsClient(new TerminayClientFacade(applicationClient));
	}, [applicationClient]);
	const aiMetadataClient = useMemo(() => {
		if (settingsApplicationClient === undefined) {
			throw new Error(
				'Connected browser workspace requires its canonical application client',
			);
		}
		const client = new TerminayAiClient(
			new TerminayClientFacade(settingsApplicationClient),
		);
		return Object.freeze({
			async listModels(provider: 'codex' | 'claudeCode') {
				return client.listModels(
					provider === 'claudeCode' ? 'claude-code' : provider,
				);
			},
		});
	}, [settingsApplicationClient]);
	const serverSettingsClient = useMemo(() => {
		if (applicationClient === undefined) {
			throw new Error(
				'Connected browser workspace requires its canonical application client',
			);
		}
		return createServerTerminalSettingsClient(
			new SettingsClient(new TerminayClientFacade(applicationClient)),
		);
	}, [applicationClient]);
	const settingsWindowClient = useMemo(
		() =>
			settingsApplicationClient === applicationClient ||
			settingsApplicationClient === undefined
				? serverSettingsClient
				: createServerTerminalSettingsClient(
						new SettingsClient(
							new TerminayClientFacade(settingsApplicationClient),
						),
						{ serverAway: settingsApplicationClient === OUT_OF_REACH_CLIENT },
					),
		[applicationClient, serverSettingsClient, settingsApplicationClient],
	);
	const sharedTerminalPanelClient = useMemo(
		() => new TerminayTerminalPanelClient(terminalClientContext.client),
		[terminalClientContext.client],
	);
	const shellProfilesClient = useMemo(() => {
		if (settingsApplicationClient === undefined)
			throw new Error(
				'Connected browser workspace requires its canonical application client',
			);
		return new ShellProfilesClient(new TerminayClientFacade(settingsApplicationClient));
	}, [settingsApplicationClient]);
	const settingsTerminalContext = shownSettingsConnection === undefined
		? terminalClientContext
		: shownSettingsConnection.context;
	const settingsWorkspace = settingsTerminalContext?.workspaceSnapshotStore;
	const launchProject = useWorkspaceSelection(
		settingsWorkspace,
		(snapshot) => settingsShellLaunchProject(snapshot, launchSelection),
	);
	const discoveredShellLaunch: ShellProfilesSettingsProps['discoveredShellLaunch'] =
		launchProject === undefined
			? { unavailable: 'Open a project on this server, then reopen Shell settings to use a shell once.' }
			: launchProject.start !== undefined
				? { unavailable: 'Finish starting the project to use a shell once.' }
				: {
					launch: async (profileId) => {
						const snapshot = settingsWorkspace?.snapshot ?? null;
						const project = settingsShellLaunchProject(snapshot, launchSelection);
						if (project === undefined || project.start !== undefined || !settingsTerminalContext)
							throw new Error('Open a started project on this server and reopen Shell settings.');
						const panel = project.activePanelId === undefined
							? undefined
							: snapshot?.panels[project.activePanelId];
						await settingsTerminalContext.client.create({
							projectId: project.id,
							profileId,
							...(panel?.projectId === project.id
								? { activePanelId: panel.id, folderId: panel.folderId }
								: {}),
						});
					},
				};
	const remoteAccessClients = useMemo(
		() =>
			settingsApplicationClient === undefined
				? undefined
				: createServerRemoteAccessClients(settingsApplicationClient),
		[settingsApplicationClient],
	);
	const remoteAccessStatusClient =
		remoteAccessClients?.status ?? createUnavailableRemoteAccessClient();
	// Settings may hold pending macro edits; it is asked before anything
	// replaces or closes it.
	const settingsLeaveGuard = useMemo(createSettingsLeaveGuardRegistry, []);
	const handleAuxiliaryRouteRequest = useCallback<AuxiliaryRouteRequestHandler>(
		async (request) => {
			if (request.kind !== 'edit-tab') {
				// Asked for again, the open window takes the request and comes
				// forward; nothing else closes for it.
				setManagementWindows((current) =>
					current.some((open) => open.route.kind === request.kind)
						? current.map((open) =>
								open.route.kind === request.kind
									? { route: request, front: open.front + 1 }
									: open,
							)
						: [...current, { route: request, front: 0 }],
				);
				return undefined;
			}
			pendingEditRef.current?.resolve(null);
			pendingEditRef.current = null;
			setEditTabAwaitingInput(false);
			auxiliaryFocusReturnRef.current =
				document.activeElement instanceof HTMLElement
					? document.activeElement
					: null;
			setEditRoute(request);
			// A replacement editor needs its own draft and saving state.
			setEditRouteGeneration((generation) => generation + 1);
			return new Promise((resolve) => {
				pendingEditRef.current = { request, resolve };
				setEditTabAwaitingInput(true);
			});
		},
		[],
	);
	const auxiliaryRoutes = useMemo(
		() =>
			createAuxiliaryRouteController({
				onRequest: async (request) => {
					const route = nativeAuxiliaryRoute(request, activeProject);
					if (
						hasNativeWindowControls &&
						route !== null &&
						hostContext !== undefined &&
						window.terminayHost !== undefined
					) {
						await window.terminayHost.requestAction({
							bridgeVersion: hostContext.hostBridgeVersion,
							profileId: hostContext.profileId,
							schemaVersion: hostContext.schemaVersion,
							serverId: hostContext.serverId,
							sourceId: hostContext.sourceId,
							userGesture: true,
							windowId: hostContext.windowId,
							action: {
								disposition: 'native-window',
								logicalViewId: request.kind,
								route,
								type: 'route.present',
							},
						});
						return undefined;
					}
					return handleAuxiliaryRouteRequest(request);
				},
			}),
		[activeProject, handleAuxiliaryRouteRequest, hasNativeWindowControls, hostContext],
	);
	const exposurePanel = useMemo(
		() =>
			remoteAccessClients === undefined ? undefined : (
				<RemoteExposurePanel
					openSettings={auxiliaryRoutes.openSettings}
					statusClient={remoteAccessClients.status}
				/>
			),
		[auxiliaryRoutes.openSettings, remoteAccessClients],
	);
	const renderRemoteAccess = useCallback(
		(settings: ConnectionsSettingsPresentation) => (
			<RemoteAccessCategory
				{...connectionRoute}
				{...(exposurePanel === undefined ? {} : { exposurePanel })}
				settings={settings}
			/>
		),
		[connectionRoute, exposurePanel],
	);
	const restoreAuxiliaryFocus = useCallback(() => {
		const target = auxiliaryFocusReturnRef.current;
		auxiliaryFocusReturnRef.current = null;
		window.requestAnimationFrame(() => {
			if (target?.isConnected && !isEditTabAwaitingInput()) target.focus();
		});
	}, []);
	useEffect(() => () => setEditTabAwaitingInput(false), []);
	const requestBrowserAuxiliaryRoute = useCallback(
		(route: BrowserAuxiliaryRoute) => {
			switch (route) {
				case 'settings':
					void auxiliaryRoutes.openSettings();
					break;
				case 'about':
					setAboutOpen(true);
					break;
			}
		},
		[auxiliaryRoutes],
	);
	const cancelAuxiliaryRoute = useCallback(() => {
		pendingEditRef.current?.resolve(null);
		pendingEditRef.current = null;
		setEditTabAwaitingInput(false);
		setEditRoute(null);
		restoreAuxiliaryFocus();
	}, [restoreAuxiliaryFocus]);
	// The frame returns focus to where it came from when the window had it.
	const closeManagementWindow = useCallback(
		async (kind: ManagementRouteRequest['kind']) => {
			if (kind === 'settings' && !(await settingsLeaveGuard.confirm())) return;
			setManagementWindows((current) =>
				current.filter((open) => open.route.kind !== kind),
			);
		},
		[settingsLeaveGuard],
	);
	const submitEditTabRoute = useCallback(
		async (result: SharedEditTabResult) => {
			const pending = pendingEditRef.current;
			if (pending === null) return;
			pending.resolve(result);
			const editState = pending.request.state;
			await settleEditTabSubmission(
				async () => {
					if (editState.kind !== 'project' || !('defaultShellProfileId' in result))
						return;
					await terminalClientContext.workspaceSnapshotStore?.waitForSnapshot(
						(snapshot) =>
							isProjectEditCommitted(
								snapshot.projects[editState.projectId],
								result,
							),
						{ timeoutMs: 5_000 },
					);
				},
				() => pendingEditRef.current === pending,
				cancelAuxiliaryRoute,
			);
		},
		[cancelAuxiliaryRoute, terminalClientContext.workspaceSnapshotStore],
	);
	const auxiliaryContent = (route: AuxiliaryRouteRequest) =>
		route.kind === 'edit-tab' ? (
			<SharedEditTabRouteBody
				state={route.state}
				onCancel={cancelAuxiliaryRoute}
				onSubmit={submitEditTabRoute}
			/>
		) : (
			<TerminalSettingsClientProvider client={settingsWindowClient}>
				{route.kind === 'settings' ? (
					<SettingsWindow
						applicationClient={settingsApplicationClient}
						aiTabMetadataClient={aiMetadataClient}
						initialSectionId={route.sectionId}
						initialItemId={route.itemId}
						places={settingsPlaces}
						renderServerUpdates={renderSettingsServerUpdates}
						{...(renderSettingsServerBots === undefined
							? {}
							: { renderServerBots: renderSettingsServerBots })}
						serverDiagnostics={settingsServerDiagnostics}
						macroSettingsClient={macroSettingsClient}
						library={settingsLibrary}
						renderRemoteAccess={renderRemoteAccess}
						remoteAccessStatusClient={remoteAccessStatusClient}
						settingsClient={settingsWindowClient}
						shellProfilesClient={shellProfilesClient}
						discoveredShellLaunch={discoveredShellLaunch}
						serverIdentity={
							shownSettingsConnection?.label ??
							terminalClientContext.connectionLabel ??
							terminalClientContext.serverId
						}
					/>
				) : (
					<PerformanceLogWindow serverClient={terminalClientContext.applicationClient} />
				)}
			</TerminalSettingsClientProvider>
		);
	const sharedProjectId = useMemo(() => {
		const snapshot = terminalClientContext.workspaceSnapshotStore?.snapshot;
		if (snapshot === null || snapshot === undefined) return undefined;
		const viewId = snapshot.viewOrder[0];
		const view = viewId === undefined ? undefined : snapshot.views[viewId];
		return view?.projectIds[0];
	}, [terminalClientContext.workspaceSnapshotStore?.snapshot]);
	const sharedRouteContent = (() => {
		switch (requestedView) {
			case 'connections':
				return auxiliaryContent({ kind: 'settings', sectionId: 'servers' });
			case 'git':
				return (
					<SharedGitRouteBody
						capabilityAvailable={
							terminalClientContext.serverCapabilities?.includes(
								FEATURE_CAPABILITIES.git,
							) === true
						}
						gitClient={terminalClientContext.gitClient}
						projectId={sharedProjectId}
					/>
				);
			case 'agents':
				return (
					<SharedAgentRouteBody
						client={terminalClientContext.agentStatusClient}
					/>
				);
			case 'folder':
				return (
					<SharedFolderRouteBody
						client={terminalClientContext.fileViewerClient}
						projectId={sharedProjectId}
					/>
				);
			case 'terminal':
				return (
					<SharedTerminalRouteBody
						clientId={terminalClientContext.clientId}
						panelClient={sharedTerminalPanelClient}
						projectId={sharedProjectId}
						serverId={terminalClientContext.serverId}
						terminalClient={terminalClientContext.client}
					/>
				);
			case 'settings':
				return auxiliaryContent({ kind: 'settings' });
			case 'macros':
				return auxiliaryContent({ kind: 'settings', sectionId: 'macros' });
			case 'recordings':
				return <RecordingsWindow client={recordingsClient} />;
			case 'performance-log':
				return auxiliaryContent({ kind: 'performance-log' });
			case 'edit-tab':
				return <main role="status">Select a terminal tab to edit.</main>;
			default:
				return (
					<ConnectedRendererWorkspace
						onActiveProjectChange={setActiveProject}
						host={Object.freeze({
							auxiliaryRoutes,
							onDisconnect: onBack,
							// The connection menu manages saved servers: This
							// device › Servers, not a server's exposure.
							onOpenConnectionManager: () => {
								void auxiliaryRoutes.openSettings('servers');
							},
							onSwitchConnections:
								hostContext === undefined && canLeaveManagerSession()
									? onBack
									: undefined,
							presentation: Object.freeze({
								nativeMenus: hasNativeMenus,
								nativeWindowControls: hasNativeWindowControls,
								// A Windows Desktop window draws its own title bar, so it has
								// no menu row; its menu opens from a title-bar button instead.
								...(hasNativeMenus && nativeTitlebarKindValue === 'overlay'
									? { openApplicationMenu }
									: {}),
								...(hasNativeMenus
									? {}
									: {
											renderCompactApplicationMenu: ({
												onCommand,
											}: Readonly<{ onCommand: () => void }>) => (
												<ConnectedBrowserMenuBar
													onBack={onBack}
													onCommand={onCommand}
													onOpenAuxiliaryRoute={requestBrowserAuxiliaryRoute}
													variant="sheet"
												/>
											),
										}),
							}),
							subscribeAppCommands,
						})}
						terminalClientContext={terminalClientContext}
					/>
				);
		}
	})();

	if (nativeAuxiliaryDocument !== null) {
		return (
			<main
				className="connected-web-native-auxiliary"
				data-connected-native-auxiliary-route={nativeAuxiliaryDocument.kind}
				{...(nativeTitlebar === undefined
					? {}
					: { 'data-native-titlebar': nativeTitlebar })}
			>
				<SettingsLeaveGuardProvider value={settingsLeaveGuard}>
					{auxiliaryContent(nativeAuxiliaryDocument)}
				</SettingsLeaveGuardProvider>
			</main>
		);
	}

	const workspaceContent = (
		<ResponsiveWorkspaceEntry
			route={sharedRoute}
			capabilities={responsiveCapabilities}
		>
			{sharedRouteContent}
		</ResponsiveWorkspaceEntry>
	);

	return (
		<SettingsLeaveGuardProvider value={settingsLeaveGuard}>
		<div className="connected-web-renderer-workspace">
			<TerminalSettingsClientProvider client={serverSettingsClient}>
				
					{hasNativeMenus ? null : (
						<ConnectedBrowserMenuBar
							onBack={onBack}
							onOpenAuxiliaryRoute={requestBrowserAuxiliaryRoute}
						/>
					)}
					{workspaceContent}
				
			</TerminalSettingsClientProvider>
			{managementWindows.map(({ route, front }) => (
				<ConnectedBrowserAuxiliaryWindow
					key={route.kind}
					front={front}
					route={route}
					onClose={() => void closeManagementWindow(route.kind)}
				>
					{auxiliaryContent(route)}
				</ConnectedBrowserAuxiliaryWindow>
			))}
			{editRoute === null ? null : (
				<ConnectedBrowserAuxiliaryWindow
					key={`edit-tab:${editRouteGeneration}`}
					route={editRoute}
					onClose={cancelAuxiliaryRoute}
				>
					{auxiliaryContent(editRoute)}
				</ConnectedBrowserAuxiliaryWindow>
			)}
			{aboutOpen ? (
				<ConnectedBrowserAboutWindow onClose={() => setAboutOpen(false)} />
			) : null}
		</div>
		</SettingsLeaveGuardProvider>
	);
}

function ConnectedBrowserMenuBar({
	onBack,
	onCommand,
	onOpenAuxiliaryRoute,
	variant = 'bar',
}: Readonly<{
	onBack: () => void;
	/** Runs once a command is chosen, before the command itself. */
	onCommand?: () => void;
	onOpenAuxiliaryRoute: (route: BrowserAuxiliaryRoute) => void;
	/**
	 * `sheet` is the same menu bar inside the compact switcher, in a row that
	 * scrolls sideways. Either way each open menu is the shared popup joined
	 * to its button, drawn in the overlay layer where no row can clip it.
	 */
	variant?: 'bar' | 'sheet';
}>) {
	const [openMenu, setOpenMenu] = useState<BrowserMenuId | null>(null);
	const menuButtonRefs = useRef(new Map<BrowserMenuId, HTMLButtonElement>());
	// The bar itself stays reachable under the open menu's scrim, so sliding
	// across it still switches menus.
	const menubarRef = useRef<HTMLDivElement | null>(null);
	const openButtonRef = useRef<HTMLButtonElement | null>(null);
	openButtonRef.current =
		openMenu === null ? null : (menuButtonRefs.current.get(openMenu) ?? null);
	const itemRefs = useRef(new Map<string, HTMLButtonElement>());
	const isMac = useMemo(() => navigator.userAgent.includes('Mac'), []);
	const [touchTextSelection, setTouchTextSelection] = useState(
		isTouchTextSelectionEnabled,
	);
	useEffect(
		() => subscribeTouchTextSelectionEnabled(setTouchTextSelection),
		[],
	);
	const [statusBarVisible, setStatusBarVisible] = useState(
		currentStatusBarVisibility,
	);
	useEffect(() => subscribeStatusBarVisibility(setStatusBarVisible), []);

	const {
		settings: { keyboardShortcuts },
	} = useTerminalSettings();

	const dispatchCommand = useCallback((command: AppCommand) => {
		window.dispatchEvent(
			new CustomEvent('terminay-app-command', { detail: { command } }),
		);
	}, []);

	const menuItems = useMemo<
		Readonly<Record<BrowserMenuId, readonly BrowserMenuItem[]>>
	>(
		() => ({
			edit: [
				{
					id: 'undo',
					accelerator: 'CmdOrCtrl+Z',
					label: 'Undo',
					onSelect: () => document.execCommand('undo'),
				},
				{
					id: 'redo',
					// Preserve the Edit menu's existing modifier order on macOS.
					accelerator: isMac ? 'Shift+CmdOrCtrl+Z' : 'CmdOrCtrl+Shift+Z',
					label: 'Redo',
					onSelect: () => document.execCommand('redo'),
				},
				{
					id: 'cut',
					accelerator: 'CmdOrCtrl+X',
					label: 'Cut',
					onSelect: () => document.execCommand('cut'),
				},
				{
					id: 'copy',
					accelerator: 'CmdOrCtrl+C',
					label: 'Copy',
					onSelect: () => document.execCommand('copy'),
				},
				{
					id: 'paste',
					accelerator: 'CmdOrCtrl+V',
					label: 'Paste',
					onSelect: () => document.execCommand('paste'),
				},
				{
					id: 'select-all',
					accelerator: 'CmdOrCtrl+A',
					label: 'Select all',
					onSelect: () => document.execCommand('selectAll'),
				},
				{
					id: 'touch-text-selection',
					label: 'Enable text selection',
					startsGroup: true,
					checked: touchTextSelection,
					onSelect: () => setTouchTextSelectionEnabled(!touchTextSelection),
				},
			],
			terminay: [
				{
					id: 'new-terminal',
					label: 'New terminal tab',
					command: 'new-terminal',
				},
				{
					id: 'new-project',
					label: 'New project',
					command: 'new-project',
				},
				{
					id: 'settings',
					label: 'Settings',
					startsGroup: true,
					onSelect: () => onOpenAuxiliaryRoute('settings'),
				},
				// Only a session that can go back to the connection manager has
				// somewhere to disconnect to.
				...(canLeaveManagerSession()
					? [{ id: 'disconnect', label: 'Disconnect', startsGroup: true, onSelect: onBack }]
					: []),
			],
			help: [
				{
					id: 'documentation',
					label: 'Documentation',
					onSelect: () =>
						window.open('https://github.com', '_blank', 'noopener,noreferrer'),
				},
				{
					id: 'about',
					label: 'About Terminay',
					onSelect: () => onOpenAuxiliaryRoute('about'),
				},
			],
			view: [
				{
					id: 'show-dashboard',
					label: 'Show tabs',
					command: 'show-dashboard',
				},
				{
					id: 'toggle-status-bar',
					label: 'Show status bar',
					checked: statusBarVisible,
					command: 'toggle-status-bar',
				},
				{
					id: 'open-command-bar',
					label: 'Open command bar',
					startsGroup: true,
					command: 'open-command-bar',
				},
				{
					id: 'edit-active-tab',
					label: 'Edit active tab…',
					command: 'edit-active-tab',
				},
				{
					id: 'edit-active-project',
					label: 'Edit active project…',
					command: 'edit-active-project',
				},
				{
					id: 'set-project-root',
					startsGroup: true,
					label: 'Set project root to working directory',
					command: 'set-project-root-folder-to-working-directory',
				},
				{
					id: 'toggle-file-explorer',
					label: 'Toggle file explorer sidebar',
					command: 'toggle-file-explorer-sidebar',
				},
			],
		}),
		[
			isMac,
			onBack,
			onOpenAuxiliaryRoute,
			statusBarVisible,
			touchTextSelection,
		],
	);

	const focusMenuButton = useCallback((menuId: BrowserMenuId) => {
		menuButtonRefs.current.get(menuId)?.focus();
	}, []);

	const focusFirstMenuItem = useCallback(
		(menuId: BrowserMenuId) => {
			const first = menuItems[menuId][0];
			if (first) itemRefs.current.get(`${menuId}:${first.id}`)?.focus();
		},
		[menuItems],
	);

	const moveMenuFocus = useCallback(
		(current: BrowserMenuId, delta: number) => {
			const index = menuOrder.indexOf(current);
			const next =
				menuOrder[(index + delta + menuOrder.length) % menuOrder.length];
			setOpenMenu(next);
			focusMenuButton(next);
			return next;
		},
		[focusMenuButton],
	);

	const activateItem = useCallback(
		(menuId: BrowserMenuId, item: BrowserMenuItem) => {
			setOpenMenu(null);
			if (onCommand === undefined) menuButtonRefs.current.get(menuId)?.focus();
			else onCommand();
			if (item.command === undefined) item.onSelect();
			else dispatchCommand(item.command);
		},
		[dispatchCommand, onCommand],
	);

	const onMenuButtonKeyDown = useCallback(
		(event: ReactKeyboardEvent<HTMLButtonElement>, menuId: BrowserMenuId) => {
			switch (event.key) {
				case 'ArrowDown':
				case 'Enter':
				case ' ':
					event.preventDefault();
					setOpenMenu(menuId);
					window.requestAnimationFrame(() => focusFirstMenuItem(menuId));
					break;
				case 'ArrowLeft':
					event.preventDefault();
					moveMenuFocus(menuId, -1);
					break;
				case 'ArrowRight':
					event.preventDefault();
					moveMenuFocus(menuId, 1);
					break;
				case 'Home':
					event.preventDefault();
					focusMenuButton(menuOrder[0]);
					break;
				case 'End':
					event.preventDefault();
					focusMenuButton(menuOrder[menuOrder.length - 1]);
					break;
				case 'Escape':
					setOpenMenu(null);
					break;
				default:
					break;
			}
		},
		[focusFirstMenuItem, focusMenuButton, moveMenuFocus],
	);

	const onMenuItemKeyDown = useCallback(
		(
			event: ReactKeyboardEvent<HTMLButtonElement>,
			menuId: BrowserMenuId,
			itemIndex: number,
		) => {
			const items = menuItems[menuId];
			const focusItem = (index: number) => {
				const next = items[index];
				if (next) itemRefs.current.get(`${menuId}:${next.id}`)?.focus();
			};
			switch (event.key) {
				case 'ArrowDown':
					event.preventDefault();
					focusItem((itemIndex + 1) % items.length);
					break;
				case 'ArrowUp':
					event.preventDefault();
					focusItem((itemIndex - 1 + items.length) % items.length);
					break;
				case 'ArrowLeft':
					event.preventDefault();
					window.requestAnimationFrame(() =>
						focusFirstMenuItem(moveMenuFocus(menuId, -1)),
					);
					break;
				case 'ArrowRight':
					event.preventDefault();
					window.requestAnimationFrame(() =>
						focusFirstMenuItem(moveMenuFocus(menuId, 1)),
					);
					break;
				case 'Home':
					event.preventDefault();
					focusItem(0);
					break;
				case 'End':
					event.preventDefault();
					focusItem(items.length - 1);
					break;
				case 'Escape':
					event.preventDefault();
					setOpenMenu(null);
					menuButtonRefs.current.get(menuId)?.focus();
					break;
				default:
					break;
			}
		},
		[focusFirstMenuItem, menuItems, moveMenuFocus],
	);

	const renderMenuItems = (menuId: BrowserMenuId) =>
		menuItems[menuId].map((item, index) => {
			const accelerator =
				item.command === undefined
					? (item.accelerator ?? '')
					: getCommandShortcut(keyboardShortcuts, item.command);
			return (
				<button
					ref={(node) => {
						const key = `${menuId}:${item.id}`;
						if (node) itemRefs.current.set(key, node);
						else itemRefs.current.delete(key);
					}}
					key={item.id}
					type="button"
					className={`connected-web-menu__item${item.startsGroup === true ? ' connected-web-menu__item--group' : ''}${item.checked === undefined ? '' : ' connected-web-menu__item--checkable'}`}
					role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
					{...(item.checked === undefined ? {} : { 'aria-checked': item.checked })}
					aria-keyshortcuts={formatAriaAccelerator(accelerator, isMac)}
					onClick={() => activateItem(menuId, item)}
					onKeyDown={(event) => onMenuItemKeyDown(event, menuId, index)}
				>
					<BrowserMenuItemContent
						item={item}
						shortcutLabel={formatAccelerator(accelerator, isMac)}
					/>
				</button>
			);
		});

	const renderMenuButton = (menuId: BrowserMenuId) => (
		<button
			ref={(node) => {
				if (node) menuButtonRefs.current.set(menuId, node);
				else menuButtonRefs.current.delete(menuId);
			}}
			type="button"
			className="connected-web-menu__button"
			role="menuitem"
			aria-haspopup="menu"
			aria-expanded={openMenu === menuId}
			onClick={() =>
				setOpenMenu((current) => (current === menuId ? null : menuId))
			}
			onPointerEnter={(event) => {
				// Once a menu is open, sliding a mouse across the bar opens its
				// neighbours, as a desktop menu bar does. A tap also enters, and
				// must leave the click to open the menu it landed on.
				if (event.pointerType !== 'mouse') return;
				setOpenMenu((current) =>
					current === null || current === menuId ? current : menuId,
				);
			}}
			onKeyDown={(event) => onMenuButtonKeyDown(event, menuId)}
		>
			{menuLabels[menuId]}
		</button>
	);

	// The open menu, joined to its button (rule 27); a sheet on a narrow window.
	const popup =
		openMenu === null ? null : (
			// One popup per menu, so moving to the next menu measures its button.
			<Fragment key={openMenu}>
				<Popup
					open
					anchor={openButtonRef}
					through={menubarRef}
					onClose={() => setOpenMenu(null)}
					title={menuLabels[openMenu]}
					focus={() =>
						itemRefs.current.get(`${openMenu}:${menuItems[openMenu][0]?.id}`)
					}
				>
					<div
						className={`connected-web-menu__popup${variant === 'sheet' ? ' connected-web-sheet-menubar__popup' : ''}`}
						role="menu"
						aria-label={menuLabels[openMenu]}
					>
						{renderMenuItems(openMenu)}
					</div>
				</Popup>
			</Fragment>
		);

	if (variant === 'sheet') {
		return (
			<nav className="connected-web-sheet-menubar" aria-label="Application menu">
				<div
					ref={menubarRef}
					className="connected-web-sheet-menubar__menus"
					role="menubar"
				>
					{menuOrder.map((menuId) => (
						<div className="connected-web-menu" key={menuId}>
							{renderMenuButton(menuId)}
						</div>
					))}
				</div>
				{popup}
			</nav>
		);
	}

	return (
		<nav className="connected-web-menubar" aria-label="Application menu">
			<div ref={menubarRef} className="connected-web-menubar__menus" role="menubar">
				{menuOrder.map((menuId) => (
					<div className="connected-web-menu" key={menuId}>
						{renderMenuButton(menuId)}
					</div>
				))}
			</div>
			{popup}
		</nav>
	);
}

/** Default sizes for the resizable management windows. */
const auxiliaryWindowSizes: Readonly<
	Record<Exclude<AuxiliaryRouteRequest['kind'], 'edit-tab'>, WindowSize>
> = Object.freeze({
	settings: { width: 1480, height: 820 },
	'performance-log': { width: 1180, height: 820 },
});

function auxiliaryWindowKind(route: AuxiliaryRouteRequest): InPageWindowKind {
	return route.kind === 'edit-tab'
		? { resizable: false, width: 680 }
		: {
				resizable: true,
				id: route.kind,
				defaultSize: auxiliaryWindowSizes[route.kind],
			};
}

function ConnectedBrowserAuxiliaryWindow({
	children,
	front,
	onClose,
	route,
}: Readonly<{
	children: ReactNode;
	/** Changes when an open window is asked for again. */
	front?: number;
	onClose: () => void;
	route: AuxiliaryRouteRequest;
}>) {
	return (
		<InPageWindow
			front={front}
			kind={auxiliaryWindowKind(route)}
			name={route.kind}
			title={getAuxiliaryRouteTitle(route)}
			// Settings and the Performance log draw their own page header, so on a
			// phone it is the one header, with the way back to the workspace.
			{...(route.kind === 'edit-tab' ? {} : { pageHeader: { back: 'Workspace' } })}
			onClose={onClose}
		>
			{children}
		</InPageWindow>
	);
}

/** The Desktop About document, framed. The frame runs no script and may only
 * open its links in a new tab; it can never navigate this page. */
function ConnectedBrowserAboutWindow({
	onClose,
}: Readonly<{ onClose: () => void }>) {
	const appearance = useResolvedAppearance();
	const aboutDocument = useMemo(
		() =>
			aboutWindowDocumentHtml({
				version:
					typeof __TERMINAY_VERSION__ === 'string'
						? __TERMINAY_VERSION__
						: 'unknown',
				links: 'new-tab',
				appearance,
			}),
		[appearance],
	);

	return (
		<InPageWindow
			kind={{ resizable: false, width: 440 }}
			name="about"
			title="About Terminay"
			onClose={onClose}
		>
			<iframe
				className="connected-web-about-frame"
				sandbox="allow-popups allow-popups-to-escape-sandbox"
				srcDoc={aboutDocument}
				title="About Terminay"
			/>
		</InPageWindow>
	);
}

function getAuxiliaryRouteTitle(route: AuxiliaryRouteRequest): string {
	switch (route.kind) {
		case 'settings':
			return 'Settings';
		case 'performance-log':
			return 'Performance log';
		case 'edit-tab':
			return route.state.kind === 'project'
				? 'Edit project tab'
				: 'Edit terminal tab';
	}
}

function createUnavailableRemoteAccessClient(): RemoteAccessStatusClient {
	const status: RemoteAccessStatus = {
		activeConnectionCount: 0,
		pendingApprovals: [],
		joinedDevices: [],
		pendingWebRtcConnectionCount: 0,
		auditEvents: [],
		connections: [],
		configurationIssue: 'Remote access is managed by Terminay Desktop.',
		configurationPath: '',
		errorMessage: 'Remote access is unavailable in the browser host.',
		isRunning: false,
		pairedDeviceCount: 0,
		pairedDevices: [],
		webRtcPairingExpiresAt: null,
		webRtcPairingQrCodeDataUrl: null,
		webRtcPairingUrl: null,
		webRtcRoomId: null,
		webRtcStatus: 'not-configured',
		webRtcStatusMessage: 'Remote access is unavailable in the browser host.',
	};
	const getStatus = async () => status;
	return Object.freeze({
		approveDevice: getStatus,
		closeConnection: getStatus,
		createPairingLink: getStatus,
		denyDevice: getStatus,
		keepDevice: getStatus,
		getStatus,
		resetIdentity: getStatus,
		revokeDevice: getStatus,
		subscribe: () => () => undefined,
		toggleServer: getStatus,
	});
}

function BrowserMenuItemContent({
	item,
	shortcutLabel,
}: Readonly<{ item: BrowserMenuItem; shortcutLabel: string }>) {
	return (
		<>
			{item.checked === undefined ? null : (
				<span className="connected-web-menu__check" aria-hidden="true">
					{item.checked ? '✓' : ''}
				</span>
			)}
			<span className="connected-web-menu__label">{item.label}</span>
			{shortcutLabel === '' ? null : (
				// The keystroke is announced through aria-keyshortcuts, so the
				// visible hint stays out of the item's accessible name.
				<span className="connected-web-menu__shortcut" aria-hidden="true">
					{shortcutLabel}
				</span>
			)}
		</>
	);
}
