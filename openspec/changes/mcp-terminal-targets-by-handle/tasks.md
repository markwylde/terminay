## 1. Reproduce

- [x] 1.1 Add tests for a title swap during a pending prompt and a title equal to another handle; verify both fail on unchanged code

## 2. Fix

- [x] 2.1 Resolve terminal references by handle only in `apps/terminay-server/src/mcp/host.ts`; verify the tests from 1.1 pass
- [x] 2.2 Remove the `ambiguous_terminal` error code; verify with `tsc` and the control-endpoint and stdio tests
- [x] 2.3 Update tests that address terminals by title, and cover an approved request by handle across a title swap and after the terminal ends, tagged `// @covers mcp-permissions: Approval binds the exact request`; verify the server test suite passes

- [x] 2.4 Describe the `terminal` parameter in `stdio.ts` as a handle from `list_terminals`; verify with the stdio tests

## 3. Check

- [x] 3.1 Verify `openspec validate --all` and `node scripts/spec-coverage.mjs` pass
