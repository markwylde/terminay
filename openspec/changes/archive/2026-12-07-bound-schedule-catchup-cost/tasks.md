## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/schedule-engine-catchup-cost.test.mjs`: a per-minute cron one day behind, counting `Intl.DateTimeFormat.prototype.formatToParts` calls during `registerSource` and during `fire` after `wake`. Verified by: on unchanged code it fails with 5,196,968 calls (~15 s) for catch-up and 10,379,520 (~29 s) for wake.
- [x] 1.2 Add a bot-side test in `packages/server-core/test/bot-triggers.test.mjs` that recovers a per-minute cron after a one-day outage and counts Intl lookups. Verified by: it fails on unchanged code with 8,815,384 calls (~24 s).

## 2. `@terminay/cron`

- [x] 2.1 Add `previousOccurrence(expression, before, timeZone?)` — the last occurrence strictly before an instant, by walking calendar days backwards. Verified by: unit tests for plain, sparse (leap day) and DST gap/overlap cases, including a backwards walk through a fall-back overlap day.
- [x] 2.2 Add an optional `until` bound to `nextOccurrences` that stops the search at a deadline. Verified by: a unit test asserting occurrences up to `until`, none past it, and input validation.
- [x] 2.3 Export both from `packages/cron/src/index.ts`. Verified by: the package tests import them.
- [x] 2.4 Record the measured before/after cost in `openspec/adr/evidence/schedule-catch-up-cost.md`. Verified by: the numbers match the call-count test bounds.

## 3. Schedule engine

- [x] 3.1 Rewrite `occurrencesBetween`: find the latest occurrence with `previousOccurrence`, count a cron with one capped `nextOccurrences` call bounded by `until`, and report existence only when the caller does not need a count. Verified by: the schedule-engine tests and the new catch-up-cost tests.
- [x] 3.2 Bound `previousOccurrenceBefore` with `previousOccurrence`. Verified by: the late-wake schedule-engine tests.
- [x] 3.3 Cap the count at 1000 and verify the worst-case cost stays within the call-count bound. Verified by: the catch-up-cost test's ceiling and the evidence file.
- [x] 3.4 Cover the cap boundary (999 counted exactly, 1001 counted as 1000) and the late fire on a source that recovers its own misses (`counted: false` fires on time and records no missed count). Verified by: those tests.
- [x] 3.5 Cover the analytic `once` branch. Verified by: the existing `once` schedule-engine tests still pass.
- [x] 3.6 Clamp the recorded missed count to the bound on the wake path too: `fire` added the fired occurrence to a capped count and could record one over the bound. Verified by: a late wake past a long outage records exactly the bound.

## 4. Bot trigger recovery

- [x] 4.1 Count a cron's missed firings in `recover` with one capped `nextOccurrences` call (same 1000 bound) instead of a 1001-step `previewSchedule` loop. Verified by: the new bot-triggers catch-up-cost test and the existing trigger recover tests.

## 5. Verify and ship

- [x] 5.1 The new tests pass, with the before (failing) and after (passing) output recorded under "Reproduction" in the PR.
- [x] 5.2 Build workspace dependencies first (`npx turbo run build --filter=@terminay/server-core...`), then run the affected `packages/cron` and `packages/server-core` suites under bounded `node --test`.
- [x] 5.3 `openspec validate --all` reports this change valid, with no new failures.
- [ ] 5.4 Open the PR on Gitea with `tea`, "Closes #764", and the reproduction before/after in the description.
- [ ] 5.5 Read back every CI status on the PR head until all are success or skipped.
- [ ] 5.6 After merge, archive the change so its deltas fold into the main specs.
