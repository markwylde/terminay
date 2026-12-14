## Context

Markdown has two renderers in the File Viewer.

- **Preview** (`src/components/file-viewer/preview/MarkdownPreview.tsx`) uses markdown-it with `html: false`, so raw HTML is printed as escaped text. #1186 added rules that consume `<!-- comments -->` and emit nothing. `normalizePreviewUrls` then rewrites each `src="…"`/`href="…"` in the output: it resolves relative and project-root-relative paths, drops paths that leave the project, and drops local URLs in single-file grant tabs (ADR-0160).
- **Document** (`DocumentationEditor.tsx`, MDXEditor) parses Markdown as MDX. `prepareMarkdownForMdx` self-closes void elements such as `<img src="a">` so that JSX accepts them. MDXEditor's `imagePlugin` then turns a JSX `img` into an `ImageNode`, and the editor's `imagePreviewHandler` loads its `src` through `loadImage`, which resolves it like a Markdown image (`resolveDocumentationImagePath`). Three things go wrong:
  - An unquoted value (`width=40`) is invalid JSX, and the whole document fails with "Unexpected character … before attribute value". The issue's reproduction shows this.
  - On save, MDXEditor's `LexicalImageVisitor` rebuilds the tag with `new Image()`: attributes reordered, quotes changed, `>` changed to ` />`. Since #1188 nothing is written on open, but the first edit respells every tag.
  - MDXEditor's own `html` image visitor reads `img.src`, which the DOM resolves against the page URL. That breaks relative paths, so it must never be used.

#1186 already reads `<!…>`/`<?…?>` with CommonMark's own HTML tokenizers (`documentationRawHtml.tsx`), keeps the exact source in a node, and writes it back on save. This change follows the same pattern.

## Goals / Non-Goals

**Goals:**
- `<img>` renders in Preview and Document for self-closing and open tags, quoted and unquoted values, tags across lines, relative, root-relative and web `src`, and `width`, `height`, `alt` and `title`.
- `src` goes through exactly the path each view already uses for `![]()` images.
- Saving writes each unchanged tag back byte for byte, keeps formatting around inline tags, and rewrites only what the user changed.

**Non-Goals:**
- Rendering other raw HTML in Preview, such as `<p align="center">` or `<a>`. It stays escaped.
- Byte-exact round-trip of an `<img>` in a one-line run of other tags (`<p align="center"><img src="a"></p>`, `<a href="x"><img src="b"></a>`). MDX reads that line as a JSX element, which the editor already respells on save. The image renders, and its attribute values are kept.
- A line where a tag is followed by a comment (`<img src="a" /><!-- c -->`). Since #1186 that line is a raw-markup placeholder, and it stays one.
- Percentage sizes in the Document view. MDXEditor's image takes pixels only, so such an image shows at its natural size there. The tag is still saved as written.
- Image layout in the Document view beyond size. An HTML image is laid out the way MDXEditor lays out `![]()` images.
- Changing how either view treats a `src` that does not resolve. It is handled exactly as a Markdown image's is.
- Keeping a paragraph's line breaks in the Document view. The editor joins a paragraph's lines with spaces on save, as it does for every soft line break, and a line of images that continues a paragraph is joined the same way.
- Opening an `<img>` with an MDX expression (`src={logo}`) as an image. It has no value the editor can show, so it opens as raw markup and saves as written.

## Decisions

### 1. One shared tag grammar

`htmlImageTag.ts` holds CommonMark's open-tag grammar limited to the name `img`. Unquoted values exclude `{` and `}`, so an MDX expression is never read as HTML. The module also holds the attribute reader, which decodes character references, and the dimension check (`^\d{1,6}%?$`). Preview and Document both use it, so they accept the same tags.

### 2. Preview: a markdown-it inline rule for `<img>` only, keeping `html: false`

An inline rule placed before `html_inline` matches one `<img>` tag. It emits a custom `html_img` token, not markdown-it's `image` token: that token takes `alt` from its children, and this one carries no children. The token holds `src`, `alt`, `title`, and a `width` and `height` that pass the dimension check. `src` is entity-decoded first, then normalized and checked with `md.validateLink`, the same check `![]()` uses, so `javascript:` (written plainly or as entities), `vbscript:` and `file:` are refused. A tag without a usable `src` emits nothing. The renderer escapes every value. The output then passes through `normalizePreviewUrls` unchanged, so path resolution, project containment and grant-tab rules apply to an HTML image exactly as they do to a Markdown image. A tag alone on a line is a paragraph under `html: false`, so the inline rule covers block position too. `.file-preview-markdown img` gets `height: auto` when the tag gives no height or gives a width, so a wide image scales with the pane, and `object-fit: contain` when it gives a height, so capping the width never distorts the image.

*Alternatives:* `html: true` plus a sanitizer would admit all HTML, which is a much larger trust change across the untrusted-file → renderer boundary (ADR-0011).

