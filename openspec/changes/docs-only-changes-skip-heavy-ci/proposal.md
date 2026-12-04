## Why

A pull request that only edits specifications or documentation waits on, and can fail on, the whole CI pipeline: the E2E image build, eighteen E2E shards, Linux and macOS packaging, the standalone systemd restart, the container image smoke, real WebRTC and the rest. #814 changed only files under `openspec/` and still ran all 30 checks. #810, also docs only, went red twice on the flaky systemd restart job, which no docs change can affect. Docs PRs are slow to merge and fail for reasons unrelated to them, and runners are tied up for nothing.

The pipeline has no notion of what a change touched, so it cannot tell a docs-only change from a code change.

## What Changes

- A first `changes` job in `.gitea/workflows/ci.yml` diffs the change against its base (the pull request's merge base, or the pushed range on `main`) and outputs `code=true|false`.
- A change is docs-only when every changed path is in a small, explicit allow-list:
  - root `*.md`;
  - `.md`, `.yaml`, `.png` and `.svg` files under `openspec/` or `docs/`, except the `docs/operations/` runbooks that tests read.

  Anything else counts as code, including nested Markdown and the evidence scripts under `openspec/adr/evidence/`.
- If the diff cannot be computed (a missing or unreachable base, a force push, a new branch, an empty diff, an unknown event), the job reports `code=true`. A docs-only push to `main` also counts as code unless the newest earlier commit with CI statuses is green and everything since it is docs-only, so a cancelled code run on `main` is never silently skipped.
- Every existing heavy job gets `needs: changes` and `if: needs.changes.outputs.code == 'true'`. On a docs-only change they are reported as skipped, not missing. The workflow does not use `paths-ignore` for `pull_request`.
- A new cheap job, `Specification checks`, runs on every change. It validates the main specifications and any active change the PR adds, and runs the build-free `scripts/` tests that read `openspec/`, `docs/` and root Markdown.
- A contract test fails if a heavy job loses the gate, the always-run job gains it, or the allow-list grows to cover code paths.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `pull-request-ci`: adds requirements for change detection, skipping heavy jobs on docs-only changes, docs-only pushes to `main` that follow a verified commit, always-run specification checks, and a contract test that guards the gate.
- `bot-engine-recovery`: the required real-container CI scenario applies to changes that touch code, since docs-only changes skip that job.

## Impact

- `.gitea/workflows/ci.yml`: new `changes` and `spec-checks` jobs, plus a gate on every existing job.
- New `scripts/ci-change-scope.mjs` with `scripts/ci-change-scope.test.mjs`, and a contract test `scripts/ci-docs-only-gate.test.mjs`.
- Updated contract tests: `provider-portable-ci`, `e2e-container-contract` and `standalone-systemd-restart`, for the new `needs` shape and job list.
- `package.json` `smoke`: runs the new tests.
- ADR-0170, superseding ADR-0010 and ADR-0036 in part.
- No product code, protocol or security boundary changes.
