# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (for Mark Wylde)
- Change: opencode-program-status

## In-Force ADR Context Reviewed

- openspec/adr/0025-agent-sessions-come-from-a-machine-wide-detection-library.md - agent status stays with the library. OpenCode gets terminal activity here, not an agent entry, because nothing links an OpenCode TUI to its session.
- openspec/adr/0051-terminay-observes-agents-and-does-not-instrument-them.md - answering a terminal capability query changes no agent configuration, flag or environment, and the behaviour never depends on which program asked.
- openspec/adr/0035-detached-session-holder-owns-ptys.md - the holder still parses no output. Parsing and the reply stay in the server, and the reply reaches the PTY through the existing `PtyFactory` write path.
- openspec/adr/0065-an-untracked-terminal-is-silenced-where-activity-is-read-never-where-it-is-detected.md - program status is detection, so an untracked terminal still parses it and still answers the query.
- openspec/adr/0155-missing-agent-observation-is-unknown-not-working.md - a program status claim is explicit evidence, so an OpenCode terminal reads finished rather than unknown.
- Every other ADR up to 0181 was screened by title: none governs terminal query replies or OSC parsing.

## Repository-Level ADRs Created

- openspec/adr/0182-the-server-answers-a-programs-terminal-status-query-and-the-reply-is-not-input.md - the server answers OSC 7501 capability queries on the PTY, and the reply is never user input.
