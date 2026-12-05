## Context

`ForgeDetailPane` (`src/forge/ForgeViews.tsx`) draws an item's body and
comments through `ForgeText`, which splits text into spans and `https` links.
Markdown markers and Gitea's attachment tags (`<img … src="attachments/<uuid>">`)
therefore appear literally (#877).

Forge data reaches the renderer through four hops: the extension's
`ForgeSourceRuntime` runs in an extension child process
(`forgeSourceChild.ts`); the extension host (`host.ts`) calls it over frames
capped at 256 KiB (`maxMessageBytes`); `ForgeService` authorizes and caches;
`ServerForgeAdapter` exposes `forge.*` protocol queries that
`client-core`'s `ForgeClient` calls. Credentials stay inside each extension
(ADR-0106 §6, ADR-0063), and an attachment on a private repository needs them.

`markdown-it` is already a dependency and renders bot replies
(`src/workspace/bots/botMarkdown.ts`) with raw HTML escaped and images
resolved to `blob:` URLs, which the renderer's CSP already allows.

## Goals / Non-Goals

**Goals:**

- Body and comments render as Markdown in every place the detail pane is
  shown (Home preview, item tab, compact page).
- Images hosted on the item's forge (Gitea attachments, GitHub user
  attachments, repository-relative paths) appear inline for local and remote
  clients alike, including Gitea attachments on private repositories. GitHub
  private-repository attachments are best effort: if GitHub refuses the token,
  the image shows as unavailable.
- No forge-supplied HTML reaches the DOM, no remote origin is contacted by the
  renderer, and no credential leaves the extension.

**Non-Goals:**

- Rendering arbitrary HTML (`<details>`, `<table>` markup, `<video>`), forge
  extensions such as mentions, issue references, emoji shortcodes, or task-list
  checkboxes. These stay as text.
- Loading images from third-party hosts.
- Caching images on the server or on disk.

## Decisions

### 1. Markdown is rendered with `markdown-it`; only `<img>` survives from HTML

`src/forge/forgeMarkdown.ts` owns a `markdown-it` instance with `html: true`
so that Gitea's `<img>` tags are tokenized, and replaces these renderers:

- `html_block` / `html_inline`: the token is split into HTML comments
  (dropped), `<img …>` tags (rendered as images, reading only `src`, `alt`,
  and `width`/`height` when they are whole numbers), other tags (dropped) and
  text. In an `html_block`, the text between tags is rendered again as
  Markdown, because a CommonMark type-7 HTML block started by a lone `<img>`
  line swallows the lines after it until a blank line. In `html_inline`, text
  never occurs (the token is one tag).
- `image`: resolved and rendered by the same image function as `<img>`.
- `link_open` / `link_close`: the target is resolved against the repository;
  a target that is not a credential-free HTTPS URL renders no anchor.

`linkify` is on. The output is set with `dangerouslySetInnerHTML` inside a
container whose click handler sends anchors to `openExternal`, as the bot
transcript does.

*Boundary:* forge text is untrusted input crossing into the renderer DOM.
Escaping is done by `markdown-it`'s own escaper on every text path, so the only
elements produced are the fixed Markdown set plus `<img>` with a `blob:` `src`.

*Alternatives:* `html: false` plus pre-processing `<img>` into `![]()` would
also rewrite tags inside code spans; DOMPurify over `html: true` output would
admit far more markup than the spec allows and is harder to reason about.

### 2. Images resolve against the repository and load only from the item's origin

A relative `src` or link target resolves against `<origin>/<owner>/<name>/`,
as the forge does (Gitea `attachments/<uuid>` →
`<origin>/<owner>/<name>/attachments/<uuid>`).
A resolved URL that is HTTPS, credential-free and on the item's origin is a
*forge image*; any other image renders as a link with its alt text. The pane
collects forge images when the body changes and asks
`environment.actions.loadImage(sourceId, reference, url, signal)` for them one
at a time. `src/App.tsx` builds that action, beside the other `ForgeActions`
(and a refusing stub in `NO_FORGE_ENVIRONMENT`): it calls
`ForgeClient.image()` and returns a `Blob`. The pane makes object URLs and
revokes them when it unmounts or the body changes. Loading one at a time keeps
one 4 MiB image body in flight, within the 8 MiB protocol frame and the 16 MiB
send queue for remote and web clients. A refresh fetches only images it has not
loaded and revokes only those that are gone. Until an image answers, its alt
text is shown with "Loading image"; on failure, "Image unavailable" as a link
to the image on the forge.

### 3. Sources fetch images; bytes cross to the host in pieces

