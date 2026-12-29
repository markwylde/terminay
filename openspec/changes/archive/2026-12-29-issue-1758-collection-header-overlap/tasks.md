## 1. Reproduce the reported collision

- [x] 1.1 Run the touch regression against unchanged source at 320 and 390 px in Docker. Use `npm run test:e2e -- e2e/design-system.spec.ts --grep "collection header keeps"`. The baseline output is in `/tmp/terminay-1758-e2e-before.log`.

## 2. Implement the proposed header

- [x] 2.1 Give the shared alert a distinct, pointer-sized target and reserve space for the title, count and alert. Verify text fit, hit testing and exactly one alert activation in the same regression tests.
- [x] 2.2 Keep New bot and More in the narrow example header. Use a short command list and one phone sheet at a time and keep wide actions direct. Verify command selection and focus return with touch and keyboard, and check alert targets with a mouse and wide touch. Verify the slash search shortcut, input focus, the 600 px layout with an active filter, and the joined popup in a narrow desktop pane.

## 3. Verify the change

- [x] 3.1 Tag E2E coverage with the final requirement names and sync the deltas into the main specification before running `node scripts/spec-coverage.mjs`.
- [x] 3.2 Run the design-system E2E suite in Docker and the design-system build, typecheck and package tests. Run `npm run check:ui` and `openspec validate --all`. Capture phone and desktop frames in light and dark.
