import type { IDockviewPanelProps } from 'dockview-react';
import { Banner, EmptyState, Page, Placeholder } from '@terminay/design-system';
import { type FileViewerClient, LANGUAGE_CAPABILITY, TerminayClientFacade } from '@terminay/client-core';
import {
	type CSSProperties,
	type MutableRefObject,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { useTerminalSettings } from '../../hooks/useTerminalSettings';
import {
	canLoadWholeFileContent,
	createFileDraftBuffer,
	createFileSessionStore,
	asUndecodableTextInfo,
	createServerFileGateway,
	detectFileCapabilities,
	detectPreviewKind,
	LARGE_FILE_THRESHOLD_BYTES,
	resolveFileViewerEngine,
	isFileTextDecodeError,
	matchesUndecodableText,
	presentFileInfo,
	resolveFileViewerMode,
	sameFileTextContent,
	splitByteOrderMark,
	undecodableTextRecord,
	type UndecodableTextRecord,
	withByteOrderMark,
} from '../../services/fileViewer';
import type { LanguageGateway } from '../../services/fileViewer/languageGateway';
import { toProjectRelativePath } from '../../services/fileViewer/serverFileGateway';
import {
	acquireLanguageGateway,
	createLanguageGateway,
} from './sharedLanguageGateway';
import {
	decodeSparseEdit,
	mapProjectedOffset,
} from '../../services/fileViewer/sparseProjection';
import {
	type FileInfo,
	FileSaveConflictError,
	type FileSaveBase,
	type FileViewerEngine,
	type FileViewerGateway,
	type FileViewerMode,
	type FileWatchEvent,
	type GitFileDiff,
} from '../../types/fileViewer';
import type {
	FileViewerDefaultMode,
	TerminalSettings,
} from '../../types/settings';
import type {
	FileViewerGitRepoInfo,
	FileViewerSparseFileEdit,
} from '../../types/terminay';
import {
	TerminalPanelClientContext,
	type TerminalPanelClientContextValue,
} from '../TerminalPanel';
import { LiveMdxPreview } from '../mdx-preview/LiveMdxPreview';
import { DocumentationEditor } from './DocumentationEditor';
import { documentDisplayTitle } from '../documentTitle';
import {
	documentationDocumentReason,
	documentationUnsupportedMessage,
} from './documentationDocumentState';
import type { DocumentationAutosaveSession } from './DocumentationAutosaveController';
import {
	documentationImageType,
	resolveDocumentationImagePath,
} from './documentationImages';
import { FileAuthorityUnavailableState } from './FileAuthorityUnavailableState';
import { FileConflictBanner } from './FileConflictBanner';
import { FileLargeFileChooser } from './FileLargeFileChooser';
import { FileModeSwitcher } from './FileModeSwitcher';
import { useFilePanelSaveRegistration } from './FilePanelSaveRegistry';
import { normalizeFilePanelParams } from './filePanelParams';
import { isDocumentPath, leaveDocumentView } from './openFilePresentation';
import { isFileSessionGone } from '../../services/fileViewer/fileSessionGone';
import {
	projectRootFileServices,
} from './projectRootFileServices';
import {
	dropRetainedDraft,
	retainDraft,
	retainedDraft,
	type RetainedDraftLocation,
} from '../../services/fileViewer/retainedDrafts';
import {
	isDocumentationAcknowledgedWatchEvent,
	resolveFileWatchDisposition,
	retainDocumentationAcknowledgedRevision,
} from './fileWatchDisposition';
import {
	diffAvailability,
	shouldRefreshDiffAfterChange,
} from './diffAvailability';
import { createLatestRequestRunner } from './latestRequestRunner';
import { DiffViewer } from './modes/DiffViewer';
import { HexViewer } from './modes/HexViewer';
import { PerformantTextViewer } from './modes/PerformantTextViewer';
import { PreviewViewer } from './modes/PreviewViewer';
import {
	HTML_PREVIEW_UNAVAILABLE_REASON,
	type HtmlPreviewResources,
} from './preview/HtmlPreview';
import { appViewAvailable } from '../../workspace/appWindows/appViewAvailability';
import {
	materializeCanonicalPerformantDraft,
	materializePerformantDraft,
} from './modes/sharedDraftTransition';
import { TasksViewer } from './modes/TasksViewer';
import { TextViewer } from './modes/TextViewer';
import type { FilePanelInstanceParams } from './types';
import './fileViewer.css';

function hasFileInfoChanged(
	currentInfo: FileInfo | null,
	nextInfo: FileInfo,
): boolean {
	return (
		currentInfo === null ||
		currentInfo.exists !== nextInfo.exists ||
		currentInfo.isBinary !== nextInfo.isBinary ||
		currentInfo.isDirectory !== nextInfo.isDirectory ||
		currentInfo.isFile !== nextInfo.isFile ||
		currentInfo.isSymbolicLink !== nextInfo.isSymbolicLink ||
		currentInfo.mtimeMs !== nextInfo.mtimeMs ||
		currentInfo.size !== nextInfo.size
	);
}

function decodeBase64ToUint8Array(base64: string): Uint8Array {
	return Uint8Array.from(window.atob(base64), (character) =>
		character.charCodeAt(0),
	);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
	return bytes.buffer.slice(
		bytes.byteOffset,
		bytes.byteOffset + bytes.byteLength,
	) as ArrayBuffer;
}

function encodeUint8ArrayToBase64(bytes: Uint8Array): string {
	let binary = '';
	for (const byte of bytes) {
		binary += String.fromCharCode(byte);
	}
	return window.btoa(binary);
}

function getCustomDefaultMode(
	file: FileInfo,
	customExtensions: { defaultMode: FileViewerDefaultMode; extension: string }[],
) {
	return customExtensions.find((entry) => entry.extension === file.extension)
		?.defaultMode;
}

export function FilePanel(props: IDockviewPanelProps<FilePanelInstanceParams>) {
	const terminalClientContext = useContext(TerminalPanelClientContext);
	if (
		terminalClientContext?.fileViewerClient === undefined ||
		terminalClientContext.fileObservationClient === undefined ||
		terminalClientContext.projectId.length === 0
	) {
		return <FileAuthorityUnavailableState feature="File viewer" />;
	}
	return (
		<CanonicalFilePanel
			{...props}
			terminalClientContext={{
				...terminalClientContext,
				fileObservationClient: terminalClientContext.fileObservationClient,
				fileViewerClient: terminalClientContext.fileViewerClient,
			}}
		/>
	);
}

function CanonicalFilePanel(
	props: IDockviewPanelProps<FilePanelInstanceParams> & {
		terminalClientContext: TerminalPanelClientContextValue & {
			fileObservationClient: NonNullable<
				TerminalPanelClientContextValue['fileObservationClient']
			>;
			fileViewerClient: NonNullable<
				TerminalPanelClientContextValue['fileViewerClient']
			>;
		};
	},
) {
	const { terminalClientContext } = props;
	const params = normalizeFilePanelParams(props.params);
	const {
		filePath,
		grantId,
		folderId,
		initialMode,
		preferredEngine = 'auto',
		projectRoot,
	} = params;
	// A grant tab shows one file outside the folder and changes nothing
	// (ADR-0160).
	const readOnly = grantId !== undefined;
	// What a linked folder's panel may not use, decided in one place. A grant
	// tab uses neither: its file is not in the project the services read.
	const rootServices = readOnly
		? { mdxPreview: false, languageIntelligence: false }
		: projectRootFileServices(terminalClientContext.linkedFolderId);
	const baseParamsRef = useRef(params);
	// Keep dirty/title metadata writes from restoring the params this component
	// mounted with.
	baseParamsRef.current = params;
	const panelApiRef = useRef(props.api);
	const containerApiRef = useRef(props.containerApi);
	const { settings, setSettings, settingsClient } = useTerminalSettings();
	const fileViewerClient = useMemo(
		() =>
			grantId === undefined
				? terminalClientContext.fileViewerClient
				: terminalClientContext.fileViewerClient.forGrant(grantId),
		[grantId, terminalClientContext.fileViewerClient],
	);
	const contentFileViewerClient = fileViewerClient;
	const fileGateway = useMemo(
		() =>
			createServerFileGateway({
				client: terminalClientContext.fileViewerClient,
				observationClient: terminalClientContext.fileObservationClient,
				projectId: terminalClientContext.projectId,
				projectRoot,
				...(grantId === undefined ? {} : { grantId }),
			}),
		[
			grantId,
			projectRoot,
			terminalClientContext.fileObservationClient,
			terminalClientContext.fileViewerClient,
			terminalClientContext.projectId,
		],
	);
	// Language intelligence is a server capability. Without the negotiated
	// `language.v1` hello capability the editor stays highlighting-only.
	//
	// The gateway's diagnostics subscription is connection-wide, so every panel
	// on one connection leases the same gateway rather than opening its own; the
	// last panel to close disposes it. A reconnect replaces the application
	// client, which is what the lease is keyed by, so the panel picks up the new
	// connection's gateway instead of holding a disposed one.
	const applicationClient = terminalClientContext.applicationClient;
	const speaksLanguage =
		rootServices.languageIntelligence &&
		terminalClientContext.serverCapabilities?.includes(LANGUAGE_CAPABILITY) ===
			true;
	const [languageGateway, setLanguageGateway] = useState<
		LanguageGateway | undefined
	>();
	useEffect(() => {
		if (applicationClient === undefined || !speaksLanguage) {
			setLanguageGateway(undefined);
			return;
		}
		const lease = acquireLanguageGateway(applicationClient, (client) =>
			createLanguageGateway({
				transport: new TerminayClientFacade(
					client as typeof applicationClient,
				),
			}),
		);
		setLanguageGateway(lease.gateway);
		return () => {
			setLanguageGateway(undefined);
			lease.release();
		};
	}, [applicationClient, speaksLanguage]);
	// Where unsaved edits are retained while no panel shows them. A grant tab
	// is read-only and holds none.
	const draftLocation: RetainedDraftLocation | undefined = readOnly
		? undefined
		: {
				filePath,
				folderId,
				projectId: terminalClientContext.projectId,
				projectRoot,
				serverId: terminalClientContext.serverId,
			};
	const draftLocationRef = useRef(draftLocation);
	const [retained] = useState(() =>
		draftLocation === undefined ? undefined : retainedDraft(draftLocation),
	);
	const [fileInfo, setFileInfo] = useState<FileInfo | null>(
		retained?.fileInfo ?? props.params.fileInfo ?? null,
	);
	const [loadError, setLoadError] = useState<string | null>(null);
	const [loadRequest, setLoadRequest] = useState(0);
	const [draftText, setDraftText] = useState(
		() => retained?.buffer.getText() ?? '',
	);
	const [engine, setEngine] = useState<FileViewerEngine>(
		retained?.engine ?? preferredEngine,
	);
	const [mode, setMode] = useState(
		retained?.mode ?? initialMode ?? 'preview',
	);
	const [diff, setDiff] = useState<GitFileDiff | null>(null);
	const [diffError, setDiffError] = useState<string | null>(null);
	const [diffStatus, setDiffStatus] = useState<
		'idle' | 'loading' | 'ready' | 'error'
	>('idle');
	const [gitRepoInfo, setGitRepoInfo] = useState<FileViewerGitRepoInfo | null>(
		null,
	);
	const diffStatusRef = useRef(diffStatus);
	diffStatusRef.current = diffStatus;
	const [isDirty, setIsDirty] = useState(retained !== undefined);
	const [isHexValid, setIsHexValid] = useState(true);
	const [conflict, setConflict] = useState(retained?.conflict ?? false);
	const [showEngineChoice, setShowEngineChoice] = useState(false);
	const [hexDraftBase64, setHexDraftBase64] = useState<string | null>(() =>
		retained?.contentLoaded ? retained.buffer.getBase64() : null,
	);
	const [sparseEdits, setSparseEdits] = useState<
		Map<string, FileViewerSparseFileEdit>
	>(() => retained?.sparseEdits ?? new Map());
	const [sparseLineDeltas, setSparseLineDeltas] = useState<Map<string, number>>(
		() => retained?.sparseLineDeltas ?? new Map(),
	);
	const [previewSourceUrl, setPreviewSourceUrl] = useState<string | null>(null);
	const previewObjectUrlRef = useRef<string | null>(null);
	const draftBufferRef = useRef(
		retained?.buffer ?? createFileDraftBuffer({ text: '' }),
	);
	// The disk state the draft was read from or last saved as. A draft is
	// only ever written over the disk without asking while it still matches.
	const draftBaseRef = useRef<FileSaveBase | null>(retained?.base ?? null);
	const currentTextGetterRef = useRef<(() => string) | null>(null);
	const sparseEditsRef = useRef<Map<string, FileViewerSparseFileEdit>>(
		retained?.sparseEdits ?? new Map(),
	);
	const sparseLineDeltasRef = useRef<Map<string, number>>(
		retained?.sparseLineDeltas ?? new Map(),
	);
	const sparseOriginalBytesRef = useRef<Map<string, number>>(
		retained?.sparseOriginalBytes ?? new Map(),
	);
	const hasAppliedDefaultModeRef = useRef(
		initialMode !== undefined || retained !== undefined,
	);
	const isMountedRef = useRef(true);
	const skipNextMonacoContentLoadRef = useRef(false);
	// The file info a save of this panel published. The editor already holds
	// that content, and newer text may have been typed while the save was in
	// flight, so the content load does not read it back.
	const ownSaveFileInfoRef = useRef<FileInfo | null>(null);
	// The text the Document autosave last sent to the file session.
	const documentationSentTextRef = useRef<string | null>(null);
	const monacoTransitionAbortRef = useRef<AbortController | null>(null);
	const acknowledgedWatchRevisionRef = useRef<{
		mtimeMs: number | null;
		path: string;
		size: number;
	} | null>(null);
	const documentationAcknowledgedWatchRevisionsRef = useRef<
		readonly { mtimeMs: number | null; path: string; size: number }[]
	>([]);
	const documentationSaveInFlightRef = useRef(false);
	const deferredDocumentationWatchEventRef = useRef<FileWatchEvent | null>(null);
	// The Document view's autosave flush, set while the editor is mounted.
	const documentFlushRef = useRef<(() => Promise<boolean>) | undefined>(undefined);
	const documentResolveConflictRef = useRef<
		((kind: 'reload' | 'keep-local', resolved: boolean) => void) | undefined
	>(undefined);
	// The server file session the Document view writes through, and the
	// revisions this panel last learned from the server. It is the only record
	// of those revisions: every write here edits and saves at them and records
	// the answer, so nothing holds a copy that can fall behind. It is opened by
	// the first write (through the check that refuses another window's draft)
	// and forgotten whenever the panel stops writing through it.
	const documentationSessionRef = useRef<{ sessionId: string; diskRevision: number; draftRevision: number } | undefined>(undefined);
	// Advances each time the panel forgets its session, so an open that answers
	// afterwards is not recorded.
	const documentationSessionEpochRef = useRef(0);
	// Whether the panel's content has been read from disk. Until it has, the
	// draft buffer is empty rather than the file, so nothing may be saved.
	const [contentLoaded, setContentLoaded] = useState(
		retained?.contentLoaded ?? false,
	);
	const contentLoadedRef = useRef(retained?.contentLoaded ?? false);
	// Whether the file the draft was read from began with a UTF-8 BOM. The BOM
	// is not part of the draft text; every text save writes it back (ADR-0199).
	const textByteOrderMarkRef = useRef(retained?.byteOrderMark ?? false);
	// The disk state found not to be valid UTF-8. While the file still has it,
	// the panel shows it in HEX whatever the server's 8 KiB sniff says.
	const undecodableTextRef = useRef<UndecodableTextRecord | null>(null);
	// Bumped when the draft is replaced from disk, so the Document editor and
	// its autosave start over instead of keeping the edits that were discarded.
	const [documentEditorGeneration, setDocumentEditorGeneration] = useState(0);
	const markContentLoaded = useCallback(() => {
		contentLoadedRef.current = true;
		setContentLoaded(true);
	}, []);
	// Text the server classified as such that is not valid UTF-8 is shown in
	// HEX with its exact bytes, never edited or saved as replacement text.
	const showUndecodableTextAsHex = useCallback((info: FileInfo) => {
		undecodableTextRef.current = undecodableTextRecord(info);
		// The text draft no longer stands for the file: nothing may be saved
		// until the HEX view has read the file's bytes.
		contentLoadedRef.current = false;
		setContentLoaded(false);
		const shown = asUndecodableTextInfo(info);
		fileInfoRef.current = shown;
		setFileInfo(shown);
		setMode('hex');
	}, []);

	const sessionStore = useMemo(
		() =>
			fileInfo
				? createFileSessionStore(fileInfo, {
						engine,
						mode,
					})
				: null,
		[engine, fileInfo, mode],
	);
	const fileInfoRef = useRef<FileInfo | null>(fileInfo);
	// The disk state Keep local edits rebased the draft onto. Until the next
	// save or reload, a save declares it instead of the state the panel loaded.
	const keptLocalBaseRef = useRef<FileSaveBase | null>(
		retained?.keptBase ?? null,
	);
	const engineRef = useRef<FileViewerEngine>(engine);
	const isDirtyRef = useRef(isDirty);
	const conflictRef = useRef(conflict);
	const isHexValidRef = useRef(isHexValid);
	const modeRef = useRef(mode);
	const sessionStoreRef = useRef(sessionStore);

	fileInfoRef.current = fileInfo;
	engineRef.current = engine;
	isDirtyRef.current = isDirty;
	conflictRef.current = conflict;
	isHexValidRef.current = isHexValid;
	modeRef.current = mode;
	sessionStoreRef.current = sessionStore;
	const watchedFilePath = fileInfo?.path ?? null;
	const orderedSparseEntries = useMemo(
		() =>
			[...sparseEdits.entries()].sort(
				(left, right) => left[1].start - right[1].start,
			),
		[sparseEdits],
	);
	const orderedSparseEdits = useMemo(
		() => orderedSparseEntries.map(([, edit]) => edit),
		[orderedSparseEntries],
	);
	const languageIntelligence = useMemo(() => {
		if (languageGateway === undefined || fileInfo === null || fileInfo.isDirectory) {
			return undefined;
		}
		try {
			return {
				gateway: languageGateway,
				path: toProjectRelativePath(projectRoot, fileInfo.path),
				projectId: terminalClientContext.projectId,
				projectRoot,
			};
		} catch {
			// A file outside the project root has no project-relative path, so no
			// language session can serve it.
			return undefined;
		}
	}, [
		fileInfo,
		languageGateway,
		projectRoot,
		terminalClientContext.projectId,
	]);

	// Read from the drafts themselves: the panel's dirty state is a render behind.
	const hasUnsavedEdits = useCallback(
		() =>
			!readOnly &&
			(sparseEditsRef.current.size > 0 || draftBufferRef.current.isDirty()),
		[readOnly],
	);
	// What the person chose to discard as the panel closed. Edits made after
	// that are new ones, and retained like any other.
	const discardedDraftRef = useRef<{
		revision: number;
		sparseEdits: Map<string, FileViewerSparseFileEdit>;
	} | null>(null);
	const discardDraft = useCallback(() => {
		discardedDraftRef.current = {
			revision: draftBufferRef.current.getRevision(),
			sparseEdits: sparseEditsRef.current,
		};
	}, []);
	useEffect(() => {
		const location = draftLocationRef.current;
		if (location === undefined) return;
		// This panel holds the draft now.
		dropRetainedDraft(location);
		return () => {
			const discarded = discardedDraftRef.current;
			if (
				!hasUnsavedEdits() ||
				(discarded !== null &&
					discarded.revision === draftBufferRef.current.getRevision() &&
					discarded.sparseEdits === sparseEditsRef.current)
			)
				return;
			retainDraft(location, {
				base: draftBaseRef.current,
				buffer: draftBufferRef.current,
				byteOrderMark: textByteOrderMarkRef.current,
				conflict: conflictRef.current,
				contentLoaded: contentLoadedRef.current,
				engine: engineRef.current,
				fileInfo: fileInfoRef.current,
				keptBase: keptLocalBaseRef.current,
				mode: modeRef.current,
				sparseEdits: sparseEditsRef.current,
				sparseLineDeltas: sparseLineDeltasRef.current,
				sparseOriginalBytes: sparseOriginalBytesRef.current,
			});
		};
	}, [hasUnsavedEdits]);

	const handleHexValidationChange = useCallback((isValid: boolean) => {
		setIsHexValid(isValid);
	}, []);

	const handleCurrentTextGetterChange = useCallback(
		(getter: (() => string) | null) => {
			currentTextGetterRef.current = getter;
		},
		[],
	);

	const handleSparseEditChange = useCallback(
		(owner: string, edit: FileViewerSparseFileEdit | null, lineDelta = 0) => {
			if (sparseEditsRef.current.size === 0 && fileInfoRef.current)
				draftBaseRef.current = fileSaveBase(fileInfoRef.current) ?? null;
			const next = new Map(sparseEditsRef.current);
			const nextLineDeltas = new Map(sparseLineDeltasRef.current);
			if (edit) {
				for (const [existingOwner, existing] of next) {
					if (
						existingOwner !== owner &&
						edit.start < existing.end &&
						existing.start < edit.end
					) {
						next.delete(existingOwner);
						nextLineDeltas.delete(existingOwner);
						sparseOriginalBytesRef.current.delete(existingOwner);
					}
				}
				next.set(owner, edit);
				nextLineDeltas.set(owner, lineDelta);
			} else {
				next.delete(owner);
				nextLineDeltas.delete(owner);
				sparseOriginalBytesRef.current.delete(owner);
			}
			sparseEditsRef.current = next;
			sparseLineDeltasRef.current = nextLineDeltas;
			setSparseEdits(next);
			setSparseLineDeltas(nextLineDeltas);
			setIsDirty(next.size > 0);
			sessionStoreRef.current?.setDirty(next.size > 0);
		},
		[],
	);

	const handleSparseByteChange = useCallback(
		async (projectedOffset: number, value: number, currentValue: number) => {
			const currentInfo = fileInfoRef.current;
			if (!currentInfo) {
				return;
			}
			const entries = [...sparseEditsRef.current.entries()].sort(
				(left, right) => left[1].start - right[1].start,
			);
			const location = mapProjectedOffset(
				currentInfo.size,
				entries.map(([, edit]) => edit),
				projectedOffset,
			);
			if (!location) {
				return;
			}
			const newlineDelta =
				Number(value === 0x0a) - Number(currentValue === 0x0a);
			if (location.kind === 'original') {
				let page: number | null = null;
				if (newlineDelta !== 0) {
					try {
						let metadata = await fileViewerClient.getServerTextMetadata(
							toProjectRelativePath(projectRoot, currentInfo.path),
							terminalClientContext.projectId,
						);
						while (page === null) {
							let low = 0;
							let high = Math.max(0, metadata.lineCount - 1);
							while (low <= high) {
								const middle = Math.floor((low + high) / 2);
								const line = (
									await fileViewerClient.readServerTextLines(
										toProjectRelativePath(projectRoot, currentInfo.path),
										middle,
										1,
										terminalClientContext.projectId,
									)
								).lines[0];
								if (!line) {
									break;
								}
								const lineEnd =
									line.end + new TextEncoder().encode(line.eol).byteLength;
								if (location.originalOffset < line.start) {
									high = middle - 1;
								} else if (location.originalOffset >= lineEnd) {
									low = middle + 1;
								} else {
									page = Math.floor(line.lineNumber / 128);
									break;
								}
							}
							if (page !== null || metadata.isComplete) {
								break;
							}
							// Index only another bounded chunk when the edited byte lies
							// beyond the currently indexed prefix. Completing a very large
							// file before mapping an early byte creates avoidable renderer
							// pressure during HEX/Text transitions.
							metadata = await fileViewerClient.getServerTextMetadata(
								toProjectRelativePath(projectRoot, currentInfo.path),
								terminalClientContext.projectId,
							);
						}
					} catch {
						// Binary files have no UTF-8 line projection; their byte draft remains valid.
					}
				}
				const owner =
					page === null
						? `hex-byte:${location.originalOffset}`
						: `hex-byte:${location.originalOffset}:page:${page}`;
				sparseOriginalBytesRef.current.set(owner, currentValue);
				handleSparseEditChange(
					owner,
					{
						dataBase64: encodeUint8ArrayToBase64(Uint8Array.of(value)),
						end: location.originalOffset + 1,
						start: location.originalOffset,
					},
					newlineDelta,
				);
				return;
			}

			const [owner, edit] = entries[location.editIndex];
			const replacement = decodeSparseEdit(edit);
			replacement[location.replacementOffset] = value;
			if (
				replacement.byteLength === 1 &&
				sparseOriginalBytesRef.current.get(owner) === value
			) {
				handleSparseEditChange(owner, null);
				return;
			}
			handleSparseEditChange(
				owner,
				{
					...edit,
					dataBase64: encodeUint8ArrayToBase64(replacement),
				},
				(sparseLineDeltasRef.current.get(owner) ?? 0) + newlineDelta,
			);
		},
		[
			fileViewerClient,
			handleSparseEditChange,
			projectRoot,
			terminalClientContext.projectId,
		],
	);

	useEffect(() => {
		isMountedRef.current = true;
		return () => {
			isMountedRef.current = false;
			monacoTransitionAbortRef.current?.abort();
		};
	}, []);

	useEffect(() => {
		const onModeRequest = (event: Event) => {
			const customEvent = event as CustomEvent<{
				mode?: FileViewerMode;
				path?: string;
			}>;
			if (customEvent.detail?.path !== filePath || !customEvent.detail.mode) {
				return;
			}

			void handleModeChangeRef.current(customEvent.detail.mode);
		};

		window.addEventListener('terminay-file-mode-request', onModeRequest);
		return () => {
			window.removeEventListener('terminay-file-mode-request', onModeRequest);
		};
	}, [filePath]);
	useEffect(
		() => () => {
			// Text and HEX views, another client after a reconnect, or another
			// file write the server session without this record; the next
			// Document write opens it afresh at the server's revisions.
			documentationSessionRef.current = undefined;
			documentationSessionEpochRef.current += 1;
		},
		[filePath, fileViewerClient, mode, projectRoot, terminalClientContext.projectId],
	);

	const runLatestDiffRequestRef = useRef<ReturnType<
		typeof createLatestRequestRunner
	> | null>(null);
	runLatestDiffRequestRef.current ??= createLatestRequestRunner();
	const runLatestDiffRequest = runLatestDiffRequestRef.current;

	const refreshDiff = useCallback(
		async (targetPath: string, options?: { keepPrevious?: boolean }) => {
			// A grant tab has no Git and no diff.
			if (!isMountedRef.current || readOnly) {
				return;
			}
			const keepPrevious = options?.keepPrevious === true;
			if (!keepPrevious) {
				setDiff(null);
			}
			setDiffError(null);
			setDiffStatus('loading');

			await runLatestDiffRequest(
				async () => {
					const [nextRepoInfo, nextDiff] = await Promise.all([
						fileGateway.getGitRepoInfo(targetPath),
						fileGateway.getFileDiff(targetPath),
					]);
					return { nextDiff, nextRepoInfo };
				},
				{
					onResult: ({ nextDiff, nextRepoInfo }) => {
						if (!isMountedRef.current) {
							return;
						}
						setGitRepoInfo(nextRepoInfo);
						setDiff(nextDiff);
						setDiffStatus('ready');
					},
					onError: (error) => {
						if (!isMountedRef.current) {
							return;
						}
						setGitRepoInfo(null);
						if (!keepPrevious) {
							setDiff(null);
						}
						setDiffError(error instanceof Error ? error.message : String(error));
						setDiffStatus('error');
					},
				},
			);
		},
		[fileGateway, readOnly, runLatestDiffRequest],
	);

	const saveSparseDraft = useCallback(async (): Promise<FileInfo> => {
		const currentFileInfo = fileInfoRef.current;
		const edits = [...sparseEditsRef.current.values()].sort(
			(left, right) => left.start - right.start,
		);
		if (!currentFileInfo) {
			throw new Error('The sparse draft no longer has a file revision.');
		}
		if (edits.length === 0) {
			return currentFileInfo;
		}
		// The server-owned catalog DTO may not expose host inode identity. In
		// connected mode, do not fall back to the disconnected Desktop preload
		// gateway; fail closed until sparse-save revision authority is composed
		// into the server protocol.
		const mutationRevision =
			currentFileInfo.ino === null || currentFileInfo.mtimeMs === null
				? await fileGateway.getMutationRevision(currentFileInfo.path)
				: currentFileInfo;
		if (mutationRevision === undefined) {
			throw new Error(
				'Sparse saves are unavailable without disconnected file compatibility.',
			);
		}
		if (mutationRevision.ino === null || mutationRevision.mtimeMs === null) {
			throw new Error(
				'The file revision cannot be verified for a sparse save.',
			);
		}
		const expectedIno = mutationRevision.ino;
		const expectedMtimeMs = mutationRevision.mtimeMs;
		// The edits are offsets into the file they were made against.
		const base = keptLocalBaseRef.current ?? draftBaseRef.current;
		if (
			base !== null &&
			(base.mtimeMs !== expectedMtimeMs || base.size !== mutationRevision.size)
		) {
			conflictRef.current = true;
			setConflict(true);
			sessionStoreRef.current?.setConflict({
				diskMtimeMs: expectedMtimeMs,
				kind: 'external-change',
			});
			throw new Error(
				'Choose Reload from disk or Keep local edits before saving.',
			);
		}

		try {
			await fileViewerClient.saveSparseFile(
				{
					edits,
					expectedIno,
					expectedMtimeMs,
					expectedSize: mutationRevision.size,
					path: currentFileInfo.path,
					projectRoot,
				},
				terminalClientContext?.projectId,
			);
			const nextInfo = await fileGateway.getFileInfo(currentFileInfo.path);
			acknowledgedWatchRevisionRef.current = {
				mtimeMs: nextInfo.mtimeMs,
				path: nextInfo.path,
				size: nextInfo.size,
			};
			sparseEditsRef.current = new Map();
			sparseLineDeltasRef.current = new Map();
			sparseOriginalBytesRef.current = new Map();
			setSparseEdits(new Map());
			setSparseLineDeltas(new Map());
			keptLocalBaseRef.current = null;
			draftBaseRef.current = fileSaveBase(nextInfo) ?? null;
			fileInfoRef.current = nextInfo;
			setFileInfo(nextInfo);
			setIsDirty(false);
			sessionStoreRef.current?.setDirty(false);
			conflictRef.current = false;
			setConflict(false);
			sessionStoreRef.current?.setConflict({ kind: 'none' });
			// A sparse save must remain sparse. Building an eager Git diff for a
			// 100+ MiB file defeats the bounded editor path and can exhaust the
			// renderer even when the Diff/Tasks presentation is not open.
			if (modeRef.current === 'diff' || modeRef.current === 'tasks') {
				await refreshDiff(nextInfo.path);
			}
			return nextInfo;
		} catch (error) {
			conflictRef.current = true;
			setConflict(true);
			sessionStoreRef.current?.setConflict({
				diskMtimeMs: expectedMtimeMs,
				kind: 'external-change',
			});
			throw error;
		}
	}, [
		fileGateway,
		fileViewerClient,
		projectRoot,
		refreshDiff,
		terminalClientContext?.projectId,
	]);

	const saveCurrentFile = useCallback(async (): Promise<boolean> => {
		const currentFileInfo = fileInfoRef.current;
		if (!currentFileInfo) return false;
		if (conflictRef.current)
			throw new Error(
				'Choose Reload from disk or Keep local edits before saving.',
			);
		if (sparseEditsRef.current.size > 0) {
			await saveSparseDraft();
			return true;
		}
		// Before the content has been read the draft is empty, not the file.
		if (!contentLoadedRef.current) return true;
		if (modeRef.current === 'hex' && !isHexValidRef.current)
			throw new Error('Fix invalid HEX byte values before saving.');
		if (modeRef.current === 'text') {
			const currentText = currentTextGetterRef.current?.();
			// Only the draft: writing the panel's text prop here could put this
			// text back into an editor the user is still typing in.
			if (currentText !== undefined && currentText !== draftBufferRef.current.getText())
				draftBufferRef.current.setText(currentText);
		}
		const draftPayload = draftBufferRef.current.getPayload();
		const payload =
			draftPayload.kind === 'text'
				? { ...draftPayload, byteOrderMark: textByteOrderMarkRef.current }
				: draftPayload;
		let nextInfo: FileInfo;
		try {
			nextInfo = await fileGateway.saveFile(
				currentFileInfo.path,
				payload,
				keptLocalBaseRef.current ??
					draftBaseRef.current ??
					fileSaveBase(currentFileInfo),
			);
		} catch (error) {
			// The file changed on disk since the panel read it: keep the draft and
			// let the user choose Reload from disk or Keep local edits.
			if (error instanceof FileSaveConflictError) {
				conflictRef.current = true;
				setConflict(true);
				sessionStoreRef.current?.setConflict({
					diskMtimeMs: currentFileInfo.mtimeMs ?? 0,
					kind: 'external-change',
				});
			}
			throw error;
		}
		if (payload.kind === 'text') {
			if (
				!sameFileTextContent(await fileGateway.readFileText(nextInfo.path), {
					byteOrderMark: payload.byteOrderMark ?? false,
					text: payload.text,
				})
			)
				throw new Error(
					'Save failed: disk contents did not match the editor contents.',
				);
		} else if (
			(
				await fileGateway.readFileBytes(nextInfo.path, {
					length: nextInfo.size,
					offset: 0,
				})
			).base64 !== payload.base64
		) {
			throw new Error(
				'Save failed: disk bytes did not match the editor contents.',
			);
		}
		// The user may have typed while the save was in flight. What was saved
		// becomes the base; the draft is kept, and stays dirty if it moved on.
		if (modeRef.current === 'text') {
			const latestText = currentTextGetterRef.current?.();
			// The panel's `draftText` follows through the editor's own change
			// event; writing it here would echo text back into the editor.
			if (
				latestText !== undefined &&
				latestText !== draftBufferRef.current.getText()
			)
				draftBufferRef.current.setText(latestText);
		}
		draftBufferRef.current.markSaved(payload);
		const dirty = draftBufferRef.current.isDirty();
		acknowledgedWatchRevisionRef.current = {
			mtimeMs: nextInfo.mtimeMs,
			path: nextInfo.path,
			size: nextInfo.size,
		};
		keptLocalBaseRef.current = null;
		draftBaseRef.current = fileSaveBase(nextInfo) ?? null;
		fileInfoRef.current = nextInfo;
		// The panel can stay dirty after its own save now, so a late or
		// repeated watch event for this write must still read as its own.
		documentationAcknowledgedWatchRevisionsRef.current =
			retainDocumentationAcknowledgedRevision(
				documentationAcknowledgedWatchRevisionsRef.current,
				{ mtimeMs: nextInfo.mtimeMs, path: nextInfo.path, size: nextInfo.size },
			);
		ownSaveFileInfoRef.current = nextInfo;
		setFileInfo(nextInfo);
		setIsDirty(dirty);
		sessionStoreRef.current?.setDirty(dirty);
		conflictRef.current = false;
		setConflict(false);
		sessionStoreRef.current?.setConflict({ kind: 'none' });
		if (shouldRefreshDiffAfterChange(modeRef.current, diffStatusRef.current))
			void refreshDiff(nextInfo.path);
		return true;
	}, [fileGateway, refreshDiff, saveSparseDraft]);

	// A session holding a draft this panel did not record is never edited over
	// (ADR-0205). The panel offers the conflict choice instead: Reload drops
	// that draft and Keep local edits writes over it.
	const offerChoiceOverUnrecordedDraft = useCallback((error: unknown): never => {
		if (error instanceof Error && error.message === REOPENED_SESSION_HAS_DRAFT) {
			conflictRef.current = true;
			setConflict(true);
			sessionStoreRef.current?.setConflict({
				diskMtimeMs: fileInfoRef.current?.mtimeMs ?? 0,
				kind: 'external-change',
			});
		}
		throw error;
	}, []);

	// The session the conflict choice acts on. In Document view that is the
	// server's session even when this panel has not recorded it: a draft the
	// panel refused to edit over is exactly what Reload drops or Keep local
	// keeps. The open is bare because the draft is the point.
	const documentConflictSession = useCallback(async () => {
		const recorded = documentationSessionRef.current;
		if (recorded !== undefined || modeRef.current !== 'document') return recorded;
		const currentInfo = fileInfoRef.current;
		if (!currentInfo) return undefined;
		const epoch = documentationSessionEpochRef.current;
		const opened = await fileViewerClient.openFile(toProjectRelativePath(projectRoot, currentInfo.path), terminalClientContext.projectId)
			.catch(() => undefined);
		if (opened === undefined) return undefined;
		const session = { sessionId: opened.sessionId, diskRevision: opened.metadata.diskRevision, draftRevision: opened.metadata.draftRevision };
		if (documentationSessionEpochRef.current === epoch) documentationSessionRef.current = session;
		return session;
	}, [fileViewerClient, projectRoot, terminalClientContext.projectId]);

	const saveDocumentationDraft = useCallback(async (): Promise<boolean> => {
		const currentInfo = fileInfoRef.current;
		if (!currentInfo) throw new Error('The document is no longer available.');
		if (conflictRef.current) throw new Error('Choose Reload from disk or Keep local edits before saving.');
		// The mounted editor's autosave owns the file session's writes. Saving
		// beside it would race its in-flight save, so an explicit save flushes it.
		const flushAutosave = documentFlushRef.current;
		if (flushAutosave !== undefined) {
			const flushed = await flushAutosave();
			// A draft restored into a new editor, or carried over from Text or
			// HEX, is not pending in its autosave: it is saved whole below.
			if (!flushed || !draftBufferRef.current.isDirty()) return flushed;
		}
		documentationSaveInFlightRef.current = true;
		const relativePath = toProjectRelativePath(projectRoot, currentInfo.path);
		try {
			const openSession = async () => {
				const epoch = documentationSessionEpochRef.current;
				const opened = await openDocumentationSession(fileViewerClient, relativePath, terminalClientContext.projectId).catch(offerChoiceOverUnrecordedDraft);
				if (documentationSessionEpochRef.current === epoch) documentationSessionRef.current = opened;
				return opened;
			};
			let session = documentationSessionRef.current ?? (await openSession());
			const text = draftBufferRef.current.getText();
			let edited: ReturnType<typeof mutationState>;
			try {
				edited = mutationState(await fileViewerClient.editSession(session.sessionId, withByteOrderMark(text, textByteOrderMarkRef.current), session.draftRevision));
			} catch (error) {
				// The server ended an idle session (ADR-0205): continue in a new one.
				if (!isFileSessionGone(error)) throw error;
				documentationSessionRef.current = undefined;
				session = await openSession();
				edited = mutationState(await fileViewerClient.editSession(session.sessionId, withByteOrderMark(text, textByteOrderMarkRef.current), session.draftRevision));
			}
			if (!edited.ok) throw new Error(edited.message);
			session.draftRevision = edited.draftRevision;
			session.diskRevision = edited.diskRevision;
			const saved = mutationState(await fileViewerClient.saveSession(session.sessionId, session.diskRevision, session.draftRevision, keptLocalBaseRef.current ?? draftBaseRef.current ?? fileSaveBase(currentInfo)));
			if (saved.ok) keptLocalBaseRef.current = null;
			if (!saved.ok) {
				if (saved.changedOnDisk) {
					conflictRef.current = true;
					setConflict(true);
					sessionStoreRef.current?.setConflict({ diskMtimeMs: currentInfo.mtimeMs ?? 0, kind: 'external-change' });
				}
				throw new Error(saved.message);
			}
			session.draftRevision = saved.draftRevision;
			session.diskRevision = saved.diskRevision;
			draftBufferRef.current.markSaved({ kind: 'text', text });
			const nextInfo = await fileGateway.getFileInfo(currentInfo.path);
			documentationAcknowledgedWatchRevisionsRef.current =
				retainDocumentationAcknowledgedRevision(
					documentationAcknowledgedWatchRevisionsRef.current,
					{
						mtimeMs: nextInfo.mtimeMs,
						path: nextInfo.path,
						size: nextInfo.size,
					},
				);
			// The next save declares this as its base, possibly before React renders.
			draftBaseRef.current = fileSaveBase(nextInfo) ?? null;
			fileInfoRef.current = nextInfo;
			ownSaveFileInfoRef.current = nextInfo;
			setFileInfo(nextInfo);
			sessionStoreRef.current?.setFile(nextInfo);
			documentationSaveInFlightRef.current = false;
			const deferredEvent = deferredDocumentationWatchEventRef.current;
			deferredDocumentationWatchEventRef.current = null;
			if (deferredEvent !== null) {
				if (
					!isDocumentationAcknowledgedWatchEvent(
						documentationAcknowledgedWatchRevisionsRef.current,
						deferredEvent,
					)
				) {
					conflictRef.current = true;
					setConflict(true);
					sessionStoreRef.current?.setConflict({ diskMtimeMs: deferredEvent.mtimeMs ?? 0, kind: 'external-change' });
					throw new Error('The file changed on disk while the document was saving.');
				}
			}
			// Text typed while the save was in flight keeps the panel dirty.
			const dirty = draftBufferRef.current.isDirty();
			isDirtyRef.current = dirty;
			setIsDirty(dirty);
			sessionStoreRef.current?.setDirty(dirty);
			conflictRef.current = false;
			setConflict(false);
			sessionStoreRef.current?.setConflict({ kind: 'none' });
			return true;
		} catch (error) {
			documentationSaveInFlightRef.current = false;
			if (deferredDocumentationWatchEventRef.current !== null) {
				const deferredEvent = deferredDocumentationWatchEventRef.current;
				deferredDocumentationWatchEventRef.current = null;
				conflictRef.current = true;
				setConflict(true);
				sessionStoreRef.current?.setConflict({ diskMtimeMs: deferredEvent.mtimeMs ?? 0, kind: 'external-change' });
			}
			throw error;
		}
	}, [fileGateway, fileViewerClient, offerChoiceOverUnrecordedDraft, projectRoot, terminalClientContext.projectId]);
	const documentationAutosaveSession = useMemo<DocumentationAutosaveSession>(() => {
		// The session the last edit went into: its save goes to the same one,
		// even if the panel forgot it in between.
		let editedSession: { sessionId: string; diskRevision: number; draftRevision: number } | undefined;
		const forget = (session: { sessionId: string } | undefined) => {
			if (session !== undefined && documentationSessionRef.current === session) {
				documentationSessionRef.current = undefined;
				documentationSessionEpochRef.current += 1;
			}
		};
		return {
			async edit(text) {
				if (!contentLoadedRef.current)
					throw new Error('The document has not finished loading.');
				if (conflictRef.current)
					throw new Error('Choose Reload from disk or Keep local edits before saving.');
				const currentInfo = fileInfoRef.current;
				if (!currentInfo) throw new Error('The document is no longer available.');
				const relativePath = toProjectRelativePath(projectRoot, currentInfo.path);
				// Recorded before any await: text typed while the session opens
				// is newer than `text` and must not be overwritten by it.
				draftBufferRef.current.setText(text);
				documentationSentTextRef.current = text;
				const openSession = async () => {
					const epoch = documentationSessionEpochRef.current;
					const opened = await openDocumentationSession(
						fileViewerClient,
						relativePath,
						terminalClientContext.projectId,
					).catch(offerChoiceOverUnrecordedDraft);
					if (documentationSessionEpochRef.current === epoch)
						documentationSessionRef.current = opened;
					return opened;
				};
				editedSession = undefined;
				let session = documentationSessionRef.current ?? (await openSession());
				let edited: ReturnType<typeof mutationState>;
				try {
					edited = mutationState(
						await fileViewerClient.editSession(
							session.sessionId,
							withByteOrderMark(text, textByteOrderMarkRef.current),
							session.draftRevision,
						),
					);
				} catch (error) {
					// The server ended an idle session (ADR-0205): continue in a new one.
					if (!isFileSessionGone(error)) throw error;
					documentationSessionRef.current = undefined;
					session = await openSession();
					edited = mutationState(
						await fileViewerClient.editSession(
							session.sessionId,
							withByteOrderMark(text, textByteOrderMarkRef.current),
							session.draftRevision,
						),
					);
				}
				if (!edited.ok && edited.staleRevision) {
					// Another writer of the shared session (another panel's Text
					// save, another client) moved it past this record. Open it
					// again: the open refuses a draft still unsaved there, and the
					// save checks the disk it replaces.
					forget(session);
					session = await openSession();
					edited = mutationState(
						await fileViewerClient.editSession(
							session.sessionId,
							withByteOrderMark(text, textByteOrderMarkRef.current),
							session.draftRevision,
						),
					);
				}
				if (!edited.ok) {
					// A retry starts from a fresh open rather than this record.
					forget(session);
					throw new Error(edited.message);
				}
				session.draftRevision = edited.draftRevision;
				session.diskRevision = edited.diskRevision;
				editedSession = session;
			},
			async save() {
				const session = editedSession ?? documentationSessionRef.current;
				if (session === undefined)
					throw new Error('The document is no longer available.');
				const baseInfo = fileInfoRef.current;
				const saved = mutationState(
					await fileViewerClient.saveSession(
						session.sessionId,
						session.diskRevision,
						session.draftRevision,
						keptLocalBaseRef.current ??
							draftBaseRef.current ??
							(baseInfo === null ? undefined : fileSaveBase(baseInfo)),
					),
				);
				if (saved.ok) keptLocalBaseRef.current = null;
				if (!saved.ok) {
					if (saved.changedOnDisk) {
						conflictRef.current = true;
						setConflict(true);
						sessionStoreRef.current?.setConflict({
							diskMtimeMs: baseInfo?.mtimeMs ?? 0,
							kind: 'external-change',
						});
					} else {
						// The conflict choice acts on this session; any other refusal
						// is retried from a fresh open.
						forget(session);
					}
					editedSession = undefined;
					throw new Error(saved.message);
				}
				editedSession = undefined;
				session.draftRevision = saved.draftRevision;
				session.diskRevision = saved.diskRevision;
				const sentText = documentationSentTextRef.current;
				if (sentText !== null)
					draftBufferRef.current.markSaved({ kind: 'text', text: sentText });
				const currentInfo = fileInfoRef.current;
				if (currentInfo) {
					const nextInfo = await fileGateway.getFileInfo(currentInfo.path);
					// An autosave queued behind this one declares this as its base
					// before React renders.
					draftBaseRef.current = fileSaveBase(nextInfo) ?? null;
					fileInfoRef.current = nextInfo;
					documentationAcknowledgedWatchRevisionsRef.current =
						retainDocumentationAcknowledgedRevision(
							documentationAcknowledgedWatchRevisionsRef.current,
							{
								mtimeMs: nextInfo.mtimeMs,
								path: nextInfo.path,
								size: nextInfo.size,
							},
						);
					ownSaveFileInfoRef.current = nextInfo;
					setFileInfo(nextInfo);
					sessionStoreRef.current?.setFile(nextInfo);
				}
				// Text typed while the save was in flight keeps the document
				// dirty; the autosave saves it next.
				const dirty = draftBufferRef.current.isDirty();
				isDirtyRef.current = dirty;
				setIsDirty(dirty);
				sessionStoreRef.current?.setDirty(dirty);
				conflictRef.current = false;
				setConflict(false);
				sessionStoreRef.current?.setConflict({ kind: 'none' });
			},
		};
	}, [fileGateway, fileViewerClient, offerChoiceOverUnrecordedDraft, projectRoot, terminalClientContext.projectId]);


	// A grant tab is never dirty, so its save has nothing to do.
	const saveNothing = useCallback(async () => true, []);
	// Closing the Document view, or its save shortcut, saves only what the user
	// changed. Before the content has loaded the draft is not the file, so there
	// is nothing to save. Otherwise every pending autosave reaches disk first;
	// what is still unsaved after that (edits carried over from Text or HEX,
	// which the editor never saw) is saved whole.
	const saveDocumentationEdits = useCallback(async (): Promise<boolean> => {
		if (!contentLoadedRef.current) return true;
		const flush = documentFlushRef.current;
		if (flush !== undefined && !(await flush()))
			throw new Error('The document could not be saved. The editor shows why.');
		if (!isDirtyRef.current) return true;
		return saveDocumentationDraft();
	}, [saveDocumentationDraft]);
	useFilePanelSaveRegistration(
		props.api.id,
		readOnly
			? saveNothing
			: mode === 'document'
				? saveDocumentationEdits
				: saveCurrentFile,
		!readOnly && mode === 'document',
		hasUnsavedEdits,
		discardDraft,
	);

	const handleSwitchToMonaco = useCallback(async () => {
		const currentInfo = fileInfoRef.current;
		if (!currentInfo) {
			throw new Error('The file is no longer available.');
		}
		if (!detectFileCapabilities(currentInfo).canUseMonaco) {
			return;
		}
		const edits = [...sparseEditsRef.current.values()].sort(
			(left, right) => left.start - right.start,
		);
		const sparseSnapshot = sparseEditsRef.current;
		monacoTransitionAbortRef.current?.abort();
		const controller = new AbortController();
		monacoTransitionAbortRef.current = controller;
		const canonicalDraft = await materializeCanonicalPerformantDraft(
			contentFileViewerClient,
			toProjectRelativePath(projectRoot, currentInfo.path),
			terminalClientContext.projectId,
			currentInfo.size,
			edits,
			controller.signal,
		);
		const originalText = canonicalDraft.originalText;
		let projectedDraft: ReturnType<typeof materializePerformantDraft> =
			canonicalDraft;
		if (controller.signal.aborted || !isMountedRef.current) {
			return;
		}
		if (sparseEditsRef.current !== sparseSnapshot) {
			projectedDraft = materializePerformantDraft(
				originalText,
				[...sparseEditsRef.current.values()].sort(
					(left, right) => left.start - right.start,
				),
			);
		}
		// The canonical decode keeps a BOM as U+FEFF; the editor's draft never
		// holds it, and saves write it back (ADR-0199).
		const original = splitByteOrderMark(originalText);
		const projected = splitByteOrderMark(projectedDraft.text);
		textByteOrderMarkRef.current = original.byteOrderMark && projected.byteOrderMark;
		const projectedText = textByteOrderMarkRef.current
			? projected.text
			: projectedDraft.text;

		if (edits.length === 0)
			draftBaseRef.current = fileSaveBase(currentInfo) ?? null;
		draftBufferRef.current.replaceText(
			textByteOrderMarkRef.current ? original.text : originalText,
			textByteOrderMarkRef.current,
		);
		draftBufferRef.current.setText(projectedText);
		setDraftText(projectedText);
		setIsDirty(projectedDraft.dirty);
		sessionStoreRef.current?.setDirty(projectedDraft.dirty);
		markContentLoaded();
		skipNextMonacoContentLoadRef.current = true;
		engineRef.current = 'monaco';
		setEngine('monaco');
		sessionStoreRef.current?.setEngine('monaco');
	}, [
		contentFileViewerClient,
		fileGateway,
		markContentLoaded,
		projectRoot,
		terminalClientContext.projectId,
	]);

	useEffect(() => {
		let isMounted = true;

		const load = async () => {
			let info: FileInfo;
			try {
				info = await fileGateway.getFileInfo(filePath);
			} catch (error) {
				if (isMounted) {
					setLoadError(error instanceof Error ? error.message : String(error));
					// A read-only tab whose grant was lost shows the load failure,
					// not what it read before (ADR-0160).
					if (readOnly) setFileInfo(null);
				}
				return;
			}
			if (!isMounted) {
				return;
			}

			setLoadError(null);
			if (!hasUnsavedEdits()) keptLocalBaseRef.current = null;
			info = presentFileInfo(info, undecodableTextRef.current);
			setFileInfo(info);
			props.api.setTitle(info.name);
			const capabilities = detectFileCapabilities(info);
			const resolvedEngine = resolveFileViewerEngine(
				info,
				capabilities,
				// An explicit choice made in this mounted panel is authoritative.
				// Settings hydration and metadata refreshes can rerun this effect
				// after the large-file chooser has closed; resolving from the
				// original "auto" parameter would otherwise reopen the chooser and
				// replace the performant viewer before it renders.
				engineRef.current === 'auto' ? preferredEngine : engineRef.current,
			);
			setEngine(resolvedEngine);
			if (!hasAppliedDefaultModeRef.current) {
				const currentSettings = await settingsClient.get<TerminalSettings>();
				if (!isMounted) {
					return;
				}
				const defaultMode = readOnlyMode(
					readOnly,
					capabilities,
					resolveFileViewerMode(
						capabilities,
						getCustomDefaultMode(
							info,
							currentSettings.fileViewer.customFileExtensions,
						) ?? capabilities.defaultMode,
					),
				);
				hasAppliedDefaultModeRef.current = true;
				// The content read may have found the file is not UTF-8 while
				// settings loaded; HEX then stands.
				setMode(
					matchesUndecodableText(info, undecodableTextRef.current)
						? 'hex'
						: defaultMode,
				);
			}
			if (previewObjectUrlRef.current) {
				URL.revokeObjectURL(previewObjectUrlRef.current);
				previewObjectUrlRef.current = null;
			}
			if (
				capabilities.previewKind === 'image' ||
				capabilities.previewKind === 'pdf'
			) {
				try {
					const byteRange = await fileGateway.readFileBytes(filePath, {
						length: info.size,
						offset: 0,
					});
					const byteArray = decodeBase64ToUint8Array(byteRange.base64);
					const objectUrl = URL.createObjectURL(
						new Blob([toArrayBuffer(byteArray)], {
							type:
								info.mimeType ??
								(capabilities.previewKind === 'pdf'
									? 'application/pdf'
									: 'application/octet-stream'),
						}),
					);
					if (isMounted) {
						previewObjectUrlRef.current = objectUrl;
						setPreviewSourceUrl(objectUrl);
					} else {
						URL.revokeObjectURL(objectUrl);
					}
				} catch (error) {
					if (isMounted) {
						setPreviewSourceUrl(null);
						if (readOnly) {
							setLoadError(error instanceof Error ? error.message : String(error));
							setFileInfo(null);
						}
					}
				}
			} else if (isMounted) {
				setPreviewSourceUrl(null);
			}

			if (
				capabilities.shouldPromptForEngineChoice &&
				resolvedEngine === 'auto' &&
				preferredEngine === 'auto'
			) {
				setShowEngineChoice(true);
				return;
			}

			setShowEngineChoice(false);

			if (isMounted) {
				void refreshDiff(filePath);
			}
		};

		void load();

		return () => {
			isMounted = false;
			if (previewObjectUrlRef.current) {
				URL.revokeObjectURL(previewObjectUrlRef.current);
				previewObjectUrlRef.current = null;
			}
		};
	}, [
		fileGateway,
		filePath,
		hasUnsavedEdits,
		loadRequest,
		preferredEngine,
		props.api,
		readOnly,
		refreshDiff,
		settingsClient,
	]);

	useEffect(() => {
		if (!fileInfo) {
			return;
		}

		if (showEngineChoice && engine === 'auto') {
			return;
		}

		let isMounted = true;
		const raiseConflict = () => {
			conflictRef.current = true;
			setConflict(true);
			sessionStoreRef.current?.setConflict({
				diskMtimeMs: fileInfo.mtimeMs ?? 0,
				kind: 'external-change',
			});
		};
		// The read was overtaken by an edit. The draft now rests on content
		// older than the file, so the user chooses, as for any external change
		// to a dirty file.
		const dropOvertakenRead = raiseConflict;

		const loadContent = async () => {
			// This panel's own save: the editor already holds what was saved,
			// and possibly newer text typed while the save was in flight.
			if (ownSaveFileInfoRef.current === fileInfo) return;
			if (engine === 'monaco' && skipNextMonacoContentLoadRef.current) {
				skipNextMonacoContentLoadRef.current = false;
				return;
			}
			// An unsaved draft is never read over: a new connection, a changed
			// folder context and a remount all run this again. If the file is
			// no longer what the draft was made against, the user chooses.
			if (hasUnsavedEdits()) {
				const base = keptLocalBaseRef.current ?? draftBaseRef.current;
				if (
					base !== null &&
					(base.mtimeMs !== fileInfo.mtimeMs || base.size !== fileInfo.size)
				)
					raiseConflict();
				return;
			}
			if (!fileInfo.isBinary) {
				// This effect also runs while the large-file chooser is still
				// pending: the file is known before the chooser is shown. Reading
				// a large file whole at that point builds gigabytes of
				// intermediate strings in the renderer for content the user has
				// not asked for.
				if (!canLoadWholeFileContent(fileInfo, engine)) {
					setDraftText('');
					return;
				}

				const draftBeforeRead = draftBufferRef.current.getRevision();
				let content: Awaited<ReturnType<typeof fileGateway.readFileText>>;
				try {
					content = await fileGateway.readFileText(fileInfo.path);
				} catch (error) {
					if (!isMounted || !isFileTextDecodeError(error)) throw error;
					// Edits made while the read was in flight win over the
					// fallback, exactly as they do over a successful read.
					if (draftBufferRef.current.getRevision() !== draftBeforeRead) {
						dropOvertakenRead();
						return;
					}
					showUndecodableTextAsHex(fileInfo);
					return;
				}
				if (!isMounted) return;
				// A draft edited while the read was in flight is newer than it.
				if (draftBufferRef.current.getRevision() !== draftBeforeRead) {
					dropOvertakenRead();
					return;
				}
				textByteOrderMarkRef.current = content.byteOrderMark;
				setDraftText(content.text);
				draftBufferRef.current.replaceText(content.text, content.byteOrderMark);
				if (modeRef.current === 'hex' && fileInfo.size <= LARGE_FILE_THRESHOLD_BYTES)
					setHexDraftBase64(draftBufferRef.current.getBase64());
				draftBaseRef.current = fileSaveBase(fileInfo) ?? null;
				markContentLoaded();
			} else {
				if (fileInfo.size <= LARGE_FILE_THRESHOLD_BYTES) {
					const draftBeforeRead = draftBufferRef.current.getRevision();
					const response = await fileGateway.readFileBytes(fileInfo.path, {
						length: fileInfo.size,
						offset: 0,
					});
					if (!isMounted) return;
					if (draftBufferRef.current.getRevision() !== draftBeforeRead) {
						dropOvertakenRead();
						return;
					}
					draftBufferRef.current.replaceBytes(response.base64);
					draftBaseRef.current = fileSaveBase(fileInfo) ?? null;
					setHexDraftBase64(response.base64);
					markContentLoaded();
				}
			}
		};

		void loadContent().catch((error: unknown) => {
			// A grant can end while its tab is open (a reconnect, or an older
			// grant evicted), and a first read can fail. Show the shared failure
			// state rather than an empty view that looks like an empty file. A
			// later reload that fails keeps the content and draft already shown.
			if (!isMounted || (!readOnly && contentLoadedRef.current)) return;
			setFileInfo(null);
			setLoadError(error instanceof Error ? error.message : String(error));
		});

		return () => {
			isMounted = false;
		};
	}, [engine, fileGateway, fileInfo, hasUnsavedEdits, markContentLoaded, readOnly, showEngineChoice, showUndecodableTextAsHex]);

	useEffect(() => {
		if (
			mode !== 'text' ||
			!fileInfo?.isBinary ||
			fileInfo.size > LARGE_FILE_THRESHOLD_BYTES ||
			hexDraftBase64 === null
		) {
			return;
		}

		const content = draftBufferRef.current.getTextContent();
		textByteOrderMarkRef.current = content.byteOrderMark;
		setDraftText(content.text);
	}, [fileInfo, hexDraftBase64, mode]);

	useEffect(() => {
		// A grant tab does not watch: the grant allows reads only.
		if (!watchedFilePath || readOnly) {
			return;
		}

		const watchedPath = watchedFilePath;
		let refreshTimeoutId: number | null = null;
		let refreshVersion = 0;
		let disposed = false;
		const runRefresh = (force = false) => {
			refreshTimeoutId = null;
			const requestVersion = ++refreshVersion;

			void (async () => {
				const nextInfo = presentFileInfo(
					await fileGateway.getFileInfo(watchedPath),
					undecodableTextRef.current,
				);
				if (
					disposed ||
					requestVersion !== refreshVersion ||
					(!force && !hasFileInfoChanged(fileInfoRef.current, nextInfo))
				) {
					return;
				}

				// A clean panel now holds what it just read, so that is its base.
				if (!isDirtyRef.current) keptLocalBaseRef.current = null;
				setFileInfo(nextInfo);
				sessionStoreRef.current?.setFile(nextInfo);

				if (
					shouldRefreshDiffAfterChange(modeRef.current, diffStatusRef.current)
				) {
					void refreshDiff(nextInfo.path, { keepPrevious: true });
				}
			})();
		};

		const scheduleRefresh = () => {
			if (refreshTimeoutId !== null) {
				return;
			}

			// Canonical observation events already coalesce host noise. The user
			// refresh interval is a polling fallback, not a throttle: applying it
			// here can defer the second atomic rename for the full assertion
			// window after the first replacement was rendered.
			refreshTimeoutId = window.setTimeout(() => runRefresh(true), 0);
		};

		void fileGateway.watchFile(watchedPath);
		const dispose = fileGateway.onFileWatchEvent(async (event) => {
			if (event.path !== watchedPath) {
				return;
			}
			if (documentationSaveInFlightRef.current) {
				deferredDocumentationWatchEventRef.current = event;
				return;
			}
			if (
				isDocumentationAcknowledgedWatchEvent(
					documentationAcknowledgedWatchRevisionsRef.current,
					event,
				)
			) {
				return;
			}
			const disposition = resolveFileWatchDisposition({
				acknowledgedRevision: acknowledgedWatchRevisionRef.current,
				event,
				isDirty: isDirtyRef.current,
			});
			if (disposition === 'acknowledged-write') {
				acknowledgedWatchRevisionRef.current = null;
				return;
			}

			if (disposition === 'external-conflict') {
				conflictRef.current = true;
				setConflict(true);
				sessionStoreRef.current?.setConflict({
					diskMtimeMs: event.mtimeMs ?? 0,
					kind: 'external-change',
				});
				return;
			}

			scheduleRefresh();
		});

		return () => {
			disposed = true;
			refreshVersion += 1;
			if (refreshTimeoutId !== null) {
				window.clearTimeout(refreshTimeoutId);
			}
			dispose();
			void fileGateway.unwatchFile(watchedPath);
		};
	}, [fileGateway, watchedFilePath, readOnly, refreshDiff]);

	useEffect(() => {
		if ((mode !== 'diff' && mode !== 'tasks') || !watchedFilePath) {
			return;
		}

		void refreshDiff(watchedFilePath, { keepPrevious: true });
	}, [mode, refreshDiff, watchedFilePath]);

	useEffect(() => {
		const panelApi = panelApiRef.current;
		const containerApi = containerApiRef.current;
		panelApi.updateParameters({
			...baseParamsRef.current,
			fileInfo: fileInfo ?? undefined,
			isDirty,
			isFocused: containerApi.activePanel?.id === panelApi.id,
			onSave: readOnly ? undefined : saveCurrentFile,
			preferredEngine: engine,
		});
	}, [engine, fileInfo, isDirty, readOnly, saveCurrentFile]);

	const handleModeChange = useCallback(async (nextMode: FileViewerMode) => {
		// The Document view autosaves. Its pending edits reach disk before
		// another view shows the file, and a failed save keeps the panel on
		// Document, where the editor reports why.
		if (
			modeRef.current === 'document' &&
			nextMode !== 'document' &&
			!(await leaveDocumentView(
				() => documentFlushRef.current?.() ?? Promise.resolve(true),
			))
		)
			return;
		const nextInfo = fileInfoRef.current;
		hasAppliedDefaultModeRef.current = true;
		if (
			nextMode === 'hex' &&
			nextInfo &&
			nextInfo.size <= LARGE_FILE_THRESHOLD_BYTES
		) {
			setHexDraftBase64(draftBufferRef.current.getBase64());
		}
		if (
			(nextMode === 'text' || nextMode === 'document') &&
			nextInfo &&
			nextInfo.size <= LARGE_FILE_THRESHOLD_BYTES
		) {
			const content = draftBufferRef.current.getTextContent();
			textByteOrderMarkRef.current = content.byteOrderMark;
			setDraftText(content.text);
		}
		setMode(nextMode);
		sessionStoreRef.current?.setMode(nextMode);
	}, []);
	const handleModeChangeRef = useRef(handleModeChange);
	handleModeChangeRef.current = handleModeChange;
	const handleDocumentationChange = useCallback((text: string) => {
		setDraftText(text);
		draftBufferRef.current.setText(text);
		const dirty = draftBufferRef.current.isDirty();
		isDirtyRef.current = dirty;
		setIsDirty(dirty);
		sessionStoreRef.current?.setDirty(dirty);
	}, []);
	useEffect(() => {
		if (mode !== 'document' || isDirty || !isDocumentPath(filePath)) return;
		props.api.setTitle(documentDisplayTitle(draftText, filePath));
	}, [draftText, filePath, isDirty, mode, props.api]);

	// An HTML file is previewed as a page, which needs the sandbox proxy. Only
	// such a file asks whether this host can run one.
	const isPage =
		fileInfo != null &&
		(fileInfo.viewerCapabilities?.previewKind ?? detectPreviewKind(fileInfo)) ===
			'html';
	const [pagePreview, setPagePreview] = useState<boolean | undefined>(undefined);
	useEffect(() => {
		if (!isPage) return;
		let cancelled = false;
		void appViewAvailable().then((value) => {
			if (!cancelled) setPagePreview(value);
		});
		return () => {
			cancelled = true;
		};
	}, [isPage]);
	const pagePath = isPage && fileInfo != null ? fileInfo.path : null;
	const htmlResources = useMemo((): HtmlPreviewResources | undefined => {
		if (pagePath === null) return undefined;
		let relativePath: string;
		try {
			relativePath = toProjectRelativePath(projectRoot, pagePath);
		} catch {
			return undefined;
		}
		const slash = relativePath.lastIndexOf('/');
		const root = projectRoot.replace(/[\\/]+$/u, '');
		return {
			baseDirectory: slash === -1 ? '' : relativePath.slice(0, slash),
			// The gateway turns the path back into a project-relative one, and the
			// server authorizes it at the read.
			read: (resourcePath, maxBytes) =>
				fileGateway.readFileBytes(`${root}/${resourcePath}`, {
					offset: 0,
					length: maxBytes,
				}),
		};
	}, [fileGateway, pagePath, projectRoot]);

	if (!fileInfo && loadError) {
		return (
			<div className="file-panel file-panel--load-error">
				<Page label="File" panes>
					<Banner
						role="alert"
						title="Unable to load file"
						detail={loadError}
						action={{
							label: 'Retry',
							onPress: () => {
								setLoadError(null);
								setLoadRequest((request) => request + 1);
							},
						}}
					/>
				</Page>
			</div>
		);
	}

	if (!fileInfo) {
		return (
			<div className="file-panel file-panel--loading">
				<Page label="File" panes>
					<Placeholder rows={6} waitingFor="Loading file" />
				</Page>
			</div>
		);
	}

	const capabilities = detectFileCapabilities(fileInfo, { pagePreview });
	const pagePreviewUnavailable = isPage && pagePreview === false;
	const { canDiff, unavailableReason: diffUnavailableReason } =
		diffAvailability({
			...(gitRepoInfo === null
				? {}
				: {
						repoCanDiff: gitRepoInfo.canDiff,
						gitAvailable: gitRepoInfo.gitAvailable,
					}),
			...(diff === null ? {} : { isTracked: diff.isTracked }),
			status: diffStatus,
		});
	const effectiveMode = readOnlyMode(
		readOnly,
		capabilities,
		mode === 'diff' && !canDiff
			? capabilities.fallbackMode
			: resolveFileViewerMode(capabilities, mode),
	);
	const offeredModes = (modes: readonly FileViewerMode[]): FileViewerMode[] =>
		readOnly ? modes.filter(isReadOnlyMode) : [...modes];
	const isMdxPreview =
		rootServices.mdxPreview &&
		effectiveMode === 'preview' &&
		/\.mdx$/iu.test(fileInfo.name);

	return (
		<div
			className="file-panel"
			data-dirty={isDirty ? 'true' : 'false'}
			data-engine={engine}
			style={
				{
					'--tab-color':
						props.params.color ?? props.params.projectColor ?? '#717b85',
				} as CSSProperties
			}
		>
			<Page
				label={fileInfo.name}
				panes
				header={
					<>
			{conflict ? (
				<FileConflictBanner
					onKeepLocal={async () => {
						// Keep local edits rebases the draft onto the disk as it is now, so
						// the next save writes it unless the file changes again. Without
						// that disk state the conflict stays, rather than looping.
						const current = await fileGateway
							.getFileInfo(fileInfo.path)
							.catch(() => undefined);
						if (current === undefined) return;
						keptLocalBaseRef.current = fileSaveBase(current) ?? null;
						// The panel now knows the disk as it is, so a later run of
						// the content load does not ask about it again.
						const shown = presentFileInfo(current, undecodableTextRef.current);
						// The editor keeps what it shows: nothing is read back.
						ownSaveFileInfoRef.current = shown;
						fileInfoRef.current = shown;
						setFileInfo(shown);
						const documentSession = await documentConflictSession();
						if (documentSession !== undefined) {
							// A session the server ended holds no draft: nothing to keep.
							const kept = await fileViewerClient
								.keepLocalSession(documentSession.sessionId)
								.then(mutationState, (error: unknown) => {
									if (!isFileSessionGone(error)) throw error;
									documentationSessionRef.current = undefined;
									return ENDED_SESSION_STATE;
								});
							if (kept.ok) {
								documentSession.diskRevision = kept.diskRevision;
								documentSession.draftRevision = kept.draftRevision;
							}
							documentResolveConflictRef.current?.('keep-local', kept.ok);
						} else {
							// No server session holds a draft to keep.
							documentResolveConflictRef.current?.('keep-local', true);
						}
						conflictRef.current = false;
						setConflict(false);
						sessionStore?.setConflict({ kind: 'none' });
					}}
					onReload={async () => {
						keptLocalBaseRef.current = null;
						const documentSession = await documentConflictSession();
						if (documentSession !== undefined) {
							// A session the server ended holds no draft: nothing to drop.
							const reloaded = await fileViewerClient
								.reloadSession(documentSession.sessionId)
								.then(mutationState, (error: unknown) => {
									if (!isFileSessionGone(error)) throw error;
									documentationSessionRef.current = undefined;
									return ENDED_SESSION_STATE;
								});
							if (reloaded.ok) {
								documentSession.diskRevision = reloaded.diskRevision;
								documentSession.draftRevision = reloaded.draftRevision;
							}
							documentResolveConflictRef.current?.('reload', reloaded.ok);
						} else {
							// No server session holds a draft to drop.
							documentResolveConflictRef.current?.('reload', true);
						}
						const nextInfo = await fileGateway.getFileInfo(fileInfo.path);
						sparseEditsRef.current = new Map();
						sparseLineDeltasRef.current = new Map();
						sparseOriginalBytesRef.current = new Map();
						setSparseEdits(new Map());
						setSparseLineDeltas(new Map());
						const shownInfo = presentFileInfo(
							nextInfo,
							undecodableTextRef.current,
						);
						if (
							shownInfo.isBinary ||
							!canLoadWholeFileContent(shownInfo, engineRef.current)
						) {
							// The content load reads what it can of the file, once
							// the draft it would not read over is discarded.
							draftBufferRef.current.markSaved(
								draftBufferRef.current.getPayload(),
							);
							setFileInfo(shownInfo);
						} else {
							try {
								const content = await fileGateway.readFileText(nextInfo.path);
								textByteOrderMarkRef.current = content.byteOrderMark;
								setDraftText(content.text);
								// The discarded draft must not read as unsaved.
								draftBufferRef.current.replaceText(content.text, content.byteOrderMark);
								if (modeRef.current === 'hex' && shownInfo.size <= LARGE_FILE_THRESHOLD_BYTES)
									setHexDraftBase64(draftBufferRef.current.getBase64());
								draftBaseRef.current = fileSaveBase(shownInfo) ?? null;
								// Already read: the content load need not read it again.
								ownSaveFileInfoRef.current = shownInfo;
								markContentLoaded();
								setFileInfo(shownInfo);
							} catch (error) {
								if (!isFileTextDecodeError(error)) throw error;
								// Discarded, so HEX reads the bytes over it.
								draftBufferRef.current.markSaved(
									draftBufferRef.current.getPayload(),
								);
								showUndecodableTextAsHex(nextInfo);
							}
						}
						isDirtyRef.current = false;
						setIsDirty(false);
						setDocumentEditorGeneration((generation) => generation + 1);
						conflictRef.current = false;
						setConflict(false);
						sessionStore?.setDirty(false);
						sessionStore?.setConflict({ kind: 'none' });
					}}
				/>
			) : null}

			{readOnly ? (
				<Banner
					title="Read-only"
					detail={
						<span className="file-panel__grant-path" title={fileInfo.path}>
							<bdi>{fileInfo.path}</bdi>
						</span>
					}
					data={{ 'data-file-panel-grant': 'read-only' }}
				/>
			) : null}

			<div className="file-panel__toolbar">
				<div className="file-panel__toolbar-row">
				<FileModeSwitcher
					activeMode={effectiveMode}
					modes={offeredModes(
						pagePreviewUnavailable
							? [...capabilities.primaryModes, 'preview']
							: capabilities.primaryModes,
					)}
					moreModes={offeredModes(capabilities.secondaryModes)}
					disabledReasons={{
						...(diffUnavailableReason === undefined
							? {}
							: { diff: diffUnavailableReason }),
						...(pagePreviewUnavailable
							? { preview: HTML_PREVIEW_UNAVAILABLE_REASON }
							: {}),
					}}
					onChangeMode={(nextMode) => {
						void handleModeChange(nextMode);
					}}
				/>
				{mode === 'diff' && diffUnavailableReason !== undefined ? (
					<span className="file-panel__notice" role="status">
						{diffUnavailableReason}
					</span>
				) : null}
				{effectiveMode === 'hex' && !isHexValid ? (
					<span className="file-panel__notice file-panel__notice--danger" role="status">
						Invalid HEX
					</span>
				) : null}
				</div>
				{capabilities.shouldPromptForEngineChoice && showEngineChoice ? (
					<FileLargeFileChooser
						fileName={fileInfo.name}
						fileSize={fileInfo.size}
						onChoose={(choice) => {
							engineRef.current = choice;
							setEngine(choice);
							setShowEngineChoice(false);
							sessionStore?.setEngine(choice);
						}}
					/>
				) : null}
			</div>
					</>
				}
			>
			<div className="file-panel__body">
				{effectiveMode === 'document' ? renderDocumentationSurface(
					fileInfo,
					contentLoaded,
					documentEditorGeneration,
					draftText,
					handleDocumentationChange,
					documentationAutosaveSession,
					projectRoot,
					terminalClientContext,
					rootServices.mdxPreview,
					fileGateway,
					documentFlushRef,
					documentResolveConflictRef,
				) : null}
				{isMdxPreview ? (
					<LiveMdxPreview
						path={toProjectRelativePath(projectRoot, fileInfo.path)}
						projectId={terminalClientContext.projectId}
						serverId={terminalClientContext.serverId}
						runtimeClient={terminalClientContext.mdxRuntimeClient}
					/>
				) : effectiveMode === 'preview' ? (
					<PreviewViewer
						file={fileInfo}
						htmlResources={htmlResources}
						previewSourceUrl={previewSourceUrl}
						projectRoot={projectRoot}
						readOnly={readOnly}
						text={draftText}
					/>
				) : null}
				{effectiveMode === 'tasks' ? (
					<TasksViewer text={draftText} diff={diff} />
				) : null}
				{engine === 'performant' &&
				fileInfo.size > LARGE_FILE_THRESHOLD_BYTES ? (
					<div className="file-panel__viewer" hidden={effectiveMode !== 'text'}>
						<PerformantTextViewer
							key={`${fileInfo.path}:${fileInfo.size}:${fileInfo.mtimeMs ?? 'unknown'}`}
							canSwitchToMonaco={capabilities.canUseMonaco}
							fileViewerClient={contentFileViewerClient}
							filePath={fileInfo.path}
							projectId={terminalClientContext.projectId}
							projectRoot={projectRoot}
							readOnly={readOnly}
							onSparseEditChange={handleSparseEditChange}
							onSwitchToMonaco={handleSwitchToMonaco}
							sparseEdits={orderedSparseEntries}
							sparseLineDeltas={sparseLineDeltas}
						/>
					</div>
				) : effectiveMode === 'text' ? (
					!fileInfo.isDirectory ? (
						<TextViewer
							engine={engine}
							filePath={fileInfo.path}
							language={fileInfo.extension.replace(/^\./, '')}
							languageIntelligence={languageIntelligence}
							readOnly={readOnly}
							text={draftText}
							onCurrentTextGetterChange={handleCurrentTextGetterChange}
							onChangeText={(text) => {
								setDraftText(text);
								draftBufferRef.current.setText(text);
								const dirty = draftBufferRef.current.isDirty();
								setIsDirty(dirty);
								sessionStore?.setDirty(dirty);
							}}
						/>
					) : (
						<div className="file-preview-unsupported">
							<EmptyState text="Text view is not available for this binary file. Use HEX instead." />
						</div>
					)
				) : null}
				{effectiveMode === 'hex' ? (
					<HexViewer
						draftBase64={
							fileInfo.size <= LARGE_FILE_THRESHOLD_BYTES
								? hexDraftBase64
								: null
						}
						filePath={fileInfo.path}
						fileSize={fileInfo.size}
						sparseEdits={
							fileInfo.size > LARGE_FILE_THRESHOLD_BYTES
								? orderedSparseEdits
								: undefined
						}
						onValidationChange={handleHexValidationChange}
						readOnly={readOnly}
						readFileBytes={async (offset, length) =>
							(
								await fileGateway.readFileBytes(fileInfo.path, {
									offset,
									length,
								})
							).base64
						}
						onChangeByte={(offset, value, originalValue) => {
							if (fileInfo.size > LARGE_FILE_THRESHOLD_BYTES) {
								handleSparseByteChange(offset, value, originalValue);
							} else {
								draftBufferRef.current.setByte(offset, value);
								const dirty = draftBufferRef.current.isDirty();
								setIsDirty(dirty);
								sessionStore?.setDirty(dirty);
							}
						}}
					/>
				) : null}
				{effectiveMode === 'diff' ? (
					<DiffViewer
						diff={diff}
						error={diffError}
						filePath={fileInfo.path}
						isLoading={diffStatus === 'loading'}
						layout={settings.fileViewer.diffLayout}
						onRetry={() => void refreshDiff(fileInfo.path)}
						onChangeLayout={(diffLayout) => {
							const nextSettings = {
								...settings,
								fileViewer: {
									...settings.fileViewer,
									diffLayout,
								},
							};
							setSettings(nextSettings);
							void settingsClient.update(
								nextSettings as unknown as import('@terminay/protocol').JsonValue,
							);
						}}
					/>
				) : null}
			</div>
			</Page>
		</div>
	);
}

/** The views a grant tab may show: none of them writes or needs Git. */
const READ_ONLY_MODES: readonly FileViewerMode[] = ['preview', 'text', 'hex'];

function isReadOnlyMode(mode: FileViewerMode): boolean {
	return READ_ONLY_MODES.includes(mode);
}

/** A grant tab falls back to Preview, or the file's own fallback view, from
 * any view that would edit or diff it. */
function readOnlyMode(
	readOnly: boolean,
	capabilities: { readonly fallbackMode: FileViewerMode; readonly primaryModes: readonly FileViewerMode[]; readonly secondaryModes: readonly FileViewerMode[] },
	mode: FileViewerMode,
): FileViewerMode {
	if (!readOnly || isReadOnlyMode(mode)) return mode;
	const offered = [...capabilities.primaryModes, ...capabilities.secondaryModes];
	if (offered.includes('preview')) return 'preview';
	return isReadOnlyMode(capabilities.fallbackMode) ? capabilities.fallbackMode : 'hex';
}

function renderDocumentationSurface(
	fileInfo: FileInfo,
	contentLoaded: boolean,
	editorGeneration: number,
	draftText: string,
	onChange: (value: string) => void,
	autosaveSession: DocumentationAutosaveSession,
	projectRoot: string,
	terminalClientContext: TerminalPanelClientContextValue,
	mdxRuntimeAllowed: boolean,
	fileGateway: FileViewerGateway,
	flushRef: MutableRefObject<(() => Promise<boolean>) | undefined>,
	resolveConflictRef: MutableRefObject<
		((kind: 'reload' | 'keep-local', resolved: boolean) => void) | undefined
	>,
) {
	const reason = documentationDocumentReason({
		path: fileInfo.name,
		size: fileInfo.size,
		isBinary: fileInfo.isBinary,
		authorityAvailable: terminalClientContext.fileViewerClient !== undefined,
	});
	if (reason !== 'ready') {
		return (
			<div className="file-preview-unsupported" role="alert">
				<EmptyState text={documentationUnsupportedMessage(reason)} />
			</div>
		);
	}
	// Nothing is editable until the document has been read: typing into an
	// empty surface would be typing over a file that was never shown.
	if (!contentLoaded) return <Placeholder rows={6} waitingFor="Loading file" />;
	return (
		<DocumentationEditor
			key={`${fileInfo.path}:${editorGeneration}`}
			markdown={draftText}
			onChange={onChange}
			autosaveSession={autosaveSession}
			path={toProjectRelativePath(projectRoot, fileInfo.path)}
			projectId={terminalClientContext.projectId}
			serverId={terminalClientContext.serverId}
			// A linked folder's file is edited, but its MDX components are not
			// run: the runtime still reads from the project root.
			runtimeClient={mdxRuntimeAllowed ? terminalClientContext.mdxRuntimeClient : undefined}
			flushRef={flushRef}
			resolveConflictRef={resolveConflictRef}
			loadImage={async (src) => {
				const path = resolveDocumentationImagePath(
					src,
					toProjectRelativePath(projectRoot, fileInfo.path),
				);
				if (path === undefined) return undefined;
				const info = await fileGateway.getFileInfo(path);
				const bytes = await fileGateway.readFileBytes(path, { offset: 0, length: info.size });
				return new Blob([toArrayBuffer(decodeBase64ToUint8Array(bytes.base64))], {
					type: documentationImageType(path, info.mimeType),
				});
			}}
		/>
	);
}


/** A conflict action on a session the server ended (ADR-0205) succeeds: it
 * has no server draft to keep or drop. The panel has already forgotten that
 * session, so these revisions are recorded nowhere; the next save opens a
 * fresh session at its own revisions, and Reload still drops the autosave's
 * pending text. */
const ENDED_SESSION_STATE = { ok: true, diskRevision: 0, draftRevision: 0 } as const;
const REOPENED_SESSION_HAS_DRAFT =
	'This document has unsaved changes from another window. Reload it before saving here.';

/**
 * Open the file session a Documentation panel saves through. A session that
 * already holds an unsaved draft belongs to another window's edits, and this
 * panel never edits over them (ADR-0205).
 */
async function openDocumentationSession(
	client: Pick<FileViewerClient, 'openFile'>,
	relativePath: string,
	projectId: string | undefined,
): Promise<{ sessionId: string; diskRevision: number; draftRevision: number }> {
	const opened = await client.openFile(relativePath, projectId);
	if (opened.metadata.dirty) throw new Error(REOPENED_SESSION_HAS_DRAFT);
	return { sessionId: opened.sessionId, diskRevision: opened.metadata.diskRevision, draftRevision: opened.metadata.draftRevision };
}

function mutationState(value: unknown): { readonly ok: true; readonly diskRevision: number; readonly draftRevision: number } | { readonly ok: false; readonly message: string; readonly changedOnDisk: boolean; readonly staleRevision: boolean } {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('The file session returned an invalid save result.');
	const result = value as Record<string, unknown>;
	if (result.ok === false) {
		const error = (typeof result.error === 'object' && result.error !== null ? result.error : {}) as { code?: unknown; message?: unknown; details?: { reason?: unknown } };
		return {
			ok: false,
			message: typeof error.message === 'string' ? error.message : 'The document save was rejected.',
			// A refused precondition is the disk moving under the draft, unless the
			// server could not check the disk at all.
			changedOnDisk: error.code === 'save_precondition' && error.details?.reason !== 'disk_unchecked',
			// Another writer moved the session past the revision this panel sent.
			staleRevision: error.code === 'revision_conflict',
		};
	}
	const state = result.value;
	if (result.ok !== true || typeof state !== 'object' || state === null || !Number.isSafeInteger((state as Record<string, unknown>).diskRevision) || !Number.isSafeInteger((state as Record<string, unknown>).draftRevision)) throw new Error('The file session returned an invalid revision.');
	return { ok: true, diskRevision: (state as Record<string, number>).diskRevision, draftRevision: (state as Record<string, number>).draftRevision };
}

/** The disk state a full save declares as its draft's base. */
function fileSaveBase(info: FileInfo): FileSaveBase | undefined {
	return info.mtimeMs === null
		? undefined
		: { mtimeMs: info.mtimeMs, size: info.size };
}
