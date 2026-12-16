## Context

A Desktop paste into a terminal (Cmd+V, Ctrl+Shift+V, Edit > Paste) takes one of two routes in `TerminalPanel.pasteFromDesktopClipboard`:

- **Local**: the terminal is on this machine's Local server. The renderer calls the preload's `readTerminalClipboard(pathQuoting)`. Electron main reads the clipboard: copied files (Electron maps them to `text/uri-list`) become their native paths, each quoted with `quoteTerminalPath` and joined by spaces; otherwise the clipboard text; otherwise a copied image written to a file. The renderer pastes the string with `terminal.paste`. Nothing checks the paths for control characters, and a path holding NUL is silently dropped, so the paste falls through to the remaining paths or to the clipboard's text.
- **Upload**: the terminal is on another server. Main names the copied files (`TerminalClipboardUploadReader`), the renderer streams them through `uploadTerminalDropFiles`, which throws `TerminalDropRefusedError` for a file name holding a control character, and only the server's paths are pasted. Main does not check the names, and a path holding NUL makes it fall back to the clipboard's text.

`nativeActions.readTerminalClipboard` falls back to the browser's `navigator.clipboard.readText()` when Desktop answers with an empty string or throws. ADR-0162: the server UI session's permission handler denies that read, so on Desktop the fallback yields nothing.

Boundaries crossed: the PTY input stream of a terminal session, between file names, which come from anywhere, and the commands the user's shell runs; and the Desktop host IPC between Electron main (privileged, ships with Desktop) and the server-bundled workspace UI (untrusted, ships with the server, so it may be a different version).

## Goals / Non-Goals

**Goals:**
- A clipboard file paste can never send a control byte to the PTY, on either route.
- A refused paste is visible and never falls back to another clipboard flavour (text or image).
- One control-character check shared by drops, Local pastes, upload pastes and uploads.

**Non-Goals:**
- Plain clipboard text. Pasting text is the user's deliberate act, xterm delivers it as a paste, and multi-line text is legitimate.
- C1 controls, typed input, macros and MCP `write_terminal`, as in #1015.
- A copied image's path on the Local route: Desktop writes it under its own user-data folder with a name it chooses (ADR-0164).
- The path a remote server answers for a materialised clipboard image. The server already owns that terminal's PTY; a misbehaving server needs no paste to write to it.

## Decisions

1. **Refuse in Electron main, before quoting.** `readTerminalClipboardPaste` (in `electron/terminalClipboardPaste.ts`, extracted from `main.ts` so it is testable without Electron) checks every copied file path with `hasTerminalControlCharacters` and answers `{ kind: 'refused' }` if any holds one, NUL included. Main owns the clipboard read and ships with Desktop, so the check holds whichever server UI is attached. Refuse rather than strip, as #1015 decided: a stripped path names a different file. *Alternative:* check only in the renderer, as drops do. Rejected: the renderer comes from the server and may predate the check.
2. **Main refuses on the upload route too.** `TerminalClipboardUploadReader.read` answers `{ kind: 'refused' }` when a copied file's name holds a control character (only the name is uploaded, so a parent folder's name is not checked, except for NUL, which no path can hold), before it stats the files or issues a part token. The renderer's `uploadTerminalDropFiles` check stays as a second line. *Alternative:* rely on the renderer check alone. Rejected for the reason in 1.
3. **The refusal is a value, not an error.** The Local IPC result is `string | { kind: 'refused' }`; the upload result gains a `refused` kind. An error crossing `ipcRenderer.invoke` loses its class and is rewritten, and `readTerminalClipboard` treats errors as "try the browser clipboard", which a refusal must not do. Text and quoted paths stay plain strings, so a server UI built before this change still pastes them. The `TerminalClipboardRefusal` type and its guard live in `@terminay/protocol` so both sides share them. *Alternative:* a new IPC channel. Rejected as more surface for the same result.
4. **No fallback after a refusal.** `nativeActions.readTerminalClipboard` returns the refusal without reading the browser clipboard. `pasteTerminalClipboard` gains an `onRefused` callback and refocuses the terminal; `TerminalPanel` writes the refused-path failure line a refused drop writes, labelled `paste`. `pasteDesktopClipboardForUpload` reports a `refused` result the same way. *Alternative:* a generic "could not paste" line. Rejected: the user should learn why.
5. **One shared check.** `hasTerminalControlCharacters` moves to `@terminay/protocol`, next to `quoteTerminalPath`, which both Electron main and the renderer already import. `terminalDropInteraction.ts` uses it in place of its private copy. *Alternative:* a copy per side. Rejected: the two would drift.

## Risks / Trade-offs

- [Newer Desktop, older server UI] → The old UI treats the refusal as an empty result and falls back to `navigator.clipboard`, which Desktop denies to server UI sessions (ADR-0162): nothing is pasted and no message is shown. Its upload route sees an unknown kind and pastes nothing. Ordinary pastes behave as before.
- [Older Desktop, newer server UI] → Desktop still returns the quoted paths unchecked on the Local route; the renderer cannot tell them from typed text. The upload route is still covered by the renderer's own check. Upgrading Desktop closes the hole.
- [A real file with a control character in its name can no longer be pasted] → The failure line says why; the user can type or tab-complete it.
- [A copied image file whose name holds a control character also carries image data] → The paste is refused outright; it does not fall through to materialising the image.

## Migration Plan

None. Desktop and server UI each ship their half; the result types stay compatible for ordinary pastes.

## Open Questions

None. ADR-0113 (uploads), ADR-0162 (clipboard reads need a paste), ADR-0164 (clipboard images) and ADR-0190 (quoting) stay in force.
