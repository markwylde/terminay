# ADR Review Manifest

## In-force decisions reviewed

- ADR-0040 keeps Home's device-local tab presentation separate from server-owned projects.
- ADR-0047 keeps the window's workspace operations on its selected server. ADR-0239 limits its separate incident-response connections to that workflow.
- ADR-0066 protects root selection on the owning server. New project still lets the owner choose a start before assigning a root.

## Outcome

This change reuses the approved workspace command and creation paths. No durable architecture decision is introduced.
