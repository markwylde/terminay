## 1. Reproduction

- [x] 1.1 Run the overflow, reconnect, and takeover regression against unchanged server code. Confirm that the PTY receives fresh input without the closing marker in all three cases.

```sh
timeout 60 node --test --test-force-exit --test-timeout=120000 --test-reporter=dot --test-name-pattern='the first input after a bracketed paste' packages/server-core/test/terminal-protocol.test.mjs
```

On `6af2b3cdc`, all three assertions failed with actual `ls\r` and expected `\x1b[201~ls\r` after the opening chunk.

## 2. Input delivery

- [x] 2.1 Carry bounded paste identity and chunk position through the panel and attachment. Verify exact delimiters for clipboard and ordinary chunked input, Stop, UTF-8 boundaries, header bounds, and orphan-rejection cleanup with panel and client tests.
- [x] 2.2 Validate the metadata on the authorized terminal-input path. Recover at the per-session write boundary and discard stale continuations. Verify PTY bytes, failed synthetic close, authorization, mismatched Stop, duplicate start, malformed framing, and state lifecycle in server tests.
- [x] 2.3 Verify healthy handoff, an already delivered end, a paste that never opened, plain text, and an unrelated authorized writer. Tag the regression with `// @covers terminal-workspace: Interrupted bracketed paste closes before later input`.

## 3. Verification

- [x] 3.1 Run the baseline test command again and confirm all three cases pass. Run the affected panel and server tests, lint, typechecks, OpenSpec validation, and `node scripts/spec-coverage.mjs`.
