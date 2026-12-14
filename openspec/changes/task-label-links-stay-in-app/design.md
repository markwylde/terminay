## Context

`src/components/file-viewer/tasks/taskView.tsx` renders every checkbox label as
inline Markdown — `renderLabel` returns `inlineMarkdown.renderInline(label)`
with `linkify: true` — and `TaskRow` injects it with
`dangerouslySetInnerHTML`. The element carries no click handling, so an `<a>`
markdown-it or linkify produced follows its `href` against the workspace origin:
a linkified `https://example.com/x` sends the web/PWA tab away from the app, and
a relative `docs/x.md` addresses the app's own origin.

`src/components/file-viewer/preview/MarkdownPreview.tsx` already solved exactly
this for the Markdown preview (issue #778): `handlePreviewClick` intercepts
every non-fragment link, opens a credential-free http(s) link through
`openExternalUrl`, opens a resolved `file://` link through the
`terminay-open-file` event, and ignores anything else. Its own render step also
rewrites relative references to `file://` so a modifier-click cannot escape,
which is why it is safe there.

Boundary crossed: repository-provided Markdown content — here a task label —
deciding where the privileged workspace renderer navigates. Under ADR-0011 file
content is untrusted, and a rendered surface must not be able to send the
application away from itself or make it address its own origin.

The task labels are rendered by two surfaces: `TasksViewer` (a single file's
Tasks mode) and `FolderTasksViewer` (a folder's recursive task view). Both go
through `TaskRow`, so one change to `TaskRow` covers both.

## Goals / Non-Goals

**Goals:**
- A link in a rendered task label can never navigate the workspace or change its
  location, by any click.
- A credential-free http(s) link in a label opens through the same
  external-link policy a preview link uses; a middle click is intercepted like a
  primary click; a right click opens nothing and leaves the context menu alone.
- The preview keeps behaving exactly as it does today for every link it already
  acted on.

**Non-Goals:**
- Resolving a relative or project-root-relative link in a label to a project
  file. A task label is not a document with a base: the single-file Tasks view
  has no file folder or project root, and the issue's contract is that the
  workspace never navigates. A label link that is not an external URL opens
  nothing, and the row still opens its own document on a double click.
- Rewriting the label's HTML at render time. A label loads no asset, and the
  handler intercepts every non-fragment link, so there is nothing to neutralise
  at render.

## Decisions

**Share the preview's click handler from a small module.** Move
`handlePreviewClick` to `src/components/file-viewer/linkNavigation.ts` as
`handleContentLinkClick(event, options)` and import it from both
`MarkdownPreview.tsx` and `taskView.tsx`. Reusing the exact handler keeps the two
surfaces identical, which is what the issue asks for. The module imports only
`openExternalUrl`; a handler left inside `MarkdownPreview.tsx` would pull
`highlight.js` and the markdown-it plugins into the folder-task bundle for no
reason. Alternative rejected: having the task view import `MarkdownPreview`
(heavy) or writing a second, parallel handler (drifts).

**Open only a credential-free URL, and never an empty `href`.** The shared
handler parses the `href` and opens it only when it is `http:` or `https:` with
no username or password, matching `previewExternalUrls` (ADR-0197) and the
preview requirement's own "credential-free" wording, and refuses a blank `href`
outright. markdown-it renders `[x]()` as `<a href="">`, which a click resolves
to the current document URL — a reload that drops the app's route, the same
failure class through another path. Parsing rather than pattern-matching also
means a scheme the old `/^https?:/i` test let through (a credentialed URL) no
longer opens. Alternative rejected: softening the requirement to "any http(s)
link", which would leave the browser host opening a URL with credentials.

**Intercept a fragment reference in a label too.** A preview leaves a `#target`
link to the document, because the document has anchors to scroll to. A task
label has none, and the workspace reads its route out of `window.location.hash`,
so a fragment in a label would change the app's location. The shared handler
takes an `allowFragments` option — default true, as the preview uses — and the
task label passes false, so a fragment link is prevented like every other.
Alternative rejected: always allowing fragments in labels (changes the route).

**Attach the handler to the task row, on `onClick` and `onAuxClick`.** A folder
task label sits inside the open-file `<button>` — invalid HTML, and Firefox may
retarget the click to the button — while a single-file label is the row's plain
child. Wiring the row's `<li>`, a common ancestor of both, means the handler
runs whatever the browser reports as the target; where the target is the button,
`closest('a')` finds nothing and the button (type `button`) has no default
navigation, so the workspace still cannot navigate. The row passes
`localLinks: false` as well as `allowFragments: false`, so a label opens a
credential-free external link and nothing else even if a later parser change
ever produced a `file://` href; today markdown-it already refuses `file:` links.
React's `onClick` never fires for a middle click, so `onAuxClick` is needed for
the same reason it is on the preview. The handler ignores every button but
primary and middle, so a right-click does not open a link or suppress its
context menu, and it does not read modifier state, so a Ctrl/Cmd/Shift click is
intercepted like any other.

**Test the real `TaskRow`.** A `node:test` bundles `taskView.tsx` with a tiny
React stand-in (a JSX runtime returning `{ type, props }`), stubs the
design-system parts `TaskRow` does not use, calls `TaskRow` directly, reads the
row's `onClick`/`onAuxClick` and the label's rendered HTML, and drives a
synthetic anchor and click. It proves the handler intercepts each class of link
the label can produce. It cannot prove how a real browser delivers a click to an
anchor nested in a button; that is the one behaviour the unit harness does not
reach, and it is recorded under Risks.

## Risks / Trade-offs

- [A label link to the app's own origin, or an empty `href`] → the handler
  prevents the default for every link that is not a fragment, and refuses an
  empty `href`, so nothing addresses the application origin or reloads it.
- [A credentialed or otherwise non-credential-free `href`] → the URL must parse
  as credential-free `http:`/`https:` before it opens, so the app-origin and
  external-link policies agree with the preview.
- [A middle click or a modifier click escapes] → `onAuxClick` intercepts a
  middle click, and a primary click with a modifier is still a primary click, so
  `onClick` runs and prevents it.
- [A fragment reference changes the route] → labels pass `allowFragments: false`,
  so it is prevented.
- [A folder label's `<a>` is nested in the row's open-file `<button>`, which is
  invalid HTML] → the handler is on the row, so it runs for the browser's
  reported target; where a browser retargets to the button there is no `href` to
  follow and the button has no default navigation, so the workspace is safe even
  though the external link may not open in that browser. Restructuring the row's
  markup is a separate interaction change and is a non-goal here.
- [A double click on a link label] → the row's open-file gesture (a
  double-click, as the folder file header uses) returns early when the
  activation landed on a link, so the document does not also open; the link
  opens, and no new navigation is possible.
- [The folder-task bundle grows] → the shared module imports only
  `openExternalUrl`; the preview's heavy imports are not pulled in.
- [The preview's own behaviour changes] → only for an empty `href` and a
  credentialed URL, both of which it must not act on; both are now covered in
  `scripts/markdown-preview-link-navigation.test.mjs`, and every link its tests
  previously covered is unchanged.
- [Other surfaces that render Markdown links] → unchanged; the MDX runtime and
  the HTML sandbox already block navigation, and this change does not touch
  them.
- [A relative link in a label opens nothing] → intended and specified: a label
  has no base to resolve against.

## Migration Plan

Renderer-only behaviour fix, shipped in a normal release. Rollback is a revert.
No stored state changes.

## Open Questions

None. The in-force ADRs reviewed are listed in `adr.md`; none is revisited.
