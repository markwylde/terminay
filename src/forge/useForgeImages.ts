import { useEffect, useRef, useState } from 'react';
import { canonicalForgeUrl, type ForgeImageUrls } from './forgeMarkdown.ts';

export type ForgeImageLoader = (
	url: string,
	signal: AbortSignal,
) => Promise<Blob>;

/**
 * Loads an item's images one at a time (ADR-0176: one answer in flight keeps a
 * 4 MiB image within a protocol frame) and keeps each as an object URL. A
 * refresh that adds an image fetches only that one; an image that disappears
 * is revoked, and every one is revoked when the item changes or the pane goes
 * away. An image that cannot be loaded is null, so the pane can say so.
 */
export function useForgeImages(
	scope: string,
	urls: readonly string[],
	load: ForgeImageLoader | undefined,
): ForgeImageUrls {
	const [images, setImages] = useState<ForgeImageUrls>(() => new Map());
	const latest = useRef(load);
	latest.current = load;
	const held = useRef<{ scope: string; images: Map<string, string | null> }>({
		scope,
		images: new Map(),
	});
	const available = load !== undefined;
	const key = urls.join('\n');

	// Everything this item loaded goes when the item does.
	useEffect(() => {
		if (held.current.scope !== scope)
			held.current = { scope, images: new Map() };
		const current = held.current;
		return () => {
			for (const url of current.images.values())
				if (url !== null) URL.revokeObjectURL(url);
			current.images.clear();
		};
	}, [scope]);

	// `key` stands for `urls`, so a new array with the same URLs is no change.
	useEffect(() => {
		const store = held.current.images;
		const wanted = new Map(urls.map((url) => [canonicalForgeUrl(url), url]));
		for (const [canonical, url] of store)
			if (!wanted.has(canonical)) {
				if (url !== null) URL.revokeObjectURL(url);
				store.delete(canonical);
			}
		setImages(new Map(store));
		const missing = [...wanted].filter(([canonical]) => !store.has(canonical));
		if (missing.length === 0) return;
		const controller = new AbortController();
		void (async () => {
			for (const [canonical, url] of missing) {
				let value: string | null = null;
				try {
					const current = latest.current;
					if (current !== undefined) {
						const blob = await current(url, controller.signal);
						if (controller.signal.aborted) return;
						value = URL.createObjectURL(blob);
					}
				} catch {
					if (controller.signal.aborted) return;
				}
				store.set(canonical, value);
				setImages(new Map(store));
			}
		})();
		return () => controller.abort();
	}, [scope, key, available]);

	return images;
}
