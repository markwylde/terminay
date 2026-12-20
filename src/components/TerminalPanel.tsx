import type {
	ActivityClient,
	AgentStatusClient,
	FileObservationClient,
	FileViewerClient,
	RecordingsClient,
	TerminalClientIdentity,
	TerminalPanelAttachment,
	TerminalPresentationState,
	TerminalRecoveryAttemptOutcome,
	TerminalStreamEvent,
	TerminalStreamSkipEvent,
	TerminayClient,
	TerminayGitClient,
} from '@terminay/client-core';
import { presentationRefusalSkip } from './terminalPresentationRefusal';
import {
	isRecoverableSkip,
	TERMINAL_FILE_DROP_CAPABILITY,
	TERMINAL_OPEN_PATH_CAPABILITY,
	TerminalOpenPathError,
	TerminalRecoveryController,
	TerminayTerminalClient,
	TerminayTerminalPanelClient,
} from '@terminay/client-core';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import type { IBufferRange, ILinkHandler } from '@xterm/xterm';
import { Terminal } from '@xterm/xterm';
import type { IDockviewPanelProps } from 'dockview-react';
import { Button, Icon, IconButton } from '@terminay/design-system';
import type { TerminalPathQuoting } from '@terminay/protocol';
import {
	ClipboardPaste,
	Copy,
	ExternalLink,
	FileText,
	Globe,
	KeyboardOff,
	Link,
	Lock,
	MonitorSmartphone,
} from 'lucide-react';
import type {
	ClipboardEvent as ReactClipboardEvent,
	CSSProperties,
	PointerEvent as ReactPointerEvent,
} from 'react';
import {
	createContext,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { LONG_PRESS_MOVE_THRESHOLD_PX } from '../hooks/useLongPress';
import { useTerminalSettings } from '../hooks/useTerminalSettings';
import {
	canReadTerminalClipboard,
	canUseDesktopTerminalClipboard,
	desktopClipboardUploadRoute,
	openExternalUrl,
	readTerminalClipboard,
	resolveDesktopDroppedFilePath,
	writeClipboardText,
} from '../host/nativeActions';
import { subscribeTerminalZoom } from '../host/nativeEvents';
import {
	useConnections,
	useServerConnection,
} from '../shared/connections/ConnectionsContext';
import { isConnectionReconnecting } from '../shared/connections/connectionRegistry';
import { isEditTabAwaitingInput } from '../shared/editTabInputHold';
import { recordRendererDiagnostic } from '../shared/rendererDiagnostics';
import { isTouchTextSelectionEnabled } from '../shared/touchTextSelectionPreference';
import type { TerminalTitleStore } from '../shared/TerminalTitleStore';
import type { WorkspaceSnapshotStore } from '../shared/WorkspaceSnapshotStore';
import { formatBracketedPaste } from '../terminalInput';
import {
	buildTerminalOptions,
	resolveTerminalTheme,
	themeForAppearance,
} from '../terminalSettings';
import type { TerminalSettings } from '../types/settings';
import { ContextMenu } from './ContextMenu';
import type { DictationOverlayProps } from './DictationOverlay';
import { DictationOverlay } from './DictationOverlay';
import { useTerminalMcpApprovals } from '../workspace/mcpApprovals/useServerMcpApprovals';
import { McpApprovalStrip } from './McpApprovalStrip';
import { registerAppWindowPane } from '../workspace/appWindows/appWindowPanes';
import { isLocalConnection } from '../workspace/serverUpgradeModel';
import { appWindowPaneKey } from '../workspace/appWindows/useServerAppWindows';
import { useTerminalWorkflow } from '../workspace/workflows/useServerWorkflows';
import { useOpenWorkflow } from '../workspace/workflows/WorkflowSwitcher';
import { WorkflowDrawer } from '../workspace/workflows/WorkflowDrawer';
import {
	WorkflowPanel,
	workflowRailWidth,
} from '../workspace/workflows/WorkflowPanel';
import { metroLayout } from '../workspace/workflows/workflowGraph';
import {
	drawerLayout,
	overlayWidth,
	panelLayout,
	reservedHeight,
	reservedWidth,
	tabSummary,
	WORKFLOW_RAIL_WIDTH,
} from '../workspace/workflows/workflowPanelModel';
import {
	useWorkflowDrawerSetting,
	useWorkflowLayout,
	useWorkflowPanelNotes,
	useWorkflowPanelSetting,
	useWorkflowPanelWidth,
} from '../workspace/workflows/workflowPanelSetting';
import { useMarkWorkflowSeen } from '../workspace/workflows/workflowSeen';
import type { TerminalPanelParams } from './TerminalTab';
import {
	clearTerminalViewport,
	shouldClearTerminalForSession,
} from './terminalClearInteraction';
import { copyTerminalSelection } from './terminalClipboardInteraction';
import {
	isTerminalCopyShortcut,
	terminalClipboardShortcutLabels,
} from './terminalClipboardShortcuts';
import { createTerminalOsc52Handler } from './terminalOsc52';
import {
	droppedFileSources,
	escapeTerminalPathForShell,
	readTerminalDrop,
	shouldInterceptTerminalDrop,
	TerminalDropRefusedError,
	terminalDropPathText,
	type TerminalDroppedFileSource,
	type TerminalDroppedFileUploader,
	type TerminalDropItems,
	uploadTerminalDropFiles,
} from './terminalDropInteraction';
import { degradedTerminalBanner } from './degradedTerminalBanner';
import { endedTerminalNotice, replayEndedTerminal } from './endedTerminalReplay';
import { restoreTerminalCheckpoint } from './terminalCheckpointRestore';
import { holdsTerminalAttachment } from './terminalParking';
import { selectedPathCandidate } from './terminalSelectedPath';
import {
	formatTerminalExitNotice,
	isTerminalSessionEndedError,
} from './terminalExitInteraction';
import {
	shouldClaimCreatedTerminalFocus,
	shouldRestoreTerminalFocusAfterWindowActivation,
} from './terminalFocusInteraction';
import {
	createTerminalLinkInteraction,
	detectBrowserHandoffPlatform,
	platformBrowserUrl,
} from './terminalLinkInteraction';
import {
	advanceTerminalMobileModifier,
	applyTerminalMobileModifiers,
	consumeTerminalMobileModifiers,
	createTerminalTapSession,
	EMPTY_TERMINAL_MOBILE_MODIFIERS,
	hasTerminalMobileModifier,
	isTerminalMobileModifierTarget,
	shouldFocusTerminalForTouchPointer,
	shouldFocusTerminalForTouchStart,
	type TerminalMobileModifier,
	type TerminalMobileModifierLatch,
	type TerminalMobileModifiers,
} from './terminalMobileKeyboardInteraction';
import { suppressNonFiniteMouseReportCoords } from './terminalMouseReportCoords';
import { shouldInsertTerminalMultilineNewline } from './terminalMultilineInteraction';
import { shouldReturnFocusToTerminalFromNote } from './terminalNoteInteraction';
import {
	activateTerminalLinkAtTouch,
	activateTerminalTuiAtTouch,
	createTerminalTouchSelectionDriver,
	createTerminalTouchSelectionSession,
	touchSelectionCopyAnchor,
	type TouchSelectionPoint,
} from './terminalTouchSelectionInteraction';
import {
	isTerminalRetryActionable,
	type TerminalPanelBinding,
	TerminalPanelBindingFence,
} from './terminalPanelBindingFence';
import {
	isLargerThanOnePasteChunk,
	isTerminalPresentationOwnershipError,
	ServerTerminalInputQueue,
	type TerminalInputNotice,
	type TerminalPasteProgress,
} from './terminalPanelInputQueue';
import type { TerminalClipboardContents } from './terminalPasteInteraction';
import {
	browserPasteText,
	createTerminalPasteActivation,
	pasteDesktopClipboardForUpload,
	pasteOrMaterializeTerminalClipboard,
	pasteTerminalClipboard,
	readBrowserTerminalClipboard,
	readPasteEventClipboard,
	shouldClaimBrowserImagePaste,
	shouldHandleTerminalPasteShortcut,
	TERMINAL_PASTE_REFUSED_REASON,
} from './terminalPasteInteraction';
import { buildTerminalPresentationOptions } from './terminalPresentationInteraction';
import { useResolvedAppearance } from '../shared/appearance';
import { getTerminalScrollbackAction } from './terminalScrollbackInteraction';
import { isTerminalSearchShortcut } from './terminalSearchInteraction';
import {
	currentTerminalSwitcherModifier,
	getTerminalSwitcherDirection,
} from './terminalSwitcherInteraction';
import {
	type AttachTerminalWebglRendererResult,
	attachTerminalWebglRenderer,
	createTerminalWebglAddonOptions,
} from './terminalWebglRenderer';
import { resolveTerminalZoomedFontSize } from './terminalZoomInteraction';
import { isTerminalFocusHeld } from '../workspace/terminalFocusHold';

/**
 * Connection-scoped terminal authority supplied by a host shell. The client
 * must be stable for the lifetime of the connection so its attachment cursor
 * and reconnect high-water marks remain meaningful across panels.
 */
export interface TerminalPanelClientContextValue {
	readonly applicationClient?: TerminayClient;
	readonly client: TerminayTerminalClient;
	/** Optional canonical activity projection for this connection. It is kept
	 * separate from the panel stream so non-terminal routes can share it. */
	readonly activityClient?: ActivityClient;
	/** The notifications this connection's server publishes. Absent when the
	 * server does not publish them. */
	readonly notificationClient?: import('@terminay/client-core').NotificationClient;
	/** This connection's server's own upgrade status and request. Absent when
	 * the server does not publish one. */
	readonly serverUpgradeClient?: import('@terminay/client-core').ServerUpgradeClient;
	/** This connection's server's desktop. Absent when the server offers none. */
	readonly serverDesktopClient?: import('@terminay/client-core').ServerDesktopClient;
	/** Optional reduced server-owned agent projection for this connection. */
	readonly agentStatusClient?: AgentStatusClient;
	/** Authenticated connection-wide workspace projection. */
	readonly workspaceSnapshotStore?: WorkspaceSnapshotStore;
	/** What each terminal on this connection displays, published live by the
	 * server beside the workspace projection. */
	readonly terminalTitleStore?: TerminalTitleStore;
	/** Closes all connection-scoped subscriptions before the protocol transport. */
	readonly dispose?: () => Promise<void>;
	/** Server-backed catalog client shared with folder/file panels. */
	readonly fileViewerClient?: FileViewerClient;
	/** Server-owned project-scoped filesystem watch and folder-size events. */
	readonly fileObservationClient?: FileObservationClient;
	/** Server-owned project-scoped Documentation catalog. */
	readonly documentationClient?: import('@terminay/client-core').DocumentationClient;
	readonly mdxRuntimeClient?: import('@terminay/client-core').MdxRuntimeClient;
	readonly recordingsClient?: RecordingsClient;
	/** Server-owned Git/worktree and reviewed Quick Push commands. */
	readonly gitClient?: TerminayGitClient;
	readonly serverId: string;
	readonly projectId: string;
	readonly projectRoot?: string;
	/**
	 * Set when these panels belong to a linked folder, whose root is a worktree
	 * and not the project root. Services still bound to the project root are
	 * withheld from such a panel; see `projectRootFileServices`.
	 */
	readonly linkedFolderId?: string;
	readonly clientId: string;
	/** Host-owned display metadata for the authenticated current server. */
	readonly connectionLabel?: string;
	/** Stable action on the owning connection controller. It never captures a client. */
	readonly retryConnection?: () => void;
	readonly canRetryConnection?: () => boolean;
	/** Reports that this mounted panel rendered and attached the replacement client. */
	readonly reportConnectionHydrated?: () => void;
	readonly reportConnectionHydrationFailed?: (error: unknown) => void;
	/** Changes when a recovered connection needs a fresh workspace tree. */
	readonly connectionGeneration?: string;
	/** A terminal off screen holds no attachment on this connection: it is a
	 * network connection, and a hidden terminal's output is bytes nobody sees
	 * (ADR-0168). */
	readonly parkOffscreenTerminals?: boolean;
	readonly serverCapabilities?: readonly string[];
	/** Open a file as a tab of the folder these panels belong to. With a grant
	 * the tab is read-only and reads only that file (ADR-0160). */
	readonly openFileTab?: (
		path: string,
		options?: { readonly grantId?: string },
	) => void;
}

/** A short reason a selected path did not open. The server's own sentence
 * is used when it gave one. */
function openPathFailureMessage(error: unknown): string {
	if (error instanceof TerminalOpenPathError) {
		switch (error.code) {
			case 'open_path_not_found':
				return `Can't open it: no file at that path.`;
			case 'open_path_not_file':
				return `Can't open it: that path is a folder or a device, not a file.`;
			case 'open_path_unreadable':
				return `Can't open it: this server can't read that file.`;
			default:
				return `Can't open it: ${error.message}`;
		}
	}
	return `Can't open it: ${error instanceof Error ? error.message : String(error)}`;
}

export const TerminalPanelClientContext =
	createContext<TerminalPanelClientContextValue | null>(null);

/**
 * Whether the workspace holding this panel is the one on screen. A background
 * workspace stays mounted and laid out at full size, so a panel cannot tell
 * from its own box. Hosts that do not say are on screen.
 */
export const TerminalWorkspaceVisibleContext = createContext(true);

export type TerminalPanelClientResolution = {
	readonly panelClient?: TerminayTerminalPanelClient;
	readonly identity?: Pick<TerminalClientIdentity, 'serverId' | 'projectId'>;
	readonly clientId?: string;
};

/**
 * The terminal attachment only needs connection identity. Keep this deliberately
 * narrower than the workspace context: project-root and file-upload changes are
 * presentation concerns and must not reconnect an already mounted terminal.
 */
type TerminalPanelConnectionContext = Pick<
	TerminalPanelClientContextValue,
	| 'client'
	| 'serverId'
	| 'projectId'
	| 'clientId'
	| 'retryConnection'
	| 'canRetryConnection'
	| 'reportConnectionHydrated'
	| 'reportConnectionHydrationFailed'
>;

export function createReplaceableTerminalPanelClient(
	current: () => TerminayTerminalPanelClient | undefined,
): TerminayTerminalPanelClient {
	return new Proxy({} as TerminayTerminalPanelClient, {
		get: (_target, property) => {
			const delegate = current();
			if (delegate === undefined)
				throw new Error('The server terminal client is unavailable.');
			const value = Reflect.get(delegate, property);
			return typeof value === 'function' ? value.bind(delegate) : value;
		},
	});
}

/** Resolve panel params from canonical server context or an explicit moved /
 * embedded panel binding. There is no preload-owned terminal fallback. */
export function resolveTerminalPanelClient(
	params: Pick<
		TerminalPanelParams,
		'terminalPanelClient' | 'terminalClientIdentity' | 'terminalClientId'
	>,
	context: TerminalPanelConnectionContext | null,
	contextPanelClient?: TerminayTerminalPanelClient,
): TerminalPanelClientResolution {
	return {
		panelClient:
			params.terminalPanelClient ??
			contextPanelClient ??
			(context === null
				? undefined
				: new TerminayTerminalPanelClient(context.client)),
		identity:
			params.terminalClientIdentity ??
			(context === null
				? undefined
				: { serverId: context.serverId, projectId: context.projectId }),
		clientId: params.terminalClientId ?? context?.clientId,
	};
}

const OPEN_TERMINAL_SWITCHER_EVENT = 'terminay-open-terminal-switcher';
const DROP_FILE_EXPLORER_PATH_EVENT = 'terminay-drop-file-explorer-path';
const CLEAR_TERMINAL_EVENT = 'terminay-clear-terminal';
const COPY_TERMINAL_EVENT = 'terminay-copy-terminal';
/** A dropped path holding a control character is never inserted (#1015). */
const REFUSED_DROP_REASON = TERMINAL_PASTE_REFUSED_REASON;
export const TERMINAL_PANEL_INPUT_EVENT = 'terminay-terminal-panel-input';
export const TERMINAL_PANEL_OUTPUT_EVENT = 'terminay-terminal-panel-output';
export const TERMINAL_PANEL_EXIT_EVENT = 'terminay-terminal-panel-exit';
const TERMINAL_CONTEXT_MAX_LINES = 200;
/** A drop upload's progress as a whole percentage; an all-empty drop is done. */
/**
 * Whether keyboard focus is on the server-upgrade card. The workspace remounts
 * behind that card when the server returns, and a terminal taking focus then
 * would send the key meant for the card to the shell.
 */
function upgradeCardHasFocus(): boolean {
	return document.activeElement?.closest('[data-server-upgrade-modal]') != null;
}

function dropPercent(progress: {
	readonly sentBytes: number;
	readonly totalBytes: number;
}): number {
	if (progress.totalBytes === 0) return 100;
	return Math.round((progress.sentBytes / progress.totalBytes) * 100);
}

function mobileTerminalModifierKeyClassName(
	latch: TerminalMobileModifierLatch,
): string {
	const base = 'terminal-mobile-keyboard-accessory__key';
	if (latch === 'off') return base;
	const active = `${base} ${base}--active`;
	return latch === 'locked' ? `${active} ${base}--locked` : active;
}

/** The text an xterm link range covers, joining soft-wrapped rows. Ranges are
 * 1-based and their end column is inclusive. */
/** xterm's scrollbar width when its options do not set one. */
const XTERM_DEFAULT_SCROLLBAR_WIDTH = 14;

/**
 * The pixels of the terminal's root that hold no cell: the element's padding
 * and the scrollbar, exactly as the fit addon subtracts them.
 */
function terminalFitOverhead(terminal: Terminal): number {
	const showScrollbar = terminal.options.scrollbar?.showScrollbar ?? true;
	const scrollbar =
		terminal.options.scrollback === 0 || !showScrollbar
			? 0
			: (terminal.options.scrollbar?.width ?? XTERM_DEFAULT_SCROLLBAR_WIDTH);
	const element = terminal.element;
	if (element === undefined) return scrollbar;
	const style = getComputedStyle(element);
	return (
		scrollbar +
		(Number.parseInt(style.paddingLeft, 10) || 0) +
		(Number.parseInt(style.paddingRight, 10) || 0)
	);
}

function readBufferRangeText(terminal: Terminal, range: IBufferRange): string {
	const buffer = terminal.buffer.active;
	let text = '';
	for (let y = range.start.y; y <= range.end.y; y++) {
		const line = buffer.getLine(y - 1);
		if (!line) break;
		text += line.translateToString(
			true,
			y === range.start.y ? range.start.x - 1 : 0,
			y === range.end.y ? range.end.x : undefined,
		);
	}
	return text;
}

const BROWSER_HANDOFF_PLATFORM =
	typeof navigator === 'undefined' ? null : detectBrowserHandoffPlatform(navigator);
const TERMINAL_CONTEXT_MAX_CHARS = 20_000;
// Replay is base64 in a protocol header; leave room for the result envelope.
const MAX_INITIAL_SERVER_TERMINAL_REPLAY_BYTES = 32 * 1024;
const TERMINAL_RECOVERY_RETRY_DELAY_MS = 100;
const TERMINAL_RECOVERY_ATTEMPT_DEADLINE_MS = 15_000;
const TERMINAL_PTY_RESIZE_COALESCE_DELAY_MS = 250;
const REMOTE_TERMINAL_SCALE_PROPERTY = '--terminal-remote-scale';
const EMPTY_TERMINAL_ROOT_SIZE = { height: 0, width: 0 };

function reportTerminalRebindDiagnostic(
	sessionId: string,
	phase: 'started' | 'attached' | 'failed',
	error?: unknown,
): void {
	try {
		(
			globalThis as typeof globalThis & {
				__terminayTerminalRebindDiagnostic?: (
					event: Readonly<{ sessionId: string; phase: string; error?: string }>,
				) => void;
			}
		).__terminayTerminalRebindDiagnostic?.(
			Object.freeze({
				sessionId,
				phase,
				...(error === undefined
					? {}
					: { error: error instanceof Error ? error.message : String(error) }),
			}),
		);
	} catch {
		// Metadata-only diagnostics cannot affect terminal attachment lifecycle.
	}
}
/** Search highlights, drawn by xterm on its own canvas, for each palette. */
const SEARCH_OPTIONS = {
	dark: {
		incremental: true,
		decorations: {
			matchBackground: '#24415f',
			matchBorder: '#4db5ff',
			matchOverviewRuler: '#4db5ff',
			activeMatchBackground: '#ffd76a',
			activeMatchBorder: '#ffb11a',
			activeMatchColorOverviewRuler: '#ffb11a',
		},
	},
	light: {
		incremental: true,
		decorations: {
			matchBackground: '#cfe4ff',
			matchBorder: '#0969da',
			matchOverviewRuler: '#0969da',
			activeMatchBackground: '#ffd76a',
			activeMatchBorder: '#9a6700',
			activeMatchColorOverviewRuler: '#9a6700',
		},
	},
} as const;

function applyTerminalSettings(
	terminal: Terminal,
	settings: TerminalSettings,
	tabColor?: string,
	zoomLevel = 0,
) {
	Object.assign(
		terminal.options,
		buildTerminalPresentationOptions(settings, tabColor, zoomLevel),
	);
}

function updateTerminalGridMetadata(
	root: HTMLElement,
	cols: number,
	rows: number,
) {
	root.dataset.terminalCols = String(cols);
	root.dataset.terminalRows = String(rows);
}

function clearRemoteTerminalElementSize(root: HTMLElement, terminal: Terminal) {
	root.style.removeProperty(REMOTE_TERMINAL_SCALE_PROPERTY);

	if (!terminal.element) {
		return;
	}

	terminal.element.style.height = '';
	terminal.element.style.width = '';
}

function syncRemoteTerminalElementSize(root: HTMLElement, terminal: Terminal) {
	const element = terminal.element;
	if (!element) {
		return;
	}

	const screen = root.querySelector<HTMLElement>('.xterm-screen');
	const viewport = root.querySelector<HTMLElement>('.xterm-viewport');
	const measuredWidth =
		screen?.offsetWidth ??
		viewport?.offsetWidth ??
		screen?.getBoundingClientRect().width ??
		viewport?.getBoundingClientRect().width ??
		0;
	const measuredHeight =
		screen?.offsetHeight ??
		viewport?.offsetHeight ??
		screen?.getBoundingClientRect().height ??
		viewport?.getBoundingClientRect().height ??
		0;

	if (measuredWidth > 0) {
		element.style.width = `${Math.ceil(measuredWidth)}px`;
	}

	if (measuredHeight > 0) {
		element.style.height = `${Math.ceil(measuredHeight)}px`;
	}

	const availableWidth = root.clientWidth;
	const availableHeight = root.clientHeight;
	const scale =
		measuredWidth > 0 &&
		measuredHeight > 0 &&
		availableWidth > 0 &&
		availableHeight > 0
			? Math.min(
					1,
					availableWidth / measuredWidth,
					availableHeight / measuredHeight,
				)
			: 1;

	root.style.setProperty(REMOTE_TERMINAL_SCALE_PROPERTY, String(scale));
}

function applyRemoteTerminalSize(
	root: HTMLElement,
	terminal: Terminal,
	cols: number,
	rows: number,
	shouldSyncAfterFrame: () => boolean,
) {
	terminal.resize(cols, rows);
	updateTerminalGridMetadata(root, cols, rows);
	syncRemoteTerminalElementSize(root, terminal);
	window.requestAnimationFrame(() => {
		if (!shouldSyncAfterFrame()) {
			return;
		}

		syncRemoteTerminalElementSize(root, terminal);
	});
}

function getTerminalRootSize(root: HTMLElement) {
	return {
		height: Math.round(root.clientHeight),
		width: Math.round(root.clientWidth),
	};
}

function getRecentTerminalOutput(terminal: Terminal): string {
	const buffer = terminal.buffer.active;
	const startLine = Math.max(0, buffer.length - TERMINAL_CONTEXT_MAX_LINES);
	const lines: string[] = [];

	for (let lineIndex = startLine; lineIndex < buffer.length; lineIndex += 1) {
		const line = buffer.getLine(lineIndex);
		if (line) {
			lines.push(line.translateToString(true));
		}
	}

	return lines.join('\n').trim().slice(-TERMINAL_CONTEXT_MAX_CHARS);
}

export function TerminalPanel(props: IDockviewPanelProps<TerminalPanelParams>) {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const noteRef = useRef<HTMLTextAreaElement | null>(null);
	const xtermRootRef = useRef<HTMLDivElement | null>(null);
	const searchInputRef = useRef<HTMLInputElement | null>(null);
	const terminalRef = useRef<Terminal | null>(null);
	const fitAddonRef = useRef<FitAddon | null>(null);
	const searchAddonRef = useRef<SearchAddon | null>(null);
	const webglRendererRef = useRef<AttachTerminalWebglRendererResult | null>(
		null,
	);
	const webglCustomGlyphsRef = useRef<boolean | null>(null);
	const hoveredLinkRef = useRef<string | null>(null);
	// What the hovered link shows in the terminal. An OSC-8 hyperlink's text is
	// not its URL, and touch has no other way to copy it.
	const hoveredLinkTextRef = useRef<string | null>(null);
	const terminalPanelResizeRef = useRef<(cols: number, rows: number) => void>(
		() => {},
	);
	// A terminal off screen neither fits nor resizes its PTY: the shell would
	// redraw for a size nobody is looking at. What it owed is done on reveal.
	const isWorkspaceVisible = useContext(TerminalWorkspaceVisibleContext);
	const workspaceVisibleRef = useRef(isWorkspaceVisible);
	workspaceVisibleRef.current = isWorkspaceVisible;
	const deferFitRef = useRef<(force: boolean) => void>(() => {});
	const resumeDeferredFitRef = useRef<() => void>(() => {});
	// On a network connection a terminal off screen holds no attachment: it
	// keeps its emulator and rendered position, and resumes from there when it
	// is shown (ADR-0168). Hidden tabs and background workspaces stay mounted,
	// so being mounted says nothing about being seen.
	const [isPanelVisible, setIsPanelVisible] = useState(
		() => props.api.isVisible,
	);
	useEffect(() => {
		setIsPanelVisible(props.api.isVisible);
		const disposable = props.api.onDidVisibilityChange((event) =>
			setIsPanelVisible(event.isVisible),
		);
		return () => disposable.dispose();
	}, [props.api]);
	const terminalPresentationActionRef = useRef<() => Promise<void>>(() =>
		Promise.resolve(),
	);
	// Renews this attachment's own control lease. It never displaces another
	// holder; a controller whose timers were paused uses it before acting.
	const terminalPresentationRenewRef = useRef<() => Promise<void>>(() =>
		Promise.resolve(),
	);
	const pasteTerminalTextRef = useRef<(text: string) => void>(() => {});
	const cancelTerminalPasteRef = useRef<() => void>(() => {});
	// The drop upload in progress, which its Stop control aborts.
	const fileDropAbortRef = useRef<AbortController | null>(null);
	const mobileTerminalModifiersRef = useRef<TerminalMobileModifiers>(
		EMPTY_TERMINAL_MOBILE_MODIFIERS,
	);
	const mobileKeyboardViewportMaximumRef = useRef(0);
	const mobileKeyboardViewportWidthRef = useRef(0);
	const retryServerAttachmentRef = useRef<() => void>(() => {});
	const rebindServerAttachmentRef = useRef<
		(
			binding: Readonly<{
				client: TerminayTerminalPanelClient;
				clientId: string;
			}>,
		) => void
	>(() => {});
	const terminalPresentationControllerRef = useRef(false);
	// This belongs to the mounted xterm, rather than to a connection attempt.
	// A retry can therefore resume a display that still contains its prior bytes.
	const renderedPositionRef = useRef<number | null>(null);
	/**
	 * How this terminal serves a File drop (ADR-0113): Desktop's native path
	 * only when the terminal runs on this machine's own Local server; otherwise
	 * an upload to the terminal's server, when that server accepts one.
	 */
	const fileDropRouteRef = useRef<{
		readonly resolveNativePath: typeof resolveDesktopDroppedFilePath | undefined;
		readonly upload: TerminalDroppedFileUploader | undefined;
	}>({ resolveNativePath: undefined, upload: undefined });
	const browserClipboardContextRef = useRef<
		| Readonly<{
				client: TerminayTerminalClient;
				identity: TerminalClientIdentity;
		  }>
		| undefined
	>(undefined);
	const tabColorRef = useRef(props.params.color);
	const zoomLevelRef = useRef(0);
	const remoteSizeOverrideRef = useRef<{ cols: number; rows: number } | null>(
		null,
	);
	const { settings: storedSettings, settingsClient } = useTerminalSettings();
	// The palette follows the appearance; a change redraws without a restart.
	const appearance = useResolvedAppearance();
	const settings = useMemo(
		() => themeForAppearance(storedSettings, appearance),
		[storedSettings, appearance],
	);
	const terminalClientContext = useContext(TerminalPanelClientContext);
	const parkOffscreenTerminals =
		terminalClientContext?.parkOffscreenTerminals === true;
	const holdsAttachment = holdsTerminalAttachment({
		parkOffscreenTerminals,
		workspaceVisible: isWorkspaceVisible,
		panelVisible: isPanelVisible,
	});
	const holdsAttachmentRef = useRef(holdsAttachment);
	holdsAttachmentRef.current = holdsAttachment;
	const parkServerAttachmentRef = useRef<() => void>(() => {});
	const unparkServerAttachmentRef = useRef<() => void>(() => {});
	useEffect(() => {
		if (holdsAttachment) unparkServerAttachmentRef.current();
		else parkServerAttachmentRef.current();
	}, [holdsAttachment]);
	// A parked terminal whose session ends attaches, so its trailing output,
	// exit and auto-close arrive as they would on screen.
	const parkedWorkspaceStore = terminalClientContext?.workspaceSnapshotStore;
	useEffect(() => {
		if (parkedWorkspaceStore === undefined) return;
		const sessionId = props.params.sessionId;
		const status = (
			snapshot: typeof parkedWorkspaceStore.snapshot,
		): string | undefined => snapshot?.terminalSessions[sessionId]?.status;
		if (status(parkedWorkspaceStore.snapshot) === 'exited')
			unparkServerAttachmentRef.current();
		return parkedWorkspaceStore.subscribeSelection(status, (next) => {
			if (next === 'exited') unparkServerAttachmentRef.current();
		});
	}, [parkedWorkspaceStore, props.params.sessionId]);
	const mcpApprovals = useTerminalMcpApprovals(
		terminalClientContext?.serverId,
		props.params.sessionId,
	);
	// The terminal's workflow, at the pane's right edge (ADR-0097). The pane
	// reserves its strip and the terminal fits what is left.
	const terminalWorkflow = useTerminalWorkflow(
		terminalClientContext?.serverId,
		props.params.sessionId,
	);
	// A finished workflow's dial hides once the user has had this terminal
	// active and moved on. The pane does it, not the tab: at phone width
	// there is no tab strip, but every layout has the pane.
	useMarkWorkflowSeen(
		tabSummary(terminalWorkflow.view)?.completionKey,
		props.params.isFocused === true,
	);
	const workflowSetting = useWorkflowPanelSetting();
	const workflowDrawerSetting = useWorkflowDrawerSetting();
	const workflowLayoutChoice = useWorkflowLayout();
	const workflowChosenWidth = useWorkflowPanelWidth();
	const workflowNotes = useWorkflowPanelNotes();
	// While the user drags the panel's separator, this pane draws the width
	// under the pointer; the chosen width changes only when the drag ends.
	const [workflowPreviewWidth, setWorkflowPreviewWidth] = useState<
		number | null
	>(null);
	const [workflowGeometry, setWorkflowGeometry] = useState<
		| {
				readonly columnsBesideRail: number;
				readonly cellWidth: number;
				readonly paneWidth: number;
				readonly paneHeight: number;
				readonly cellHeight: number;
		  }
		| undefined
	>(undefined);
	const { view: workflowView, choose: chooseWorkflow } = useOpenWorkflow(
		props.params.sessionId,
		terminalWorkflow.views,
	);
	const workflowHorizontal = workflowLayoutChoice === 'horizontal';
	// The rail widens as brackets nest, and the drawer grows with the map's lanes.
	const workflowRail = useMemo(
		() => (workflowView === undefined ? undefined : workflowRailWidth(workflowView)),
		[workflowView],
	);
	const workflowLanes = useMemo(
		() =>
			workflowView?.state === 'attached'
				? metroLayout(workflowView.workflow.steps).lanes
				: 1,
		[workflowView],
	);
	const workflowLayout =
		workflowView === undefined || workflowHorizontal
			? undefined
			: panelLayout(
					workflowSetting,
					workflowPreviewWidth ?? workflowChosenWidth,
					workflowGeometry?.columnsBesideRail,
					workflowGeometry?.cellWidth,
				);
	const workflowDrawer =
		workflowView === undefined || !workflowHorizontal
			? undefined
			: drawerLayout(
					workflowDrawerSetting,
					workflowLanes,
					workflowGeometry?.paneHeight,
					workflowGeometry?.cellHeight,
					terminalWorkflow.views.length,
				);
	const workflowReserved = reservedWidth(workflowLayout, workflowRail);
	const workflowReservedRef = useRef(workflowReserved);
	workflowReservedRef.current = workflowReserved;
	const workflowRailRef = useRef(workflowRail);
	workflowRailRef.current = workflowRail;
	const workflowReservedHeight = reservedHeight(workflowDrawer);
	const workflowReservedHeightRef = useRef(workflowReservedHeight);
	workflowReservedHeightRef.current = workflowReservedHeight;
	// An attach or renewal that failed on the dying transport is the reconnect's
	// story, and the workspace overlay is already telling it. The rebind onto
	// the replacement connection clears the error either way.
	const terminalServerConnection = useServerConnection(
		terminalClientContext?.serverId,
	);
	const connectionReconnecting = isConnectionReconnecting(
		terminalServerConnection?.phase,
	);
	const { profiles: connectionProfiles } = useConnections();
	const terminalServerIsLocal =
		terminalServerConnection !== undefined &&
		isLocalConnection(terminalServerConnection, connectionProfiles);
	const terminalServerAcceptsFileDrops =
		terminalServerConnection?.hello?.capabilities.includes(
			TERMINAL_FILE_DROP_CAPABILITY,
		) === true;
	const connectionActionsRef = useRef(terminalClientContext);
	connectionActionsRef.current = terminalClientContext;
	const boundTerminalClientRef = useRef(terminalClientContext?.client);
	const boundHydrationReporterRef = useRef(
		terminalClientContext?.reportConnectionHydrated,
	);
	const panelClientDelegateRef = useRef<
		TerminayTerminalPanelClient | undefined
	>(undefined);
	panelClientDelegateRef.current =
		terminalClientContext === null
			? undefined
			: new TerminayTerminalPanelClient(terminalClientContext.client);
	browserClipboardContextRef.current =
		terminalClientContext === null
			? undefined
			: {
					client: terminalClientContext.client,
					identity: {
						serverId: terminalClientContext.serverId,
						projectId: terminalClientContext.projectId,
						sessionId: props.params.sessionId,
					},
				};
	fileDropRouteRef.current = {
		resolveNativePath:
			window.terminayHost?.resolveDroppedFilePath !== undefined &&
			terminalServerIsLocal
				? resolveDesktopDroppedFilePath
				: undefined,
		upload:
			terminalClientContext === null || !terminalServerAcceptsFileDrops
				? undefined
				: (files, readPart) =>
						terminalClientContext.client.uploadDroppedFiles(
							{
								serverId: terminalClientContext.serverId,
								projectId: terminalClientContext.projectId,
								sessionId: props.params.sessionId,
							},
							files,
							readPart,
							{
								...(fileDropAbortRef.current === null
									? {}
									: { signal: fileDropAbortRef.current.signal }),
								onProgress: (sentBytes, totalBytes) =>
									setFileDropProgress({ sentBytes, totalBytes }),
							},
						),
	};
	const contextPanelClient = useMemo(() => {
		if (terminalClientContext === null) return undefined;
		return createReplaceableTerminalPanelClient(
			() => panelClientDelegateRef.current,
		);
	}, [terminalClientContext?.serverId, terminalClientContext?.projectId]);
	const terminalPanelConnectionContext =
		useMemo<TerminalPanelConnectionContext | null>(
			() =>
				terminalClientContext === null
					? null
					: {
							get client() {
								return connectionActionsRef.current!.client;
							},
							get clientId() {
								return connectionActionsRef.current!.clientId;
							},
							get projectId() {
								return connectionActionsRef.current!.projectId;
							},
							get serverId() {
								return connectionActionsRef.current!.serverId;
							},
							retryConnection: () =>
								connectionActionsRef.current?.retryConnection?.(),
							canRetryConnection: () =>
								connectionActionsRef.current?.canRetryConnection?.() ?? false,
							reportConnectionHydrated: () =>
								connectionActionsRef.current?.reportConnectionHydrated?.(),
							reportConnectionHydrationFailed: (error) =>
								connectionActionsRef.current?.reportConnectionHydrationFailed?.(
									error,
								),
						},
			[terminalClientContext?.projectId, terminalClientContext?.serverId],
		);
	const resolvedTerminalClient = useMemo(
		() =>
			resolveTerminalPanelClient(
				props.params,
				terminalPanelConnectionContext,
				contextPanelClient,
			),
		[
			contextPanelClient,
			props.params.terminalClientId,
			props.params.terminalClientIdentity,
			props.params.terminalPanelClient,
			terminalPanelConnectionContext,
		],
	);
	const settingsRef = useRef(settings);
	const [isSearchOpen, setIsSearchOpen] = useState(false);
	const [isRemoteSizeOverrideActive, setIsRemoteSizeOverrideActive] =
		useState(false);
	const [isTerminalHydrating, setIsTerminalHydrating] = useState(true);
	const [fileDropProgress, setFileDropProgress] = useState<{
		readonly sentBytes: number;
		readonly totalBytes: number;
	} | null>(null);
	// A drop still uploading when the pane goes away has nowhere to land.
	useEffect(() => () => fileDropAbortRef.current?.abort(), []);
	const writeFileUploadFailure = useCallback(
		(label: string, reason: string) => {
			terminalRef.current?.write(
				`\r\n\x1b[31m[${label} failed: ${reason}]\x1b[0m\r\n`,
			);
		},
		[],
	);
	/**
	 * Copy files to this terminal's server, behind the upload indicator and its
	 * Stop control, and answer with their shell-escaped server paths. A drop and
	 * a Desktop paste into a remote terminal share it. Failures are reported in
	 * the terminal; a stopped or failed upload answers null.
	 */
	const uploadFilesToTerminal = useCallback(
		async (
			files: readonly TerminalDroppedFileSource[],
			label: string,
		): Promise<string | null> => {
			const upload = fileDropRouteRef.current.upload;
			if (upload === undefined) {
				writeFileUploadFailure(
					label,
					'this terminal’s server cannot receive files',
				);
				return null;
			}
			if (fileDropAbortRef.current !== null) {
				writeFileUploadFailure(label, 'another upload is still in progress');
				return null;
			}
			const controller = new AbortController();
			fileDropAbortRef.current = controller;
			setFileDropProgress({
				sentBytes: 0,
				totalBytes: files.reduce((sum, file) => sum + file.size, 0),
			});
			try {
				const text = await uploadTerminalDropFiles(
					files,
					upload,
					pathQuotingRef.current,
				);
				return controller.signal.aborted ? null : text;
			} catch (error) {
				if (!controller.signal.aborted) {
					console.error(`Terminal ${label} upload failed`, error);
					writeFileUploadFailure(
						label,
						error instanceof TerminalDropRefusedError
							? REFUSED_DROP_REASON
							: 'the file could not be copied to the server',
					);
				}
				return null;
			} finally {
				fileDropAbortRef.current = null;
				setFileDropProgress(null);
			}
		},
		[writeFileUploadFailure],
	);
	const [terminalPasteProgress, setTerminalPasteProgress] = useState<Pick<
		TerminalPasteProgress,
		'completedBytes' | 'totalBytes'
	> | null>(null);
	const [serverTerminalError, setServerTerminalError] = useState<string | null>(
		null,
	);
	const [terminalInputNotice, setTerminalInputNotice] = useState<TerminalInputNotice | null>(null);
	// ADR-0116: the server found this shell's temporary directory unusable.
	const [degraded, setDegraded] = useState<string | undefined>(undefined);
	/** How the attached session's shell reads a quoted path (ADR-0190). */
	const pathQuotingRef = useRef<TerminalPathQuoting>('posix');
	// Another session's quoting never applies to this one before it attaches.
	useEffect(() => {
		pathQuotingRef.current = 'posix';
	}, [props.params.sessionId]);
	const dismissDegraded = useCallback(() => setDegraded(undefined), []);
	const resumeTerminalInputRef = useRef<() => boolean>(() => false);
	const [presentationUnavailable, setPresentationUnavailable] = useState(false);
	// An exited or interrupted terminal has nothing to retry; a refused
	// presentation does.
	const [terminalSessionEnded, setTerminalSessionEnded] = useState(false);
	const [terminalPresentation, setTerminalPresentation] =
		useState<TerminalPresentationState | null>(null);
	// App windows are laid out over this pane by a host outside the docking
	// layout; the pane only says where it is and whether it controls the
	// terminal, which decides whether this client runs the terminal's views.
	const appWindowServerId = terminalClientContext?.serverId;
	const isPresentationController = terminalPresentation?.role === 'controller';
	useEffect(() => {
		if (isWorkspaceVisible) resumeDeferredFitRef.current();
	}, [isWorkspaceVisible]);
	useEffect(() => {
		const element = containerRef.current;
		if (element === null || appWindowServerId === undefined) return;
		return registerAppWindowPane(
			appWindowPaneKey(appWindowServerId, props.params.sessionId),
			{
				serverId: appWindowServerId,
				sessionId: props.params.sessionId,
				element,
				isController: isPresentationController,
				takeControl: () =>
					void terminalPresentationActionRef.current().catch(() => {}),
				renewControl: () => terminalPresentationRenewRef.current(),
				focusTerminal: () => terminalRef.current?.focus(),
			},
		);
	}, [appWindowServerId, props.params.sessionId, isPresentationController]);
	const [searchQuery, setSearchQuery] = useState('');
	const [searchSummary, setSearchSummary] = useState<{
		index: number;
		count: number;
	}>({
		index: 0,
		count: 0,
	});
	const [dictationOverlay, setDictationOverlay] =
		useState<DictationOverlayProps | null>(null);
	const [mobileTerminalModifiers, setMobileTerminalModifiers] =
		useState<TerminalMobileModifiers>(EMPTY_TERMINAL_MOBILE_MODIFIERS);
	const [isMobileKeyboardVisible, setIsMobileKeyboardVisible] = useState(false);
	// The software keyboard may be up for something outside this panel, such as
	// a text field in an app window. The accessory row belongs to the terminal.
	const [isPanelFocused, setIsPanelFocused] = useState(false);
	const [terminalContextMenu, setTerminalContextMenu] = useState<{
		x: number;
		y: number;
		link: string | null;
		hasSelection: boolean;
		/** The selection, when it looks like a file path (ADR-0160). */
		selectedPath: string | null;
	} | null>(null);
	// Why a selected path did not open. It sits with the terminal's other
	// notices, beside its cause, and takes neither focus nor rows.
	const [openPathNotice, setOpenPathNotice] = useState<string | null>(null);
	// Touch has no right click, so a selection made by holding needs its own way
	// to be copied. The pill is the only affordance that gesture creates.
	const [touchSelectionCopy, setTouchSelectionCopy] = useState<{
		x: number;
		y: number;
	} | null>(null);
	// A tap on a link asks what to do with it rather than navigating away.
	const [touchLinkMenu, setTouchLinkMenu] = useState<{
		x: number;
		y: number;
		uri: string;
		text: string;
	} | null>(null);
	const hasTerminalNote = typeof props.params.terminalNote === 'string';

	const resetMobileTerminalModifiers = useCallback(() => {
		mobileTerminalModifiersRef.current = EMPTY_TERMINAL_MOBILE_MODIFIERS;
		setMobileTerminalModifiers(EMPTY_TERMINAL_MOBILE_MODIFIERS);
	}, []);

	const consumeMobileTerminalModifiers = useCallback(() => {
		const next = consumeTerminalMobileModifiers(
			mobileTerminalModifiersRef.current,
		);
		mobileTerminalModifiersRef.current = next;
		setMobileTerminalModifiers(next);
	}, []);

	const advanceMobileTerminalModifier = useCallback(
		(modifier: TerminalMobileModifier) => {
			const next = advanceTerminalMobileModifier(
				mobileTerminalModifiersRef.current,
				modifier,
			);
			mobileTerminalModifiersRef.current = next;
			setMobileTerminalModifiers(next);
			// iOS still moves focus to the tapped button despite the cancelled
			// pointerdown, which blurs xterm and drops the keyboard. Reclaim it
			// inside the tap's activation, as the keys that send input do.
			terminalRef.current?.focus();
		},
		[],
	);

	const announceMobileTerminalInput = useCallback(() => {
		window.dispatchEvent(
			new CustomEvent('terminay-terminal-user-input', {
				detail: { sessionId: props.params.sessionId },
			}),
		);
	}, [props.params.sessionId]);

	const sendMobileTerminalAccessoryInput = useCallback(
		(input: string) => {
			const terminal = terminalRef.current;
			if (terminal === null) return;

			const data = applyTerminalMobileModifiers(
				input,
				mobileTerminalModifiersRef.current,
			);
			consumeMobileTerminalModifiers();
			terminal.focus();
			announceMobileTerminalInput();
			window.dispatchEvent(
				new CustomEvent(TERMINAL_PANEL_INPUT_EVENT, {
					detail: { sessionId: props.params.sessionId, data },
				}),
			);
		},
		[
			announceMobileTerminalInput,
			consumeMobileTerminalModifiers,
			props.params.sessionId,
		],
	);

	const writeClipboardImageFailure = useCallback(() => {
		terminalRef.current?.write(
			'\r\n\x1b[31m[clipboard image failed: the file could not be uploaded]\x1b[0m\r\n',
		);
	}, []);

	// WebKit only reads the clipboard for a live user activation, and an xterm
	// offers iOS nothing to raise its own Paste callout over: the rows are
	// user-select: none and the editable textarea is hidden under the cursor
	// rather than under the finger. When the read is refused, hand the user a
	// real focused textarea instead, which is exactly the editable element iOS
	// does offer Paste for, and take the resulting paste event at full fidelity.
	const [isClipboardFallbackOpen, setIsClipboardFallbackOpen] = useState(false);
	const clipboardFallbackInputRef = useRef<HTMLTextAreaElement | null>(null);

	const browserPasteOptions = useCallback(
		(announceInput: () => void) => {
			const context = browserClipboardContextRef.current;
			return {
				announceInput,
				paste: (text: string) => pasteTerminalTextRef.current(text),
				focus: () => terminalRef.current?.focus(),
				escapePath: (path: string) =>
					escapeTerminalPathForShell(path, pathQuotingRef.current),
				onImageUploadFailed: writeClipboardImageFailure,
				...(context === undefined
					? {}
					: {
							materializeImage: (
								image: Extract<
									TerminalClipboardContents,
									{ kind: 'image' }
								>,
							) =>
								context.client.materializeClipboardImage({
									identity: context.identity,
									mimeType: image.mimeType,
									bytes: image.bytes,
								}),
						}),
			};
		},
		[writeClipboardImageFailure],
	);

	/**
	 * Desktop paste. On this machine's Local server copied files paste as their
	 * native paths; on any other server they are copied there first, and only
	 * the server's paths are inserted (ADR-0113).
	 */
	const pasteFromDesktopClipboard = useCallback(
		(announceInput: () => void) => {
			const paste = (text: string) => pasteTerminalTextRef.current(text);
			const focus = () => terminalRef.current?.focus();
			const uploadRoute = desktopClipboardUploadRoute();
			if (
				fileDropRouteRef.current.resolveNativePath !== undefined ||
				uploadRoute === undefined
			) {
				void pasteTerminalClipboard(
					() => readTerminalClipboard(pathQuotingRef.current),
					{
						announceInput,
						paste,
						focus,
						onRefused: () =>
							writeFileUploadFailure('paste', REFUSED_DROP_REASON),
					},
				);
				return;
			}
			const context = browserClipboardContextRef.current;
			void pasteDesktopClipboardForUpload(uploadRoute.read, {
				announceInput,
				paste,
				focus,
				escapePath: (path: string) =>
					escapeTerminalPathForShell(path, pathQuotingRef.current),
				readFilePart: uploadRoute.readFilePart,
				uploadFiles: (files) => uploadFilesToTerminal(files, 'paste'),
				onFailure: (reason) => writeFileUploadFailure('paste', reason),
				...(context === undefined
					? {}
					: {
							materializeImage: (image) =>
								context.client.materializeClipboardImage({
									identity: context.identity,
									mimeType: image.mimeType,
									bytes: image.bytes,
								}),
						}),
			});
		},
		[uploadFilesToTerminal, writeFileUploadFailure],
	);
	const pasteFromDesktopClipboardRef = useRef(pasteFromDesktopClipboard);
	pasteFromDesktopClipboardRef.current = pasteFromDesktopClipboard;

	const pasteFromFocusedTerminal = useCallback(
		(announceInput: () => void) => {
			if (canUseDesktopTerminalClipboard()) {
				pasteFromDesktopClipboard(announceInput);
				return;
			}
			void pasteOrMaterializeTerminalClipboard(
				() => readBrowserTerminalClipboard(navigator.clipboard),
				{
					...browserPasteOptions(announceInput),
					// A refused read is not an error to report, it is a route that is
					// closed. Offer the one that stays open rather than a red line the
					// user can do nothing about.
					onClipboardReadFailed: () => setIsClipboardFallbackOpen(true),
				},
			);
		},
		[browserPasteOptions, pasteFromDesktopClipboard],
	);
	const pasteFromFocusedTerminalRef = useRef(pasteFromFocusedTerminal);
	pasteFromFocusedTerminalRef.current = pasteFromFocusedTerminal;

	const pasteFromMobileTerminalAccessory = useCallback(() => {
		consumeMobileTerminalModifiers();
		pasteFromFocusedTerminal(announceMobileTerminalInput);
	}, [
		announceMobileTerminalInput,
		consumeMobileTerminalModifiers,
		pasteFromFocusedTerminal,
	]);

	// The sheet exists only to put the caret in an editable element the platform
	// will offer Paste for, so it is useless unfocused. Focus it without scroll,
	// because iOS otherwise scrolls the focused field into view and drags the
	// whole fixed-height app up underneath the status bar.
	useEffect(() => {
		if (!isClipboardFallbackOpen) return;
		clipboardFallbackInputRef.current?.focus({ preventScroll: true });
		// WebKit ignores preventScroll while a software keyboard is up and still
		// scrolls its scrolling element, even though this app shell is
		// overflow: hidden and has nowhere legitimate to scroll to. Undo it on the
		// next frame, once that scroll has actually happened.
		const frame = window.requestAnimationFrame(() => window.scrollTo(0, 0));
		return () => window.cancelAnimationFrame(frame);
	}, [isClipboardFallbackOpen]);

	const closeClipboardFallback = useCallback(() => {
		setIsClipboardFallbackOpen(false);
		terminalRef.current?.focus();
	}, []);

	// A native paste event carries what the Clipboard API would not hand over,
	// images included, because the user reached it through the platform's own
	// paste control rather than programmatically.
	const acceptClipboardFallbackPaste = useCallback(
		(event: ReactClipboardEvent<HTMLTextAreaElement>) => {
			event.preventDefault();
			setIsClipboardFallbackOpen(false);
			void pasteOrMaterializeTerminalClipboard(
				() => readPasteEventClipboard(event.nativeEvent),
				browserPasteOptions(announceMobileTerminalInput),
			).finally(() => terminalRef.current?.focus());
		},
		[announceMobileTerminalInput, browserPasteOptions],
	);

	// Typing or a paste iOS delivered straight into the field without an event
	// we saw still has to reach the terminal, so commit the value as well.
	const commitClipboardFallbackText = useCallback(
		(value: string) => {
			setIsClipboardFallbackOpen(false);
			if (value.length > 0) {
				announceMobileTerminalInput();
				pasteTerminalTextRef.current(value);
			}
			terminalRef.current?.focus();
		},
		[announceMobileTerminalInput],
	);

	const mobileTerminalPasteActivation = useMemo(
		() => createTerminalPasteActivation(pasteFromMobileTerminalAccessory),
		[pasteFromMobileTerminalAccessory],
	);

	const dismissMobileTerminalKeyboard = useCallback(() => {
		resetMobileTerminalModifiers();
		terminalRef.current?.blur();
	}, [resetMobileTerminalModifiers]);

	const preserveMobileTerminalFocus = useCallback(
		(event: ReactPointerEvent<HTMLButtonElement>) => {
			event.preventDefault();
			terminalRef.current?.focus();
		},
		[],
	);

	useEffect(() => {
		const viewport = window.visualViewport;
		if (viewport === null) return;

		const updateKeyboardVisibility = () => {
			const widthChanged =
				mobileKeyboardViewportWidthRef.current !== 0 &&
				Math.abs(viewport.width - mobileKeyboardViewportWidthRef.current) > 80;
			if (
				widthChanged ||
				viewport.height > mobileKeyboardViewportMaximumRef.current
			) {
				mobileKeyboardViewportMaximumRef.current = viewport.height;
			}
			mobileKeyboardViewportWidthRef.current = viewport.width;
			setIsMobileKeyboardVisible(
				mobileKeyboardViewportMaximumRef.current - viewport.height > 150,
			);
		};

		updateKeyboardVisibility();
		viewport.addEventListener('resize', updateKeyboardVisibility);
		viewport.addEventListener('scroll', updateKeyboardVisibility);
		return () => {
			viewport.removeEventListener('resize', updateKeyboardVisibility);
			viewport.removeEventListener('scroll', updateKeyboardVisibility);
		};
	}, []);

	useEffect(() => {
		const container = containerRef.current;
		if (container === null) return;
		const update = () =>
			setIsPanelFocused(container.contains(document.activeElement));
		// The focused element is settled once the event has been dispatched.
		const onFocusOut = () => setTimeout(update, 0);
		update();
		container.addEventListener('focusin', update);
		container.addEventListener('focusout', onFocusOut);
		return () => {
			container.removeEventListener('focusin', update);
			container.removeEventListener('focusout', onFocusOut);
		};
	}, []);

	useEffect(() => {
		props.api.updateParameters({
			terminalHydrationStatus:
				serverTerminalError !== null
					? 'failed'
					: isTerminalHydrating
						? 'loading'
						: 'ready',
		});
	}, [isTerminalHydrating, props.api, serverTerminalError]);

	tabColorRef.current = props.params.color;

	useEffect(() => {
		const handleDictationOverlay = (event: Event) => {
			const detail = (
				event as CustomEvent<{
					overlay: DictationOverlayProps | null;
					sessionId: string;
				}>
			).detail;
			if (detail?.sessionId !== props.params.sessionId) {
				return;
			}

			setDictationOverlay(detail.overlay);
		};

		window.addEventListener(
			'terminay-dictation-overlay',
			handleDictationOverlay,
		);
		return () => {
			window.removeEventListener(
				'terminay-dictation-overlay',
				handleDictationOverlay,
			);
		};
	}, [props.params.sessionId]);

	const runSearchAction = useCallback(
		(action: (searchAddon: SearchAddon) => void) => {
			const searchAddon = searchAddonRef.current;
			if (!searchAddon) {
				return;
			}

			try {
				action(searchAddon);
			} catch (error) {
				console.error('Terminal search failed', error);
				setIsSearchOpen(false);
			}
		},
		[],
	);

	const announceTerminalFocus = useCallback(() => {
		window.dispatchEvent(
			new CustomEvent('terminay-terminal-focused', {
				detail: { sessionId: props.params.sessionId },
			}),
		);
	}, [props.params.sessionId]);

	useEffect(() => {
		const container = containerRef.current;
		const root = xtermRootRef.current;
		if (!container || !root) {
			return;
		}

		const sessionId = props.params.sessionId;

		root.innerHTML = '';

		const isMac = navigator.platform.toLowerCase().includes('mac');
		const terminalLinkInteraction = createTerminalLinkInteraction({
			isMac,
			// Opening a terminal link is an explicit operating-system action. Keep
			// it on the narrow, versioned host bridge rather than giving the
			// workspace's terminal renderer a broad preload API.
			openExternal: openExternalUrl,
			pointerTarget: document.body,
		});
		const openTerminalLink = terminalLinkInteraction.activate;
		const linkHover = (_event: MouseEvent, uri: string) => {
			hoveredLinkRef.current = uri;
			hoveredLinkTextRef.current = uri;
			terminalLinkInteraction.hover();
		};
		const linkLeave = (_event: MouseEvent, uri: string) => {
			if (hoveredLinkRef.current === uri) {
				hoveredLinkRef.current = null;
				hoveredLinkTextRef.current = null;
			}
			terminalLinkInteraction.leave();
		};

		const oscLinkHandler: ILinkHandler = {
			activate: openTerminalLink,
			hover: (event, uri, range) => {
				linkHover(event, uri);
				hoveredLinkTextRef.current = readBufferRangeText(terminal, range) || uri;
			},
			leave: linkLeave,
		};

		const terminal = new Terminal({
			...buildTerminalOptions(settingsRef.current),
			theme: resolveTerminalTheme(settingsRef.current, tabColorRef.current),
			allowProposedApi: true,
			linkHandler: oscLinkHandler,
		});
		terminalRef.current = terminal;
		renderedPositionRef.current = 0;

		const fitAddon = new FitAddon();
		const searchAddon = new SearchAddon();
		const unicode11Addon = new Unicode11Addon();
		fitAddonRef.current = fitAddon;
		searchAddonRef.current = searchAddon;
		terminal.loadAddon(fitAddon);
		terminal.loadAddon(searchAddon);
		terminal.loadAddon(unicode11Addon);

		// OSC 52 is how a program, often one on a remote server, copies to the
		// clipboard of the device showing it. Only live output may do that:
		// history replayed on attach or reconnect would otherwise copy again.
		let parsingLiveOutput = false;
		terminal.parser.registerOscHandler(
			52,
			createTerminalOsc52Handler({
				isEnabled: () => settingsRef.current.programClipboardWrite,
				isLiveOutput: () => parsingLiveOutput,
				writeClipboardText,
			}),
		);

		const announceTerminalUserInput = () => {
			window.dispatchEvent(
				new CustomEvent('terminay-terminal-user-input', {
					detail: { sessionId },
				}),
			);
		};

		terminal.loadAddon(
			new WebLinksAddon(openTerminalLink, {
				hover: linkHover,
				leave: linkLeave,
			}),
		);
		terminal.unicode.activeVersion = '11';
		terminal.open(root);
		const restoreMouseReportCoords =
			suppressNonFiniteMouseReportCoords(terminal);
		const webglRenderer = attachTerminalWebglRenderer(
			terminal,
			() =>
				new WebglAddon(
					createTerminalWebglAddonOptions(settingsRef.current.customGlyphs),
				),
		);
		webglRendererRef.current = webglRenderer;
		webglCustomGlyphsRef.current = settingsRef.current.customGlyphs;
		const screenElement =
			terminal.element?.querySelector<HTMLElement>('.xterm-screen');
		const preventModifierLinkSelection = (event: MouseEvent) => {
			const modifierKey = isMac ? event.metaKey : event.ctrlKey;
			if (
				!modifierKey ||
				!screenElement?.classList.contains('xterm-cursor-pointer')
			) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
		};
		screenElement?.addEventListener('mousedown', preventModifierLinkSelection);

		const panelClient = resolvedTerminalClient.panelClient;
		const panelIdentity = resolvedTerminalClient.identity;
		const panelClientId = resolvedTerminalClient.clientId;
		const useServerTerminal =
			panelClient !== undefined &&
			panelIdentity !== undefined &&
			panelClientId !== undefined;
		// Exited/interrupted is a mount-time decision. A live panel that later
		// marks exited must not remount: that wipes the exit notice and can
		// drop in-flight input. Stream exit and attach errors own that path.
		const terminalSessionUnavailable =
			props.params.terminalSessionStatus !== undefined &&
			props.params.terminalSessionStatus !== 'running';
		let serverAttachmentFailed = false;
		// Set when the server refused the last attach's position, so Retry asks
		// for a fresh presentation instead of the same refused resume.
		let lastAttachRefused = false;
		if (terminalSessionUnavailable) {
			const endedStatus =
				props.params.terminalSessionStatus === 'interrupted'
					? 'interrupted'
					: 'exited';
			setServerTerminalError(endedTerminalNotice(endedStatus));
			// The session is over, so nothing typed here can go anywhere.
			terminal.options.disableStdin = true;
			// Its last output is still held by the server. Show it under the
			// notice, read-only, exactly as it was left.
			if (useServerTerminal) {
				void replayEndedTerminal({
					attach: () =>
						panelClient.attach({
							...panelIdentity,
							sessionId: props.params.sessionId,
							clientId: panelClientId,
							readOnly: true,
						}),
					write: (bytes) => terminal.write(bytes),
					isCurrent: () => terminalRef.current === terminal,
				}).then((result) => {
					if (terminalRef.current !== terminal) return;
					setServerTerminalError(endedTerminalNotice(endedStatus, result));
				});
			}
			setPresentationUnavailable(true);
			setTerminalSessionEnded(true);
			setTerminalPresentation(null);
			terminalPresentationControllerRef.current = false;
			setIsTerminalHydrating(false);
		} else if (useServerTerminal) {
			setServerTerminalError(null);
			setTerminalInputNotice(null);
			setPresentationUnavailable(false);
			setTerminalSessionEnded(false);
			setTerminalPresentation(null);
			terminalPresentationControllerRef.current = false;
			setIsTerminalHydrating(true);
		} else {
			setIsTerminalHydrating(false);
		}
		let panelAttachment: TerminalPanelAttachment | null = null;
		// True while this panel is off screen and has let its attachment go.
		let parked = false;
		const bindingFence = new TerminalPanelBindingFence();
		let activeBinding: TerminalPanelBinding | null = null;
		let presentationRenewTimer: number | null = null;
		let recoveryDeadlineTimer: number | null = null;
		let recoveryStartedAt = 0;
		// Set once the server-terminal branch below is entered. Recovery is
		// scheduled out here so transport failures can stand it down, but only
		// that branch knows how to tear a live attachment down and re-attach.
		let requestRecoveryAttach: (() => TerminalRecoveryAttemptOutcome) | null =
			null;
		let prepareRecovery: ((event: TerminalStreamSkipEvent) => void) | null =
			null;
		let recoveryFailureReason: 'attach-error' | 'deadline' = 'attach-error';
		let pendingPanelResize: { cols: number; rows: number } | null = null;
		let panelResizeTimer: number | null = null;
		let dataReplayDisposed = false;
		let panelEventDisposer: (() => void) | null = null;
		const reportTerminalRecovery = (
			phase: 'started' | 'retrying' | 'recovered' | 'failed',
			fields: {
				durationMs?: number;
				fromPosition?: number;
				outputPosition?: number;
				reason?:
					| 'congestion'
					| 'attachment_closed'
					| 'hydration'
					| 'attach-error'
					| 'deadline';
				toPosition?: number;
			} = {},
		) => {
			recordRendererDiagnostic({
				kind: 'terminal-recovery',
				phase,
				attempt: Math.max(1, recoveryController.attempt),
				...(fields.durationMs === undefined
					? {}
					: { durationMs: fields.durationMs }),
				...(fields.reason === undefined ? {} : { reason: fields.reason }),
			});
		};
		/**
		 * Owns the one question that used to be a boolean: is a re-attach already
		 * pending for the gap this display just learned about?
		 *
		 * The boolean it replaces could be left set by a retry timer that declined
		 * to run, after which every later skip was dropped and the terminal was
		 * frozen for the life of the component while still connected and still
		 * accepting keystrokes. The controller has no such exit.
		 */
		const recoveryController = new TerminalRecoveryController({
			retryDelayMs: TERMINAL_RECOVERY_RETRY_DELAY_MS,
			schedule: (run, delayMs) => {
				const timer = window.setTimeout(run, delayMs);
				return () => window.clearTimeout(timer);
			},
			reattach: () => requestRecoveryAttach?.() ?? 'declined',
			onRecoveryStarted: (attempt, event) => {
				if (attempt === 1) recoveryStartedAt = Date.now();
				prepareRecovery?.(event);
				reportTerminalRecovery(attempt === 1 ? 'started' : 'retrying', {
					fromPosition: event.fromPosition,
					toPosition: event.toPosition,
					reason: event.reason,
				});
			},
			onHydrationConvergenceExhausted: () => {
				lastAttachRefused = true;
				failServerTransport(new Error('Terminal presentation could not catch up. Retry the connection to continue.'));
			},
			onRecovered: (_attempt, durationMs) => {
				reportTerminalRecovery('recovered', {
					durationMs,
					outputPosition: renderedPositionRef.current ?? undefined,
				});
				recoveryStartedAt = 0;
				recoveryFailureReason = 'attach-error';
			},
		});
		const failServerTransport = (error: unknown, binding = activeBinding) => {
			if (binding === null || !bindingFence.isCurrent(binding)) return;
			if (serverAttachmentFailed || dataReplayDisposed) return;
			serverAttachmentFailed = true;
			if (recoveryDeadlineTimer !== null)
				window.clearTimeout(recoveryDeadlineTimer);
			recoveryDeadlineTimer = null;
			if (recoveryController.attempt > 0)
				reportTerminalRecovery('failed', {
					durationMs: Math.max(0, Date.now() - recoveryStartedAt),
					reason: recoveryFailureReason,
				});
			recoveryController.reset();
			serverInputQueue?.close();
			panelEventDisposer?.();
			panelEventDisposer = null;
			if (presentationRenewTimer !== null) {
				window.clearTimeout(presentationRenewTimer);
				presentationRenewTimer = null;
			}
			const attachmentToDetach = panelAttachment;
			panelAttachment = null;
			bindingFence.retire(binding);
			activeBinding = null;
			if (attachmentToDetach !== null)
				void attachmentToDetach.detach().catch(() => {});
			setIsTerminalHydrating(false);
			setServerTerminalError(
				error instanceof Error
					? error.message
					: 'The server terminal connection failed.',
			);
			terminalPanelConnectionContext?.reportConnectionHydrationFailed?.(error);
			reportTerminalRebindDiagnostic(sessionId, 'failed', error);
		};
		let serverInputQueue: ServerTerminalInputQueue | null = null;
		let pasteProgressClearTimer: number | null = null;
		const clearPasteProgressTimer = () => {
			if (pasteProgressClearTimer === null) return;
			window.clearTimeout(pasteProgressClearTimer);
			pasteProgressClearTimer = null;
		};

		const writePanelInput = (data: string, isPaste = false) => {
			// The queue knows whether this panel's attachment holds the
			// presentation, is read-only, or is still being established or
			// replaced. Input typed in that last state is held, not dropped.
			if (!useServerTerminal || serverAttachmentFailed) return;
			if (!isPaste) {
				serverInputQueue?.enqueue(data);
				return;
			}
			serverInputQueue?.enqueuePaste(data, (progress) => {
				if (progress.status === 'cancelled') {
					clearPasteProgressTimer();
					setTerminalPasteProgress(null);
					return;
				}
				setTerminalPasteProgress({
					completedBytes: progress.completedBytes,
					totalBytes: progress.totalBytes,
				});
				if (progress.status === 'complete') {
					clearPasteProgressTimer();
					pasteProgressClearTimer = window.setTimeout(() => {
						pasteProgressClearTimer = null;
						setTerminalPasteProgress(null);
					}, 750);
					return;
				}
				clearPasteProgressTimer();
			});
		};

		const submitPendingPanelResize = () => {
			panelResizeTimer = null;
			if (
				!useServerTerminal ||
				serverAttachmentFailed ||
				panelAttachment === null ||
				!terminalPresentationControllerRef.current ||
				pendingPanelResize === null
			)
				return;
			const next = pendingPanelResize;
			pendingPanelResize = null;
			// Resize ownership can legitimately belong to another presentation.
			// A rejected viewport claim must not detach this terminal stream.
			void panelAttachment.resize(next).catch(() => {});
		};

		const resizePanel = (cols: number, rows: number, immediate = false) => {
			if (!useServerTerminal || serverAttachmentFailed) return;
			pendingPanelResize = { cols, rows };
			if (
				panelAttachment !== null &&
				terminalPresentationControllerRef.current
			) {
				if (panelResizeTimer !== null) {
					window.clearTimeout(panelResizeTimer);
					panelResizeTimer = null;
				}
				if (immediate) {
					submitPendingPanelResize();
					return;
				}
				// Keep xterm fitted for every layout frame, but avoid delivering a
				// SIGWINCH to a TUI for every intermediate window-drag dimension.
				panelResizeTimer = window.setTimeout(
					submitPendingPanelResize,
					TERMINAL_PTY_RESIZE_COALESCE_DELAY_MS,
				);
			}
		};

		terminalPanelResizeRef.current = resizePanel;

		const copySelectionToClipboard = () => {
			const selectedText = terminal.getSelection();
			if (selectedText.length === 0) {
				return false;
			}

			void copyTerminalSelection(selectedText, writeClipboardText);
			return true;
		};

		const openTerminalContextMenu = (event: MouseEvent) => {
			event.preventDefault();
			event.stopPropagation();
			setTerminalContextMenu({
				x: event.clientX,
				y: event.clientY,
				link: hoveredLinkRef.current,
				hasSelection: terminal.hasSelection(),
				selectedPath: terminal.hasSelection()
					? selectedPathCandidate(terminal.getSelection())
					: null,
			});
		};

		terminal.attachCustomKeyEventHandler((event) => {
			if (isTerminalCopyShortcut(event)) {
				if (terminal.hasSelection()) {
					event.preventDefault();
					event.stopPropagation();
					if (event.type === 'keydown') {
						copySelectionToClipboard();
					}
					return false;
				}

				return true;
			}

			if (
				shouldHandleTerminalPasteShortcut(
					event,
					isMac,
					canUseDesktopTerminalClipboard(),
				)
			) {
				event.preventDefault();
				event.stopPropagation();
				if (event.type !== 'keydown') {
					return false;
				}

				pasteFromFocusedTerminalRef.current(announceTerminalUserInput);

				return false;
			}

			const terminalSwitcherDirection = getTerminalSwitcherDirection(
				event,
				currentTerminalSwitcherModifier(),
			);
			if (terminalSwitcherDirection !== null) {
				event.preventDefault();
				event.stopPropagation();
				if (event.type !== 'keydown') {
					return false;
				}

				window.dispatchEvent(
					new CustomEvent(OPEN_TERMINAL_SWITCHER_EVENT, {
						detail: { direction: terminalSwitcherDirection },
					}),
				);
				return false;
			}

			const terminalScrollbackAction = getTerminalScrollbackAction(event);
			if (terminalScrollbackAction !== null) {
				event.preventDefault();
				event.stopPropagation();
				if (event.type !== 'keydown') {
					return false;
				}

				switch (terminalScrollbackAction) {
					case 'page-up':
						terminal.scrollPages(-1);
						break;
					case 'page-down':
						terminal.scrollPages(1);
						break;
					case 'top':
						terminal.scrollToTop();
						break;
					case 'bottom':
						terminal.scrollToBottom();
						break;
				}
				return false;
			}

			if (isTerminalSearchShortcut(event, { isMac })) {
				event.preventDefault();
				setIsSearchOpen(true);
				return false;
			}

			if (shouldInsertTerminalMultilineNewline(event)) {
				event.preventDefault();
				if (event.type !== 'keydown') {
					return false;
				}

				// Send the newline through bracketed paste so shells keep it in the
				// current command buffer instead of accepting the line.
				announceTerminalUserInput();
				writePanelInput(formatBracketedPaste('\n'));
				return false;
			}

			return true;
		});

		let pendingResizeForce = false;
		let resizeFrame: number | null = null;
		let lastFitSize = EMPTY_TERMINAL_ROOT_SIZE;
		let lastSentSize = { cols: 0, rows: 0 };
		// The fit owed by a terminal that was off screen, and whether it was a
		// forced one (ownership, takeover, hydration, a settings refresh).
		let deferredFit: { force: boolean } | null = null;

		// How wide the terminal would be with only the workflow rail beside it,
		// which decides how wide the expanded panel may be. Measured on the pane,
		// with the renderer's own cell width and the fit's own overhead, so the
		// answer does not drift as the panel's width changes the fit.
		const measureWorkflowPane = () => {
			const cellWidth = terminal.dimensions?.css.cell.width ?? 0;
			const cellHeight = terminal.dimensions?.css.cell.height ?? 0;
			const paneWidth = root.parentElement?.clientWidth ?? 0;
			if (cellWidth <= 0 || paneWidth <= 0) return;
			// The pane's height with nothing reserved at its bottom, which decides
			// whether the expanded drawer leaves the terminal its ten rows.
			const paneHeight = root.clientHeight + workflowReservedHeightRef.current;
			const columnsBesideRail = Math.floor(
				(paneWidth -
					(workflowRailRef.current ?? WORKFLOW_RAIL_WIDTH) -
					terminalFitOverhead(terminal)) /
					cellWidth,
			);
			setWorkflowGeometry((previous) =>
				previous?.columnsBesideRail === columnsBesideRail &&
				previous.paneWidth === paneWidth &&
				previous.paneHeight === paneHeight &&
				Math.abs(previous.cellWidth - cellWidth) < 0.01 &&
				Math.abs(previous.cellHeight - cellHeight) < 0.01
					? previous
					: { columnsBesideRail, cellWidth, paneWidth, paneHeight, cellHeight },
			);
		};

		const fitAndResizeNow = (force = false) => {
			resizeFrame = null;

			if (!workspaceVisibleRef.current) {
				deferredFit = { force: force || (deferredFit?.force ?? false) };
				return;
			}

			const nextRootSize = getTerminalRootSize(root);
			// A panel can mount before Dockview has assigned its active-content
			// dimensions. Fitting that transient zero-sized root produces xterm's
			// minimum grid, which must never become this PTY's claimed viewport.
			if (nextRootSize.width <= 0 || nextRootSize.height <= 0) {
				// A saved panel wider than this pane leaves the terminal nothing.
				// Measuring the pane narrows it, and the new size is fitted.
				if (workflowReservedRef.current > 0) measureWorkflowPane();
				return;
			}
			if (
				!force &&
				nextRootSize.width === lastFitSize.width &&
				nextRootSize.height === lastFitSize.height
			) {
				return;
			}

			lastFitSize = nextRootSize;

			const remoteSizeOverride = remoteSizeOverrideRef.current;
			if (remoteSizeOverride) {
				applyRemoteTerminalSize(
					root,
					terminal,
					remoteSizeOverride.cols,
					remoteSizeOverride.rows,
					() => {
						const currentOverride = remoteSizeOverrideRef.current;
						return (
							terminalRef.current === terminal &&
							currentOverride?.cols === remoteSizeOverride.cols &&
							currentOverride.rows === remoteSizeOverride.rows
						);
					},
				);
				return;
			}

			clearRemoteTerminalElementSize(root, terminal);
			fitAddon.fit();
			updateTerminalGridMetadata(root, terminal.cols, terminal.rows);
			measureWorkflowPane();
			if (
				force ||
				terminal.cols !== lastSentSize.cols ||
				terminal.rows !== lastSentSize.rows
			) {
				lastSentSize = { cols: terminal.cols, rows: terminal.rows };
				resizePanel(terminal.cols, terminal.rows, force);
			}
		};

		const fitAndResize = (force = false) => {
			pendingResizeForce = pendingResizeForce || force;
			if (resizeFrame !== null) {
				return;
			}

			resizeFrame = window.requestAnimationFrame(() => {
				const shouldForce = pendingResizeForce;
				pendingResizeForce = false;
				fitAndResizeNow(shouldForce);
			});
		};

		deferFitRef.current = (force) => {
			deferredFit = { force: force || (deferredFit?.force ?? false) };
		};
		resumeDeferredFitRef.current = () => {
			if (deferredFit === null) return;
			const { force } = deferredFit;
			deferredFit = null;
			fitAndResize(force);
		};

		fitAndResize(true);

		const renderTerminalExit = (exitCode: number, signal: number | null) => {
			// A Settings auxiliary window has its own protocol connection.  Its
			// settings.changed event can arrive after this panel receives a fast
			// terminal exit, so settle the server-owned value before deciding whether
			// to persistently close the panel.
			void settingsClient
				.get<TerminalSettings>()
				.catch(() => settingsRef.current)
				.then((currentSettings) => {
					const autoCloseOnSuccessfulExit =
						currentSettings.autoCloseTerminalOnExitZero;
					window.dispatchEvent(
						new CustomEvent(TERMINAL_PANEL_EXIT_EVENT, {
							detail: {
								autoCloseOnSuccessfulExit,
								exitCode,
								sessionId,
								signal,
							},
						}),
					);
					const notice = formatTerminalExitNotice({
						autoCloseOnSuccessfulExit,
						exitCode,
						signal,
					});
					if (notice !== null) terminal.write(notice);
				});
		};

		const renderTerminalOutput = (
			bytes: Uint8Array,
			nextPosition: number,
			attachment: TerminalPanelAttachment,
			live: boolean,
		) =>
			new Promise<void>((resolve) => {
				// The render queue awaits each write, so this flag covers exactly
				// the bytes of this event while xterm parses them.
				parsingLiveOutput = live;
				terminal.write(bytes, () => {
					parsingLiveOutput = false;
					renderedPositionRef.current = nextPosition;
					window.dispatchEvent(
						new CustomEvent(TERMINAL_PANEL_OUTPUT_EVENT, {
							detail: { nextPosition, sessionId },
						}),
					);
					void attachment.ack(nextPosition).catch((error) => {
						// Acknowledgements from the retired attachment may reject after a
						// replacement is already mounted. They cannot fail the new
						// generation's hydration or dispose its connected client.
						if (panelAttachment === attachment) failServerTransport(error);
					});
					resolve();
				});
			});

		if (
			useServerTerminal &&
			panelClient !== undefined &&
			panelIdentity !== undefined &&
			panelClientId !== undefined
		) {
			const mode = props.params.terminalClientMode ?? 'attach';
			const request = {
				serverId: panelIdentity.serverId,
				projectId: panelIdentity.projectId,
				sessionId,
				clientId: panelClientId,
				maxInitialReplayBytes: MAX_INITIAL_SERVER_TERMINAL_REPLAY_BYTES,
			};
			let queuedPresentationAction: 'acquire' | 'takeover' | null = null;
			let latestPresentation: TerminalPresentationState | undefined;
			// The request's clientId is the identity of the connection that built
			// this panel. A rebind onto a recovered connection carries a new one,
			// and every re-attach after that — congestion recovery, a refused
			// resume, or manual Retry — must use it, or the server rejects the
			// attach as a client identity mismatch.
			let currentAttachClient = panelClient;
			let currentAttachClientId = panelClientId;
			const attachServerTerminal = ({
				client,
				clientId,
				fromPosition,
				freshPresentation,
				forceResume,
				recovery,
			}: {
				client?: TerminayTerminalPanelClient;
				clientId?: string;
				fromPosition: number | undefined;
				freshPresentation: boolean;
				forceResume: boolean;
				recovery: boolean;
			}) => {
				const binding = bindingFence.begin();
				activeBinding = binding;
				if (client !== undefined) currentAttachClient = client;
				if (clientId !== undefined) currentAttachClientId = clientId;
				// Input belongs to the mounted panel, not to one attachment. A
				// replacement attach keeps what is queued and what is typed while
				// it attaches; only a failure or disposal closes the queue.
				if (serverInputQueue === null || serverInputQueue.isClosed) {
					setTerminalInputNotice(null);
					serverInputQueue = new ServerTerminalInputQueue(
						// Only a write on the current attachment reports here; one
						// that fails on a replaced attachment settles in the queue.
						(error) => failServerTransport(error),
						() =>
							new Promise((resolve) =>
								window.requestAnimationFrame(() => resolve()),
							),
						setTerminalInputNotice,
					);
				} else {
					serverInputQueue.handoff();
				}
				// The panel's input state, by session, for a stalled panel's
				// diagnostics: counts and states only, never what was typed.
				{
					const target = window as Window & {
						__terminayInputQueues?: Record<string, () => unknown>;
					};
					target.__terminayInputQueues ??= {};
					target.__terminayInputQueues[sessionId] = () => ({
						...serverInputQueue?.snapshot(),
						binding: activeBinding !== null,
						presentationRole: latestPresentation?.role ?? null,
						presentationRevision: latestPresentation?.revision ?? null,
					});
				}
				cancelTerminalPasteRef.current = () => serverInputQueue?.cancelPaste();
				resumeTerminalInputRef.current = () => serverInputQueue?.resumeInput() ?? false;
				const attachmentClient = client ?? currentAttachClient;
				const nextRequest = {
					...request,
					clientId: currentAttachClientId,
					...(fromPosition === undefined ? {} : { fromPosition }),
					...(freshPresentation ? { freshPresentation: true } : {}),
				};
				if (recovery) {
					recoveryDeadlineTimer = window.setTimeout(() => {
						recoveryDeadlineTimer = null;
						if (dataReplayDisposed || serverAttachmentFailed) return;
						recoveryFailureReason = 'deadline';
						failServerTransport(
							new Error(
								'Terminal recovery timed out. Retry the connection to continue.',
							),
							binding,
						);
					}, TERMINAL_RECOVERY_ATTEMPT_DEADLINE_MS);
				}
				void (
					forceResume || mode === 'resume'
						? attachmentClient.resume(nextRequest)
						: attachmentClient.attach(nextRequest)
				)
					.then((attachment) => {
						if (
							dataReplayDisposed ||
							serverAttachmentFailed ||
							!bindingFence.isCurrent(binding)
						) {
							void attachment.detach().catch(() => {});
							return;
						}

						panelAttachment = attachment;
						setDegraded(attachment.degraded);
						// ADR-0190: read at insert time, so listeners never hold a
						// stale value and nothing re-renders.
						pathQuotingRef.current = attachment.pathQuoting ?? 'posix';
						// Everything up to here was delivered with the attach: history,
						// a checkpoint tail, or output merged into that batch. Only
						// output the server streams after it is live.
						const liveOutputFrom = attachment.position;
						let currentPresentation = attachment.presentation;
						const applyPresentation = (state: TerminalPresentationState) => {
							if (!bindingFence.isCurrent(binding)) return;
							if (
								latestPresentation !== undefined &&
								state.revision < latestPresentation.revision
							)
								return;
							latestPresentation = state;
							currentPresentation = state;
							const becameController =
								!terminalPresentationControllerRef.current &&
								state.role === 'controller';
							terminalPresentationControllerRef.current =
								state.role === 'controller';
							serverInputQueue?.setPresentationRole(state.role);
							if (becameController) {
								remoteSizeOverrideRef.current = null;
								setIsRemoteSizeOverrideActive(false);
								clearRemoteTerminalElementSize(root, terminal);
							}
							setTerminalPresentation(state);
							if (presentationRenewTimer !== null)
								window.clearTimeout(presentationRenewTimer);
							presentationRenewTimer = null;
							if (state.role === 'controller') {
								if (becameController) fitAndResize(true);
								presentationRenewTimer = window.setTimeout(() => {
									void attachment
										.changePresentation('renew')
										.then(applyPresentation)
										.catch((error: unknown) => {
											if (!bindingFence.isCurrent(binding)) return;
											if (!isTerminalPresentationOwnershipError(error)) {
												failServerTransport(
													new Error(
														`terminal presentation renewal failed: ${error instanceof Error ? error.message : String(error)}`,
														{ cause: error },
													),
													binding,
												);
												return;
											}
											applyPresentation({
												serverId: state.serverId,
												projectId: state.projectId,
												sessionId: state.sessionId,
												revision: state.revision,
												role: 'read_only',
											});
										});
								}, 5_000);
							}
						};
						applyPresentation(attachment.presentation);
						terminalPresentationRenewRef.current = async () => {
							if (!terminalPresentationControllerRef.current) return;
							const state = await attachment.changePresentation('renew');
							if (bindingFence.isCurrent(binding)) applyPresentation(state);
						};
						terminalPresentationActionRef.current = async () => {
							let state: TerminalPresentationState;
							try {
								state = await attachment.changePresentation(
									currentPresentation.holder === undefined
										? 'acquire'
										: 'takeover',
								);
							} catch (error) {
								if (bindingFence.isCurrent(binding)) throw error;
								return;
							}
							if (!bindingFence.isCurrent(binding)) return;
							applyPresentation(state);
							if (state.role === 'controller') fitAndResize(true);
						};
						if (
							queuedPresentationAction !== null &&
							attachment.presentation.role !== 'controller'
						) {
							const mode = queuedPresentationAction;
							queuedPresentationAction = null;
							void attachment
								.changePresentation(mode)
								.then((state) => {
									if (!bindingFence.isCurrent(binding)) return;
									applyPresentation(state);
									if (state.role === 'controller') fitAndResize(true);
								})
								.catch((error: unknown) => {
									if (!bindingFence.isCurrent(binding)) return;
									setServerTerminalError(
										error instanceof Error
											? error.message
											: 'Terminal control takeover failed.',
									);
								});
						} else {
							queuedPresentationAction = null;
						}
						// Xterm serializes writes, but resize is synchronous. Keep one
						// explicit queue so a parser-safe snapshot is restored in its
						// original geometry before a tail resize or any subsequent output
						// reaches the emulator. The same queue also prevents live output
						// delivered during binary hydration from overtaking the tail.
						let terminalRenderQueue = Promise.resolve();
						const renderServerEvent = (event: TerminalStreamEvent) => {
							if (dataReplayDisposed || panelAttachment !== attachment || !bindingFence.isCurrent(binding)) return;
							recoveryController.noteStreamProgress(event);
							terminalRenderQueue = terminalRenderQueue
								.then(async () => {
									if (
										dataReplayDisposed ||
										panelAttachment !== attachment ||
										!bindingFence.isCurrent(binding)
									)
										return;

									if (event.type === 'checkpoint') {
										// Checkpoint bytes are xterm restoration input rather than
										// PTY output. SerializeAddon requires a blank emulator at the
										// geometry used to create the checkpoint, on every attach:
										// this emulator may still show the screen it had before a
										// recovery or a refused resume. Neither the resize nor the
										// restoration bytes may be acknowledged to the server.
										// The screen behind the rendered position is about to go.
										// Until this checkpoint lands, there is no position to resume
										// from: a panel parked mid-restore attaches fresh when shown.
										renderedPositionRef.current = null;
										const restored = await restoreTerminalCheckpoint(
											terminal,
											{
												bytes: event.bytes,
												cols: event.checkpointDimensions.cols,
												rows: event.checkpointDimensions.rows,
											},
											() =>
												!dataReplayDisposed &&
												panelAttachment === attachment &&
												bindingFence.isCurrent(binding),
										);
										if (restored) renderedPositionRef.current = event.position;
									} else if (event.type === 'checkpoint_resize') {
										// A parser-safe checkpoint can have ordered resize
										// transitions in its C→H raw tail. Apply them between the
										// restoration and corresponding output, without claiming
										// viewport control or forwarding a resize to the PTY.
										terminal.resize(
											event.dimensions.cols,
											event.dimensions.rows,
										);
									} else if (event.type === 'output') {
										await renderTerminalOutput(
											event.bytes,
											event.nextPosition,
											attachment,
											!event.replay && event.position >= liveOutputFrom,
										);
									} else if (event.type === 'exit') {
										renderTerminalExit(event.exitCode, event.signal);
									} else if (event.type === 'dimensions') {
										if (!terminalPresentationControllerRef.current) {
											remoteSizeOverrideRef.current = {
												cols: event.cols,
												rows: event.rows,
											};
											setIsRemoteSizeOverrideActive(true);
											applyRemoteTerminalSize(
												root,
												terminal,
												event.cols,
												event.rows,
												() => {
													const currentOverride = remoteSizeOverrideRef.current;
													return (
														terminalRef.current === terminal &&
														currentOverride?.cols === event.cols &&
														currentOverride.rows === event.rows
													);
												},
											);
										}
									} else if (event.type === 'presentation') {
										applyPresentation(event);
									} else if (event.type === 'presentation_unavailable') {
										recordRendererDiagnostic({
											kind: 'terminal-presentation-refused',
											attach: freshPresentation ? 'fresh' : 'resume',
											requestedFromPosition: event.requestedFromPosition,
											replayFrom: event.replayFrom,
											outputPosition: event.outputPosition,
										});
										// A refused resume means the position this display rendered
										// is no longer retained. That is a discontinuity, and it takes
										// the same bounded recovery as a congestion skip: re-attach
										// with a fresh presentation from the live head, keeping the
										// last completed display visible meanwhile.
										const refusal = presentationRefusalSkip(event, {
											freshPresentation,
										});
										if (refusal !== undefined) {
											lastAttachRefused = true;
											beginTerminalResync(refusal);
											return;
										}
										// A fresh presentation was itself refused: no better request
										// exists, so this is a visible, retryable error.
										lastAttachRefused = true;
										setPresentationUnavailable(true);
										setIsTerminalHydrating(false);
										setServerTerminalError(
											'Terminal presentation is unavailable because a complete safe recovery boundary is no longer retained.',
										);
									} else if (isRecoverableSkip(event)) {
										beginTerminalResync(event);
									}
								})
								.catch((error) =>
									failServerTransport(
										new Error(
											`terminal event render failed: ${error instanceof Error ? error.message : String(error)}`,
											{ cause: error },
										),
										binding,
									),
								);
						};
						// Install one catch-all listener before consuming initialEvents. Three
						// sequential filtered listeners leave a handoff window in which a fast
						// exit can be delivered to the output listener and discarded.
						panelEventDisposer = (
							attachment as TerminalPanelAttachment & {
								onEvent(
									listener: (event: TerminalStreamEvent) => void,
								): () => void;
							}
						).onEvent(renderServerEvent);
						for (const event of attachment.initialEvents) {
							renderServerEvent(event);
							if (
								isRecoverableSkip(event) ||
								event.type === 'presentation_unavailable'
							)
								break;
						}
						const initialEventsRendered = terminalRenderQueue;
						void initialEventsRendered.then(() => {
							if (
								dataReplayDisposed ||
								panelAttachment !== attachment ||
								serverAttachmentFailed ||
								!bindingFence.isCurrent(binding)
							)
								return;
							if (recoveryDeadlineTimer !== null)
								window.clearTimeout(recoveryDeadlineTimer);
							recoveryDeadlineTimer = null;
							terminalPanelConnectionContext?.reportConnectionHydrated?.();
							reportTerminalRebindDiagnostic(sessionId, 'attached');

							// A hydrated display is the definition of a completed recovery,
							// and the only thing that returns the controller to streaming.
							recoveryController.noteAttached({ freshPresentation });
							lastAttachRefused = false;

							serverInputQueue?.attach(attachment);
							// Checkpoint restoration must use its saved grid, but that grid is
							// not necessarily the active Dockview panel's viewport. Re-fit after
							// the checkpoint and its ordered tail have completed, before removing
							// the hydration cover. This also replaces any pre-attach measurement
							// with one authoritative current-viewport resize.
							fitAndResizeNow(true);
							setIsTerminalHydrating(false);
							// The initial focus call runs before the asynchronous attachment is ready.
							// During browser connection setup Dockview/layout work can return focus to
							// body, leaving xterm's hidden textarea unable to receive the first key.
							// Restore it when focus is still unclaimed, already in this panel, or
							// left on the project/terminal + control that created this session.
							const activeElement = document.activeElement;
							if (
								props.api.isActive &&
								!upgradeCardHasFocus() &&
								(shouldClaimCreatedTerminalFocus(activeElement) ||
									(activeElement instanceof Node &&
										root.contains(activeElement)))
							) {
								terminal.focus();
								announceTerminalFocus();
							}
						});
					})
					.catch((error: unknown) => {
						if (recoveryDeadlineTimer !== null)
							window.clearTimeout(recoveryDeadlineTimer);
						recoveryDeadlineTimer = null;
						if (dataReplayDisposed || !bindingFence.isCurrent(binding)) return;
						if (isTerminalSessionEndedError(error)) {
							serverAttachmentFailed = true;
							setIsTerminalHydrating(false);
							setPresentationUnavailable(true);
							setTerminalSessionEnded(true);
							setServerTerminalError(
								'This terminal has exited. Open a new terminal to continue.',
							);
							return;
						}
						failServerTransport(
							new Error(
								`terminal attachment open failed: ${error instanceof Error ? error.message : String(error)}`,
								{ cause: error },
							),
							binding,
						);
					});
			};
			// Invoked by the controller when, and only when, a skip actually starts
			// a recovery. Tearing the display down here rather than at the call
			// site keeps the "is one already pending?" decision in one place.
			prepareRecovery = () => {
				if (panelResizeTimer !== null) {
					window.clearTimeout(panelResizeTimer);
					panelResizeTimer = null;
				}
				if (recoveryDeadlineTimer !== null)
					window.clearTimeout(recoveryDeadlineTimer);
				recoveryDeadlineTimer = null;
				setIsTerminalHydrating(true);
				panelEventDisposer?.();
				panelEventDisposer = null;
				terminalPresentationActionRef.current = async () => {
					queuedPresentationAction =
						latestPresentation?.holder === undefined ? 'acquire' : 'takeover';
				};
				panelAttachment = null;
				if (activeBinding !== null) bindingFence.retire(activeBinding);
				activeBinding = null;
				// Keep what the user typed, and keep accepting it, while the
				// replacement attaches; it is delivered once that holds control.
				serverInputQueue?.handoff();
				// Leave the server attachment in place until resume replaces it.
				// Detaching here drops a just-taken lease and makes Take back
				// control target a dead attachment while the checkpoint loads.
			};
			// A progress display may never become idle. Keep the last completed
			// presentation visible and retry from a current bounded checkpoint.
			//
			// Declining is a real outcome, not a dead end: a newer attachment has
			// already taken this display over, and its own hydration ends the
			// recovery. The controller returns to streaming either way, so a later
			// skip is still honoured.
			requestRecoveryAttach = () => {
				if (dataReplayDisposed || panelAttachment !== null) return 'declined';
				attachServerTerminal({
					client: currentAttachClient,
					clientId: currentAttachClientId,
					fromPosition: 0,
					freshPresentation: true,
					forceResume: true,
					recovery: true,
				});
				return 'attaching';
			};
			const beginTerminalResync = (event: TerminalStreamSkipEvent) => {
				if (dataReplayDisposed || serverAttachmentFailed) return;
				recoveryController.noteEvent(event);
			};
			// The first attachment hydrates the newly created emulator. Later
			// reconnects use the exact cursor xterm has already rendered.
			retryServerAttachmentRef.current = () => {
				if (dataReplayDisposed) return;
				// A single panel attach failure is not proof that the workspace
				// connection is dead. Recovering the host transport remounts every
				// terminal and can leave live shells unattached. Retry this panel.
				serverAttachmentFailed = false;
				recoveryController.reset({ renewConvergenceBudget: true });
				recoveryStartedAt = 0;
				recoveryFailureReason = 'attach-error';
				serverInputQueue?.close();
				setServerTerminalError(null);
				setPresentationUnavailable(false);
				setIsTerminalHydrating(true);
				// A position the server already refused is not worth asking for
				// again; after a refusal Retry requests a fresh presentation.
				const refused = lastAttachRefused;
				attachServerTerminal({
					client: currentAttachClient,
					clientId: currentAttachClientId,
					fromPosition: refused ? 0 : (renderedPositionRef.current ?? 0),
					freshPresentation: refused,
					forceResume: true,
					recovery: false,
				});
			};
			rebindServerAttachmentRef.current = ({
				client: replacementClient,
				clientId: replacementClientId,
			}) => {
				if (dataReplayDisposed) return;
				if (parked) {
					// Nothing to rebind: the replacement client is used when this
					// panel is next shown.
					currentAttachClient = replacementClient;
					currentAttachClientId = replacementClientId;
					return;
				}
				reportTerminalRebindDiagnostic(sessionId, 'started');
				serverAttachmentFailed = false;
				recoveryController.reset();
				if (presentationRenewTimer !== null)
					window.clearTimeout(presentationRenewTimer);
				presentationRenewTimer = null;
				terminalPresentationActionRef.current = () => Promise.resolve();
				terminalPresentationRenewRef.current = () => Promise.resolve();
				panelEventDisposer?.();
				panelEventDisposer = null;
				const staleAttachment = panelAttachment;
				panelAttachment = null;
				if (activeBinding !== null) bindingFence.retire(activeBinding);
				activeBinding = null;
				serverInputQueue?.handoff();
				void staleAttachment?.detach().catch(() => {});
				setServerTerminalError(null);
				setPresentationUnavailable(false);
				setIsTerminalHydrating(true);
				const refused = lastAttachRefused;
				attachServerTerminal({
					client: replacementClient,
					clientId: replacementClientId,
					fromPosition: refused ? 0 : (renderedPositionRef.current ?? 0),
					freshPresentation: refused,
					forceResume: true,
					recovery: false,
				});
			};
			const attachFirstPresentation = () =>
				attachServerTerminal({
					fromPosition: 0,
					freshPresentation: true,
					forceResume: false,
					recovery: false,
				});
			// Let the attachment go while off screen. The emulator, its buffer and
			// the rendered position stay; input is held for the next attachment.
			parkServerAttachmentRef.current = () => {
				if (dataReplayDisposed || parked) return;
				parked = true;
				recoveryController.reset();
				if (recoveryDeadlineTimer !== null)
					window.clearTimeout(recoveryDeadlineTimer);
				recoveryDeadlineTimer = null;
				if (presentationRenewTimer !== null)
					window.clearTimeout(presentationRenewTimer);
				presentationRenewTimer = null;
				terminalPresentationActionRef.current = () => Promise.resolve();
				terminalPresentationRenewRef.current = () => Promise.resolve();
				panelEventDisposer?.();
				panelEventDisposer = null;
				const parkedAttachment = panelAttachment;
				panelAttachment = null;
				if (activeBinding !== null) bindingFence.retire(activeBinding);
				activeBinding = null;
				serverInputQueue?.handoff();
				void parkedAttachment?.detach().catch(() => {});
				// A hydration this interrupted resumes when the panel is shown.
				setIsTerminalHydrating(false);
			};
			// Shown again, or needed while hidden: resume from what this panel
			// already rendered, through the same path a reconnect uses.
			unparkServerAttachmentRef.current = () => {
				if (dataReplayDisposed || !parked) return;
				parked = false;
				if (serverAttachmentFailed) return;
				const renderedPosition = renderedPositionRef.current;
				if (renderedPosition === null) {
					setIsTerminalHydrating(true);
					attachFirstPresentation();
					return;
				}
				const refused = lastAttachRefused;
				attachServerTerminal({
					fromPosition: refused ? 0 : renderedPosition,
					freshPresentation: refused,
					forceResume: true,
					recovery: false,
				});
			};
			if (terminalSessionUnavailable) {
				retryServerAttachmentRef.current = () => {};
				rebindServerAttachmentRef.current = () => {};
				parkServerAttachmentRef.current = () => {};
				unparkServerAttachmentRef.current = () => {};
			} else if (!holdsAttachmentRef.current) {
				// Mounted off screen: attach when first shown.
				parked = true;
				setIsTerminalHydrating(false);
			} else {
				attachFirstPresentation();
			}
		} else {
			// A terminal surface is a detachable server client. There is no Local
			// Electron IPC fallback: doing so would make the renderer a second PTY
			// authority when a server connection is absent or being replaced.
			setIsTerminalHydrating(false);
			setServerTerminalError('The server terminal client is unavailable.');
		}

		const zoomDisposer = subscribeTerminalZoom((zoomLevel) => {
			zoomLevelRef.current = zoomLevel;
			const baseFontSize = settingsRef.current.fontSize ?? 13;
			terminal.options.fontSize = resolveTerminalZoomedFontSize(
				baseFontSize,
				zoomLevel,
			);
			fitAndResize(true);
		});

		const keyDisposer = terminal.onKey(() => {
			announceTerminalUserInput();
		});
		let pastingClipboardText = false;
		const pasteTerminalText = (text: string) => {
			pastingClipboardText = true;
			try {
				terminal.paste(text);
			} finally {
				pastingClipboardText = false;
			}
		};
		pasteTerminalTextRef.current = pasteTerminalText;

		const dataDisposer = terminal.onData((data) => {
			const modifiers = mobileTerminalModifiersRef.current;
			// A latched mobile modifier applies to a key, never to pasted or
			// dropped text: Alt would put ESC in front of it.
			if (
				!pastingClipboardText &&
				hasTerminalMobileModifier(modifiers) &&
				isTerminalMobileModifierTarget(data)
			) {
				consumeMobileTerminalModifiers();
				writePanelInput(applyTerminalMobileModifiers(data, modifiers));
				return;
			}
			// xterm can hand over a whole paste through onData by routes the panel
			// does not flag (a middle-click or selection paste). Text that large
			// from xterm is a paste: give it the chunked path, with progress and
			// Stop. Other sources (macros, dictation) keep the queue's silent path.
			writePanelInput(
				data,
				pastingClipboardText || isLargerThanOnePasteChunk(data),
			);
		});

		const binaryDisposer = terminal.onBinary((data) => {
			if (!useServerTerminal || serverAttachmentFailed) return;
			serverInputQueue?.enqueue(
				Uint8Array.from(data, (char) => char.charCodeAt(0)),
			);
		});

		const resizeDisposer = props.api.onDidDimensionsChange(() => {
			fitAndResize();
		});

		let activeFocusFrame: number | null = null;

		const activeDisposer = props.api.onDidActiveChange((event) => {
			if (!event.isActive) {
				if (activeFocusFrame !== null) {
					window.cancelAnimationFrame(activeFocusFrame);
					activeFocusFrame = null;
				}
				return;
			}

			activeFocusFrame = window.requestAnimationFrame(() => {
				activeFocusFrame = null;
				if (upgradeCardHasFocus() || isTerminalFocusHeld(sessionId)) return;
				terminal.focus();
				announceTerminalFocus();
			});
		});

		// Clicking a background tab while the whole window is unfocused is a two-part
		// macOS interaction: `acceptFirstMouse` (set on the BrowserWindow) delivers the
		// activating mousedown to this terminal, but Chromium then *restores* keyboard
		// focus to the previously focused terminal as the window activates
		// (electron/electron#212, #5900). That restore runs after the pointerdown, so
		// the clicked tab loses and keystrokes go to the old tab. The window 'focus'
		// event fires after the restore, so we re-assert focus there — but only for the
		// panel whose terminal actually received the activating click.
		let pointerDownInsideAt = 0;
		let refocusFrame: number | null = null;
		let refocusTimer: number | null = null;

		const markPointerDownInside = () => {
			pointerDownInsideAt = Date.now();
			announceTerminalUserInput();
		};

		// xterm 6.1 owns touch panning, but its gesture listener cancels the
		// compatibility mousedown that normally focuses its helper textarea.
		// Arm a tap session on down and claim focus on a still release while
		// that trusted event is still in flight so iOS may show the software
		// keyboard. Do not cancel or stop the event: xterm must still receive
		// it for native scrolling and TUI input.
		const tapSession = createTerminalTapSession({
			moveThresholdPx: LONG_PRESS_MOVE_THRESHOLD_PX,
		});
		const focusTerminalFromTouch = () => {
			terminal.focus();
			announceTerminalFocus();
		};
		const legacyTouchPoint = (event: TouchEvent) => {
			const touch = event.changedTouches.item(0);
			if (touch === null) return null;
			return {
				clientX: touch.clientX,
				clientY: touch.clientY,
				pointerId: touch.identifier,
			};
		};

		// Both touch gestures need somewhere to aim their synthesised mouse
		// events. xterm's screen element is where it listens for them; the root
		// is a harmless stand-in if xterm's markup ever moves, since the events
		// then reach no listener rather than the wrong one.
		const touchEventTarget: HTMLElement = screenElement ?? root;
		const touchSelectionDriver = createTerminalTouchSelectionDriver({
			screenElement: touchEventTarget,
			terminal,
		});
		const touchSelection = createTerminalTouchSelectionSession({
			isEnabled: isTouchTextSelectionEnabled,
			moveThresholdPx: LONG_PRESS_MOVE_THRESHOLD_PX,
			onSelectionStart: (point) => {
				setTouchSelectionCopy(null);
				touchSelectionDriver.begin(point);
			},
			onSelectionMove: (point) => touchSelectionDriver.extend(point),
			onSelectionEnd: (point) => {
				touchSelectionDriver.end(point);
				if (!terminal.hasSelection()) return;
				// The pill is positioned against the panel, which is what establishes
				// the containing block for everything the panel overlays.
				const bounds = container.getBoundingClientRect();
				setTouchSelectionCopy(
					touchSelectionCopyAnchor({
						height: bounds.height,
						point: {
							x: point.clientX - bounds.left,
							y: point.clientY - bounds.top,
						},
						width: bounds.width,
					}),
				);
			},
		});

		// While the hold owns the gesture, xterm must not also pan. Swallowing
		// touchmove in the capture phase keeps it from reaching xterm's
		// document-level gesture listener at all; touchstart and touchend are
		// left alone so that listener's own bookkeeping stays consistent.
		const suppressPanDuringSelection = (event: TouchEvent) => {
			if (!touchSelection.isSelecting()) return;
			// Stopping here also denies the bubble-phase touch handlers below, which
			// are how a browser without pointer events feeds the gesture. Feed it
			// directly before the event goes no further.
			if (shouldFocusTerminalForTouchStart('PointerEvent' in window)) {
				const point = legacyTouchPoint(event);
				if (point !== null) touchSelection.pointerMove(point);
			}
			event.preventDefault();
			event.stopPropagation();
		};

		const showTouchLinkMenuAt = (point: TouchSelectionPoint) =>
			activateTerminalLinkAtTouch({
				linkUnderPointer: () => hoveredLinkRef.current,
				open: (uri) =>
					setTouchLinkMenu({
						x: point.clientX,
						y: point.clientY,
						uri,
						text: hoveredLinkTextRef.current ?? uri,
					}),
				point,
				screenElement: touchEventTarget,
			});

		const activateTouchTap = (point: TouchSelectionPoint) => {
			// Links keep their menu even inside a mouse-reporting program.
			if (showTouchLinkMenuAt(point)) return;
			activateTerminalTuiAtTouch({
				screenElement: touchEventTarget,
				terminal,
				point,
			});
			focusTerminalFromTouch();
		};

		const handleTouchPointerDown = (event: PointerEvent) => {
			if (!shouldFocusTerminalForTouchPointer(event.pointerType)) return;
			// xterm cancels the compatibility mousedown a touch would send, so the
			// menu's own outside-click dismissal never sees a tap on the terminal.
			setTouchLinkMenu(null);
			setTouchSelectionCopy(null);
			tapSession.pointerDown(event);
			touchSelection.pointerDown(event);
		};
		const handleTouchPointerMove = (event: PointerEvent) => {
			tapSession.pointerMove(event);
			touchSelection.pointerMove(event);
		};
		const handleTouchPointerUp = (event: PointerEvent) => {
			// A hold that became a selection is not a tap: it must not claim focus
			// and raise the software keyboard over the text just selected.
			const wasSelecting = touchSelection.isSelecting();
			touchSelection.pointerUp(event);
			const isTap = tapSession.pointerUp(event);
			if (wasSelecting || !isTap) return;
			// Keep the keyboard down so it does not cover the link menu.
			activateTouchTap(event);
		};
		const handleTouchPointerCancel = (event: PointerEvent) => {
			tapSession.pointerCancel(event);
			touchSelection.pointerCancel(event);
		};

		const handleTouchStart = (event: TouchEvent) => {
			if (!shouldFocusTerminalForTouchStart('PointerEvent' in window)) return;
			const point = legacyTouchPoint(event);
			if (point === null) return;
			setTouchLinkMenu(null);
			setTouchSelectionCopy(null);
			tapSession.pointerDown(point);
			touchSelection.pointerDown(point);
		};
		const handleTouchMove = (event: TouchEvent) => {
			if (!shouldFocusTerminalForTouchStart('PointerEvent' in window)) return;
			const point = legacyTouchPoint(event);
			if (point === null) return;
			tapSession.pointerMove(point);
			touchSelection.pointerMove(point);
		};
		const handleTouchEnd = (event: TouchEvent) => {
			if (!shouldFocusTerminalForTouchStart('PointerEvent' in window)) return;
			const point = legacyTouchPoint(event);
			if (point === null) return;
			const wasSelecting = touchSelection.isSelecting();
			touchSelection.pointerUp(point);
			const isTap = tapSession.pointerUp(point);
			if (wasSelecting || !isTap) return;
			activateTouchTap(point);
		};
		const handleTouchCancel = (event: TouchEvent) => {
			if (!shouldFocusTerminalForTouchStart('PointerEvent' in window)) return;
			const point = legacyTouchPoint(event);
			if (point === null) return;
			tapSession.pointerCancel(point);
			touchSelection.pointerCancel(point);
		};

		const reassertTerminalFocus = () => {
			props.api.setActive();
			terminal.focus();
			announceTerminalFocus();
		};

		const handleWindowRefocus = () => {
			// macOS delivers the activating pointerdown just before this focus event, so
			// a fresh timestamp means this panel is the one under the click.
			if (
				!shouldRestoreTerminalFocusAfterWindowActivation(
					pointerDownInsideAt,
					Date.now(),
				)
			) {
				return;
			}
			// Re-assert immediately and across the next frame/tick to beat the
			// focus-restore regardless of exactly when Chromium runs it.
			reassertTerminalFocus();
			if (refocusFrame !== null) {
				window.cancelAnimationFrame(refocusFrame);
			}
			refocusFrame = window.requestAnimationFrame(() => {
				refocusFrame = null;
				reassertTerminalFocus();
			});
			if (refocusTimer !== null) {
				window.clearTimeout(refocusTimer);
			}
			refocusTimer = window.setTimeout(() => {
				refocusTimer = null;
				reassertTerminalFocus();
			}, 0);
		};

		const repaintTerminalOnWindowFocus = () => {
			window.requestAnimationFrame(() => {
				if (terminalRef.current !== terminal) return;
				fitAndResize(true);
				if (terminal.rows > 0) terminal.refresh(0, terminal.rows - 1);
			});
		};

		const focusTerminal = (event: Event) => {
			const customEvent = event as CustomEvent<{ sessionId?: string }>;
			if (
				customEvent.detail?.sessionId &&
				customEvent.detail.sessionId !== sessionId
			) {
				return;
			}
			if (
				isEditTabAwaitingInput() ||
				upgradeCardHasFocus() ||
				isTerminalFocusHeld(sessionId)
			)
				return;

			terminal.focus();
			announceTerminalFocus();
		};

		const clearTerminal = (event: Event) => {
			const customEvent = event as CustomEvent<{ sessionId?: string }>;
			if (
				!shouldClearTerminalForSession(customEvent.detail?.sessionId, sessionId)
			) {
				return;
			}

			clearTerminalViewport({
				clear: () => terminal.clear(),
				focus: () => terminal.focus(),
				announceFocus: announceTerminalFocus,
			});
		};

		const copyTerminal = (event: Event) => {
			const customEvent = event as CustomEvent<{ sessionId?: string }>;
			if (customEvent.detail?.sessionId !== sessionId) {
				return;
			}

			copySelectionToClipboard();
		};

		const focusTerminalNote = (event: Event) => {
			const customEvent = event as CustomEvent<{ sessionId?: string }>;
			if (customEvent.detail?.sessionId !== sessionId) {
				return;
			}

			const note = noteRef.current;
			if (!note) {
				return;
			}

			note.focus();
			note.setSelectionRange(note.value.length, note.value.length);
		};

		const handleExplorerPathDrop = (event: Event) => {
			const customEvent = event as CustomEvent<{
				path?: string;
				sessionId?: string;
			}>;
			if (
				customEvent.detail?.sessionId !== sessionId ||
				!customEvent.detail.path
			) {
				return;
			}

			const pathText = terminalDropPathText(
				customEvent.detail.path,
				pathQuotingRef.current,
			);
			if (pathText === null) {
				writeFileUploadFailure('file drop', REFUSED_DROP_REASON);
				return;
			}
			// A paste, not raw input: bracketed when the program asked for it.
			pasteTerminalText(`${pathText} `);
			terminal.focus();
			announceTerminalFocus();
		};

		const resizeObserver = new ResizeObserver(() => {
			fitAndResize();
		});

		const searchResultsDisposer = searchAddon.onDidChangeResults((event) => {
			setSearchSummary({
				index: event.resultCount > 0 ? event.resultIndex + 1 : 0,
				count: event.resultCount,
			});
		});

		const handleDragEnter = (event: DragEvent) => {
			if (
				!event.dataTransfer ||
				!shouldInterceptTerminalDrop(
					event.dataTransfer,
					fileDropRouteRef.current.resolveNativePath,
				)
			) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			event.dataTransfer.dropEffect = 'copy';
		};

		const handleDragOver = (event: DragEvent) => {
			if (
				!event.dataTransfer ||
				!shouldInterceptTerminalDrop(
					event.dataTransfer,
					fileDropRouteRef.current.resolveNativePath,
				)
			) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			event.dataTransfer.dropEffect = 'copy';
		};

		const handleDrop = async (event: DragEvent) => {
			if (
				!event.dataTransfer ||
				!shouldInterceptTerminalDrop(
					event.dataTransfer,
					fileDropRouteRef.current.resolveNativePath,
				)
			) {
				return;
			}

			// Claim only terminal file/path drops. Dockview panel drags must reach
			// Dockview's own drop target so it can reorder and split groups.
			event.preventDefault();
			event.stopPropagation();

			const route = fileDropRouteRef.current;
			const dataTransfer = event.dataTransfer;
			let droppedText: string | null = null;
			// A remote terminal never receives a path from this machine: its File
			// drops are uploaded instead, whatever text the drag also carries.
			if (
				dataTransfer.files.length === 0 ||
				route.resolveNativePath !== undefined ||
				dataTransfer.types.includes('terminay/path')
			) {
				const drop = readTerminalDrop(
					dataTransfer,
					route.resolveNativePath,
					pathQuotingRef.current,
				);
				if (drop?.kind === 'refused') {
					writeFileUploadFailure('file drop', REFUSED_DROP_REASON);
					return;
				}
				droppedText = drop?.text ?? null;
			}
			if (!droppedText && dataTransfer.files.length > 0) {
				// Read before the first await: the browser empties the drop's items
				// once this handler yields.
				const dropped = droppedFileSources(
					dataTransfer.files,
					dataTransfer.items as unknown as TerminalDropItems,
				);
				if (dropped.hasFolder) {
					writeFileUploadFailure(
						'file drop',
						'folders cannot be copied to this terminal’s server',
					);
					return;
				}
				droppedText = await uploadFilesToTerminal(dropped.files, 'file drop');
			}
			if (!droppedText) return;

			// A paste, not raw input: bracketed when the program asked for it.
			pasteTerminalText(`${droppedText} `);
			terminal.focus();
			announceTerminalFocus();
		};

		const handleNativeTerminalPaste = (event: ClipboardEvent) => {
			if (canUseDesktopTerminalClipboard()) {
				// macOS Edit > Paste can bypass xterm's key handler. Intercept the
				// trusted native paste before xterm consumes only text clipboard data,
				// then use the same Desktop smart-paste path as Cmd+V.
				event.preventDefault();
				event.stopPropagation();
				pasteFromDesktopClipboardRef.current(announceTerminalUserInput);
				return;
			}

			const text = browserPasteText(event, false);
			if (text !== undefined) {
				// Left to xterm, the text would reach onData whole and without the
				// paste flag: one write too large to encode, or more than the
				// keyboard bound. Claim it for the chunked paste path. xterm's own
				// listener ignores defaultPrevented, so stop the event as well.
				event.preventDefault();
				event.stopPropagation();
				announceTerminalUserInput();
				pasteTerminalText(text);
				return;
			}

			if (!shouldClaimBrowserImagePaste(event, false)) {
				announceTerminalUserInput();
				return;
			}

			event.preventDefault();
			event.stopPropagation();
			const context = browserClipboardContextRef.current;
			void pasteOrMaterializeTerminalClipboard(
				() => readPasteEventClipboard(event),
				{
					announceInput: announceTerminalUserInput,
					paste: pasteTerminalText,
					focus: () => terminal.focus(),
					escapePath: (path: string) =>
						escapeTerminalPathForShell(path, pathQuotingRef.current),
					onImageUploadFailed: () => {
						terminal.write(
							'\r\n\x1b[31m[clipboard image failed: the file could not be uploaded]\x1b[0m\r\n',
						);
					},
					...(context === undefined
						? {}
						: {
								materializeImage: (image) =>
									context.client.materializeClipboardImage({
										identity: context.identity,
										mimeType: image.mimeType,
										bytes: image.bytes,
									}),
							}),
				},
			);
		};

		// Commands initiated by another renderer surface (for example dictation)
		// must use this panel's exact attachment when it is server-backed. The
		// panel owns the ordered input queue, so this cannot bypass its transport
		// failure handling or fall back to broad terminal IPC.
		const handlePanelInput = (event: Event) => {
			const detail = (
				event as CustomEvent<{ sessionId?: unknown; data?: unknown }>
			).detail;
			if (detail?.sessionId !== sessionId || typeof detail.data !== 'string') {
				return;
			}
			// Input dispatched to a parked panel attaches it; the queue holds the
			// input until the attachment controls the session.
			if (parked) unparkServerAttachmentRef.current();
			writePanelInput(detail.data);
		};

		const dragListenerOptions = { capture: true } as const;
		const pasteListenerOptions = { capture: true } as const;
		const contextReaderDisposer = props.params.registerTerminalContextReader?.(
			sessionId,
			() => ({
				recentOutput: getRecentTerminalOutput(terminal),
			}),
		);

		resizeObserver.observe(root);
		container.addEventListener(
			'dragenter',
			handleDragEnter,
			dragListenerOptions,
		);
		container.addEventListener('dragover', handleDragOver, dragListenerOptions);
		container.addEventListener('drop', handleDrop, dragListenerOptions);
		root.addEventListener('dragenter', handleDragEnter, dragListenerOptions);
		root.addEventListener('dragover', handleDragOver, dragListenerOptions);
		root.addEventListener('drop', handleDrop, dragListenerOptions);
		root.addEventListener(
			'paste',
			handleNativeTerminalPaste,
			pasteListenerOptions,
		);
		root.addEventListener('contextmenu', openTerminalContextMenu);
		root.addEventListener('pointerdown', announceTerminalUserInput);
		root.addEventListener('pointerdown', markPointerDownInside);
		root.addEventListener('pointerdown', handleTouchPointerDown);
		root.addEventListener('pointermove', handleTouchPointerMove);
		root.addEventListener('pointerup', handleTouchPointerUp);
		root.addEventListener('pointercancel', handleTouchPointerCancel);
		root.addEventListener('touchmove', suppressPanDuringSelection, {
			capture: true,
			passive: false,
		});
		root.addEventListener('touchstart', handleTouchStart);
		root.addEventListener('touchmove', handleTouchMove);
		root.addEventListener('touchend', handleTouchEnd);
		root.addEventListener('touchcancel', handleTouchCancel);
		window.addEventListener('focus', handleWindowRefocus);
		window.addEventListener('focus', repaintTerminalOnWindowFocus);
		window.addEventListener('terminay-focus-terminal', focusTerminal);
		window.addEventListener('terminay-focus-terminal-note', focusTerminalNote);
		window.addEventListener(CLEAR_TERMINAL_EVENT, clearTerminal);
		window.addEventListener(COPY_TERMINAL_EVENT, copyTerminal);
		window.addEventListener(
			DROP_FILE_EXPLORER_PATH_EVENT,
			handleExplorerPathDrop,
		);
		window.addEventListener(TERMINAL_PANEL_INPUT_EVENT, handlePanelInput);
		if (!upgradeCardHasFocus()) {
			terminal.focus();
			announceTerminalFocus();
		}

		return () => {
			deferFitRef.current = () => {};
			resumeDeferredFitRef.current = () => {};
			searchResultsDisposer.dispose();
			resizeObserver.disconnect();
			container.removeEventListener(
				'dragenter',
				handleDragEnter,
				dragListenerOptions,
			);
			container.removeEventListener(
				'dragover',
				handleDragOver,
				dragListenerOptions,
			);
			container.removeEventListener('drop', handleDrop, dragListenerOptions);
			root.removeEventListener(
				'dragenter',
				handleDragEnter,
				dragListenerOptions,
			);
			root.removeEventListener('dragover', handleDragOver, dragListenerOptions);
			root.removeEventListener('drop', handleDrop, dragListenerOptions);
			root.removeEventListener(
				'paste',
				handleNativeTerminalPaste,
				pasteListenerOptions,
			);
			root.removeEventListener('contextmenu', openTerminalContextMenu);
			root.removeEventListener('pointerdown', announceTerminalUserInput);
			root.removeEventListener('pointerdown', markPointerDownInside);
			root.removeEventListener('pointerdown', handleTouchPointerDown);
			root.removeEventListener('pointermove', handleTouchPointerMove);
			root.removeEventListener('pointerup', handleTouchPointerUp);
			root.removeEventListener('pointercancel', handleTouchPointerCancel);
			root.removeEventListener('touchstart', handleTouchStart);
			root.removeEventListener('touchmove', handleTouchMove);
			root.removeEventListener('touchend', handleTouchEnd);
			root.removeEventListener('touchcancel', handleTouchCancel);
			root.removeEventListener('touchmove', suppressPanDuringSelection, {
				capture: true,
			});
			tapSession.dispose();
			touchSelection.dispose();
			window.removeEventListener('focus', handleWindowRefocus);
			window.removeEventListener('focus', repaintTerminalOnWindowFocus);
			if (refocusFrame !== null) {
				window.cancelAnimationFrame(refocusFrame);
			}
			if (refocusTimer !== null) {
				window.clearTimeout(refocusTimer);
			}
			window.removeEventListener('terminay-focus-terminal', focusTerminal);
			window.removeEventListener(
				'terminay-focus-terminal-note',
				focusTerminalNote,
			);
			window.removeEventListener(CLEAR_TERMINAL_EVENT, clearTerminal);
			window.removeEventListener(COPY_TERMINAL_EVENT, copyTerminal);
			window.removeEventListener(
				DROP_FILE_EXPLORER_PATH_EVENT,
				handleExplorerPathDrop,
			);
			window.removeEventListener(TERMINAL_PANEL_INPUT_EVENT, handlePanelInput);
			activeDisposer.dispose();
			if (activeFocusFrame !== null) {
				window.cancelAnimationFrame(activeFocusFrame);
			}
			if (resizeFrame !== null) {
				window.cancelAnimationFrame(resizeFrame);
			}
			resizeDisposer.dispose();
			keyDisposer.dispose();
			dataDisposer.dispose();
			binaryDisposer.dispose();
			panelEventDisposer?.();
			if (presentationRenewTimer !== null)
				window.clearTimeout(presentationRenewTimer);
			if (panelResizeTimer !== null) window.clearTimeout(panelResizeTimer);
			recoveryController.dispose();
			if (recoveryDeadlineTimer !== null)
				window.clearTimeout(recoveryDeadlineTimer);
			dataReplayDisposed = true;
			bindingFence.retire();
			activeBinding = null;
			serverInputQueue?.close();
			clearPasteProgressTimer();
			const attachmentToDetach = panelAttachment;
			panelAttachment = null;
			terminalPanelResizeRef.current = () => {};
			terminalPresentationActionRef.current = () => Promise.resolve();
			pasteTerminalTextRef.current = () => {};
			cancelTerminalPasteRef.current = () => {};
			resumeTerminalInputRef.current = () => false;
			retryServerAttachmentRef.current = () => {};
			rebindServerAttachmentRef.current = () => {};
			parkServerAttachmentRef.current = () => {};
			unparkServerAttachmentRef.current = () => {};
			terminalPresentationControllerRef.current = false;
			pendingPanelResize = null;
			if (attachmentToDetach !== null)
				void attachmentToDetach.detach().catch(() => {});
			contextReaderDisposer?.();
			zoomDisposer?.();
			screenElement?.removeEventListener(
				'mousedown',
				preventModifierLinkSelection,
			);
			searchAddonRef.current = null;
			fitAddonRef.current = null;
			webglRendererRef.current?.dispose();
			webglRendererRef.current = null;
			webglCustomGlyphsRef.current = null;
			terminalRef.current = null;
			renderedPositionRef.current = null;
			hoveredLinkRef.current = null;
			hoveredLinkTextRef.current = null;
			restoreMouseReportCoords();
			terminal.dispose();
		};
	}, [
		announceTerminalFocus,
		props.api,
		props.params.registerTerminalContextReader,
		props.params.sessionId,
		props.params.terminalClientFromPosition,
		props.params.terminalClientId,
		props.params.terminalClientIdentity,
		props.params.terminalClientMode,
		props.params.terminalPanelClient,
		resolvedTerminalClient,
		consumeMobileTerminalModifiers,
		settingsClient,
	]);

	useEffect(() => {
		if (terminalClientContext?.client === undefined) return;
		if (
			boundTerminalClientRef.current === terminalClientContext.client &&
			boundHydrationReporterRef.current ===
				terminalClientContext.reportConnectionHydrated
		)
			return;
		boundTerminalClientRef.current = terminalClientContext.client;
		boundHydrationReporterRef.current =
			terminalClientContext.reportConnectionHydrated;
		const replacementTerminalClient =
			terminalClientContext.applicationClient === undefined
				? terminalClientContext.client
				: new TerminayTerminalClient(terminalClientContext.applicationClient);
		const replacementClient = new TerminayTerminalPanelClient(
			replacementTerminalClient,
		);
		panelClientDelegateRef.current = replacementClient;
		rebindServerAttachmentRef.current({
			client: replacementClient,
			clientId: terminalClientContext.clientId,
		});
	}, [
		terminalClientContext?.applicationClient,
		terminalClientContext?.client,
		terminalClientContext?.clientId,
		terminalClientContext?.reportConnectionHydrated,
	]);

	useEffect(() => {
		settingsRef.current = settings;

		const terminal = terminalRef.current;
		const fitAddon = fitAddonRef.current;
		const root = xtermRootRef.current;
		if (!terminal || !fitAddon || !root) {
			return;
		}

		applyTerminalSettings(
			terminal,
			settings,
			props.params.color,
			zoomLevelRef.current,
		);
		if (webglCustomGlyphsRef.current !== settings.customGlyphs) {
			webglRendererRef.current?.dispose();
			const nextRenderer = attachTerminalWebglRenderer(
				terminal,
				() =>
					new WebglAddon(
						createTerminalWebglAddonOptions(settings.customGlyphs),
					),
			);
			webglRendererRef.current = nextRenderer;
			webglCustomGlyphsRef.current = settings.customGlyphs;
		}
		const remoteSizeOverride = remoteSizeOverrideRef.current;
		if (remoteSizeOverride) {
			applyRemoteTerminalSize(
				root,
				terminal,
				remoteSizeOverride.cols,
				remoteSizeOverride.rows,
				() => {
					const currentOverride = remoteSizeOverrideRef.current;
					return (
						terminalRef.current === terminal &&
						currentOverride?.cols === remoteSizeOverride.cols &&
						currentOverride.rows === remoteSizeOverride.rows
					);
				},
			);
			return;
		}

		const refreshFrame = window.requestAnimationFrame(() => {
			if (terminalRef.current === terminal && !workspaceVisibleRef.current) {
				deferFitRef.current(true);
				return;
			}
			if (
				terminalRef.current !== terminal ||
				root.clientWidth <= 0 ||
				root.clientHeight <= 0
			) {
				return;
			}
			// Font metrics settle asynchronously inside xterm. Refreshing in the
			// settings update turn can leave its retained buffer intact while the
			// row renderer remains empty. Re-fit and repaint after those metrics
			// have committed; this never replays server bytes.
			clearRemoteTerminalElementSize(root, terminal);
			fitAddon.fit();
			updateTerminalGridMetadata(root, terminal.cols, terminal.rows);
			if (terminal.rows > 0) terminal.refresh(0, terminal.rows - 1);
			const useServerTerminal =
				resolvedTerminalClient.panelClient !== undefined &&
				resolvedTerminalClient.identity !== undefined &&
				resolvedTerminalClient.clientId !== undefined;
			if (useServerTerminal) {
				terminalPanelResizeRef.current(terminal.cols, terminal.rows);
			}
		});
		return () => window.cancelAnimationFrame(refreshFrame);
	}, [
		props.params.color,
		props.params.sessionId,
		resolvedTerminalClient,
		settings,
	]);

	useEffect(() => {
		const note = noteRef.current;
		if (!note) {
			return;
		}

		const nextText = props.params.terminalNote ?? '';
		if (note.value !== nextText && note.ownerDocument.activeElement !== note) {
			note.value = nextText;
		}
		note.style.height = '0px';
		note.style.height = `${note.scrollHeight}px`;
	}, [props.params.terminalNote]);

	const resizeNote = () => {
		const note = noteRef.current;
		if (!note) {
			return;
		}

		note.style.height = '0px';
		note.style.height = `${note.scrollHeight}px`;
	};

	useEffect(() => {
		if (!isSearchOpen) {
			runSearchAction((searchAddon) => {
				searchAddon.clearDecorations();
				searchAddon.clearActiveDecoration();
			});
			setSearchSummary({ index: 0, count: 0 });
			// This also runs when the panel mounts.
			if (!upgradeCardHasFocus()) terminalRef.current?.focus();
			return;
		}

		window.requestAnimationFrame(() => {
			searchInputRef.current?.focus();
			searchInputRef.current?.select();
		});
	}, [isSearchOpen, runSearchAction]);

	useEffect(() => {
		if (!searchQuery) {
			runSearchAction((searchAddon) => {
				searchAddon.clearDecorations();
				searchAddon.clearActiveDecoration();
			});
			setSearchSummary({ index: 0, count: 0 });
			return;
		}

		runSearchAction((searchAddon) => {
			searchAddon.findNext(searchQuery, SEARCH_OPTIONS[appearance]);
		});
	}, [searchQuery, runSearchAction]);

	const closeSearch = () => {
		setIsSearchOpen(false);
	};

	const goToNextResult = () => {
		if (!searchQuery) {
			return;
		}

		runSearchAction((searchAddon) => {
			searchAddon.findNext(searchQuery, SEARCH_OPTIONS[appearance]);
		});
	};

	const goToPreviousResult = () => {
		if (!searchQuery) {
			return;
		}

		runSearchAction((searchAddon) => {
			searchAddon.findPrevious(searchQuery, SEARCH_OPTIONS[appearance]);
		});
	};

	const terminalPanelStyle = {
		'--terminal-panel-surface': resolveTerminalTheme(
			settings,
			props.params.color,
		).background,
		'--terminal-note-color': props.params.color || settings.theme.cursor,
		// What the workflow panel and drawer reserve, for overlays that must stay
		// inside the terminal's own area (absolute children ignore the padding).
		'--terminal-reserved-right': `${workflowReserved}px`,
		'--terminal-reserved-bottom': `${workflowReservedHeight}px`,
		...(workflowReserved > 0
			? { paddingRight: `${workflowReserved}px`, boxSizing: 'border-box' }
			: {}),
		...(workflowReservedHeight > 0
			? { paddingBottom: `${workflowReservedHeight}px`, boxSizing: 'border-box' }
			: {}),
	} as CSSProperties;

	const copyTouchSelection = () => {
		const selectedText = terminalRef.current?.getSelection() ?? '';
		setTouchSelectionCopy(null);
		terminalRef.current?.clearSelection();
		void copyTerminalSelection(selectedText, writeClipboardText);
	};

	const clipboardShortcuts = terminalClipboardShortcutLabels(
		navigator.platform.toLowerCase().includes('mac'),
	);
	const copyContextMenuSelection = () => {
		const selectedText = terminalRef.current?.getSelection() ?? '';
		void copyTerminalSelection(selectedText, writeClipboardText);
	};

	const pasteFromContextMenu = () => {
		if (!terminalRef.current) {
			return;
		}

		pasteFromFocusedTerminal(() => {
			window.dispatchEvent(
				new CustomEvent('terminay-terminal-user-input', {
					detail: { sessionId: props.params.sessionId },
				}),
			);
		});
	};

	// The server resolves the selection against this terminal's working
	// directory; the client sends only the text (ADR-0160).
	const canOpenSelectedPath =
		terminalClientContext?.openFileTab !== undefined &&
		terminalClientContext.serverCapabilities?.includes(
			TERMINAL_OPEN_PATH_CAPABILITY,
		) === true;
	const openSelectedPath = (text: string) => {
		const context = terminalClientContext;
		if (context === null || context.openFileTab === undefined) return;
		const openFileTab = context.openFileTab;
		setOpenPathNotice(null);
		void context.client
			.openPath({
				identity: {
					serverId: context.serverId,
					projectId: context.projectId,
					sessionId: props.params.sessionId,
				},
				text,
				...(context.linkedFolderId === undefined
					? {}
					: { folderId: context.linkedFolderId }),
			})
			.then((result) => {
				openFileTab(
					result.path,
					result.kind === 'grant' ? { grantId: result.grantId } : undefined,
				);
			})
			.catch((error: unknown) => {
				setOpenPathNotice(openPathFailureMessage(error));
			});
	};

	const copyContextMenuLink = (link: string) => {
		void copyTerminalSelection(link, writeClipboardText);
	};

	const touchLinkBrowserUrl =
		touchLinkMenu && BROWSER_HANDOFF_PLATFORM
			? platformBrowserUrl(touchLinkMenu.uri, BROWSER_HANDOFF_PLATFORM)
			: null;

	return (
		<div
			className={`terminal-panel${
				isRemoteSizeOverrideActive
					? ' terminal-panel--remote-size-override'
					: ''
			}`}
			data-terminay-terminal-session-id={props.params.sessionId}
			ref={containerRef}
			style={terminalPanelStyle}
		>
			{degradedTerminalBanner(degraded, dismissDegraded)}
			{hasTerminalNote ? (
				<div className="terminal-note-shell">
					<textarea
						ref={noteRef}
						className="terminal-note-editor"
						aria-label="Terminal note"
						placeholder="Add a note for this terminal…"
						rows={1}
						value={props.params.terminalNote ?? ''}
						onChange={(event) => {
							props.params.onUpdateNote?.(event.currentTarget.value);
						}}
						onInput={() => {
							resizeNote();
						}}
						onPaste={() => {
							window.requestAnimationFrame(resizeNote);
						}}
						onPointerDown={(event) => event.stopPropagation()}
						onKeyDown={(event) => {
							if (shouldReturnFocusToTerminalFromNote(event)) {
								event.preventDefault();
								event.stopPropagation();
								terminalRef.current?.focus();
								announceTerminalFocus();
								return;
							}

							// Notes are workspace metadata, never terminal input. Keep all
							// ordinary editor keystrokes out of Dockview/xterm as well.
							event.stopPropagation();
						}}
					/>
				</div>
			) : null}
			{isSearchOpen ? (
				<search className="terminal-search tds-dark" aria-label="Search terminal output">
					<input
						ref={searchInputRef}
						type="search"
						className="terminal-search-input"
						value={searchQuery}
						onChange={(event) => setSearchQuery(event.target.value)}
						onBlur={() =>
							runSearchAction((searchAddon) => {
								searchAddon.clearActiveDecoration();
							})
						}
						onKeyDown={(event) => {
							if (event.key === 'Escape') {
								event.preventDefault();
								closeSearch();
								return;
							}

							if (event.key === 'Enter') {
								event.preventDefault();
								if (event.shiftKey) {
									goToPreviousResult();
									return;
								}

								goToNextResult();
							}
						}}
						placeholder="Find in terminal"
						aria-label="Find in terminal"
					/>
					<span className="terminal-search-count" aria-live="polite">
						{searchSummary.count > 0
							? `${searchSummary.index}/${searchSummary.count}`
							: '0 results'}
					</span>
					<Button
						kind="quiet"
						onClick={goToPreviousResult}
						aria-label="Previous match"
					>
						Previous
					</Button>
					<Button
						kind="quiet"
						onClick={goToNextResult}
						aria-label="Next match"
					>
						Next
					</Button>
					<IconButton icon="close" label="Close search" onClick={closeSearch} />
				</search>
			) : null}
			{terminalPresentation?.role === 'read_only' &&
			!presentationUnavailable ? (
				<div
					className="terminal-presentation-control tds-dark"
					role="status"
					aria-live="polite"
				>
					<span className="tds-slot" aria-hidden="true">
						<Icon of={MonitorSmartphone} />
					</span>
					<span className="terminal-presentation-control__text">
						{terminalPresentation.holder === undefined
							? 'No device has control.'
							: 'Another device has control.'}
					</span>
					<Button
						kind="quiet"
						aria-label="Take control of this terminal"
						onClick={() =>
							void terminalPresentationActionRef
								.current()
								.catch((error: unknown) => {
									setServerTerminalError(
										error instanceof Error
											? error.message
											: 'Terminal control takeover failed.',
									);
								})
						}
					>
						Take control
					</Button>
				</div>
			) : null}
			{/* A sibling, not a child: the terminal effect clears the xterm root's
			    own markup, so nothing React renders may live inside it. */}
			<div className="terminal-panel-root" ref={xtermRootRef} />
			{/* Reserved for minimised app-window tabs; zero height without one. */}
			<div className="terminal-app-window-rail" aria-hidden="true" />
			{/* An agent's request waits at the bottom of the pane, under the output
			    and the rail, so app windows end above it; the phone's keys row
			    stays last, next to the keyboard. */}
			{mcpApprovals === undefined ? null : (
				<McpApprovalStrip pending={mcpApprovals} />
			)}
			{workflowView === undefined ||
			workflowLayout === undefined ||
			!terminalClientContext ? null : (
				<WorkflowPanel
					view={workflowView}
					workflows={terminalWorkflow.views}
					onChoose={chooseWorkflow}
					mode={workflowLayout.mode}
					notes={workflowNotes}
					width={workflowLayout.width}
					maxWidth={workflowLayout.maxWidth}
					{...(workflowRail === undefined ? {} : { railWidth: workflowRail })}
					overlayWidth={overlayWidth(
						workflowChosenWidth,
						workflowGeometry?.paneWidth,
					)}
					onPreviewWidth={setWorkflowPreviewWidth}
					target={{
						serverId: terminalClientContext.serverId,
						projectId: terminalClientContext.projectId,
						sessionId: props.params.sessionId,
					}}
					{...(terminalWorkflow.server === undefined
						? {}
						: { client: terminalWorkflow.server.client })}
					focusTerminal={() => terminalRef.current?.focus()}
				/>
			)}
			{workflowView === undefined ||
			workflowDrawer === undefined ||
			!terminalClientContext ? null : (
				<WorkflowDrawer
					view={workflowView}
					workflows={terminalWorkflow.views}
					onChoose={chooseWorkflow}
					mode={workflowDrawer.mode}
					height={workflowDrawer.height}
					overlayHeight={workflowDrawer.overlayHeight}
					target={{
						serverId: terminalClientContext.serverId,
						projectId: terminalClientContext.projectId,
						sessionId: props.params.sessionId,
					}}
					{...(terminalWorkflow.server === undefined
						? {}
						: { client: terminalWorkflow.server.client })}
					focusTerminal={() => terminalRef.current?.focus()}
				/>
			)}
			{touchSelectionCopy ? (
				<Button
					className="terminal-touch-selection-copy tds-dark"
					style={{
						left: `${touchSelectionCopy.x}px`,
						top: `${touchSelectionCopy.y}px`,
					}}
					onClick={copyTouchSelection}
				>
					Copy
				</Button>
			) : null}
			{/* Bottom overlays share one stack inside the terminal's area (beside the
			    workflow panel, above the drawer and app-window rail), so none covers
			    another; the recovery banner sits nearest the edge. */}
			{terminalInputNotice ||
			openPathNotice ||
			fileDropProgress ||
			terminalPasteProgress ||
			(serverTerminalError && !connectionReconnecting) ? (
				<div className="terminal-panel-bottom-overlays tds-dark">
					{fileDropProgress ? (
						<div className="terminal-paste-progress">
							<span
								role="status"
								aria-live="polite"
								aria-label={`Copying files to the server: ${dropPercent(fileDropProgress)}%`}
							>
								Uploading {dropPercent(fileDropProgress)}%
							</span>
							<progress
								max={Math.max(fileDropProgress.totalBytes, 1)}
								value={fileDropProgress.sentBytes}
							/>
							<Button
								kind="quiet"
								onMouseDown={(event) => event.preventDefault()}
								onClick={() => {
									fileDropAbortRef.current?.abort();
									terminalRef.current?.focus();
								}}
							>
								Stop
							</Button>
						</div>
					) : null}
					{terminalPasteProgress ? (
						<div className="terminal-paste-progress">
							<span
								role="status"
								aria-live="polite"
								aria-label={`Pasting into terminal: ${Math.round((terminalPasteProgress.completedBytes / terminalPasteProgress.totalBytes) * 100)}%`}
							>
								Pasting{' '}
								{Math.round(
									(terminalPasteProgress.completedBytes /
										terminalPasteProgress.totalBytes) *
										100,
								)}
								%
							</span>
							<progress
								max={terminalPasteProgress.totalBytes}
								value={terminalPasteProgress.completedBytes}
							/>
							<Button
								kind="quiet"
								onMouseDown={(event) => event.preventDefault()}
								onClick={() => cancelTerminalPasteRef.current()}
							>
								Stop
							</Button>
						</div>
					) : null}
					{terminalInputNotice ? (
						<div className="terminal-input-notice" role="alert">
							<span>{terminalInputNotice.message}</span>
							<Button off={!terminalInputNotice.canContinue} onClick={() => {
								if (!resumeTerminalInputRef.current()) return;
								setTerminalInputNotice(null);
								terminalRef.current?.focus();
							}}>{!terminalInputNotice.canContinue ? 'Waiting for terminal' : terminalInputNotice.kind === 'overflow' ? 'Continue typing' : 'Dismiss'}</Button>
						</div>
					) : null}
					{openPathNotice ? (
						<div className="terminal-input-notice" role="alert" data-terminal-open-path-notice="">
							<span>{openPathNotice}</span>
							<Button
								onMouseDown={(event) => event.preventDefault()}
								onClick={() => setOpenPathNotice(null)}
							>
								Dismiss
							</Button>
						</div>
					) : null}
					{serverTerminalError && !connectionReconnecting ? (
						<div className="terminal-panel-connection-error" role="alert">
							<p>{serverTerminalError}</p>
							{isTerminalRetryActionable({
								presentationUnavailable,
								sessionEnded: terminalSessionEnded,
							}) ? (
								<Button onClick={() => retryServerAttachmentRef.current()}>
									Retry connection
								</Button>
							) : null}
						</div>
					) : null}
				</div>
			) : null}
			{isClipboardFallbackOpen ? (
				<div
					className="terminal-clipboard-fallback tds-dark"
					role="dialog"
					aria-modal="true"
					aria-label="Paste into terminal"
				>
					<p className="terminal-clipboard-fallback__hint">
						This browser would not hand over the clipboard. Touch and hold the
						box below, then choose Paste.
					</p>
					<textarea
						className="terminal-clipboard-fallback__input"
						autoComplete="off"
						autoCorrect="off"
						autoCapitalize="off"
						spellCheck={false}
						aria-label="Paste target"
						ref={clipboardFallbackInputRef}
						onPaste={acceptClipboardFallbackPaste}
						onKeyDown={(event) => {
							if (event.key === 'Escape') {
								event.preventDefault();
								closeClipboardFallback();
							}
						}}
					/>
					<div className="terminal-clipboard-fallback__actions">
						<Button
							kind="primary"
							onPointerDown={(event) => event.preventDefault()}
							onClick={() =>
								commitClipboardFallbackText(
									clipboardFallbackInputRef.current?.value ?? '',
								)
							}
						>
							Insert
						</Button>
						<Button onClick={closeClipboardFallback}>Cancel</Button>
					</div>
				</div>
			) : null}
			{isMobileKeyboardVisible && isPanelFocused ? (
				<fieldset
					className="terminal-mobile-keyboard-accessory"
					aria-label="Terminal keyboard controls"
				>
					<button
						type="button"
						className="terminal-mobile-keyboard-accessory__key"
						onPointerDown={preserveMobileTerminalFocus}
						onClick={() => sendMobileTerminalAccessoryInput('\x1b')}
					>
						Esc
					</button>
					<button
						type="button"
						className="terminal-mobile-keyboard-accessory__key"
						onPointerDown={preserveMobileTerminalFocus}
						onClick={() => sendMobileTerminalAccessoryInput('\t')}
					>
						Tab
					</button>
					<button
						type="button"
						className={mobileTerminalModifierKeyClassName(
							mobileTerminalModifiers.ctrl,
						)}
						aria-pressed={mobileTerminalModifiers.ctrl !== 'off'}
						aria-description={
							mobileTerminalModifiers.ctrl === 'locked' ? 'Locked' : undefined
						}
						onPointerDown={preserveMobileTerminalFocus}
						onClick={() => advanceMobileTerminalModifier('ctrl')}
					>
						{mobileTerminalModifiers.ctrl === 'locked' ? (
							<Lock aria-hidden="true" size={11} strokeWidth={2.75} />
						) : null}
						Ctrl
					</button>
					<button
						type="button"
						className="terminal-mobile-keyboard-accessory__key"
						onPointerDown={preserveMobileTerminalFocus}
						onClick={() => sendMobileTerminalAccessoryInput('\x1b[A')}
						aria-label="Arrow up"
					>
						↑
					</button>
					<button
						type="button"
						className={mobileTerminalModifierKeyClassName(
							mobileTerminalModifiers.shift,
						)}
						aria-pressed={mobileTerminalModifiers.shift !== 'off'}
						aria-description={
							mobileTerminalModifiers.shift === 'locked' ? 'Locked' : undefined
						}
						onPointerDown={preserveMobileTerminalFocus}
						onClick={() => advanceMobileTerminalModifier('shift')}
					>
						{mobileTerminalModifiers.shift === 'locked' ? (
							<Lock aria-hidden="true" size={11} strokeWidth={2.75} />
						) : null}
						Shift
					</button>
					<button
						type="button"
						className="terminal-mobile-keyboard-accessory__key terminal-mobile-keyboard-accessory__key--icon"
						onPointerDown={preserveMobileTerminalFocus}
						onClick={dismissMobileTerminalKeyboard}
						aria-label="Hide keyboard"
					>
						<KeyboardOff aria-hidden="true" size={16} strokeWidth={2} />
					</button>
					<button
						type="button"
						className={mobileTerminalModifierKeyClassName(
							mobileTerminalModifiers.alt,
						)}
						aria-pressed={mobileTerminalModifiers.alt !== 'off'}
						aria-description={
							mobileTerminalModifiers.alt === 'locked' ? 'Locked' : undefined
						}
						onPointerDown={preserveMobileTerminalFocus}
						onClick={() => advanceMobileTerminalModifier('alt')}
					>
						{mobileTerminalModifiers.alt === 'locked' ? (
							<Lock aria-hidden="true" size={11} strokeWidth={2.75} />
						) : null}
						Alt
					</button>
					<button
						type="button"
						className="terminal-mobile-keyboard-accessory__key"
						disabled={!canReadTerminalClipboard()}
						onPointerDown={preserveMobileTerminalFocus}
						onPointerUp={mobileTerminalPasteActivation.onPointerUp}
						onClick={mobileTerminalPasteActivation.onClick}
					>
						Paste
					</button>
					<button
						type="button"
						className="terminal-mobile-keyboard-accessory__key"
						onPointerDown={preserveMobileTerminalFocus}
						onClick={() => sendMobileTerminalAccessoryInput('\x1b[D')}
						aria-label="Arrow left"
					>
						←
					</button>
					<button
						type="button"
						className="terminal-mobile-keyboard-accessory__key"
						onPointerDown={preserveMobileTerminalFocus}
						onClick={() => sendMobileTerminalAccessoryInput('\x1b[B')}
						aria-label="Arrow down"
					>
						↓
					</button>
					<button
						type="button"
						className="terminal-mobile-keyboard-accessory__key"
						onPointerDown={preserveMobileTerminalFocus}
						onClick={() => sendMobileTerminalAccessoryInput('\x1b[C')}
						aria-label="Arrow right"
					>
						→
					</button>
					<button
						type="button"
						className="terminal-mobile-keyboard-accessory__key"
						onPointerDown={preserveMobileTerminalFocus}
						onClick={() => sendMobileTerminalAccessoryInput('\r')}
					>
						Enter
					</button>
				</fieldset>
			) : null}
			{isTerminalHydrating && serverTerminalError === null ? (
				<div
					className="terminal-panel-loading"
					role="status"
					aria-label="Loading terminal"
					aria-busy="true"
				/>
			) : null}
			{dictationOverlay ? <DictationOverlay {...dictationOverlay} /> : null}
			{terminalContextMenu ? (
				<ContextMenu
					x={terminalContextMenu.x}
					y={terminalContextMenu.y}
					items={[
						{
							key: 'terminal-copy',
							label: 'Copy',
							icon: <Copy size={14} />,
							shortcut: clipboardShortcuts.copy,
							disabled: !terminalContextMenu.hasSelection,
							onClick: copyContextMenuSelection,
						},
						{
							key: 'terminal-paste',
							label: 'Paste',
							icon: <ClipboardPaste size={14} />,
							shortcut: clipboardShortcuts.paste,
							disabled: !canReadTerminalClipboard(),
							onClick: pasteFromContextMenu,
						},
						...(canOpenSelectedPath && terminalContextMenu.selectedPath !== null
							? [
									{
										key: 'terminal-open-path',
										label: 'Open in tab',
										icon: <FileText size={14} />,
										onClick: () =>
											openSelectedPath(
												terminalContextMenu.selectedPath as string,
											),
									},
								]
							: []),
						...(terminalContextMenu.link
							? [
									{
										key: 'terminal-copy-link',
										label: 'Copy link',
										icon: <Link size={14} />,
										onClick: () =>
											copyContextMenuLink(terminalContextMenu.link as string),
									},
								]
							: []),
					]}
					onClose={() => {
						setTerminalContextMenu(null);
						terminalRef.current?.focus();
					}}
				/>
			) : null}
			{touchLinkMenu ? (
				<ContextMenu
					x={touchLinkMenu.x}
					y={touchLinkMenu.y}
					items={[
						{
							key: 'terminal-link-copy-text',
							label: 'Copy text',
							icon: <Copy size={14} />,
							onClick: () => copyContextMenuLink(touchLinkMenu.text),
						},
						{
							key: 'terminal-link-copy-link',
							label: 'Copy link',
							icon: <Link size={14} />,
							onClick: () => copyContextMenuLink(touchLinkMenu.uri),
						},
						{
							key: 'terminal-link-open',
							label: 'Open link',
							icon: <ExternalLink size={14} />,
							// The button's click is the user activation Safari needs to allow
							// the window this opens.
							onClick: () => void openExternalUrl(touchLinkMenu.uri),
						},
						...(touchLinkBrowserUrl
							? [
									{
										key: 'terminal-link-open-in-browser',
										label: 'Open in browser',
										icon: <Globe size={14} />,
										onClick: () => {
											window.open(touchLinkBrowserUrl, '_blank', 'noopener');
										},
									},
								]
							: []),
					]}
					onClose={() => setTouchLinkMenu(null)}
				/>
			) : null}
		</div>
	);
}
