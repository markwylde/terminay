## Why

Someone who uses a remote terminal is relying on the integrity of the code they
installed and the code their browser downloaded. Nothing in the repository says
in one place what is trusted, what is encrypted, what survives a lost device, or
how a release reaches a machine, and several release controls are only true
because a workflow happens to be written that way. No signing failure is alleged
(issue #1634, P2 assurance work).

## What Changes

- An engineering security overview of the remote-access trust model, with every
  statement cited to shipped code, reconciled with ADR-0011, ADR-0230 and
  ADR-0231. Unmerged work (#1632, #1633) is labelled as pending.
- A release and update integrity trace for each operating system and release
  path, with a release checklist that separates automated checks from operator
  checks and reports missing evidence as unknown.
- Automated checks over repository configuration for release invariants that no
  test holds today.
- The per-platform evidence matrix, open findings and the independent-review
  scope go to the private pull request only, because `main` is mirrored to a
  public repository.

Not in scope: publishing a release, touching credentials, changing trust roots,
contacting reviewers, or changing product code.

## Capabilities

### New Capabilities
- `release-assurance`: the repository configuration invariants a release relies
  on, and the security documentation that describes them.

### Modified Capabilities

- `pull-request-ci`: a change under `docs/security/` counts as code.

## Impact

`docs/security/`, `scripts/release-assurance.test.mjs`, the
`test:release-config` script (already run by CI through
`test:release-evidence`), `scripts/ci-change-scope.mjs`,
`docs/product-overview.md`, `openspec/specs/`. Terminology follows terminay.com PR #207.
