## Context

`DocumentationEditor` renders MDXEditor with `createDocumentationEditorPlugins()`. MDXEditor's core plugin registers its micromark syntax extensions `mdxJsx()`, `mdxMd()` and a comment construct; `jsxPlugin` then registers `mdxjs()`. micromark puts a later extension's constructs for the same character in front of earlier ones, so at `<` the MDX JSX construct runs first. On `<!` or `<?` it does not decline: it throws a `VFileMessage`, which MDXEditor reports through `onError` as "Editor parser error", and the document never loads. `mdxMd()` also disables CommonMark's own `htmlFlow` and `htmlText` constructs by name. MDXEditor's comment construct maps to no mdast node, so even if it ran, the comment would be dropped on save.

`prepareMarkdownForMdx` already rewrites the two other plain-Markdown shapes MDX rejects (HTML void elements and autolinks) before the editor parses; it scans line by line and skips code.

The Preview view (`MarkdownPreview.tsx`) uses markdown-it with `html: false`, so a comment is escaped and shown as text.

Boundary crossed: none new. All work stays in the renderer's workspace bundle (ADR-0047, ADR-0064); file content stays untrusted (ADR-0011): the placeholder renders the markup as text, never as HTML, and the Preview keeps `html: false`.

## Goals / Non-Goals

**Goals:**
- A Markdown document containing `<!-- … -->`, `<!DOCTYPE …>`, `<![CDATA[ … ]]>` or `<? … ?>`, in block or inline position, opens in Document without a parser error.
- That markup survives a save round-trip byte-for-byte.
- Preview hides HTML comments.

