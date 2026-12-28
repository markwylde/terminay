## 1. Keep only the failed account's items

- [x] 1.1 Add a regression test with two accounts on one source and a second source, `// @covers pull-requests-and-issues: A failed refresh keeps the loaded pull requests and issues`; verified by it failing on unchanged code
- [x] 1.2 Match kept items on source id and origin in `src/forge/forgeListController.ts`; verified by `node --test --test-force-exit --test-timeout=120000 src/forge/forgeListController.test.ts` passing
- [x] 1.3 Check the whole change; verified by `openspec validate --all`, `node scripts/spec-coverage.mjs`, lint and typecheck passing
- [x] 1.4 List each item once when an account fails part way through a page, and never report no account while items are kept; verified by their tests in `src/forge/forgeListController.test.ts`, which failed first
