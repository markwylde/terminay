## Context

A Desktop window runs a server UI document: code served by whichever server the window is bound to (ADR-0005). Its narrow preload exposes `readTerminalClipboard` and `readTerminalClipboardForUpload`, which the main process answers with the host clipboard: text, copied file names (and parts of their contents, through a token), or a materialised image. The IPC handlers check only that the sender is the bound document's top frame (`bindingForEvent`). Nothing ties a read to a paste, so the document can poll the clipboard whenever it likes. Clipboard sharing, by contrast, needs a declared capability and a visible window.

Legitimate reads come from four routes, all in the renderer today:

1. The terminal's paste shortcut (Cmd+V on macOS, Ctrl+Shift+V, Meta+V off macOS), handled in xterm's key handler.
2. A native `paste` DOM event on the terminal (Ctrl+V, Shift+Insert, Edit › Paste via the `role: 'paste'` menu item).
3. The terminal's in-page context menu Paste item.
4. The bot/server desktop viewer's paste shortcut (ADR-0132), which calls the upload read.

The boundary crossed is the server-UI → Electron main IPC boundary: the renderer is untrusted, so the decision that "this is a paste" must be made from evidence the renderer cannot forge.

## Goals / Non-Goals

**Goals:**
- A read is answered only after a paste gesture the main process observed through trusted input, in a focused window, within a short time, once.
- Every existing paste route above keeps working.
- The gesture logic is pure and covered by `node --test`; the end-to-end refusal is covered in the Docker E2E suite.

**Non-Goals:**
- Changing clipboard sharing (ADR-0133), which has its own gate.
- Changing what a permitted read returns, or the browser host (which uses the browser's own clipboard permission).
- Gating clipboard writes.

## Decisions

### 1. The host arms a per-document grant from trusted input

`bindServerUiWindow` listens to the bound `WebContents`' `before-input-event` and `before-mouse-event`. Electron raises these in the main process for real (and test-harness) input only; page script cannot synthesise them. A paste shortcut keyDown arms the grant. The read handlers consume it.

*Alternative: a token the renderer gets from the shortcut and passes back.* The issue suggests a token. A renderer-held token adds plumbing through the preload and every caller without adding strength: the same untrusted document would hold it. A main-side grant, consumed by the next read, gives the same guarantee with no API change.

*Alternative: trust any user activation (any click).* The document would then get the clipboard on every click anywhere in the app, which is nearly as bad as today.

### 2. What counts as a gesture

- **Shortcut:** keyDown without Alt of the platform's paste chords, the union of what the terminal (`shouldHandleTerminalPasteShortcut`, plus the native `paste` event Chromium raises for Ctrl+V and Shift+Insert) and the remote desktop viewer (`pasteShortcut`) paste with. On macOS that is Cmd+V with or without Shift, and Ctrl+Shift+V, which the terminal also pastes with; plain Ctrl+V there is Emacs scrolling and grants nothing. Elsewhere it is Ctrl+V and Ctrl+Shift+V, Meta+V, and Shift+Insert. `V` is matched by physical `code` too, so other keyboard layouts work.
- **Edit › Paste:** the menu item stops being `role: 'paste'` and becomes a click handler with the same `CmdOrCtrl+V` accelerator. It arms the focused contents' grant, then pastes: on macOS by sending `paste:` to the first responder, exactly as the role did, so a native dialog's text field over the page still receives it; elsewhere with `webContents.paste()`, which is what the role did there. The key itself is cancelled by the terminal and the desktop viewer before any accelerator, so this adds no second paste.
- **Context menu:** a right mouseDown, a `contextMenu` mouse event, or (macOS) a Control-click opens a pending state for 30 seconds. The release of the next left press made after the menu opened arms the grant and ends the pending state, so the release of the Control-click that opened the menu chooses nothing; Escape cancels it. The terminal's in-page menu is not keyboard-operable, so no key chooses from it. The click that ends the state may be one that dismisses the menu instead of choosing Paste; it still permits a single read, and only after the person opened a context menu in that window.

### 3. Grant shape

One grant per bound document: a timestamp. A read succeeds if the window is focused, a grant exists and is at most 2 seconds old; the read clears it whether or not it succeeds. Blur, document navigation and render-process loss (the same events that replace the document's file saves), and binding release clear it too. The refusal is an error with a fixed message and no clipboard data. File-part reads remain bound to the upload token the permitted read issued, and the host also binds that token to the document that received it: a replaced document (navigation, reload, renderer loss, release) cannot present its predecessor's token, and a new upload read forgets the previous one.

### 4. Focus check

`BrowserWindow.isFocused()` at read time. If the person pastes and then switches away before the read lands, the read is refused rather than reaching into a clipboard they may have changed.

## Risks / Trade-offs

- [A malicious document can still read once per real paste or context-menu use in its own window.] → That is the intended authority: the person asked to paste into this document. The context-menu rule is the loosest; it requires a right click followed by an activation, and allows one read.
- [Key routing differences between platforms (e.g. a menu accelerator swallowing Cmd+V before `before-input-event`).] → Edit › Paste arms the grant itself, so whichever path handles the key, a grant exists. The macOS E2E tests for Cmd+V and native Edit Paste remain.
- [A touch tap on the mobile accessory Paste button in Desktop is not a mouse event Electron reports.] → The accessory is a phone layout control; Desktop users paste with the shortcut, menu or context menu. Recorded, not handled.
- [A grant can be armed for a chord that does not paste in the focused element, such as Ctrl+V in a Linux shell, which xterm sends as ^V.] → It permits one read for two seconds, and only after the person pressed a paste chord in that window. Telling which element would paste needs the renderer's word, which is the thing not trusted.
- [Keyboard users cannot paste from the terminal's context menu.] → The menu is not keyboard-operable today; the paste shortcut and Edit › Paste remain for keyboard users.
- [A refused read is silent.] → `readTerminalClipboard` in the renderer falls back to `navigator.clipboard`, which the server UI session's permission handler denies, so a paste whose grant was missed inserts nothing and shows no error. That matches how a denied browser paste behaves today; a paste the host saw is never refused.
- [Playwright's keyboard reaches the page through DevTools and does not raise `before-input-event`.] → E2E tests press paste shortcuts with `webContents.sendInputEvent`, which takes the same route as operating-system input, and choose Edit › Paste through the application menu item.
- [Test helpers that used `readTerminalClipboard` as an IPC round trip.] → They now await a refused read, which is still a round trip.

## Migration Plan

None: host-only change, shipped with the app. Rollback is reverting the change.

## Open Questions

None.
