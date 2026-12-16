import {
	isTerminalClipboardRefusal,
	type TerminalClipboardRefusal,
	type TerminalPathQuoting,
	type TerminayHostAction,
	type TerminayHostActionRequest,
	type TerminayHostClipboardSnapshot,
	type TerminayHostContext,
	type TerminayHostMenuAccelerator,
} from '@terminay/protocol';
import type { AppUpdateStatus } from '../types/terminay';

type NativeHostBridge = Readonly<{
	startClipboardSync?(token: string): Promise<TerminayHostClipboardSnapshot>;
	stopClipboardSync?(token: string): Promise<void>;
	writeClipboardSync?(
		token: string,
		revision: number,
		text: string,
	): Promise<TerminayHostClipboardSnapshot>;
	subscribeClipboardSync?(
		listener: (snapshot: TerminayHostClipboardSnapshot) => void,
	): () => void;
	getContext(): Promise<TerminayHostContext>;
	requestAction(request: TerminayHostActionRequest): Promise<unknown>;
	resolveDroppedFilePath?(file: File): string | undefined;
	readTerminalClipboard?(
		pathQuoting?: TerminalPathQuoting,
	): Promise<string | TerminalClipboardRefusal>;
	readTerminalClipboardForUpload?(): Promise<DesktopClipboardForUpload>;
	readTerminalClipboardFilePart?(
		token: string,
		file: number,
		offset: number,
		length: number,
	): Promise<Uint8Array>;
}>;

/** What Desktop's clipboard holds for a terminal on another server: copied
 * files by name and size only, never by local path. */
export type DesktopClipboardForUpload =
	| Readonly<{
			kind: 'files';
			token: string;
			files: readonly Readonly<{ name: string; size: number }>[];
	  }>
	| Readonly<{ kind: 'folder' }>
	| Readonly<{ kind: 'refused' }>
	| Readonly<{ kind: 'text'; text: string }>
	| Readonly<{ kind: 'image'; bytes: Uint8Array; mimeType: 'image/png' }>
	| Readonly<{ kind: 'empty' }>;

function bridge(): NativeHostBridge | undefined {
	if (typeof window === 'undefined') return undefined;
	return window.terminayHost as unknown as NativeHostBridge | undefined;
}

async function request(
	action: TerminayHostAction,
): Promise<
	Readonly<{ handled: false }> | Readonly<{ handled: true; result: unknown }>
> {
	const host = bridge();
	if (host === undefined) return { handled: false };
	const context = await host.getContext();
	const result = await host.requestAction({
		schemaVersion: 1,
		bridgeVersion: 1,
		sourceId: context.sourceId,
		windowId: context.windowId,
		profileId: context.profileId,
		serverId: context.serverId,
		userGesture: true,
		action,
	});
	return { handled: true, result };
}

/** Desktop consumes pairing fragments in Electron, where durable credentials
 * remain in safeStorage. Browser hosts deliberately fall through to their
 * exact-origin pairing flow. */
export async function pairDesktopConnection(
	pairingUrl: string,
	attemptId: string,
): Promise<boolean> {
	return (await request({ type: 'connection.pair', pairingUrl, attemptId }))
		.handled;
}

/** Abandon an in-flight Desktop pairing attempt; its `pairDesktopConnection`
 * call then rejects. */
export async function cancelDesktopPairing(attemptId: string): Promise<void> {
	await request({ type: 'connection.pair-cancel', attemptId });
}

/** Clipboard writes are semantic user actions. Desktop owns the privileged
 * write; browser sessions use their exact-origin Clipboard API. */
export async function writeClipboardText(text: string): Promise<void> {
	// Safari grants the clipboard only to a call made synchronously inside the
	// gesture that asked for it; awaiting an absent Desktop bridge first spends
	// that activation and the write is refused. With no bridge there is nothing
	// to ask, so go straight to the browser.
	if (bridge() === undefined) {
		await navigator.clipboard.writeText(text);
		return;
	}
	if ((await request({ type: 'clipboard.write', text })).handled) return;
	await navigator.clipboard.writeText(text);
}

