## Context

A server-backed terminal panel sends input through `ServerTerminalInputQueue` (`src/components/terminalPanelInputQueue.ts`), which serializes writes to the panel's `TerminalPanelAttachment`. `attachment.write` (`packages/client-core/src/terminal.ts`) base64-encodes its bytes into the JSON header of one `terminal.input` command; `encodeFrame` refuses a header over `DEFAULT_PROTOCOL_LIMITS.maxHeaderBytes` (64 KiB) with `RangeError("header exceeds limit")`. Base64 grows bytes by 4/3, and the envelope adds identity fields, so one write carries at most about 48.9 KiB of input.

The queue has two admission paths:

- `enqueue(data)`: one item, written whole, bounded by `MAX_PANEL_INPUT_QUEUE_BYTES` (64 KiB) across pending items. Overflow pauses input with a notice.
- `enqueuePaste(data, onProgress)`: a paste item chunked by `takePasteChunk` into Unicode-safe slices of at most `MAX_PANEL_PASTE_CHUNK_BYTES` (16 KiB), bounded by `MAX_PANEL_PENDING_PASTE_BYTES` (16 MiB). But it delegates to `enqueue` whenever the paste is at most 64 KiB, so a 49–64 KiB paste is one write and throws.

A write that throws on the current attachment is an unknown delivery outcome, so the queue closes and the panel detaches. That is right for a transport failure and wrong here: the encode failed before anything was sent.

On the browser route (not Desktop), `TerminalPanel.handleNativeTerminalPaste` claims only image-only pastes. Text pastes fall through to xterm, which calls `onData` with the whole string; the panel's `pastingClipboardText` flag is false, so it reaches `enqueue` and anything over 64 KiB overflows.

## Goals / Non-Goals

**Goals:**

- No attachment write ever exceeds one bounded chunk, whatever admitted it.
- Every clipboard text paste in a panel uses the chunked paste path with progress and Stop.
- Keep ordering: an oversized input stays ahead of input admitted after it.

**Non-Goals:**

- Changing `DEFAULT_PROTOCOL_LIMITS`, `terminal.input`, or moving input into the frame body.
- Server-side input routes (`TerminalInputSourceAdapter` for automations, MCP and server macros) and the shared route body's direct `attachment.write`: they do not use this queue and are not the reported failures.
- A peer that negotiates `maxHeaderBytes` below the default. Every Terminay server advertises the default; the chunk is sized for it.
- Changing Desktop clipboard reads (ADR-0162 grant model is untouched).

## Decisions

1. **Chunk every input above `MAX_PANEL_PASTE_CHUNK_BYTES` (16 KiB, about 22 KiB once base64-encoded, well inside the 64 KiB header).**
   - `enqueuePaste` sends text of at most 16 KiB through `enqueue` and everything larger as the existing chunked paste item.
   - `enqueue` turns a string larger than 16 KiB into a chunked item of a second kind, `input`: the same Unicode-safe `takePasteChunk` slicing and order, but no progress callback, no render-frame yield between chunks (so a background tab does not stall it), and `cancelPaste` (the Stop control) only ever targets `paste` items. It is charged to the 16 MiB retained clipboard capacity, with the same pre-encode length guard as `enqueuePaste`, and refused with the overflow notice when that is exhausted. In the panel this path is only a backstop: step 2 sends large text through `enqueuePaste`.
   - A `Uint8Array` larger than 16 KiB (xterm `onBinary`) is checked whole against the 64 KiB keyboard bound first, then split into 16 KiB byte items. If it does not fit, nothing is queued and input pauses with the overflow notice.
   - *Boundary:* this stays inside the renderer's per-panel queue, in front of the panel's own `TerminalPanelAttachment`. The `terminal.input` command, protocol framing and the server are unchanged.
   - *Alternative:* raise `maxHeaderBytes` or carry input in the frame body. Rejected: a protocol change across client and server for something the queue already does.
   - *Alternative:* catch `header exceeds limit` and retry chunked. Rejected: the error is generic and the queue already treats a failed write as an unknown outcome; prevention is simpler and testable.
   - *Alternative:* split oversized strings into raw keyboard items. Rejected: a 70 KB input would still exceed the 64 KiB keyboard bound and be discarded, which is the second reported failure.

2. **Send every large panel paste through `enqueuePaste`.**
   - `handleNativeTerminalPaste` (browser route) reads the trusted event's `text/plain` synchronously through a pure helper, `browserPasteText(event, canUseDesktopClipboard)`. When it returns text, the panel calls `event.preventDefault()` and `event.stopPropagation()` (xterm's own textarea listener ignores `defaultPrevented`, so without `stopPropagation` the text would be sent twice), announces user input, and calls `pasteTerminalText(text)`. That is `terminal.paste(text)` with the panel's paste flag set, so xterm still applies bracketed paste and line-ending normalization and the panel routes the result through `enqueuePaste`. Image-only pastes keep their upload path; a paste with text uses the text, as today.
   - xterm's `onData` handler also flags text larger than one chunk as a paste. xterm can emit a whole paste through `onData` by other routes (a middle-click or selection paste), and those then get progress and Stop too. Other panel sources (macros, dictation, app windows through `TERMINAL_PANEL_INPUT_EVENT`) are not flagged: their large text takes the queue's silent `input` path, so Stop cannot cut a command in half.

3. **Close a bracketed paste that Stop interrupts.** When Stop cancels a paste that has started sending and begins with the bracketed-paste opener (`ESC [200~`), the queue sends the closing marker (`ESC [201~`) in the paste's place, ahead of later input. Without it, the shell would read every later key, Enter included, as pasted text. Chunking pastes from 16 KiB rather than 64 KiB makes Stop reachable for many more pastes, so this matters more now. A paste discarded by overflow, a read-only presentation or a closed queue sends nothing more; input is already paused or refused there.
   - *Boundary:* this reads only the `clipboardData` of a `paste` event the browser already delivered to the page; it adds no clipboard read, grant, or preload or main-process call. ADR-0162's grant model and the renderer/Electron boundary are unchanged.

## Risks / Trade-offs

- [An oversized text input is charged to the 16 MiB clipboard bound, not the 64 KiB keyboard bound, so a 17 KiB input can be admitted when a 10 KiB one would overflow a nearly full keyboard queue] → Accepted: only pasted or programmatic text is ever this large in one input, and the clipboard bound is equally visible and bounded.
- [More, smaller `terminal.input` commands for 16–64 KiB inputs] → At most four commands for what was one; the paste path already does this for larger pastes.
- [Claiming the native paste changes who calls `terminal.paste`] → xterm's own handler does the same `paste` call; we only set the flag around it. Covered by the helper's unit tests; no E2E fixture runs a browser-client terminal, so the browser route has no E2E test.

## Migration Plan

None. Client-only change; rollback is a revert.

## Open Questions

None.
