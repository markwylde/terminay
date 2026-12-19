/**
 * A message's widget as known parts, never as a page (bot-live-messages,
 * ADR-0220).
 *
 * The HTML is written by a bot's model, so it is untrusted. It is parsed into
 * an inert document (`DOMParser` runs no script and loads nothing) and walked
 * into a closed set of parts, which are drawn as React elements. No markup
 * the bot wrote is ever given to the page.
 */

import {
	SUMMARY_TONES,
	type SummaryNode,
	type SummaryTone,
} from './botBannerSummary.ts';

export const WIDGET_TAGS = [
	'p',
	'div',
	'ul',
	'ol',
	'li',
	'b',
	'strong',
	'i',
	'em',
	'code',
	's',
	'small',
] as const;
export type WidgetTag = (typeof WIDGET_TAGS)[number];

export type WidgetPart =
	| string
	| Readonly<{ kind: 'break' }>
	| Readonly<{ kind: 'check'; done: boolean }>
	| Readonly<{ kind: 'progress'; value: number; max: number }>
	| Readonly<{ kind: 'checklist'; items: readonly WidgetCheck[] }>
	| Readonly<{ kind: 'tag'; tag: WidgetTag; children: readonly WidgetPart[] }>
	| Readonly<{
			kind: 'span';
			tone?: SummaryTone;
			children: readonly WidgetPart[];
	  }>
	| Readonly<{ kind: 'link'; href: string; children: readonly WidgetPart[] }>;

export type WidgetCheck = Readonly<{
	done: boolean;
	children: readonly WidgetPart[];
}>;

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
/** Deeper nesting than this is drawn without its formatting. */
const MAX_DEPTH = 12;

/** Elements whose contents are not words for the reader. */
const DROPPED: ReadonlySet<string> = new Set([
	'script',
	'style',
	'template',
	'noscript',
	'iframe',
	'frame',
	'object',
	'embed',
	'svg',
	'math',
	'title',
	'textarea',
	'select',
	'audio',
	'video',
	'canvas',
]);

const isTag = (name: string): name is WidgetTag =>
	(WIDGET_TAGS as readonly string[]).includes(name);
const isTone = (value: string | null | undefined): value is SummaryTone =>
	(SUMMARY_TONES as readonly string[]).includes(value ?? '');
const blank = (part: WidgetPart): boolean =>
	typeof part === 'string' && part.trim() === '';

/** A web address the user's browser may open, or undefined. */
function webAddress(value: string | null | undefined): string | undefined {
	if (!value) return undefined;
	try {
		const url = new URL(value.trim());
		return url.protocol === 'https:' || url.protocol === 'http:'
			? url.href
			: undefined;
	} catch {
		return undefined;
	}
}

function progress(node: SummaryNode): WidgetPart[] {
	const read = (name: string): number | undefined => {
		const raw = node.getAttribute?.(name);
		const value = raw == null || raw.trim() === '' ? Number.NaN : Number(raw);
		return Number.isFinite(value) ? value : undefined;
	};
	const max = read('max') ?? 1;
	const value = read('value');
	if (value === undefined || max <= 0) return [];
	return [{ kind: 'progress', value: Math.min(max, Math.max(0, value)), max }];
}

function childParts(node: SummaryNode, depth: number): WidgetPart[] {
	const parts: WidgetPart[] = [];
	for (let index = 0; index < node.childNodes.length; index += 1)
		parts.push(...walk(node.childNodes[index]!, depth));
	return parts;
}

/** The items of a list whose every item begins with a checkbox. */
function checklist(
	children: readonly WidgetPart[],
): readonly WidgetCheck[] | undefined {
	const items: WidgetCheck[] = [];
	for (const child of children) {
		if (blank(child)) continue;
		if (typeof child === 'string' || child.kind !== 'tag' || child.tag !== 'li')
			return undefined;
		const at = child.children.findIndex((part) => !blank(part));
		const first = child.children[at];
		if (first === undefined || typeof first === 'string' || first.kind !== 'check')
			return undefined;
		items.push({ done: first.done, children: child.children.slice(at + 1) });
	}
	return items.length > 0 ? items : undefined;
}

function walk(node: SummaryNode, depth: number): WidgetPart[] {
	if (node.nodeType === TEXT_NODE) return [node.nodeValue ?? ''];
	if (node.nodeType !== ELEMENT_NODE) return [];
	const name = node.nodeName.toLowerCase();
	if (DROPPED.has(name)) return [];
	if (name === 'br') return [{ kind: 'break' }];
	if (name === 'input')
		return node.getAttribute?.('type')?.toLowerCase() === 'checkbox'
			? [{ kind: 'check', done: node.getAttribute('checked') != null }]
			: [];
	if (name === 'progress') return progress(node);
	const children = childParts(node, depth + 1);
	if (depth >= MAX_DEPTH) return children;
	if (name === 'ul' || name === 'ol') {
		const items = checklist(children);
		if (items !== undefined) return [{ kind: 'checklist', items }];
	}
	if (isTag(name)) return [{ kind: 'tag', tag: name, children }];
	if (name === 'span') {
		const tone = node.getAttribute?.('data-tone');
		return [{ kind: 'span', ...(isTone(tone) ? { tone } : {}), children }];
	}
	if (name === 'a') {
		const href = webAddress(node.getAttribute?.('href'));
		if (href !== undefined) return [{ kind: 'link', href, children }];
	}
	// Any other element is replaced by what it contains.
	return children;
}

/** Whether a part puts anything on the screen. */
function shows(part: WidgetPart): boolean {
	if (typeof part === 'string') return part.trim() !== '';
	switch (part.kind) {
		case 'break':
			return false;
		case 'check':
		case 'progress':
		case 'checklist':
			return true;
		default:
			return part.children.some(shows);
	}
}

/** The parts of a parsed widget's body; none when it would show nothing. */
export function widgetPartsOf(
	body: SummaryNode | null | undefined,
): readonly WidgetPart[] {
	if (body === null || body === undefined) return [];
	const parts = childParts(body, 0);
	return parts.some(shows) ? parts : [];
}

/** Parse a widget in an inert document, with the page's own parser. */
export function widgetParts(
	widget: string,
	parser: {
		parseFromString(text: string, type: 'text/html'): { body: unknown };
	} = new DOMParser(),
): readonly WidgetPart[] {
	return widgetPartsOf(
		parser.parseFromString(widget, 'text/html').body as SummaryNode | null,
	);
}
