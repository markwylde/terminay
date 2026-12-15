## 1. Reproduce

- [x] 1.1 Add `node --test` cases to `packages/server-core/test/bot-trigger-gate.test.mjs` for SSE and file-watch triggers: edit name, prompt and gate with the same source, then emit an event; and remove a gate the same way. Verified: all four fail on unchanged code — the new event keeps the old name and prompt, an added gate never runs, and a removed gate still runs.

## 2. Fix

- [x] 2.1 In `packages/server-core/src/botService/triggers.ts`, have `acceptObservation` record events from the saved trigger of the same bot, after its stale check. Verified: the tests from 1.1 pass.
- [x] 2.2 Have `health()` name the trigger by its saved name in condition failure follow-ups, and scope trigger lookups used here to the trigger's bot. Verified: a test renames a running trigger and reports a failure under its new name.
- [x] 2.3 Extend the tests for the remaining scenarios: gate replaced, SSE cursor survives the edit, and a firing recorded before the edit keeps its name. Verified: they pass, and fail with 2.1 reverted.

## 3. Spec and checks

- [x] 3.1 Sync the delta into `openspec/specs/bot-triggers/spec.md` and tag the tests `// @covers bot-triggers: Edits apply to a running source's next event`. Verified: `node scripts/spec-coverage.mjs` passes.
- [x] 3.2 Build with `npx turbo run build --filter=@terminay/server-core...`, then run the server-core suite with `node --test --test-force-exit --test-timeout=120000`, lint and typecheck. Verified: all pass.
- [x] 3.3 Run `openspec validate fix-trigger-edits-reach-running-sources --strict` and `openspec validate --all`. Verified: this change and `bot-triggers` are valid, and `--all` reports no failure this change introduces.
