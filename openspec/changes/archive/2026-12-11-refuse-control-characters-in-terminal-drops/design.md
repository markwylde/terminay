## Context

Terminal drops are resolved in `src/components/terminalDropInteraction.ts` and inserted by `TerminalPanel`. `getTerminalDropText` quotes the drop with `quoteTerminalPath` (ADR-0190), and `handleDrop` and `handleExplorerPathDrop` write the result with `writePanelInput`. That call queues raw PTY input. A clipboard paste instead goes through `pasteTerminalText`, which calls xterm's `terminal.paste`: xterm brackets the text when the program has enabled bracketed paste, and the panel marks the input as a paste for the input queue's progress reporting.

`quoteTerminalPath` keeps control characters inside the quotes for `posix`, `fish` and `powershell`. In those shells a control byte is acted on by the line editor before the shell parses any quotes. Ctrl-C aborts the line and CR submits it, so a quoted path is no protection. `getDroppedPath` (field drops) skips Terminay path data and dropped text holding C0 or DEL, and `uploadTerminalDropFiles` refuses file names holding them. Neither guards the terminal drop.

Boundaries: the PTY input stream of a terminal session, between file names, which can come from anywhere (a cloned repository, a download, a remote server), and the commands the user's shell runs; and, for uploads, the server-to-renderer protocol, whose returned paths the renderer does not trust to be insertable.

## Goals / Non-Goals

**Goals:**
- A drop can never send a control byte to the PTY.
- Every terminal drop takes the paste route, so a program with bracketed paste treats it as pasted text.
- A refused drop is visible and does not fall through to another source, such as the drop's `text/plain` or an upload.

**Non-Goals:**
- Clipboard paste, including a copied file pasted into a Local terminal. It already goes through `terminal.paste`, and changing Electron's clipboard read is a separate change; a copied file whose name holds a control character is a follow-up.
- C1 controls (U+0080 to U+009F). Terminay sends UTF-8, where they are two-byte sequences that shells and line editors treat as ordinary characters, unlike 8-bit C1 bytes.
- Changing `quoteTerminalPath`. Its `cmd` branch already strips control characters, and quoting cannot make a control byte safe in the other shells.
- Typed input, macros and MCP `write_terminal`, which send keys deliberately.

## Decisions

1. **Refuse, don't strip.** Removing the control characters would insert a path that names a different file, or none. Refusing matches `getDroppedPath` and the upload path, and the failure line tells the user why. Escaping them (for example with `$'…'`) was rejected because each of the four shells needs a different form, and cmd has none.
2. **A tri-state resolver.** `readTerminalDrop` returns `{ kind: 'text' }`, `{ kind: 'refused' }` or `null`. `getTerminalDropText` keeps its `string | null` shape for callers that only need the text. `shouldInterceptTerminalDrop` treats a refused drop as claimed, so the browser never opens it. Sources are read in order: Terminay path data, host-resolved files, then a path in the text. The first one present decides the drop: a refused `terminay/path` does not fall back to `text/plain`, and a refused native drop does not fall back to an upload.
3. **One check for every inserted drop path.** `terminalDropPathText(path, quoting)` returns the quoted path, or `null` when the path holds a control character. The Explorer drag and the upload result both use it. The upload already refuses control characters in file names; checking the paths the server returns as well means a misbehaving server cannot inject them.
4. **Paste, not raw input.** `handleDrop` and `handleExplorerPathDrop` call `pasteTerminalText(text + ' ')`. Both are in the same effect scope as `pasteTerminalText`, so no new plumbing is needed.
5. **Trim dropped text**, as `getDroppedPath` does, so a dragged line with a trailing newline is still a path rather than a refused drop.

## Risks / Trade-offs

- [A real file name with a control character can no longer be dropped] → The failure line explains why. The user can still type or tab-complete the name. Such names are almost always hostile or accidental.
- [Trimming drops leading or trailing spaces from a dragged text path] → A text drop only counts as a path when it starts with `/`, `~/` or contains `\`. A path whose name ends in a space is rare, and native and Terminay path drops are not trimmed.
- [A file manager may offer a multi-file drag's paths as newline-separated text as well] → Host-resolved files are read before the text, so such a drag inserts each file's path rather than being refused for the line breaks.
- [A latched mobile modifier (Alt) would prefix the pasted drop with ESC] → `onData` applies mobile modifiers only to keys, never while a paste is being delivered.
- [Source-shape regression test] → The repository already guards `TerminalPanel` wiring with source assertions. Behaviour is covered by unit tests of the resolver.

## Migration Plan

None. Client-only change, shipped with the renderer.

## Open Questions

None. ADR-0190 (quoting) and ADR-0113 (uploads) stay in force. This change adds a check before quoting and changes how the result is delivered.
