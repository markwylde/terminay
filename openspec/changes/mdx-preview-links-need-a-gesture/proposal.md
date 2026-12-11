## Why

Previewing an `.mdx` file from a repository you do not trust can open attacker pages in your default browser, one after another, without you clicking anything. It can also make Terminay fetch any URL with the app's cookies and put up a save prompt, again with no click. The MDX preview guest posts `open-external` and `download` messages whenever its script likes, and the host only checks that the URL starts with `http:` or `https:` (#1016). The HTML file preview already refuses this: its `previewLinkToOpen` check needs a user gesture, rejects URLs with credentials and opens at most one link a second.

## What Changes

- The MDX preview host honours an `open-external` or `download` request only when the user's latest gesture was inside that preview, only for a credential-free HTTP or HTTPS URL of at most 4096 characters, and at most one request per gesture: after one is honoured, the preview's next link or download is dropped for 6 seconds. Everything else is dropped without a diagnostic.
- A gesture elsewhere in Terminay (opening the file, typing in the Documentation editor, a terminal) does not count for the preview.
- Both messages go through the same URL check as the HTML preview's links, so the two previews cannot drift apart.
- The host's download fetch, shared by the File Viewer preview and the Documentation editor, sends no cookies, HTTP authentication or referrer.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mdx-browser-runtime`: adds the requirement that a preview's external-link and download requests need a gesture in that preview, a credential-free web URL and one action per gesture, and that the host's download request carries no Terminay credentials; the desktop download prompt scenario is limited to downloads the user started.

## Impact

- `src/components/file-viewer/preview/htmlPreviewLinks.ts`: the URL check is split out of `previewLinkToOpen` so both previews share it.
- New `src/components/mdx-preview/previewGesture.ts`: decides whether the live user activation came from the preview frame.
- `src/components/mdx-preview/PreviewController.ts` and `MdxPreview.tsx`: gate `open-external` and `download`; the rate-limit state survives controller rebuilds.
- `src/components/mdx-preview/previewDownload.ts`: one anonymous `fetchPreviewDownload` used by `LiveMdxPreview.tsx` and `DocumentationEditor.tsx`, which stops reading a body once it passes 16 MiB.
- Tests in `PreviewController.test.ts`, `previewGesture.test.ts`, `previewDownload.test.ts`, `htmlPreviewLinks.test.ts`.
- New ADR-0197 and its index row.
