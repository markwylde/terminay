## Context

The server stores a template step's `after` as step ids and accepts, on upsert,
request ids that only name earlier steps of the same request; it assigns its own
ids and rewrites `after` (ADR-0128). Bundles carry no ids (ADR-0111).

## Goals / Non-Goals

**Goals:** the graph survives export, import and server-to-server copy, and counts
in comparison. **Non-Goals:** server or protocol changes; any visual change.

## Decisions

- **Positions, not ids.** A step's `after` is a list of zero-based positions of
  earlier steps, ascending. Positions are content, so they break no ADR-0111 rule.
- **Only when not the default.** Default steps omit `after`, so linear templates
  keep the same portable form, fingerprint and bundle version as before.
- **One canonical form.** Validating a bundle item sorts `after` and drops a
  default one, so a hand-written file still compares equal to a server's copy.
- **Short request ids, only on steps that are waited on** (`p0`, `p1`, ...).
  Longer or unneeded ids would count against the server's 56 KiB request bound.
- **Version 3.** An older reader refuses the file by version rather than by an
  unknown field. Version 3 also covers built-in shell profile references.
  Validation does not depend on the declared version.

Alternatives rejected: step ids in bundles (forbidden by ADR-0111); always
writing `after` (changes every linear fingerprint and bundle version).

## Risks / Trade-offs

Boundary: a bundle is untrusted input. `after` is validated in full (whole numbers,
earlier steps, no repeats, at most 200 in total) before anything is shown, and the
target's own validation still applies (ADR-0111 rule 1).

The portable 56 KiB check counts positions, the server counts ids, so a template
at the bound may be refused on apply; the result shows that error. A server older
than ADR-0128 ignores `after`; the matrix then shows **differs**.
