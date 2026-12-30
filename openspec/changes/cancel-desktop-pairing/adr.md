# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-30
- Reviewer: Codex
- Change: cancel-desktop-pairing

## In-Force ADR Context Reviewed

- `openspec/adr/0011-security-trust-boundary-model.md` keeps remote credentials and the pairing lifecycle inside the privileged host.
- `openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md` defines the workspace binding and the host-owned server switch.
- `openspec/adr/0239-a-desktop-window-may-manage-another-servers-devices-for-incident-response.md` limits its exception to the lost-device checklist.

## Repository-Level ADRs Created

None. This change restores cancellation within the existing host action and window binding.
