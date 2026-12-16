# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (Opus 5.5)
- Change: standalone-ai-metadata-credentials-and-replay

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - vault and provider secrets stay on the server side of the trust boundary; the change keeps dictation secrets out of CLI provider processes.
- openspec/adr/0003-vault-interface-and-key-protectors.md (superseded in part by ADR-0118) - vault secrets are lent only inside a scoped callback; unchanged here.
- openspec/adr/0118-a-standalone-server-vault-unlocks-from-a-key-file-in-its-data-root.md - governs how the standalone vault unlocks; the change does not touch unlock.

Reviewed and not constraining: ADR-0014 (agent-status capability declarations) and ADR-0056 (program-set titles from OSC sequences), which concern other features.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The fix aligns the standalone server with the embedded server's existing
wiring; it introduces no new decision.
