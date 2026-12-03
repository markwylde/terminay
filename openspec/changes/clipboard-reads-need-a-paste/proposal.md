## Why

Any page a connected server serves into a Desktop window can read everything on the person's clipboard, at any moment, without them pasting. A server UI bundle can poll in the background and copy passwords, tokens or copied files to its server. Clipboard sharing already demands an explicit capability and a visible window, but the terminal paste reads (`readTerminalClipboard`, `readTerminalClipboardForUpload`) check only that the request came from the bound document (#742). The macOS smart-paste requirement already says the route is available only during a user gesture; the host never enforced it.

## What Changes

- The Desktop host refuses a server UI clipboard read unless the person made a paste gesture in that window that the main process itself observed, and the window is focused when the read arrives.
- A paste gesture is a paste shortcut key press delivered to the window, a click of Edit › Paste, or choosing an item from a context menu opened in the window. Each gesture allows one read, for a short time.
- Reading copied files back stays bound to the upload token that a permitted read issued, so it needs no gesture of its own.
- Page scripts can no longer call the read bridge to sample the clipboard; tests that used it as a round trip use a refused read instead.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts`: adds the requirement that Desktop clipboard reads for a server UI need a paste gesture the host observed.

## Impact

- `electron/serverUiHost.ts`: per-document paste grant, armed from trusted input and consumed by the read channels.
- New `electron/clipboardReadGesture.ts`: pure gesture/grant logic with `node --test` coverage.
- `electron/main.ts`: Edit › Paste becomes a click that arms the grant before pasting.
- `e2e/clipboard-read-gesture.spec.ts` (new) and `e2e/terminal.spec.ts` (round-trip helper, macOS check).
- New ADR recording that the host, not the page, decides when a clipboard read is a paste.
