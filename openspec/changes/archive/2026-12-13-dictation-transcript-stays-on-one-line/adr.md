# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-12
- Reviewer: Claude (Opus 5.5)
- Change: dictation-transcript-stays-on-one-line

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - provider output is untrusted at the server boundary; normalization stays on the server.
- openspec/adr/0057-nothing-written-into-a-terminal-is-a-secret.md - the PTY input path dictation writes through; unchanged.
- openspec/adr/0142-custom-dictation-tls-policy-is-request-local.md - dictation transport policy; not affected.
- openspec/adr/0182-the-server-answers-a-programs-terminal-status-query-and-the-reply-is-not-input.md - server-side writes to the PTY input path; consistent, not affected.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The fix tightens server-side normalization of provider output inside the existing dictation service. The PTY input path, protocol and settings are unchanged.
