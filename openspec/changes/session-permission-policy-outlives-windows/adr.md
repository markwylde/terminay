# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (issue #1012)
- Change: session-permission-policy-outlives-windows

## In-Force ADR Context Reviewed

- openspec/adr/README.md - Reviewed for scope. No in-force ADR records how Electron session permission handlers are owned; the once-per-session rule lives in `electron/sessionSecurity.ts` and the "Remote code containment in Electron" requirement.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. It applies the existing once-per-session ownership in `secureSession` to permission handlers, which binding was overriding.

## Notes

A session's permission policy is owned by the session and decided per requesting window. A window's lifecycle never sets or clears it.
