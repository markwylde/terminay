## Context

**How attachments reach the client.** A message attachment arrives through `bots.messages.attachment` (`BotMessagesClient.attachment`, `packages/client-core/src/botMessages.ts`), which returns `{ mime, bytes }`. The server sniffs the type again from the bytes on every read (`botAttachmentType`, `packages/protocol/src/botMessages.ts`). It recognises only PNG, JPEG, GIF, WebP and some audio and video formats. Everything else, including Markdown, SVG, PDF and HTML, arrives as `application/octet-stream`.

**How Chat shows them.** `BotTranscript.tsx` is used by `BotChat`, `BotThreadPanel` and `BotSessionsPanel`.
- Images appear inline. `threadModel.ts` and `AgentText` append `![name](bot-attachment:<id>)` and render it through `botMarkdown.ts` with `dangerouslySetInnerHTML`.
- Video and audio appear as players.
- Every other attachment appears as a `FileChip`, whose click calls `saveDownload`.

**How saves work.** On Desktop, `saveDownload` runs the streamed host save of ADR-0130. `HostFileSaves` holds one registry per server UI document, owned by its `ServerUiBinding` in `electron/serverUiHost.ts`. That file handles `file.save.*` and disposes the registry on reload, crash, server switch, close and quit. In a browser client, `saveDownload` uses an anchor download. Either way it returns a boolean. `BotFilesView` also uses it.

**The file viewer's Preview.** `PreviewViewer` takes a `FileInfo`, text, a source URL and `readOnly`. Read-only turns off local links and HTML resources. It renders:
- Markdown, sanitised.
- Images, with SVG drawn through `<img>`, so its script never runs.
- PDF through pdf.js, page 1 only.
- HTML in the app-view sandbox proxy: an opaque-origin frame with no network and no authority (ADR-0038, ADR-0042).

`detectPreviewKind` is case-sensitive. It also covers raster formats such as `.bmp` and returns `text` for non-binary files, so it cannot be reused unchanged.

**Home tabs.** Bot Chat lives in Home. Home tabs are descriptors (`homeTabs.ts`), restored from localStorage only through `parseHomeTabId` (ADR-0040).

**Notifications.** The Notifications list draws `TerminalActivityOverviewItem` rows. It merges one client-local source, server-upgrade notices, which are prepended. Rows have only activate and dismiss.

**Reveal.** `os.reveal { token }` is defined in the protocol. Its token is validated with the generic `ID` pattern, and `electron/main.ts` throws for it.

## Goals / Non-Goals

**Goals:**

- One click on a previewable attachment (Markdown, image including SVG, PDF, HTML) shows it in a read-only Home tab, with the same sandbox guarantees as a project preview.
- Keep Save As one click away: a download control on the chip and in the tab.
- After a Desktop save of an attachment, offer Show in Finder, Explorer or Files, and Open in browser or Open, without the renderer learning the path and without letting a bot hand the user a one-click launcher.

**Non-Goals:**

- Text, JSON or source attachments. They have no Preview mode and stay download-only.
- Video and audio. They already play inline.
- Network or sibling resources for HTML attachments.
- Restoring preview tabs after a restart.
- Notifications for saves other than message attachments, and for remote browser clients.
- Changing server attachment storage or sniffing.
- Rendering every page of a PDF. The tab inherits `PdfPreview`.

## Decisions

### 1. The preview kind comes from the name; the content is checked in the tab

`attachmentPreviewKind(name, mime)` in `botsModel.ts` decides the kind:
- A sniffed raster image MIME gives `image`, whatever the name.
- Otherwise the lowercased extension decides, from an explicit allowlist:
  - `.md`, `.markdown`, `.mdx` give `markdown`.
  - `.svg` gives `image`.
  - `.pdf` gives `pdf`.
  - `.html`, `.htm`, `.xhtml` give `html`.
- Anything else has no kind.

