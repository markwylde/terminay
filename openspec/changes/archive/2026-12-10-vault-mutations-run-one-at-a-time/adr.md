# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-10
- Reviewer: Claude (agent)
- Change: vault-mutations-run-one-at-a-time
- Highest ADR sequence at review: ADR-0192

## In-Force ADR Context Reviewed

- openspec/adr/0003-vault-interface-and-key-protectors.md - the vault interface (put, replace, delete, rewrap, withSecret) and AES-256-GCM entries under a wrapped data key; in force as superseded in part by ADR-0118. This change orders those operations inside the adapter without changing the interface or format, and leaves the canonical repository's expected-revision rollback check untouched.
- openspec/adr/0118-a-standalone-server-vault-unlocks-from-a-key-file-in-its-data-root.md - a standalone server unlocks and rewraps from a key file at startup; those `unlock` and `rewrap` calls now run through the same queue.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - the envelope is still written durably as one secret-state file; in force as superseded in part by ADR-0173. Ordering writes keeps the file and memory on the same envelope.
- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - unaffected: this change does not touch how the envelope is read.

## Repository-Level ADRs Created

- None: serialising mutations inside the adapter and fencing them against a lock is an implementation fix, not a durable architectural decision.

## Notes

The adapter's envelope storage keeps no expected-revision check; one adapter owns its envelope file, so in-process ordering is sufficient.
