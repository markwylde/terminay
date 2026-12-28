## 1. Reproduce the schedule mismatch

- [x] 1.1 Keep the two regression tests for #1716. On unchanged `8c92b5102`, `timeout 150 node --test --test-force-exit --test-timeout=120000 --test-name-pattern='full day range' packages/cron/test/cron.test.mjs` failed both cases. The first lost December 26–27 on edit and the second showed a monthly description with no preset.

## 2. Align descriptions and presets with day matching

- [x] 2.1 Share the scheduler's day combination rule with description and preset selection. Rebuild with `npx turbo run build --filter=@terminay/cron...` and repeat 1.1. Confirm daily descriptions and presets and December 25–29 at 10:00 UTC.
- [x] 2.2 Check both leading-star positions including steps, partial day restrictions under AND and OR, restricted months, lists, weekday names, Sunday 7 and hourly and multi-hour schedules. Assert descriptions, equivalent presets or custom state, and a weekday preview that skips the weekend.
- [x] 2.3 Exercise a time edit through the editor model's preset and preview helpers. Verify that the edited preview includes the same weekend. Tag the tests with `// @covers automations: Schedule presets preserve run days`.

## 3. Verify the change

- [x] 3.1 Run `npm run test:ci --workspace @terminay/cron`, `npm run typecheck --workspace @terminay/cron` and Biome lint on changed files. Run the bounded Node tests for `scripts/automations-model.test.mjs` and `src/workspace/bots/triggersModel.test.ts`. All must pass.
- [x] 3.2 Sync the new requirement, check the tags with `node scripts/spec-coverage.mjs` and verify `openspec validate --all` passes.