*Boundary:* untrusted file content → renderer DOM. Only the five allow-listed attributes cross it, as escaped values.

### 3. Document: read `<img>` as raw HTML ahead of JSX, and keep its source on an image node

- **Syntax** (`documentationHtmlImages.tsx`, registered after `jsxPlugin` so it runs first):
  - A *text* construct at `<` scans one whole tag (across line endings) and checks it against the shared grammar. It then delegates to CommonMark's `htmlText`, which `documentationRawHtml.tsx` already enables under its own name. The tag becomes an `html` mdast node with its exact text.
  - A *flow* construct takes the lines that hold only `<img>` tags and whitespace (a tag may continue onto following lines) as raw lines. Otherwise MDX's flow JSX would take them. A line that starts with a tag and goes on with text is read as a paragraph. Both kinds of line end a paragraph above them, as JSX would, and an mdast transform joins them back into it (see Review follow-ups).
- **Import.** An `html` visitor with priority above the raw-markup visitor handles a value made only of `<img>` tags and whitespace. Each tag becomes an `HtmlImageNode`, which extends MDXEditor's `ImageNode` so the existing `ImageEditor`, `imagePreviewHandler`, resize and dialog all apply. The node keeps the tag's text and the values it was read with. Only pixel sizes reach the image. Other attributes are never passed as `rest`, so `class`, `style` and `on*` stay out of the editor's DOM. At the root, the images are wrapped in a paragraph, as MDXEditor does.
- **Export.** An export visitor with priority above MDXEditor's `LexicalImageVisitor` writes the stored text when the values are unchanged. `title` compares `""` and absent as equal. If the user changed values, it rewrites only those attributes inside the stored tag, escaping `&` and `"`. Like the raw-markup export, it places an inline tag inside the formatting container shared by its neighbours (the `formattedParent` logic, now shared), so `**bold <img> text**` stays one bold run.
- **Compat.** `prepareMarkdownForMdx` stops self-closing an `<img>` the editor reads as HTML. It still self-closes one on a line that MDX reads as a run of JSX tags (a line of only tags, one of which is not `img`), and one the grammar rejects, quoting its unquoted values so the line parses.
- **CSS.** `.documentation-editor__content img` keeps `height: auto` when the tag gives no height or gives a width, so `height="20"` alone is honoured and a wide image scales, and uses `object-fit: contain` when a height is given MDXEditor writes an unset size as `inherit`, so the selectors treat that value as no size.

*Alternatives:* reading the original text from mdast positions does not work, because the visitor never sees the source string and the positions refer to prepared text. Overriding `LexicalImageVisitor` to print attributes in a fixed order would not keep quoting, spacing or the open form. A source-only placeholder like the one comments use would not render the image, and rendering the image is the point.

*Boundary:* untrusted file content → editor DOM. The image renders through `ImageEditor` with the same `src` handling as `![]()` images, local files load through the server-authorized `loadImage` (unchanged), and no other attribute is applied.

## Risks / Trade-offs

- [Risk] A text-level `<img` the grammar rejects, such as an unclosed tag, reaches JSX as it does today → it fails exactly as before. That is no regression, and source mode remains available.
- [Risk] Subclassing `ImageNode` couples to MDXEditor internals: the constructor shape, `afterCloneFrom`, and JSON. Copying the image to the clipboard yields a plain image → `@mdxeditor/editor` is pinned in the lockfile, and the headless tests cover import, export, editing and a JSON round trip.
- [Trade-off] A one-line JSX run containing `<img>` is respelled on save → documented as a non-goal. It is already true for every JSX block.

## Open Questions

None. In-force ADRs 0011 (trust boundaries), 0064 (Document is a view over the panel's own session), 0160 (single-file grants) and 0206 (only edits save) are honoured. Nothing needs superseding.

### Review follow-ups

- A line that starts with an `<img>` tag and goes on with text is read as a paragraph (micromark's `content`), as CommonMark reads it. Otherwise MDX's JSX reads the tag first and fails on an unquoted value.
- MDX's JSX ends a paragraph above a line of images and fails while deciding to, so such a line ends it too. An mdast transform (`continueParagraphs`) then joins a paragraph or a line of images that starts on the line after a paragraph, or after a line of images, back into it, through quotes and lists. Saving then adds no blank line.
- `prepareMarkdownForMdx` leaves an `<img>` open only when the editor can read it as HTML: at most 4096 characters, in the shared grammar. Any other is still self-closed for MDX. A line of tags may start with list or quote markers or end in `\r`. Quoted values, including a `>` or `x=y` inside them, are read whole.
- An unquoted value stops before a `/>` that closes the tag. Resized sizes are rounded to whole pixels before they are compared or written. Attributes added to a tag go in the order the editor lists them.
- Preview counts only the first of a repeated attribute, and drops a paragraph left empty by a tag that rendered nothing.
- CSS: an image with a `width` scales with its pane (`height: auto`). An image with only a `height` keeps that height.