**Non-Goals:**
- Editing a comment's text in the rich text surface (source mode does that).
- HTML that MDX rejects for other reasons (unquoted attribute values, unclosed elements, unknown inline elements). These fail with different messages and need a different approach.
- Rendering raw `<img>` and other tags in Preview (#1187).
- Stopping a document from being written when it is only opened (#1188).
- `.mdx` documents. The Document view parses them with the same plugin list, so they open too, but MDX itself has no HTML comments: the isolated MDX compiler rejects them and the preview shows its diagnostic under "Preview error containment". That is correct MDX behaviour.

## Decisions

**Recognise `<!`/`<?` markup with CommonMark's own HTML constructs, placed in front of the JSX parser.** A realm plugin listed after `jsxPlugin` adds a micromark extension whose flow and text constructs at `<` first check (with `effects.check`) that the next character is `!` or `?`, then delegate to `micromark-core-commonmark`'s `htmlFlow` / `htmlText` tokenizers. Those already implement CommonMark's comment, declaration, CDATA and processing-instruction rules, including multi-line blocks and the "rest of the closing line" rule, and their tokens already map to mdast `html` nodes in `mdast-util-from-markdown`. The constructs get their own names so `mdxMd()`'s name-based disable does not remove them, and the flow construct forwards `htmlFlow`'s `resolveTo` and `concrete` and runs the delegate with the parser's own `this`, so a comment can interrupt a paragraph. When the text construct sees `<!` or `<?` that `htmlText` rejects (an unclosed `<!--` inside a paragraph, `a <! b`), it emits the `<` as literal text instead of letting the JSX parser throw on it. `micromark-core-commonmark` becomes a direct dependency at the version MDXEditor already resolves, with `micromark-util-types` for its types. A tag (`<div>`, `<details>`) never passes the check and still reaches the JSX parser, so existing rich JSX editing is unchanged. Rejected: rewriting comments to MDX `{/* */}` before parsing and back after export (cannot tell a converted comment from an author's MDX comment in `.mdx`); `suppressHtmlProcessing` (turns off JSX for every document); a regex pre-pass hiding comments (fragile around code and multi-line comments, which the CommonMark tokenizer already gets right).

**Keep what JSX would throw on as raw lines.** Two shapes reach MDX's JSX parser before any text construct can step in. A line that starts with `<!`/`<?` that `htmlFlow` rejects (`<!- note ->`, `<![if !IE]>`) is kept as a one-line raw block. And MDX's JSX block parser reads tags that follow each other on a line without returning to micromark, so `<p align="center"><!-- logo -->Hello</p>` reaches its tag parser: a flow construct that checks the line for `<!`/`<?` straight after a `>` keeps that line as raw markup, and when the line leaves an element open (the usual centred badge block) the whole block up to the next blank line, so its closing tag stays with it. Such a block loses rich JSX editing but opens and saves byte-for-byte; any other HTML block is unchanged.

**A read-only Lexical decorator node holds the exact source.** `RawHtmlNode` stores the markup string and whether it was inline. An import visitor matches mdast `html` nodes whose value, after up to three columns of indentation that `htmlFlow` keeps, starts with `<!` or `<?` (so MDXEditor's own `html` visitors for `<img>` and `<u>` are untouched); an export visitor emits an mdast `html` node with the same value, which `mdast-util-to-markdown` writes verbatim. Whether it is inline is read from the mdast parent: inside a phrasing parent (paragraph, heading, emphasis, link, table cell, inline JSX, text directive) it is inline, otherwise a block, which keeps list items, quotes and admonitions valid Lexical trees. The node renders the markup as text in a muted monospace chip that wraps (`pre-wrap`, breaking long words) and sizes in `em`, so it follows the canvas's zoom and never scrolls sideways; a reader sees the comment is there and can select and delete it like any other decorator, and the lossless-source requirement's "structured placeholder" applies. Rendering it as text (not `innerHTML`) keeps file content inert.

**Keep formatting around inline markup.** Lexical stores bold, italic and the like as flags on text nodes, and MDXEditor's text export continues a format only while the parent's last mdast child is that format's container. The export visitor appends the markup inside the containers that the text on both sides shares, so `*a <!-- c --> b*` is not saved as `*a* <!-- c --> *b*`.

**Skip markup interiors in `prepareMarkdownForMdx`.** The rewrite already treats fences and code spans as opaque. Comments (including `<!-->`), CDATA, processing instructions and declarations join them. An unclosed opener is carried to later lines only when it starts a line, as an HTML block does; inside a paragraph CommonMark reads it as text, so only the opener is skipped, so `<!-- <br> -->` or `<!-- <https://x> -->` is not altered on save. Code spans and markup are matched in one left-to-right pass, so a backtick inside a comment or `` `<!--` `` inside code is read as the CommonMark parser reads it.

**Preview drops comments with markdown-it rules, keeping `html: false`.** A block rule before `html_block` consumes a comment that starts a line, through the line that closes it, only when nothing but whitespace follows the close; a line holding only comments is one block, and text after a multi-line comment starts its closing line again so it renders; otherwise the line falls to a paragraph, where an inline rule before `html_inline` consumes the comment and emits nothing, so `<!-- note --> visible` still shows `visible`. An unclosed `<!--` is left as text. Other raw HTML keeps today's escaped rendering. Turning on `html: true` was rejected: it changes how every raw HTML block is split and needs a sanitizer decision that belongs to #1187.

**Test through the editor's real plugin list, headlessly.** A `node:test` bundles a fixture with esbuild that initialises MDXEditor's `corePlugin` plus `createDocumentationEditorPlugins()` in a `Realm`, imports Markdown into a headless Lexical editor with `importMarkdownToLexical`, and exports with `exportMarkdownFromLexical` — the same calls MDXEditor makes. On the unchanged code it throws the issue's exact error. The E2E opens a seeded `.md` with comments in Document and Preview and checks the file after an edit.

## Risks / Trade-offs

- [A future MDXEditor upgrade changes extension order or node names] → the headless test runs the real plugin list, so it fails on upgrade rather than in users' hands.
- [`htmlFlow` condition 2–5 blocks run to the line holding the end marker] → this is CommonMark behaviour: text after `-->` on the same line belongs to the HTML block. The round trip keeps it verbatim.
- [An unterminated `<!--` swallows the rest of the document as one block] → also CommonMark behaviour (GitHub does the same); it is preserved verbatim and editable in source mode.

## Migration Plan

Renderer-only fix shipped in a normal release. Rollback is a revert. No stored state changes.

## Open Questions

None.
