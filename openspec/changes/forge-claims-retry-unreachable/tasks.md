## 1. Reproduction

- [x] 1.1 Add bounded `node --test` reproduction tests. The Gitea and GitHub extension tests make the first probe fail while the forge is unreachable and a later probe succeed. The server-core test has a claim that answers `null` while the forge is unreachable and a repository later. Verify: on unchanged code, the extension claims resolve `null` instead of failing, and the service still has no claims ten minutes later (output recorded for the PR).

## 2. Extensions fail an unknown claim

- [x] 2.1 In `extensions/gitea/src/forge.ts`, make `claim` throw `could not reach <origin>` when `isGitea` returns `undefined`, and still return `null` for `false`. Verify: the Gitea #1070 test passes, and "GitHub remote asked of Gitea" still returns `null`.
- [x] 2.2 Make the same change in `extensions/github/src/forge.ts` for `isGitHub`. Verify: the GitHub #1070 test passes, and "claim recognises GitHub remotes only" still passes.
- [x] 2.3 Set `FAILURE_RETRY_MS` to 45 seconds in both `probe.ts` files, under the host's first one-minute retry, and update their doc comments. Verify: the extension #1070 tests and the probe parsing tests fail at 44.999 s and probe at 45 s.
- [x] 2.4 Document the failure outcome on `claim` in `packages/extension-api/src/forge.ts`. Verify: `npx turbo run build --filter=@terminay/extension-api` passes.
- [x] 2.5 Fix the GitHub reproduction test to pass `cli().store`. Verify: the test still passes.

## 3. Host service

- [x] 3.1 In `ForgeService.claimOf`, keep a `null` claim for `FORGE_CACHE_MS` and a repository claim without expiry. Verify: the "null claim is reused within the cache window and asked again after it" test passes.
- [x] 3.2 Add bounded claim retries: delays of 1, 2, 4, 8, 10 and 10 minutes per `(sourceId, url)`, unref'd. Skip arming after `dispose`. Before each ask, drop the retry when the source is gone or no open project has the remote. Prune in `onContextsChanged`, `dropSource` and `dispose`. On a repository answer, drop `accountCache` for the source and emit `projects` for each project with the remote. While a retry waits, `projectClaims` skips that remote instead of asking inline. Verify: `mock.timers` tests cover unreachable-then-reachable, the full six-ask schedule (with client asks not reaching the source meanwhile), a retry answering `null`, project closed, dispose and source removal, and account refresh on success.
- [x] 3.3 In `addAccount`, throw `unavailable` ("could not reach <host>") when no claim answered with the origin and at least one failed. Verify: a test adds an origin whose claims fail and gets that error, with nothing stored.
- [x] 3.4 Tag the server tests with `// @covers forge-sources: Claim answers are kept only while they hold`, `// @covers forge-sources: Unanswered claims are asked again` and `// @covers forge-sources: Forge accounts`. Tag the extension tests with `// @covers built-in-extensions: Forge extensions claim their own remotes`. Verify: `node scripts/spec-coverage.mjs` passes after 4.1.

## 4. Specs and ADR

- [x] 4.1 Sync the delta specs into `openspec/specs/forge-sources/spec.md` and `openspec/specs/built-in-extensions/spec.md`, in the same PR as the code, as AGENTS.md requires. Verify: `openspec validate --specs` passes for both.
- [x] 4.2 Add ADR-0216 to `openspec/adr/README.md`. Verify: the index lists 0216.

## 5. Verification

- [x] 5.1 Build the workspace dependencies (`npx turbo run build --filter=@terminay/server-core...`) and compile both extensions. Then run the bounded tests (`node --test --test-force-exit --test-timeout=120000`) in server-core (`forge-service`, `forge-source-host`), extension-api, gitea and github. Verify: all pass, and the reproduction tests pass on the fixed code.
- [x] 5.2 Run `npx biome lint` on the touched files, `npx turbo run typecheck` for the touched packages, `openspec validate forge-claims-retry-unreachable` and `node scripts/spec-coverage.mjs`. Verify: each exits 0.
