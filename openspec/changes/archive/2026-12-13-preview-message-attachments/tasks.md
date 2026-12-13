## 1. Preview kind

- [x] 1.1 Add `attachmentPreviewKind(name, mime)` (sniffed raster MIME → image; otherwise a lowercased extension allowlist: `.md`/`.markdown`/`.mdx` → markdown, `.svg` → image, `.pdf` → pdf, `.html`/`.htm`/`.xhtml` → html; anything else → none) and `attachmentContentFits(kind, bytes)` (PDF magic, fatal UTF-8 for text kinds) to `src/workspace/bots/botsModel.ts`. Verify: `botsModel.test.ts` cases cover upper-case extensions, PNG bytes named `chart.pdf`, zip named `fake.png`, `.json`, video and audio giving no kind, a fake PDF and non-UTF-8 HTML failing the check. Tag the test with `// @covers bot-message-log: Attachment preview kind`.

## 2. Host save tokens

- [x] 2.1 Protocol (`packages/protocol/src/host.ts`):
  - add an optional `keep` to `file.save.close`;
  - add `os.open-saved` and `os.release-saved`;
  - validate all three token actions, `os.reveal` included, with `fileSaveToken` instead of `ID`;
  - give the new actions the `osIntegration` capability.

  Verify: run `npx turbo run build --filter=@terminay/protocol...`, then `node --test --test-force-exit --test-timeout=120000 packages/protocol/test/host-file-save.test.mjs`. The added cases accept a token that starts with `-` or `_`, reject paths and extra keys, and parse `keep`.
- [x] 2.2 `HostFileSaves` (`electron/hostFileSaves.ts`):
  - `close(token, commit, keep)` mints a kept token into a 20-entry LRU and returns `{saved:true, token}`;
  - an unkept close issues nothing;
  - add `reveal(token)`, `open(token)` and `release(token)`, which use injected `revealPath` and `openPath`, an `lstat` regular-file check, and an extension allowlist for open; treat a non-empty `openPath` result as a refusal;
  - clear the LRU in `dispose()`.

  Verify: `electron/hostFileSaves.test.ts` covers kept vs unkept, a token starting with `-`, the LRU dropping the 21st, release, dispose, a moved file, a refused type (renamed to `.command`) and an `openPath` error. Tag it with `// @covers connections-and-client-hosts: Saved-file tokens` and `// @covers connections-and-client-hosts: Saved-file reveal and open`.
- [x] 2.3 Route `os.reveal`, `os.open-saved` and `os.release-saved` in `electron/serverUiHost.ts` to `binding.fileSaves`, inject `shell.showItemInFolder` and `shell.openPath` where the binding is built, and remove the `os.reveal` stub in `electron/main.ts`. Verify: `npx tsc --noEmit`. The existing server-UI host tests still pass.
- [x] 2.4 `src/host/nativeActions.ts`:
  - `saveKeptDownload({filename, chunks, keep})` returns `{saved:true, token?}|{saved:false}`, and `saveDownload` stays a boolean wrapper around it;
  - add `revealSavedFile`, `openSavedFile` and `releaseSavedFile`, each returning a boolean;
  - adapt every caller, `BotFilesView.tsx` included (it does not keep).

  Verify: `src/host/saveDownload.test.ts` covers keep returning a token, and the browser path returning none. Tag it with `// @covers connections-and-client-hosts: Host-mediated file saves`. `npx tsc --noEmit` passes.

## 3. Saved-file notifications

- [x] 3.1 Add the `src/workspace/savedFileNotifications.ts` store:
  - push, dismiss, clear and set-problem;
  - a cap of 20 that releases dropped tokens;
  - `openKind` from the suggested name;
  - a platform reveal-label helper (Finder, Explorer, Files);
  - a `useSavedFileNotifications` hook.

  Verify: a unit test covers the cap and release, dismiss and clear releasing tokens, the labels per platform, and `Open in browser`/`Open`/none. Tag it with `// @covers agent-status-and-sidebar: Saved file notification rows`.
- [x] 3.2 Add `fileSaved` to `TerminalActivityOverviewItem` in `activityStates.ts`, and merge the rows after the finished terminal rows in `App.tsx`, so they are counted in the header number. Make `activateTerminalFromOverview` a no-op for them, and have `dismissNotification` and `dismissAllNotifications` remove them locally and tell no server. Verify: a unit test of the merge order and count. Tag it with `// @covers agent-status-and-sidebar: Notifications list` and `// @covers agent-status-and-sidebar: Header Notifications control`.
- [x] 3.3 Render the saved-file row in `TerminalActivityOverview.tsx` (header popup and `CompactNotifications`) and in the Home `NotificationsWidget` (`homeOverviewWidgets.tsx`):
  - a file icon, `File saved`, the name and `formatNotificationAge`;
  - a second line with the labelled reveal and open buttons;
  - a problem line ("Moved or deleted" / "Can't open this file");
  - dismiss.

  Follow the terminay-ui skill. Verify: `npm run check:ui`, a visual check at 390px touch and 960px mouse in the design-system kitchen sink or the app, and the e2e in 5.3.

## 4. Attachment preview tab and chip

