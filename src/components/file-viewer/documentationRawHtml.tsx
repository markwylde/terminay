import {
	IS_BOLD,
	IS_HIGHLIGHT,
	IS_ITALIC,
	IS_STRIKETHROUGH,
	IS_SUBSCRIPT,
	IS_SUPERSCRIPT,
	IS_UNDERLINE,
	addExportVisitor$,
	addImportVisitor$,
	addLexicalNode$,
	addSyntaxExtension$,
	type LexicalExportVisitor,
	type MdastImportVisitor,
	realmPlugin,
} from '@mdxeditor/editor';
import {
	$isTextNode,
	DecoratorNode,
	type LexicalNode,
	type NodeKey,
	type SerializedLexicalNode,
	type Spread,
} from 'lexical';
import type * as Mdast from 'mdast';
import { blankLine, htmlFlow, htmlText } from 'micromark-core-commonmark';
import type {
	Code,
	Construct,
	Effects,
	Extension,
	State,
} from 'micromark-util-types';
import type { ReactNode } from 'react';

/**
 * The Document view parses Markdown as MDX. MDX has no HTML comments,
 * declarations, CDATA sections or processing instructions, so every `<!…>` and
 * `<?…?>` reaches the JSX tag parser, which throws ("Unexpected character `!`
 * (U+0021) before name") and the whole document fails to open. These are
 * ordinary in README-style Markdown (`<!-- TODO -->`, lint pragmas, generated
 * section markers), so this plugin reads them as CommonMark raw HTML, keeps
 * their exact source in a read-only node, and writes that source back on save.
 */

declare module 'micromark-util-types' {
	interface TokenTypeMap {
		terminayRawHtmlStart: 'terminayRawHtmlStart';
	}
}

const lessThan = 60;
const exclamationMark = 33;
const questionMark = 63;

/** Succeeds only on `<!` or `<?`, so a tag such as `<div>` still reaches JSX. */
const markupStart: Construct = {
	name: 'terminayRawHtmlStart',
	tokenize(effects, ok, nok) {
		return start;
		function start(code: Code): State | undefined {
			effects.enter('terminayRawHtmlStart');
			effects.consume(code);
			return after;
		}
		function after(code: Code): State | undefined {
			if (code !== exclamationMark && code !== questionMark) return nok(code);
			effects.exit('terminayRawHtmlStart');
			return ok(code);
		}
	},
};

/**
 * CommonMark's own HTML tokenizers already handle comments, declarations, CDATA
 * and processing instructions, multi-line blocks and the "rest of the closing
 * line" rule, and their tokens map to mdast `html` nodes. micromark skips a
 * construct whose name `mdxMd()` disables, even when it is attempted directly,
 * so they run under names of our own.
 */
const enabledHtmlFlow: Construct = { ...htmlFlow, name: 'terminayHtmlFlow' };
export const enabledHtmlText: Construct = {
	...htmlText,
	name: 'terminayHtmlText',
};

export const isLineEnding = (code: Code): boolean => code !== null && code < -2;
const isAsciiAlpha = (code: Code): boolean =>
	code !== null && ((code >= 65 && code <= 90) || (code >= 97 && code <= 122));

/** A line ending followed by a blank line or the end of the document. */
const blankLineAfter: Construct = {
	partial: true,
	tokenize(effects, ok, nok) {
		return (code) => {
			effects.enter('lineEnding');
			effects.consume(code);
			effects.exit('lineEnding');
			return effects.attempt(blankLine, ok, nok);
		};
	},
};

/**
 * Reads raw lines as one `html` node, exactly as written: to the end of the
 * line, or with `untilBlankLine` to the next blank line or the end of the
 * document.
 */
export function rawLines(
	effects: Effects,
	ok: State,
	untilBlankLine: boolean,
): State {
	return start;
	function start(code: Code): State | undefined {
		effects.enter('htmlFlow');
		effects.enter('htmlFlowData');
		return inside(code);
	}
	function inside(code: Code): State | undefined {
		if (code === null || isLineEnding(code)) {
			effects.exit('htmlFlowData');
			if (code === null || !untilBlankLine) return end(code);
			return effects.check(blankLineAfter, end, nextLine)(code);
		}
		effects.consume(code);
		return inside;
	}
	function nextLine(code: Code): State | undefined {
		effects.enter('lineEnding');
		effects.consume(code);
		effects.exit('lineEnding');
		effects.enter('htmlFlowData');
		return inside;
	}
	function end(code: Code): State | undefined {
		effects.exit('htmlFlow');
		return ok(code);
	}
}

/**
 * At the start of a line: `<!`/`<?` markup is read by CommonMark's HTML block
 * tokenizer. When that rejects it (`<!- note ->`, `<![if !IE]>`), the line is
 * kept as raw markup instead, because the JSX parser after this one would throw
 * on it and fail the whole document.
 */
