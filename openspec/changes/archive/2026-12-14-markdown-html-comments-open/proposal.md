## Why

Opening a Markdown file that contains an HTML comment shows a red "Editor parser error: … Unexpected character `!` (U+0021) before name …" banner instead of the document (issue #1186). HTML comments are ordinary in READMEs and product docs (`<!-- TODO -->`, badge markers, generated-section fences), so a common file cannot be read in the Document view at all. The Preview view shows the comment as literal text instead of hiding it.

The Document view's MDXEditor parses `.md` as MDX. MDX has no HTML comments, declarations, CDATA or processing instructions: every `<!…>` and `<?…?>` reaches the JSX tag parser, which rejects the whole document. MDXEditor's own comment handling sits behind its JSX parser and, where it does run, drops the comment, so a save would lose it.

## What Changes

- The Document view parses HTML comments (`<!-- … -->`), declarations (`<!DOCTYPE html>`), CDATA sections and processing instructions (`<?…?>`) as raw HTML markup, in block and inline position, ahead of the JSX parser.
- Each one is shown in the rich text surface as a quiet, read-only placeholder carrying its exact source, and is written back byte-for-byte on save. Source mode edits it as text.
- The Markdown compatibility rewrite (void-element self-closing and autolink rewriting) leaves the inside of that markup untouched, so it survives a save unchanged.
- The Markdown Preview renders nothing for an HTML comment, as a browser and GitHub do; other raw HTML keeps today's escaped rendering.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `documentation-sidebar-and-editor`: a Markdown document containing HTML comments or other `<!`/`<?` markup opens in the Document view and round-trips it unchanged.
- `file-viewer`: a new requirement that the Markdown Preview does not display HTML comments.

## Impact

- `src/components/file-viewer/documentationRawHtml.tsx` (new) — micromark construct, Lexical node, import/export visitors and realm plugin.
- `src/components/file-viewer/documentationEditorPlugins.tsx` — registers the plugin after `jsxPlugin`.
- `src/components/file-viewer/documentationMarkdownCompat.ts` — skips comment interiors.
- `src/components/file-viewer/preview/MarkdownPreview.tsx` — drops HTML comments.
- `src/components/file-viewer/fileViewer.css` — placeholder styling.
- Tests: `scripts/documentation-raw-html.test.mjs` (new, headless round-trip through the editor's real plugin list), `src/components/file-viewer/documentationMarkdownCompat.test.ts`, `scripts/markdown-preview-local-urls.test.mjs`, `e2e/markdown-opens-documentation.spec.ts`.
- `package.json`: `micromark-core-commonmark` (already installed through MDXEditor) becomes a direct dependency, with `micromark-util-types` for its types.
- No API, protocol or persistence changes. `.mdx` files open in Document too, but MDX has no HTML comments, so their isolated preview reports the comment as a compile error. Out of scope: HTML that is valid Markdown but invalid JSX for other reasons (unquoted attribute values, unclosed `<p>`), and raw `<img>` presentation (#1187).
