# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude
- Change: desktop-clipboard-images-stay-private

## In-Force ADR Context Reviewed

- openspec/adr/0023-server-owned-clipboard-scratch.md - server-owned clipboard scratch for browser pastes; its Context records Desktop's old `<tmp>/terminay-clipboard`, which this change replaces for Desktop only
- openspec/adr/0011-security-trust-boundary-model.md - renderer never chooses a write path; unchanged, Electron still picks the name and location
- openspec/adr/0162-a-server-ui-reads-the-clipboard-only-for-a-paste-the-host-saw.md - clipboard reads stay gated by a host-seen paste; unchanged

## Repository-Level ADRs Created

- openspec/adr/0164-desktop-clipboard-images-live-in-an-owner-only-folder-for-a-day.md - Desktop clipboard images live in a checked owner-only folder under `userData`, are created `0600`, and are deleted after 24 hours

## Notes

ADR-0023's decisions concern the server's scratch directory and stay in force; ADR-0164 does not supersede it.
