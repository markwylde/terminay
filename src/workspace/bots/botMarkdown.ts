/**
 * Agent replies are Markdown written by a model, so they render as untrusted
 * Markdown: raw HTML is escaped, script-capable URLs are rejected by
 * markdown-it's validator, and images resolve only through authenticated container reads; remote images
 * remain text so a reply never loads a remote resource. Links leave Terminay only through the host browser.
 */

import MarkdownIt from 'markdown-it';
import type { MouseEvent } from 'react';
import { openExternalUrl } from '../../host/nativeActions.ts';
import type { PictureSize } from './attachmentThumbnail.ts';

/** An image the renderer may show: its blob URL and, for a message's own
 * attachment, the size of its thumbnail. */
export type BotImage = Readonly<{ url: string; thumbnail?: PictureSize }>;
/** Images by path; null is one that could not be read. */
export type BotImages = ReadonlyMap<string, BotImage | null>;

const ATTACHMENT_PATH = /^bot-attachment:([a-f0-9]{24})$/;

/** A file's name as Markdown that reads as exactly that name. */
const literal = (name: string) =>
	name.replace(/\s+/g, ' ').replace(/[!-/:-@[-`{-~]/g, '\\$&');

/** The Markdown that shows a message's image attachments: one paragraph, so
 * its thumbnails share a line and wrap. */
export function attachmentImagesMarkdown(
	images: readonly Readonly<{ id: string; name: string }>[],
): string {
	return images
		.map((a) => `![${literal(a.name)}](bot-attachment:${a.id})`)
		.join(' ');
}

const markdown = new MarkdownIt({
	html: false,
	linkify: true,
	breaks: false,
});

export function botMarkdownImagePaths(text: string): string[] {
	const paths = new Set<string>();
	const visit = (tokens: ReturnType<typeof markdown.parse>) => {
		for (const token of tokens) {
			if (token.type === 'image') {
				const path = String(token.attrGet('src') ?? '');
				if (path && localImagePath(path)) paths.add(path);
			}
			if (token.children) visit(token.children);
		}
	};
	visit(markdown.parse(text, {}));
	return [...paths];
}
function localImagePath(path: string): boolean {
	if (ATTACHMENT_PATH.test(path)) return true;
	return (
		(path.startsWith('/tmp/') || path.startsWith('/home/bot/')) &&
		![...path].some((char) => char.charCodeAt(0) < 32) &&
		!path
			.split('/')
			.slice(1)
			.some((p) => !p || p === '.' || p === '..')
	);
}
markdown.renderer.rules.image = (tokens, index, _options, env) => {
	const token = tokens[index]!;
	const path = String(token.attrGet('src') ?? '');
	const alt = markdown.utils.escapeHtml(
		markdown.utils.unescapeMd(token.content) || 'Image',
	);
	if (!localImagePath(path)) return `<span>${alt}</span>`;
	const images = env?.images as BotImages | undefined;
	const image = images?.get(path);
	if (image?.url.startsWith('blob:')) {
		const src = markdown.utils.escapeHtml(image.url);
		// A message's own image opens its preview tab (ADR-0201) where Chat
		// can open one: a button, named for what it opens.
		const attachment = ATTACHMENT_PATH.exec(path)?.[1];
		const opens =
			attachment !== undefined && env?.openAttachments === true
				? ` data-terminay-bot-attachment="${attachment}" role="button" tabindex="0" aria-label="Preview ${alt}"`
				: '';
		if (image.thumbnail)
			return `<img src="${src}" alt="${alt}" class="bots-thumb" width="${image.thumbnail.width}" height="${image.thumbnail.height}"${opens} />`;
		return `<span class="bots-inline-image__box"><img src="${src}" alt="${alt}" class="bots-inline-image"${opens} /></span>`;
	}
	// An attachment holds a thumbnail's room until its own shape is known.
	if (ATTACHMENT_PATH.test(path) && !images?.has(path))
		return `<span class="bots-thumb bots-thumb--loading" role="img" aria-label="Loading image: ${alt}"></span>`;
	return `<span class="bots-faint">${images?.has(path) ? 'Image unavailable' : 'Loading image'}: ${alt}</span>`;
};

export function renderBotMarkdown(
	text: string,
	images?: BotImages,
	options: Readonly<{ openAttachments?: boolean }> = {},
): string {
	return markdown.render(text, {
		images,
		openAttachments: options.openAttachments === true,
	});
}

/** The attachment an activated inline image names, with the name it shows. */
export function botMarkdownAttachmentTarget(
	target: EventTarget | null,
): Readonly<{ id: string; name: string }> | undefined {
	if (!(target instanceof Element)) return undefined;
	const image = target.closest('img[data-terminay-bot-attachment]');
	const id = image?.getAttribute('data-terminay-bot-attachment');
	if (!image || !id) return undefined;
	return { id, name: image.getAttribute('alt') || 'Image' };
}

export function handleBotMarkdownClick(event: MouseEvent<HTMLElement>): void {
	if (!(event.target instanceof Element)) return;
	const anchor = event.target.closest('a');
	if (!anchor) return;
	event.preventDefault();
	const href = anchor.getAttribute('href');
	if (href && /^https?:\/\//i.test(href)) void openExternalUrl(href);
}
