## Context

The specification-checks job validates `--specs` and then each change the diff adds (`addedActiveChanges` in `scripts/ci-change-scope.mjs`). Its doc comment states the intent: "a PR is never failed for another change's stale deltas." That intent is what let #1073 happen. A MODIFIED requirement replaces the whole main block on archive, so when main gains a scenario, every open change modifying that requirement becomes unarchivable, and CI stays green.

Boundary crossed: none at runtime. This is the CI merge-confidence gate (ADR-0010, ADR-0171); no product trust boundary changes.

## Goals / Non-Goals

**Goals:**
- `openspec validate --all` cannot fail on `main` without a red check.
- The check is cheap and always runs, docs-only changes included.

**Non-Goals:**
- Validating the archive (`--archived`); archived changes are history and are never re-applied.
- A scheduled run. The workflow already runs on every pull request and every push to `main`, which catches the regression at the commit that causes it.
- Removing spec-checks' own per-change validation (see decision 3).

## Decisions

1. **A separate job, not another step in spec-checks.** The repository owner's CI rule gives every check job that is added or changed a hard five-minute limit. spec-checks has a ten-minute limit and also runs the repository tests; a separate job keeps that job untouched and reports its own status, so a stale delta is named on the pull request without reading a log. It copies the specification-checks shape: watchdog, a shallow checkout without persisted credentials, `setup-node` with `package-manager-cache: false`, the pinned `@fission-ai/openspec@2.2.0` with fetch retries, a `run-ci-command.mjs` bound of 180 s, and no install.
   *Alternative:* replace the per-change loop in spec-checks with `--all`. Rejected: it changes a ten-minute job that also runs tests.
2. **No `needs`, no condition.** It reads nothing from the change detector, so it starts at once and is never skipped, even when the detector fails. The contract test treats it as always-run; `critical-path` waits on it like every other job.
3. **Keep spec-checks' per-change validation.** It is now redundant with `--all` for the changes a pull request adds, but it is specified behaviour of spec-checks and costs seconds; removing it is a separate decision.
4. **Delta sync now, archive later.** The main `pull-request-ci` spec takes this change's deltas in the same pull request (the `@covers` tag must name a main requirement). The change directory is archived by a follow-up pull request once this one has merged.

## Risks / Trade-offs

- A pull request can fail for an open change it does not own (for example, it adds a scenario that another change's MODIFIED block omits). That is the point: the author who moves main forward archives or rebases the deltas that depend on it, while the context is fresh.
- Two pull requests can each pass alone and break `--all` together once both merge: one adds a main scenario, the other adds a change that MODIFIES that requirement without it. `main` then turns red on the next run and every pull request fails this check until the delta is rebased. The fix is a small docs-only pull request; the window is the same as for any semantic merge conflict.
- The CLI prints a warning for every long requirement. The failing items are still marked `✗` and summarised in the `Totals:` line and the trailing `Details:` hint at the end of the log.
- The OpenSpec CLI is now downloaded by two jobs per run; both retry registry failures.
- `openspec validate --all` checks each delta's shape and that no MODIFIED block drops a scenario main has. It does not check that a MODIFIED, REMOVED or RENAMED header exists on main, so a rename in one change can still leave another unarchivable without a red check. Catching that needs an archive dry-run per change, which today would fail on four open changes that depend on sister changes still unarchived; it is left for a later change.