`ForgeSourceRuntime` gains optional `image(reference, url, signal)` returning
`{ mediaType, bytes }`. The extension fetches with the same credential it uses
for the API, so the token never leaves it (ADR-0106 §6 holds). Each source
fetches only from its forge's attachment paths, so issue text cannot steer a
credentialed request elsewhere on the forge:

- Gitea: `/<owner>/<name>/attachments/` and `/attachments/` (Gitea accepts a
  token header on these web routes; checked against git.i.wylde.net: 404
  without, 200 `image/png` with).
- GitHub: `/user-attachments/assets/` and `/<owner>/<name>/assets/`.

An image can exceed the 256 KiB host frame limit. The host asks the child with a new
`forge.source.image` frame `{ sourceId, reference, url, offset }`, added to
`HOST_FRAME_KINDS` and the child's `FORGE_FRAMES`, with its own branch in
`receive()` (whose `else` today treats any other frame as `detail`).
Registration refuses an `image` that is present and not a function. The child runs
`image()` once per `(sourceId, url)`, validates it, keeps the bytes for 30
seconds (at most four entries), and answers each call with
`{ mediaType, total, data }` where `data` is base64 of at most 128 KiB from
`offset`. The host loops until it holds `total` bytes, then validates again.

*Boundary:* the extension process boundary — the host never sees a token, and
the child only ever answers with bounded, validated bytes for a URL the host
already checked.

*Alternatives:* raising `maxMessageBytes` weakens a guard every extension
relies on; returning a credentialed request for the host to perform moves
tokens across the boundary ADR-0106 keeps them behind; embedding images in
`detail()` would delay every body until all its images download.

### 4. Shared validators and URL extraction in `extension-api`

`validateForgeImageRequest(reference, url)` (HTTPS, no credentials, same
origin) and `validateForgeImage(answer)` (media type in PNG/JPEG/GIF/WebP,
matching signature bytes, ≤ 4 MiB) live in `@terminay/extension-api` and run
in the child, the host, and the service, like the detail validators. SVG is
excluded because it can carry script.

`forgeRepositoryUrl(reference)`, `resolveForgeUrl(reference, target)` and
`forgeReferencedUrls(reference, texts)` live there too. The last one extracts,
without a Markdown parser, every `src="…"`/`src='…'` attribute value and every
Markdown link or image target (`](…)` and `[x]: …` definitions) from the body
and comments, decodes HTML entities, and resolves each to a normalized URL.
It is a superset of what the renderer requests, which uses the same
`resolveForgeUrl`.

### 5. `forge.image` is a read query under detail authority

`ForgeService.image(caller, sourceId, reference, url)` requires read scope,
applies the project-claim check `detail` uses, validates the URL, then loads
the item's detail through the same 60-second detail cache and refuses a URL
not in `forgeReferencedUrls` of its body and comments. Only then does it call
the host. The image itself is not cached. `ServerForgeAdapter` exposes it as
`forge.image`, returning `{ mediaType }` as the result and the image bytes as
the frame's binary body: a JSON result travels in the frame header, which is
capped at 64 KiB, far below a screenshot. A source without `image` answers
`not-found`.

No new capability is needed: every `forge.*` operation is classified under the
`forge` capability by namespace (`server-core/src/capabilities.ts`).

*Boundary:* project authority — without the referenced-URL check a client bound
to project A could name an item it may read and the URL of a private image in
another repository on the same forge.

## Risks / Trade-offs

- [A 4 MiB image body per answer] → one image in flight per pane, under the
  8 MiB default protocol frame; the bytes never enter the 64 KiB header.
- [The referenced-URL extractor and markdown-it could disagree on an odd
  target] → both resolve through `resolveForgeUrl`; an image the server
  refuses shows as unavailable, never as a leak.
- [GitHub images hosted on `*.githubusercontent.com` in older issues are a
  different origin] → they render as links; GitHub's current
  `github.com/user-attachments` URLs are on the item's origin and load.
- [A redirect from the forge to object storage] → `fetch` follows it and drops
  the `authorization` header across origins.
- [Gitea renders some HTML (`<details>`, `<br>`, `<p align>`) that Terminay
  drops] → their text is kept; the spec admits only `<img>`.
- [GitHub may refuse a token for private `user-attachments`] → the image shows
  as unavailable; older `*.githubusercontent.com` images are links.

## Migration Plan

No stored data changes. A client talking to a server without `forge.image`
gets an error from the query and shows "Image unavailable"; the Markdown still
renders.

## Open Questions

None. ADR-0106 lists four source calls; ADR-0176 supersedes it in that part by
adding the optional `image` call.
