## 1. Reproduce

- [x] 1.1 Add a browser regression and run `npm run test:e2e -- e2e/browser-menu-shortcuts.spec.ts --workers=1` on the unchanged app. In Docker, the reassignment test showed `Control+T` instead of `Control+Alt+T` and left one terminal tab instead of three. The cleared-binding test retained `Control+R` and failed to set the project root.

## 2. Implement

- [x] 2.1 Route application menu rows through named command dispatch. Verify with Docker `npm run test:e2e` that the browser regression opens a terminal after reassigning its former shortcut and that the three unbound commands work from the menu.
- [x] 2.2 Resolve shortcut hints from live settings. Verify visible text and `aria-keyshortcuts` after rebinding, and their absence for cleared shortcuts. Cover the compact menu and unit-test platform and special-key ARIA formatting.
- [x] 2.3 Add the regression's `@covers` tag and remove the matching entry from the coverage gap list. Verify with `node scripts/spec-coverage.mjs`.

## 3. Verify

- [x] 3.1 Run the browser regression, the browser menu capability contract tests, lint, typecheck, and OpenSpec validation. Capture the corrected hint in both appearances for the PR.
