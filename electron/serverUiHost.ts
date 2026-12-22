import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	parseTerminayHostActionRequest,
	parseTerminayHostContext,
	requiredTerminayHostCapability,
	type TerminalClipboardRefusal,
	type TerminalPathQuoting,
	type TerminayHostActionRequest,
	type TerminayHostContext,
	terminalPathQuotingOrPosix,
} from '@terminay/protocol';
import {
	app,
	BrowserWindow,
	type BrowserWindowConstructorOptions,
	type DownloadItem,
	dialog,
	type Event,
	type IpcMainEvent,
	type IpcMainInvokeEvent,
	ipcMain,
	shell,
	type WebContents,
	type WebContentsWillFrameNavigateEventParams,
	type WebContentsWillNavigateEventParams,
	type WebContentsWillRedirectEventParams,
} from 'electron';
import {
	DesktopDocumentLifecycle,
	type DesktopDocumentLifecycleDiagnostic,
	type DesktopDocumentReleaseReason,
} from '../apps/terminay-desktop/src/main/documentLifecycle';
import {
	type ConnectionMilestone,
	isConnectionMilestone,
	REPORT_CONNECTION_MILESTONE,
} from './connectionMilestones';
import { ClipboardReadGate } from './clipboardReadGesture';
import type { DesktopClipboardSync } from './desktopClipboardSync';
import { HostFileSaves } from './hostFileSaves';
import { secureSessionPermissions } from './sessionSecurity';
import type { TerminalClipboardForUpload } from './terminalClipboardUpload';
import { isAllowedWhatsNewSubframe } from './whatsNewFrame';

const SERVER_UI_GET_CONTEXT_CHANNEL = 'server-ui-host:get-context';
const SERVER_UI_REQUEST_ACTION_CHANNEL = 'server-ui-host:request-action';
const SERVER_UI_READ_TERMINAL_CLIPBOARD_CHANNEL =
	'server-ui-host:read-terminal-clipboard';
const SERVER_UI_READ_TERMINAL_CLIPBOARD_FOR_UPLOAD_CHANNEL =
	'server-ui-host:read-terminal-clipboard-for-upload';
const SERVER_UI_READ_TERMINAL_CLIPBOARD_FILE_PART_CHANNEL =
	'server-ui-host:read-terminal-clipboard-file-part';
const OPAQUE_PARTITION_KEY_PATTERN = /^[a-zA-Z0-9_-]{22,128}$/;

type ServerUiBinding = {
	context: TerminayHostContext;
	expectedOrigin: string;
	allowedFileRoot?: string;
	onHostAction?: (
		action: TerminayHostActionRequest,
		context: TerminayHostContext,
	) => Promise<unknown> | unknown;
	onConnectionMilestone?: (milestone: ConnectionMilestone) => void;
	clipboardSync?: DesktopClipboardSync;
	readTerminalClipboard?: (
		pathQuoting: TerminalPathQuoting,
	) =>
		| Promise<string | TerminalClipboardRefusal>
		| string
		| TerminalClipboardRefusal;
	readTerminalClipboardForUpload?: () => Promise<TerminalClipboardForUpload>;
	readTerminalClipboardFilePart?: (
		token: unknown,
		file: unknown,
		offset: unknown,
		length: unknown,
	) => Promise<Uint8Array>;
	window: BrowserWindow;
	lifecycle: DesktopDocumentLifecycle;
	fileSaves: HostFileSaves;
	/** A clipboard read is answered only for a paste the host saw (ADR-0162). */
	clipboardReads: ClipboardReadGate;
	/** The copied-files token this document's own permitted read received. */
	clipboardFilesToken?: string;
};

export type CreateServerUiWindowOptions = {
	expectedOrigin: string;
	height?: number;
	hostPartitionKey: string;
	initialUrl: string;
	context: TerminayHostContext;
	onHostAction?: ServerUiBinding['onHostAction'];
	onConnectionMilestone?: ServerUiBinding['onConnectionMilestone'];
	clipboardSync?: DesktopClipboardSync;
	readTerminalClipboard?: ServerUiBinding['readTerminalClipboard'];
	readTerminalClipboardForUpload?: ServerUiBinding['readTerminalClipboardForUpload'];
	readTerminalClipboardFilePart?: ServerUiBinding['readTerminalClipboardFilePart'];
	onLifecycleDiagnostic?: (event: DesktopDocumentLifecycleDiagnostic) => void;
	preloadPath: string;
	show?: boolean;
	title?: string;
	width?: number;
};

