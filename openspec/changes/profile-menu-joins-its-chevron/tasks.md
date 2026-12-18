## 1. Reproduce

- [x] 1.1 Add E2E tests to `e2e/shell-profiles.spec.ts` that press the chevron and assert a menu joined to it with no dialog or dimmed backdrop, and that neither the menu nor Settings › Shell shows `system`, `account` or `etc-shells`. Verified by running them through `npm run test:e2e` on unchanged code: both failed for the reasons in #1326 (no menu; "system · Available · Server default", "account · Available", "etc-shells · Available").

## 2. Design system

- [x] 2.1 Export `Menu` from `packages/design-system/src/menus.tsx` (with `onJoin`), render it from `MenuButton`, add `MenuItem.mark` and `MenuItem.group`, and a search field with group headings past seven items, sharing `Choice`'s key handling. Verified by `test/menus.test.mjs` for the filter and threshold, under `npx turbo run test --filter=@terminay/design-system` (builds first).
- [x] 2.2 Add a long menu and a menu from a plain button to the kitchen sink's Menus entry and list `Menu` in its components. Verified by an E2E test in `e2e/design-system.spec.ts`, through `npm run test:e2e`, for every scenario of "A menu can grow out of any button, and a long one searches", and by `rules.test.mjs`.

## 3. Profile menu

- [x] 3.1 `src/components/shellProfileSource.ts` words each source, taking a string and returning nothing for an unknown one, with `shellProfileSource.test.ts` added to the `smoke` script. Verified by `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types` on it.
- [x] 3.2 Replace the profile dialog in `src/App.tsx` with a `Menu` in `Dark`, anchored to the asking group's chevron (or at the top of the workspace without one), opening the terminal in that group, with focus falling back to the active terminal and stale catalogue responses dropped; pass the asking element from `useTerminalDockviewWindowController.ts`; remove the dialog's CSS and record the lower count with `npm run check:ui -- --update`. Verified by the 1.1 menu test passing, and by tests for the Command Bar route with Escape returning focus to the terminal, the tab context menu in a second group, and the 390px sheet.
- [x] 3.3 Word sources in `ShellProfilesSettings.tsx` with the same helper and search them. Verified by the 1.1 settings test passing.
- [x] 3.4 Move `e2e/home-tabs.spec.ts`'s "no chooser" check and `scripts/probe-windows-desktop.mjs` to the menu. Verified by home-tabs passing through `npm run test:e2e` and the probe's script reading the menu's roles.

## 4. Checks

- [ ] 4.1 Typecheck, lint, `npm run check:ui`, `node scripts/spec-coverage.mjs`, `openspec validate --all`. Verified by each exiting 0; the new tests name their requirements in a plain comment until the archive pull request turns them into `@covers` lines.
- [ ] 4.2 Screenshots: the open menu at 1280 and 390 wide (dark, as the workspace is on a light or dark system), and Settings › Shell light and dark. Verified by attaching them to the pull request.
- [ ] 4.3 CI is green. Verified by `~/work/terminay-bin/pr-wait-ci.sh` reading back every Gitea status as `success` or `skipped`.
