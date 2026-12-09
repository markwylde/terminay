## Why

On Windows, pasting or dropping a file whose path has a space into a cmd.exe terminal gives the command several broken arguments: `'C:\Users\Sam Lee\notes.txt'` reaches the program as `'C:\Users\Sam` and `Lee\notes.txt'`, because cmd.exe does not treat single quotes as quoting. PowerShell does read single quotes, but an apostrophe in the path is escaped the POSIX way (`'\''`), which leaves PowerShell with an unterminated string. fish reads `\\` and `\'` inside single quotes, so a path ending in a backslash leaves it unterminated too. Every path Terminay inserts into a terminal, from Desktop paste, a file drop, a file-tree drag or a clipboard image, is quoted with POSIX single quotes whatever shell runs there (issue #773).

## What Changes

- Terminay Server determines each terminal's path quoting, `posix`, `fish`, `powershell` or `cmd`, from the shell it runs, keeps it with the session (including a session adopted from a session holder after a restart), and reports it to every client that attaches to the terminal.
- Every path Terminay inserts into a terminal is quoted for that terminal's reported quoting, by one shared function.
- Desktop's own clipboard read (copied files and clipboard images on the Local server) is told the terminal's quoting and quotes the same way.
- A terminal whose server reports no quoting, or a value the client does not know, is quoted POSIX.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-workspace`: a terminal reports its path quoting; inserted paths are quoted for it.
- `shell-profiles-and-terminal-launch`: session metadata retains the path quoting resolved at creation.

## Impact

- `packages/protocol`: new `terminalPathQuoting` module (type, classification, quoting), shared by server, clients and Electron.
- `packages/server-core`: launch resolver, terminal service snapshot and adoption, session-holder reattach, terminal protocol (`terminal.attach`, `terminal.create`, `terminal.list`).
- `packages/client-core`: attach result, attachment and panel attachment.
- `src/components/TerminalPanel.tsx`, `terminalDropInteraction.ts`, paste helpers, `src/host/nativeActions.ts`, `src/vite-env.d.ts`.
- `electron/main.ts`, `serverUiHost.ts`, `serverUiPreload.ts`, `serverUiHostContract.ts`: the clipboard read takes the quoting; the duplicated `shellEscapePath` goes.
- Which path is inserted, and where files are written, do not change (ADR-0113, ADR-0162).
