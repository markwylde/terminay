## 1. Reproduce

- [x] 1.1 Add a revision bump (`__harness.bump`) and controllable triggers replies (`__triggerReplies`) to `scripts/bots-ui-harness.tsx`. Verified: the new tests drive them.
- [x] 1.2 Add `scripts/bots-ui.test.mjs` tests tagged with the two new requirements: Memories loads while the revision moves every 40 ms; Triggers reads each list at most twice for ten moves in 300 ms. Verified: both fail on unchanged code.
- [x] 1.3 Rework the older-answer test so a slow read for a revision move races a Run now read (`now()`), and the slow read answers last. Verified: it fails on unchanged code.

## 2. Live-read controller

- [x] 2.1 Add `src/workspace/bots/liveReads.ts`: `liveReads()` (now, changed, dispose; one-second interval; sequence guard; one read out for server changes; trailing read) and `useLiveReads()` (reads at once on new inputs and marks the revision seen; new controller per mount; callbacks in refs; returns `now`). Verified by 2.2.
- [x] 2.2 Add `src/workspace/bots/liveReads.test.ts` with `node:test` mock timers: a quiet change reads at once; a burst reads once per interval and the last change is read; repeated changes never push the trailing read back; a change while a read is out waits, then one read follows; `now()` supersedes, clears a pending trailing read, and an older answer or error is dropped without ending the newer read; a rejected or throwing read ends and still runs the trailing read; dispose stops everything. Add it to `test:workspace-models`. Verified: `npm run test:workspace-models` passes.

- [x] 2.3 A read out for `STUCK_READ_MS` (ten seconds) is superseded by the next change, and the trailing wait is clamped to the interval; remove the now unused `useThrottledValue`. Verified: unit tests for a stuck read and a clock stepping back pass.

## 3. Panels

- [x] 3.1 `BotMemoriesPanel`: read through `useLiveReads`, keyed on client, bot id, settled search and pinned paths by value; `now()` after save/create, pin and delete commit; the revision goes through `changed()`. Verified: the Memories reproduction test and existing Memories tests pass.
- [x] 3.2 `BotTriggersPanel`: the three lists are one read through `useLiveReads`; actions, editor saves and resumes call `now()`; the revision goes through `changed()`. Verified: the Triggers reproduction tests and existing Triggers tests pass.
- [x] 3.3 `useTabCounts` in `BotTab.tsx`: read the counts through `useLiveReads`, with the bot's sessions array as its change signal while the counts are shown. Verified: existing tab-count tests in `scripts/bots-ui.test.mjs` pass.

## 4. Specs and checks

- [x] 4.1 Sync the delta specs into `openspec/specs/terminay-bots/spec.md` and `openspec/specs/bot-triggers/spec.md`. Verified: `node scripts/spec-coverage.mjs` passes.
- [x] 4.2 `openspec validate --specs --no-interactive` and `openspec validate bot-panels-keep-up-with-streaming --type change --no-interactive` pass, as CI runs them.
- [x] 4.3 `npx tsc --noEmit -p .`, `npm run lint` and `npm run check:ui` pass. Verified by exit status.
- [x] 4.4 Both `test:bots-ui` shards pass. Verified by exit status.
