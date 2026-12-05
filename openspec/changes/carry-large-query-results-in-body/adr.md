# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude
- Change: carry-large-query-results-in-body

## In-Force ADR Context Reviewed

- openspec/adr/0106-forge-pull-requests-and-issues-come-from-pull-based-on-demand-forge-sources.md - forge lists are pull-based with an opaque continuation; the byte budget is one more reason to end a page.
- openspec/adr/0168-remote-connections-carry-only-on-screen-terminals-in-compressed-frames.md - precedent for a capability in the hello that gates a wire feature; deflate wraps the whole frame, body included.
- openspec/adr/0008-server-bundled-clients-and-protocol-blind-hosts.md - hosts stay protocol-blind; decoding lives in client-core, not in hosts.
- openspec/adr/0176-forge-images-are-fetched-by-their-source-and-cross-to-the-host-in-pieces.md - unrelated large-payload path for forge images; unchanged.

## Repository-Level ADRs Created

- openspec/adr/0177-a-json-query-result-too-large-for-the-header-travels-in-the-body.md - capability-gated `resultInBody` query results; operations still page their own answers.

## Notes

No in-force ADR is superseded.
