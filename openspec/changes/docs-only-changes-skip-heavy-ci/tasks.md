## 1. Reproduce

- [x] 1.1 Write `scripts/ci-docs-only-gate.test.mjs` and run it against the unchanged `ci.yml`. Verified when it fails because no `changes` job exists and every heavy job runs unconditionally. Record the command and output for the PR.

## 2. Classifier

- [x] 2.1 Add `scripts/ci-change-scope.mjs` with `isDocsOnlyPath`, `classifyChangedPaths`, `addedActiveChanges`, `decideChangeScope` (injected git and status fetch) and a CLI that writes `code=` and `openspec-changes=` to `$GITHUB_OUTPUT`. Verified by 2.2.
- [x] 2.2 Add `scripts/ci-change-scope.test.mjs`. Verified when it passes under bounded `node --test`. It covers:
  - allow-list samples, mixed changes and an empty change;
  - against a temporary git repository: a pull-request three-dot diff where the base moved on, a push range, a zero `before`, a non-ancestor `before` and a missing base;
  - a docs-only push whose predecessor is success, pending, failure, or whose status read throws;
  - an unknown event;
  - added active changes, excluding archived and edited ones; `docs/operations/` as code; a push walking past status-less commits to the last verified one.

## 3. Workflow

- [x] 3.1 Add the `changes` job at the top of `.gitea/workflows/ci.yml`:
  - watchdog arm step, `timeout-minutes` and `TERMINAY_CI_JOB_TIMEOUT_MINUTES`;
  - pinned checkout with `fetch-depth: 0` and `persist-credentials: false`;
  - the classifier, given the pull-request base and head SHAs, `before`, and the read-only token.

  Verified by 3.4.
- [x] 3.2 Add the `spec-checks` job:
  - `needs: changes` and no `if`;
  - pinned setup-node with `package-manager-cache: false`;
  - bounded `npx` with three fetch retries running `@fission-ai/openspec@2.2.0` `validate --specs`, then each change the PR adds;
  - one bounded `node --test` over the build-free spec and doc tests, through the watchdog shell.

  Verified by 3.4 and 4.2.
- [x] 3.3 Give every other job `changes` in `needs` (flow form beside an existing dependency) and `if: needs.changes.outputs.code == 'true'`. Verified by 3.4.
- [x] 3.4 Run `scripts/ci-docs-only-gate.test.mjs`. Verified when it now passes.
- [x] 3.5 Update the existing CI contract tests. Verified when `provider-portable-ci`, `e2e-container-contract`, `standalone-systemd-restart` and `ghcr-image` pass, and `task20-ci-security` shows only its three failures from `main`.
  - `provider-portable-ci.test.mjs`: the job list; the producer needs only `changes`; the floor and restart jobs need `[changes, linux-artifacts]`; the shards need `[changes, e2e-image]`; bot ownership allows only the docs-only `if`.
  - `e2e-container-contract.test.mjs` and `standalone-systemd-restart.test.mjs`: the `needs` shape.

## 4. Specification checks

- [x] 4.1 Confirm that every test the `spec-checks` job names passes on this branch. Leave out `active-task-classification`, `spec-task-links` and the stale source-assertion tests, which fail on `main` (design decision 5). Verified by 4.2.
- [x] 4.2 Run the `spec-checks` test command from a clean checkout with no `node_modules`. Verified when every file passes and `openspec validate --specs` plus `validate docs-only-changes-skip-heavy-ci` pass.
- [x] 4.3 Add the two new tests to `npm run smoke`. Verified when the "unit jobs cover test:ci" contract and `npm run lint` pass.

## 5. ADR

- [x] 5.1 ADR-0169 and its index row, 0010 and 0036 marked superseded in part, and the missing 0168 row added. Verified with `openspec validate docs-only-changes-skip-heavy-ci`.

## 6. Prove it on Gitea

- [x] 6.1 Open the PR (a code change). Verified with `GET /commits/{sha}/statuses`: 32 contexts, each `success` (`changes` reporting `code=true` is shown by every heavy job running).
- [x] 6.2 Push a throwaway branch with one docs-only commit on top of the PR branch, and open a PR against the PR branch. Verified when its statuses, read across every page, show 32 contexts:
  - `changes` and `spec-checks` are `success`;
  - every other check, including all 18 E2E shards and the macOS smoke, is `skipped` within minutes;
  - the combined state is `success`.

  Record the list in the main PR, then close the throwaway PR unmerged and delete its branch.
- [ ] 6.3 After merge, check the first docs-only push to `main`. Verified when the heavy jobs skip only if the previous commit was green.