export type BindServerUiWindowOptions = CreateServerUiWindowOptions & {
	window: BrowserWindow;
};

const bindings = new Map<number, ServerUiBinding>();
let ipcInstalled = false;

function parseOrigin(value: string, name: string): string {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		throw new Error(`${name} must be an absolute URL.`);
	}

	const isSecureRemote = url.protocol === 'https:';
	const isEmbeddedFile = url.protocol === 'file:';
	const isLoopbackHttp =
		url.protocol === 'http:' &&
		(url.hostname === '127.0.0.1' ||
			url.hostname === '[::1]' ||
			url.hostname === 'localhost');
	if (!isSecureRemote && !isLoopbackHttp && !isEmbeddedFile) {
		throw new Error(
			`${name} must use HTTPS, except for an embedded loopback server.`,
		);
	}

	return url.origin;
}

function bindingForEvent(
	event: IpcMainEvent | IpcMainInvokeEvent,
): ServerUiBinding {
	const binding = bindings.get(event.sender.id);
	if (!binding || binding.window.isDestroyed()) {
		throw new Error('This server UI is not bound to a desktop profile.');
	}

	const senderFrame = event.senderFrame;
	if (!senderFrame) {
		throw new Error('This server UI sender has no bound frame.');
	}
	const senderOrigin = parseOrigin(senderFrame.url, 'The server UI sender');
	if (
		senderOrigin !== binding.expectedOrigin ||
		senderFrame !== event.sender.mainFrame
	) {
		throw new Error('This server UI sender is outside its bound origin.');
	}

	return binding;
}

/** Whether a document is the one its window is bound to. Every bundle on disk
 * has the same opaque origin, so while a window changes server only the path
 * tells the outgoing server's document from the incoming one. */
function isBoundDocument(binding: ServerUiBinding, url: string): boolean {
	try {
		if (parseOrigin(url, 'The server UI document') !== binding.expectedOrigin)
			return false;
		if (binding.allowedFileRoot === undefined) return true;
		const relative = path.relative(
			binding.allowedFileRoot,
			fileURLToPath(url),
		);
		return relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative);
	} catch {
		return false;
	}
}

/** The binding, for a request that depends on which server's bundle asks. */
function bindingForDocument(event: IpcMainInvokeEvent): ServerUiBinding {
	const binding = bindingForEvent(event);
	if (!isBoundDocument(binding, event.senderFrame?.url ?? ''))
		throw new Error('This window is changing to another server.');
	return binding;
}

/** False while a window still shows the document of the server it is leaving. */
export function showsBoundServerUi(webContents: WebContents): boolean {
	const binding = bindings.get(webContents.id);
	return (
		binding !== undefined &&
		!binding.window.isDestroyed() &&
		isBoundDocument(binding, webContents.mainFrame.url)
	);
}

/** Validate host IPC against the same closed document binding used by host
 * action invocations. Server UI documents deliberately have a different
 * origin from the application shell. */
export function assertBoundServerUiEvent(
	event: IpcMainEvent | IpcMainInvokeEvent,
): void {
	bindingForEvent(event);
}

const CLIPBOARD_READ_REFUSED = 'Clipboard reads need a paste.';

/** Spend the document's paste grant, or refuse without touching the
 * clipboard. The window must still be focused when the read lands. */
function consumeClipboardRead(binding: ServerUiBinding): void {
	const granted = binding.clipboardReads.consume();
	if (!granted || !binding.window.isFocused())
		throw new Error(CLIPBOARD_READ_REFUSED);
}

/** Edit › Paste is a paste the host performs itself, so it arms the grant of
 * the bound document it pastes into before raising the native paste. */
export function grantServerUiClipboardRead(webContents: WebContents): void {
	const binding = bindings.get(webContents.id);
	if (binding === undefined || binding.window.isDestroyed()) return;
	binding.clipboardReads.grant();
}

/** The host drew this right-click's menu, so the next click in the page is not
 * a choice from it and arms no clipboard read (ADR-0162). */
