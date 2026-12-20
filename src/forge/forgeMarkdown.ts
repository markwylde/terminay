/**
 * Issue and pull request text is Markdown written by anyone who can comment,
 * so it renders as untrusted Markdown (issue #877):
 *
 * - No forge-supplied HTML reaches the DOM. An HTML comment is hidden, an
 *   `<img>` tag becomes an image, and every other tag is left out while the
 *   text around it still renders as Markdown.
 * - Links and images resolve against the item's repository, as the forge
 *   does. A link renders as a link only to a credential-free HTTPS URL.
 * - An image on the item's own origin is shown only through a `blob:` URL the
 *   pane loaded through `forge.image` (ADR-0176); any other image is a link.
 *
 * `resolveForgeUrl` and `canonicalForgeUrl` mirror the helpers of the same
 * name in `@terminay/extension-api`, which the server uses to check that an
 * item refers to an image; the two must agree.
 */

import MarkdownIt from 'markdown-it';

export type ForgeRepositoryRef = Readonly<{
	origin: string;
	owner: string;
	name: string;
}>;

/** Images the pane loaded, by canonical URL: a `blob:` URL, or null when it could not be loaded. */
export type ForgeImageUrls = ReadonlyMap<string, string | null>;

type RenderEnv = {
	repository: ForgeRepositoryRef;
	images?: ForgeImageUrls;
	links?: boolean[];
};

const markdown = new MarkdownIt({ html: true, linkify: true, breaks: true });
const escapeHtml = markdown.utils.escapeHtml;

/** The repository's web URL, which relative links and images resolve against. */
export function forgeRepositoryUrl(repository: ForgeRepositoryRef): string {
	return `${repository.origin}/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.name)}/`;
}

/** A credential-free HTTPS URL for a target written in the item, or undefined. */
export function resolveForgeUrl(
	repository: ForgeRepositoryRef,
	target: string,
): string | undefined {
	const trimmed = target.trim();
	if (trimmed.length === 0) return undefined;
	try {
		const url = new URL(trimmed, forgeRepositoryUrl(repository));
		if (
			url.protocol !== 'https:' ||
			url.username !== '' ||
			url.password !== '' ||
			url.hostname === ''
		)
			return undefined;
		return url.href;
	} catch {
		return undefined;
	}
}

/** A form two spellings of one URL share, so that `%5B` and `[` compare equal. */
export function canonicalForgeUrl(url: string): string {
	let href: string;
	try {
		href = new URL(url).href;
	} catch {
		return url;
	}
	try {
		return decodeURI(href);
	} catch {
		return href;
	}
}

// ── HTML in Markdown ──────────────────────────────────────────────────────

