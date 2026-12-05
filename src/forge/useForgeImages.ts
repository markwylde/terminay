import { useEffect, useRef, useState } from 'react';
import { canonicalForgeUrl, type ForgeImageUrls } from './forgeMarkdown.ts';

export type ForgeImageLoader = (url: string, signal: AbortSignal) => Promise<Blob>;

/**
 * Loads an item's images one at a time (ADR-0176: one answer in flight keeps
 * a 4 MiB image within a protocol frame) and keeps each as an object URL,
 * revoked when the images change or the pane goes away. An image that cannot
 * be loaded is null, so the pane can say so.
 */
export function useForgeImages(
	scope: string,
	urls: readonly string[],
	load: ForgeImageLoader | undefined,
): ForgeImageUrls {
	const [images, setImages] = useState<ForgeImageUrls>(() => new Map());
	const latest = useRef(load);
	latest.current = load;
	const available = load !== undefined;
	// The item is part of the key: the same URL in another item is asked for again, as that item.
	const key = `${scope}\n${urls.join('\n')}`;
	// biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for `scope` and `urls`.
	useEffect(() => {
		setImages(new Map());
		if (urls.length === 0) return;
		const controller = new AbortController();
		const created: string[] = [];
		void (async () => {
			for (const url of urls) {
				let value: string | null = null;
				try {
					const current = latest.current;
					if (current !== undefined) {
						const blob = await current(url, controller.signal);
						if (controller.signal.aborted) return;
						value = URL.createObjectURL(blob);
						created.push(value);
					}
				} catch {
					if (controller.signal.aborted) return;
				}
				setImages((previous) => new Map(previous).set(canonicalForgeUrl(url), value));
			}
		})();
		return () => {
			controller.abort();
			for (const url of created) URL.revokeObjectURL(url);
		};
	}, [key, available]);
	return images;
}
