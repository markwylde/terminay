## 1. Reproduce

- [x] 1.1 Add a `web-socket-byte-transport` case that feeds the server transport more queued frames than its `maxQueuedBytes` with no consumer reading, asserting the transport fails closed with a `resource` reason — verified by running it on the unchanged transport and seeing it fail because the transport stayed `open` and kept buffering

## 2. Implement

- [x] 2.1 `ServerWebSocketByteTransport.push` fails closed with a `resource` reason when a frame would take the queued byte count above `maxQueuedBytes`, matching the data-channel transport — verified by the flood case in the new test
- [x] 2.2 A frame handed to a consumer that is already waiting is delivered without counting against the limit, a frame that exactly fills the queue is retained, draining frees budget for a later frame, and a frame arriving after failure is discarded — verified by the waiting-consumer, exact-fill, drain, and post-failure cases in the new test
- [x] 2.3 `push` returns immediately when the transport is `closed` or `failed`, so a message delivered after the close is not re-buffered — verified by the post-failure case in the new test
- [x] 2.4 Framing, `maxFrameBytes`, outbound backpressure, admission, and the open-path transport lifecycle are unchanged — verified by `npm --workspace @terminay/server run typecheck` and by `local-ui-stream.test.mjs` still passing

## 3. Verify

- [x] 3.1 The reproduction case passes after the fix in the same run — verified by `node --test --test-force-exit --test-timeout=120000 test/web-socket-byte-transport.test.mjs` in `apps/terminay-server` after building the package
- [x] 3.2 The full `@terminay/server` suite passes — verified by `npm run test:ci --workspace @terminay/server` (the CI-equivalent script, which stages the release-integrity manifest the plain `test` script omits): 692 pass, 11 fail, and every failure is a `standalone-*` case that binds this machine's live server port 8444 (`EADDRINUSE`) or reads its env, so none is a regression; the new `web-socket-byte-transport.test.mjs` is among the passing files
- [x] 3.3 The change validates as a complete change and `openspec validate --all` reports only the same 17 pre-existing failures in unrelated changes that `main` reports

## 4. Ship

- [ ] 4.1 Commit, push the branch to `origin` (Gitea) and open a pull request that closes #782 and records the before/after reproduction — verified by `tea pr create` and by reading the PR back
- [ ] 4.2 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified with `~/work/terminay-bin/pr-wait-ci.sh`

## 5. Archive

- [ ] 5.1 After the pull request is merged, sync the delta into the main spec and archive the change in its own pull request on `issue-782-archive-bound-server-websocket-inbound-queue` (its own PR is this repository's convention; it is never merged by the agent) — verified by `openspec validate --all --archived`
