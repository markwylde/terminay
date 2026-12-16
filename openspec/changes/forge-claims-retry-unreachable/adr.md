# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-16
- Reviewer: Claude (forge-claims-retry-unreachable)
- Change: forge-claims-retry-unreachable

## In-Force ADR Context Reviewed

- openspec/adr/0106-forge-pull-requests-and-issues-come-from-pull-based-on-demand-forge-sources.md - pull-based sources and the claim call this refines
- openspec/adr/0063-a-forge-extension-may-ask-the-forge-cli-for-a-token-once-never-per-refresh.md - unaffected: claims need no token
- openspec/adr/0176-forge-images-are-fetched-by-their-source-and-cross-to-the-host-in-pieces.md - unaffected
- openspec/adr/0028-no-polling-without-owner-approval.md - claim retries are bounded retries after failure (§3) and end with their project (§6); no poll is added
- openspec/adr/0011-security-trust-boundary-model.md - the extension host boundary is unchanged; claims are still validated by the host

## Repository-Level ADRs Created

- openspec/adr/0215-a-forge-claim-fails-when-the-source-cannot-tell-and-the-host-asks-again.md - claim gains a failure outcome; host owns bounded backoff retries and drops "nothing" after the cache window

## Notes

ADR-0106 stays in force: this refines the claim call without replacing it.
