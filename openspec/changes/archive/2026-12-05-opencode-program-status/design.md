## Context

The terminal fallback (`packages/server-core/src/activity/reducer.ts`) treats a non-shell foreground process as working: `running = commandExecuting || (foregroundBusy && !explicitSeen)`. A full-screen agent that no harness observes stays in the foreground for its whole life, so it reads as working forever. OpenCode is that case. It is not an all-your-agents harness, and it cannot become one: OpenCode 2 runs one shared `opencode serve --service` per user, and its TUIs hold no session state on disk that is keyed by process or terminal (`tabs.json` is keyed by cwd only).

OpenCode 2 implements the OSC 7501 program status protocol through `opentui` 0.9.13 (`src/native/session.rs`, `src/input/reply.rs`). This was captured from OpenCode 2.4.2 in a PTY that answered the query:

```
ESC]7501;?ST                                   query, sent at start-up
ESC]7501;state=idle:app=opencode ST            after the reply
ESC]7501;state=working:app=opencode:title=<base64> ST
ESC]7501;state=working:id=ses_…:app=opencode:title=<base64> ST
ESC]7501;state=clear:id=ses_… ST
ESC]7501;state=idle:app=opencode ST            turn finished
ESC]7501;state=clear ST                        on exit
```

The program treats any `ESC]7501;` reply whose body starts with `?` as support. Without a reply it sends nothing but the query. The fields are `state`, `kind` (`permission|question|auth`), `progress`, `id`, `app`, `title` and `msg`, with title and message base64-encoded.

## Goals / Non-Goals

**Goals:**

- A program that speaks OSC 7501 drives its terminal's activity: working, finished, or waiting on the user.
- An idle OpenCode TUI reads finished, not working.

**Non-Goals:**

- No OpenCode harness in all-your-agents, and no agent status rows, titles, transcripts or session ids for OpenCode. Those need a process-to-session link that OpenCode does not provide.
- No use of per-session child records, titles or messages.
- No client or UI change.

## Decisions

### Decision 1: The server answers the query, not the clients

The reply is written by the server where PTY output is parsed (`TerminalActivityService.ingestPtyOutput` → composition → `TerminalService`). A client's xterm.js does not know OSC 7501, and a program can start while no client is attached, so a client-side handler would miss queries and, with several clients, answer twice.

Alternative considered: register an xterm.js OSC handler in the renderer, as DA replies already flow from clients. Rejected for the reasons above.

Boundary: this crosses from activity (observation) into PTY input. The write goes through a new server-internal `TerminalService.answerTerminalQuery(identity, bytes)` that is not part of the application protocol. It does not notify input listeners or the session lifecycle's `terminalInput`, so the reply never reads as user input, never acknowledges, and never reaches MCP or extensions as typing. It writes only the fixed reply bytes.

### Decision 2: Only the root record is a signal

The root record (no `id`) is the program's own summary, which OpenCode derives from all of its open sessions. Child records describe sub-tasks, can name sessions that are not on screen, and carry user-controlled titles. Ignoring them keeps terminal activity per-terminal and keeps titles out of the activity model.

### Decision 3: A program claim outranks command markers and the foreground

While a claim is active, `running` (command executing or a busy foreground) does not count. The program runs inside that command and reports its own state, which is the more specific evidence. Without this, a shell with OSC 133 integration would keep an OpenCode terminal working for the whole run.

The claim ends on `state=clear`, on a foreground sample showing the shell in front again (a crash or `kill -9` sends no `clear`, and OpenCode before #60466 did not clear on exit), and on PTY exit. `explicitSeen` is not set by program status, so ordinary commands after the program has exited keep their foreground and raw-output evidence.

### Decision 4: `blocked` is attention, not working

`blocked` means the program waits on the user for a permission, question or sign-in. It maps to the existing attention mark, the same one a notification raises, so the sidebar and notifications show it without new vocabulary. User input already clears attention; the next report then restates the state.

### Decision 5: Not agent-specific

The parser and reducer never look at `app`. Any program that speaks OSC 7501 gets the same behaviour. This keeps ADR-0051 decision 2 (a feature does not depend on which agent is in the terminal).

## Risks / Trade-offs

- [A program queries and then misbehaves on the reply] → The reply is the protocol's documented answer. A program that never sends the query is unaffected.
- [A hostile program floods queries] → Each reply is about 90 bytes and answers one query. The parser already bounds each OSC payload at 16 KiB.
- [A program stops reporting without `clear`] → The shell-in-front foreground sample and PTY exit both end the claim.
- [Provider-backed sessions] → Program status is fallback evidence and never touches provider state. The query is still answered so the program behaves the same in every terminal.

## Migration Plan

None. Terminals already running OpenCode keep the old behaviour until OpenCode is restarted, because the query is sent only at start-up.

## Open Questions

None.