/** Clipboard reads remain an exact-document, user-gesture browser capability.
 * They are deliberately not elevated through the privileged Desktop host. */
export async function readClipboardText(): Promise<string> {
	if (navigator.clipboard?.readText === undefined) return '';
	return navigator.clipboard.readText();
}

export function canReadClipboardText(): boolean {
	return navigator.clipboard?.readText !== undefined;
}

export function canReadClipboardItems(): boolean {
	return navigator.clipboard?.read !== undefined;
}

/** A Desktop terminal paste can safely read native clipboard formats within a
 * real user gesture. Browser hosts remain on their exact-origin text route.
 * Desktop refuses a copied file whose path holds a control character (#1137);
 * a refusal is returned as it is and never falls back to the browser clipboard. */
export async function readTerminalClipboard(
	pathQuoting: TerminalPathQuoting = 'posix',
): Promise<string | TerminalClipboardRefusal> {
	try {
		const readDesktopClipboard = bridge()?.readTerminalClipboard;
		if (readDesktopClipboard !== undefined) {
			// Desktop quotes a copied file's path for the terminal's shell.
			const result: unknown = await readDesktopClipboard(pathQuoting);
			if (isTerminalClipboardRefusal(result)) return { kind: 'refused' };
			if (typeof result === 'string' && result.length > 0) return result;
		}
	} catch {
		// Browser text paste remains a recoverable fallback when the narrow
		// Desktop bridge cannot consume this particular interaction.
	}
	return readClipboardText();
}

export function canReadTerminalClipboard(): boolean {
	return (
		bridge()?.readTerminalClipboard !== undefined ||
		canReadClipboardText() ||
		canReadClipboardItems()
	);
}

/** The Desktop clipboard route for a terminal whose server is not Local, when
 * this host provides one. */
export function desktopClipboardUploadRoute():
	| Readonly<{
			read: () => Promise<DesktopClipboardForUpload>;
			readFilePart: (
				token: string,
				file: number,
				offset: number,
				length: number,
			) => Promise<Uint8Array>;
	  }>
	| undefined {
	const host = bridge();
	const read = host?.readTerminalClipboardForUpload;
	const readFilePart = host?.readTerminalClipboardFilePart;
	if (read === undefined || readFilePart === undefined) return undefined;
	return {
		read: () => read(),
		readFilePart: (...args) => readFilePart(...args),
	};
}

export function canUseDesktopTerminalClipboard(): boolean {
	return bridge()?.readTerminalClipboard !== undefined;
}

/** Desktop-only native File lookup for user-initiated terminal drops. Browser
 * clients never receive a local pathname and use their server upload flow. */
export function resolveDesktopDroppedFilePath(
	file: unknown,
): string | undefined {
	if (!(file instanceof File)) return undefined;
	try {
		return bridge()?.resolveDroppedFilePath?.(file);
	} catch {
		return undefined;
	}
}

/** External navigation is privileged in Desktop and ordinary browser
 * navigation elsewhere. Only credential-free HTTP and HTTPS URLs pass the
 * protocol parser. */
export async function openExternalUrl(url: string): Promise<void> {
	// Safari treats a window opened after an await as an unrequested popup and
	// blocks it silently, so a browser client must open inside the activation
	// that is still live. Only Desktop has a bridge worth asking first.
	if (bridge() === undefined) {
		window.open(url, '_blank', 'noopener,noreferrer');
		return;
	}
	if ((await request({ type: 'os.open-external', url })).handled) return;
	window.open(url, '_blank', 'noopener,noreferrer');
}

/** Hands an Import & Export bundle to Desktop, which asks the user where to
 * save it. The renderer never names a path. Resolves false when cancelled. */
