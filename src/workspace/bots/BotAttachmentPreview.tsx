/**
 * A message attachment's preview tab (ADR-0201): its bytes, read through the
 * bot's attachment read, rendered read-only by the file viewer's Preview. It
 * reads nothing else — relative references resolve to nothing, and an HTML
 * page runs in the app-view sandbox with no network (ADR-0038, ADR-0042).
 */

import { type BotIoTransport, BotMessagesClient } from '@terminay/client-core';
import {
	Banner,
	Button,
	EmptyState,
	formatSize,
	Page,
	PageHeader,
	Placeholder,
} from '@terminay/design-system';
import { Download } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PreviewViewer } from '../../components/file-viewer/modes/PreviewViewer';
import type { FileInfo } from '../../types/fileViewer';
import '../../components/file-viewer/fileViewer.css';
import './botPanels.css';
import type { HomeBotAttachmentHost } from '../HomeWorkspace';
import type { HomeBotAttachmentTarget } from '../homeTabs';
import {
	type AttachmentPreviewKind,
	attachmentContentFits,
	attachmentPreviewKind,
} from './botsModel';
import { serialRead } from './serialReads';
import { useSaveAttachment } from './useSaveAttachment';

type Loaded =
	| Readonly<{ state: 'loading' }>
	| Readonly<{ state: 'failed'; message: string }>
	| Readonly<{ state: 'unfit'; bytes: Uint8Array }>
	| Readonly<{
			state: 'ready';
			kind: AttachmentPreviewKind;
			bytes: Uint8Array;
			text: string;
			url: string | null;
	  }>;

/** The blob type each kind is drawn from: an `<img>` needs SVG named. */
function blobType(kind: AttachmentPreviewKind, name: string, mime: string) {
	if (kind === 'pdf') return 'application/pdf';
	if (kind === 'image')
		return name.toLowerCase().endsWith('.svg') && !mime.startsWith('image/')
			? 'image/svg+xml'
			: mime;
	return undefined;
}

function previewFile(
	target: HomeBotAttachmentTarget,
	kind: AttachmentPreviewKind,
	size: number,
): FileInfo {
	const dot = target.name.lastIndexOf('.');
	const extension = dot < 0 ? '' : target.name.slice(dot).toLowerCase();
	return {
		exists: true,
		extension,
		ino: null,
		isBinary: kind === 'image' || kind === 'pdf',
		isDirectory: false,
		isFile: true,
		isLargeFile: false,
		isSymbolicLink: false,
		mimeType: null,
		mtimeMs: null,
		name: target.name,
		// A name only: the preview resolves nothing relative to it.
		path: `/${target.name}`,
		size,
		viewerCapabilities: {
			relativePath: target.name,
			size,
			previewKind: kind,
			preferredMode: 'preview',
			isBinary: kind === 'image' || kind === 'pdf',
			isLargeFile: false,
			safePreview: true,
			canEditText: false,
			canEditHex: false,
			inspectedBytes: size,
			inspectionTruncated: false,
		},
	};
}

export function BotAttachmentPreview({
	target,
	transport,
	host,
}: Readonly<{
	target: HomeBotAttachmentTarget;
	/** The bot's server, or undefined while it is not attached. */
	transport: BotIoTransport | undefined;
	host: HomeBotAttachmentHost;
}>) {
	const [loaded, setLoaded] = useState<Loaded>({ state: 'loading' });
	const { botId, attachmentId, name } = target;

	useEffect(() => {
		if (transport === undefined) {
			setLoaded({
				state: 'failed',
				message: 'The server this file is on is not connected.',
			});
			return;
		}
		const controller = new AbortController();
		const messages = new BotMessagesClient(transport as never);
		let url: string | null = null;
		setLoaded({ state: 'loading' });
		serialRead(
			transport,
			() => messages.attachment(botId, attachmentId, controller.signal),
			controller.signal,
		)
			.then(({ mime, bytes }) => {
				if (controller.signal.aborted) return;
				const kind = attachmentPreviewKind(name, mime);
				if (kind === undefined || !attachmentContentFits(kind, mime, bytes)) {
					setLoaded({ state: 'unfit', bytes });
					return;
				}
				const type = blobType(kind, name, mime);
				url =
					type === undefined
						? null
						: URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
				setLoaded({
					state: 'ready',
					kind,
					bytes,
					text:
						kind === 'markdown' || kind === 'html'
							? new TextDecoder().decode(bytes)
							: '',
					url,
				});
			})
			.catch((cause: unknown) => {
				if (controller.signal.aborted) return;
				setLoaded({
					state: 'failed',
					message:
						cause instanceof Error
							? cause.message
							: 'The file could not be read.',
				});
			});
		return () => {
			controller.abort();
			if (url !== null) URL.revokeObjectURL(url);
		};
	}, [transport, botId, attachmentId, name]);

	const bytes =
		loaded.state === 'ready' || loaded.state === 'unfit'
			? loaded.bytes
			: undefined;
	const download = useMemo(
		() => (bytes === undefined ? undefined : () => Promise.resolve({ bytes })),
		[bytes],
	);
	const { busy, error, save } = useSaveAttachment(name, download);
	const size = bytes?.byteLength ?? target.size;

	return (
		<Page
			label={name}
			panes
			className="bot-attachment-preview"
			data={{ 'data-terminay-bot-attachment-preview': name }}
			header={
				<PageHeader
					title={name}
					note={size > 0 ? formatSize(size) : undefined}
					{...(host.compact
						? { back: { label: 'Back', onPress: host.close } }
						: {})}
					actions={
						<Button
							icon={Download}
							busy={busy}
							off={download === undefined}
							data-terminay-bot-attachment-download={name}
							onClick={save}
						>
							Download
						</Button>
					}
				/>
			}
		>
			{error ? (
				<Banner title="The file was not saved." detail={error} role="alert" />
			) : null}
			{loaded.state === 'loading' ? (
				<Placeholder waitingFor={name} />
			) : loaded.state === 'failed' ? (
				<Banner
					title="This file can't be shown."
					detail={loaded.message}
					role="alert"
				/>
			) : loaded.state === 'unfit' ? (
				<EmptyState text="This file can't be previewed. Download it to open it." />
			) : (
				<div className="bot-attachment-preview__body">
					<PreviewViewer
						file={previewFile(target, loaded.kind, size)}
						previewSourceUrl={loaded.url}
						readOnly
						text={loaded.text}
					/>
				</div>
			)}
		</Page>
	);
}
