## 1. Reproduce

- [x] 1.1 Find what stalled the live server. Verified by the breach counts, log gaps and kernel memory report in `openspec/adr/evidence/server-memory-reservation/`.
- [x] 1.2 Compare `memory.low` and `memory.min` against memory that cannot be evicted, in a bounded container. Verified by the output recorded there.

## 2. Change

- [x] 2.1 Reserve memory on `server/` and `holders/` with `memory.min`, and raise the server's cap to 2 GiB. Verified by "prepare reserves the memory of the server and its holders (#1224)".
- [x] 2.2 Report only a reservation as granted. Verified by a `memory.low`-only slice reading as not granted in the grant test.
- [x] 2.3 Write `MemoryMin=` in both drop-ins. Verified by `resource-grants.test.mjs` and the install, upgrade and rollback tests in `commands.test.mjs`.
- [x] 2.4 Record ADR-0223, index it, and update the runbook. Verified by reading them against the implementation.

## 3. Checks

- [x] 3.1 `openspec validate --all`, `node scripts/spec-coverage.mjs`, Biome, typecheck and the affected suites pass. Verified by their output.
- [ ] 3.2 Every pull-request status on the head SHA is `success` or `skipped`. Verified by reading back the combined commit status.
- [ ] 3.3 On the reporter's host after the upgrade, `memory.min` is set at all three levels and an overload leaves no gap over 12 seconds in the server's log. Verified by reading both.
