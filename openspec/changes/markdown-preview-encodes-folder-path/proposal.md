## Why

A Markdown preview opened from a folder whose name contains a quote, `<`, `>` or similar characters can show content the file never asked for: a cloned repository with a directory named `x" style="…` and a README that links an image injects attributes, or whole elements, into the app's own page (issue #753). The cause is that the preview builds `file://` URLs for relative links and images by pasting the raw folder path into the `src` and `href` attributes of HTML that is then rendered with `dangerouslySetInnerHTML`.

The same raw path also breaks ordinary links in folders whose names contain `#`, `?`, `%` or spaces, because those characters change the meaning of the URL.

## What Changes

- The Markdown preview percent-encodes every segment of the file's folder path before it joins it with a relative link or image path, so the folder name can only ever become part of one URL value.
- The encoded folder part is HTML-escaped as well; the relative part, which markdown-it has already encoded and escaped, is left as it is so it is not escaped twice.
- A link or image opened from the preview resolves to the exact folder on disk, whatever characters the folder name contains; a relative path the Markdown already percent-encoded is not encoded twice.
- A Windows drive path (`C:\…`, including a bare drive root) or share path (`\\server\share\…`) keeps its drive or server and share and its `\` separators become `/`; on any other path `\` is an ordinary character in a folder name and is encoded.
- A folder name with an unpaired UTF-16 surrogate cannot stop the preview rendering.
- A regression test renders the real preview component with hostile and URL-special folder names.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: adds "Markdown preview folder paths are URL data": a file's folder path can never add markup or attributes to a Markdown preview, and relative links resolve to that folder whatever its name contains.

## Impact

- `src/components/file-viewer/preview/MarkdownPreview.tsx` (URL rewriting for relative `src`/`href`).
- New test `scripts/markdown-preview-local-urls.test.mjs`, added to `npm run test:documentation`, which `npm run smoke` runs in CI's fast gate.
- No API, protocol, or dependency changes. The grant-tab path (`localLinks` off) is untouched.
