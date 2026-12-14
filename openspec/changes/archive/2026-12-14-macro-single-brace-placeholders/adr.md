# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: DeepSeek
- Change: macro-single-brace-placeholders

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - caller-supplied template text is untrusted data inside the server; the decision that a substituted field value stays data and is never re-parsed as template text sits inside this boundary
- openspec/adr/0017-one-server-type-every-project-executes-on-its-server.md - a `type` step renders and writes on the server that owns the terminal, so a wrong rendering types wrong bytes into a live session
- openspec/adr/0057-nothing-written-into-a-terminal-is-a-secret.md - unaffected; the rendered output is terminal input and its content is unchanged in kind

No reviewed ADR is superseded by a later record: 0011 and 0057 are accepted and
in force, and 0017 is accepted and in force (it supersedes 0009).

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

A correction inside the existing data-only template subset, applied to its server
and window copies: single-brace placeholders are reserved for wait durations, and
a substituted value is inserted once and verbatim.
