/**
 * A banner's summary as formatted text, never as a page (bot-banner).
 *
 * The summary is parsed into an inert document (`DOMParser` runs no script
 * and loads nothing) and walked into plain parts. Only a few inline elements
 * survive, a `span` keeps only a known tone, and everything else becomes its
 * text. The parts are drawn as React elements, so no markup the bot wrote is
 * ever given to the page.
 */

export const SUMMARY_TAGS = [
	'b',
	'strong',
	'i',
	'em',
	'code',
	's',
	'small',
	'span',
] as const;
export type SummaryTag = (typeof SUMMARY_TAGS)[number];

export const SUMMARY_TONES = ['good', 'warn', 'bad', 'info', 'muted'] as const;
export type SummaryTone = (typeof SUMMARY_TONES)[number];

export type SummaryPart =
	| string
	| Readonly<{
			tag: SummaryTag;
			tone?: SummaryTone;
			children: readonly SummaryPart[];
	  }>;

/** The little of a parsed node the walk reads. */
export interface SummaryNode {
	readonly nodeType: number;
	readonly nodeName: string;
	readonly nodeValue: string | null;
	readonly childNodes: ArrayLike<SummaryNode>;
	getAttribute?(name: string): string | null;
}

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;
/** Deeper nesting than this is drawn as its text. */
const MAX_DEPTH = 8;

function isTag(name: string): name is SummaryTag {
	return (SUMMARY_TAGS as readonly string[]).includes(name);
}

function isTone(value: string | null | undefined): value is SummaryTone {
	return (SUMMARY_TONES as readonly string[]).includes(value ?? '');
}

/** All the text under a node, as the summary shows it. */
function textOf(node: SummaryNode): string {
	if (node.nodeType === TEXT_NODE) return node.nodeValue ?? '';
	if (node.nodeType !== ELEMENT_NODE) return '';
	// A `br` is a line break, which the summary shows as a space.
	if (node.nodeName.toLowerCase() === 'br') return ' ';
	let text = '';
	for (let index = 0; index < node.childNodes.length; index += 1)
		text += textOf(node.childNodes[index]!);
	return text;
}

function walk(node: SummaryNode, depth: number): SummaryPart[] {
	if (node.nodeType === TEXT_NODE) return [node.nodeValue ?? ''];
	if (node.nodeType !== ELEMENT_NODE) return [];
	const name = node.nodeName.toLowerCase();
	if (!isTag(name) || depth >= MAX_DEPTH) return [textOf(node)];
	const children: SummaryPart[] = [];
	for (let index = 0; index < node.childNodes.length; index += 1)
		children.push(...walk(node.childNodes[index]!, depth + 1));
	const tone = name === 'span' ? node.getAttribute?.('data-tone') : undefined;
	return [
		{ tag: name, ...(isTone(tone) ? { tone } : {}), children: merge(children) },
	];
}

/** Neighbouring text joined, so whitespace collapses across it. */
function merge(parts: readonly SummaryPart[]): SummaryPart[] {
	const merged: SummaryPart[] = [];
	for (const part of parts) {
		const last = merged.at(-1);
		if (typeof part === 'string' && typeof last === 'string')
			merged[merged.length - 1] = last + part;
		else merged.push(part);
	}
	return merged;
}

/** Runs of whitespace, line breaks included, become one space; the line is trimmed. */
function collapse(parts: readonly SummaryPart[]): SummaryPart[] {
	let previousSpace = true;
	const visit = (list: readonly SummaryPart[]): SummaryPart[] =>
		list.flatMap((part): SummaryPart[] => {
			if (typeof part === 'string') {
				let text = part.replace(/\s+/gu, ' ');
				if (previousSpace && text.startsWith(' ')) text = text.slice(1);
				if (text.length === 0) return [];
				previousSpace = text.endsWith(' ');
				return [text];
			}
			return [{ ...part, children: visit(part.children) }];
		});
	const visited = visit(parts);
	// Trim the end of the line.
	const trimEnd = (list: SummaryPart[]): SummaryPart[] => {
		const last = list.at(-1);
		if (typeof last === 'string') {
			const text = last.replace(/ $/u, '');
			return text.length === 0
				? trimEnd(list.slice(0, -1))
				: [...list.slice(0, -1), text];
		}
		if (last !== undefined)
			return [...list.slice(0, -1), { ...last, children: trimEnd([...last.children]) }];
		return list;
	};
	return trimEnd(visited);
}

/** The parts of a parsed summary's body. */
export function summaryPartsOf(body: SummaryNode | null | undefined): SummaryPart[] {
	if (body === null || body === undefined) return [];
	const parts: SummaryPart[] = [];
	for (let index = 0; index < body.childNodes.length; index += 1)
		parts.push(...walk(body.childNodes[index]!, 0));
	return collapse(merge(parts));
}

/** Parse a summary in an inert document, with the page's own parser. */
export function summaryParts(
	summary: string,
	parser: { parseFromString(text: string, type: 'text/html'): { body: unknown } } = new DOMParser(),
): SummaryPart[] {
	return summaryPartsOf(parser.parseFromString(summary, 'text/html').body as SummaryNode | null);
}

/** The summary as plain text, for a title or a reader. */
export function summaryText(parts: readonly SummaryPart[]): string {
	return parts
		.map((part) => (typeof part === 'string' ? part : summaryText(part.children)))
		.join('');
}
