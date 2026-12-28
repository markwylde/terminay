## 1. Tests

- [x] 1.1 Regression test in `scripts/bots-ui.test.mjs`, tagged `@covers bot-triggers: A reopened trigger sheet is current`: close an untouched sheet, switch the trigger off and rewrite its prompt, reopen, save. Make the harness's `enableTrigger` update the listed trigger. Verify: fails on unchanged code with Enabled still on.
- [x] 1.2 Test that a sheet with unsaved edits keeps them when reopened. Verify: passes before and after the fix, with the trigger changed while closed.
- [x] 1.3 Test that an edit changed back counts as no unsaved edit. Verify: fails on unchanged code, passes after.

## 2. Fix

- [x] 2.1 `BotTriggerEditor` reloads a form without unsaved edits when its trigger's saved settings change. Verify: the four tests pass.
- [x] 2.2 Review fix: a test for a sheet opened before the list is read again. Verify: fails when the form is copied only at mount, passes after.

## 3. Checks

- [x] 3.1 Build workspace dependencies, `npx tsc --noEmit`, `npm run lint`, `npm run check:ui`, `npm run test:bots-ui`, `openspec validate --all`, `node scripts/spec-coverage.mjs`, `node --test --test-force-exit --test-timeout=120000 scripts/spec-task-links.test.mjs`. Verify: all exit 0.
