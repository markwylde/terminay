# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-26
- Reviewer: Claude (agent)
- Change: explorer-toggle-touches-one-folder

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - the server still resolves and authorizes every path; this changes only which directories the client asks for.
- openspec/adr/0022-watch-do-not-poll.md - the Explorer keeps observing through server-owned watches and gains no timer.
- openspec/adr/0059-a-workspace-change-reaches-every-layer-as-the-change.md - work is proportional to the change; a toggle now costs one directory's work.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. It applies ADR-0022 and ADR-0059 to the Explorer's watch lifecycle.

## Notes

None.
