## 1. Reproduce

- [x] 1.1 `src/uiWording.test.ts`: spelling, command names, the Tabs page's name and "Not set". Verify: all four tests fail on unchanged code for the reasons in #1342; output kept for the pull request.
- [x] 1.2 `e2e/wording-consistency.spec.ts`: the same in the running app, and Show tabs by command and from the Command bar with Home last on another page. Verify: it fails on unchanged code through `npm run test:e2e`; screenshots kept.

## 2. Wording

- [x] 2.1 Spell it "colour" in `src/terminalSettings.ts` and the shell profile and launch messages, rebuild those packages, and say so in rule 46 and the visual guide. Verify: the spelling test passes.
- [x] 2.2 Name page commands "Show …" in `src/keyboardShortcuts.ts` and both lists in `src/App.tsx`; **Show tabs** in the Desktop and in-page View menus; rename the Tabs page's own control labels; use the Shortcuts names **Edit active tab** and **Edit active project** in the Command bar; name the other command in a shortcut clash. Verify: the naming tests pass, and searching "dashboard" still finds **Show tabs**.
- [x] 2.3 "Not set" for a command with no shortcut. Verify: the unit test and `e2e/app.spec.ts` pass.
- [x] 2.4 Settings search finds either spelling (`src/components/settings/settingsSearch.ts`). Verify: its unit test, and "text color" in `e2e/wording-consistency.spec.ts`.

## 3. Show tabs opens Tabs

- [x] 3.1 Route `show-dashboard` to `openHomeSection('tabs')` from the shortcut, the menus and the project Command bar, which closes. The browser's View menu dispatches the command, not a key press. Verify: `e2e/wording-consistency.spec.ts` starts with Home on Bots and ends on Tabs by both routes; `e2e/workspace-dashboard.spec.ts` passes without pressing Tabs in the sidebar; `scripts/browser-app-capability-boundary.test.mjs` checks the browser menu.

## 4. Check

- [x] 4.1 Update tests and `scripts/probe-windows-desktop.mjs` that name the old strings; add the unit test to `test:workspace-models`. Verify: the specs that name these commands pass: `app`, `keyboard-shortcuts`, `recordings`, `compact-chrome-switcher`, `home-tabs`, `home-workflows`, `workspace-dashboard`.
- [x] 4.2 Sync the deltas into `openspec/specs/` and update the copies in `one-window-one-server` and `unified-settings-window`; test "Management surface commands" and take it off `openspec/coverage-gaps.json`. Verify: `openspec validate --all` and `node scripts/spec-coverage.mjs` pass.
- [x] 4.3 `npm run lint`, `npx tsc --noEmit`, `npm run typecheck:workspaces`, `npm run check:ui`, `npm run test:workspace-models`, and the packages' own tests. Verify: all pass.
- [ ] 4.4 The E2E specs that use the Command bar, Shortcuts and the Tabs page, with Theme, Shortcuts and Command bar screenshots before and after. Verify: they pass, and the images render in the pull request.
