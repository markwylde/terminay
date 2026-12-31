## 1. Reproduce

- [x] 1.1 Reproduce the duplicate name on the baseline with the selected-addition and dependency-addition regressions. Verify that both fail on the stored names after Apply reports success.

## 2. Fix and verify

- [x] 2.1 Reserve keys for all additions before processing each target. Verify both baseline regressions now pass, the copied automation binds to its named dependency, and naming handles normalized keys, consecutive suffixes, and separate kinds and targets. Tag the tests with `// @covers server-import-export: Clash choices by kind`.
- [x] 2.2 Run `npm run test:import-export`, `openspec validate --all`, and `node scripts/spec-coverage.mjs`.
