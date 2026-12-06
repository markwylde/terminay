## Why

Clicking a link in a Markdown preview whose target is neither an http(s) URL nor a `file://` URL navigates the whole workspace window: the renderer leaves the app and lands on the server's 404. A README link such as `[guide](/docs/x.md)` — an ordinary project-root-relative link — is the common case (issue #778).

The click handler only intercepts links it already knows how to route, so anything else falls through to the browser's default navigation.

## What Changes

- A Markdown preview never navigates the workspace. Every link is intercepted: a fragment link stays in the rendered document, a credential-free HTTP or HTTPS link uses the normal external-link policy, a link that resolves to a project file opens in the panel, and any other link (a `mailto:` link, a protocol-relative `//host/x` link, a link that climbs out of the project) is ignored.
- A link or asset that begins with `/` (project-root-relative, as GitHub renders a README) resolves against the project root rather than the application origin. A reference relative to the file's folder keeps resolving as it does today.
- Root-relative references are rewritten to a `file://` URL when the preview renders, so a modifier-click or middle-click cannot escape the app either; the click handler also runs on a middle-click.
- The preview drops a file link's fragment (`/docs/x.md#install` opens `x.md`, it does not scroll to `#install`), matching the relative-link behaviour.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: a rendered Markdown preview never navigates the application, routes a project-root-relative link through the app, and confines a link to the project root.

## Impact

- `src/components/file-viewer/preview/MarkdownPreview.tsx` — click handling and render-time URL rewriting.
- `src/components/file-viewer/modes/PreviewViewer.tsx`, `src/components/file-viewer/FilePanel.tsx` — pass the panel's project root to the preview.
- `scripts/markdown-preview-link-navigation.test.mjs` (new) — renders the real component and drives its click handler; added to `npm run test:documentation`.
- `src/components/file-viewer/grantTab.test.ts` — updated for the new click-handling shape.
- `scripts/markdown-preview-local-urls.test.mjs` — root-relative resolution and confinement expectations.
- No API, protocol, or dependency changes.
