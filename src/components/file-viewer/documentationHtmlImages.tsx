import {
	addExportVisitor$,
	addImportVisitor$,
	addLexicalNode$,
	addMdastExtension$,
	addSyntaxExtension$,
	ImageNode,
	type LexicalExportVisitor,
	type MdastImportVisitor,
	realmPlugin,
} from '@mdxeditor/editor';
import {
	$createParagraphNode,
	$createTextNode,
	type ElementNode,
	type LexicalNode,
	type NodeKey,
	type SerializedLexicalNode,
	type Spread,
} from 'lexical';
import type * as Mdast from 'mdast';
import type { Extension as MdastExtension } from 'mdast-util-from-markdown';
import { content } from 'micromark-core-commonmark';
import type {
	Code,
	Construct,
	Effects,
	Extension,
	State,
} from 'micromark-util-types';
import {
	$createRawHtmlNode,
	enabledHtmlText,
	formattedParent,
	isLineEnding,
	phrasingParents,
} from './documentationRawHtml';
import {
	MAX_TAG_LENGTH,
	ONE_IMG_TAG,
	ONLY_IMG_TAGS,
	readImgAttributes,
	splitImgTags,
} from './htmlImageTag';

/**
 * READMEs size and place images with raw `<img>` tags. MDX reads such a tag
 * as JSX, where an unquoted value (`width=40`) fails the whole document, and
 * MDXEditor writes the image back in its own spelling. This plugin reads each
 * `<img>` tag as CommonMark raw HTML, opens it as a real image that resolves
 * and loads like a Markdown image, and saves the tag exactly as it was
 * written unless the user changed that image.
 */

declare module 'micromark-util-types' {
	interface TokenTypeMap {
		terminayImgTagStart: 'terminayImgTagStart';
	}
}

const lessThan = 60;
const greaterThan = 62;
const doubleQuote = 34;
const singleQuote = 39;
/** Longer than any real line of badges. */
const MAX_LINE_LENGTH = 65536;

const characterOf = (code: number): string =>
	isLineEnding(code)
		? '\n'
		: code === -2
			? '\t'
			: String.fromCodePoint(code < 0 ? 32 : code);

/**
 * Scans from `<` to the `>` that ends the tag, outside quotes and across line
 * endings, and succeeds only when the scanned text is one `<img>` tag in the
 * shared grammar. So `<imgx>`, an unclosed tag and an MDX expression such as
 * `<img src={logo} />` are left to the constructs after this one.
 */
const oneImgTag: Construct = {
	name: 'terminayImgTag',
	partial: true,
	tokenize(effects, ok, nok) {
		let text = '';
		let quote: number | undefined;
		return start;
		function start(code: Code): State | undefined {
			effects.enter('terminayImgTagStart');
			return scan(code);
		}
		function scan(code: Code): State | undefined {
			if (code === null || text.length > MAX_TAG_LENGTH) return nok(code);
			text += characterOf(code);
			if (quote !== undefined) {
				if (code === quote) quote = undefined;
			} else if (code === doubleQuote || code === singleQuote) quote = code;
			else if (code === greaterThan) {
				effects.consume(code);
				effects.exit('terminayImgTagStart');
				return ONE_IMG_TAG.test(text) ? ok : nok;
			}
			effects.consume(code);
			return scan;
		}
	},
};

/** Inside a paragraph, an `<img>` tag is read by CommonMark's raw HTML rule. */
const imgTagText: Construct = {
	name: 'terminayImgTagText',
	tokenize(effects, ok, nok) {
		return (code) =>
			effects.check(
				oneImgTag,
				(next) => effects.attempt(enabledHtmlText, ok, nok)(next),
				nok,
			)(code);
	},
};

