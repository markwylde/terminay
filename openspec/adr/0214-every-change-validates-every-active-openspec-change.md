# ADR-0214: Every change validates every active OpenSpec change

Status: accepted, supersedes ADR-0171 in part
Date: 2026-12-16
Supersedes: ADR-0171 (the specification checks being the only job a docs-only change runs, and validating only the changes a change adds; the docs-only classification, gate and allow-list continue)

## Context

ADR-0171 had the specification checks validate the main specifications and only the active changes a change adds, so that a pull request is never failed for another change's stale deltas. A MODIFIED requirement replaces the whole main block when its change is archived. When a later change gives that requirement new scenarios, the open change can no longer be archived without dropping them, and nothing reports it. By #1073, `openspec validate --all` failed on `main` for nineteen changes, and more than forty fully implemented changes sat unarchived, so the main specifications lagged the shipped product.

## Decision

Every run of the CI workflow runs a second always-run job that validates the main specifications and every active change together (`openspec validate --all`). It waits on no other job, is never skipped on a docs-only change, installs nothing and has a hard five-minute limit. A pull request that leaves any active change invalid, including one it does not touch, fails. The specification checks keep their own validation and repository tests unchanged.

## Consequences

- `main` cannot carry a malformed delta, or a MODIFIED block that would drop scenarios main has gained, without a red check.
- `openspec validate --all` does not check that a MODIFIED, REMOVED or RENAMED header still exists on main, or that an ADDED one does not. A change can still become unarchivable that way, for example when another change renames a requirement it modifies; only archiving it reveals that.
- The author whose change moves a main requirement forward archives or rebases the open changes that modify it, in the same pull request.
- Two pull requests that each pass alone can still break validation together once both merge; the next run on `main` reports it and a small docs-only pull request fixes it.
- A docs-only change now runs three jobs: the change detector, the specification checks and the every-change validation.
