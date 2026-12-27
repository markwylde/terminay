## 1. Reproduce

- [x] 1.1 Add `scripts/reconnect-keeps-library-edits-harness.tsx` and its test: the real `useMacroEditor` over replaceable fake clients. Verified: all cases fail on unchanged code with the old script and Saved.

## 2. Keep the edits

- [x] 2.1 `LibraryAutosave`: `rebind`, resend a save that failed on a replaced client, `resume` sends what is held. Verified by `libraryAutosave.test.ts`, including an unanswered save and a refused reset.
- [x] 2.2 `useLibraryAutosave` keyed by library and server id, with `retainedLibraries.ts` for unmounted unsaved stores; macro and workflow editors use it. Verified by the reproduction test, including the remount, unfocused-group field and `@covers terminal-workflows` cases, and the retention test in `libraryAutosave.test.ts`.
- [x] 2.3 `ConnectedWebRendererWorkspace` and `SettingsWindow`: keep the server shown, pass its id and client as a pair, reopen Settings over retained edits. Verified by `settingsConnection.test.ts` and `npx tsc --noEmit -p tsconfig.json`.

## 3. Wire up and check

- [x] 3.1 Add the test to `test:scripts:browser` and sync the requirements into the main specs. Verified by `scripts/script-test-reachability.test.mjs` and `node scripts/spec-coverage.mjs`.
- [ ] 3.2 Run lint, typecheck, `check:ui`, `check:boundaries`, `openspec validate --all`, and the affected test scripts. Verified when all pass.
