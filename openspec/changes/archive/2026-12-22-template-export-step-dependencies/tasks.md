## 1. Portable form

- [x] 1.1 `templateToPortable` carries non-default `after` as positions; verified by the #1451 test and a linear-template assertion
- [x] 1.2 `validatePortable` accepts, checks and canonicalises `after`; verified by a test of refused and canonicalised values
- [x] 1.3 `writeItem` maps positions back to short request ids; verified by written-graph tests for add and replace

## 2. Bundle version

- [x] 2.1 `encodeBundle` records 3 for a template with `after`, decode accepts 1 to 3; verified by a round-trip test, a version 1 linear assertion, and the unknown-version test moved to 4

## 3. Checks

- [x] 3.1 Sync the delta into `openspec/specs/`, update renamed `@covers` tags; verified by `node scripts/spec-coverage.mjs`
- [x] 3.2 `npm run test:import-export`, typecheck, lint and `openspec validate --all` pass
