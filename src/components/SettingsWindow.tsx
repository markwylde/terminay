import { useResolvedAppearance } from '../shared/appearance';
import { DictationCredentialControl, TranscriptionEndpointControl } from './settings/DictationCredentialControl';
import { StatusBarItemsSetting } from './settings/StatusBarItemsSetting';
import type {
	ShellProfilesClient,
	TerminayClient,
} from '@terminay/client-core';
import {
	ConnectedServersClient,
	TerminayAiClient,
	TerminayClientFacade,
} from '@terminay/client-core';
import { FitAddon } from '@xterm/addon-fit';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal } from '@xterm/xterm';
import {
	Actions,
	DialogActions,
	Banner,
	Button,
	CardPart,
	Choice,
	EmptyState,
	Field,
	Form,
	MenuButton,
	type Option,
	Placeholder,
	Row,
	Section,
	Status,
	SwitchRow,
	useConfirm,
} from '@terminay/design-system';
import type { ReactNode } from 'react';
import { getCategoryIcon } from './settings/categoryIcons';
import {
	useCallback,
	useEffect,
	useId,
	useMemo,
	useRef,
	useState,
} from 'react';
import {
	type TerminalSettingsClient,
	useTerminalSettings,
} from '../hooks/useTerminalSettings';
import { useIsDesktopHost } from '../host/useIsDesktopHost';
import {
	appCommandMetadata,
	acceleratorFromKeyboardEvent,
	defaultKeyboardShortcuts,
	getCommandShortcutLabel,
	normalizeAccelerator,
} from '../keyboardShortcuts';
import { type AiTabMetadataClient } from '../services/ai/aiTabMetadataClient';
import type { RemoteAccessStatusClient } from '../services/remoteAccessStatusClient';
import { SettingsMutationCoordinator } from '../settingsMutationCoordinator';
import type { MacroSettingsClient } from '../hooks/useMacroSettings';
import {
	type ConnectionsSettingsPresentation,
	REMOTE_ACCESS_EXPOSURE_ID,
} from '../shared/SharedConnectionsRouteBody';
import { useConnections } from '../shared/connections/ConnectionsContext';
import { InPageWindow } from '../shared/inPageWindow/InPageWindow';
import { useSettingsLeaveGuard } from '../shared/settingsLeaveGuard';
import {
	type SettingsCategoryParts,
	type SettingsNarrowStage,
	SharedSettingsRouteBody,
} from '../shared/SharedSettingsRouteBody';
import { useMacroEditor } from './macros/useMacroEditor';
import { ImportExportCategory } from './settings/ImportExportCategory';
import { MacrosCategory } from './settings/MacrosCategory';
import { ConnectionMetricsSettings } from './settings/ConnectionMetricsSettings';
import { WorkflowsCategory } from './settings/WorkflowsCategory';
import { useWorkflowEditor } from './workflows/useWorkflowEditor';
import { useWorkflowSettingsClient } from './workflows/useWorkflowSettingsClient';
import { templateSearchText } from './workflows/workflowLibraryModel';
import {
	accessAfterFailure,
	accessAfterListing,
	canAskForMicrophone,
	type MicrophoneAccess,
	microphoneOffReason,
} from './settings/microphoneAccess';
import { groupSettingsCategories } from './settings/settingsCategoryGroups';
import {
	categoryAfterPlaceChange,
	categoryBelongsToPlace,
	DEVICE_PLACE_ID,
	type DeviceHostKind,
	devicePlaceName,
	type PlacedSection,
	placeForCategory,
	leavesServerPlace,
	placeOnOpen,
	placeScopeLine,
	placementCategoryId,
	sectionsForPlace,
	type SettingsPlaceKind,
} from './settings/settingsPlaces';
import { SettingsPlacesRail, type SettingsRailServer } from './settings/SettingsPlacesRail';
import { AccountAccessSection } from './settings/AccountAccess';
import { AccountElsewherePanel, AccountSyncPanel } from './settings/AccountSyncPanel';
import { DeviceUpdatesNote, DeviceUpdateVersions } from './settings/UpdatesPages';
import { settingsSectionMatches } from './settings/settingsSearch';
import {
	type CollectionSelection,
	rememberSelection,
} from './settings/settingsSelection';
import type { SettingsFieldDefinition } from '../terminalSettings';
import {
	buildTabThemeHueValue,
	buildTerminalOptions,
	defaultTerminalSettings,
	getTabThemeHueBrightness,
	getTerminalThemeColorFallback,
	themeForAppearance,
	isTabThemeHueValue,
	TAB_THEME_HUE_COLOR_VALUE,
	terminalSettingsCategories,
	terminalSettingsSections,
} from '../terminalSettings';
import type {
	FileViewerDefaultMode,
	TerminalSettings,
} from '../types/settings';
import type {
	AppCommand,
	ParakeetRuntimeStatus,
	RemoteAccessStatus,
} from '../types/terminay';

/**
 * Whatever is allowed to set the on-device engine status: the page's first
 * load for the selected server, or one install started from Settings. Only
 * the newest source's answers are shown.
 */
type ParakeetStatusSource = {
	/** The load or install request has answered. */
	settled: boolean;
	/** The install's next status poll. */
	poll?: ReturnType<typeof setTimeout>;
};

function toParakeetRuntimeStatus(status: {
	readonly state: ParakeetRuntimeStatus['state'];
	readonly model: string;
	readonly message?: string;
	readonly progress?: number;
}): ParakeetRuntimeStatus {
	return {
		state: status.state,
		model: 'mlx-community/parakeet-tdt-0.6b-v3',
		...(status.message === undefined ? {} : { message: status.message }),
		...(status.progress === undefined ? {} : { progress: status.progress }),
	};
}

import '../settings.css';
import type { ExtensionSummaryDto } from './ExtensionManager';
import { ExtensionSettingsSection } from './ExtensionSettingsSection';
import { ConnectedMcpServersSettings } from './ConnectedMcpServersSettings';
import {
	ServerDiagnosticsNote,
	useServerDiagnosticsFolder,
} from './settings/ServerDiagnosticsNote';
import { ShellProfilesSettings, type ShellProfilesSettingsProps } from './ShellProfilesSettings';
import {
	attachTerminalWebglRenderer,
	createTerminalWebglAddonOptions,
} from './terminalWebglRenderer';

type CategoryId =
	| (typeof terminalSettingsCategories)[number]['id']
	| 'extensions'
	| 'macros'
	| 'workflows'
	| 'bots'
	| 'import-export'
	| 'servers'
	| 'sync';

/** Each place's sections, holding only the fields that place stores. */
const DEVICE_SECTIONS = sectionsForPlace(terminalSettingsSections, 'device');
const SERVER_SECTIONS = sectionsForPlace(terminalSettingsSections, 'server');

/** The ids a Settings request may name besides a field section. */
const REQUESTABLE_CATEGORY_IDS: ReadonlySet<string> = new Set([
	'extensions',
	'diagnostics',
	'macros',
	'workflows',
	'bots',
	'remote',
	'import-export',
	'servers',
	'sync',
]);

/** The category a request for a section or category id opens, if any. */
function requestedCategoryId(sectionOrCategory: string | null | undefined): CategoryId | undefined {
	if (sectionOrCategory === null || sectionOrCategory === undefined) return undefined;
	if (REQUESTABLE_CATEGORY_IDS.has(sectionOrCategory)) return sectionOrCategory as CategoryId;
	const section = terminalSettingsSections.find((candidate) => candidate.id === sectionOrCategory);
	if (section !== undefined) return placementCategoryId(section) as CategoryId;
	return terminalSettingsCategories.some((category) => category.id === sectionOrCategory)
		? (sectionOrCategory as CategoryId)
		: undefined;
}

/** Whether each place has what a request names: a section's own fields, or a category. */
function requestPlaces(sectionOrCategory: string, categoryId: CategoryId) {
	const isSection = terminalSettingsSections.some((section) => section.id === sectionOrCategory);
	const has = (place: SettingsPlaceKind, sections: readonly PlacedSection[]) =>
		isSection
			? sections.some((section) => section.id === sectionOrCategory)
			: categoryBelongsToPlace(categoryId, place, { desktop: true }, sections);
	return {
		deviceHasCategory: has('device', DEVICE_SECTIONS),
		serverHasCategory: has('server', SERVER_SECTIONS),
	};
}

const LAST_PLACE_KEY = 'terminay.settings.last-place.v1';

type LastPlace = Readonly<{ placeId: string; categoryId: string }>;

function readLastPlace(): LastPlace | undefined {
	try {
		const parsed = JSON.parse(window.localStorage.getItem(LAST_PLACE_KEY) ?? 'null') as unknown;
		if (
			typeof parsed === 'object' &&
			parsed !== null &&
			typeof (parsed as LastPlace).placeId === 'string' &&
			typeof (parsed as LastPlace).categoryId === 'string'
		)
			return parsed as LastPlace;
	} catch {
		// No remembered place: Settings opens on its default.
	}
	return undefined;
}

function writeLastPlace(value: LastPlace): void {
	try {
		window.localStorage.setItem(LAST_PLACE_KEY, JSON.stringify(value));
	} catch {
		// Remembering the place is a convenience only.
	}
}

/** The places rail of Settings: this device and every attached server. */
export type SettingsPlacesProps = Readonly<{
	deviceKind: DeviceHostKind;
	/** Terminay Desktop: device Updates and Import & Export. */
	desktop: boolean;
	deviceSubtitle?: string;
	servers: readonly (SettingsRailServer &
		Readonly<{
			subtitle?: string;
			/** The connection's state while it cannot answer: nothing is asked of it. */
			unavailable?: 'reconnecting' | 'unreachable' | 'incompatible';
		}>)[];
	/** The server the window's server-scoped clients are pointed at. */
	selectedServerId?: string;
	/** The server that owns the active project tab. */
	activeServerId?: string;
	onSelectServer: (id: string) => void;
}>;

const NO_PLACES: SettingsPlacesProps = Object.freeze({
	deviceKind: 'browser',
	desktop: false,
	servers: [],
	onSelectServer: () => {},
});

const serversSettingsCategory = Object.freeze({
	id: 'servers' as const,
	label: 'Servers',
});

const syncSettingsCategory = Object.freeze({
	id: 'sync' as const,
	label: 'Sync',
});

const SYNC_SEARCH_TERMS = 'sync account sign in login devices servers';

const macrosSettingsCategory = Object.freeze({
	id: 'macros' as const,
	label: 'Macros',
});

const workflowsSettingsCategory = Object.freeze({
	id: 'workflows' as const,
	label: 'Workflows',
});

const botsSettingsCategory = Object.freeze({
	id: 'bots' as const,
	label: 'Bots',
});

const BOTS_SEARCH_TERMS = 'bots container engine docker podman image';

const extensionSettingsCategory = Object.freeze({
	id: 'extensions' as const,
	label: 'Extensions',
});

const importExportSettingsCategory = Object.freeze({
	id: 'import-export' as const,
	label: 'Import & export',
});

const IMPORT_EXPORT_SEARCH_TERMS = 'import export copy sync servers bundle file';

/** Stands in when the selected server has no macro client: Macros is then not offered. */
/** How long leaving waits for a save before it asks. */
const LEAVE_SAVE_TIMEOUT_MS = 5_000;

type AiModelOption = { id: string; label: string };
type MicrophoneDeviceOption = { deviceId: string; label: string };

function getValueAtPath(
	settings: TerminalSettings,
	key: string,
): boolean | number | string {
	const segments = key.split('.');
	let current: unknown = settings;

	for (const segment of segments) {
		if (
			typeof current !== 'object' ||
			current === null ||
			!(segment in current)
		) {
			return '';
		}

		current = (current as Record<string, unknown>)[segment];
	}

	return typeof current === 'boolean' ||
		typeof current === 'number' ||
		typeof current === 'string'
		? current
		: '';
}

function getDefaultValueAtPath(key: string): boolean | number | string {
	return getValueAtPath(defaultTerminalSettings, key);
}

function setValueAtPath(
	settings: TerminalSettings,
	key: string,
	value: boolean | number | string,
): TerminalSettings {
	const segments = key.split('.');
	const allowedRoots = new Set([
		'agentIntegration',
		'activityIndicators',
		'aiTabMetadata',
		'diagnostics',
		'dictation',
		'fileViewer',
		'gitPushAgent',
		'hostStats',
		'keyboardShortcuts',
		'pixel',
		'recording',
		'remoteAccess',
		'shell',
		'sidebar',
		'terminayMcp',
		'theme',
	]);
	const [root] = segments;

	if (!root || (segments.length > 1 && !allowedRoots.has(root))) {
		return settings;
	}

	const setNestedValue = (
		current: unknown,
		remainingSegments: string[],
	): unknown => {
		const [segment, ...rest] = remainingSegments;
		if (!segment) {
			return value;
		}

		if (rest.length === 0) {
			return {
				...(typeof current === 'object' && current !== null ? current : {}),
				[segment]: value,
			};
		}

		const currentObject =
			typeof current === 'object' && current !== null
				? (current as Record<string, unknown>)
				: {};
		return {
			...currentObject,
			[segment]: setNestedValue(currentObject[segment], rest),
		};
	};

	return setNestedValue(settings, segments) as TerminalSettings;
}

