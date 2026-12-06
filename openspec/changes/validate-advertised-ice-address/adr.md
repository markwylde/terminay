# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: DeepSeek (OpenCode)
- Change: validate-advertised-ice-address

## In-Force ADR Context Reviewed

- openspec/adr/0034-no-media-relay-reachability-from-candidates-and-routing-hints.md — an advertised address is a routing hint, never a trust input; it changes no key pinning, transcript, pairing material, or admission. Refusing a hint that names no peer (the unspecified address) or is not an address at all stays inside that decision and crosses no authority boundary.

The Firefox connectivity-check behaviour behind the loopback refusal is the
reason for that rule; it is stated in the `daemon-cli` and `remote-access`
specs, not in a separate ADR.

## Repository-Level ADRs Created

- None: the change validates existing CLI and server input more strictly and introduces no durable architectural decision.

## Notes

Highest number in use before this change: 0182.
