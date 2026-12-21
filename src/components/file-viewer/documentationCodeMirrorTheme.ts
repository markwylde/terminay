import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { EditorView } from '@codemirror/view';
import { tags } from '@lezer/highlight';

/**
 * The Documentation editor's CodeMirror palette: fenced code blocks, source
 * mode and diff mode. MDXEditor always adds its own light theme after these
 * extensions; ours come first, so CodeMirror mounts our styles last and they
 * win. Every colour is a CSS variable from fileViewer.css, built on the
 * design-system tokens, so the editors follow the appearance as it changes
 * without being rebuilt.
 */
const keyword = 'var(--file-syntax-keyword)';
const string = 'var(--file-syntax-string)';
const number = 'var(--file-syntax-number)';
const name = 'var(--file-syntax-name)';
const type = 'var(--file-syntax-type)';
const attribute = 'var(--file-syntax-attribute)';
const punctuation = 'var(--file-syntax-punctuation)';
const comment = 'var(--file-syntax-comment)';
const text = 'var(--tds-text)';
const strong = 'var(--tds-strong)';

const documentationHighlightStyle = HighlightStyle.define([
	{ tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: keyword },
	{
		tag: [
			tags.name,
			tags.character,
			tags.macroName,
			tags.variableName,
			tags.labelName,
		],
		color: text,
	},
	{
		tag: [
			tags.propertyName,
			tags.tagName,
			tags.function(tags.variableName),
			tags.definition(tags.name),
			tags.constant(tags.name),
			tags.standard(tags.name),
			tags.namespace,
			tags.self,
		],
		color: name,
	},
	{ tag: [tags.typeName, tags.className], color: type },
	{ tag: [tags.attributeName], color: attribute },
	{
		tag: [
			tags.string,
			tags.special(tags.string),
			tags.regexp,
			tags.escape,
			tags.url,
			tags.inserted,
		],
		color: string,
	},
	{
		tag: [
			tags.number,
			tags.bool,
			tags.atom,
			tags.color,
			tags.changed,
			tags.annotation,
			tags.special(tags.variableName),
		],
		color: number,
	},
	{
		tag: [
			tags.operator,
			tags.separator,
			tags.brace,
			tags.squareBracket,
			tags.angleBracket,
			tags.punctuation,
			tags.processingInstruction,
			tags.contentSeparator,
			tags.meta,
		],
		color: punctuation,
	},
	{ tag: [tags.comment, tags.quote], color: comment, fontStyle: 'italic' },
	{ tag: tags.deleted, color: keyword },
	{ tag: tags.link, color: 'var(--tds-link)', textDecoration: 'underline' },
	{ tag: tags.strong, color: strong, fontWeight: 'bold' },
	{ tag: tags.emphasis, color: text, fontStyle: 'italic' },
	{ tag: tags.strikethrough, textDecoration: 'line-through' },
	{
		tag: [
			tags.heading,
			tags.heading1,
			tags.heading2,
			tags.heading3,
			tags.heading4,
			tags.heading5,
			tags.heading6,
		],
		color: strong,
		fontWeight: 'bold',
	},
	{
		tag: tags.invalid,
		color: 'var(--tds-error-text)',
		borderBottom: '1px dotted var(--tds-failed)',
	},
]);

const documentationEditorTheme = EditorView.theme({
	'&': { color: text, backgroundColor: 'transparent' },
	'.cm-content': { caretColor: strong },
	'.cm-cursor, .cm-dropCursor': { borderLeftColor: strong },
	'&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
		{ backgroundColor: 'color-mix(in srgb, var(--tds-info) 28%, transparent)' },
	'.cm-activeLine, .cm-activeLineGutter': {
		backgroundColor: 'rgb(var(--tds-ink) / 4%)',
	},
	'.cm-gutters': {
		backgroundColor: 'transparent',
		color: 'var(--tds-disabled)',
		border: 'none',
	},
	'.cm-panels': { backgroundColor: 'var(--tds-overlay)', color: text },
	'.cm-searchMatch': {
		backgroundColor: 'var(--tds-mark)',
		outline: '1px solid var(--tds-overlay-edge)',
	},
	'.cm-searchMatch.cm-searchMatch-selected': {
		backgroundColor: 'color-mix(in srgb, var(--tds-info) 28%, transparent)',
	},
	'.cm-selectionMatch': {
		backgroundColor: 'color-mix(in srgb, var(--tds-info) 16%, transparent)',
	},
	'&.cm-focused .cm-matchingBracket': {
		backgroundColor: 'rgb(var(--tds-ink) / 10%)',
		outline: '1px solid var(--tds-overlay-edge)',
	},
	'&.cm-focused .cm-nonmatchingBracket': {
		outline: '1px solid var(--tds-failed)',
	},
	'.cm-foldPlaceholder': {
		backgroundColor: 'transparent',
		border: 'none',
		color: 'var(--tds-second)',
	},
	'.cm-tooltip': {
		border: '1px solid var(--tds-overlay-line)',
		backgroundColor: 'var(--tds-overlay)',
		color: text,
	},
	'.cm-tooltip .cm-tooltip-arrow:after': {
		borderTopColor: 'var(--tds-overlay)',
		borderBottomColor: 'var(--tds-overlay)',
	},
	'.cm-tooltip-autocomplete > ul > li[aria-selected]': {
		backgroundColor: 'var(--tds-overlay-hover)',
		color: strong,
	},
});

export const documentationCodeMirrorExtensions = [
	documentationEditorTheme,
	syntaxHighlighting(documentationHighlightStyle),
];
