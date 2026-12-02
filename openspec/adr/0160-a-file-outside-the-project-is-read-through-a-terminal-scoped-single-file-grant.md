# ADR-0160: A file outside the project is read through a terminal-scoped, single-file grant

Status: accepted
Date: 2026-12-02

## Context

Every file operation is validated against the exact project's canonical root or one of its server-resolved folder roots (ADR-0050). That scope is part of the client trust model (ADR-0011). People want to open files a terminal printed, and those are often outside the project: dropped files in the server's `terminay-drops` scratch (ADR-0113), `/tmp`, `~/Downloads`.

A connection with write scope over a running terminal session can already read any file the server account can, by typing `cat` into the shell. Widening the project root, or adding a pseudo-folder, would also open listing and writes (ADR-0049).

## Decision

1. **The terminal's server resolves a selected path and issues a grant.** `terminal.open-path` (`terminal-open-path.v1`) takes the selected text and the terminal identity. It requires write scope, a project claim, a visible project and a running session, and resolves the text against the session's cwd and the server account's home. A file inside the requesting panel's folder is answered with its path. Any other readable regular file is answered with a grant.
2. **A grant names one canonical regular file and nothing else.** It is bound to server, project, client and connection, and held in memory. Grants are deduplicated per connection and path and bounded per connection. They are released on request, on disconnect, on project close, and when the issuing terminal moves to another project. A grant travels in its own request field, `grantId`, never as a folder.
3. **A grant is read-only, and refusal is the default.** Only preview metadata and content reads accept it, and each re-canonicalises the granted path and requires the same regular file. Every other file operation, including watches, rejects a request carrying a grant. A new file operation must reject `grantId` unless it is deliberately added to the allow-list.

This is an exception added to ADR-0050's scope rule, not a replacement of it. ADR-0050 stays in force for every path that carries no grant.

## Alternatives rejected

- **Widen the project root or add a pseudo-folder for the file's directory.** Exposes listing and writes, and every folder-aware adapter becomes a path to the wider tree.
- **Copy the file into server scratch.** Stale on change, doubles large files, and adds another scratch write.
- **Resolve the path in the client.** A browser client must not invent server paths, and the client cannot see the terminal's filesystem.
- **Open only files inside the project.** Misses the main use: dropped files and tool output in temporary directories.

## Consequences

- The project-scope boundary has exactly one auditable exception, and obtaining it needs shell-equivalent authority.
- Files outside the folder cannot be edited from Terminay, and their tabs do not refresh live.
- A grant does not survive a reconnect; an open tab then fails visibly instead of silently re-granting.
- Adding a file operation now includes deciding, and testing, its behaviour for `grantId`.
