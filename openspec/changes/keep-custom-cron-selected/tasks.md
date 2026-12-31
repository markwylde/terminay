## 1. Reproduce

- [x] 1.1 Run the Custom cron browser test against the unchanged editor on desktop and touch with the default 15-minute and pasted 10-minute intervals. Record that Repeat still reads Every N minutes and retain the before screenshots.

## 2. Implement and verify

- [x] 2.1 Keep Custom selected in the editor, clear the preset input drafts, and select the preserved expression on entry from Repeat. Verify that the regression test sees the selected label, hidden interval field, and focused input with the entire value selected.
- [x] 2.2 Verify accurate next runs and hidden preset fields when a custom edit matches a preset, no preview for an invalid expression, and return to a preset on explicit choice. Verify direct raw edits from a preset still show the inferred selection.
- [x] 2.3 Leave a refused daily time for Custom and save the last valid expression. Verify that its preview returns and the saved automation shows the expected schedule.
- [x] 2.4 Run the automation E2E tests through Docker. Capture the matching 1120 × 780 desktop and 390 × 844 touch after screenshots and check that the editor fills its pane. Validate OpenSpec and the tests tagged for the Schedule trigger requirement.
- [x] 2.5 Verify that selecting Custom with a mouse clears a refused minute interval and focuses the expression. Save an expression that matches no preset, reopen it, and edit it to match a preset while Custom stays selected.