/** Reads exactly `lines` lines, as written, as one raw `html` node. */
function rawLineCount(effects: Effects, ok: State, lines: number): State {
	let remaining = lines;
	return start;
	function start(code: Code): State | undefined {
		effects.enter('htmlFlow');
		effects.enter('htmlFlowData');
		return inside(code);
	}
	function inside(code: Code): State | undefined {
		if (code === null || isLineEnding(code)) {
			effects.exit('htmlFlowData');
			remaining -= 1;
			if (code === null || remaining === 0) {
				effects.exit('htmlFlow');
				return ok(code);
			}
			effects.enter('lineEnding');
			effects.consume(code);
			effects.exit('lineEnding');
			effects.enter('htmlFlowData');
			return inside;
		}
		effects.consume(code);
		return inside;
	}
}

/**
 * Lines that hold only `<img>` tags, a tag continuing onto later lines, would
 * otherwise be a JSX block. They are kept as raw lines instead, and opened as
 * a paragraph of images. A line that starts with an `<img>` tag and goes on
 * with other text is a paragraph, as CommonMark reads it; MDX's JSX would
 * read the tag first and fail on an unquoted value.
 *
 * MDX's JSX also ends a paragraph above such a line, and fails on the same
 * values while deciding to, so these lines end it too. `continueParagraphs`
 * then joins them back to the paragraph they continue.
 */
const imgTagLines: Construct = {
	name: 'terminayImgTagLines',
	concrete: true,
	tokenize(effects, ok, nok) {
		const interrupt = this.interrupt;
		let lines = 1;
		const probe: Construct = {
			partial: true,
			tokenize(probeEffects, probeOk, probeNok) {
				let text = '';
				let inTag = false;
				let tagLength = 0;
				let quote: number | undefined;
				return start;
				function start(code: Code): State | undefined {
					probeEffects.enter('htmlFlowData');
					return scan(code);
				}
				function scan(code: Code): State | undefined {
					const ending = code === null || isLineEnding(code);
					if (ending && !(inTag && code !== null)) {
						probeEffects.exit('htmlFlowData');
						return ONLY_IMG_TAGS.test(text) ? probeOk(code) : probeNok(code);
					}
					if (text.length > MAX_LINE_LENGTH) return probeNok(code);
					if (inTag && ++tagLength > MAX_TAG_LENGTH) return probeNok(code);
					if (ending) lines += 1;
					text += characterOf(code);
					if (quote !== undefined) {
						if (code === quote) quote = undefined;
					} else if (inTag && (code === doubleQuote || code === singleQuote))
						quote = code;
					else if (code === lessThan) {
						inTag = true;
						tagLength = 0;
					}
					else if (code === greaterThan) inTag = false;
					probeEffects.consume(code);
					return scan;
				}
			},
		};
		return (code) =>
			effects.check(
				oneImgTag,
				(next) =>
					effects.check(
						probe,
						(rest) =>
							interrupt ? ok(rest) : rawLineCount(effects, ok, lines)(rest),
						(rest) =>
							interrupt ? ok(rest) : effects.attempt(content, ok, nok)(rest),
					)(next),
				nok,
			)(code);
	},
};

/**
 * micromark tries a later extension's constructs for a character before an
 * earlier one's, so registered after `jsxPlugin` these run ahead of MDX's JSX.
 */
export const htmlImageSyntax: Extension = {
	flow: { [lessThan]: [imgTagLines] },
	text: { [lessThan]: [imgTagText] },
};

const isImgLine = (node: Mdast.Node | undefined): node is Mdast.Html =>
	node?.type === 'html' && ONLY_IMG_TAGS.test((node as Mdast.Html).value);

/** The paragraph a block ends with, through quotes and lists. */
function endingParagraph(node: Mdast.Node): Mdast.Paragraph | undefined {
	let current: Mdast.Node | undefined = node;
	while (
		current &&
		(current.type === 'blockquote' ||
			current.type === 'list' ||
			current.type === 'listItem')
	)
		current = (current as Mdast.Parent).children.at(-1);
	return current?.type === 'paragraph' ? (current as Mdast.Paragraph) : undefined;
}

/**
 * A paragraph or a line of images on the line right after a paragraph, or
 * after a line of images, only stands apart because a line of images ended
 * the paragraph (see `imgTagLines`). CommonMark reads both lines as one
 * paragraph, so they are joined here, and saving keeps the single line break.
 */
