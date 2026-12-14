# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: DeepSeek (OpenSpec propose step)
- Change: dictation-cancel-during-transcription

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - the change is renderer-side; the privileged PTY write still goes through `sendTerminalInput`, so no boundary moves.
- openspec/adr/0057-nothing-written-into-a-terminal-is-a-secret.md - unchanged; the insertion path and its content are the same.
- openspec/adr/0142-custom-dictation-tls-policy-is-request-local.md - dictation transport policy only; not affected.
- openspec/adr/0182-the-server-answers-a-programs-terminal-status-query-and-the-reply-is-not-input.md - unrelated to dictation insertion.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The fix adds a renderer-local per-recording cancellation token and two guards in the existing `onstop` sequence. Protocol, server, settings, and preload are unchanged.
