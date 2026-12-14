## 1. Reproduce

- [x] 1.1 Confirm on a live delegated server that terminals stay in `holders/` and that no `workload/sessions/<id>` group is created for a newly opened terminal. Verified by `/proc/<pid>/cgroup` and score readings, and by polling `workload/sessions/` while a terminal opened (recorded in #1225).
- [x] 1.2 Add "every session id the server issues gets its own group" to `packages/server-core/test/service-cgroup.test.mjs`. Verified by running it on unchanged code and seeing it fail with an empty group for `fierce-maple:session:12`.

## 2. Fix

- [x] 2.1 `groupOf()` and `sweep()` in `packages/server-core/src/serviceCgroup/index.ts` use `isHolderSessionId`, and the local `SESSION_CGROUP_NAME` copy is removed. Verified by the test in 1.2 passing, with the existing unsafe-id and control-file cases still refused.

## 3. Checks

- [x] 3.1 `openspec validate every-terminal-joins-its-session-group`, `node scripts/spec-coverage.mjs` and Biome on the changed files pass. Verified by their output.
- [ ] 3.2 Every pull-request status on the head SHA is `success` or `skipped`. Verified by reading back the combined commit status.
