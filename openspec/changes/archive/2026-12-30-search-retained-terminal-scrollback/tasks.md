## 1. Reproduce and fix search

- [x] 1.1 Run the production MCP socket and secondary adapter regressions against the unchanged server. Verify that each search misses a retained row beyond its input byte limit.
- [x] 1.2 Read the full retained text presentation for search through the checkpoint authority and both MCP adapters. Rerun both regressions. Verify the exact snapshot row and context at the default, reduced, and maximum result byte budgets and compare the production output position and dimensions with a text read.
- [x] 1.3 Verify that a small budget reduces context, and that the byte and match-count limits can each omit matches in oldest-first order with `matches_truncated: true` and `presentation_truncated: false`. Tag these regressions with `@covers mcp-server: Presentation search results`.

## 2. Verify contracts

- [x] 2.1 Run the MCP host and adapter suites and the server-core terminal output read tests. Build and typecheck the changed packages, check lint, and run `openspec validate --all` and the spec coverage check.