/** A comment, or one start or end tag with its attributes. */
const HTML_PART =
	/<!--[\s\S]*?(?:-->|$)|<(\/?)([A-Za-z][A-Za-z0-9-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gu;
const ATTRIBUTE =
	/([A-Za-z_:][-A-Za-z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/gu;

type ImageTag = { src: string; alt: string; width?: number; height?: number };
type HtmlPart = { text: string } | { image: ImageTag } | { tag: string };

/** Tags whose removal must still break the line or paragraph they ended. */
const LINE_TAGS = new Set(['br']);
const BLOCK_TAGS = new Set([
	'p',
	'div',
	'details',
	'summary',
	'blockquote',
	'ul',
	'ol',
	'li',
	'table',
	'tr',
	'h1',
	'h2',
	'h3',
	'h4',
	'h5',
	'h6',
	'hr',
	'center',
]);
/** Marks where an image goes while the text around it is rendered; stripped from forge text first. */
const MARK_OPEN = '\uE000';
const MARK_CLOSE = '\uE001';
const MARK = /\uE000(\d+)\uE001/gu;
const MARK_OR_TAG = /(<[^>]*>)|\uE000(\d+)\uE001/gu;

function decodeEntities(text: string): string {
	return markdown.utils.unescapeAll(text);
}

function pixels(value: string | undefined): number | undefined {
	if (value === undefined || !/^\d{1,5}$/u.test(value.trim())) return undefined;
	const number = Number(value.trim());
	return number > 0 ? number : undefined;
}

function imageTag(attributes: string): ImageTag {
	const values = new Map<string, string>();
	for (const match of attributes.matchAll(ATTRIBUTE)) {
		const name = (match[1] as string).toLowerCase();
		if (!values.has(name))
			values.set(name, decodeEntities(match[2] ?? match[3] ?? match[4] ?? ''));
	}
	return {
		src: values.get('src') ?? '',
		alt: values.get('alt') ?? '',
		width: pixels(values.get('width')),
		height: pixels(values.get('height')),
	};
}

/** Fenced code and code spans in an HTML block's text, where a tag is only text. */
const CODE =
	/^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[`~]*[^\S\n]*$|(?![\s\S]))|(`+)(?!`)[\s\S]*?[^`]\2(?!`)/gmu;

function codeRanges(content: string): Array<[number, number]> {
	return [...content.matchAll(CODE)].map((match) => [
		match.index ?? 0,
		(match.index ?? 0) + match[0].length,
	]);
}

/** Splits HTML into text, `<img>` tags, and everything else (comments and other tags); a tag inside code is text. */
function htmlParts(content: string): HtmlPart[] {
	const parts: HtmlPart[] = [];
	const code = codeRanges(content);
	let last = 0;
	for (const match of content.matchAll(HTML_PART)) {
		const index = match.index ?? 0;
		if (code.some(([start, end]) => index >= start && index < end)) continue;
		if (index > last) parts.push({ text: content.slice(last, index) });
		if (match[2]?.toLowerCase() === 'img' && match[1] === '')
			parts.push({ image: imageTag(match[3] ?? '') });
		else parts.push({ tag: (match[2] ?? '').toLowerCase() });
		last = index + match[0].length;
	}
	if (last < content.length) parts.push({ text: content.slice(last) });
	return parts;
}

// ── Images and links ──────────────────────────────────────────────────────

function renderImage(image: ImageTag, env: RenderEnv): string {
	const alt = image.alt.trim() || 'Image';
	const url = resolveForgeUrl(env.repository, image.src);
	if (url === undefined) return `<span>${escapeHtml(alt)}</span>`;
	if (new URL(url).origin !== env.repository.origin)
		return `<a href="${escapeHtml(url)}" class="forge-md__image-link">${escapeHtml(alt)}</a>`;
	const key = canonicalForgeUrl(url);
	const loaded = env.images?.get(key);
	if (typeof loaded === 'string' && loaded.startsWith('blob:')) {
		const size = [
			image.width === undefined ? '' : ` width="${image.width}"`,
			image.height === undefined ? '' : ` height="${image.height}"`,
		].join('');
		return `<span class="forge-md__image-box"><img src="${escapeHtml(loaded)}" alt="${escapeHtml(alt)}"${size} class="forge-md__image" data-forge-image="${escapeHtml(url)}" /></span>`;
	}
	// One that could not be loaded (a badge, a path the source does not serve)
	// can still be opened on the forge.
	if (env.images?.has(key))
		return `<a href="${escapeHtml(url)}" class="forge-md__image-note" data-forge-image-note="${escapeHtml(url)}">Image unavailable: ${escapeHtml(alt)}</a>`;
	return `<span class="forge-md__image-note" data-forge-image-note="${escapeHtml(url)}">Loading image: ${escapeHtml(alt)}</span>`;
}

/**
 * An HTML block's content with every tag removed and each image replaced by a
 * mark, for one Markdown pass: a CommonMark HTML block runs to the next blank
 * line, so Markdown written on the lines after a lone `<img>` is in here too.
 */
function blockText(parts: readonly HtmlPart[], images: ImageTag[]): string {
	return parts
		.map((part) => {
			if ('text' in part)
				return part.text.replaceAll(MARK_OPEN, '').replaceAll(MARK_CLOSE, '');
			if ('image' in part)
				return `${MARK_OPEN}${images.push(part.image) - 1}${MARK_CLOSE}`;
			if (LINE_TAGS.has(part.tag)) return '\n';
			return BLOCK_TAGS.has(part.tag) ? '\n\n' : '';
		})
		.join('');
}

function renderHtml(content: string, env: RenderEnv, block: boolean): string {
	const parts = htmlParts(content);
	// Nothing recognisable as a tag: show it as text, never parse it again.
	if (parts.every((part) => 'text' in part))
		return block
			? `<p>${escapeHtml(content.trim())}</p>\n`
			: escapeHtml(content);
	if (!block)
		return parts
			.map((part) =>
				'image' in part
					? renderImage(part.image, env)
					: 'text' in part
						? escapeHtml(part.text)
						: part.tag === 'br'
							? '<br>'
							: '',
			)
			.join('');
	const images: ImageTag[] = [];
	const text = blockText(parts, images);
	if (text.trim().length === 0) return '';
	// Marks are replaced only between tags: one that ended up in an attribute
	// (an image's alt text) is dropped, never turned into markup there.
	return markdown
		.render(text, env)
		.replace(
			MARK_OR_TAG,
			(_match, tag: string | undefined, index: string | undefined) => {
				if (tag !== undefined) return tag.replace(MARK, '');
				const image = images[Number(index)];
				return image === undefined ? '' : renderImage(image, env);
			},
		);
}

markdown.renderer.rules.html_block = (tokens, index, _options, env) =>
	renderHtml(tokens[index]?.content ?? '', env as RenderEnv, true);
markdown.renderer.rules.html_inline = (tokens, index, _options, env) =>
	renderHtml(tokens[index]?.content ?? '', env as RenderEnv, false);
markdown.renderer.rules.image = (tokens, index, options, env) => {
	const token = tokens[index];
	if (token === undefined) return '';
	const alt = markdown.renderer.renderInlineAsText(
		token.children ?? [],
		options,
		env,
	);
	return renderImage(
		{ src: String(token.attrGet('src') ?? ''), alt },
		env as RenderEnv,
	);
};
markdown.renderer.rules.link_open = (tokens, index, _options, env) => {
	const context = env as RenderEnv;
	const url = resolveForgeUrl(
		context.repository,
		String(tokens[index]?.attrGet('href') ?? ''),
	);
	context.links ??= [];
	context.links.push(url !== undefined);
	return url === undefined ? '' : `<a href="${escapeHtml(url)}">`;
};
markdown.renderer.rules.link_close = (_tokens, _index, _options, env) =>
	((env as RenderEnv).links?.pop() ?? false) ? '</a>' : '';

/** The item's text as safe HTML. */
export function renderForgeMarkdown(
	text: string,
	repository: ForgeRepositoryRef,
	images?: ForgeImageUrls,
): string {
	return markdown.render(text, { repository, images } satisfies RenderEnv);
}

/** The images on the item's own origin that its text shows, resolved, in order of appearance. */
export function forgeMarkdownImages(
	texts: readonly string[],
	repository: ForgeRepositoryRef,
): string[] {
	const found = new Map<string, string>();
	const add = (src: string) => {
		const url = resolveForgeUrl(repository, src);
		if (url === undefined || new URL(url).origin !== repository.origin) return;
		const key = canonicalForgeUrl(url);
		if (!found.has(key)) found.set(key, url);
	};
	const visitHtml = (content: string, block: boolean) => {
		const parts = htmlParts(content);
		if (parts.every((part) => 'text' in part)) return;
		const images: ImageTag[] = [];
		const text = blockText(parts, images);
		for (const image of images) add(image.src);
		if (block && text.trim().length > 0) visit(markdown.parse(text, {}));
	};
	const visit = (tokens: ReturnType<typeof markdown.parse>) => {
		for (const token of tokens) {
			if (token.type === 'image') add(String(token.attrGet('src') ?? ''));
			else if (token.type === 'html_block') visitHtml(token.content, true);
			else if (token.type === 'html_inline') visitHtml(token.content, false);
			if (token.children) visit(token.children);
		}
	};
	for (const text of texts) visit(markdown.parse(text, {}));
	return [...found.values()];
}
