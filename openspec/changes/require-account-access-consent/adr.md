# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-25
- Reviewer: Mark Wylde (issue #1632)
- Change: require-account-access-consent

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md - hosted services stay untrusted
- openspec/adr/0013-device-bound-host-approval-and-channel-only-credentials.md - manual approval stays the default admission
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - consent lives in the invite state file
- openspec/adr/0230-an-optional-account-syncs-invites-a-server-mints-never-device-keys.md - invites, not keys; a server holds no account authority
- openspec/adr/0231-signing-in-syncs-every-connection.md - automatic sync, superseded in part

## Repository-Level ADRs Created

- openspec/adr/0238-account-access-needs-the-server-owners-consent.md - the owner allows one account, enforced by the server

## Notes

- ADR-0230 and ADR-0231 are unedited.
