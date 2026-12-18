## 1. Reproduce

- [x] 1.1 Add an E2E test to `e2e/import-export.spec.ts` that opens Import & export, reads the sidebar's names, and asserts that the settings rows use them and that Local's cells read "On Local", not "present" - verified by it failing on the unchanged source with `ai` and `present` in the output; its screenshots are kept as the "before" pair

## 2. Names and wording

- [x] 2.1 Add `itemDisplayName(kind, name)`, reading `terminalSettingsCategories`; carry it as `label` on matrix rows and plan nodes, and sort both and filter by it - verified by unit tests: every portable category has the sidebar's label, other kinds and unknown ids keep their name, Scrolling before Shortcuts in matrix and plan, the "shortcuts" filter, and a bundle round trip that keeps `keyboard`
- [x] 2.2 Replace the fixed word for `present` with `cellText(state, column)` - verified by unit tests for the source cell, an item the source lacks, a duplicate on the source, a file column, and the seven compared states
- [ ] 2.3 Use both in `ImportExportCategory`: row name, tick box name, cells without the repeated screen-reader prefix, review title and choice, results - verified by the E2E tests, which copy Appearance through review and results and make an imported file the source
- [ ] 2.4 Cut a long server or file name inside its cell, with the full words in the title - verified by the E2E test checking that a long file name stays inside its column

## 3. Verification

- [x] 3.1 Update the existing E2E test's "present" assertion, tag the tests with `@covers` and sync the delta into `openspec/specs/server-import-export/spec.md` - verified by `node scripts/spec-coverage.mjs` and `openspec validate --all`
- [ ] 3.2 With workspace dependencies built, `npm run lint`, `npx tsc --noEmit`, `npm run check:ui`, `npm run test:ui-adherence` and `npm run test:import-export` pass - verified by their output
- [ ] 3.3 `timeout 2400 npm run test:e2e -- e2e/import-export.spec.ts` passes - verified by its output
- [ ] 3.4 Screenshots of Import & export at 1280 and 390 wide, before and after, in the pull request - verified by viewing it
