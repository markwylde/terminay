## 1. Fix

- [x] 1.1 Add a test that leaves the browser socket, display files and bus address as SIGKILL does, and see the next start fail with "Address already in use" (verify: the test fails on unchanged code)
- [x] 1.2 Unlink the browser socket, X socket, X lock and bus address file in `prepare_dirs` (verify: the same test passes)

## 2. Verify

- [x] 2.1 Kill and restart a real bot container running the changed `terminay-init` (verify: the second bootstrap reports ready)
- [x] 2.2 Sync the delta into `openspec/specs/bot-environment/spec.md` (verify: `node scripts/spec-coverage.mjs` passes)
- [x] 2.3 Run the bot init tests, lint and `openspec validate --all` (verify: all pass)