- [x] 4.1 Add the `bot-attachment` Home tab to `homeTabs.ts`:
  - the descriptor (`serverId`, `botId`, `attachmentId`, `name`, `size`), `homeTabId` and `parseHomeTabId` for live lookups;
  - `sanitizeHomeLayout` drops it on restore;
  - `homeTabSection` maps it to `bots`;
  - a file icon in `descriptorIcon`;
  - a `HomeTabPanel` case calling a new `renderBotAttachment` prop supplied by `App.tsx`;
  - `HomeWorkspaceHandle.open` support;
  - `BotTabHost.openAttachment`, which focuses an existing tab.

  Verify: the home tab unit tests cover the id round trip and the tab being dropped by `sanitizeHomeLayout`. Tag them with `// @covers workspace-dashboard: Home tab arrangement is per-device and remembered`.
- [x] 4.2 Add the `BotAttachmentPreview` panel:
  - read through the serialised attachment read on the tab's server, with an error state when the server is not attached or the read fails;
  - run `attachmentContentFits`, and show "This file can't be previewed" when it fails;
  - build a synthetic read-only `FileInfo` with an explicit `viewerCapabilities.previewKind`;
  - render `PreviewViewer` with `readOnly`: text for Markdown and HTML; a `blob:` URL for images and PDF with an explicit `image/svg+xml` or `application/pdf` type, revoked on unmount;
  - a header with the name, size and a labelled **Download** button that keeps the save and pushes a saved-file row;
  - the shared compact close control.

  Verify: typecheck, plus the e2e in 5.1 and 5.2.
- [x] 4.3 Chip and images:
  - split a previewable `FileChip` into a preview button and a sibling download button (`data-terminay-bot-file-download`, accessible name "Download <name>"); non-previewable chips stay one save button;
  - chip, audio and preview saves keep the save and push a saved-file row;
  - mark `bot-attachment:` images in `botMarkdown.ts` as activatable (`data-terminay-bot-attachment`, role, tabindex, name) and handle click and Enter in `AgentText` through an `id → attachment` map;
  - thread `onOpenAttachment` from `BotChat` and `BotThreadPanel`; `BotSessionsPanel` passes none.

  Verify: `botMarkdown.test.ts` covers the marking, plus typecheck, lint and the e2e in 5.1.
- [x] 4.4 Add the rule-35 exception for the attachment download button to `packages/design-system/rules/3-controls-and-overlays.md` and to the lint allowlist that checks rule 35. Verify: `npm run check:ui` passes with the new button.

## 5. End-to-end coverage

- [x] 5.1 In `e2e/bots.spec.ts`, preview from Chat and a thread:
  - an HTML attachment chip opens a preview tab whose page renders in the sandboxed frame and whose fetch is refused;
  - activating it again focuses the same tab;
  - the chip's download button saves the exact bytes;
  - a zip chip only saves;
  - an inline image opens an image preview;
  - an SVG with `<script>` renders without running it;
  - a Markdown relative link opens nothing;
  - a reply's chip in a thread panel opens a preview.

  Use one tag per line: `// @covers bot-message-log: Communication UI`, `// @covers bot-message-log: Attachment preview tabs`, `// @covers bot-message-log: Attachment previews open no other file`. Verify: it passes under `npm run test:e2e`.
- [x] 5.2 In `e2e/bots.spec.ts`:
  - `fake.pdf` (zip bytes) opens a tab saying it can't be previewed, and its Download saves the bytes;
  - a PDF attachment renders;
  - a preview tab is gone after a relaunch.

  Tag it with `// @covers workspace-dashboard: Home tab arrangement is per-device and remembered` where the restart is checked. Verify: it passes under `npm run test:e2e`.
- [x] 5.3 In `e2e/bots.spec.ts`, saved-file notifications, with a mocked save dialog and a mocked `shell`:
  - saving an HTML attachment adds a `File saved` row counted in the header;
  - Show in… and Open in browser call the mocked shell with the saved path;
  - a zip row offers no Open;
  - moving the file shows "Moved or deleted";
  - dismissing drops the count;
  - Clear all removes saved rows;
  - cancelling adds no row;
  - the Home Notifications widget shows the row.

  Tag it with `// @covers bot-message-log: Saved attachments can be revealed or opened`, `// @covers agent-status-and-sidebar: Saved file notification rows`, `// @covers agent-status-and-sidebar: Dismissing notifications` and `// @covers workspace-dashboard: Home overview section`. Verify: it passes under `npm run test:e2e`.
- [x] 5.4 Capture screenshots of the chip, the HTML preview tab and the saved-file notification for the PR. Verify: the image files exist in the scratchpad.

## 6. Checks

- [x] 6.1 Run `npx tsc --noEmit`, `npm run lint`, `npm run check:ui`, `openspec validate preview-message-attachments`, and the touched unit suites with `node --test --test-force-exit --test-timeout=120000` after building the workspace dependencies. Verify: all pass.
- [x] 6.2 Run `node scripts/spec-coverage.mjs` once the change's deltas are synced into `openspec/specs/` at archive time. Before that, confirm each new and modified requirement has a test tagged with its exact title. Verify: spec coverage passes after the sync.
