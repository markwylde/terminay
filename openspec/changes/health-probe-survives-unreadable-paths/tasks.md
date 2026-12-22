## 1. Reproduce

- [x] 1.1 Add a child-process test to `apps/terminay-server/test/health-server.test.mjs` that sends `GET //` to a real health server; verified by it failing with `TypeError: Invalid URL` on the unchanged code

## 2. Fix

- [x] 2.1 Answer `400` for a target `new URL()` rejects in `healthServer.ts`; verified by the same test passing, tagged `// @covers server-runtime-and-protocol: The health probe contains a request it cannot read`
- [x] 2.2 Confirm no other unauthenticated listener parses a request path outside a `try`; verified by the audit recorded in design.md and the unreadable-path test in `local-ui-stream.test.mjs`

## 3. Check

- [x] 3.1 Sync the requirement into `openspec/specs/server-runtime-and-protocol/spec.md`; verified by `node scripts/spec-coverage.mjs`
- [x] 3.2 Build `@terminay/server`, then its typecheck, biome, the server's health test (bounded `node --test`), `node scripts/spec-coverage.mjs` and `openspec validate --all` pass