export async function saveImportExportBundle(input: {
	readonly text: string;
	readonly filename: string;
}): Promise<boolean> {
	const bytes = new TextEncoder().encode(input.text);
	if (bytes.byteLength === 0 || bytes.byteLength > 4 * 1024 * 1024)
		throw new Error('Bundles are limited to 4 MiB.');
	const response = await request({
		type: 'import-export.bundle.save',
		filename: safeBundleFilename(input.filename),
		bytesBase64: base64(bytes),
	});
	if (!response.handled) throw new Error('This host cannot save files.');
	const result = response.result as { canceled?: boolean } | undefined;
	return result?.canceled !== true;
}

function safeBundleFilename(name: string): string {
	const base = name
		.replace(/[/\\:\p{Cc}]+/gu, '-')
		.replace(/^\.+/u, '')
		.replace(/\.json$/iu, '')
		.slice(0, 100)
		.trim();
	return `${base || 'terminay-export'}.json`;
}

/** Preview content never receives a filesystem path. Desktop receives only a
 * capped byte payload and asks the user for a destination; browser clients use
 * the ordinary, user-visible Blob download flow. */
export async function savePreviewDownload(input: {
	readonly bytes: Uint8Array;
	readonly filename: string;
	readonly mimeType: string;
}): Promise<void> {
	if (input.bytes.byteLength === 0 || input.bytes.byteLength > 16 * 1024 * 1024)
		throw new Error('Preview downloads are limited to 16 MiB.');
	const response = await request({
		type: 'preview.download',
		filename: safeDownloadFilename(input.filename),
		mimeType: input.mimeType,
		bytesBase64: base64(input.bytes),
	});
	if (response.handled) return;
	const copy = input.bytes.buffer.slice(
		input.bytes.byteOffset,
		input.bytes.byteOffset + input.bytes.byteLength,
	) as ArrayBuffer;
	const url = URL.createObjectURL(new Blob([copy], { type: input.mimeType }));
	const anchor = document.createElement('a');
	anchor.href = url;
	anchor.download = safeDownloadFilename(input.filename);
	anchor.rel = 'noopener noreferrer';
	document.body.append(anchor);
	anchor.click();
	anchor.remove();
	window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** Largest chunk one host save write carries (ADR-0130). */
const SAVE_CHUNK_BYTES = 1024 * 1024;

/**
 * Save a stream of bytes as a file the user keeps. Desktop denies browser
 * downloads, so there the host asks for a destination first (the source is
 * not started on cancel), then receives the bytes in awaited chunks of at
 * most 1 MiB and moves the file into place only when all of them arrived.
 * Browser hosts use their own download flow. Resolves false on cancel.
 */
export async function saveDownload(input: {
	readonly filename: string;
	readonly chunks: () => AsyncIterable<Uint8Array>;
}): Promise<boolean> {
	return (await saveKeptDownload({ ...input, keep: false })).saved;
}

export type KeptDownload = Readonly<
	{ saved: false } | { saved: true; token?: string }
>;

/**
 * `saveDownload` that, with `keep`, asks the Desktop host for a saved-file
 * token on commit (ADR-0202): the only handle by which the renderer may later
 * reveal, open or release the file. A browser download never has one.
 */
export async function saveKeptDownload(input: {
	readonly filename: string;
	readonly chunks: () => AsyncIterable<Uint8Array>;
	readonly keep: boolean;
}): Promise<KeptDownload> {
	const filename = safeSaveFilename(input.filename);
	const host = bridge();
	if (host === undefined) {
		const parts: Uint8Array[] = [];
		for await (const chunk of input.chunks()) parts.push(chunk);
		const url = URL.createObjectURL(new Blob(parts as BlobPart[]));
		const anchor = document.createElement('a');
		anchor.href = url;
		anchor.download = filename;
		anchor.rel = 'noopener noreferrer';
		document.body.append(anchor);
		anchor.click();
		anchor.remove();
		window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
		return { saved: true };
	}
	const response = await request({ type: 'file.save.open', filename });
	const opened = response.handled
		? (response.result as { canceled?: boolean; token?: string } | undefined)
		: undefined;
	if (opened?.canceled !== false || typeof opened.token !== 'string')
		return { saved: false };
	const token = opened.token;
	const iterator = input.chunks()[Symbol.asyncIterator]();
	try {
		for (;;) {
			const next = await iterator.next();
			if (next.done) break;
			for (let at = 0; at < next.value.byteLength; at += SAVE_CHUNK_BYTES)
				await request({
					type: 'file.save.write',
					token,
					bytesBase64: base64(next.value.subarray(at, at + SAVE_CHUNK_BYTES)),
				});
		}
		const closed = await request(
			input.keep
				? { type: 'file.save.close', token, commit: true, keep: true }
				: { type: 'file.save.close', token, commit: true },
		);
		const kept = closed.handled
			? (closed.result as { token?: unknown } | undefined)?.token
			: undefined;
		return typeof kept === 'string'
			? { saved: true, token: kept }
			: { saved: true };
	} catch (error) {
		await Promise.resolve(iterator.return?.()).catch(() => undefined);
		await request({ type: 'file.save.close', token, commit: false }).catch(
			() => undefined,
		);
		throw withoutIpcPrefix(error);
	}
}

/** Electron wraps a host rejection as `Error invoking remote method '<channel>':
 * Error: <message>`; only the message means anything to the user. */
function withoutIpcPrefix(error: unknown): unknown {
	if (!(error instanceof Error)) return error;
	const message = error.message
		.replace(/^Error invoking remote method '[^']+':\s*/u, '')
		.replace(/^(?:[A-Z][A-Za-z]*)?Error:\s*/u, '');
	return message === error.message
		? error
		: new Error(message, { cause: error });
}

function safeSaveFilename(value: string): string {
	const name = safeDownloadFilename(value.replace(/\u007f/gu, '_'));
	return name === '.' || name === '..' ? 'download' : name;
}

function safeDownloadFilename(value: string): string {
	const result = [...value]
		.map((character) => {
			const code = character.codePointAt(0) ?? 0;
			return code < 0x20 || /[\\/:*?"<>|]/u.test(character) ? '_' : character;
		})
		.join('')
		.trim()
		.slice(0, 128);
	return result.length > 0 && result !== '.' && result !== '..'
		? result
		: 'download';
}

function base64(bytes: Uint8Array): string {
	let output = '';
	for (let offset = 0; offset < bytes.length; offset += 0x8000)
		output += String.fromCharCode(
			...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)),
		);
	return window.btoa(output);
}

