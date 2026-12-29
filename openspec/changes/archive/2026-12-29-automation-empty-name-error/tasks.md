## 1. Reproduce

- [x] 1.1 Add and run the Docker E2E regression on the unchanged app. Verify the 1120px and 390px cases fail on Name focus, visibility and accessible description.

## 2. Implement

- [x] 2.1 Refuse empty and whitespace-only names before other local validation. Update the schedule test fixture to supply a valid name. Verify with `node --test --test-force-exit --test-timeout=120000 scripts/automations-model.test.mjs` after building workspace dependencies.
- [x] 2.2 Render the shared Name field error and scroll the field group into view with focus. Verify with the original Docker E2E regression, including saving the original command after correcting the name. Cover blank-name submission in an existing automation via Enter.
- [x] 2.3 Remove the automation editor Save requirement from the gap list and verify with `node scripts/spec-coverage.mjs`.

## 3. Verify

- [x] 3.1 Capture the error state in light and dark device appearance at 1120px with a mouse and 390px with touch. Check the theme attribute and compare the inline placement and visible field against the issue mockups.
