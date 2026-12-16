## 1. Contract first

- [x] 1.1 In `scripts/ci-docs-only-gate.test.mjs`, add `openspec-all` to the always-run set and a test tagged `// @covers pull-request-ci: Every active change validates on every change` asserting the job has no `needs:` and no `if:`, has `timeout-minutes: 5` and `TERMINAY_CI_JOB_TIMEOUT_MINUTES: 5`, runs `run-ci-command.mjs 180000 npx --yes --fetch-retries=3 ...` with the same `@fission-ai/openspec` version as spec-checks and `validate --all --no-interactive`, has no `continue-on-error`, and installs nothing. Update the file's header comment. Verify: the new test fails on unchanged `ci.yml`.
- [x] 1.2 In `scripts/provider-portable-ci.test.mjs`, add `openspec-all` after `spec-checks` in the job list. Verify: it fails on unchanged `ci.yml`.

## 2. CI job

- [x] 2.1 Add the `openspec-all` job ("Validate every OpenSpec change") to `.gitea/workflows/ci.yml` after `spec-checks`: watchdog, pinned checkout with `persist-credentials: false`, pinned `setup-node` with `package-manager-cache: false`, one validate step under the watchdog shell. Add it to `critical-path.needs`. Update the ADR-0171 comment above `changes`. Verify: tests 1.1 and 1.2 pass; `scripts/ci-critical-path.test.mjs`, `scripts/task20-ci-security.test.mjs` and the watchdog checks in `scripts/provider-portable-ci.test.mjs` pass.
- [x] 2.2 Update the `addedActiveChanges` comment in `scripts/ci-change-scope.mjs`, which says a PR is never failed for another change's stale deltas. Verify: `scripts/ci-change-scope.test.mjs` passes.

## 3. Specs, ADR and checks

- [x] 3.1 Sync this change's deltas into `openspec/specs/pull-request-ci/spec.md`. Verify: `node scripts/spec-coverage.mjs` passes.
- [x] 3.2 Index ADR-0214 in `openspec/adr/README.md` and mark ADR-0171's row superseded by 0214 in part, without editing ADR-0171. Verify: the README row links the new file.
- [x] 3.3 Run the specification-checks test list plus `scripts/task20-ci-security.test.mjs` with `node --test --test-force-exit --test-timeout=120000`, and `openspec validate --all`. Verify: all pass, `validate --all` exits 0.
