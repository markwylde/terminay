## 1. Forge sources

- [x] 1.1 Gitea `accounts()` lists an origin that cannot be asked, with its last learned login and owners. Verify: the `#1469` tests in `extensions/gitea/test/forge.test.mjs` fail before and pass after.
- [x] 1.2 GitHub `accounts()` lists such an origin as `unknown` with no owners (a known token is answered from memory). Verify: the `#1469` tests in `extensions/github/test/forge.test.mjs` fail before and pass after.
- [x] 1.3 Both ask origins concurrently, each bounded below the host's limit. Verify: a test with one origin that never answers.

## 2. Service and lists

- [x] 2.1 `ForgeService` does not set `noAccounts` when an accounts call failed. Verify: a test in `packages/server-core/test/forge-service.test.mjs`.
- [x] 2.2 `forgeListController` keeps a failed account's items by source and origin, treating an empty origin as the whole source. Verify: `#1469` tests in `src/forge/forgeListController.test.ts`.
- [x] 2.3 A failed source with an empty origin is named without empty brackets. Verify: a test in `src/forge/forgeModel.test.ts`.
- [x] 2.4 The compact page names a failed source and offers Retry, with items or without. Verify: the `#1469` tests in `scripts/forge-ui.test.mjs`.
- [x] 2.5 An item a failed account already answered is not listed twice. Verify: a `#1469` test in `src/forge/forgeListController.test.ts`.

## 3. Checks

- [x] 3.1 `openspec validate --all`, `node scripts/spec-coverage.mjs`, lint, typecheck, both extension suites, the forge service tests and `npm run test:forge-ui` pass.
