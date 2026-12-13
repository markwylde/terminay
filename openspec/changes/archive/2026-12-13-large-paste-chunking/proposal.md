## Why

Pasting a 55 KB file into a server-backed terminal shows `header exceeds limit` and detaches the panel. In a browser client, pasting 70 KB with Cmd+V or Edit › Paste sends nothing and shows "Input paused because delivery could not keep up". Both are ordinary pastes of a log or a config file, and both lose the input.

The technical causes are two (#1025):

- `ServerTerminalInputQueue.enqueuePaste` only chunks text above `MAX_PANEL_INPUT_QUEUE_BYTES` (64 KiB), and `enqueue` writes each input as one item. `attachment.write` base64-encodes its bytes into one `terminal.input` command whose header is capped at 64 KiB, so any single write above about 48.9 KiB throws. The queue treats the throw as an unknown delivery outcome and closes.
- In a browser client, xterm handles the native `paste` event itself and hands the whole string to `onData` without the panel's paste flag. It goes through `enqueue`, not `enqueuePaste`, so anything over the 64 KiB queue bound takes the overflow branch and is discarded.

## What Changes

- The panel input queue never hands its attachment one write larger than `MAX_PANEL_PASTE_CHUNK_BYTES` (16 KiB). Clipboard text above that size is a chunked paste with progress and Stop; any other single text input above that size is delivered in the same ordered chunks; an oversized binary input is split, or refused whole.
- A browser client's native paste of clipboard text is claimed by the panel and sent once through the same paste path as the paste shortcut and Desktop paste, so it is chunked, shows progress and can be stopped. Large unflagged text from xterm takes the same path.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-workspace`: "Chunked clipboard paste with visible progress" now states that no single terminal write exceeds one bounded frame, whatever route the paste took (shortcut, Desktop paste, or the browser's native paste). "Bounded and visible pending input" states that one oversized input is delivered in ordered chunks rather than refused or written whole.

## Impact

- `src/components/terminalPanelInputQueue.ts`: chunk threshold and oversized single input.
- `src/components/TerminalPanel.tsx`: browser native paste routed through the panel's paste path.
- `src/components/terminalPasteInteraction.ts`: a pure helper deciding which text a browser paste event carries for the panel.
- Tests in `scripts/terminal-panel-input-queue.test.mjs`, `scripts/terminal-paste-interaction.test.mjs`, and a 55 KB Desktop paste in `e2e/terminal.spec.ts`.
- No protocol, server or limit change: `terminal.input` and `DEFAULT_PROTOCOL_LIMITS` stay as they are.