export function forgetServerUiContextMenu(webContents: WebContents): void {
	bindings.get(webContents.id)?.clipboardReads.forgetContextMenu();
}

function installIpcHandlers(): void {
	if (ipcInstalled) {
		return;
	}
	ipcInstalled = true;

	const sharing = (event: IpcMainInvokeEvent) => {
		const binding = bindingForEvent(event);
		if (
			!binding.clipboardSync ||
			binding.context.capabilities.clipboardSync !== 1
		)
			throw new Error('Clipboard sharing is unavailable.');
		return { binding, service: binding.clipboardSync };
	};
	const tokenValue = (token: unknown): string => {
		if (typeof token !== 'string' || !/^[a-zA-Z0-9_-]{16,128}$/.test(token))
			throw new Error('Invalid clipboard session.');
		return token;
	};
	ipcMain.handle(
		'server-ui-host:clipboard-sync:start',
		async (event, token: unknown) => {
			const { binding, service } = sharing(event);
			if (!binding.window.isVisible() || binding.window.isMinimized())
				throw new Error('Clipboard sharing requires a visible window.');
			return service.start(binding, tokenValue(token), (snapshot) => {
				if (!binding.window.isDestroyed())
					binding.window.webContents.send(
						'server-ui-host:clipboard-sync',
						snapshot,
					);
			});
		},
	);
	ipcMain.handle(
		'server-ui-host:clipboard-sync:stop',
		(event, token: unknown) => {
			const { binding, service } = sharing(event);
			service.stop(binding, tokenValue(token));
		},
	);
	ipcMain.handle(
		'server-ui-host:clipboard-sync:write',
		(event, token: unknown, revision: unknown, text: unknown) => {
			const { binding, service } = sharing(event);
			if (typeof revision !== 'number' || typeof text !== 'string')
				throw new Error('Invalid clipboard update.');
			return service.write(binding, tokenValue(token), revision, text);
		},
	);

	ipcMain.on(REPORT_CONNECTION_MILESTONE, (event, milestone: unknown) => {
		try {
			const binding = bindingForEvent(event);
			if (isConnectionMilestone(milestone))
				binding.onConnectionMilestone?.(milestone);
		} catch {
			// Not this window's bound document. A throw here would end main.
		}
	});
	ipcMain.handle(SERVER_UI_GET_CONTEXT_CHANNEL, (event) => {
		return bindingForDocument(event).context;
	});
	ipcMain.handle(
		SERVER_UI_REQUEST_ACTION_CHANNEL,
		async (event, value: unknown) => {
			const binding = bindingForDocument(event);
			const action = parseTerminayHostActionRequest(value, binding.context);
			const capability = requiredTerminayHostCapability(action.action);
			if (
				capability !== undefined &&
				binding.context.capabilities[capability] === undefined
			)
				throw new Error(`Host capability is unavailable: ${capability}`);
			const hostAction = action.action;
			switch (hostAction.type) {
				case 'file.save.open':
					return binding.fileSaves.open(hostAction.filename);
				case 'file.save.write':
					return binding.fileSaves.write(
						hostAction.token,
						Buffer.from(hostAction.bytesBase64, 'base64'),
					);
				case 'file.save.close':
					return binding.fileSaves.close(
						hostAction.token,
						hostAction.commit,
						hostAction.keep === true,
					);
				// ADR-0202: a saved file is named only by the token its own
				// document's registry issued.
				case 'os.reveal':
					return binding.fileSaves.revealKept(hostAction.token);
				case 'os.open-saved':
					return binding.fileSaves.openKept(hostAction.token);
				case 'os.release-saved':
					return binding.fileSaves.releaseKept(hostAction.token);
			}
			return binding.onHostAction?.(action, binding.context);
		},
	);
	ipcMain.handle(
		SERVER_UI_READ_TERMINAL_CLIPBOARD_CHANNEL,
		async (event, pathQuoting: unknown) => {
			const binding = bindingForEvent(event);
			consumeClipboardRead(binding);
			// ADR-0190: renderer input, so only a known quoting is honoured;
			// anything else is POSIX.
			return (
				(await binding.readTerminalClipboard?.(
					terminalPathQuotingOrPosix(pathQuoting),
				)) ?? ''
			);
		},
	);
	ipcMain.handle(
		SERVER_UI_READ_TERMINAL_CLIPBOARD_FOR_UPLOAD_CHANNEL,
		async (event) => {
			const binding = bindingForEvent(event);
			consumeClipboardRead(binding);
			binding.clipboardFilesToken = undefined;
			const contents = (await binding.readTerminalClipboardForUpload?.()) ?? {
				kind: 'empty' as const,
			};
			if (contents.kind === 'files')
				binding.clipboardFilesToken = contents.token;
			return contents;
		},
	);
	ipcMain.handle(
		SERVER_UI_READ_TERMINAL_CLIPBOARD_FILE_PART_CHANNEL,
		async (
			event,
			token: unknown,
			file: unknown,
			offset: unknown,
			length: unknown,
		) => {
			const binding = bindingForEvent(event);
			if (binding.readTerminalClipboardFilePart === undefined)
				throw new Error('Clipboard file reads are unavailable.');
			// Only the document whose paste listed the files may read them, and
			// only until it is replaced (ADR-0162).
			if (
				binding.clipboardFilesToken === undefined ||
				token !== binding.clipboardFilesToken
			)
				throw new Error('The copied files are no longer available.');
			return binding.readTerminalClipboardFilePart(token, file, offset, length);
		},
	);
}

