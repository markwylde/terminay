## 1. Reproduce

- [x] 1.1 Run the process-backed regression against unchanged code. Verify that one run is still active after 100 skips and that the public Stop command returns `not_found`.

## 2. Preserve live entries

- [x] 2.1 Evict only finished entries. Rebuild server-core and its dependencies, then verify the original regression passes with a stopped outcome and a 100-entry log.
- [x] 2.2 Exercise multiple live entries with a smaller injected limit. Verify that neither live entry is evicted and that recording a finish brings history back under the limit.
- [x] 2.3 Verify that MCP can describe the approval and Stop by the original run ID after the log fills.

## 3. Verify

- [x] 3.1 Run lint, typecheck, and the server-core test suite using the bounded Node test runner. Confirm they pass.
- [x] 3.2 Run `node scripts/spec-coverage.mjs` and `openspec validate --all` successfully.