const rawHtmlFlow: Construct = {
	name: 'terminayRawHtmlFlow',
	concrete: true,
	tokenize(effects, ok, nok) {
		return (code) =>
			effects.check(
				markupStart,
				(next) =>
					effects.attempt(
						enabledHtmlFlow,
						ok,
						rawLines(effects, ok, false),
					)(next),
				nok,
			)(code);
	},
};

const VOID_ELEMENTS = new Set(
	'area base br col embed hr img input link meta source track wbr'.split(' '),
);

/**
 * How a line that starts with a tag reads to MDX: `undefined` when no `<!` or
 * `<?` follows straight after a tag (MDX's JSX handles it), otherwise whether
 * the line leaves an element open, in which case its block runs to the next
 * blank line where its closing tag is.
 */
export function tagLineWithMarkup(line: string): { opens: boolean } | undefined {
	if (!/>[ \t]*<[!?]/u.test(line)) return undefined;
	let depth = 0;
	const tags = line.replace(/<!--[\s\S]*?-->|<[!?][^>]*>/gu, '');
	for (const [, closing, name, selfClosing] of tags.matchAll(
		/<(\/?)([A-Za-z][\w.:-]*)(?:\s[^<>]*?)?(\/?)>/gu,
	)) {
		if (closing) depth -= 1;
		else if (!selfClosing && !VOID_ELEMENTS.has(name.toLowerCase())) depth += 1;
	}
	return { opens: depth > 0 };
}

/**
 * MDX's JSX block parser reads tags that follow each other on a line without
 * handing back to micromark, so a comment straight after a tag, such as
 * `<p align="center"><!-- logo -->`, reaches its tag parser and throws. That
 * line is kept as raw markup, and when it leaves an element open (a centred
 * README badge block), so is the rest of its block up to the next blank line.
 * Other HTML stays rich JSX.
 */
const rawHtmlTagBlock: Construct = {
	name: 'terminayRawHtmlTagBlock',
	concrete: true,
	tokenize(effects, ok, nok) {
		let line = '';
		let read: { opens: boolean } | undefined;
		const probe: Construct = {
			partial: true,
			tokenize(probeEffects, probeOk, probeNok) {
				return start;
				function start(code: Code): State | undefined {
					probeEffects.enter('htmlFlowData');
					return scan(code);
				}
				function scan(code: Code): State | undefined {
					if (code === null || isLineEnding(code)) {
						probeEffects.exit('htmlFlowData');
						read = isAsciiAlpha(line.codePointAt(1) ?? null)
							? tagLineWithMarkup(line)
							: undefined;
						return read === undefined ? probeNok(code) : probeOk(code);
					}
					line += code === -2 ? '\t' : String.fromCodePoint(code < 0 ? 32 : code);
					probeEffects.consume(code);
					return scan;
				}
			},
		};
		return (code) =>
			effects.check(
				probe,
				(next) => rawLines(effects, ok, read?.opens === true)(next),
				nok,
			)(code);
	},
};

/**
 * Inside a paragraph, `<!` or `<?` that is not valid markup (an unclosed
 * `<!--`, `a <! b`) is plain text in CommonMark. Left alone it would reach the
 * JSX parser and fail the document, so the `<` is kept as text here instead.
 */
const rawHtmlText: Construct = {
	name: 'terminayRawHtmlText',
	tokenize(effects, ok, nok) {
		return (code) =>
			effects.check(
				markupStart,
				(next) => effects.attempt(enabledHtmlText, ok, literal)(next),
				nok,
			)(code);
		function literal(code: Code): State | undefined {
			effects.enter('data');
			effects.consume(code);
			effects.exit('data');
			return ok;
		}
	},
};

/**
 * micromark tries a later extension's constructs for a character before an
 * earlier one's, so registered after `jsxPlugin` these run ahead of MDX's JSX.
 */
export const rawHtmlSyntax: Extension = {
	flow: { [lessThan]: [rawHtmlFlow, rawHtmlTagBlock] },
	text: { [lessThan]: [rawHtmlText] },
};

type SerializedRawHtmlNode = Spread<
	{ markup: string; inline: boolean },
	SerializedLexicalNode
>;

/**
 * Holds one piece of raw markup exactly as it was read. It is shown as text —
 * never as HTML — and is not editable in place; source mode edits it.
 */
export class RawHtmlNode extends DecoratorNode<ReactNode> {
	__markup: string;
	__inline: boolean;

	static getType(): string {
		return 'terminay-raw-html';
	}

	static clone(node: RawHtmlNode): RawHtmlNode {
		return new RawHtmlNode(node.__markup, node.__inline, node.__key);
	}

	static importJSON(json: SerializedRawHtmlNode): RawHtmlNode {
		return $createRawHtmlNode(json.markup, json.inline);
	}

	constructor(markup: string, inline: boolean, key?: NodeKey) {
		super(key);
		this.__markup = markup;
		this.__inline = inline;
	}

