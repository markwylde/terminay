## 1. Shape

- [x] 1.1 Add `--tds-radius-mark` to the design-system tokens; verified by `npm run check:ui` raising no count
- [x] 1.2 Draw the remaining compact drawer and project switcher swatches as rounded squares with that token; verified by the end-to-end test in 2.1
- [x] 1.3 Remove the colour mark from the compact chrome row and the compact switcher header; verified by the end-to-end test in 2.1

## 2. Verification

- [x] 2.1 Add an end-to-end test that, at phone width, the chrome row and switcher header carry no colour mark and a search result's mark is a rounded square; verified by `npm run test:e2e -- e2e/project-tabs.spec.ts`
- [x] 2.2 Sync the delta to the main spec, and run `openspec validate --all`, `openspec validate --all --archived` and `node scripts/spec-coverage.mjs`; verified by no failure
