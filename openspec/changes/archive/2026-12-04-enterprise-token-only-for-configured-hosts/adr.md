# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (for markwylde)
- Change: enterprise-token-only-for-configured-hosts

## In-Force ADR Context Reviewed

- openspec/adr/0063-a-forge-extension-may-ask-the-forge-cli-for-a-token-once-never-per-refresh.md - CLI token acquisition rules; unchanged, the new gate runs before any token is offered.
- openspec/adr/0029-worktree-properties-are-host-owned-typed-facts.md - forge extensions publish worktree facts; unchanged.
- openspec/adr/0028-no-polling-without-owner-approval.md - forge refresh is an approved poll; unchanged.

## Repository-Level ADRs Created

- openspec/adr/0165-a-forge-credential-goes-only-to-a-host-the-user-configured.md - an ambient forge credential is sent only to a host the user named, never to one a remote server claims to be.

## Notes

`terminay-gitea` already complies with ADR-0165: it reads no token from the environment, only per-origin `tea` logins and stored sign-in tokens. The GHES probe stays unauthenticated and still runs against untrusted hosts; it keeps deciding which origins are GitHub; it no longer decides which get a credential.