function normalizeCustomExtension(value: string): string {
	const trimmed = value.trim().toLowerCase();
	if (!trimmed) {
		return '';
	}

	return `.${trimmed.replace(/^\.+/, '')}`;
}


function TerminalPreview({ settings }: { settings: TerminalSettings }) {
	const containerRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		const root = containerRef.current;
		if (!root) {
			return;
		}

		root.innerHTML = '';

		const terminal = new Terminal({
			...buildTerminalOptions(settings),
			cols: 72,
			rows: 18,
			allowProposedApi: true,
		});
		const fitAddon = new FitAddon();
		const unicode11Addon = new Unicode11Addon();
		terminal.loadAddon(fitAddon);
		terminal.loadAddon(unicode11Addon);
		terminal.unicode.activeVersion = '11';
		terminal.open(root);
		const webglRenderer = attachTerminalWebglRenderer(
			terminal,
			() =>
				new WebglAddon(createTerminalWebglAddonOptions(settings.customGlyphs)),
		);
		fitAddon.fit();

		terminal.writeln('\x1b[1;36mTerminay Settings Preview\x1b[0m');
		terminal.writeln('\x1b[90mPreview updates in real-time.\x1b[0m');
		terminal.writeln('');
		terminal.writeln(`$ echo "Font: ${settings.fontFamily}"`);
		terminal.writeln(`Font: ${settings.fontFamily}`);
		terminal.writeln('');
		terminal.writeln(
			'\x1b[31mred\x1b[0m \x1b[32mgreen\x1b[0m \x1b[33myellow\x1b[0m \x1b[34mblue\x1b[0m \x1b[35mmagenta\x1b[0m \x1b[36mcyan\x1b[0m',
		);
		terminal.write('$ ');

		const resizeObserver = new ResizeObserver(() => {
			fitAddon.fit();
		});
		resizeObserver.observe(root);

		return () => {
			resizeObserver.disconnect();
			webglRenderer.dispose();
			terminal.dispose();
		};
	}, [settings]);

	return <div className="settings-preview-terminal" ref={containerRef} />;
}

const FILE_VIEWER_MODES: Option[] = [
	{ value: 'preview', label: 'Preview' },
	{ value: 'text', label: 'Text' },
	{ value: 'hex', label: 'Hex' },
];

function CustomFileExtensionRow({
	defaultMode,
	extension,
	index,
	onRemove,
	onUpdate,
}: {
	defaultMode: FileViewerDefaultMode;
	extension: string;
	index: number;
	onRemove: (index: number) => void;
	onUpdate: (
		index: number,
		patch: { defaultMode?: FileViewerDefaultMode; extension?: string },
	) => void;
}) {
	const [extensionDraft, setExtensionDraft] = useState(extension);

	useEffect(() => {
		setExtensionDraft(extension);
	}, [extension]);

	const saveExtension = () => {
		onUpdate(index, { extension: extensionDraft });
	};

	return (
		// biome-ignore lint/a11y/useSemanticElements: a fieldset would draw its own frame around fields the design system already lays out.
		<div
			className="settings-custom-extensions__item"
			role="group"
			aria-label={`${extension} files`}
		>
			<Field
				label="File extension"
				value={extensionDraft}
				placeholder=".log"
				onBlur={saveExtension}
				onChange={setExtensionDraft}
				onKeyDown={(event) => {
					if (event.key === 'Enter') {
						event.currentTarget.blur();
					}
				}}
			/>
			<Choice
				label="Default file viewer tab"
				value={defaultMode}
				options={FILE_VIEWER_MODES}
				onChange={(next) =>
					onUpdate(index, { defaultMode: next as FileViewerDefaultMode })
				}
			/>
			<Actions>
				<Button
					kind="danger"
					aria-label={`Delete the ${extension} default`}
					onClick={() => onRemove(index)}
				>
					Delete
				</Button>
			</Actions>
		</div>
	);
}

