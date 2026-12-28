## 1. Preserve the current template revision

- [x] 1.1 Add a deterministic repository regression tagged for server-owned revisioned template state. On unchanged production code, verify the late read returns revision zero and the stale save replaces the first template.
- [x] 1.2 Guard cache initialization after the backend read. Rebuild with `npx turbo run build --filter=@terminay/server-core...` and rerun the same bounded regression. Verify the late read returns revision one with the first template, the stale save conflicts, and the first template stays saved.
- [x] 1.3 Verify against a nonempty store that a late read returns the latest templates and that a save without an expected revision builds on the latest commit.
- [x] 1.4 Verify that backend read failures propagate, allow a cold retry, and preserve a cache already populated by another caller.

## 2. Verify the change

- [x] 2.1 Require successful exits from `npm run test:ci --workspace @terminay/server-core`, `npm run lint`, `npm run typecheck:workspaces`, `openspec validate --all`, and `node scripts/spec-coverage.mjs`. Retain the exact regression command and before-and-after output for the pull request.
- [x] 2.2 Sync the verified delta to the main terminal-workflows spec. Verify both new scenarios are present and spec coverage passes before archiving.
