## Context

Terminay inserts file paths into terminals from several places: Desktop smart paste of copied files and clipboard images (`readTerminalClipboard` in `electron/main.ts`), file drops and file-tree drags (`getTerminalDropText`, `handleExplorerPathDrop` in `TerminalPanel.tsx`), uploaded drop and paste paths (`uploadTerminalDropFiles`, `pasteDesktopClipboardForUpload`, ADR-0113), and browser clipboard images. All of them quote with one of two identical POSIX functions: `shellEscapePath` in `electron/main.ts` and `escapeTerminalPathForShell` in `src/components/terminalDropInteraction.ts`.

The shell is chosen on the terminal's server by the launch resolver from a shell profile (an executable, or WSL with an optional shell). A Desktop or browser window is bound to one server (ADR-0047), and that server may be a different operating system from the client. Nothing the client holds says which shell is running.

Server-side shell-specific quoting already exists for launcher prompts in `packages/server-core/src/terminalService/launchers.ts`: POSIX, fish (escapes `\\` and `\'`), PowerShell (doubles all five single-quote characters) and cmd (double quotes, `"` removed).

## Goals / Non-Goals

**Goals:**
- A path inserted into a cmd.exe, PowerShell, fish or POSIX shell is read as one argument naming that path.
- One quoting function, shared by Electron, the renderer and any future caller.
- The quoting is decided on the terminal's server, from the shell it runs, for every session including ones adopted after a restart.

**Non-Goals:**
- Tracking a different shell started inside the terminal (running `bash` from `cmd`). The launched shell decides.
- Translating Windows paths for WSL (`C:\…` to `/mnt/c/…`).
- Quoting for shells other than POSIX, fish, PowerShell and cmd (nu, xonsh, elvish get POSIX quoting, as they do for launcher prompts).
- Changing which path is inserted or where files are written (ADR-0113, ADR-0162).

## Decisions

### Shared module in `@terminay/protocol`

`packages/protocol/src/terminalPathQuoting.ts` exports `TerminalPathQuoting = 'posix' | 'fish' | 'powershell' | 'cmd'`, `TERMINAL_PATH_QUOTINGS`, `isTerminalPathQuoting`, `terminalPathQuotingForShell(executable)` and `quoteTerminalPath(path, quoting)`. `@terminay/protocol` is already a dependency of server-core, client-core, the renderer and Electron, so the literal set, classification and quoting exist once (`src/shared` cannot be imported by workspace packages).

`terminalPathQuotingForShell` takes the executable's base name after normalising `\` to `/` and dropping `.exe`, case-insensitively, so a Windows path classifies correctly on any host (`node:path` `basename` would not). `pwsh`/`powershell` → `powershell`, `cmd` → `cmd`, `fish` → `fish`, else `posix`.

Quoting rules:
- `posix`: `'…'`, `'` → `'\''`.
- `fish`: `'…'`, `\` → `\\`, `'` → `\'`.
- `powershell`: `'…'`, each of `'`, `‘`, `’`, `‚`, `‛` doubled (PowerShell ends a single-quoted string at any of the five). The string is verbatim, so nothing else changes; a trailing backslash is not doubled, since pwsh 7.3+ already escapes it for native programs and cmdlets would see a different path.
- `cmd`: `"…"`. `"` and control characters are removed first: no Windows file name contains them, and leaving them would let dropped text close the quotes and run commands. A run of backslashes immediately before the closing quote is doubled, so `C:\` reaches a program as `C:\` under MSVC argument rules instead of as an escaped quote.
- An empty path is `''` (posix, fish, powershell) or `""` (cmd).

### The server determines the quoting and reports it on attach

The terminal service computes `pathQuoting` from what it spawns (the resolved launch's executable and arguments: for WSL, the shell named by `--exec` or `-e`, else `posix`), so every creation route, including a rewritten automation launch, is covered. It is carried on the session snapshot and its `launch`, and so in `terminal.create` and `terminal.list` results.

The renderer does not read it from the workspace snapshot. The workspace's `terminalSessions[*].launch` is written by some creation routes and not others (the first-run default terminal, MCP-opened terminals and automation terminals omit or rebuild it), so it is not a reliable carrier. Instead the session snapshot exposes `pathQuoting`, and `terminal.attach` returns it beside `degraded` (ADR-0116 set that precedent for a session fact the panel needs on attach). Every live session, however it was created, is attached before anything is pasted into it.

A session adopted from a session holder after a restart gets its quoting from the shell the holder reports spawning (holder records carry `shellPath`), not from persisted workspace data, which workspace commands can write. The exception is the WSL launcher: the holder keeps no arguments, so the inner shell is invisible to it, and the quoting the persisted launch recorded is used when there is one. The automation executor records `pathQuoting` in the launch it persists, so its WSL terminals keep their quoting across a restart; a WSL terminal with no recorded quoting reads as `posix` after one.

*Alternatives:* deciding from the client's platform is wrong for remote terminals. Sending the shell path to the client leaks more than needed and makes every client re-implement classification. Persisting only in workspace state misses the routes above.

*Boundary:* this crosses the server → client protocol boundary and the persisted workspace boundary. A persisted launch with a quoting this build does not know (written by a newer build) has it dropped on load rather than refusing the workspace. Clients (client-core attach validation) accept any string for `pathQuoting` and treat a value outside the known set as `posix`, so a newer server adding a quoting does not break older clients. The server only ever emits values from `TERMINAL_PATH_QUOTINGS`.

### Desktop's clipboard read is told the quoting

`readTerminalClipboard` gains a `pathQuoting` argument across `src/host/nativeActions.ts`, `src/vite-env.d.ts`, `serverUiPreload` → IPC → `serverUiHost` → `main.ts`. The renderer passes the quoting from its latest attach.

*Boundary:* this is renderer → Electron IPC input. The host handler accepts only `isTerminalPathQuoting` values and uses `posix` for anything else, which is the behaviour before this change, so a compromised or stale renderer gets nothing more than that. It does not widen what the clipboard read returns or when it may happen (ADR-0162).

### The panel reads the quoting at insert time

`TerminalPanel` keeps the attach result's quoting in a ref and reads it when a paste or drop happens, so long-lived listeners never hold a stale value and no re-render is added.

## Risks / Trade-offs

- [Windows PowerShell 5.1 legacy argument passing] → a folder path with a space and a trailing backslash, passed to a native program, reaches it with the final `\"` read as an escaped quote. Doubling the backslash would break pwsh 7.3+, cmdlets and POSIX pwsh, so the narrower 5.1 case is accepted.
- [cmd.exe still expands `%NAME%` inside double quotes] → a path containing `%` + a defined variable name + `%` is altered by cmd. Interactive cmd has no quoting that prevents it (the launcher code accepts the same limit).
- [A shell started inside the terminal differs from the launched one] → quoting follows the launched shell; the server cannot observe the foreground program's grammar.
- [An older server reports no quoting] → POSIX, the behaviour before this change.

## Migration Plan

None: a server that reports no quoting gets POSIX, and nothing new is persisted that an older build cannot read (the `launch` object is copied by known fields on new writes and cloned whole on load).

## Open Questions

None.
