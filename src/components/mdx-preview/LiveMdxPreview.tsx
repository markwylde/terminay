import type { MdxRuntimeClient } from '@terminay/client-core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { openExternalUrl, savePreviewDownload } from '../../host/nativeActions';
import { fetchPreviewDownload } from './previewDownload';
import { loadLivePreview } from './loadLivePreview';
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
	const [compiled, setCompiled] = useState<
		{ runtimeId: string; code: Uint8Array } | undefined
	>(undefined);
	const runtimeRef = useRef<string | undefined>(undefined);
	const downloadAbortRef = useRef<AbortController | undefined>(undefined);
	const resourceUrlsRef = useRef<string[]>([]);
	useEffect(
		() => () => {
			downloadAbortRef.current?.abort();
		},
		[],
	);
	useEffect(() => {
		if (!runtimeClient || !/\.mdx$/iu.test(path) || paused) return;
		let cancelled = false;
		void loadLivePreview({ client: runtimeClient, projectId, path })
			.then(async (loaded) => {
				if (cancelled) {
					loaded.objectUrls.forEach((url) => {
						URL.revokeObjectURL(url);
					});
					await runtimeClient.dispose(projectId, loaded.runtimeId);
					return;
				}
				resourceUrlsRef.current.forEach((url) => {
					URL.revokeObjectURL(url);
				});
				resourceUrlsRef.current = [...loaded.objectUrls];
				runtimeRef.current = loaded.runtimeId;
				setCompiled({
					runtimeId: loaded.runtimeId,
					code: new TextEncoder().encode(loaded.source),
				});
			})
			.catch(() => {
				if (!cancelled) setCompiled(undefined);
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
	}, [generation, path, paused, projectId, runtimeClient]);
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
	if (!compiled) {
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
