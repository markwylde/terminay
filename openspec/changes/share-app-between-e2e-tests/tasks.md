## 1. Share the app

- [x] 1.1 Add the test-only workspace reset (verify: the isolation spec passes)
- [x] 1.2 Add the shared app fixture and its Playwright project (verify: a deliberately failing test keeps its trace and the next test starts another app)
- [x] 1.3 Reject sharing specs that prepare the launch (verify: `scripts/e2e-shared-app.test.mjs`)

## 2. One job

- [ ] 2.1 Run the suite in one job (verify: `scripts/e2e-real-shard-list.test.mjs` finds every test in exactly one container, and the job passes)
- [x] 2.2 Take the suite's listing from the image (verify: a shard run deals its share without listing)

## 3. Verify

- [x] 3.1 Sync the delta into `openspec/specs/pull-request-ci/spec.md` (verify: `node scripts/spec-coverage.mjs`)
- [ ] 3.2 Read back every pull-request status and compare runner minutes with the baseline

## 4. Reduce work and isolate test setup

- [x] 4.1 Keep reset and timing overrides in test infrastructure and verify isolation.
- [x] 4.2 Run eligible journeys through Chromium and the standalone server.
- [ ] 4.3 Avoid duplicate build work and measure the job graph on Gitea.
- [ ] 4.4 Reduce diagnostic capture overhead and verify the bot rail under load.
