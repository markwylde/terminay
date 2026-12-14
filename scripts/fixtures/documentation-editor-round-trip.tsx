/**
 * Runs Markdown through the Documentation editor's real plugin list the way
 * MDXEditor does — corePlugin then the editor's own plugins initialised in a
 * Realm, `importMarkdownToLexical` into a Lexical editor, then
 * `exportMarkdownFromLexical` — without a DOM, so a node test can see exactly
 * what the Document view would parse and save.
 */
import * as mdxEditor from '@mdxeditor/editor';
import { Realm } from '@mdxeditor/gurx';
import { $getRoot, createEditor } from 'lexical';
import { createDocumentationEditorPlugins } from '../../src/components/file-viewer/documentationEditorPlugins';
import { prepareMarkdownForMdx } from '../../src/components/file-viewer/documentationMarkdownCompat';

export { rewriteImgTag } from '../../src/components/file-viewer/documentationHtmlImages';

// MDXEditor's own default, which the Documentation editor does not override.
const toMarkdownOptions = { listItemIndent: 'one' } as const;

// biome-ignore lint/suspicious/noExplicitAny: the cells used here are exported but undeclared.
const editorInternals = mdxEditor as any;

export function roundTrip(markdown: string): string {
	return open(markdown).exported();
}

/** The Lexical tree the Document view builds for `markdown`, as JSON. */
export function imported(markdown: string): SerializedRoot {
	return open(markdown).tree;
}

type SerializedRoot = ReturnType<
	ReturnType<ReturnType<typeof createEditor>['getEditorState']>['toJSON']
>['root'];

function open(markdown: string): {
	exported: () => string;
	tree: SerializedRoot;
} {
	const realm = new Realm();
	const plugins = [
		editorInternals.corePlugin({
			initialMarkdown: '',
			onChange() {},
			onBlur() {},
			onError() {},
			toMarkdownOptions,
			trim: false,
			iconComponentFor: () => null,
			translation: (_key: string, fallback: string) => fallback,
			contentEditableClassName: '',
			placeholder: '',
			spellCheck: false,
			autoFocus: false,
			readOnly: false,
			suppressHtmlProcessing: false,
			suppressSharedHistory: true,
			additionalLexicalNodes: [],
			lexicalEditorNamespace: 'round-trip',
		}),
		...createDocumentationEditorPlugins(),
	];
	for (const plugin of plugins) plugin.init?.(realm);
	const value = <T,>(cell: unknown): T => realm.getValue(cell as never) as T;
	const editor = createEditor({
		namespace: 'round-trip',
		nodes: value(editorInternals.usedLexicalNodes$),
		onError(error) {
			throw error;
		},
	});
	editor.update(
		() => {
			editorInternals.importMarkdownToLexical({
				root: $getRoot(),
				markdown: prepareMarkdownForMdx(markdown),
				visitors: value(editorInternals.importVisitors$),
				mdastExtensions: value(editorInternals.mdastExtensions$),
				syntaxExtensions: value(editorInternals.syntaxExtensions$),
				jsxComponentDescriptors: value(editorInternals.jsxComponentDescriptors$),
				jsxKindMismatchPolicy: 'source',
				directiveDescriptors: value(editorInternals.directiveDescriptors$),
				codeBlockEditorDescriptors: value(
					editorInternals.codeBlockEditorDescriptors$,
				),
				defaultCodeBlockLanguage: '',
			});
		},
		{ discrete: true },
	);
	const tree = editor.getEditorState().toJSON().root;
	const exported = (): string => {
		let markdownOut = '';
		editor.getEditorState().read(() => {
			markdownOut = editorInternals.exportMarkdownFromLexical({
				root: $getRoot(),
				visitors: value(editorInternals.exportVisitors$),
				jsxComponentDescriptors: value(editorInternals.jsxComponentDescriptors$),
				toMarkdownExtensions: value(editorInternals.toMarkdownExtensions$),
				toMarkdownOptions,
				jsxIsAvailable: true,
			});
		});
		return markdownOut;
	};
	return { exported, tree };
}
