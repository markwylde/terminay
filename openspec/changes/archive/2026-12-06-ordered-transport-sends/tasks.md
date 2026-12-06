## 1. Reproduce

- [x] 1.1 Add a `websocket-byte-transport` case where a large frame is waiting for backpressure and a later small frame is sent, asserting the small frame is written only after the large one — verified by running it on the unchanged transport and seeing it fail with `the small frame must not overtake the large frame waiting for backpressure` (`1 !== 0`), the reason the issue describes

## 2. Implement

- [x] 2.1 `WebSocketByteTransport.send` delivers frames through a FIFO chain that advances when a frame is handed to the socket, so a later send begins only after the previous send has handed off, and the chain advances past a rejected or aborted send so later sends are never wedged — verified by the ordering case in `packages/client-core/test/websocket-byte-transport.test.mjs`
- [x] 2.2 A send aborted while queued rejects its caller promptly but its turn still waits for the send before it, so the send that follows never overtakes the earlier one (the A/B/C case) — verified by the abort-ordering case in `packages/client-core/test/websocket-byte-transport.test.mjs`
- [x] 2.3 A send that reaches its turn against a failed transport rejects with the transport's state, and aborting a send — while it waits or after its frame reaches the socket — does not fail the transport — verified by the failure, waiting-abort, and handed-off-abort cases in `packages/client-core/test/websocket-byte-transport.test.mjs`
- [x] 2.4 Frame validation, backpressure limits, `waitForWritable`, and the fail-closed lifecycle are unchanged — verified by the existing cases and `npm --workspace @terminay/client-core run typecheck` and `npx biome lint <changed files>`

## 3. Verify

- [x] 3.1 The reproduction case passes after the fix in the same run — verified by `node --test --test-force-exit --test-timeout=120000 test/websocket-byte-transport.test.mjs` in `packages/client-core` after `npx turbo run build --filter=@terminay/client-core...` (11 pass, 0 fail)
- [x] 3.2 The full `@terminay/client-core` suite passes — verified by `npm --workspace @terminay/client-core test` (351 pass, 0 fail)
- [x] 3.3 `openspec validate ordered-transport-sends --type change` passes; `openspec validate --all` reports only pre-existing failures in unrelated changes — verified by running both

## 4. Ship

- [x] 4.1 Commit, push the branch to `origin` (Gitea) and open a pull request that closes #781 and records the before/after reproduction — verified by `tea pr create` and by reading the PR back (PR #950)
- [x] 4.2 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified with `~/work/terminay-bin/pr-wait-ci.sh` (30/30 success)

## 5. Archive

- [x] 5.1 After the pull request is merged, sync the delta into the main spec and archive the change in its own pull request on `issue-781-archive-ordered-transport-sends` (its own PR is this repository's convention and the delivery convention for this ticket; it is never merged) — verified by `openspec validate --all --archived`
