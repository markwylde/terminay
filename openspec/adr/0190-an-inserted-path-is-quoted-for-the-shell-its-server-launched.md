# ADR-0189: An inserted path is quoted for the shell its server launched

Status: accepted
Date: 2026-12-08

## Context

Terminay inserts file paths into terminals from paste, drops, file-tree drags and clipboard images, on Desktop and in browser clients. Every route quoted with POSIX single quotes. cmd.exe does not treat single quotes as quoting, so a path with a space became several arguments, and PowerShell escapes a quote by doubling it, so a path with an apostrophe left an unterminated string (issue #773). A terminal runs on its server (ADR-0017) and a window is bound to one server that may run a different operating system from the client (ADR-0047), so the client cannot tell which shell is running.

## Decision

1. **The server names the quoting.** Terminay Server classifies each terminal's shell into a path quoting, `posix`, `fish`, `powershell` or `cmd`, from the shell it spawned (for WSL, the shell run inside it). It keeps it with the session, re-derives it for a session adopted from a session holder, and returns it when a client attaches.
2. **One shared quoting.** `@terminay/protocol` owns the quoting names, the classification and `quoteTerminalPath`. Any feature that inserts a path into a terminal quotes it with that function for the terminal's reported quoting. Electron's clipboard read is told the quoting and accepts only the known names.
3. **Unknown means POSIX.** A client that receives no quoting, or a name it does not know, quotes POSIX, so the set can grow without breaking older clients.

## Consequences

- A new path-inserting feature does not choose a quoting of its own; it uses the terminal's reported quoting.
- The attach result and session metadata carry one more small field.
- The launched shell decides. A different shell started inside the terminal, or a Windows path inserted into WSL, is not translated.
