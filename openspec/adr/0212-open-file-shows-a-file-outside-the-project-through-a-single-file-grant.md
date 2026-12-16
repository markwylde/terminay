# ADR-0212: `open_file` shows a file outside the project through a single-file grant

Status: accepted, supersedes ADR-0160 in part and ADR-0045 in part
Date: 2026-12-16
Supersedes: ADR-0160 (only `terminal.open-path` issues a grant, for a running terminal; the grant contract itself continues), ADR-0045 (decision 4, "the only file read in Terminay's own MCP surface"; decisions 1–3 continue)

## Context

ADR-0160 lets the viewer read one file outside the project through a read-only, single-file grant, issued only by `terminal.open-path`. ADR-0045 made `show_window`'s adapter-side read the only file read in Terminay's MCP surface, and required a decision for any further one. `open_file` stayed limited to the project root: in a project with no root it opened a tab that could load nothing, in a rooted project it refused any path outside, and in both it reported success for a file that did not exist (#1289). The user wants an agent to be able to show any file, images included.

`open_file` never returns content to the agent. It requires `terminalsManage`, whose holder can already open a terminal and run any command as the server account.

## Decision

1. **The server checks the file before any tab opens.** After the agent's window and the project the tab will open in are known, the server resolves the agent's path (absolute, `~`-relative, or relative to the project root) and requires a readable regular file. Anything else fails `not_found`, opens nothing, and does not say whether the file was missing or unreadable. No path is examined before a window is found.
2. **`open_file` is a second issuer of ADR-0160's grant.** A file whose canonical path is outside the project's canonical root opens through a grant issued to the window's connection, which must hold `write` scope. A file inside the root opens as a project file.
3. **The grant goes to the window, never to the agent.** The grant and the open go to the one window chosen for the call, never to a window bound to another project. The tool result carries the tab and layout only. A failed call does not release its grant, because the window may already hold it in a tab; it ends as every grant does.
4. **A grant issued for a chat or a bot lasts as long as its tab, connection and project**, as any grant does; it is not tied to the chat or execution.

ADR-0160's grant contract — one canonical file, read-only, bound to server, project, client and connection, re-checked on every read, refused by every operation not on its allow-list — is unchanged.

## Consequences

- An agent can show the user any file the server account can read, read-only, in any project, including one with no root.
- `open_file` never reports success for a file the viewer cannot load.
- The Terminay Server now examines a caller-chosen path for `open_file`; the only thing a caller learns is whether it names a readable file, which it could already learn through a terminal.
- The project-scope boundary still has exactly one exception, the grant, now with two issuers.