	exportJSON(): SerializedRawHtmlNode {
		return {
			...super.exportJSON(),
			type: RawHtmlNode.getType(),
			version: 1,
			markup: this.__markup,
			inline: this.__inline,
		};
	}

	createDOM(): HTMLElement {
		const element = document.createElement(this.__inline ? 'span' : 'div');
		element.className = `documentation-raw-html documentation-raw-html--${this.__inline ? 'inline' : 'block'}`;
		element.contentEditable = 'false';
		return element;
	}

	updateDOM(): false {
		return false;
	}

	isInline(): boolean {
		return this.__inline;
	}

	getMarkup(): string {
		return this.getLatest().__markup;
	}

	getTextContent(): string {
		return this.getLatest().__markup;
	}

	decorate(): ReactNode {
		return this.__markup;
	}
}

export function $createRawHtmlNode(markup: string, inline: boolean): RawHtmlNode {
	return new RawHtmlNode(markup, inline);
}

export function $isRawHtmlNode(
	node: LexicalNode | null | undefined,
): node is RawHtmlNode {
	return node instanceof RawHtmlNode;
}

/** Phrasing parents hold inline markup; anything else holds a block. */
const phrasingParents = new Set([
	'paragraph',
	'heading',
	'emphasis',
	'strong',
	'delete',
	'link',
	'linkReference',
	'tableCell',
	'highlight',
	'mdxJsxTextElement',
	'textDirective',
]);

const rawHtmlImportVisitor: MdastImportVisitor<Mdast.Html> = {
	// MDX disables CommonMark's HTML, so every `html` node is one this plugin's
	// constructs produced.
	testNode: 'html',
	visitNode({ mdastNode, mdastParent, actions }) {
		actions.addAndStepInto(
			$createRawHtmlNode(
				mdastNode.value,
				phrasingParents.has(mdastParent?.type ?? ''),
			),
		);
	},
	priority: 100,
};

const rawHtmlExportVisitor: LexicalExportVisitor<RawHtmlNode, Mdast.Html> = {
	testLexicalNode: $isRawHtmlNode,
	visitLexicalNode({ lexicalNode, mdastParent, actions }) {
		actions.appendToParent(formattedParent(lexicalNode, mdastParent), {
			type: 'html',
			value: lexicalNode.getMarkup(),
		});
	},
};

type Phrasing = Mdast.Parent & { name?: string; attributes?: unknown[] };

/** The format containers MDXEditor's text export opens, in its order. */
const formatContainers: ReadonlyArray<{
	format: number;
	matches: (node: Phrasing) => boolean;
}> = [
	...(
		[
			[IS_UNDERLINE, 'u'],
			[IS_SUPERSCRIPT, 'sup'],
			[IS_SUBSCRIPT, 'sub'],
		] as const
	).map(([format, name]) => ({
		format,
		matches: (node: Phrasing) =>
			node.type === 'mdxJsxTextElement' &&
			node.name === name &&
			node.attributes?.length === 0,
	})),
	...(
		[
			[IS_ITALIC, 'emphasis'],
			[IS_BOLD, 'strong'],
			[IS_STRIKETHROUGH, 'delete'],
			[IS_HIGHLIGHT, 'highlight'],
		] as const
	).map(([format, type]) => ({
		format,
		matches: (node: Phrasing) => node.type === type,
	})),
];

/**
 * Lexical keeps bold, italic and the like as flags on text nodes, and
 * MDXEditor's text export continues a format only while the parent's last
 * child is that format's container. Markup between two runs that share a
 * format goes inside the open container, so `*a <!-- c --> b*` is saved as it
 * was read instead of as `*a* <!-- c --> *b*`.
 */
export function formattedParent(
	node: LexicalNode,
	mdastParent: Mdast.Parent,
): Mdast.Parent {
	const before = node.getPreviousSibling();
	const after = node.getNextSibling();
	if (!$isTextNode(before) || !$isTextNode(after)) return mdastParent;
	if (before.getStyle() !== '' || after.getStyle() !== '') return mdastParent;
	const shared = before.getFormat() & after.getFormat();
	let parent = mdastParent;
	let continued = 0;
	for (;;) {
		const last = parent.children.at(-1) as Phrasing | undefined;
		const container =
			last &&
			formatContainers.find(
				(candidate) =>
					shared & candidate.format &&
					!(continued & candidate.format) &&
					candidate.matches(last),
			);
		if (!last || !container) return parent;
		continued |= container.format;
		parent = last;
	}
}

export const rawHtmlPlugin = realmPlugin({
	init(realm) {
		realm.pubIn({
			[addSyntaxExtension$]: rawHtmlSyntax,
			[addLexicalNode$]: RawHtmlNode,
			[addImportVisitor$]: rawHtmlImportVisitor,
			[addExportVisitor$]: rawHtmlExportVisitor,
		});
	},
});