function isAllowedNavigation(
	target: string,
	expectedOrigin: string,
	allowedFileRoot?: string,
): boolean {
	try {
		const url = new URL(target);
		if (allowedFileRoot !== undefined) {
			if (url.protocol !== 'file:') return false;
			const candidate = path.resolve(fileURLToPath(url));
			const relative = path.relative(allowedFileRoot, candidate);
			return (
				relative === '' ||
				(!relative.startsWith(`..${path.sep}`) &&
					relative !== '..' &&
					!path.isAbsolute(relative))
			);
		}
		return url.origin === expectedOrigin;
	} catch {
		return false;
	}
}

function denyDownloadForWindow(
	targetWebContentsId: number,
	event: Event,
	item: DownloadItem,
	sourceWebContents: WebContents,
): void {
	if (sourceWebContents.id !== targetWebContentsId) {
		return;
	}
	event.preventDefault();
	item.cancel();
}

function createFileSaves(window: BrowserWindow): HostFileSaves {
	return new HostFileSaves({
		showSaveDialog: (suggestedName) =>
			dialog.showSaveDialog(window, {
				// The renderer names the file, never the folder it is saved in.
				defaultPath: path.join(
					app.getPath('downloads'),
					path.basename(suggestedName),
				),
				properties: ['showOverwriteConfirmation', 'createDirectory'],
			}),
		shell: {
			reveal: (target) => shell.showItemInFolder(target),
			openPath: (target) => shell.openPath(target),
		},
	});
}

export function createServerUiPartitionKey(): string {
	return randomBytes(24).toString('base64url');
}

export function getServerUiPartitionName(hostPartitionKey: string): string {
	if (!OPAQUE_PARTITION_KEY_PATTERN.test(hostPartitionKey)) {
		throw new Error(
			'The server UI partition key must be an opaque host-generated value.',
		);
	}

	const digest = createHash('sha256')
		.update(hostPartitionKey)
		.digest('base64url')
		.slice(0, 32);
	return `persist:terminay-server-${digest}`;
}

export function createServerUiWindow(
	options: CreateServerUiWindowOptions,
): BrowserWindow {
	const expectedOrigin = parseOrigin(
		options.expectedOrigin,
		'The expected server origin',
	);
	const initialUrl = new URL(options.initialUrl);
	if (initialUrl.origin !== expectedOrigin) {
		throw new Error('The initial server UI URL must use the expected origin.');
	}

	const context = parseTerminayHostContext(options.context);
	const windowOptions: BrowserWindowConstructorOptions = {
		height: options.height ?? 900,
		show: options.show ?? true,
		title: options.title ?? `Terminay — ${context.profileId}`,
		webPreferences: {
			allowRunningInsecureContent: false,
			contextIsolation: true,
			nodeIntegration: false,
			partition: getServerUiPartitionName(options.hostPartitionKey),
			preload: options.preloadPath,
			sandbox: true,
			webSecurity: true,
			webviewTag: false,
		},
		width: options.width ?? 1400,
	};
	const window = new BrowserWindow(windowOptions);
	bindServerUiWindow({ ...options, window });
	void window.loadURL(initialUrl.toString());
	return window;
}

