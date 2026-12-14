## Why

A README that sizes or places an image with a raw HTML tag, such as `<img src="docs/screenshot.png" width="400" />`, does not show the image in Terminay. Preview prints the tag as text. The Document view either fails to open the whole file (an unquoted value like `width=40` is a parser error) or opens it but, on the first edit, rewrites every such tag in its own spelling: attributes reordered, quotes and the self-closing form changed. READMEs use `<img>` instead of `![]()` all the time, so this breaks ordinary project documentation (issue #1187).

## What Changes

- Preview renders an `<img>` tag in a Markdown file as an image. Only `src`, `alt`, `title`, `width` and `height` are kept, with sanitized values. `src` resolves and is refused exactly as a `![]()` image's is, and a tag with no usable `src` renders nothing. Comments stay hidden and every other piece of raw HTML stays escaped, as they are today.
- The Document view opens every `<img>` tag as an image, whether it is self-closing or not, quoted or unquoted, on one line or several, alone on a line, inside a paragraph or formatting, or inside an HTML block. `src` goes through the existing image loader, as it does for `![]()`. JSX expressions in `.mdx` (`src={logo}`) stay JSX.
- Saving writes each such tag back exactly as it was written. When the user resizes or edits an image, only the attributes they changed are rewritten. A tag inside a one-line run of other tags is saved as part of that JSX element, as such elements already are.
- Builds on #1186 (raw HTML comments) and #1188 (no save on open) in the same editor.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `documentation-sidebar-and-editor`: adds the requirement that HTML image tags in Markdown open as images in the Document view and are saved unchanged.
- `file-viewer`: adds the requirement that Markdown Preview renders HTML image tags as sanitized images resolved against the file's folder.

## Impact

- `src/components/file-viewer/htmlImageTag.ts` (new): the shared `<img>` tag grammar, attribute reader and dimension check.
- `src/components/file-viewer/documentationHtmlImages.tsx` (new): micromark constructs, `HtmlImageNode` and its import and export visitors, and `htmlImagePlugin`. `documentationRawHtml.tsx` shares its tokenizer helpers and format-container logic.
- `src/components/file-viewer/documentationEditorPlugins.tsx` registers the plugin. `fileViewer.css` lets an image keep its `height` and aspect ratio.
- `src/components/file-viewer/preview/MarkdownPreview.tsx`: a markdown-it inline rule for `<img>`.
- `src/components/file-viewer/documentationMarkdownCompat.ts`: stops self-closing `<img>` where the new constructs read it, and quotes unquoted values where MDX reads a tag as JSX.
- Tests: `scripts/documentation-html-images.test.mjs` (added to `npm run test:documentation` in `package.json`), `scripts/markdown-preview-local-urls.test.mjs`, `documentationMarkdownCompat.test.ts`, `documentationEditorPlugins.test.ts`, `e2e/documentation-html-images.spec.ts`, and the headless round-trip fixture.
- No new dependencies and no change to the server, IPC or file session.