export function SettingsWindow({
	applicationClient,
	aiTabMetadataClient: aiTabMetadataClientOverride,
	initialSectionId,
	remoteAccessStatusClient,
	settingsClient: settingsClientOverride,
	shellProfilesClient,
	discoveredShellLaunch,
	serverIdentity = 'Connected server',
	places = NO_PLACES,
	renderServerUpdates,
	renderServerBots,
	serverDiagnostics = false,
	macroSettingsClient,
	library,
	renderRemoteAccess,
	initialItemId,
}: Readonly<{
	applicationClient?: TerminayClient;
	aiTabMetadataClient?: AiTabMetadataClient;
	initialSectionId?: string;
	remoteAccessStatusClient: RemoteAccessStatusClient;
	settingsClient?: TerminalSettingsClient;
	shellProfilesClient?: ShellProfilesClient;
	discoveredShellLaunch: ShellProfilesSettingsProps['discoveredShellLaunch'];
	serverIdentity?: string;
	/** This device and the attached servers, for the places rail. */
	places?: SettingsPlacesProps;
	/** The selected server's Updates page; absent where it cannot be shown. */
	renderServerUpdates?: (controls: Readonly<{ openDeviceUpdates: () => void }>) => ReactNode;
	/** The selected server's Bots page, its container engine; absent where it serves no bots. */
	renderServerBots?: () => ReactNode;
	/** Whether the selected server offers diagnostics, or has yet to say. */
	serverDiagnostics?: boolean;
	/** The shown server's macros; absent while it is out of reach. */
	macroSettingsClient?: MacroSettingsClient;
	/**
	 * The server whose libraries are edited and, while it can be reached, its
	 * connection. Never another server's.
	 */
	library: Readonly<{ serverId: string; applicationClient?: TerminayClient }>;
	/** Draws the Remote Access category; absent where the host cannot manage it. */
	renderRemoteAccess?: (settings: ConnectionsSettingsPresentation) => ReactNode;
	/** The item to select in the initial collection category. */
	initialItemId?: string;
}>) {
	const appearance = useResolvedAppearance();
	const confirm = useConfirm();
	const serverAiClient = useMemo(
		() =>
			applicationClient === undefined
				? undefined
				: new TerminayAiClient(new TerminayClientFacade(applicationClient)),
		[applicationClient],
	);
	const connectedServersClient = useMemo(
		() =>
			applicationClient === undefined
				? undefined
				: new ConnectedServersClient(new TerminayClientFacade(applicationClient)),
		[applicationClient],
	);
	const aiTabMetadataClient = useMemo(() => {
		if (aiTabMetadataClientOverride !== undefined) {
			return aiTabMetadataClientOverride;
		}
		if (serverAiClient !== undefined) {
			return Object.freeze({
				listModels(provider: 'claudeCode' | 'codex') {
					return serverAiClient.listModels(
						provider === 'claudeCode' ? 'claude-code' : provider,
					);
				},
			}) satisfies AiTabMetadataClient;
		}
		return Object.freeze({
			async listModels() {
				return [];
			},
		}) satisfies AiTabMetadataClient;
	}, [aiTabMetadataClientOverride, serverAiClient]);
	const searchParams = new URLSearchParams(window.location.search);
	const initialSectionFromUrl = initialSectionId ?? searchParams.get('section');
	const initialItemFromUrl = initialItemId ?? searchParams.get('item');
	const desktopFromHook = useIsDesktopHost();
	const desktop = places.desktop || desktopFromHook;
	const serverPlaceIds = places.servers.map((server) => server.id);
	const requestedCategory = requestedCategoryId(initialSectionFromUrl);
	// A request opens the place that has what it names; a plain open returns
	// to where Settings was last left, while that place is still attached.
	// Where Settings opens, given the servers attached so far.
	const openingPlace = (attached: readonly string[], activeServerId: string | undefined) => {
		if (requestedCategory !== undefined && initialSectionFromUrl != null) {
			const has = requestPlaces(initialSectionFromUrl, requestedCategory);
			const placeId = placeForCategory(requestedCategory, {
				...has,
				...(activeServerId === undefined ? {} : { activeServerPlaceId: activeServerId }),
				serverPlaceIds: attached,
			});
			return {
				placeId,
				categoryId: requestedCategory,
				needsServer: has.serverHasCategory && !has.deviceHasCategory,
			};
		}
		const last = readLastPlace();
		const placeId = placeOnOpen({
			...(last === undefined ? {} : { lastPlaceId: last.placeId }),
			...(activeServerId === undefined ? {} : { activeServerPlaceId: activeServerId }),
			serverPlaceIds: attached,
		});
		return {
			placeId,
			categoryId: (last?.placeId === placeId ? last.categoryId : 'appearance') as CategoryId,
			needsServer: last !== undefined && last.placeId !== DEVICE_PLACE_ID,
		};
	};
	const [initialPlace] = useState(() => openingPlace(serverPlaceIds, places.activeServerId));
	// Held here because each collection category draws the shell through its
	// own parent. A phone opens on the categories unless it was asked for one;
	// a collection opens on its list unless it was asked for an item.
	const [narrowStage, setNarrowStage] = useState<SettingsNarrowStage>(() =>
		initialItemFromUrl != null ? 'detail' : initialSectionFromUrl != null ? 'list' : 'sidebar',
	);
	// A window's connections can attach after Settings first draws. Until one
	// does, a request for a server's page waits for it rather than settling on
	// this device and losing what it asked for.
	const [awaitingServers, setAwaitingServers] = useState(
		() => serverPlaceIds.length === 0 && initialPlace.needsServer,
	);
	const initialCategoryFromUrl: CategoryId = initialPlace.categoryId;
	const [placeKind, setPlaceKind] = useState<SettingsPlaceKind>(
		initialPlace.placeId === DEVICE_PLACE_ID && !awaitingServers ? 'device' : 'server',
	);
	// Settings opened for a server other than the one selected selects it.
	useEffect(() => {
		if (
			initialPlace.placeId !== DEVICE_PLACE_ID &&
			initialPlace.placeId !== places.selectedServerId
		)
			places.onSelectServer(initialPlace.placeId);
		// Only the opening request selects; later selections are the user's.
	}, []);
	const selectedServerPlaceId = places.selectedServerId ?? serverPlaceIds[0];
	const selectedPlaceId =
		placeKind === 'device' ? DEVICE_PLACE_ID : (selectedServerPlaceId ?? DEVICE_PLACE_ID);
	const placedSections = placeKind === 'device' ? DEVICE_SECTIONS : SERVER_SECTIONS;
	const deviceName = devicePlaceName(places.deviceKind);
	const selectedServer = places.servers.find((server) => server.id === selectedServerPlaceId);
	const {
		settings: persistedSettings,
		isLoading,
		error: settingsError,
		readFrom: settingsReadFrom,
		settingsClient,
	} = useTerminalSettings(settingsClientOverride);
	const [draft, setDraft] = useState<TerminalSettings>(defaultTerminalSettings);
	const draftRef = useRef<TerminalSettings>(defaultTerminalSettings);
	const mutationCoordinatorRef = useRef(
		new SettingsMutationCoordinator<TerminalSettings>(),
	);
	const [activeCategoryId, setActiveCategoryId] = useState<CategoryId>(
		initialCategoryFromUrl,
	);
	const [activeSectionId, setActiveSectionId] = useState<string>(
		() =>
			initialSectionFromUrl ??
			terminalSettingsSections.find(
				(section) => section.categoryId === initialCategoryFromUrl,
			)?.id ??
			terminalSettingsSections[0]?.id ??
			'',
	);
	const [query, setQuery] = useState('');
	// Learned when Extensions is first shown; feeds its count and search.
	const [knownExtensions, setKnownExtensions] = useState<
		readonly ExtensionSummaryDto[] | undefined
	>();
	const extensionCount = knownExtensions?.length;
	// Each place keeps its own selection in each collection category.
	const [collectionSelection, setCollectionSelection] =
		useState<CollectionSelection>(() =>
			initialItemFromUrl === null || initialItemFromUrl === undefined
				? {}
				: { [`${initialPlace.placeId}:${initialCategoryFromUrl}`]: initialItemFromUrl },
		);
	const selectionFor = (categoryId: CategoryId) =>
		collectionSelection[`${selectedPlaceId}:${categoryId}`];
	const selectCollectionItem = useCallback(
		(categoryId: CategoryId, itemId: string | undefined) =>
			setCollectionSelection((current) =>
				rememberSelection(current, `${selectedPlaceId}:${categoryId}`, itemId),
			),
		[selectedPlaceId],
	);
	// Connect a server, and every Add server request, open the Servers form.
	const [addServerRequest, setAddServerRequest] = useState(0);
	// The macros being edited live as long as Settings, not as long as the
	// Macros category is in view.
	const macroEditor = useMacroEditor(
		macroSettingsClient,
		macroSettingsClient !== undefined && selectedServer?.unavailable === undefined,
		activeCategoryId === 'macros',
		library.serverId,
	);
	// Workflows follow the server chosen in the selector, as macros do.
	const workflowSettings = useWorkflowSettingsClient(library.applicationClient);
	const diagnosticsFolder = useServerDiagnosticsFolder(applicationClient);
	const workflowEditor = useWorkflowEditor(
		workflowSettings.client,
		workflowSettings.unavailable === undefined,
		activeCategoryId === 'workflows',
		library.serverId,
	);
	// A command can ask an open Settings for another category or item (⌘; while
	// Settings shows Appearance). The first request is the initial state above.
	const lastRequest = useRef({ section: initialSectionId, item: initialItemId });
	useEffect(() => {
		const previous = lastRequest.current;
		if (previous.section === initialSectionId && previous.item === initialItemId)
			return;
		lastRequest.current = { section: initialSectionId, item: initialItemId };
		if (initialSectionId === undefined) return;
		const categoryId = requestedCategoryId(initialSectionId);
		if (categoryId === undefined) return;
		const placeId = placeForCategory(categoryId, {
			...requestPlaces(initialSectionId, categoryId),
			...(places.activeServerId === undefined
				? {}
				: { activeServerPlaceId: places.activeServerId }),
			serverPlaceIds,
		});
		setPlaceKind(placeId === DEVICE_PLACE_ID ? 'device' : 'server');
		if (placeId !== DEVICE_PLACE_ID && placeId !== places.selectedServerId)
			places.onSelectServer(placeId);
		setQuery('');
		setActiveCategoryId(categoryId);
		setNarrowStage(initialItemId === undefined ? 'list' : 'detail');
		if (initialItemId !== undefined) {
			if (categoryId === 'macros') {
				if (macroEditor.draft.macros.some((macro) => macro.id === initialItemId))
					macroEditor.selectMacro(initialItemId);
				else pendingMacroId.current = initialItemId;
			}
			else if (categoryId === 'workflows') workflowEditor.select(initialItemId);
			else
				setCollectionSelection((current) =>
					rememberSelection(current, `${placeId}:${categoryId}`, initialItemId),
				);
		}
		if (categoryId !== initialSectionId) {
			setActiveSectionId(initialSectionId);
			setTimeout(() => scrollToSection(initialSectionId), 0);
		}
		// Only a new request navigates; the editor's later changes do not.
	}, [initialItemId, initialSectionId]);

	// The editor holds the Macros selection itself. A macro named when Settings
	// opened is selected once the library has arrived.
	const pendingMacroId = useRef(
		initialCategoryFromUrl === 'macros' ? (initialItemFromUrl ?? undefined) : undefined,
	);
	const { selectMacro: selectEditorMacro, draft: macroDraft } = macroEditor;
	useEffect(() => {
		const pending = pendingMacroId.current;
		if (pending === undefined) return;
		if (!macroDraft.macros.some((macro) => macro.id === pending)) return;
		pendingMacroId.current = undefined;
		selectEditorMacro(pending);
	}, [macroDraft.macros, selectEditorMacro]);

	// Before Settings closes or the server selector moves, what is waiting is
	// saved. Only what could not be saved is asked about.
	const [leaveRequest, setLeaveRequest] = useState<{
		resolve: (proceed: boolean) => void;
	} | null>(null);
	const pendingLeave = useRef<Promise<boolean> | null>(null);
	const macroStore = macroEditor.store;
	const workflowStore = workflowEditor.store;
	const confirmLeave = useCallback((): Promise<boolean> => {
		const stores = [macroStore, workflowStore].filter((store) => store !== undefined);
		if (!stores.some((store) => store.snapshot().isDirty)) return Promise.resolve(true);
		// A second close meanwhile waits on the same answer.
		if (pendingLeave.current !== null) return pendingLeave.current;
		const ask = async (): Promise<boolean> => {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const saved = await Promise.race([
				Promise.all(stores.map((store) => store.flush())).then((all) => all.every(Boolean)),
				new Promise<false>((resolve) => {
					timer = setTimeout(() => resolve(false), LEAVE_SAVE_TIMEOUT_MS);
				}),
			]);
			clearTimeout(timer);
			if (saved) return true;
			setActiveCategoryId(macroStore?.snapshot().isDirty ? 'macros' : 'workflows');
			setQuery('');
			return new Promise<boolean>((resolve) => setLeaveRequest({ resolve }));
		};
		const answer = ask().finally(() => {
			pendingLeave.current = null;
		});
		pendingLeave.current = answer;
		return answer;
	}, [macroStore, workflowStore]);
	useSettingsLeaveGuard(confirmLeave);
	const settleLeave = (choice: 'discard' | 'keep') => {
		const request = leaveRequest;
		if (request === null) return;
		if (choice === 'discard') {
			macroStore?.discard();
			workflowStore?.discard();
		}
		setLeaveRequest(null);
		request.resolve(choice === 'discard');
	};
	// A native window cannot wait or draw the prompt above: refusing to unload
	// makes the host try again while the save finishes, and then ask. The
	// stores are read as it happens, not as last drawn, so a close right after
	// a key or a save is answered truly.
	useEffect(() => {
		const onBeforeUnload = (event: BeforeUnloadEvent) => {
			let dirty = false;
			for (const store of [macroStore, workflowStore]) {
				store?.commit();
				dirty ||= store?.snapshot().isDirty ?? false;
			}
			if (!dirty) return;
			event.preventDefault();
			event.returnValue = '';
		};
		window.addEventListener('beforeunload', onBeforeUnload);
		return () => window.removeEventListener('beforeunload', onBeforeUnload);
	}, [macroStore, workflowStore]);
	// Copying between servers needs every attached connection: Desktop only.
	const importExportAvailable = desktop;
	const [isSaving, setIsSaving] = useState(false);
	const [saveError, setSaveError] = useState<string | null>(null);
	// The setting a failed save was for, and the value it still has.
	const [saveErrorSubject, setSaveErrorSubject] = useState<string | null>(null);
	const [showPreview, setShowPreview] = useState(true);
	const [previewHeight, setPreviewHeight] = useState(240);
	const [remoteStatus, setRemoteStatus] = useState<RemoteAccessStatus | null>(
		null,
	);
	const [listeningShortcutKey, setListeningShortcutKey] = useState<
		string | null
	>(null);
	const shortcutRecordingButton = useRef<HTMLButtonElement>(null);
	const shortcutRecordingInstruction = useId();
	const cancelShortcutRecording = useCallback(() => {
		setListeningShortcutKey(null);
		shortcutRecordingButton.current?.focus();
	}, []);
	const [codexModels, setCodexModels] = useState<AiModelOption[]>([]);
	const [isLoadingCodexModels, setIsLoadingCodexModels] = useState(false);
	const [codexModelsError, setCodexModelsError] = useState<string | null>(null);
	const [claudeCodeModels, setClaudeCodeModels] = useState<AiModelOption[]>([]);
	const [isLoadingClaudeCodeModels, setIsLoadingClaudeCodeModels] =
		useState(false);
	const [claudeCodeModelsError, setClaudeCodeModelsError] = useState<
		string | null
	>(null);
	const [dictationOpenAiKeyConfigured, setDictationOpenAiKeyConfigured] =
		useState(false);
	const [dictationOpenAiKeyDraft, setDictationOpenAiKeyDraft] = useState('');
	const [dictationOpenAiKeyError, setDictationOpenAiKeyError] = useState<
		string | null
	>(null);
	const [isSavingDictationOpenAiKey, setIsSavingDictationOpenAiKey] =
		useState(false);
	const [parakeetStatus, setParakeetStatus] =
		useState<ParakeetRuntimeStatus | null>(null);
	const [isInstallingParakeet, setIsInstallingParakeet] = useState(false);
	const parakeetStatusSourceRef = useRef<ParakeetStatusSource | undefined>(
		undefined,
	);
	// Leaving the server, or closing Settings, ends its install's polling and
	// stops anything still in flight for that server from touching the page.
	useEffect(
		() => () => {
			const source = parakeetStatusSourceRef.current;
			parakeetStatusSourceRef.current = undefined;
			if (source?.poll !== undefined) clearTimeout(source.poll);
			setIsInstallingParakeet(false);
			setParakeetStatus(null);
		},
		[serverAiClient],
	);
	const [dictationMicrophoneDevices, setDictationMicrophoneDevices] = useState<
		MicrophoneDeviceOption[]
	>([]);
	const [microphoneAccess, setMicrophoneAccess] =
		useState<MicrophoneAccess>('not-granted');
	const [isLoadingDictationMicrophones, setIsLoadingDictationMicrophones] =
		useState(false);

	const handleResizePointerDown = (e: React.PointerEvent) => {
		e.preventDefault();
		const startY = e.clientY;
		const startHeight = previewHeight;

		const onPointerMove = (moveEvent: PointerEvent) => {
			const delta = startY - moveEvent.clientY;
			setPreviewHeight(Math.max(100, Math.min(800, startHeight + delta)));
		};

		const onPointerUp = () => {
			window.removeEventListener('pointermove', onPointerMove);
			window.removeEventListener('pointerup', onPointerUp);
		};

		window.addEventListener('pointermove', onPointerMove);
		window.addEventListener('pointerup', onPointerUp);
	};

	const contentRef = useRef<HTMLDivElement>(null);

	const loadDictationMicrophones = useCallback(
		async (requestPermission = false) => {
			if (
				!navigator.mediaDevices?.getUserMedia ||
				!navigator.mediaDevices.enumerateDevices
			) {
				setDictationMicrophoneDevices([]);
				setMicrophoneAccess('unreachable');
				return;
			}
			const devices = navigator.mediaDevices;
			setIsLoadingDictationMicrophones(true);
			let answered: MicrophoneAccess | undefined;
			try {
				if (requestPermission) {
					try {
						const stream = await devices.getUserMedia({ audio: true });
						for (const track of stream.getTracks()) track.stop();
						answered = 'granted';
					} catch (error) {
						answered = accessAfterFailure(error);
					}
				}
				const microphones = (await devices.enumerateDevices()).filter(
					(device) => device.kind === 'audioinput',
				);
				// Without access a microphone is listed with no id to choose it by.
				setDictationMicrophoneDevices(
					microphones
						.filter((device) => device.deviceId.length > 0)
						.map((device, index) => ({
							deviceId: device.deviceId,
							label: device.label || `Microphone ${index + 1}`,
						})),
				);
				setMicrophoneAccess((known) =>
					accessAfterListing(
						known,
						answered,
						microphones.map((device) => device.label),
					),
				);
			} catch {
				setDictationMicrophoneDevices([]);
				setMicrophoneAccess('failed');
			} finally {
				setIsLoadingDictationMicrophones(false);
			}
		},
		[],
	);

	useEffect(() => {
		const observed = mutationCoordinatorRef.current.observe(persistedSettings);
		if (observed === null) {
			return;
		}
		setDraft(observed);
		draftRef.current = observed;
	}, [persistedSettings]);

	useEffect(() => {
		draftRef.current = draft;
	}, [draft]);

	useEffect(() => {
		let isMounted = true;
		// What one server said is not shown for another.
		setDictationOpenAiKeyConfigured(false);
		setRemoteStatus(null);

		const credentialStatus = serverAiClient?.dictationCredentialStatus({ provider: 'openai' });
		void credentialStatus
			?.then((status) => {
				if (isMounted) {
					setDictationOpenAiKeyConfigured(status.configured);
					setDictationOpenAiKeyError(null);
				}
			})
			.catch((error) => {
				if (isMounted) {
					setDictationOpenAiKeyError(
						error instanceof Error ? error.message : String(error),
					);
				}
			});

		const parakeetLoad: ParakeetStatusSource = { settled: false };
		parakeetStatusSourceRef.current = parakeetLoad;
		const parakeetLoadCurrent = () =>
			isMounted && parakeetStatusSourceRef.current === parakeetLoad;
		void serverAiClient
			?.dictationRuntimeStatus()
			?.then((status) => {
				if (parakeetLoadCurrent())
					setParakeetStatus(toParakeetRuntimeStatus(status));
			})
			.catch((error) => {
				if (parakeetLoadCurrent()) {
					setParakeetStatus({
						model: 'mlx-community/parakeet-tdt-0.6b-v3',
						state: 'error',
						message: error instanceof Error ? error.message : String(error),
					});
				}
			});

		void remoteAccessStatusClient
			.getStatus()
			.then((status) => {
				if (isMounted) {
					setRemoteStatus(status);
				}
			})
			// A server out of reach has no status to show.
			.catch(() => undefined);

		const unsubscribe = remoteAccessStatusClient.subscribe((status) => {
			setRemoteStatus(status);
		});

		return () => {
			isMounted = false;
			unsubscribe?.();
		};
	}, [serverAiClient]);

	// Microphones are this device's, whichever server is connected. Looking once
	// here, with the action busy meanwhile, means looks never overlap.
	useEffect(() => {
		void loadDictationMicrophones();
	}, [loadDictationMicrophones]);

	const normalizedQuery = query.trim().toLowerCase();

	const filteredSections = useMemo(() => {
		return placedSections.filter((section) =>
			settingsSectionMatches(section, normalizedQuery),
		);
	}, [normalizedQuery, placedSections]);

	const importExportQueryMatches =
		normalizedQuery.length > 0 &&
		IMPORT_EXPORT_SEARCH_TERMS.includes(normalizedQuery);
	const extensionsQueryMatches =
		'extensions trusted code npm project connection providers'.includes(
			normalizedQuery,
		);

	// A server out of reach keeps its categories, which say so.
	const macrosAvailable =
		(macroSettingsClient !== undefined || selectedServer?.unavailable !== undefined) &&
		placeKind === 'server';
	const botsAvailable = renderServerBots !== undefined && placeKind === 'server';
	const botsQueryMatches =
		normalizedQuery.length > 0 && BOTS_SEARCH_TERMS.includes(normalizedQuery);
	const {
		account: accountHost,
		openAccountPage,
		profiles: savedServers,
		selectServer,
		byServerId,
		primary,
	} = useConnections();
	// Local policy overrides belong on this computer. Remote first approval lives in Sync.
	const placedProfileId = (
		byServerId.get(selectedServerPlaceId ?? '') ?? primary
	)?.profileId;
	const ownServerPlaced = savedServers.some(
		(profile) => profile.id === placedProfileId && profile.isLocal === true,
	);
	const syncAvailable =
		placeKind === 'device' &&
		desktop &&
		(accountHost !== undefined || openAccountPage !== undefined);
	const syncQueryMatches =
		normalizedQuery.length > 0 && SYNC_SEARCH_TERMS.includes(normalizedQuery);
	// Search reaches into collections: macro names, descriptions and script
	// text, and saved server names.
	const macroMatches = useMemo(() => {
		if (!normalizedQuery || !macrosAvailable) return [];
		return macroEditor.draft.macros.filter((macro) =>
			[
				macro.title,
				macro.description,
				...macro.steps.map((step) => (step.type === 'type' ? step.content : '')),
			]
				.join('\n')
				.toLowerCase()
				.includes(normalizedQuery),
		);
	}, [macroEditor.draft.macros, macrosAvailable, normalizedQuery]);
	const workflowsAvailable = applicationClient !== undefined && placeKind === 'server';
	const workflowMatches = useMemo(() => {
		if (!normalizedQuery || workflowSettings.unavailable !== undefined) return [];
		return workflowEditor.draft.templates.filter((template) =>
			`${template.name}\n${templateSearchText(template)}`
				.toLowerCase()
				.includes(normalizedQuery),
		);
	}, [workflowEditor.draft.templates, workflowSettings.unavailable, normalizedQuery]);
	const workflowsQueryMatches =
		'workflows automation steps goal'.includes(normalizedQuery) ||
		workflowMatches.length > 0;
	const serverMatches = useMemo(
		() =>
			!normalizedQuery || renderRemoteAccess === undefined || placeKind !== 'device'
				? []
				: savedServers.filter((profile) =>
						profile.label.toLowerCase().includes(normalizedQuery),
					),
		[normalizedQuery, placeKind, renderRemoteAccess, savedServers],
	);
	const extensionMatches = useMemo(
		() =>
			!normalizedQuery || placeKind !== 'server'
				? []
				: (knownExtensions ?? []).filter((extension) =>
						`${extension.displayName} ${extension.packageName}`
							.toLowerCase()
							.includes(normalizedQuery),
					),
		[knownExtensions, normalizedQuery, placeKind],
	);
	const macrosQueryMatches =
		'macros automation snippets'.includes(normalizedQuery) ||
		macroMatches.length > 0;

	const visibleCategories = useMemo(() => {
		// Only the selected place's categories: a category is listed under a
		// place when that place stores something in it (ADR-0115).
		const inPlace = (id: string) =>
			categoryBelongsToPlace(id, placeKind, { desktop }, placedSections);
		const placeCategories = terminalSettingsCategories.filter(
			(category) =>
				inPlace(category.id) &&
				(category.id !== 'remote' || renderRemoteAccess !== undefined) &&
				(category.id !== 'diagnostics' || serverDiagnostics) &&
				(category.id !== 'updates' ||
					placeKind === 'device' ||
					renderServerUpdates !== undefined),
		);
		const serversAvailable = placeKind === 'device' && renderRemoteAccess !== undefined;
		const extra = [
			...(serversAvailable ? [serversSettingsCategory] : []),
			...(syncAvailable ? [syncSettingsCategory] : []),
			...(macrosAvailable ? [macrosSettingsCategory] : []),
			...(workflowsAvailable ? [workflowsSettingsCategory] : []),
			...(botsAvailable ? [botsSettingsCategory] : []),
			...(importExportAvailable && inPlace('import-export')
				? [importExportSettingsCategory]
				: []),
			...(placeKind === 'server' ? [extensionSettingsCategory] : []),
		];
		if (!normalizedQuery) return [...placeCategories, ...extra];
		const categoryIds = new Set(
			filteredSections.map((section) => section.categoryId),
		);
		const settingsCategories = placeCategories.filter((category) =>
			categoryIds.has(category.id),
		);
		return [
			...settingsCategories,
			...(serversAvailable && serverMatches.length > 0 ? [serversSettingsCategory] : []),
			...(syncAvailable && syncQueryMatches ? [syncSettingsCategory] : []),
			...(macrosAvailable && macrosQueryMatches ? [macrosSettingsCategory] : []),
			...(workflowsAvailable && workflowsQueryMatches
				? [workflowsSettingsCategory]
				: []),
			...(botsAvailable && botsQueryMatches ? [botsSettingsCategory] : []),
			...(importExportAvailable && inPlace('import-export') && importExportQueryMatches
				? [importExportSettingsCategory]
				: []),
			...(placeKind === 'server' &&
			(extensionsQueryMatches || extensionMatches.length > 0)
				? [extensionSettingsCategory]
				: []),
		];
	}, [
		desktop,
		serverDiagnostics,
		placeKind,
		placedSections,
		renderRemoteAccess,
		renderServerUpdates,
		importExportAvailable,
		importExportQueryMatches,
		extensionMatches.length,
		extensionsQueryMatches,
		filteredSections,
		macrosAvailable,
		macrosQueryMatches,
		workflowsAvailable,
		workflowsQueryMatches,
		botsAvailable,
		botsQueryMatches,
		syncAvailable,
		syncQueryMatches,
		normalizedQuery,
		serverMatches.length,
	]);

	const categoryGroups = useMemo(
		() =>
			groupSettingsCategories(
				visibleCategories.map((category) => ({
					id: category.id,
					label: category.label,
					icon: getCategoryIcon(category.id),
				})),
				{
					...(macrosAvailable && macroEditor.isReady
						? { macros: macroEditor.draft.macros.length }
						: {}),
					...(workflowEditor.isReady
						? { workflows: workflowEditor.draft.templates.length }
						: {}),
					...(extensionCount === undefined ? {} : { extensions: extensionCount }),
				},
			),
		[
			macroEditor.draft.macros.length,
			macroEditor.isReady,
			macrosAvailable,
			workflowEditor.draft.templates.length,
			workflowEditor.isReady,
			extensionCount,
			visibleCategories,
		],
	);

	const displayedCategories = useMemo(() => {
		if (normalizedQuery) {
			return visibleCategories;
		}

		return visibleCategories.filter(
			(category) => category.id === activeCategoryId,
		);
	}, [activeCategoryId, normalizedQuery, visibleCategories]);

	useEffect(() => {
		if (activeCategoryId === 'extensions') {
			if (activeSectionId !== 'extensions') setActiveSectionId('extensions');
			return;
		}
		const eligibleSections = normalizedQuery
			? filteredSections
			: filteredSections.filter(
					(section) => section.categoryId === activeCategoryId,
				);

		if (eligibleSections.some((section) => section.id === activeSectionId)) {
			return;
		}

		setActiveSectionId(eligibleSections[0]?.id ?? '');
	}, [activeCategoryId, activeSectionId, filteredSections, normalizedQuery]);

	useEffect(() => {
		const root = contentRef.current?.closest('.tds-pane');
		if (!root) {
			return;
		}

		const visibleSectionIds = displayedCategories.flatMap((category) =>
			filteredSections
				.filter((section) => section.categoryId === category.id)
				.map((section) => section.id),
		);
		const sectionElements = visibleSectionIds
			.map((id) => document.getElementById(`section-${id}`))
			.filter(
				(element): element is HTMLElement => element instanceof HTMLElement,
			);

		if (sectionElements.length === 0) {
			return;
		}

		const observer = new IntersectionObserver(
			(entries) => {
				const visibleEntries = entries
					.filter((entry) => entry.isIntersecting)
					.sort((a, b) => {
						if (b.intersectionRatio !== a.intersectionRatio) {
							return b.intersectionRatio - a.intersectionRatio;
						}

						return a.boundingClientRect.top - b.boundingClientRect.top;
					});

				const nextEntry = visibleEntries[0];
				if (!nextEntry) {
					return;
				}

				const nextSectionId = nextEntry.target.id.replace(/^section-/, '');
				const nextCategoryId = placedSections.find(
					(section) => section.id === nextSectionId,
				)?.categoryId;

				setActiveSectionId((current) =>
					current === nextSectionId ? current : nextSectionId,
				);
				if (nextCategoryId) {
					setActiveCategoryId((current) =>
						current === nextCategoryId ? current : nextCategoryId,
					);
				}
			},
			{
				root,
				rootMargin: '0px 0px -55% 0px',
				threshold: [0.1, 0.25, 0.5, 0.75, 1],
			},
		);

		sectionElements.forEach((element) => {
			observer.observe(element);
		});

		return () => {
			observer.disconnect();
		};
	}, [displayedCategories, filteredSections, placedSections]);

	const runSettingsMutation = useCallback(
		async (
			operation: () => Promise<TerminalSettings>,
			optimisticDraft?: TerminalSettings,
		) => {
			if (optimisticDraft !== undefined) {
				draftRef.current = optimisticDraft;
				setDraft(optimisticDraft);
			}
			setSaveError(null);
			setSaveErrorSubject(null);
			setIsSaving(true);

			const result = await mutationCoordinatorRef.current.run(operation, () =>
				settingsClient.get<TerminalSettings>().catch((error: unknown) => {
					// A device change still shows while the server cannot be read.
					if (placeKind !== 'device' || settingsClient.getDevice === undefined)
						throw error;
					return settingsClient.getDevice<TerminalSettings>();
				}),
			);
			if (!result.current) {
				return false;
			}
			if (result.snapshot !== null) {
				draftRef.current = result.snapshot;
				setDraft(result.snapshot);
			}
			if (result.error !== undefined) {
				setSaveError(
					result.error instanceof Error
						? result.error.message
						: 'Changes were not saved.',
				);
			}
			setIsSaving(false);
			return result.error !== undefined;
		},
		[placeKind, settingsClient],
	);

	// A change is written only to the place it was made in: a device change
	// never reaches a server, and a server change never rewrites the device.
	const saveDraft = useCallback(
		(nextDraft: TerminalSettings, optimistic = true) =>
			// A server is never written a draft that was not read from it, such as
			// the one left from while it was away. The attempt reads it again.
			placeKind === 'server' && settingsReadFrom !== settingsClient
				? runSettingsMutation(() =>
						Promise.reject(new Error('These settings had not been read yet.')),
					)
				: runSettingsMutation(
				() => {
					const value = nextDraft as unknown as import('@terminay/protocol').JsonValue;
					return settingsClient.updatePlace === undefined
						? settingsClient.update<TerminalSettings>(value)
						: settingsClient.updatePlace<TerminalSettings>(placeKind, value);
				},
				optimistic ? nextDraft : undefined,
			),
		[placeKind, runSettingsMutation, settingsClient, settingsReadFrom],
	);

	const updateField = async (
		field: SettingsFieldDefinition,
		rawValue: boolean | number | string,
	) => {
		let nextDraft = setValueAtPath(draftRef.current, field.key, rawValue);
		if (field.key === 'dictation.provider') {
			nextDraft = setValueAtPath(
				nextDraft,
				'dictation.model',
				rawValue === 'parakeet'
					? 'mlx-community/parakeet-tdt-0.6b-v3'
					: 'gpt-4o-transcribe',
			);
		}
		const failed = await saveDraft(nextDraft);
		if (!failed) return;
		// The draft is the server's again: say which setting, and what it still is.
		const saved = getValueAtPath(draftRef.current, field.key);
		const words =
			field.input === 'boolean'
				? saved
					? 'on'
					: 'off'
				: field.input === 'select'
					? (field.options?.find((option) => option.value === saved)?.label ?? String(saved))
					: field.input === 'number' || field.input === 'text'
						? String(saved)
						: '';
		setSaveErrorSubject(
			words ? `${field.label} is still ${words}.` : `${field.label} is back at its saved value.`,
		);
	};

	const updateShortcut = useCallback(
		async (key: string, value: string) => {
			const normalizedValue =
				value.trim().length === 0 ? '' : normalizeAccelerator(value);
			const nextDraft = setValueAtPath(draftRef.current, key, normalizedValue);
			// A captured accelerator is presented as changed only after both the
			// selected-server mutation and the device-host projection commit. This
			// prevents closing an isolated Settings window from abandoning a save
			// that merely looked complete because its draft was optimistic.
			await saveDraft(nextDraft, false);
		},
		[saveDraft],
	);

	const updateCustomFileExtension = useCallback(
		async (
			index: number,
			patch: { defaultMode?: FileViewerDefaultMode; extension?: string },
		) => {
			const currentEntries = draftRef.current.fileViewer.customFileExtensions;
			const nextEntries = currentEntries
				.map((entry, entryIndex) => {
					if (entryIndex !== index) {
						return entry;
					}

					return {
						...entry,
						...patch,
						extension:
							patch.extension !== undefined
								? normalizeCustomExtension(patch.extension)
								: entry.extension,
					};
				})
				.filter((entry) => entry.extension.length > 1);

			await saveDraft({
				...draftRef.current,
				fileViewer: {
					...draftRef.current.fileViewer,
					customFileExtensions: nextEntries,
				},
			});
		},
		[saveDraft],
	);

	const addCustomFileExtension = useCallback(async () => {
		await saveDraft({
			...draftRef.current,
			fileViewer: {
				...draftRef.current.fileViewer,
				customFileExtensions: [
					...draftRef.current.fileViewer.customFileExtensions,
					{ defaultMode: 'text', extension: '.txt' },
				],
			},
		});
	}, [saveDraft]);

	const removeCustomFileExtension = useCallback(
		async (index: number) => {
			await saveDraft({
				...draftRef.current,
				fileViewer: {
					...draftRef.current.fileViewer,
					customFileExtensions:
						draftRef.current.fileViewer.customFileExtensions.filter(
							(_, entryIndex) => entryIndex !== index,
						),
				},
			});
		},
		[saveDraft],
	);

	const resetShortcut = (field: SettingsFieldDefinition) => {
		const command = field.key.replace('keyboardShortcuts.', '') as AppCommand;
		void updateShortcut(field.key, defaultKeyboardShortcuts[command] ?? '');
	};

	const resetAllShortcuts = async () => {
		const nextDraft: TerminalSettings = {
			...draftRef.current,
			keyboardShortcuts: defaultKeyboardShortcuts,
		};
		setListeningShortcutKey(null);
		await saveDraft(nextDraft);
	};

	const resetAll = async () => {
		const placeName = placeKind === 'device' ? deviceName : serverIdentity;
		if (
			!(await confirm({
				title: `Reset settings on ${placeName}?`,
				body: `Every setting saved on ${placeName} goes back to its default.`,
				verb: 'Reset',
			}))
		)
			return;
		await runSettingsMutation(async () => {
			const saved =
				settingsClient.resetPlace === undefined
					? await settingsClient.reset<TerminalSettings>()
					: await settingsClient.resetPlace<TerminalSettings>(placeKind);
			setQuery('');
			return saved;
		});
	};

	const saveDictationOpenAiKey = async () => {
		setDictationOpenAiKeyError(null);
		setIsSavingDictationOpenAiKey(true);
		try {
			if (serverAiClient === undefined)
				throw new Error(
					'The selected server does not support dictation credentials.',
				);
			const status = await serverAiClient.setDictationCredential(
				dictationOpenAiKeyDraft,
				{ provider: 'openai' },
			);
			setDictationOpenAiKeyConfigured(status.configured);
			setDictationOpenAiKeyDraft('');
		} catch (error) {
			setDictationOpenAiKeyError(
				error instanceof Error ? error.message : String(error),
			);
		} finally {
			setIsSavingDictationOpenAiKey(false);
		}
	};

	const clearDictationOpenAiKey = async () => {
		setDictationOpenAiKeyError(null);
		setIsSavingDictationOpenAiKey(true);
		try {
			if (serverAiClient === undefined)
				throw new Error(
					'The selected server does not support dictation credentials.',
				);
			const status = await serverAiClient.clearDictationCredential({ provider: 'openai' });
			setDictationOpenAiKeyConfigured(status.configured);
			setDictationOpenAiKeyDraft('');
		} catch (error) {
			setDictationOpenAiKeyError(
				error instanceof Error ? error.message : String(error),
			);
		} finally {
			setIsSavingDictationOpenAiKey(false);
		}
	};

	const installParakeet = async () => {
		const install: ParakeetStatusSource = { settled: false };
		parakeetStatusSourceRef.current = install;
		// Settings left this server, closed, or started another install.
		const current = () => parakeetStatusSourceRef.current === install;
		setIsInstallingParakeet(true);
		setParakeetStatus({
			model: 'mlx-community/parakeet-tdt-0.6b-v3',
			state: 'installing',
			progress: 0,
			message: 'Starting on-device setup…',
		});
		try {
			if (serverAiClient === undefined)
				throw new Error('Dictation runtime management is unavailable.');
			const client = serverAiClient;
			// One poll at a time, each sent after the last answered, so answers
			// arrive in order and a slow server does not collect a backlog.
			const pollAfterDelay = () => {
				install.poll = setTimeout(() => {
					void client
						.dictationRuntimeStatus()
						.then((status) => {
							// A poll that answers after the install did saw an
							// older state than the install's own answer.
							if (!install.settled && current())
								setParakeetStatus(toParakeetRuntimeStatus(status));
						})
						.catch(() => {
							// The install request owns final error reporting.
						})
						.finally(() => {
							if (!install.settled && current()) pollAfterDelay();
						});
				}, 500);
			};
			pollAfterDelay();
			const status = await client.installDictationRuntime();
			install.settled = true;
			if (current()) setParakeetStatus(toParakeetRuntimeStatus(status));
		} catch (error) {
			install.settled = true;
			if (current())
				setParakeetStatus({
					model: 'mlx-community/parakeet-tdt-0.6b-v3',
					state: 'error',
					message: error instanceof Error ? error.message : String(error),
				});
		} finally {
			if (install.poll !== undefined) clearTimeout(install.poll);
			if (current()) setIsInstallingParakeet(false);
		}
	};

	const renderDictationMicrophoneControl = (
		field: SettingsFieldDefinition,
		value: boolean | number | string,
	) => {
		const selectedValue = String(value);
		const reason = microphoneOffReason(microphoneAccess);
		const options = [
			{ deviceId: '', label: 'System default' },
			...dictationMicrophoneDevices,
		];
		// Without access nothing can name the saved microphone, but it is not
		// the system default.
		if (
			reason !== undefined &&
			!options.some((option) => option.deviceId === selectedValue)
		)
			options.push({ deviceId: selectedValue, label: 'Saved microphone' });
		const selectedDeviceStillAvailable = options.some(
			(option) => option.deviceId === selectedValue,
		);
		const asks = canAskForMicrophone(microphoneAccess);

		return (
			<Choice
				label={field.label}
				value={selectedDeviceStillAvailable ? selectedValue : ''}
				options={options.map((device) => ({
					value: device.deviceId,
					label: device.label,
				}))}
				onChange={(next) => void updateField(field, next)}
				help={
					dictationMicrophoneDevices.length > 0
						? field.description
						: 'No microphone was found. Connect one, then press Refresh.'
				}
				{...(reason === undefined ? {} : { off: reason })}
				{...(selectedDeviceStillAvailable
					? {}
					: { error: 'The selected microphone is no longer available.' })}
				{...(reason === undefined || asks
					? {
							action: {
								label: asks ? 'Allow access' : 'Refresh',
								busy: isLoadingDictationMicrophones,
								onClick: () => void loadDictationMicrophones(asks),
							},
						}
					: {})}
			/>
		);
	};

	useEffect(() => {
		const shouldLoadCodexModels =
			draft.aiTabMetadata.title.provider === 'codex' ||
			draft.aiTabMetadata.note.provider === 'codex' ||
			draft.gitPushAgent.provider === 'codex';

		if (!shouldLoadCodexModels || codexModels.length > 0) {
			return;
		}

		let isCurrent = true;
		setIsLoadingCodexModels(true);
		setCodexModelsError(null);

		void aiTabMetadataClient
			.listModels('codex')
			.then((models) => {
				if (!isCurrent) {
					return;
				}

				setCodexModels([...models]);
			})
			.catch((error) => {
				if (!isCurrent) {
					return;
				}

				setCodexModelsError(
					error instanceof Error ? error.message : String(error),
				);
			})
			.finally(() => {
				if (isCurrent) {
					setIsLoadingCodexModels(false);
				}
			});

		return () => {
			isCurrent = false;
		};
	}, [
		codexModels.length,
		aiTabMetadataClient,
		draft.aiTabMetadata.note.provider,
		draft.aiTabMetadata.title.provider,
		draft.gitPushAgent.provider,
	]);

	useEffect(() => {
		const shouldLoadClaudeCodeModels =
			draft.aiTabMetadata.title.provider === 'claudeCode' ||
			draft.aiTabMetadata.note.provider === 'claudeCode' ||
			draft.gitPushAgent.provider === 'claudeCode';

		if (!shouldLoadClaudeCodeModels || claudeCodeModels.length > 0) {
			return;
		}

		let isCurrent = true;
		setIsLoadingClaudeCodeModels(true);
		setClaudeCodeModelsError(null);

		void aiTabMetadataClient
			.listModels('claudeCode')
			.then((models) => {
				if (!isCurrent) {
					return;
				}

				setClaudeCodeModels([...models]);
			})
			.catch((error) => {
				if (!isCurrent) {
					return;
				}

				setClaudeCodeModelsError(
					error instanceof Error ? error.message : String(error),
				);
			})
			.finally(() => {
				if (isCurrent) {
					setIsLoadingClaudeCodeModels(false);
				}
			});

		return () => {
			isCurrent = false;
		};
	}, [
		claudeCodeModels.length,
		aiTabMetadataClient,
		draft.aiTabMetadata.note.provider,
		draft.aiTabMetadata.title.provider,
		draft.gitPushAgent.provider,
	]);

	useEffect(() => {
		const firstModel = codexModels[0]?.id;
		if (!firstModel) {
			return;
		}

		const current = draftRef.current;
		let nextDraft = current;

		if (
			current.aiTabMetadata.title.provider === 'codex' &&
			current.aiTabMetadata.title.codexModel.length === 0
		) {
			nextDraft = setValueAtPath(
				nextDraft,
				'aiTabMetadata.title.codexModel',
				firstModel,
			);
		}

		if (
			current.aiTabMetadata.note.provider === 'codex' &&
			current.aiTabMetadata.note.codexModel.length === 0
		) {
			nextDraft = setValueAtPath(
				nextDraft,
				'aiTabMetadata.note.codexModel',
				firstModel,
			);
		}

		if (
			current.gitPushAgent.provider === 'codex' &&
			current.gitPushAgent.codexModel.length === 0
		) {
			nextDraft = setValueAtPath(
				nextDraft,
				'gitPushAgent.codexModel',
				firstModel,
			);
		}

		if (nextDraft !== current) {
			void saveDraft(nextDraft);
		}
	}, [codexModels, saveDraft]);

	useEffect(() => {
		const firstModel = claudeCodeModels[0]?.id;
		if (!firstModel) {
			return;
		}

		const current = draftRef.current;
		let nextDraft = current;

		if (
			current.aiTabMetadata.title.provider === 'claudeCode' &&
			current.aiTabMetadata.title.claudeCodeModel.length === 0
		) {
			nextDraft = setValueAtPath(
				nextDraft,
				'aiTabMetadata.title.claudeCodeModel',
				firstModel,
			);
		}

		if (
			current.aiTabMetadata.note.provider === 'claudeCode' &&
			current.aiTabMetadata.note.claudeCodeModel.length === 0
		) {
			nextDraft = setValueAtPath(
				nextDraft,
				'aiTabMetadata.note.claudeCodeModel',
				firstModel,
			);
		}

		if (
			current.gitPushAgent.provider === 'claudeCode' &&
			current.gitPushAgent.claudeCodeModel.length === 0
		) {
			nextDraft = setValueAtPath(
				nextDraft,
				'gitPushAgent.claudeCodeModel',
				firstModel,
			);
		}

		if (nextDraft !== current) {
			void saveDraft(nextDraft);
		}
	}, [claudeCodeModels, saveDraft]);

	const scrollToSection = (id: string) => {
		const el = document.getElementById(`section-${id}`);
		if (el) {
			el.scrollIntoView({ behavior: 'smooth', block: 'start' });
		}
	};

	const isFieldVisible = (field: SettingsFieldDefinition) => {
		if (!field.visibleWhen) {
			return true;
		}

		return (
			getValueAtPath(draft, field.visibleWhen.key) === field.visibleWhen.value
		);
	};

	/** A provider's models as a choice, or why there are none to choose. */
	const renderModelControl = (
		field: SettingsFieldDefinition,
		value: boolean | number | string,
		provider: Readonly<{
			name: string;
			models: readonly AiModelOption[];
			loading: boolean;
			error: string | null;
		}>,
	) => {
		const none = { label: field.label, value: null, options: [], off: true, onChange: () => {} };
		if (provider.loading)
			return (
				<Choice
					{...none}
					placeholder={`Loading ${provider.name} models`}
					help={field.description}
				/>
			);
		if (provider.error)
			return <Choice {...none} placeholder="Not available" error={provider.error} />;
		if (provider.models.length === 0)
			return (
				<Choice
					{...none}
					placeholder="Not available"
					error={`No ${provider.name} models are available.`}
				/>
			);
		return (
			<Choice
				label={field.label}
				value={String(value)}
				options={provider.models.map((model) => ({
					value: model.id,
					label: model.label,
				}))}
				onChange={(next) => void updateField(field, next)}
				help={field.description}
			/>
		);
	};

	const renderCodexModelControl = (
		field: SettingsFieldDefinition,
		value: boolean | number | string,
	) =>
		renderModelControl(field, value, {
			name: 'Codex',
			models: codexModels,
			loading: isLoadingCodexModels,
			error: codexModelsError,
		});

	const renderClaudeCodeModelControl = (
		field: SettingsFieldDefinition,
		value: boolean | number | string,
	) =>
		renderModelControl(field, value, {
			name: 'Claude Code',
			models: claudeCodeModels,
			loading: isLoadingClaudeCodeModels,
			error: claudeCodeModelsError,
		});

	const renderCustomFileExtensionDefaults = () => (
		<Section title="Custom extension defaults">
			<Form card label="Custom extension defaults">
				{draft.fileViewer.customFileExtensions.map((entry, index) => (
					<CustomFileExtensionRow
						key={entry.extension}
						defaultMode={entry.defaultMode}
						extension={entry.extension}
						index={index}
						onRemove={(entryIndex) => void removeCustomFileExtension(entryIndex)}
						onUpdate={(entryIndex, patch) =>
							void updateCustomFileExtension(entryIndex, patch)
						}
					/>
				))}
				{draft.fileViewer.customFileExtensions.length === 0 ? (
					<EmptyState
						text="No custom extension defaults yet. Add one to choose which tab opens first for its files."
						action={{
							label: 'Add extension',
							kind: 'outlined',
							onPress: () => void addCustomFileExtension(),
						}}
					/>
				) : (
					<Actions>
						<Button onClick={() => void addCustomFileExtension()}>Add extension</Button>
					</Actions>
				)}
			</Form>
		</Section>
	);

	/** One setting: its label, its control, and its help or error. */
	const renderField = (field: SettingsFieldDefinition) => {
		const value = getValueAtPath(draft, field.key);

		if (field.key === 'dictation.parakeetRuntime') {
			const state = parakeetStatus?.state ?? 'not-installed';
			const installProgress = Math.round((parakeetStatus?.progress ?? 0) * 100);
			const message = parakeetStatus?.message;
			return (
				<>
					<Row
						title={field.label}
						wrap
						detail={
							message && state !== 'unsupported'
								? `${field.description} ${message}`
								: field.description
						}
						{...(state === 'unsupported'
							? { off: message ?? 'This device cannot run on-device dictation.' }
							: {})}
						value={
							state === 'ready' ? (
								<Status status="done" />
							) : state === 'installing' ? (
								<Status status="working" detail={`${installProgress}%`} />
							) : state === 'error' ? (
								<Status status="failed" />
							) : state === 'unsupported' ? undefined : (
								'Not installed'
							)
						}
						action={
							<Button
								busy={isInstallingParakeet}
								// An install this page did not start is still running
								// on the server; a second one must not start.
								off={
									state === 'unsupported' ||
									(state === 'installing' && !isInstallingParakeet)
								}
								onClick={() => void installParakeet()}
							>
								{state === 'ready' ? 'Reinstall' : 'Install engine and model'}
							</Button>
						}
					/>
					{state === 'installing' ? (
						<CardPart>
							<progress
								className="settings-parakeet-progress"
								max={100}
								value={installProgress}
								aria-label={`Installing on-device dictation: ${installProgress}%`}
							/>
						</CardPart>
					) : null}
				</>
			);
		}

		if (field.key === 'dictation.endpointUrl') {
			return (
				<TranscriptionEndpointControl
					key={selectedServerPlaceId}
					label={field.label}
					description={field.description}
					value={String(value)}
					save={(next) => updateField(field, next)}
				/>
			);
		}

		if (field.key === 'dictation.customApiKey') {
			return (
				<DictationCredentialControl
					key={selectedServerPlaceId}
					client={serverAiClient}
					label={field.label}
					description={field.description}
					serverName={placeTitle}
				/>
			);
		}

		if (field.key === 'dictation.openaiApiKey') {
			const hasDraft = dictationOpenAiKeyDraft.trim().length > 0;
			const canSaveKey = hasDraft && !isSavingDictationOpenAiKey;
			return (
				<>
					<Field
						label={field.label}
						type="password"
						value={dictationOpenAiKeyDraft}
						placeholder={
							dictationOpenAiKeyConfigured ? 'OpenAI API key saved' : 'sk-...'
						}
						autoComplete="off"
						spellCheck={false}
						onChange={setDictationOpenAiKeyDraft}
						onKeyDown={(event) => {
							if (event.key === 'Enter' && canSaveKey) {
								event.preventDefault();
								void saveDictationOpenAiKey();
							}
						}}
						help={`${field.description} ${
							dictationOpenAiKeyConfigured ? 'A key is saved.' : 'No key is saved.'
						}`}
						{...(dictationOpenAiKeyError
							? { error: dictationOpenAiKeyError }
							: {})}
					/>
					<Actions>
						<Button
							busy={isSavingDictationOpenAiKey}
							off={!hasDraft}
							onClick={() => void saveDictationOpenAiKey()}
						>
							Save key
						</Button>
						<Button
							kind="danger"
							off={!dictationOpenAiKeyConfigured || isSavingDictationOpenAiKey}
							onClick={() =>
								void confirm({
									title: 'Delete the OpenAI API key?',
									body: `The key saved on ${placeTitle} is deleted, and dictation with OpenAI stops until a key is saved again. This cannot be undone.`,
									verb: 'Delete',
								}).then((yes) => {
									if (yes) void clearDictationOpenAiKey();
								})
							}
						>
							Delete key…
						</Button>
					</Actions>
				</>
			);
		}

		if (field.key === 'dictation.microphoneDeviceId') {
			return renderDictationMicrophoneControl(field, value);
		}

		if (field.key.startsWith('keyboardShortcuts.')) {
			const command = field.key.replace('keyboardShortcuts.', '') as AppCommand;
			const normalizedValue = normalizeAccelerator(String(value));
			const isDefault = normalizedValue === defaultKeyboardShortcuts[command];
			const listening = listeningShortcutKey === field.key;
			const displayValue = normalizedValue
				? getCommandShortcutLabel(
						draft.keyboardShortcuts,
						command,
						navigator.platform.toLowerCase().includes('mac'),
					)
				: 'Not set';
			const conflict = normalizedValue
				? Object.entries(draft.keyboardShortcuts).find(
						([otherCommand, otherValue]) =>
							otherCommand !== command &&
							normalizeAccelerator(otherValue) === normalizedValue,
					)
				: null;

			const detail = conflict
				? `Also used by ${appCommandMetadata.find(({ command: other }) => other === conflict[0])?.title ?? conflict[0]}`
				: field.description;

			return (
				<Row
					title={field.label}
					wrap
					selected={listening}
					detail={
						listening ? (
							<span
								id={shortcutRecordingInstruction}
								className="settings-shortcut-instruction"
							>
								<span className="settings-shortcut-instruction-mouse">
									Press a key combination, or Esc to cancel.
								</span>
								<span className="settings-shortcut-instruction-touch">
									Press keys on a connected keyboard.
								</span>
							</span>
						) : detail
					}
					value={listening ? undefined : displayValue}
					data-shortcut={String(value)}
					data-shortcut-listening={listening ? 'true' : undefined}
					data-shortcut-conflict={conflict ? 'true' : undefined}
					action={
						<>
							<Button
								kind="quiet"
								ref={listening ? shortcutRecordingButton : undefined}
								aria-describedby={
									listening ? shortcutRecordingInstruction : undefined
								}
								onClick={
									listening
										? cancelShortcutRecording
										: () => setListeningShortcutKey(field.key)
								}
							>
								{listening ? 'Cancel' : 'Record'}
							</Button>
							{!listening && (
								<MenuButton
									icon="more"
									label={`${field.label} shortcut`}
									items={[
										{
											id: 'clear',
											label: 'Clear shortcut',
											onSelect: () => void updateShortcut(field.key, ''),
										},
										{
											id: 'reset',
											label: 'Reset to default',
											...(isDefault ? { off: 'This is the default.' } : {}),
											onSelect: () => resetShortcut(field),
										},
									]}
								/>
							)}
						</>
					}
				/>
			);
		}

		if (
			field.key === 'aiTabMetadata.title.codexModel' ||
			field.key === 'aiTabMetadata.note.codexModel' ||
			field.key === 'gitPushAgent.codexModel'
		) {
			return renderCodexModelControl(field, value);
		}

		if (
			field.key === 'aiTabMetadata.title.claudeCodeModel' ||
			field.key === 'aiTabMetadata.note.claudeCodeModel' ||
			field.key === 'gitPushAgent.claudeCodeModel'
		) {
			return renderClaudeCodeModelControl(field, value);
		}

		switch (field.input) {
			case 'boolean':
				return (
					<SwitchRow
						label={field.label}
						detail={field.description}
						checked={Boolean(value)}
						onChange={(next) => void updateField(field, next)}
					/>
				);
			case 'select':
				return (
					<Choice
						label={field.label}
						value={String(value)}
						options={field.options ?? []}
						onChange={(next) => void updateField(field, next)}
						help={field.description}
					/>
				);
			case 'number':
				return (
					<Field
						label={field.label}
						type="number"
						inputMode="decimal"
						min={field.min}
						max={field.max}
						step={field.step}
						{...(field.min === undefined || field.max === undefined
							? {}
							: {
									range: {
										min: field.min,
										max: field.max,
										...(field.step === undefined ? {} : { step: field.step }),
									},
								})}
						value={String(value)}
						onChange={(next) => void updateField(field, Number(next))}
						help={field.description}
					/>
				);
			case 'text': {
				const problem = field.validate?.(draft);
				return (
					<Field
						label={field.label}
						value={String(value)}
						placeholder={field.placeholder}
						onChange={(next) => void updateField(field, next)}
						help={field.description}
						{...(problem === undefined ? {} : { error: problem })}
					/>
				);
			}
			case 'textarea':
				return (
					<Field
						label={field.label}
						rows={10}
						mono
						value={String(value)}
						placeholder={field.placeholder}
						spellCheck={false}
						onChange={(next) => void updateField(field, next)}
						help={field.description}
					/>
				);
			case 'color': {
				const stringValue = String(value);
				const isTabThemeHue = isTabThemeHueValue(stringValue);
				const tabHueBrightness = getTabThemeHueBrightness(stringValue);
				const defaultValue = String(
					getDefaultValueAtPath(field.key) || '#000000',
				);
				const fallbackValue =
					isTabThemeHueValue(defaultValue)
						? getTerminalThemeColorFallback(
								field.key.replace(/^(?:light)?theme\./iu, ''),
								field.key.startsWith('lightTheme.') ? 'lightTheme' : 'theme',
							)
						: defaultValue;
				const colorValue = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(
					stringValue,
				)
					? stringValue
					: fallbackValue;

				return (
					<>
						<Choice
							label={field.label}
							value={isTabThemeHue ? TAB_THEME_HUE_COLOR_VALUE : 'custom'}
							options={[
								{
									value: 'custom',
									label: 'Custom colour',
									mark: (
										<span
											className="settings-color-chip"
											style={{ background: colorValue }}
											aria-hidden="true"
										/>
									),
								},
								{
									value: TAB_THEME_HUE_COLOR_VALUE,
									label: 'Tab theme hue',
									mark: (
										<span
											className="settings-color-chip settings-color-chip--hue"
											style={{ filter: `brightness(${tabHueBrightness / 60})` }}
											aria-hidden="true"
										/>
									),
								},
							]}
							onChange={(next) =>
								void updateField(
									field,
									next === TAB_THEME_HUE_COLOR_VALUE
										? TAB_THEME_HUE_COLOR_VALUE
										: colorValue,
								)
							}
							help={field.description}
						/>
						{isTabThemeHue ? (
							<Field
								label={`${field.label} brightness`}
								type="number"
								inputMode="numeric"
								range={{ min: 0, max: 100, step: 1 }}
								value={String(tabHueBrightness)}
								onChange={(next) =>
									void updateField(field, buildTabThemeHueValue(Number(next)))
								}
								help="From 0 to 100 percent."
							/>
						) : (
							<div className="settings-color-value">
								<Field
									label={`${field.label} value`}
									mono
									value={stringValue}
									onChange={(next) => void updateField(field, next)}
								/>
								<input
									className="settings-color-swatch"
									type="color"
									aria-label={`${field.label} picker`}
									value={colorValue.slice(0, 7)}
									onChange={(e) => void updateField(field, e.target.value)}
								/>
							</div>
						)}
					</>
				);
			}
			default:
				return null;
		}
	};

	useEffect(() => {
		if (!listeningShortcutKey) {
			return;
		}

		const onKeyDown = (event: KeyboardEvent) => {
			event.preventDefault();
			event.stopPropagation();

			if (event.key === 'Escape') {
				cancelShortcutRecording();
				return;
			}

			const nextAccelerator = acceleratorFromKeyboardEvent(
				event,
				navigator.platform.toLowerCase().includes('mac'),
			);
			if (!nextAccelerator) {
				return;
			}

			void updateShortcut(listeningShortcutKey, nextAccelerator);
			setListeningShortcutKey(null);
		};

		window.addEventListener('keydown', onKeyDown, true);
		return () => {
			window.removeEventListener('keydown', onKeyDown, true);
		};
	}, [cancelShortcutRecording, listeningShortcutKey, updateShortcut]);

	const previewShown = ['appearance', 'cursor', 'theme'].includes(activeCategoryId);
	const settingsPreview = !previewShown ? undefined : showPreview ? (
		<div className="settings-preview-dock" style={{ height: previewHeight }}>
			<div
				className="settings-preview-resizer"
				onPointerDown={handleResizePointerDown}
			/>
			<header className="settings-preview-header">
				<span>Live preview</span>
				<Button kind="quiet" onClick={() => setShowPreview(false)}>
					Hide
				</Button>
			</header>
			<TerminalPreview settings={themeForAppearance(draft, appearance)} />
		</div>
	) : (
		<div className="settings-preview-dock settings-preview-dock--closed">
			<Actions>
				<Button onClick={() => setShowPreview(true)}>Show live preview</Button>
			</Actions>
		</div>
	);

	const renderSettingsSection = (
		section: (typeof terminalSettingsSections)[number],
		heading: string = section.title,
	) => {
		const fields = section.fields.filter(isFieldVisible);
		return (
			<div
				key={section.id}
				id={`section-${section.id}`}
				data-settings-section={section.id}
			>
				<Section title={heading}>
					{section.id === 'shell-launch' ? (
						shellProfilesClient ? (
							<ShellProfilesSettings
								key={library.serverId}
								client={shellProfilesClient}
								discoveredShellLaunch={discoveredShellLaunch}
								serverIdentity={serverIdentity}
							/>
						) : (
							<Form card label={heading}>
								<EmptyState text="Connect to a server to manage shell profiles." />
							</Form>
						)
					) : null}
					{fields.length > 0 ? (
						<Form card label={heading}>
							{fields.map((field) => (
								<div key={field.key} data-settings-field={field.key}>
									{renderField(field)}
								</div>
							))}
							{section.id === 'keyboard-shortcuts' ? (
								<Actions>
									<Button onClick={() => void resetAllShortcuts()}>
										Reset all shortcuts
									</Button>
								</Actions>
							) : null}
							{section.id === 'diagnostics' && diagnosticsFolder !== undefined ? (
								<ServerDiagnosticsNote folder={diagnosticsFolder} />
							) : null}
							{section.categoryId === 'updates' && placeKind === 'device' ? (
								<DeviceUpdatesNote deviceName={deviceName} />
							) : null}
						</Form>
					) : null}
					{section.id === 'status-bar' ? (
						<StatusBarItemsSetting
							value={draft.statusBarItems}
							onChange={(next) =>
								void saveDraft({ ...draftRef.current, statusBarItems: next })
							}
						/>
					) : null}
					{section.id === 'file-viewer-refresh'
						? renderCustomFileExtensionDefaults()
						: null}
					{section.id === 'remote-access-metrics' &&
					applicationClient !== undefined ? (
						<ConnectionMetricsSettings
							client={applicationClient}
							enabled={draft.remoteAccess.connectionMetrics}
						/>
					) : null}
				</Section>
				{section.id === 'terminay-mcp' && connectedServersClient !== undefined ? (
					<ConnectedMcpServersSettings client={connectedServersClient} />
				) : null}
			</div>
		);
	};

	/** A place's categories, in sidebar order, while no search is active. */
	const categoryIdsFor = (kind: SettingsPlaceKind): string[] => {
		const sections = kind === 'device' ? DEVICE_SECTIONS : SERVER_SECTIONS;
		const ids = [
			...terminalSettingsCategories.map((category) => category.id as string),
			'servers',
			'sync',
			'macros',
			'workflows',
			'bots',
			'extensions',
			'import-export',
		]
			.filter((id, index, all) => all.indexOf(id) === index)
			.filter((id) => categoryBelongsToPlace(id, kind, { desktop }, sections))
			.filter((id) => (id !== 'remote' && id !== 'servers') || renderRemoteAccess !== undefined)
			.filter(
				(id) =>
					id !== 'sync' ||
					accountHost !== undefined ||
					openAccountPage !== undefined,
			)
			.filter(
				(id) =>
					id !== 'macros' ||
					macroSettingsClient !== undefined ||
					selectedServer?.unavailable !== undefined,
			)
			.filter((id) => id !== 'workflows' || applicationClient !== undefined)
			.filter((id) => id !== 'bots' || renderServerBots !== undefined)
			.filter((id) => id !== 'diagnostics' || serverDiagnostics)
			.filter((id) => !(id === 'updates' && kind === 'server' && renderServerUpdates === undefined));
		return groupSettingsCategories(ids.map((id) => ({ id, label: id }))).flatMap((group) =>
			group.categories.map((category) => category.id),
		);
	};

	/** Moves to another place, keeping the category when that place has it. */
	const selectPlace = (placeId: string) => {
		if (placeId === selectedPlaceId) return;
		void confirmLeave().then((proceed) => {
			if (!proceed) return;
			const nextKind: SettingsPlaceKind = placeId === DEVICE_PLACE_ID ? 'device' : 'server';
			const next = categoryAfterPlaceChange(activeCategoryId, categoryIdsFor(nextKind));
			if (next !== undefined) setActiveCategoryId(next as CategoryId);
			setPlaceKind(nextKind);
			setNarrowStage('sidebar');
			if (nextKind === 'server' && placeId !== places.selectedServerId)
				places.onSelectServer(placeId);
		});
	};

	/** Connect a server: this device's Servers list with its Add server form open. */
	const connectServer = () => {
		void confirmLeave().then((proceed) => {
			if (!proceed) return;
			setPlaceKind('device');
			setQuery('');
			setActiveCategoryId('servers');
			setNarrowStage('detail');
			setAddServerRequest((count) => count + 1);
		});
	};

	// The selected server detaching leaves its place: Settings moves to this
	// device rather than quietly showing another server.
	const serverPlaceKey = serverPlaceIds.join('\n');
	const previousServerPlaceId = useRef(selectedServerPlaceId);
	useEffect(() => {
		const previous = previousServerPlaceId.current;
		previousServerPlaceId.current = selectedServerPlaceId;
		if (placeKind !== 'server' || awaitingServers) return;
		if (
			leavesServerPlace({
				...(previous === undefined ? {} : { previousServerPlaceId: previous }),
				serverPlaceIds,
			})
		)
			setPlaceKind('device');
	}, [serverPlaceKey, selectedServerPlaceId, awaitingServers]);

	// The first servers to attach settle where a waiting request opens. If none
	// attaches in time, Settings opens on this device instead.
	useEffect(() => {
		if (!awaitingServers) return undefined;
		if (serverPlaceIds.length > 0) {
			const opening = openingPlace(serverPlaceIds, places.activeServerId);
			setAwaitingServers(false);
			setActiveCategoryId(opening.categoryId);
			if (opening.placeId === DEVICE_PLACE_ID) {
				setPlaceKind('device');
				return undefined;
			}
			setPlaceKind('server');
			if (opening.placeId !== places.selectedServerId) places.onSelectServer(opening.placeId);
			return undefined;
		}
		const timer = window.setTimeout(() => {
			setAwaitingServers(false);
			setPlaceKind('device');
		}, 10_000);
		return () => window.clearTimeout(timer);
	}, [awaitingServers, serverPlaceKey]);

	// A category the place does not have is replaced by the place's first.
	const placeCategoryKey = categoryIdsFor(placeKind).join('\n');
	useEffect(() => {
		if (normalizedQuery || awaitingServers) return;
		const ids = placeCategoryKey.split('\n').filter((id) => id.length > 0);
		if (ids.length === 0 || ids.includes(activeCategoryId)) return;
		const next = categoryAfterPlaceChange(activeCategoryId, ids);
		if (next !== undefined) setActiveCategoryId(next as CategoryId);
	}, [activeCategoryId, normalizedQuery, placeCategoryKey, awaitingServers]);

	// Settings reopens where it was left.
	useEffect(() => {
		writeLastPlace({ placeId: selectedPlaceId, categoryId: activeCategoryId });
	}, [activeCategoryId, selectedPlaceId]);

	// Device settings stay readable and editable while the server cannot
	// answer: they come from this device's own store.
	useEffect(() => {
		if (placeKind !== 'device' || settingsError === null) return undefined;
		const readDevice = settingsClient.getDevice;
		if (readDevice === undefined) return undefined;
		let current = true;
		void readDevice
			.call(settingsClient)
			.then((device) => {
				if (!current) return;
				const observed = device as TerminalSettings;
				draftRef.current = observed;
				setDraft(observed);
			})
			.catch(() => undefined);
		return () => {
			current = false;
		};
	}, [placeKind, settingsClient, settingsError]);

	// Another server's extensions never stand in for this one's.
	useEffect(() => {
		setKnownExtensions(undefined);
	}, [applicationClient]);

	const leavePrompt =
		leaveRequest === null ? undefined : (
			<InPageWindow
				kind={{ resizable: false, width: 420 }}
				name="settings-leave"
				title="Not saved"
				onClose={() => settleLeave('keep')}
			>
				<div className="settings-leave-prompt" role="alertdialog" aria-labelledby="settings-leave-title">
					<h2 id="settings-leave-title">
						{macroEditor.isDirty && workflowEditor.isDirty
							? 'Discard changes to your macros and workflows?'
							: macroEditor.isDirty
								? 'Discard changes to your macros?'
								: 'Discard changes to your workflows?'}
					</h2>
					<p>
						{[
							...macroEditor.problems,
							macroEditor.refusal,
							...workflowEditor.problems,
							workflowEditor.refusal,
							'These changes could not be saved, and are lost if you leave now.',
						]
							.filter((text) => text !== undefined)
							.join(' ')}
					</p>
					<DialogActions>
						<Button autoFocus onClick={() => settleLeave('keep')}>
							Keep editing
						</Button>
						<Button kind="danger-filled" onClick={() => settleLeave('discard')}>
							Discard
						</Button>
					</DialogActions>
				</div>
			</InPageWindow>
		);

	const statusText = isSaving
		? 'Saving…'
		: saveError
			? 'Not saved'
			: isLoading
				? 'Loading…'
				: 'Saved';

	const libraryStatus = (editor: {
		isReady: boolean;
		loadError: Error | null;
		statusText: string;
	}) => (editor.isReady ? editor.statusText : editor.loadError === null ? 'Loading…' : '');

	const openCategory = (categoryId: string) => {
		setActiveCategoryId(categoryId as CategoryId);
		setQuery('');
		if (categoryId === 'extensions') {
			setActiveSectionId(categoryId);
			return;
		}
		const firstSection = placedSections.find(
			(s) => s.categoryId === categoryId,
		);
		if (firstSection) {
			setActiveSectionId(firstSection.id);
			setTimeout(() => scrollToSection(firstSection.id), 0);
		}
	};

	/** Opens a collection category with one of its items selected. */
	const openCollectionItem = (
		categoryId: 'macros' | 'workflows' | 'servers' | 'extensions',
		itemId: string,
	) => {
		openCategory(categoryId);
		setNarrowStage('detail');
		if (categoryId === 'macros') macroEditor.selectMacro(itemId);
		else if (categoryId === 'workflows') workflowEditor.select(itemId);
		else selectCollectionItem(categoryId, itemId);
	};

	const rail = (
		<SettingsPlacesRail
			deviceName={deviceName}
			servers={places.servers}
			selectedId={selectedPlaceId}
			deviceId={DEVICE_PLACE_ID}
			onSelect={selectPlace}
			onConnectServer={connectServer}
		/>
	);
	const placeTitle = placeKind === 'device' ? deviceName : (selectedServer?.name ?? serverIdentity);
	const serverUnavailable = placeKind === 'server' ? selectedServer?.unavailable : undefined;
	const placeSubtitle =
		placeKind === 'device' ? places.deviceSubtitle : selectedServer?.subtitle;
	// What a search found: everything the results page draws. The settings
	// shown, the collection items, and the pages that are not settings fields.
	const shownCategoryIds = new Set<string>(displayedCategories.map((category) => category.id));
	const matchCount =
		(shownCategoryIds.has('extensions') ? 1 : 0) +
		(shownCategoryIds.has('bots') ? 1 : 0) +
		(shownCategoryIds.has('updates') && placeKind === 'server' ? 1 : 0) +
		filteredSections
			.filter(
				(section) =>
					shownCategoryIds.has(section.categoryId) &&
					!(section.categoryId === 'updates' && placeKind === 'server'),
			)
			.reduce((count, section) => count + section.fields.filter(isFieldVisible).length, 0) +
		macroMatches.length +
		workflowMatches.length +
		serverMatches.length +
		extensionMatches.length;
	const renderShell = (
		children: ReactNode,
		parts?: Omit<SettingsCategoryParts, 'detail'>,
		page?: Readonly<{
			/** Names a page that belongs to no category. */
			title?: string;
			/** The page is built from design-system parts. */
			ownEdge?: boolean;
		}>,
	) => (
		<SharedSettingsRouteBody
			title={placeTitle}
			{...(placeSubtitle === undefined ? {} : { subtitle: placeSubtitle })}
			rail={rail}
			{...(normalizedQuery
				? { matchCount }
				: {
						scopeLine: placeScopeLine({
							place: placeKind,
							categoryId: activeCategoryId,
							deviceName,
							serverName: placeTitle,
						}),
					})}
			query={query}
			categories={[]}
			categorySections={
				serverUnavailable === undefined && !awaitingServers ? categoryGroups : []
			}
			activeCategoryId={activeCategoryId}
			status={
				normalizedQuery
					? statusText
					: activeCategoryId === 'macros'
						? serverUnavailable === undefined
							? libraryStatus(macroEditor)
							: ''
						: activeCategoryId === 'workflows'
							? workflowSettings.unavailable === undefined
								? libraryStatus(workflowEditor)
								: ''
							: statusText
			}
			{...(saveError === null
				? {}
				: {
						problem: `${saveErrorSubject ?? 'The setting is back at its saved value.'} ${saveError}`,
					})}
			modal={leavePrompt}
			onQueryChange={setQuery}
			onCategorySelect={openCategory}
			onResetAll={
				// A server that cannot answer yet is offered nothing to do.
				serverUnavailable !== undefined ||
				awaitingServers ||
				activeCategoryId === 'extensions' ||
				activeCategoryId === 'macros' ||
				activeCategoryId === 'workflows' ||
				activeCategoryId === 'bots' ||
				activeCategoryId === 'remote' ||
				activeCategoryId === 'servers' ||
				activeCategoryId === 'import-export' ||
				(activeCategoryId === 'updates' && placeKind === 'server')
					? undefined
					: () => void resetAll()
			}
			resetLabel="Reset to defaults…"
			{...(parts === undefined
				? page?.title === undefined
					? {}
					: { detailTitle: page.title }
				: {
						listColumn: parts.list,
						...(parts.listActions === undefined
							? {}
							: { listActions: parts.listActions }),
						...(parts.empty === undefined ? {} : { listEmpty: parts.empty }),
						detailTitle: parts.detailTitle,
						...(parts.detailActions === undefined
							? {}
							: { detailActions: parts.detailActions }),
						...(parts.itemOpen === undefined
							? {}
							: { itemOpen: parts.itemOpen }),
					})}
			{...(page?.ownEdge ? { ownEdge: true } : {})}
			contentRef={contentRef}
			preview={settingsPreview}
			stage={narrowStage}
			onStageChange={setNarrowStage}
		>
			{children}
		</SharedSettingsRouteBody>
	);

	if (awaitingServers) {
		return renderShell(
			<div data-settings-awaiting-servers="true">
				<Placeholder rows={4} waitingFor="Connecting to the server" />
			</div>,
			undefined,
			{ title: 'Connecting', ownEdge: true },
		);
	}

	// A server that cannot answer shows its state, and is asked nothing.
	if (serverUnavailable !== undefined) {
		return renderShell(
			<Banner
				title={
					serverUnavailable === 'incompatible'
						? `${placeTitle} runs a version this app cannot talk to`
						: serverUnavailable === 'unreachable'
							? `${placeTitle} cannot be reached`
							: `${placeTitle} is reconnecting`
				}
				detail={
					serverUnavailable === 'incompatible'
						? 'Upgrade it or this app, then its settings appear here.'
						: serverUnavailable === 'unreachable'
							? 'Its settings appear here once it reconnects.'
							: 'Its settings appear here once it is back.'
				}
				data={{ 'data-settings-server-unavailable': serverUnavailable }}
			/>,
			undefined,
			{ title: 'Server unavailable', ownEdge: true },
		);
	}

	// On a phone's list of categories no category is shown, so every category
	// draws the shell from this one place: typing a search there must not
	// remount the shell and its field under the user's fingers.
	const showsCategory = narrowStage !== 'sidebar';

	if (!normalizedQuery && showsCategory && activeCategoryId === 'macros' && macrosAvailable) {
		return (
			<MacrosCategory
				editor={macroEditor}
				render={({ detail, ...parts }) => renderShell(detail, parts, { ownEdge: true })}
			/>
		);
	}

	if (
		!normalizedQuery &&
		activeCategoryId === 'import-export' &&
		importExportAvailable
	) {
		return renderShell(<ImportExportCategory />, undefined, { ownEdge: true });
	}

	if (!normalizedQuery && showsCategory && activeCategoryId === 'workflows' && workflowsAvailable) {
		return (
			<WorkflowsCategory
				editor={workflowEditor}
				{...(workflowSettings.unavailable === undefined
					? {}
					: { unavailable: workflowSettings.unavailable })}
				render={({ detail, ...parts }) => renderShell(detail, parts, { ownEdge: true })}
			/>
		);
	}

	if (
		!normalizedQuery &&
		showsCategory &&
		activeCategoryId === 'servers' &&
		placeKind === 'device' &&
		renderRemoteAccess !== undefined
	) {
		return (
			<>
				{renderRemoteAccess({
					part: 'servers',
					addRequest: addServerRequest,
					exposureLabel: serverIdentity,
					...(selectionFor('servers') === undefined
						? {}
						: { selectedId: selectionFor('servers') }),
					onSelect: (id) => selectCollectionItem('servers', id),
					render: ({ detail, list, ...parts }) =>
						renderShell(detail, { list, ...parts }, { ownEdge: true }),
				})}
			</>
		);
	}

	if (
		!normalizedQuery &&
		showsCategory &&
		activeCategoryId === 'remote' &&
		placeKind === 'server' &&
		renderRemoteAccess !== undefined
	) {
		const trustedCount = remoteStatus?.pairedDevices.length ?? 0;
		return (
			<>
				{renderRemoteAccess({
					part: 'exposure',
					exposureLabel: serverIdentity,
					exposureStatus: remoteStatus?.isRunning
						? `Exposed · ${trustedCount} trusted`
						: 'Not exposed',
					exposureActive: remoteStatus?.isRunning === true,
					exposureDetail: (
						<>
							{accountHost !== undefined && ownServerPlaced ? (
								<AccountAccessSection account={accountHost} />
							) : null}
							{filteredSections
								.filter((section) => section.categoryId === 'remote')
								.map((section) => renderSettingsSection(section))}
						</>
					),
					selectedId: REMOTE_ACCESS_EXPOSURE_ID,
					onSelect: () => {},
					render: ({ detail }) => renderShell(detail, undefined, { ownEdge: true }),
				})}
			</>
		);
	}

	const onHarnessSwitchChange = (key: string, enabled: boolean) => {
		const current = draftRef.current;
		// Committed before it shows, like a shortcut: closing Settings
		// must not abandon a switch that only looked saved.
		void saveDraft(
			{
				...current,
				agentIntegration: {
					...current.agentIntegration,
					harnesses: {
						...current.agentIntegration.harnesses,
						[key]: enabled,
					},
				},
			},
			false,
		);
	};

	if (!normalizedQuery && showsCategory && activeCategoryId === 'extensions') {
		return (
			<ExtensionSettingsSection
				applicationClient={applicationClient}
				serverName={serverIdentity}
				harnessSwitches={draft.agentIntegration.harnesses}
				onHarnessSwitchChange={onHarnessSwitchChange}
				collection={{
					...(selectionFor('extensions') === undefined
						? {}
						: { selectedId: selectionFor('extensions') }),
					onSelect: (id) => selectCollectionItem('extensions', id),
					onExtensionsChange: setKnownExtensions,
					render: ({ detail, ...parts }) =>
						renderShell(detail, parts, { ownEdge: true }),
				}}
			/>
		);
	}

	const itemResult = (
		key: string,
		title: string,
		categoryLabel: string,
		open: () => void,
	) => (
		<Row
			key={key}
			title={title}
			detail={categoryLabel}
			end="next"
			onPress={open}
			data-settings-result={key}
		/>
	);

	return renderShell(
		<>
			{normalizedQuery && matchCount === 0 ? (
				<EmptyState
					text="No settings match."
					action={{ label: 'Clear search', kind: 'outlined', onPress: () => setQuery('') }}
				/>
			) : null}
			{normalizedQuery &&
			(macroMatches.length > 0 ||
				workflowMatches.length > 0 ||
				serverMatches.length > 0 ||
				extensionMatches.length > 0) ? (
				<Section title="Items">
					{macroMatches.map((macro) =>
						itemResult(`macro:${macro.id}`, macro.title, 'Macros', () =>
							openCollectionItem('macros', macro.id),
						),
					)}
					{workflowMatches.map((template) =>
						itemResult(`workflow:${template.id}`, template.name, 'Workflows', () =>
							openCollectionItem('workflows', template.id),
						),
					)}
					{serverMatches.map((profile) =>
						itemResult(`server:${profile.id}`, profile.label, 'Servers', () =>
							openCollectionItem('servers', profile.id),
						),
					)}
					{extensionMatches.map((extension) =>
						itemResult(`extension:${extension.id}`, extension.displayName, 'Extensions', () =>
							openCollectionItem('extensions', extension.id),
						),
					)}
				</Section>
			) : null}
			{displayedCategories.some((category) => category.id === 'extensions') ? (
				<ExtensionSettingsSection
					applicationClient={applicationClient}
					serverName={serverIdentity}
					harnessSwitches={draft.agentIntegration.harnesses}
					onHarnessSwitchChange={onHarnessSwitchChange}
				/>
			) : null}
			{displayedCategories.map((cat) => {
				if (cat.id === 'extensions' || cat.id === 'macros' || cat.id === 'workflows')
					return null;
				// A server's Bots page is its container engine, not settings fields.
				if (cat.id === 'bots') return <div key={cat.id}>{renderServerBots?.()}</div>;
				if (cat.id === 'sync')
					return (
						<div key={cat.id}>
							{accountHost !== undefined ? (
								<AccountSyncPanel
									account={accountHost}
									profiles={savedServers}
									{...(selectServer === undefined
										? {}
										: { openServer: selectServer })}
								/>
							) : openAccountPage !== undefined ? (
								<AccountElsewherePanel open={openAccountPage} />
							) : null}
						</div>
					);
				// A server's Updates page is its release track, not settings fields.
				if (cat.id === 'updates' && placeKind === 'server')
					return (
						<div key={cat.id}>
							{renderServerUpdates?.({
								openDeviceUpdates: () => selectPlace(DEVICE_PLACE_ID),
							})}
						</div>
					);
				const sections = filteredSections.filter(
					(s) => s.categoryId === cat.id,
				);
				if (sections.length === 0) return null;
				// Search lists every category at once, so each section names its own.
				const renderSection = (section: (typeof sections)[number]) =>
					renderSettingsSection(
						section,
						normalizedQuery ? `${cat.label} › ${section.title}` : section.title,
					);
				if (cat.id === 'updates')
					return (
						<div key={cat.id}>
							{sections.map(renderSection)}
							<DeviceUpdateVersions channel={draft.updateChannel} />
						</div>
					);

				return <div key={cat.id}>{sections.map(renderSection)}</div>;
			})}
		</>,
		undefined,
		{ ownEdge: true, ...(normalizedQuery ? { title: 'Search results' } : {}) },
	);
}
