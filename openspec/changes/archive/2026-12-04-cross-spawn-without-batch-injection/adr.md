# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude
- Change: cross-spawn-without-batch-injection

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - a connected server's command and arguments are user-approved input to a server-side spawn; the fix keeps that input from reaching `cmd.exe` as code
- openspec/adr/0004-node-pty-and-supported-distribution-matrix.md - Windows is a supported distribution, so a Windows-only advisory applies

## Repository-Level ADRs Created

- None: a dependency patch release introduces no durable architectural decision.

## Notes

A lockfile update of one transitive dependency with a regression test that pins its floor.
