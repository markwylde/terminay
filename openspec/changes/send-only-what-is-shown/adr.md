# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-04
- Reviewer: Claude (for Mark Wylde)
- Change: send-only-what-is-shown

## In-Force ADR Context Reviewed

Depth of review: ADRs were screened by title; those touching remote
transport, protocol framing, terminal presentation and diagnostics were read
against this change.

- ADR-0011 and ADR-0015 (hosted relay and direct signaling): the relay still
  carries signaling only. Compressed frames travel inside the authenticated
  application lane.
- ADR-0167 (direct signaling host on loopback): unaffected.
- Terminal presentation and congestion ADRs: positions, checkpoints, skips
  and the replay window are unchanged. Compression is applied after every
  delivery decision, and parking uses the existing detach and resume
  operations.

## Repository-Level ADRs Created

- ADR-0168: remote connections carry only on-screen terminals, in compressed
  frames.

## Notes

The highest ADR sequence number in use before this change is 0167.
