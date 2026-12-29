## 1. Reproduce

- [x] 1.1 Reproduce the stuck draft and recovery Enter in the live Codex TUI. Record both observations.
- [x] 1.2 Run `codex-terminal-submit.test.mjs` against unchanged product code. Verify zero observed submissions for both prompt variants.

## 2. Implement

- [x] 2.1 Apply the shared paste policy to both MCP writers. Verify one submitted prompt, exact multiline content, named-key order and actual byte counts in the terminal adapter tests. Verify the shared MCP host's framed input and receipt over its control socket.
- [x] 2.2 Verify raw text and keys-only calls, bracketed-paste mode disabled or unknown, control characters, the UTF-8 per-write limit and cancellation in the adapted tests. Keep the host's authorization and accepted-write assertions.
- [x] 2.3 Update the MCP tool description to recommend `submit: true` with text and explain the reported byte count. Verify its schema and response compatibility in the stdio and MCP scope tests.

## 3. Verify

- [x] 3.1 Re-run the baseline regression after the fix. Verify one exact submission per case. Record the live baseline and explicit-frame experiment separately from the automated test. Run lint, type checks, affected suites, spec coverage and `openspec validate --all`.
- [x] 3.2 Open the Gitea pull request with before and after reproduction results. Read back passing or skipped statuses for the PR head.
  [PR #1821](https://git.i.wylde.net/markwylde/terminay/pulls/1821) passed all 28 head checks.
