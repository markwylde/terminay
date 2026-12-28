## Verification

Verified on 2026-12-28 after merging origin/main at 60a0e2662.

| Dimension | Result |
| --- | --- |
| Completeness | All six implementation tasks verified; one modified requirement, Schedule trigger |
| Correctness | All four added scenarios have process-backed tagged executor tests; all nine existing scenarios retained and covered by existing executor, scheduler, service and model tests |
| Coherence | All four design decisions followed; no security boundary or persistence schema changes; ADR-0207 remains in force |

`executor.ts` checks the automation ID on each pending reservation in isRunning, reserves synchronously with admission, and transfers to the active map synchronously after the initial commit. Its global bound uses active runs plus reservation-set size. Set deletion is idempotent, and fire's finally releases an initial-commit failure. `types.ts` documents the same contract for supplied controllers. The scheduler keeps no overlap state.

The added Run now/trigger/MCP pending-write tests assert previousRunStillRunning, a logged skipped occurrence, one terminal and one active run. The real ENOSPC initial-commit test proves a later scheduled occurrence starts with maxConcurrentRuns set to one. Independent-manual-reservation and unrelated-automation tests protect identity and multiplicity. Shutdown asserts no leaked per-automation state. Existing global-limit, failed-finishing-write and process-lifecycle regressions pass.

The retained schedule scenarios map to existing tests in automation-executor.test.mjs, automation-scheduler.test.mjs, automation-service.test.mjs and scripts/automations-model.test.mjs: preview/preset conversion, malformed expressions, 24-hour parsing, invalid-time refusal and clearing, previous live runs and failed outcome writes. This change does not alter those paths.

Validation: all 132 automation/model/specification-tool tests pass after the main update; the focused seven-test run passes; server-core builds and typechecks; repository lint exits 0 with existing diagnostics and the reviewer found no new warnings in modified files; requirement-coverage accounting passes; openspec validate --all passes all 157 items. See reproduction.md for exact commands and failing/passing output, and code-review.md for the required agy review.

No critical issues, warnings, skipped checks or spec/design gaps remain for this implementation. Delivery and CI are tracked in the issue workflow. The user requires archiving/spec sync in a separate PR after the bot reports merged.
