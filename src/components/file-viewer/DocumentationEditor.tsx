import { Banner, Button } from '@terminay/design-system';
import { MDXEditor, type MDXEditorMethods } from '@mdxeditor/editor';
import type { MdxRuntimeClient } from '@terminay/client-core';
import {
	Component,
	type ErrorInfo,
	type MutableRefObject,
	type KeyboardEvent as ReactKeyboardEvent,
	type PointerEvent as ReactPointerEvent,
	type ReactNode,
	type SyntheticEvent as ReactSyntheticEvent,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { openExternalUrl, savePreviewDownload } from '../../host/nativeActions';
import { fetchPreviewDownload } from '../mdx-preview/previewDownload';
import { MdxPreview } from '../mdx-preview/MdxPreview';
import {
	DocumentationAutosaveController,
	type DocumentationAutosaveSession,
} from './DocumentationAutosaveController';
import {
	createDocumentationEditorChanges,
	type GestureTarget,
	isEditingKey,
	isEditingPointerTarget,
	isInEditingRegion,
} from './documentationEditorChanges';
import {
	createDocumentationEditorPlugins,
	documentationLexicalTheme,
	type SameDocument,
} from './documentationEditorPlugins';
import { prepareMarkdownForMdx } from './documentationMarkdownCompat';
import '@fontsource/open-sans/latin-400.css';
import '@fontsource/open-sans/latin-600.css';
import '@fontsource/open-sans/latin-700.css';
import '@mdxeditor/editor/style.css';

type DocumentationEditorProps = Readonly<{
	markdown: string;
	onChange: (value: string) => void;
	/** The panel's file session, which owns the revisions autosave writes at. */
	autosaveSession: DocumentationAutosaveSession;
	path: string;
	projectId: string;
	serverId: string;
	runtimeClient?: MdxRuntimeClient;
	/** Reads an image the document references, or undefined to leave its src as is. */
	loadImage?: (src: string) => Promise<Blob | undefined>;
	/** Receives this editor's autosave flush while it is mounted. */
	flushRef?: MutableRefObject<(() => Promise<boolean>) | undefined>;
	/** Receives how the panel's conflict banner resolves this editor's autosave
	 * conflict while it is mounted. */
	resolveConflictRef?: MutableRefObject<
		((kind: 'reload' | 'keep-local', resolved: boolean) => void) | undefined
	>;
}>;

export function DocumentationEditor(props: DocumentationEditorProps) {
	return (
		<DocumentationEditorBoundary>
			<DocumentationEditorSurface {...props} />
		</DocumentationEditorBoundary>
	);
}

class DocumentationEditorBoundary extends Component<
	Readonly<{ children: ReactNode }>,
	Readonly<{ failed: boolean }>
> {
	state = { failed: false };

	static getDerivedStateFromError(): Readonly<{ failed: boolean }> {
		return { failed: true };
	}

	componentDidCatch(error: Error, info: ErrorInfo): void {
		console.error('Documentation editor failed', error, info.componentStack);
	}

	render(): ReactNode {
		if (!this.state.failed) return this.props.children;
		return (
			<section className="documentation-editor__failure">
				<Banner
					role="alert"
					title="Documentation editor unavailable"
					detail="Your draft is still retained. Retry the editor to continue."
					action={{
						label: 'Retry editor',
						onPress: () => this.setState({ failed: false }),
					}}
				/>
			</section>
		);
	}
}

function DocumentationEditorSurface({
	markdown,
	onChange,
	autosaveSession,
	path,
	projectId,
	serverId,
	runtimeClient,
	loadImage,
	flushRef,
	resolveConflictRef,
}: DocumentationEditorProps) {
	const [state, setState] = useState<
		'idle' | 'dirty' | 'saving' | 'saved' | 'conflict' | 'failed'
	>('idle');
	const [message, setMessage] = useState<string | undefined>(undefined);
	const [compiled, setCompiled] = useState<
		{ runtimeId: string; code: Uint8Array } | undefined
	>(undefined);
	const [previewHeight, setPreviewHeight] = useState<number | undefined>(
		undefined,
	);
	const [previewGeneration, setPreviewGeneration] = useState(0);
	const [downloadInFlight, setDownloadInFlight] = useState(false);
	const sameDocumentRef = useRef<SameDocument>(() => false);
	const [changes] = useState(() =>
		createDocumentationEditorChanges(markdown, (left, right) =>
			sameDocumentRef.current(left, right),
		),
	);
	const rootRef = useRef<HTMLDivElement>(null);
	const editorRef = useRef<MDXEditorMethods>(null);
	const autosaveRef = useRef<DocumentationAutosaveController | undefined>(
		undefined,
	);
	const runtimeRef = useRef<string | undefined>(undefined);
	const downloadAbortRef = useRef<AbortController | undefined>(undefined);
	const resourceUrlsRef = useRef<string[]>([]);
	const loadImageRef = useRef(loadImage);
	loadImageRef.current = loadImage;
	const imageUrlsRef = useRef(new Map<string, Promise<string>>());
	const [plugins] = useState(() =>
		createDocumentationEditorPlugins(
			(src) => {
				let url = imageUrlsRef.current.get(src);
				if (url === undefined) {
					url = (async () => {
						const blob = await loadImageRef
							.current?.(src)
							.catch(() => undefined);
						return blob === undefined ? src : URL.createObjectURL(blob);
					})();
					imageUrlsRef.current.set(src, url);
				}
				return url;
			},
			(sameDocument) => {
				sameDocumentRef.current = sameDocument;
			},
		),
	);
	// A reconnect hands the panel a new session while this editor, and what it
	// still has to save, stays.
	const autosaveSessionRef = useRef(autosaveSession);
	autosaveSessionRef.current = autosaveSession;
	if (autosaveRef.current === undefined)
		autosaveRef.current = new DocumentationAutosaveController(
			{
				edit: (text) => autosaveSessionRef.current.edit(text),
				save: () => autosaveSessionRef.current.save(),
			},
			(next, error) => {
				setState(next);
				if (error !== undefined)
					setMessage(error instanceof Error ? error.message : String(error));
				else if (next === 'saved' || next === 'idle') setMessage(undefined);
			},
		);
	const handleChange = useCallback(
		(next: string) => {
			// Opening a document is not editing it. The editor reports the
			// normalized form of what it just parsed — soft line breaks collapsed
			// to the spaces they stand for, and whatever else its serializer spells
			// differently — and keeps respelling it on its own afterwards, linking
			// URLs and writing code blocks back. Taking any of that as an edit
			// would mark a file dirty and rewrite it on disk for having been read,
			// so nothing is saved until the user makes an editing gesture. A change
			// of views can respell the document the same way; that is not saved
			// either, and every edit is, however soon after a change of views it
			// is made.
			const edit = changes.reported(next);
			if (edit === undefined) return;
			onChange(edit);
			autosaveRef.current?.changed(edit, false);
		},
		[changes, onChange],
	);
	const flush = useCallback(() => {
		void autosaveRef.current?.flush();
	}, []);
	// Editing gestures are read in the capture phase, before the editor acts on
	// them. React delivers these through portals, and MDXEditor renders its
	// menus and dialogs into a container on document.body, outside this root.
	const onEditingKey = useCallback(
		(event: ReactKeyboardEvent) => {
			if (isEditingKey(event, gestureTarget(event.target))) changes.edited();
		},
		[changes],
	);
	const onEditingPointer = useCallback(
		(event: ReactPointerEvent) => {
			if (isEditingPointerTarget(gestureTarget(event.target)))
				changes.edited();
		},
		[changes],
	);
	const onEditingInput = useCallback(
		(event: ReactSyntheticEvent) => {
			if (isInEditingRegion(gestureTarget(event.target))) changes.edited();
		},
		[changes],
	);
	useEffect(() => {
		// React's onBeforeInput is not the native event; text changed without
		// a key (spell-check, the context menu's Delete, dictation) is only seen
		// natively. It happens in the editor surfaces under this root.
		const root = rootRef.current;
		if (!root) return;
		const listener = (event: Event) => {
			if (isInEditingRegion(gestureTarget(event.target))) changes.edited();
		};
		root.addEventListener('beforeinput', listener, { capture: true });
		return () =>
			root.removeEventListener('beforeinput', listener, { capture: true });
	}, [changes]);
	useEffect(() => {
		if (markdown === changes.current()) return;
		changes.loaded(markdown);
		editorRef.current?.setMarkdown(prepareMarkdownForMdx(markdown));
	}, [changes, markdown]);
	useEffect(() => {
		if (flushRef === undefined) return;
		const flushAutosave = () =>
			autosaveRef.current?.flush() ?? Promise.resolve(true);
		flushRef.current = flushAutosave;
		return () => {
			if (flushRef.current === flushAutosave) flushRef.current = undefined;
		};
	}, [flushRef]);
	useEffect(() => {
		if (resolveConflictRef === undefined) return;
		const resolve = (kind: 'reload' | 'keep-local', resolved: boolean) =>
			autosaveRef.current?.resolveConflict(kind, resolved);
		resolveConflictRef.current = resolve;
		return () => {
			if (resolveConflictRef.current === resolve)
				resolveConflictRef.current = undefined;
		};
	}, [resolveConflictRef]);
	useEffect(
		() => () => {
			autosaveRef.current?.dispose();
		},
		[],
	);
	useEffect(
		() => () => {
			downloadAbortRef.current?.abort();
		},
		[],
	);
	useEffect(() => {
		const root = rootRef.current;
		if (!root) return;
		// Dockview detaches an inactive tab's DOM, which drops every scroll
		// offset inside it; put them back when the tab is shown again.
		const offsets = new Map<Element, number>();
		let hidden = false;
		const onScroll = (event: Event) => {
			if (!hidden && event.target instanceof Element)
				offsets.set(event.target, event.target.scrollTop);
		};
		const observer = new ResizeObserver(() => {
			const visible = root.isConnected && root.clientHeight > 0;
			if (visible && hidden)
				for (const [element, scrollTop] of offsets) {
					if (element.isConnected) element.scrollTop = scrollTop;
					else offsets.delete(element);
				}
			hidden = !visible;
		});
		root.addEventListener('scroll', onScroll, { capture: true, passive: true });
		observer.observe(root);
		return () => {
			root.removeEventListener('scroll', onScroll, { capture: true });
			observer.disconnect();
		};
	}, []);
	useEffect(() => {
		const urls = imageUrlsRef.current;
		return () => {
			for (const [src, url] of urls)
				void url.then((value) => {
					if (value !== src) URL.revokeObjectURL(value);
				});
			urls.clear();
		};
	}, []);
	useEffect(() => {
		const listener = (event: Event) => {
			if (
				(event as CustomEvent<{ projectId?: unknown }>).detail?.projectId ===
				projectId
			)
				setPreviewGeneration((value) => value + 1);
		};
		window.addEventListener('terminay-documentation-change', listener);
		return () =>
			window.removeEventListener('terminay-documentation-change', listener);
	}, [projectId]);
	useEffect(() => {
		if (
			!runtimeClient ||
			!/\.mdx$/iu.test(path) ||
			state === 'saving' ||
			state === 'dirty'
		)
			return;
		let cancelled = false;
		void within(
			runtimeClient.compile(projectId, path),
			15_000,
			'MDX compilation',
		)
			.then(async (result) => {
				if (cancelled) {
					await runtimeClient.dispose(projectId, result.runtimeId);
					return;
				}
				const objectUrls: string[] = [];
				let source = new TextDecoder().decode(result.code);
				for (const resource of result.resources) {
					const bytes = await readResource(
						runtimeClient,
						projectId,
						result.runtimeId,
						resource.resourceId,
						resource.totalLength,
					);
					const copy = bytes.buffer.slice(
						bytes.byteOffset,
						bytes.byteOffset + bytes.byteLength,
					) as ArrayBuffer;
					const url = URL.createObjectURL(
						new Blob([copy], { type: resource.mimeType }),
					);
					objectUrls.push(url);
					source = source.replaceAll(
						`__terminay_resource_${resource.resourceId}__`,
						url,
					);
				}
				if (cancelled) {
					objectUrls.forEach((url) => {
						URL.revokeObjectURL(url);
					});
					await runtimeClient.dispose(projectId, result.runtimeId);
					return;
				}
				resourceUrlsRef.current.forEach((url) => {
					URL.revokeObjectURL(url);
				});
				resourceUrlsRef.current = objectUrls;
				runtimeRef.current = result.runtimeId;
				setCompiled({
					runtimeId: result.runtimeId,
					code: new TextEncoder().encode(source),
				});
			})
			.catch((error: unknown) => {
				if (!cancelled)
					setMessage(
						`Preview unavailable: ${error instanceof Error ? error.message : String(error)}`,
					);
			});
		return () => {
			cancelled = true;
			resourceUrlsRef.current.forEach((url) => {
				URL.revokeObjectURL(url);
			});
			resourceUrlsRef.current = [];
			if (runtimeRef.current) {
				void runtimeClient.dispose(projectId, runtimeRef.current);
				runtimeRef.current = undefined;
			}
		};
	}, [path, previewGeneration, projectId, runtimeClient, state]);
	const startDownload = useCallback((url: string, filename?: string) => {
		downloadAbortRef.current?.abort();
		const controller = new AbortController();
		downloadAbortRef.current = controller;
		setDownloadInFlight(true);
		setMessage('Preview download in progress…');
		void downloadPreview(url, filename, controller.signal)
			.catch((error: unknown) => {
				if (!controller.signal.aborted)
					setMessage(
						`Preview download failed: ${error instanceof Error ? error.message : String(error)}`,
					);
			})
			.finally(() => {
				if (downloadAbortRef.current === controller) {
					downloadAbortRef.current = undefined;
					setDownloadInFlight(false);
				}
			});
	}, []);
	const preview = useMemo(
		() =>
			compiled && (
				<MdxPreview
					runtimeId={compiled.runtimeId}
					bundle={compiled.code}
					storageKey={`${serverId}:${projectId}`}
					onExternalUrl={(url) => {
						void openExternalUrl(url);
					}}
					onMessage={(event) => {
						if (event.kind === 'diagnostic')
							setMessage(`Preview: ${event.message}`);
						if (event.kind === 'resize') setPreviewHeight(event.height);
						if (event.kind === 'open-document')
							window.dispatchEvent(
								new CustomEvent('terminay-documentation-open', {
									detail: { path: event.path },
								}),
							);
						if (event.kind === 'download')
							startDownload(event.url, event.filename);
					}}
				/>
			),
		[compiled, projectId, serverId, startDownload],
	);
	const status =
		state === 'conflict' ? 'Conflict' : state === 'failed' ? 'Save failed' : '';
	const hasStatus = Boolean(status || message);
	return (
		<div
			ref={rootRef}
			className={`documentation-editor${preview ? ' documentation-editor--with-preview' : ''}${hasStatus ? ' documentation-editor--with-status' : ''}`}
			onBlur={flush}
			// The view toggle changes views in its click handler, and MDXEditor
			// makes every report that change causes before that handler returns.
			// Capture and bubble on this root bracket the toggle's handler, so
			// the change of views is exactly the click that makes it.
			onClickCapture={(event) => {
				if (isViewToggle(event.target)) changes.viewChangeStarted();
			}}
			onClick={changes.viewChangeEnded}
			onKeyDownCapture={onEditingKey}
			onPointerDownCapture={onEditingPointer}
			onPasteCapture={onEditingInput}
			onCutCapture={onEditingInput}
			onDropCapture={onEditingInput}
		>
			{status || message ? (
				<div className="documentation-editor__status" aria-live="polite">
					<span>
						{status}
						{message ? `${status ? ' — ' : ''}${message}` : ''}
					</span>
					{downloadInFlight ? (
						<Button
							kind="quiet"
							onClick={() => downloadAbortRef.current?.abort()}
						>
							Cancel download
						</Button>
					) : null}
					{message?.startsWith('Preview') ? (
						<Button
							kind="quiet"
							onClick={() => {
								setMessage(undefined);
								setPreviewGeneration((value) => value + 1);
							}}
						>
							Restart preview
						</Button>
					) : null}
					{state === 'failed' || state === 'conflict' ? (
						<Button
							kind="quiet"
							onClick={() => void autosaveRef.current?.flush()}
						>
							Retry save
						</Button>
					) : null}
				</div>
			) : null}
			<MDXEditor
				ref={editorRef}
				markdown={prepareMarkdownForMdx(markdown)}
				trim={false}
				className="documentation-editor__surface mdxeditor-full-height"
				contentEditableClassName="documentation-editor__content"
				lexicalTheme={documentationLexicalTheme}
				plugins={plugins}
				onChange={handleChange}
				onError={(error) => setMessage(`Editor parser error: ${error.error}`)}
			/>
			{preview ? (
				<section
					className="documentation-editor__preview"
					aria-label="Live MDX preview"
					style={
						previewHeight === undefined
							? undefined
							: { minHeight: previewHeight }
					}
				>
					{preview}
				</section>
			) : null}
		</div>
	);
}

function gestureTarget(target: EventTarget | null): GestureTarget | null {
	return target instanceof Element ? (target as Element & GestureTarget) : null;
}

const viewToggleLabels = new Set(['Rich text', 'Source mode', 'Diff mode']);

function isViewToggle(target: EventTarget): boolean {
	if (!(target instanceof Element)) return false;
	const label = target.closest('[aria-label]')?.getAttribute('aria-label');
	return label !== undefined && label !== null && viewToggleLabels.has(label);
}

async function downloadPreview(
	url: string,
	requestedFilename?: string,
	signal?: AbortSignal,
): Promise<void> {
	await savePreviewDownload(
		await fetchPreviewDownload(url, requestedFilename, signal),
	);
}

async function readResource(
	client: MdxRuntimeClient,
	projectId: string,
	runtimeId: string,
	resourceId: string,
	totalLength: number,
): Promise<Uint8Array> {
	const chunks: Uint8Array[] = [];
	let offset = 0;
	while (offset < totalLength) {
		const part = await within(
			client.resource(
				projectId,
				runtimeId,
				resourceId,
				offset,
				Math.min(1024 * 1024, totalLength - offset),
			),
			15_000,
			'MDX resource transfer',
		);
		if (
			part.offset !== offset ||
			part.totalLength !== totalLength ||
			part.bytes.byteLength === 0
		)
			throw new Error('MDX resource transfer is incomplete.');
		chunks.push(part.bytes);
		offset += part.bytes.byteLength;
	}
	const output = new Uint8Array(totalLength);
	let cursor = 0;
	for (const chunk of chunks) {
		output.set(chunk, cursor);
		cursor += chunk.byteLength;
	}
	return output;
}
function within<T>(
	value: Promise<T>,
	timeoutMs: number,
	operation: string,
): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const timeout = window.setTimeout(
			() => reject(new Error(`${operation} timed out.`)),
			timeoutMs,
		);
		void value.then(
			(result) => {
				window.clearTimeout(timeout);
				resolve(result);
			},
			(error: unknown) => {
				window.clearTimeout(timeout);
				reject(error);
			},
		);
	});
}
