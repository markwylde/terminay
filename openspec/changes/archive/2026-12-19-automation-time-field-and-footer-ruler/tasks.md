## 1. Reproduce

- [x] 1.1 Add E2E tests to `e2e/automations-ui.spec.ts` for the 24-hour time and for Save on the ruler at 1280px and 390px — verified by all three failing on unchanged code for the reasons in issue #1336

## 2. Time field

- [x] 2.1 Add the time parser and `timeText` to `automationsModel.ts`, refused first by `formToDraft` on a `time` field, and only while a schedule preset asks for a time — verified by new cases (`00:00`, `23:59`, `24:00`, `905`, `9:5`, empty, event trigger) in `scripts/automations-model.test.mjs`
- [x] 2.2 Make **At** a text field in `AutomationEditor.tsx`: live schedule, tidied on leaving, reason on the field, focus on refusal through `FIELD_ATTRIBUTE` and the field's `data`, no next runs while refused and nothing below moving, no false unsaved edit (model test) — verified by the E2E tests for `automations: Schedule trigger`: the one from 1.1 for `15:45`, and a new one covering `905`, `25:00` on leaving and on saving, Enter in the field, a click below it, editing another field, changing the day, and recovery by a valid time, another preset, the cron expression and an event trigger

## 3. Footer

- [x] 3.1 Take the inline padding off `.automation-editor__foot` — verified by the E2E test for `automations: Automations screens are built from shared parts in cards` at 1280px and 390px

- [x] 3.2 Remove the requirement this test now covers from `openspec/coverage-gaps.json` — verified by `node scripts/spec-coverage.mjs`

## 4. Verification

- [x] 4.1 `npm run lint`, `npx tsc --noEmit` and `npm run typecheck:workspaces`, `npm run check:ui`, `node scripts/spec-coverage.mjs`, `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types scripts/automations-model.test.mjs` and `openspec validate --all` pass
- [x] 4.2 `npm run test:e2e -- e2e/automations-ui.spec.ts` passes, and light and dark screenshots at both widths are looked at and on the pull request
- [x] 4.3 Every Gitea commit status on the pull request head SHA is `success` or `skipped`