function continueParagraphs(parent: Mdast.Parent): void {
	const children = parent.children as Mdast.Node[];
	for (let index = 1; index < children.length; ) {
		const previous = children[index - 1];
		const node = children[index];
		const end = node.position?.end;
		const joinable =
			end !== undefined &&
			previous.position !== undefined &&
			node.position?.start.line === previous.position.end.line + 1 &&
			(node.type === 'paragraph' || isImgLine(node));
		let target = joinable ? endingParagraph(previous) : undefined;
		if (joinable && !target && isImgLine(previous)) {
			target = {
				type: 'paragraph',
				children: [previous],
				position: previous.position,
			};
			children[index - 1] = target;
		}
		if (!target || end === undefined) {
			index += 1;
			continue;
		}
		target.children.push(
			{ type: 'text', value: '\n' },
			...(node.type === 'paragraph'
				? (node as Mdast.Paragraph).children
				: [node as Mdast.Html]),
		);
		for (const ended of [children[index - 1], target])
			if (ended.position) ended.position = { ...ended.position, end };
		children.splice(index, 1);
	}
	for (const child of children)
		if ('children' in child) continueParagraphs(child as Mdast.Parent);
}

export const htmlImageMdast: MdastExtension = {
	transforms: [
		(tree) => {
			continueParagraphs(tree);
		},
	],
};

/** The values the editor shows and edits for an image. */
export type HtmlImageValues = {
	src: string;
	altText: string;
	title: string | undefined;
	width: number | undefined;
	height: number | undefined;
};

const pixels = (value: string | undefined): number | undefined =>
	value !== undefined && /^\d{1,6}$/u.test(value)
		? Number.parseInt(value, 10)
		: undefined;

/** What one `<img>` tag shows: the five attributes the editor edits. */
export function htmlImageValues(tag: string): HtmlImageValues {
	const attribute = (name: string) =>
		readImgAttributes(tag).find((candidate) => candidate.name === name)?.value;
	return {
		src: attribute('src') ?? '',
		altText: attribute('alt') ?? '',
		title: attribute('title') || undefined,
		width: pixels(attribute('width')),
		height: pixels(attribute('height')),
	};
}