function parseUpdateStatus(value: unknown): AppUpdateStatus {
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw new TypeError('native updater returned an invalid status');
	const status = value as Record<string, unknown>;
	if (
		(status.checkedAt !== null && typeof status.checkedAt !== 'string') ||
		typeof status.currentVersion !== 'string' ||
		(status.errorMessage !== null && typeof status.errorMessage !== 'string') ||
		typeof status.hasUpdate !== 'boolean' ||
		(status.latestVersion !== null &&
			typeof status.latestVersion !== 'string') ||
		(status.releaseUrl !== null && typeof status.releaseUrl !== 'string')
	)
		throw new TypeError('native updater returned an invalid status');
	const notes = status.releaseNotes;
	if (
		(status.state !== undefined && typeof status.state !== 'string') ||
		(status.canInstallInPlace !== undefined &&
			typeof status.canInstallInPlace !== 'boolean') ||
		(notes !== undefined &&
			notes !== null &&
			(!Array.isArray(notes) ||
				!notes.every(
					(note) =>
						typeof note === 'object' &&
						note !== null &&
						typeof note.version === 'string' &&
						typeof note.markdown === 'string' &&
						(note.url === null || typeof note.url === 'string'),
				)))
	)
		throw new TypeError('native updater returned an invalid status');
	const latest = status.channelLatest;
	if (
		(latest !== undefined &&
			latest !== null &&
			(typeof latest !== 'object' ||
				typeof (latest as Record<string, unknown>).version !== 'string' ||
				typeof (latest as Record<string, unknown>).source !== 'string' ||
				!['newer', 'same', 'older'].includes(
					(latest as Record<string, unknown>).order as string,
				))) ||
		(status.installingLatest !== undefined &&
			status.installingLatest !== null &&
			typeof status.installingLatest !== 'string')
	)
		throw new TypeError('native updater returned an invalid status');
	return status as AppUpdateStatus;
}

