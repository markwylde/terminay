## Why

An issue or pull request opened from Home or a project's Git tab shows its
description as raw text: `## Steps`, `**bold**` and list markers appear as
typed, and an image the author attached shows as an escaped
`<img … src="attachments/…">` tag instead of the picture (issue #877). The
forge itself shows that body formatted, so Terminay's view of the same item is
harder to read than the browser's and hides the screenshots that usually
explain the issue.

The body is plain text today because the forge sources only supply text, and
the detail pane was specified to show it "as plain text with links". Attached
images live on the forge behind the same credentials as the API, so the
renderer cannot load them itself.

## What Changes

- The item detail pane renders an item's body and its recent comments as
  Markdown: headings, emphasis, lists, quotes, code, tables and links. Raw HTML
  is still never rendered as HTML: comments are hidden, an `<img>` tag is read
  as an image, and other tags are left out with their text kept. Relative
  links resolve against the repository.
- An image whose URL resolves to the item's own forge origin (a Gitea
  attachment, a GitHub user attachment, a relative path) is fetched through
  the item's forge source with that source's credentials and shown inline. An
  image on any other origin is not loaded; it is shown as a link to open
  through the guarded external-link path.
- Forge sources gain an optional `image(reference, url, signal)` call that
  returns one image's bytes and type. The Gitea and GitHub built-in sources
  implement it. A source without it shows its images as links.
- The forge protocol gains a `forge.image` query, under the same authority as
  `forge.detail`, that returns one bounded image (PNG, JPEG, GIF or WebP, at
  most 4 MiB) only when the item's body or comments refer to it, and each
  source fetches only from its forge's attachment paths.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-requests-and-issues`: the item detail pane shows the body and comments
  as Markdown with inline forge images, instead of plain text with links.
- `forge-sources`: the runtime gains the optional `image` call (registration),
  image requests fall under forge authority, the service and protocol offer
  `forge.image`, and answers are bounded.

## Impact

- `packages/extension-api/src/forge.ts` — `ForgeSourceRuntime.image`, image
  validation.
- `packages/server-core/src/extensions/` — `forge.source.image` frame between
  host and child, carried in bounded chunks under the host's message limit.
- `packages/server-core/src/forge/` — `ForgeService.image` and the
  `forge.image` operation (covered by the existing `forge` capability).
- `packages/client-core/src/forgeClient.ts` — `image()`.
- `extensions/gitea`, `extensions/github` — `image()` implementations.
- `src/forge/` — a Markdown renderer for forge text, image loading in the
  detail pane, styles; `src/App.tsx` — the `loadImage` forge action.
- ADR-0176, superseding ADR-0106 in part.
- No new dependency: `markdown-it` is already used for bot replies.
