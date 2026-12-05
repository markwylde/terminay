# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (agent)
- Change: shifted-symbol-shortcuts-fire

## In-Force ADR Context Reviewed

- Highest ADR sequence number: 0181.
- No in-force ADR covers keyboard shortcut recording or matching (searched `openspec/adr/` for shortcut, accelerator and keyboard decisions).
- ADR-0162 (a server UI reads the clipboard only for a paste the host saw) also observes `before-input-event`; this change does not touch clipboard handling or what main forwards to a renderer.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The fix is local to a pure matching function and one field forwarded from
Electron's input event; the spec delta records the behaviour.
