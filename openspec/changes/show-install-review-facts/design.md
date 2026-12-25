## Context

`previewDto` substitutes zero counts for a missing `audit` and hard-codes
`dependencies: []`. The installer runs with `audit: false`, so no audit result
exists. The client parser also turns a missing audit into zeros.

## Goals / Non-Goals

**Goals:** state permissions, declared dependencies, warning, and honest audit.

**Non-Goals:** running an audit; listing the transitive tree, which is not
resolved until the confirmed install.

## Decisions

- **`audit` is `null` when absent**, on the wire and in the client DTO. A result
  counts only when all four severities are non-negative integers.
- **Dependencies are the direct declarations** of the package's own manifest
  (`dependencies`, `optionalDependencies`, `peerDependencies`), as
  `name@range`, taken from the same metadata the preview already reads.
  Nothing is fetched or materialized for the preview.
- **The list is bounded on the server** (512 entries of 256 characters, the
  client's limits). Overflow is stated in the last entry. Extension
  dependencies come first, so npm declarations cannot crowd them out.
- **Permissions are shown as their manifest ids**, comma separated in one row.
- **Extension dependencies join the same list**, marked `(extension)`;
  `devDependencies` are not listed. An optional declaration overrides a runtime
  one of the same name, and a peer declaration never overrides either.
- **The client fails closed**: a preview whose permissions or dependencies are
  missing or over its bounds is rejected.
- **The warning is worded by the client**, naming the selected server; the
  server's `trustedCodeWarning` decides whether it is shown.
- **Malformed audit counts are read as absent.**
- **A window can show a server on another release**, so the preview carries
  `reviewFacts: true`. Without it the client reads the audit and dependencies
  as unknown, whatever was sent.
- **The dependency list is also bounded to 32 KiB**, because an uploaded
  preview is a command result and travels in the 64 KiB frame header.

## Relation to existing requirements

"Custom installation review and confirmation" and "Honest secret-retention
warning" ask for more than this change delivers (maintainers, repository,
declared API, capabilities, secret retention). Both stay recorded coverage gaps.

## Boundary

The strings come from an untrusted package and cross the server/client boundary.
They are bounded, stripped of control characters, and rendered as text.

## Risks / Trade-offs

Direct dependencies are not the whole tree; the row says "declared".
