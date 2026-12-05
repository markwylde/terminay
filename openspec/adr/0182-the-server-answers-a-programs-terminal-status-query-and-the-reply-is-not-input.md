# ADR-0182: The server answers a program's terminal status query, and the reply is not input

Status: accepted
Date: 2026-12-05

## Context

Programs announce what they are doing through terminal protocols only after the terminal says it supports them. OpenCode 2 sends the OSC 7501 program status query, `ESC ] 7501 ; ? ST`, and reports `working`, `blocked`, `idle` and `clear` only once it is answered. Terminay never answered, so OpenCode never reported. Those reports are the only evidence of which OpenCode session a terminal shows: its TUIs share one background service and record no process-to-session link, so ADR-0025's library cannot bind them without them.

Until now every reply a program received came from a client's xterm.js. That cannot work here. Clients do not know OSC 7501, a program may start while no client is attached, and several attached clients would each answer.

## Decision

1. **The server answers terminal status queries that activity depends on.** When the server-side activity parser sees the OSC 7501 query in a session's PTY output, the server writes the protocol's reply to that PTY. Clients do not answer it.
2. **The reply is not input.** It is written through a server-internal terminal-service path that is not part of the application protocol and does not notify input listeners or the session lifecycle. It never acknowledges, clears attention, settles a session, or reaches MCP, extensions or automations as typing.
3. **The server writes only fixed reply bytes.** Nothing from the program's output is echoed back into its input.
4. **This is terminal behaviour, not agent instrumentation.** Answering a capability query is what any terminal that supports the protocol does. It changes no agent configuration, flag or environment, and it does not depend on which program asked (ADR-0051).

## Consequences

- Any program that speaks OSC 7501 reports its status in every terminal, with or without a client attached. What those reports mean is decided by the agent detection library, which receives them through session sources; the terminal-activity reducer does not interpret them.
- A later terminal capability that activity needs can follow the same path. Each one is a fixed reply to a query the server parses, and needs its own spec requirement.
- Programs see Terminay as supporting OSC 7501, so they send status reports that clients' emulators ignore as unknown OSC sequences.
