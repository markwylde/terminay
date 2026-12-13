## Why

When a bot posts an HTML page, a PDF, a Markdown note or an SVG, Chat shows it as a file chip whose only action is Save As. To look at it, the user has to pick a folder, save it, switch to Finder and open it. A 3D model page the bot built for you should be one click away. And once a file is saved, Terminay gives no way back to it, so the user hunts for it in the file manager.

The technical cause is a deliberate rule in `bot-message-log`: an attachment that is not an image, video or audio "SHALL never be rendered or opened in the workspace". The file viewer has since gained sandboxed previews for Markdown, images (SVG included), PDF and HTML (ADR-0038, ADR-0042). These run file-provided script with no Terminay authority and no network access. The safety case for showing such content already exists.

## What Changes

- An attachment the file viewer can preview opens in a read-only **attachment preview tab** in Home when its chip is activated. This covers Markdown, images (SVG included), PDF and HTML, on user and bot messages, in Chat and in thread panels. Clicking an inline image also opens it in a preview tab.
- The preview tab renders through the file viewer's Preview. It opens no other file: relative links and assets resolve to nothing, and HTML runs in the same opaque-origin, no-network frame as a project HTML preview. The tab has its own download control.
- Every file chip for a previewable attachment gets a **download icon** that keeps today's Save As. Activating anywhere else on the chip opens the preview. A chip for an attachment that cannot be previewed still saves when activated, and such an attachment is still never rendered.
- After a Save As of an attachment completes on Terminay Desktop, a **saved file notification** appears in the Notifications list. It has **Show in Finder / Show in Explorer / Show in Files** (named for the OS) and **Open in browser** (for HTML). Other document and image files get **Open**, and every other type gets no open action, so a bot cannot hand the user a one-click launcher. Remote browser clients save through the browser's own download and get no row.
- When the renderer asks to keep a save, the host save flow returns an opaque token on commit. Reveal, open and release act on that token only, so the renderer still never learns the saved path.
- Attachment preview tabs are not restored after a restart.
- **BREAKING (product contract):** HTML, SVG, PDF and Markdown attachments are no longer download-only. The "Active content is only downloaded" scenario now covers only active content that has no preview kind, such as `.js` and `.xml`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: Communication UI changes how attachments are activated: previewable ones open a preview tab, chips gain a download control, and HTML/SVG are no longer download-only. Four requirements are added: "Attachment preview kind", "Attachment preview tabs", "Attachment previews open no other file" and "Saved attachments can be revealed or opened".
- `agent-status-and-sidebar`: Header Notifications control, Notifications list and Dismissing notifications now include window-local saved-file rows. Adds "Saved file notification rows".
- `connections-and-client-hosts`: Bounded host bridge surface and Host-mediated file saves now cover kept saves. Adds "Saved-file tokens" and "Saved-file reveal and open".
- `workspace-dashboard`: Home overview section, because a saved-file row in the Notifications widget does nothing on activation. Home tab arrangement, because preview tabs are not remembered.

## Impact

- **Client**
  - `src/workspace/bots/BotTranscript.tsx`, `BotChat.tsx`, `BotThreadPanel.tsx`, `botMarkdown.ts`: the file chip with a download button, inline image activation, and opening the preview tab.
  - The design-system rule 35 gets a bot-chat exception for the attachment download button.
  - `src/workspace/bots/botsModel.ts`: the preview-kind classification.
  - `src/workspace/homeTabs.ts` and `src/workspace/HomeWorkspace.tsx`: a new `bot-attachment` Home tab kind.
  - `src/workspace/bots/botTabHost.ts`: `openAttachment`.
  - A new attachment preview panel that reuses `src/components/file-viewer/modes/PreviewViewer.tsx`.
- **Notifications**
  - `src/workspace/activityStates.ts` and `src/workspace/TerminalActivityOverview.tsx`: a saved-file row with action buttons.
  - The Home notifications widget.
  - A client-local saved-file store merged in `App.tsx`, following the server-upgrade notices pattern.
- **Host** (ADR-0202, ADR-0203)
  - `src/host/nativeActions.ts`: `saveKeptDownload` returns the commit token; `saveDownload` stays a boolean.
  - `electron/hostFileSaves.ts`: issues bounded reveal/open tokens on commit.
  - `electron/serverUiHost.ts`: handles `os.reveal`, `os.open-saved` and `os.release-saved` against the document's save registry.
  - `electron/main.ts`: the dead `os.reveal` stub is removed.
  - `packages/protocol/src/host.ts`: the action and result types.
- **Server**: no change. Attachment reads and content sniffing stay as they are.
- **Tests**: unit tests for preview-kind classification, home tab ids, host save tokens and the saved-file store. An e2e test in `e2e/bots.spec.ts` covering the preview tab and download icon. An e2e test covering the saved-file notification.
