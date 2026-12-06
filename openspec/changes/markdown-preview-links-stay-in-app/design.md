## Context

`src/components/file-viewer/preview/MarkdownPreview.tsx` renders Markdown with markdown-it (`html: false`), rewrites relative `src`/`href` to `file://<folder>/<relative>` when local links are allowed, and renders the result with `dangerouslySetInnerHTML`. Its click handler intercepts a link only in three cases: a credential-free http(s) link is opened externally, a grant tab (local links off) blocks the click, and a `file://` link is turned back into a path and dispatched as `terminay-open-file`. Anything else — most commonly a project-root-relative `/docs/x.md` in a README — falls through to the browser, which follows the href against the workspace origin and navigates the app to the server's 404 (issue #778).

Boundary crossed: repository-provided Markdown content deciding where the privileged workspace renderer navigates, and where it loads an asset from. Under ADR-0011 file content is untrusted, and a preview must not be able to send the application away from itself or make it address its own origin. The MDX preview already lives under the equivalent rule (`mdx-browser-runtime`, "Navigation, link, form, and popup governance"), and a grant tab under ADR-0160.

`PreviewViewer` computes `basePath` from the file path and is rendered by `FilePanel`, which already holds the panel's `projectRoot` and uses it for every file operation.

## Goals / Non-Goals

**Goals:**
- A link in the File Viewer Markdown preview can never navigate the workspace, by any click.
- A project-root-relative link or asset resolves and loads within the project root, not from the application origin.
- Relative and `file://` links keep working; external links keep using the external-link policy; fragments keep scrolling.

**Non-Goals:**
- Confining a scheme'd or protocol-relative reference (an `https:` or `//host` image). It is left to the browser exactly as today; only fragment and scheme detection change.
- Changing which links count as external.
- Replacing the regex rewrite with a DOM or renderer-rule approach.

## Decisions

**Rewrite `src`/`href` at render time, resolve with the URL parser, check the decoded path, and prevent the default for every non-fragment click.** `normalizePreviewUrls` rewrites a relative reference against the file's folder URL and a leading `/` against the project-root URL. It keeps the rewrite only when the *decoded* path, with `.`/`..` applied, is strictly inside the project root — so a `%2F`-smuggled separator or a `%2e%2e` climb, which the URL parser leaves encoded, is caught the way the click handler's `decodeURIComponent` and the server gateway will read it. A reference that leaves the root, or that names the root folder itself, is neutralised: a link becomes an inert `#` and an asset loses its attribute, so neither the browser can fetch it from the application's own origin nor a modifier-click can navigate there. When local links are off (a grant tab, ADR-0160) a project reference is neutralised the same way, because its neighbouring file is not reachable. A scheme, a fragment, or `//host` is left to the browser as today. `event.preventDefault()` runs for every non-fragment link, and the handler ignores any button other than primary or middle, so a right-click cannot open a link or suppress its menu. The handler is wired to `onClick` and `onAuxClick`, because React's `onClick` never fires for a middle click. Alternatives rejected: click-time only (a modifier-click still escapes); rendering a resolvable link as `#` (loses the real target for a user copying the link); hand-rolled segment arithmetic on the raw reference (the URL parser already normalises raw `..` and percent-encoding, and a decoded-segment pass covers the encoded form).

**A leading `/` resolves against the project root, as the documentation editor's images already do.** `resolveDocumentationImagePath` treats a leading `/` as the project root. The preview follows the same convention, so `/docs/x.md` in a nested file opens the repository's file rather than one beside the Markdown. The root is the panel's `projectRoot` — the folder root every other panel file operation already validates against — passed down `FilePanel` → `PreviewViewer` → `MarkdownPreview`. A link-relevant consequence: an existing convention is "the project root the panel sees", which for a project pinned at a monorepo subdirectory is that subdirectory, not the repository root; the "as GitHub renders a README" reading holds only when the project root is the repository root.

**Reuse the folder-path encoding.** Root-relative rewriting uses the same `folderUrlPath`/`escapeHtml` helpers, so a project or folder name containing quotes, `<`, `>`, `#`, `?`, `%` or a space still cannot inject markup or change the resolved target. `htmlUnescapeAttribute` decodes markdown-it's entities before the URL parser sees the reference, so `a&amp;b.md` resolves to `a&b.md` and is not double-decoded.

**`.md`/`.mdx` links land in the same presentation as the MDX preview.** A preview link dispatches `terminay-open-file` with no named mode; the presentation rule already sends a Markdown or MDX file to Documentation, so a project document link opens in Documentation exactly as the MDX runtime's `open-document` does. A non-Markdown target opens in its default presentation, which the MDX runtime does not express because it only routes `.md`/`.mdx`.

**Test the real component.** A `node:test` bundles `MarkdownPreview.tsx` with a tiny React stand-in (a `useMemo` that calls its factory and a JSX runtime that returns `{ type, props }`), renders it, reads the click handler off the element, and drives it with a synthetic anchor and click event. Unlike `scripts/markdown-preview-local-urls.test.mjs`, which renders static markup, it can drive a click, so it is what proves the workspace would no longer navigate; the two harnesses are kept because one asserts rendered HTML and the other asserts click routing.

## Risks / Trade-offs

- [A reference that climbs out of the project] → its decoded, `..`-resolved path is checked, so `/../x`, a `%2F`-smuggled separator and a root-only `/` are all neutralised: a link becomes an inert `#` and an asset loses its attribute, so nothing opens and nothing is fetched.
- [A project root with URL-special characters] → the same `folderUrlPath` encoding the folder rewrite already uses and is already tested for, plus `escapeHtml` on the resolved URL.
- [A relative reference whose folder does not textually match the project root] → the `/private` macOS alias is dropped on both sides before comparison, as the file gateway already does; a drive-letter case difference is ignored.
- [A scheme'd or protocol-relative asset still reaches the network] → unchanged from today; this change does not widen it, and the app-origin form (`/path`) is now the case that no longer loads.
- [Other preview surfaces have their own link handling] → unchanged; the MDX runtime and the HTML sandbox already block navigation.

## Migration Plan

Renderer-only behaviour fix, shipped in a normal release. Rollback is a revert. No stored state changes.

## Open Questions

None. The in-force ADRs reviewed are listed in `adr.md`; none is revisited.