/** Bind an already-created native shell to the same canonical server-UI
 * policy. This lets normal Desktop startup retain native lifecycle ownership
 * while using the exact verified bundle and narrow preload. */
export function bindServerUiWindow(
	options: BindServerUiWindowOptions,
): BrowserWindow {
	installIpcHandlers();
	const window = options.window;
	const expectedOrigin = parseOrigin(
		options.expectedOrigin,
		'The expected server origin',
	);
	const initialUrl = new URL(options.initialUrl);
	if (initialUrl.origin !== expectedOrigin)
		throw new Error('The initial server UI URL must use the expected origin.');
	const context = parseTerminayHostContext(options.context);
	const targetWebContents = window.webContents;
	const webContentsId = targetWebContents.id;
	const targetSession = targetWebContents.session;
	let targetWebContentsDestroyed = false;
	releaseServerUiWindowBinding(webContentsId, 'server-switch');
	const lifecycle = new DesktopDocumentLifecycle(options.onLifecycleDiagnostic);
	const allowedFileRoot =
		initialUrl.protocol === 'file:'
			? path.dirname(path.resolve(fileURLToPath(initialUrl)))
			: undefined;
	const binding: ServerUiBinding = {
		context,
		expectedOrigin,
		...(allowedFileRoot === undefined ? {} : { allowedFileRoot }),
		onHostAction: options.onHostAction,
		onConnectionMilestone: options.onConnectionMilestone,
		clipboardSync: options.clipboardSync,
		readTerminalClipboard: options.readTerminalClipboard,
		readTerminalClipboardForUpload: options.readTerminalClipboardForUpload,
		readTerminalClipboardFilePart: options.readTerminalClipboardFilePart,
		window,
		lifecycle,
		fileSaves: createFileSaves(window),
		clipboardReads: new ClipboardReadGate(process.platform === 'darwin'),
	};
	bindings.set(webContentsId, binding);
	// Saves belong to one document (ADR-0130). The lifecycle ends them on server
	// switch, failed launch, window close and quit; a reload or a lost renderer
	// keeps this binding, so a replaced document gets a fresh registry and the
	// old one's tokens and pending dialogs end with it.
	const replaceFileSaves = () => {
		binding.clipboardReads.clear();
		binding.clipboardFilesToken = undefined;
		binding.clipboardSync?.stop(binding);
		const ended = binding.fileSaves;
		binding.fileSaves = createFileSaves(window);
		void ended.dispose();
	};
	const onDocumentNavigation = (
		_event: unknown,
		_url: string,
		isInPlace: boolean,
		isMainFrame: boolean,
	) => {
		if (isMainFrame && !isInPlace) replaceFileSaves();
	};
	targetWebContents.on('did-start-navigation', onDocumentNavigation);
	targetWebContents.on('render-process-gone', replaceFileSaves);
	const stopClipboard = () => binding.clipboardSync?.stop(binding);
	window.on('hide', stopClipboard);
	window.on('minimize', stopClipboard);
	lifecycle.add('clipboard-sync', () => {
		stopClipboard();
		window.off('hide', stopClipboard);
		window.off('minimize', stopClipboard);
	});
	// Electron raises these for real input only; page script cannot. They see
	// a key before the page and any menu accelerator does.
	const observeKey = (_event: Event, input: Electron.Input) =>
		binding.clipboardReads.observeKey(input);
	const observeMouse = (_event: Event, input: Electron.MouseInputEvent) =>
		binding.clipboardReads.observeMouse(input);
	const forgetClipboardGestures = () => binding.clipboardReads.clear();
	targetWebContents.on('before-input-event', observeKey);
	targetWebContents.on('before-mouse-event', observeMouse);
	window.on('blur', forgetClipboardGestures);
	lifecycle.add('clipboard-reads', () => {
		binding.clipboardReads.clear();
		binding.clipboardFilesToken = undefined;
		if (!window.isDestroyed()) window.off('blur', forgetClipboardGestures);
		if (targetWebContentsDestroyed) return;
		targetWebContents.off('before-input-event', observeKey);
		targetWebContents.off('before-mouse-event', observeMouse);
	});
	lifecycle.add('file-saves', () => {
		void binding.fileSaves.dispose();
		if (targetWebContentsDestroyed) return;
		targetWebContents.off('did-start-navigation', onDocumentNavigation);
		targetWebContents.off('render-process-gone', replaceFileSaves);
	});
	lifecycle.add('host-binding', () => {
		if (bindings.get(webContentsId) === binding) bindings.delete(webContentsId);
	});

	targetWebContents.setWindowOpenHandler(() => ({ action: 'deny' }));
	const denyWebviewAttachment = (event: Event) => {
		event.preventDefault();
	};
	// A subframe may also load the What's New embed from terminay.com, and
	// nothing else off the server (ADR-0137). A main frame never leaves it.
	const restrictFrameNavigation = (
		event: Event<WebContentsWillFrameNavigateEventParams>,
	) => {
		if (isAllowedWhatsNewSubframe(event.url, event.isMainFrame)) return;
		if (!isAllowedNavigation(event.url, expectedOrigin, allowedFileRoot)) {
			event.preventDefault();
		}
	};
	const restrictNavigation = (
		event: Event<WebContentsWillNavigateEventParams>,
		target: string,
	) => {
		if (!isAllowedNavigation(target, expectedOrigin, allowedFileRoot)) {
			event.preventDefault();
		}
	};
	const restrictRedirect = (
		event: Event<WebContentsWillRedirectEventParams>,
		target: string,
	) => {
		if (isAllowedWhatsNewSubframe(target, event.isMainFrame)) return;
		if (!isAllowedNavigation(target, expectedOrigin, allowedFileRoot)) {
			event.preventDefault();
		}
	};
	targetWebContents.on('will-attach-webview', denyWebviewAttachment);
	targetWebContents.on('will-frame-navigate', restrictFrameNavigation);
	targetWebContents.on('will-navigate', restrictNavigation);
	targetWebContents.on('will-redirect', restrictRedirect);
	// A BrowserWindow can switch only after its old server-UI policy is fully
	// retired. Leaving these listeners attached made the former file-root deny
	// a verified bundle from the newly selected server, leaving the old
	// Connections dialog visible indefinitely.
	lifecycle.add('navigation-policy', () => {
		// Electron has already invalidated this object when the destroyed
		// callback releases the lifecycle. Its listeners disappear with it, so
		// there is nothing left to detach and no safe WebContents API to call.
		if (targetWebContentsDestroyed) return;
		targetWebContents.off('will-attach-webview', denyWebviewAttachment);
		targetWebContents.off('will-frame-navigate', restrictFrameNavigation);
		targetWebContents.off('will-navigate', restrictNavigation);
		targetWebContents.off('will-redirect', restrictRedirect);
	});

	const denyDownload = (
		event: Event,
		item: DownloadItem,
		sourceWebContents: WebContents,
	) => denyDownloadForWindow(webContentsId, event, item, sourceWebContents);
	targetSession.on('will-download', denyDownload);
	lifecycle.add('download-listener', () => {
		targetSession.off('will-download', denyDownload);
	});
	// The Session owns its permission policy, not this binding: other windows
	// share it, and Electron grants everything once its handlers are cleared.
	// A primary window has already installed its per-window policy (which
	// keeps dictation's audio allowance); otherwise this installs deny-all.
	secureSessionPermissions(targetSession);

	// Capture every Electron-owned object above. A destroyed callback must never
	// reach back through WebContents to obtain its id, Session, or listener API.
	targetWebContents.once('destroyed', () => {
		targetWebContentsDestroyed = true;
		lifecycle.release('window-close');
	});
	window.once('closed', () => lifecycle.release('window-close'));

	return window;
}

/** Explicit cleanup for failed launch, profile switch, reload, and quit paths.
 * Repeated native events are harmless and cannot release another binding that
 * subsequently reused the same WebContents id. */
export function releaseServerUiWindowBinding(
	webContentsId: number,
	reason: DesktopDocumentReleaseReason,
): boolean {
	return bindings.get(webContentsId)?.lifecycle.release(reason) ?? false;
}
