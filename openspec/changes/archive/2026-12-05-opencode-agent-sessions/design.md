## Context

ADR-0025 puts agent detection in all-your-agents; ADR-0051 forbids instrumenting agents. OpenCode 2 runs one daemon per user, and its TUIs have no on-disk link to their sessions. A TUI writes OSC 7501 records to its terminal once the terminal answers `ESC]7501;?ST`. Child records carry the session id while the session works or is blocked, and are cleared when it goes idle; a root `clear` is sent on exit.

The library change `add-opencode-provider-and-terminal-hints` adds `instance.terminals.attach({ id, pid })` → `osc(code, payload)` / `close()` (calls before `start()` are buffered) and an `opencode` provider that binds a named session to the OpenCode TUI pid on the terminal's tty. It ships an OpenCode fixture driver.

The built-in agents extension runs one library instance per enabled harness (`extensions/builtin-agents/src/source.ts`). Session sources run in the extension child and receive only the enabled harness set.

An earlier draft on this branch (`opencode-program-status`, ADR-0182) answered the query and made root records a terminal-activity claim. It never merged. This change replaces it: the query reply and ADR-0182 stay, the claim goes.

## Goals / Non-Goals

**Goals:**
- OpenCode sessions appear as agents bound to their terminal, with status, through the library.
- The host forwards only what the library needs: OSC 7501 payloads, per terminal.

**Non-Goals:**
- Deriving activity or agent state from program status in the server.
- Forwarding any other terminal output to extensions.
- Codex terminal records (a library follow-up; forwarding is already generic).

## Decisions

### 1. Forward payloads, not bytes

The server already parses PTY output. It forwards each OSC 7501 payload (at most 4096 bytes, measured in UTF-8) with an opaque terminal id and the shell pid. Raw output never crosses to the extension child. Alternative: stream all PTY bytes to the source and let the library parse; rejected for CPU and memory, and because it would hand every terminal's full output to an extension.

Boundary crossed: server terminal state → extension child. It is limited to a fixed protocol whose content is a program's own status and session id, under `agent-observation`, which already lets a source read agent journals. The extension-platform API exclusion names this as its one terminal-scope exception.

### 2. Bind by pid, unchanged

The library reports the OpenCode TUI's pid (found by tty), so the host binds the session through the existing process-ancestry rule. No new binding path in the host; project and terminal boundaries are unchanged. If the library cannot resolve the pid (probe missing or several TUIs on one tty) the session is not published, as for any pid-less snapshot today.

### 3. Host replay state

A harness can be switched on after OpenCode reported. The host keeps, per running terminal, the latest root record and the latest record per child id, reading only `id` and `state`. A child `clear` is kept, because it still names a session the TUI holds open; a root `clear` drops the children. At most 64 child ids per terminal, least recently updated dropped. A new subscription gets replay then live, in order. The library applies the same rule internally, so each library instance (one per harness) subscribes directly and the extension keeps no state.

### 4. Opaque terminal id

The id is the server's terminal session id. Extensions already run with the server account's authority, so it grants nothing new, and no API accepts it to address a terminal.

### 5. Only an exact `?` is a query

A program could print the reply text, and a terminal that echoes would feed it back. Only the exact payload `?` is answered, so the reply cannot loop.

### 6. No reducer claim

Agent state comes from the library like every other agent. Terminal activity does not read program status.

## Risks / Trade-offs

- [The library release is not out yet] → The extension pins the released version; CI waits for it.
- [A hostile program floods 7501 records] → The 4096-byte payload limit and the 64-id cap bound the replay state per terminal. Live delivery is one IPC frame per record per subscription, sent as it arrives; nothing coalesces or caps it, so a flood costs the program's own record rate times the number of subscriptions.
- [Yellow dot before an OpenCode session first works, with the harness off, or when the pid is ambiguous] → Foreground fallback as today; the session binds on its first turn when the harness is on.
- [Server restart while OpenCode runs in a detached-holder terminal (ADR-0035)] → Replay state is lost; the session binds again on its next record.
- [Switching sessions inside one TUI] → Earlier sessions stay listed until the TUI exits (library limit).

## Migration Plan

Additive. Older extensions never subscribe and see no change.

## Open Questions

None.
