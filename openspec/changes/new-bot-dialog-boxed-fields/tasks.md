## 1. Reproduce

- [x] 1.1 Add the E2E test for the New bot dialog's Agent dropdown; verified by it failing on unchanged code

## 2. Fix

- [x] 2.1 Add `.tds-dialog-host` to the design system and its README; verified by the design-system tests
- [x] 2.2 Give the New bot backdrop the class and align the dialog's header and buttons in `bots.css`; verified by the E2E test

## 3. Verify

- [ ] 3.1 Extend the E2E test (box under its label, size matches Name, list as wide as the box, arrow keys and Enter choose, Escape closes only the list, header lines up, narrow window keeps rows), tag it `@covers`, and run it with `npm run test:e2e -- e2e/bots.spec.ts -g 1604`
- [ ] 3.2 Run the design-system tests, `check:ui`, typecheck, lint, `openspec validate --all`
- [ ] 3.3 Read the before and after screenshots, light and dark
- [x] 3.4 Sync both deltas into the main specs; verified by `node scripts/spec-coverage.mjs`
