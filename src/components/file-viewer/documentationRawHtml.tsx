import {
	addExportVisitor$,
	addImportVisitor$,
	addLexicalNode$,
	addSyntaxExtension$,
	type LexicalExportVisitor,
	type MdastImportVisitor,
	realmPlugin,
} from '@mdxeditor/editor';
import {
	DecoratorNode,
	type LexicalNode,
	type NodeKey,
	type SerializedLexicalNode,
	type Spread,
} from 'lexical';
import type * as Mdast from 'mdast';
import { htmlFlow, htmlText } from 'micromark-core-commonmark';
import type {
	Code,
	Construct,
	Extension,
	State,
	TokenizeContext,
	Tokenizer,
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
 * micromark skips a construct whose name `mdxMd()` disables, even when it is
 * attempted directly, so CommonMark's tokenizers run under names of our own.
 *
 * CommonMark's own HTML tokenizers already handle comments, declarations, CDATA
 * and processing instructions, multi-line blocks and the "rest of the closing
 * line" rule, and their tokens map to mdast `html` nodes. They are wrapped
 * rather than reused as they are because `mdxMd()` disables them by name.
 */
function onlyMarkup(inner: Construct): Tokenizer {
	return function tokenize(this: TokenizeContext, effects, ok, nok) {
		return (code) =>
			effects.check(
				markupStart,
				(next) => inner.tokenize.call(this, effects, ok, nok)(next),
				nok,
			)(code);
	};
}

const rawHtmlFlow: Construct = {
	name: 'terminayRawHtmlFlow',
	tokenize: onlyMarkup(htmlFlow),
	resolveTo: htmlFlow.resolveTo,
	concrete: true,
};

/**
 * Inside a paragraph, `<!` or `<?` that is not valid markup (an unclosed
 * `<!--`, `a <! b`) is plain text in CommonMark. Left alone it would reach the
 * JSX parser and fail the document, so the `<` is kept as text here instead.
 */
const enabledHtmlText: Construct = { ...htmlText, name: 'terminayHtmlText' };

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
	flow: { [lessThan]: [rawHtmlFlow] },
	text: { [lessThan]: [rawHtmlText] },
};

/** `htmlFlow` keeps up to three columns of indentation in the node's value. */
export const isRawHtmlMarkup = (value: string): boolean =>
	/^[ \t]*<[!?]/u.test(value);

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
]);

const rawHtmlImportVisitor: MdastImportVisitor<Mdast.Html> = {
	testNode: (node) => node.type === 'html' && isRawHtmlMarkup(node.value),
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
		actions.appendToParent(mdastParent, {
			type: 'html',
			value: lexicalNode.getMarkup(),
		});
	},
};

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