The chip uses this before any bytes are read. When the tab loads the bytes, `attachmentContentFits(kind, bytes)` checks that PDF begins with `%PDF-` and that text kinds decode as fatal UTF-8. If the check fails, the tab shows "This file can't be previewed" with its download control.

- **Alternative:** teach the server to sniff text formats. Rejected, because sniffing them is heuristic, and it would change the type bots see.
- **Boundary:** the client trust model (ADR-0011). Every renderer is sandboxed, so trusting the name can only cause a render to fail.

### 2. A `bot-attachment` Home tab renders `PreviewViewer` from in-memory bytes, and is not remembered

**Descriptor and lifetime**
- The descriptor is `{ kind: 'bot-attachment', serverId, botId, attachmentId, name, size }`.
- `homeTabId` encodes server, bot and attachment, so one attachment maps to one tab.
- `parseHomeTabId` recognises the id for live lookups. `sanitizeHomeLayout` drops it on restore, so a preview tab is never remembered. This keeps the name, which the read does not return, out of persisted state.
- `homeTabSection` maps it to `bots`, and `descriptorIcon` gives it a file icon.
- Its compact close control is the shared non-section Home tab control.

**The panel**
- `App.tsx` supplies `renderBotAttachment(descriptor)`, because Home holds no bot transports.
- The panel, `BotAttachmentPreview`, reads the attachment through the serialised `messages.attachment` read for that server. It shows the error if the server is not attached or the read fails.
- It builds a synthetic `FileInfo` with `readOnly: true` and passes `viewerCapabilities.previewKind` explicitly, so `PreviewViewer` never guesses.
  - Markdown and HTML get UTF-8 text.
  - Images and PDFs get a `blob:` URL. SVG uses an explicit `image/svg+xml` type, PDF uses `application/pdf`, and raster images use their sniffed MIME.
  - The URL is revoked on unmount.
- `PreviewViewer` gets `readOnly`, so links stay local-off and HTML gets no resources. There is no mode switcher.
- A header shows the name and size, and a labelled **Download** button.

**Opening it**
- `BotTabHost.openAttachment` opens the tab, or focuses it if it is already open.
- `BotChat` and `BotThreadPanel` pass an `onOpenAttachment` to `BotTranscript`. `BotSessionsPanel` passes none, so its chips and images keep today's behaviour.

**Alternatives and boundaries**
- **Alternative:** `FilePanel` or a grant tab. Rejected, because both are tied to a server file session keyed by a path.
- **Alternative:** a temp file opened in the OS browser. Rejected, because it writes to disk unasked.
- **Boundary:** HTML runs in the unchanged app-view sandbox proxy (ADR-0038, ADR-0042). If the proxy is unavailable, the existing unavailable state shows.

### 3. The chip splits into preview and download; inline images open by delegated click

**The chip**
- A previewable `FileChip` renders two sibling buttons in one chip shape:
  - The main button carries the name and size, and keeps `data-terminay-bot-file-chip`.
  - The trailing download button has the accessible name "Download <name>" and a new `data-terminay-bot-file-download`.
- Both buttons meet the touch target (rule 37).
- A bare download icon breaks rule 35. The rule gains a third bot-chat exception: the download button beside an attachment chip, like the composer's paperclip. The rule text and its lint allowlist are updated together.
- A non-previewable chip stays one save button.

**Inline images**
- `BotTranscript` builds an `id → attachment` map from the messages it renders.
- `AgentText` gets a delegated click and Enter handler for `img` elements whose source came from `bot-attachment:<id>`. `botMarkdown` marks them with `data-terminay-bot-attachment` and `tabindex="0"`, `role="button"` and an accessible name.
- Images from `/tmp/` or `/home/bot/` are unaffected.

### 4. A kept host save returns a document-bound token; reveal, open and release are handled beside the save

**The token**
- `file.save.close` gains an optional `keep: true`.
- When a kept save commits, `HostFileSaves.close` mints a token with the same `randomBytes(24).toString('base64url')` grammar as save tokens. It stores the token in a per-registry LRU of 20 and returns `{ saved: true, token }`.
- An unkept close issues nothing, so `BotFilesView` saves never evict tokens.
- `dispose()` clears the LRU.

