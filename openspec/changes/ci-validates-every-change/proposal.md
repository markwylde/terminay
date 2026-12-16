## Why

A reviewer who opens `openspec/specs/` to learn what Terminay does reads a contract that lags the shipped product, and `openspec validate --all` fails on `main` (#1073). CI validates only the main specifications and the changes a pull request adds. When a later change gives a main requirement new scenarios, every open change that MODIFIES that requirement goes stale, and nothing reports it until someone tries to archive it. Nineteen changes had drifted this way before anyone noticed.

## What Changes

- A new always-run CI job, "Validate every OpenSpec change" (`openspec-all`), runs `openspec validate --all` on every run of the CI workflow (every pull request, and every push to `main`), under a hard five-minute limit. It fails when any main specification or active change fails validation.
- The job joins the change detector and the specification checks in the always-run set: it waits on no other job, needs no install, build or Docker, and is never skipped on a docs-only change. The critical-path job waits on it like every other job.
- The docs-only gate's contract test exempts the new job and asserts that it is unconditional, five minutes long and runs `validate --all`.
- ADR-0214 records the decision and supersedes ADR-0171 in part: a docs-only change now runs three always-run jobs (the change detector, the specification checks and the every-change validation), and CI validates every active change, not only those a change adds.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-request-ci`: adds "Every active change validates on every change"; "Docs-only changes skip the heavy jobs" and "The docs-only gate is guarded by a contract test" name the new always-run job.

## Impact

- `.gitea/workflows/ci.yml` (new `openspec-all` job; `critical-path` needs it; comments).
- `scripts/ci-docs-only-gate.test.mjs`, `scripts/provider-portable-ci.test.mjs` (job list and contract), the comment in `scripts/ci-change-scope.mjs`.
- `openspec/adr/0214-*.md`, `openspec/adr/README.md`.
- A pull request that leaves any active change invalid now fails CI, including one that only adds scenarios a different open change MODIFIES. Its author archives that change, if it has shipped, or rebases its delta in the same pull request.
