## 1. Editor

- [x] 1.1 Keep the interval editable at `1` and when cleared. Rerun the three baseline Docker E2E cases in `e2e/automations-ui.spec.ts` and assert the completed expression, selected preset, live preview, and reopened value.
- [x] 1.2 Refuse incomplete and out-of-range intervals on Save. In Docker E2E, verify Backspace clears the field, the draft survives blur, and a refused save focuses the field with its error.
- [x] 1.3 Reset the draft when the schedule is set with another preset or the raw expression. Verify explicit preset selection and equivalent raw cron edits in Docker E2E.

## 2. Coverage

- [x] 2.1 Verify an actual clipboard paste and keyboard stepping through `1` in Docker E2E. Check the cron, description, next-run cadence, and saved value.
- [x] 2.2 Verify the interval in Chromium at 1120px with a mouse and 390px with touch emulation in Docker E2E. Capture the completed interval, cron expression, and next-run preview in light and dark.
- [x] 2.3 Run `openspec validate --all` and `node scripts/spec-coverage.mjs`. Use the existing `@covers automations: Schedule trigger` tag for the interval tests.