**The protocol**
- `os.reveal`, `os.open-saved` and `os.release-saved` all validate with `fileSaveToken`, not `ID`.

**The handlers**
- `serverUiHost.ts` handles the three actions next to `file.save.*`, against `binding.fileSaves`, with injected `shell.showItemInFolder` and `shell.openPath`.
- Reveal and open `lstat` the path and require a regular file.
- Open also requires an allowlisted extension on the destination's own name, and treats a non-empty `openPath` result as a refusal.
- The dead `os.reveal` stub in `main.ts` is removed.
- Every refusal is `{ ok: false }`. The renderer shows "Moved or deleted" when it last saw the file (the reveal case), and "Can't open this file" for open.

**Renderer API**
- `saveKeptDownload({ ..., keep })` returns `{ saved: true, token? } | { saved: false }`; the browser path never returns a token. `saveDownload` keeps its boolean result and never keeps, so `BotFilesView` is unchanged.

**Alternatives and boundary**
- **Alternative:** return the path, or open with `os.open-external` and a `file:` URL. Rejected; see ADR-0202.
- **Boundary:** the Electron privilege boundary. The renderer holds a capability for one file it just saved. Open never launches executables, scripts, packages or shortcuts (ADR-0202).

### 5. Saved-file rows are a client-local notification source listed after finished rows

**The store**
- `savedFileNotifications.ts` is a module store read through `useSyncExternalStore`.
- Each row holds `{ id, name, savedAt, token, openKind: 'browser' | 'open' | null, problem? }`.
- `openKind` comes from the suggested name. The host still decides from the real name.
- Rows are newest first and capped at 20. A dropped or dismissed row calls `releaseSavedFile`.

**Producers**
- The chip, the audio download and the preview tab call `saveKeptDownload` with `keep` (through `useSaveAttachment`) and push a row when they receive a token.

**Merging and rendering**
- `App.tsx` merges `fileSaved` items after the finished terminal rows, not by prepending as upgrade notices do. They count toward the header number and so toward the badge (ADR-0203).
- `ActivityRows`, `CompactNotifications` and the Home `NotificationsWidget` render the row:
  - a file icon,
  - `File saved`,
  - the name,
  - `formatNotificationAge` (rule 45),
  - a second line of two small labelled buttons:
    - the reveal label (Finder, Explorer or Files, chosen with the existing platform helper),
    - `Open in browser` or `Open`, only when `openKind` is set,
  - a problem line when an action is refused.
- Activating the row body does nothing.
- `dismissNotification` and `dismissAllNotifications` remove rows locally and tell no server.

**Boundary**
- Window and project boundaries. Rows and tokens never leave the window (ADR-0203).

## Risks / Trade-offs

- **An HTML attachment that loads libraries from a CDN renders blank, because the preview has no network.** This is the file viewer's existing contract. Save, then Open in browser, gets there in two clicks.
- **`shell.openPath` on `.html` uses the OS handler, which may be an editor on some machines.** The spec says "default application for HTML". The label matches the common case.
- **The suggested and saved names can differ.** The row shows the suggested name. The host decides open-ability from the real name and refuses with "Can't open this file".
- **`PdfPreview` renders only page 1 and shows a blank canvas for an encrypted PDF.** This is existing behaviour, accepted for now.
- **A 5 MiB attachment is held in memory per open tab.** This is the same bound as the read. Blob URLs are revoked on unmount.
- **The dock badge rises after a save.** Rows are capped and dismissable (ADR-0203).
- **Linux `showItemInFolder` varies by file manager.** Electron already falls back to opening the folder.

## Migration Plan

This is client and host only. Older layouts contain no `bot-attachment` ids. `file.save.close` without `keep` behaves exactly as before. Rollback is a revert.

## Open Questions

None. ADR-0203 records the partial supersession of ADR-0100 (notifications) and ADR-0061.
