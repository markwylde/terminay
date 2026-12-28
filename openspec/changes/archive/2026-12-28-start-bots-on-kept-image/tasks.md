## 1. Start on the kept image

- [x] 1.1 Add a failing regression test in `packages/server-core/test/bot-engine-controls.test.mjs` tagged `// @covers bot-environment: The bot image is built locally`; after building with `npx turbo run build --filter=@terminay/server-core...`; verify it fails on unchanged code.
- [x] 1.2 Make `ensureImage` use an image with the current fingerprint after a failed build; rebuild, and verify the tests (current, outdated, missing, rebuild in flight) pass and the status still reports the failure.

## 2. Verify

- [x] 2.1 Run the server-core bot engine and environment tests, lint, `node scripts/spec-coverage.mjs` and `openspec validate --all`; verify all pass.
