## 1. Resolve export dependencies

- [x] 1.1 Reject duplicate source matches in bundle dependency collection. Run `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types --test-name-pattern=1543 src/importExport/importExport.test.ts` and compare it with the recorded issue-specific failure.
- [x] 1.2 Cover a mixed selection using duplicate custom shell profiles with folded names, and successful export with unrelated duplicates and same names across kinds. Tag the tests for `Ambiguous dependencies block bundle export` and run `npm run test:import-export`.

## 2. Verify the change

- [x] 2.1 Sync the delta into the main spec. Run `openspec validate --all` and `node scripts/spec-coverage.mjs`.
- [x] 2.2 Trace the existing handler from dependency collection to the notice and verify that collection must succeed to reach the save bridge. Run `npm run lint`, `npx tsc --noEmit` and `npm run test:import-export`.
