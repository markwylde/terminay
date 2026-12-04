## Context

`MarkdownPreview` renders Markdown with markdown-it (`html: false`) and then, when local links are allowed, rewrites every relative `src`/`href` in the rendered HTML to `file://<basePath>/<relative>` with a regular expression. The result goes into `dangerouslySetInnerHTML` on an element in the workspace renderer. markdown-it already percent-encodes and HTML-escapes the relative part; `basePath` (the file's folder on the client) is inserted raw. The click handler turns a `file://` href back into a path with `decodeURIComponent(new URL(href).pathname)` and dispatches `terminay-open-file`.

Boundary crossed: file-system content (folder names from a cloned repository) entering the privileged workspace renderer's DOM. Under ADR-0011 file content is untrusted; under ADR-0042 Markdown previews never run file-provided content.

## Goals / Non-Goals

**Goals:**
- A folder name can never add attributes or elements to the preview.
- A relative link or image resolves to the exact file on disk for any folder name, including `#`, `?`, `%`, spaces and quotes.
- Paths that already work (POSIX folders, Windows drive paths, already-encoded relative links) resolve exactly as before.

**Non-Goals:**
- Changing which links are treated as relative, or the grant-tab behaviour (`localLinks` off).
- Replacing the regex rewrite with a DOM or markdown-it renderer rule. The regex has no word boundary (`data-src` would match) and leaves `//host/x` as a protocol-relative URL; markdown-it produces neither from Markdown with `html: false`.
- The `/C:/…` leading slash the click handler passes on for Windows paths, which predates this change.
- Other `file://` builders (`toFileUrl` in `FolderPanel.tsx`, the image and PDF `src` in `PreviewViewer.tsx`). They are React props, not HTML strings, so they cannot inject markup; their `#`/`?` handling is a separate bug.
- The existing "Relative Markdown asset" claim that assets stay within the server-authorized content path; `../` confinement is not changed here.

## Decisions

- **Percent-encode each folder segment with `encodeURIComponent`.** Splitting on `/` and encoding each segment turns every character that is special in HTML (`"`, `<`, `>`, `&`) or in a URL (`#`, `?`, `%`, space) into a `%XX` escape, which `decodeURIComponent` in the click handler reverses exactly. Alternative: HTML-escape only. Rejected: it stops the injection but leaves `#`/`?`/`%` breaking the link.
- **Treat `\` as a separator only on a Windows drive path.** A path starting with a drive letter (`C:\` or `C:/`) is split on both `/` and `\`, its drive is kept unencoded, and segments are joined with `/`: `file:///C:/a/b` parses to pathname `/C:/a/b`, the same path the old `file://C:\a\b` produced, so Windows behaviour does not change. On any other path `\` is a legal character in a folder name and is encoded as `%5C`, so it round-trips. Alternative: always split on `\`. Rejected: it would change which folder a POSIX link resolves to.
- **Treat a Windows share (`\\server\share\dir`) like a drive path.** It is split on both separators and written as `file:////server/share/dir/`, which is what the old `file://\\server\share\dir` parsed to, so network-share and WSL previews keep working. A bare drive (`C:`, a README at a drive root) is recognized as a drive too.
- **Replace unpaired UTF-16 surrogates with U+FFFD before encoding.** `encodeURIComponent` throws on them, NTFS allows them in names, and the rewrite runs during render; a throw would take down the file viewer. Such a link may not open, but the preview renders.
- **Leave the markdown-it relative part as it is.** markdown-it has already normalized and escaped it; encoding it again would double-encode `%20`.
- **HTML-escape only the encoded folder part** as a second, independent guard. The relative part is already HTML-escaped by markdown-it; escaping the whole URL would turn `&amp;` into `&amp;amp;` and open the wrong file.
- **Test the real component.** The test (run from the repository root, like every `npm` test script) bundles `MarkdownPreview.tsx` with esbuild and renders it with `react-dom/server`, so it checks the exact HTML handed to `dangerouslySetInnerHTML`, then resolves each URL the way the click handler does.

## Risks / Trade-offs

- [A path segment that is already percent-encoded on disk, e.g. a folder literally named `a%20b`] → it is encoded to `a%2520b` and decodes back to `a%20b`, which is the correct on-disk name.
- [Regex-based HTML rewriting stays fragile] → acceptable because markdown-it with `html: false` produces regular attribute syntax; out of scope to replace here.
