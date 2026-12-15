# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: DeepSeek (OpenCode agent)
- Change: release-notes-reject-truncated

## In-Force ADR Context Reviewed

- openspec/adr/0110-three-release-tracks-and-a-canary-that-is-signed-but-not-notarized.md - stands; the release tracks and their notes handling are unchanged, only the shared AI generator's validation is tightened.
- openspec/adr/0027-desktop-updates-in-place-from-github-release-metadata.md - stands; the release body is still published with the update feed, and this change only refuses partial bodies.
- openspec/adr/0016-self-contained-server-archives-and-release-channels.md - stands; the archive and channel behaviour is untouched.
- openspec/adr/0171-docs-only-changes-run-only-the-specification-checks.md - stands; this change edits release scripts and tests, so it runs the full CI gate rather than the docs-only subset.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. Rejecting an unfinished provider reply is a correction to existing release-tooling behaviour, not a new architectural commitment.

## Notes

No accepted ADR was edited.
