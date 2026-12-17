## 1. Reproduce

- [x] 1.1 Add "prepare moves strays out of holders/ and leaves the session holders (#1224)" and "prepare protects the memory of the server and its holders (#1224)" to `packages/server-core/test/service-cgroup.test.mjs`. Verified by running them on unchanged code and seeing both fail.
- [x] 1.2 Measure which groups need `memory.low` for it to have an effect, in a bounded container. Verified by the output recorded in `openspec/adr/evidence/server-memory-protection/`.
- [x] 1.3 Check under a real systemd that `daemon-reload` applies the drop-ins to a live `system.slice`, that `Delegate=io` merges, and that removal undoes them. Verified by the output recorded beside 1.2.

## 2. Server

- [x] 2.1 Move strays from `holders/` to `workload/strays/` in `prepareServiceCgroups()`. Verified by the first test in 1.1 passing, and by tests for an unreadable command line, an editor naming the entry file, a negative and a positive score, a failed move and removal once empty.
- [x] 2.2 Set `memory.low` on `server/` and `holders/`. Verified by the second test in 1.1 passing, and by tests for a tighter `memory.max` and unknown memory.
- [x] 2.3 Enable `io` and set the weights when it is offered. Verified by tests with and without the controller, with both weight files, and by the existing write-order test still enabling only `cpu`, `memory` and `pids` below `workload/`.
- [x] 2.4 Report strays and whether the protection is granted in the startup log. Verified by a test of the grant check with each level missing and with `max`, and by the log line in 4.3.

## 3. Installer

- [x] 3.1 Add `apps/terminay-cli/src/resourceGrants.ts`: render, write and remove the two drop-ins. Verified by unit tests for content, caps, a small host, operator values, `Delegate=` forms, an unchanged run, a write failure and a reload failure.
- [x] 3.2 Call it from install, upgrade, host setup and uninstall at system scope. Verified by command tests on the faked system install for install, upgrade with and without root, rollback and uninstall; by unit tests for user scope and an operator's drop-in kept; and, for host setup, by 4.3.

## 4. Evidence and documentation

- [x] 4.1 Record ADR-0218 and index it. Verified by reading the index.
- [x] 4.2 Describe the strays group, the drop-ins, the weights and how to check the grant in `docs/operations/standalone-server.md`. Verified by reading it against the implementation.
- [x] 4.3 Run the built server code and CLI under a real systemd in a throwaway container: plant a stray in `holders/`, apply host setup, restart, and repeat the pressure measurement. Verified by the stray's `/proc/<pid>/cgroup` and the server's retained memory, recorded in the evidence.

## 5. Checks

- [x] 5.1 Sync the delta specs into `openspec/specs/`, and tag a test with `@covers` for each added requirement. Verified by `node scripts/spec-coverage.mjs`.
- [x] 5.2 `openspec validate --all`, `node scripts/spec-coverage.mjs`, Biome, typecheck and the affected suites pass. Verified by their output.
- [x] 5.3 Every pull-request status on the head SHA is `success` or `skipped`. Verified by reading back the combined commit status.