export async function checkForAppUpdate(): Promise<AppUpdateStatus | null> {
	const response = await request({ type: 'updater.check' });
	return response.handled ? parseUpdateStatus(response.result) : null;
}

/** Quit through the host's normal quit path and relaunch into the downloaded update. */
export async function installAppUpdate(): Promise<boolean> {
	const response = await request({ type: 'updater.install' });
	return response.handled;
}

/**
 * Download the latest build on the selected channel, even when it is older,
 * and restart into it. `version` is the one the user confirmed; the host
 * refuses when its own resolution differs. Null when there is no host.
 */
export async function installLatestAppUpdate(
	version: string,
): Promise<AppUpdateStatus | null> {
	const response = await request({ type: 'updater.install-latest', version });
	return response.handled ? parseUpdateStatus(response.result) : null;
}

export async function closeHostPresentation(): Promise<void> {
	if ((await request({ type: 'route.close' })).handled) return;
	window.close();
}

/** Open the host's application menu as a dropdown below a point, in CSS
 * pixels. False when there is no host, or it has no such menu to open. */
export async function openApplicationMenu(point: {
	x: number;
	y: number;
}): Promise<boolean> {
	try {
		return (await request({ type: 'menu.popup', x: point.x, y: point.y }))
			.handled;
	} catch {
		return false;
	}
}

export async function updateNativeMenuAccelerators(
	accelerators: readonly TerminayHostMenuAccelerator[],
): Promise<void> {
	await request({ type: 'menu.accelerators.update', accelerators });
}

/** Desktop mirrors this window's Notifications count on the application icon.
 * Browser hosts have no bridge and report nothing; a host that does not know
 * the action simply leaves its icon unbadged. */
export async function setApplicationBadgeCount(count: number): Promise<void> {
	if (bridge() === undefined) return;
	try {
		await request({
			type: 'badge.count.set',
			count: Math.min(Math.max(Math.trunc(count), 0), 9_999),
		});
	} catch {
		// The icon badge is an echo of the header; the header stays authoritative.
	}
}

export async function updateDeviceTerminalSettings(
	settings: import('@terminay/protocol').JsonValue,
): Promise<import('@terminay/protocol').JsonValue | null> {
	const response = await request({ type: 'device.settings.update', settings });
	return response.handled
		? (response.result as import('@terminay/protocol').JsonValue)
		: null;
}

export async function setDesktopPerformanceLogging(
	enabled: boolean,
): Promise<boolean | null> {
	const response = await request({
		type: 'diagnostics.performance-logging.set',
		enabled,
	});
	if (!response.handled) return null;
	const result = response.result;
	if (
		typeof result === 'object' &&
		result !== null &&
		!Array.isArray(result) &&
		typeof (result as { enabled?: unknown }).enabled === 'boolean'
	) {
		return (result as { enabled: boolean }).enabled;
	}
	return enabled;
}

/** A bounded, main-computed projection of Desktop startup timing, lightweight
 * process samples, and per-terminal usage. Returns null in a browser host and
 * for a window bound to a remote profile. */
export async function readDesktopPerformanceSnapshot(): Promise<
	import('@terminay/protocol').JsonValue | null
> {
	const response = await request({
		type: 'diagnostics.performance-snapshot.read',
	});
	if (!response.handled) return null;
	const result = response.result;
	return typeof result === 'object' && result !== null && !Array.isArray(result)
		? (result as import('@terminay/protocol').JsonValue)
		: null;
}

export type WorkspaceDragDecision =
	| Readonly<{ action: 'reorder' }>
	| Readonly<{ action: 'merge'; targetViewId: string }>
	| Readonly<{ action: 'popout'; x: number; y: number }>;

