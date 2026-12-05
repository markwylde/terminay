# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (for Mark Wylde)
- Change: opencode-agent-sessions

## In-Force ADR Context Reviewed

- openspec/adr/0025-agent-sessions-come-from-a-machine-wide-detection-library.md - detection stays in all-your-agents; Terminay only supplies terminal evidence the library cannot read itself.
- openspec/adr/0051-terminay-observes-agents-and-does-not-instrument-them.md - answering a terminal capability query and forwarding what the agent writes is observation; nothing is installed or changed in the agent.
- openspec/adr/0035-detached-session-holder-owns-ptys.md - the holder still parses nothing; answering and forwarding happen in the server.
- Every other ADR up to 0181 was screened by title: none governs terminal replies or what terminal output may reach extensions.

## Repository-Level ADRs Created

- openspec/adr/0182-the-server-answers-a-programs-terminal-status-query-and-the-reply-is-not-input.md - created on this branch by the withdrawn `opencode-program-status` draft and never merged; its context and consequences are revised here so it no longer says program status drives terminal activity.