const escapeAttribute = (value: string) =>
	value.replace(/&/gu, '&amp;').replace(/"/gu, '&quot;');

/**
 * The tag as written, with only the attributes whose value the user changed
 * rewritten in place. A changed attribute the tag lacks is added before its
 * end; one the user cleared is removed. Everything else keeps its bytes.
 */
export function rewriteImgTag(
	tag: string,
	read: HtmlImageValues,
	current: HtmlImageValues,
): string {
	const changes: Array<[name: string, value: string | undefined]> = [];
	const text = (value: string | number | undefined) =>
		value === undefined || value === '' ? undefined : String(value);
	if (current.src !== read.src) changes.push(['src', text(current.src)]);
	if (current.altText !== read.altText) changes.push(['alt', text(current.altText)]);
	// The image dialog writes an absent title as "".
	if ((current.title ?? '') !== (read.title ?? ''))
		changes.push(['title', text(current.title)]);
	if (current.width !== read.width) changes.push(['width', text(current.width)]);
	if (current.height !== read.height) changes.push(['height', text(current.height)]);
	if (changes.length === 0) return tag;
	const attributes = readImgAttributes(tag);
	const edits: Array<{ start: number; end: number; text: string }> = [];
	// Added attributes go in before the tag's end, in the order above.
	let added = '';
	const end = tag.length - (tag.endsWith('/>') ? 2 : 1);
	const close = tag.slice(0, end).trimEnd().length;
	for (const [name, value] of changes) {
		const written = value === undefined ? '' : ` ${name}="${escapeAttribute(value)}"`;
		const existing = attributes.filter((attribute) => attribute.name === name);
		if (existing.length === 0) {
			added += written;
			continue;
		}
		for (const [index, attribute] of existing.entries())
			edits.push({
				start: attribute.start,
				end: attribute.end,
				text: index === 0 ? written : '',
			});
	}
	if (added) edits.push({ start: close, end: close, text: added });
	edits.sort((a, b) => b.start - a.start);
	let output = tag;
	for (const edit of edits)
		output = output.slice(0, edit.start) + edit.text + output.slice(edit.end);
	return output;
}

type SerializedHtmlImageNode = Spread<
	{
		markup: string;
		lead: string;
		read: HtmlImageValues;
		src: string;
		altText: string;
		title: string | undefined;
		width: number | undefined;
		height: number | undefined;
	},
	SerializedLexicalNode
>;

/**
 * An image read from a raw `<img>` tag. It is MDXEditor's image, so it shows,
 * resizes and edits like any other, and it also keeps the tag it was read
 * from and the values it was read with, so saving can write the tag back.
 * Attributes the editor does not edit are never handed to the image: they
 * stay in the kept tag, not in the editor's DOM.
 */
export class HtmlImageNode extends ImageNode {
	__markup: string;
	__read: HtmlImageValues;
	/** Indentation written before the tag, kept from a line of images. */
	__lead: string;

	static getType(): string {
		return 'terminay-html-image';
	}

	static clone(node: HtmlImageNode): HtmlImageNode {
		return new HtmlImageNode(
			node.__markup,
			node.__read,
			valuesOf(node),
			node.__lead,
			node.__key,
		);
	}

	static importJSON(json: SerializedHtmlImageNode): HtmlImageNode {
		return new HtmlImageNode(json.markup, json.read, json, json.lead);
	}

	constructor(
		markup: string,
		read: HtmlImageValues,
		current: HtmlImageValues = read,
		lead = '',
		key?: NodeKey,
	) {
		super(
			current.src,
			current.altText,
			current.title,
			current.width,
			current.height,
			[],
			key,
		);
		this.__markup = markup;
		this.__read = read;
		this.__lead = lead;
	}

	afterCloneFrom(previous: this): void {
		super.afterCloneFrom(previous);
		this.__markup = previous.__markup;
		this.__read = previous.__read;
		this.__lead = previous.__lead;
	}

	exportJSON(): SerializedHtmlImageNode {
		return {
			...super.exportJSON(),
			...valuesOf(this),
			type: HtmlImageNode.getType(),
			version: 1,
			markup: this.getLatest().__markup,
			lead: this.getLatest().__lead,
			read: this.getLatest().__read,
		} as SerializedHtmlImageNode;
	}

	/** The tag to save: as written, unless the user changed this image. */
	getMarkup(): string {
		const latest = this.getLatest();
		return (
			latest.__lead +
			rewriteImgTag(latest.__markup, latest.__read, valuesOf(latest))
		);
	}
}

// Resizing hands the image fractional sizes; a tag holds whole pixels.
const wholePixels = (size: number | 'inherit'): number | undefined =>
	typeof size === 'number' && Number.isFinite(size) ? Math.round(size) : undefined;

function valuesOf(node: ImageNode): HtmlImageValues {
	return {
		src: node.getSrc(),
		altText: node.getAltText(),
		title: node.getTitle(),
		width: wholePixels(node.getWidth()),
		height: wholePixels(node.getHeight()),
	};
}

export function $createHtmlImageNode(tag: string, lead = ''): HtmlImageNode {
	const values = htmlImageValues(tag);
	return new HtmlImageNode(tag, values, values, lead);
}

export function $isHtmlImageNode(
	node: LexicalNode | null | undefined,
): node is HtmlImageNode {
	return node instanceof HtmlImageNode;
}

/** Images go in a paragraph at the root, as MDXEditor places a block image. */
function appendImages(lexicalParent: LexicalNode, nodes: LexicalNode[]): void {
	const parent = lexicalParent as ElementNode;
	if (parent.getType() !== 'root') {
		parent.append(...nodes);
		return;
	}
	const paragraph = $createParagraphNode();
	paragraph.append(...nodes);
	parent.append(paragraph);
}

const htmlImageImportVisitor: MdastImportVisitor<Mdast.Html> = {
	testNode: (node) =>
		node.type === 'html' && ONLY_IMG_TAGS.test((node as Mdast.Html).value),
	visitNode({ mdastNode, lexicalParent }) {
		const pieces = splitImgTags(mdastNode.value);
		// At the root, whitespace around the line is not content; indentation
		// before it is kept on the first image so the line saves as written.
		const atRoot = lexicalParent.getType() === 'root';
		const indent = atRoot
			? ' '.repeat(Math.max(0, (mdastNode.position?.start.column ?? 1) - 1))
			: '';
		let first = true;
		const nodes: LexicalNode[] = [];
		for (const [index, piece] of pieces.entries()) {
			if ('tag' in piece) {
				nodes.push($createHtmlImageNode(piece.tag, first ? indent : ''));
				first = false;
			} else if (!atRoot || (index > 0 && index < pieces.length - 1))
				nodes.push($createTextNode(piece.space));
		}
		appendImages(lexicalParent, nodes);
	},
	// Ahead of the raw-markup visitor (100), which takes every `html` node.
	priority: 200,
};

type JsxAttribute = {
	type: string;
	name?: string;
	value?: unknown;
};
type JsxImage = Mdast.Node & {
	name?: string | null;
	attributes: JsxAttribute[];
};

const expressionText = (value: unknown): string =>
	String((value as { value?: unknown } | null)?.value ?? '');

/** The tag MDX read, spelt from its attributes in their order. */
function jsxImgTag(element: JsxImage): string {
	const attributes = element.attributes
		.map(({ type, name, value }) => {
			if (type === 'mdxJsxExpressionAttribute') return ` {${String(value ?? '')}}`;
			if (value === null || value === undefined) return ` ${name}`;
			if (typeof value === 'string') return ` ${name}="${escapeAttribute(value)}"`;
			return ` ${name}={${expressionText(value)}}`;
		})
		.join('');
	return `<${element.name}${attributes} />`;
}

const hasOnlyValues = (element: JsxImage) =>
	element.attributes.every(
		(attribute) =>
			attribute.type === 'mdxJsxAttribute' &&
			(attribute.value === null ||
				attribute.value === undefined ||
				typeof attribute.value === 'string'),
	);

/**
 * An `<img>` that MDX reads as JSX, in a line of other tags, still opens as
 * this image and saves its attributes in their order and values, instead of
 * MDXEditor's respelling. One with an expression (`src={logo}`) is not an
 * image the editor can show, so it is kept as written, expressions and all.
 */
const jsxImageImportVisitor: MdastImportVisitor<Mdast.Nodes> = {
	testNode: (node) =>
		(node.type === 'mdxJsxTextElement' || node.type === 'mdxJsxFlowElement') &&
		(node as JsxImage).name?.toLowerCase() === 'img',
	visitNode({ mdastNode, mdastParent, lexicalParent }) {
		const element = mdastNode as unknown as JsxImage;
		const tag = jsxImgTag(element);
		if (hasOnlyValues(element)) {
			appendImages(lexicalParent, [$createHtmlImageNode(tag)]);
			return;
		}
		(lexicalParent as ElementNode).append(
			$createRawHtmlNode(tag, phrasingParents.has(mdastParent?.type ?? '')),
		);
	},
	// Ahead of MDXEditor's JSX image visitor.
	priority: 200,
};

const htmlImageExportVisitor: LexicalExportVisitor<HtmlImageNode, Mdast.Html> = {
	testLexicalNode: $isHtmlImageNode,
	visitLexicalNode({ lexicalNode, mdastParent, actions }) {
		actions.appendToParent(formattedParent(lexicalNode, mdastParent), {
			type: 'html',
			value: lexicalNode.getMarkup(),
		});
	},
	// Ahead of MDXEditor's image visitor, which respells the tag.
	priority: 100,
};

export const htmlImagePlugin = realmPlugin({
	init(realm) {
		realm.pubIn({
			[addSyntaxExtension$]: htmlImageSyntax,
			[addMdastExtension$]: htmlImageMdast,
			[addLexicalNode$]: HtmlImageNode,
			[addImportVisitor$]: [htmlImageImportVisitor, jsxImageImportVisitor],
			[addExportVisitor$]: htmlImageExportVisitor,
		});
	},
});
