# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Claude (Opus 5.5)
- Change: server-records-accepted-input

## In-Force ADR Context Reviewed

- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - hosts stay thin; wiring belongs in the server composition, not per host
- openspec/adr/0011-security-trust-boundary-model.md - recording is captured by the server after it authorizes input; clients do not decide what is recorded
- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md - the server owns recordings for its terminals
- openspec/adr/0182-the-server-answers-a-programs-terminal-status-query-and-the-reply-is-not-input.md - query replies the server writes are not input, so recording observes the accepted-input boundary that excludes them
- openspec/adr/0057-nothing-written-into-a-terminal-is-a-secret.md - terminal input is not confidential; input capture remains opt-in with the existing consent copy

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The change connects the server's terminal input boundary (a new pre-write `TerminalService.onInputWrite` hook beside the existing `onInput`) to an existing service method (`appendInput`) and reads an existing setting. It introduces no new architectural pattern: recording stays a server-side observer of authorized input, as the recording spec already requires.
