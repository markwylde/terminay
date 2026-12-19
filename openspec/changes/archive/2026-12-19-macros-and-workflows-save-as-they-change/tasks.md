## 1. Reproduce

- [x] 1.1 Add `e2e/settings-library-autosave.spec.ts`: edit a macro and a workflow without pressing anything and expect them stored, with "Saved" and no Save or Discard. Verified by its recorded failure on unchanged code.

## 2. Autosaved library store

- [x] 2.1 Add `src/components/settings/libraryAutosave.ts` (draft, due times, single-flight save, held-back items, merge, stale retry) with unit tests for: idle, leave and immediate saves; typing during a save; a held-back item beside a saved one; a refusal and Try again; a change from elsewhere; one's own event arriving first or late; a category renamed elsewhere; a stale save; a replaced library. Verified by `node --test --test-force-exit --test-timeout=120000`, run in CI.

## 3. Editors

- [x] 3.1 `useMacroEditor` uses the store, finds problems per macro before normalisation, saves scripts and choices on leaving, and shows a reset default. Verified by unit tests of its adapter and the macros E2E suite.
- [x] 3.2 `useWorkflowEditor` uses the store; prompts save on leaving or closing; new steps take the server's ids by row key, also after a move during the save; the editor stays enabled. Verified by unit tests of the id merge and the workflows E2E suite.
- [x] 3.3 Both views use the header's one status, show why an item is not saved, and offer Try again only for a refused save. Save, Discard, `SettingsDiscardButton`, the narrow-window hide rule and "Discard" wording are removed. Verified by the reproduction test passing.
- [x] 3.4 Deleting a macro or workflow, and removing a step with a prompt, asks first. Verified by E2E.

## 4. Leaving and closing

- [x] 4.1 Leaving the server or closing in-page Settings saves first; the prompt offers Keep editing and Discard, only for what could not be saved. Both go through the one leave guard. Verified by `e2e/settings-places.spec.ts`, for what is saved and what is not.
- [x] 4.2 Closing the native window or quitting gives a save up to a second before asking; a reload asks at once; the native question says the changes could not be saved. Verified by unit tests of `electron/unloadGrace.ts` with the quit gate, and by E2E that closes and quits just after typing, and with an edit that cannot be saved.

## 5. Tests and specs

- [x] 5.1 Update the tests that press Save or Discard: `e2e/macros`, `workflows`, `workflow-dag`, `settings-collections`, `settings-places`, `import-export` and `app` specs, `scripts/workflow-ui.test.mjs` and `scripts/task14-settings-client-path.test.mjs`. Verified by those suites.
- [x] 5.2 Sync the main specs and tag the tests. Verified by `node scripts/spec-coverage.mjs`.
- [x] 5.3 Update the `unified-settings-window` and `settings-server-rail` deltas to this contract. Verified by `openspec validate --all`.
- [x] 5.4 Capture both editors, on the list and open, saved and not saved, in dark and light, at 1280 and 390 wide. Verified by the images in the pull request.
