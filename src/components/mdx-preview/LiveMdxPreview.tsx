import type { MdxRuntimeClient } from '@terminay/client-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { openExternalUrl, savePreviewDownload } from '../../host/nativeActions';
import { fetchPreviewDownload } from './previewDownload';
import { loadLivePreview, type LoadedLivePreview } from './loadLivePreview';
import { MdxPreview } from './MdxPreview';

export function LiveMdxPreview({
	path,
	projectId,
	serverId,
	runtimeClient,
	paused = false,
	generation = 0,
}: {
	readonly path: string;
	readonly projectId: string;
	readonly serverId: string;
	readonly runtimeClient?: MdxRuntimeClient;
	readonly paused?: boolean;
	readonly generation?: number;
}) {
	const previewScope = useMemo(
		() => ({ runtimeClient, projectId, serverId, path, paused }),
		[runtimeClient, projectId, serverId, path, paused],
	);
	const [compilation, setCompilation] = useState<{
		scope: typeof previewScope;
		loaded: LoadedLivePreview;
	}>();
	const compiled =
		compilation?.scope === previewScope ? compilation.loaded : undefined;
	const downloadAbortRef = useRef<AbortController | undefined>(undefined);
	useEffect(
		() => () => {
			downloadAbortRef.current?.abort();
		},
		[],
	);
	useEffect(() => {
		setCompilation((current) =>
			current?.scope === previewScope ? current : undefined,
		);
		const { runtimeClient, projectId, path, paused } = previewScope;
		if (!runtimeClient || !/\.mdx$/iu.test(path) || paused) return;
		let cancelled = false;
		let runtimeId: string | undefined;
		void loadLivePreview({ client: runtimeClient, projectId, path })
			.then(async (loaded) => {
				if (cancelled) {
					await runtimeClient
						.dispose(projectId, loaded.runtimeId)
						.catch(() => {});
					return;
				}
				runtimeId = loaded.runtimeId;
				setCompilation({ scope: previewScope, loaded });
			})
			.catch(() => {
				if (!cancelled) setCompilation(undefined);
			});
		return () => {
			cancelled = true;
			if (runtimeId)
				void runtimeClient.dispose(projectId, runtimeId).catch(() => {});
		};
	}, [previewScope, generation]);
	const startDownload = useCallback((url: string, filename?: string) => {
		downloadAbortRef.current?.abort();
		const controller = new AbortController();
		downloadAbortRef.current = controller;
		void downloadPreview(url, filename, controller.signal)
			// This preview has no status area; a failed download writes nothing.
			.catch((error: unknown) => {
				console.warn('MDX preview download failed', error);
			})
			.finally(() => {
				if (downloadAbortRef.current === controller)
					downloadAbortRef.current = undefined;
			});
	}, []);
	if (paused || !compiled) {
		return (
			<div className="mdx-live-preview">
				<iframe
					title="MDX preview"
					sandbox="allow-scripts"
					referrerPolicy="no-referrer"
				/>
			</div>
		);
	}
	return (
		<div className="mdx-live-preview">
			<MdxPreview
				runtimeId={compiled.runtimeId}
				bundle={compiled.code}
				resources={compiled.resources}
				storageKey={`${serverId}:${projectId}`}
				onExternalUrl={(url) => {
					void openExternalUrl(url);
				}}
				onMessage={(event) => {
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
		</div>
	);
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