export async function beginWorkspaceDrag(input: {
	viewId: string;
	projectId: string;
	preview: { title: string; emoji: string; color: string; width: number };
}): Promise<void> {
	await request({ type: 'workspace.drag.start', ...input });
}

export async function endWorkspaceDrag(): Promise<WorkspaceDragDecision> {
	const response = await request({ type: 'workspace.drag.end' });
	if (!response.handled) return { action: 'reorder' };
	const value = response.result;
	if (typeof value !== 'object' || value === null || Array.isArray(value))
		throw new TypeError('native workspace drag result is invalid');
	const result = value as Record<string, unknown>;
	if (result.action === 'reorder' && Object.keys(result).length === 1)
		return { action: 'reorder' };
	if (
		result.action === 'merge' &&
		Object.keys(result).length === 2 &&
		typeof result.targetViewId === 'string'
	)
		return { action: 'merge', targetViewId: result.targetViewId };
	if (
		result.action === 'popout' &&
		Object.keys(result).length === 3 &&
		typeof result.x === 'number' &&
		Number.isFinite(result.x) &&
		typeof result.y === 'number' &&
		Number.isFinite(result.y)
	)
		return { action: 'popout', x: result.x, y: result.y };
	throw new TypeError('native workspace drag result is invalid');
}

export async function presentWorkspaceView(
	viewId: string,
	position: { x: number; y: number },
): Promise<void> {
	const query = new URLSearchParams({
		view: viewId,
		x: String(position.x),
		y: String(position.y),
	});
	const response = await request({
		type: 'route.present',
		route: `/?${query.toString()}`,
		disposition: 'native-window',
		logicalViewId: `workspace:${viewId}`,
	});
	if (!response.handled)
		throw new Error('Native workspace windows are unavailable.');
}

export interface DesktopClipboardSharing {
	start(
		token: string,
		changed: (snapshot: TerminayHostClipboardSnapshot) => void,
	): Promise<TerminayHostClipboardSnapshot | undefined>;
	stop(token: string): Promise<void>;
	write(
		token: string,
		revision: number,
		text: string,
	): Promise<TerminayHostClipboardSnapshot>;
	dispose(): void;
}

/** Narrow negotiated Desktop-only capability; browsers retain native paste. */
export function desktopClipboardSharing(): DesktopClipboardSharing | undefined {
	const host = bridge();
	if (
		!host?.startClipboardSync ||
		!host.stopClipboardSync ||
		!host.writeClipboardSync ||
		!host.subscribeClipboardSync
	)
		return undefined;
	let unsubscribe: (() => void) | undefined;
	let disposed = false;
	return {
		start: async (token, changed) => {
			if (disposed) return undefined;
			const context = await host.getContext();
			if (disposed || context.capabilities.clipboardSync !== 1)
				return undefined;
			unsubscribe?.();
			unsubscribe = host.subscribeClipboardSync!((snapshot) => {
				if (snapshot.token === token) changed(snapshot);
			});
			return host.startClipboardSync!(token);
		},
		stop: (token) => host.stopClipboardSync!(token),
		write: (token, revision, text) =>
			host.writeClipboardSync!(token, revision, text),
		dispose: () => {
			disposed = true;
			unsubscribe?.();
			unsubscribe = undefined;
		},
	};
}

/** Saved-file actions (ADR-0202). Each resolves whether the host acted; a
 * refusal never says why, so the caller cannot learn anything about a path. */
async function savedFileAction(
	type: 'os.reveal' | 'os.open-saved' | 'os.release-saved',
	token: string,
): Promise<boolean> {
	try {
		const response = await request({ type, token });
		return (
			response.handled &&
			(response.result as { ok?: unknown } | undefined)?.ok === true
		);
	} catch {
		return false;
	}
}

export const revealSavedFile = (token: string): Promise<boolean> =>
	savedFileAction('os.reveal', token);
export const openSavedFile = (token: string): Promise<boolean> =>
	savedFileAction('os.open-saved', token);
export const releaseSavedFile = (token: string): Promise<boolean> =>
	savedFileAction('os.release-saved', token);
