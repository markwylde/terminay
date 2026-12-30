## 1. Command routing

- [x] 1.1 Route the shared New project command through the workspace view's existing creation flow. Verify it by invoking the visible, enabled native menu item and the browser menu with empty Home, Home beside a project, and a start chooser in front.
- [x] 1.2 Dispatch the configured New project shortcut from Home and start choosers using the view's existing repeat handling. Verify it in Chromium with a held shortcut and in Electron with a rebound accelerator.

## 2. Regression verification

- [x] 2.1 Keep the failing baseline tests and rerun them through Docker after the fix. Assert one new project and its visible chooser, and verify that the prior awaiting project still has its own chooser. Tag the tests for Projects awaiting a start choice.
- [x] 2.2 Run lint, renderer typechecking, OpenSpec validation, and spec coverage.
