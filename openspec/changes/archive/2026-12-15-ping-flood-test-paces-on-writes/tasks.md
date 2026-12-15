## 1. Reproduce issue #1101

- [x] 1.1 Add a deterministic loaded-runner simulation to the flood test
  harness: wrap the relay's server-side socket so each write completion is
  deferred by a fixed number of event-loop turns (a named constant). Verified by
  1.2.
- [x] 1.2 With the test still pacing on the bytes the server has read, run `node
  --test --test-force-exit --test-timeout=120000
  apps/terminay-server/test/websocket-ping-flood.test.mjs` from the repository
  root. Verified: the flood test fails with `dropped after only 120 pings,
  before the kernel buffers could fill`.
- [x] 1.3 Record the runner's socket-buffer evidence. Verified: `/proc/sys/net/ipv4/tcp_wmem`
  is `4096 16384 4194304` and the fixed test drops the peer at about 33,900
  pings, so the 120-ping drop is a pacing trip, not a small kernel buffer. The
  evidence is included in the PR's Reproduction section.

## 2. Pace on the server's completed writes

- [x] 2.1 In the harness, count per connection the write completions that carry
  a callback (one per pong), and pace the flood test's batches until the server
  has completed the previous batch's pongs or its socket reports queued bytes it
  cannot hand to the OS (`writableLength > 0` / `writableNeedDrain`). No
  wall-clock bound decides the kernel is full. Verified by 3.1 and 3.4.

## 3. Verify

- [x] 3.1 Rerun the file. Verified: both tests pass; the flood test reports more
  than 1000 pings before the drop; 20 consecutive bounded runs give the same
  verdict.
- [x] 3.2 Run `npm run test:ci --workspace @terminay/server` (bounded
  `node --test`) and `npm run lint`. Verified: 814 of 820 pass and lint exits 0;
  the single failure is `release-integrity` reading the host's leaked
  `TERMINAY_SERVER_VERSION`, unrelated to this change.
- [x] 3.3 Run `openspec validate ping-flood-test-paces-on-writes` and
  `node scripts/spec-coverage.mjs`. Verified by both exiting 0.
- [x] 3.4 Check the test cannot hang. Verified: with the cap tripped during
  pacing (temporary `BATCH = 70`), the flood test fails in about 16 ms with
  `dropped after only 140 pings, before the kernel buffers could fill`, not a
  test timeout.

## 4. Pull request and archive

- [x] 4.1 Note in the PR description that this completes
  `fast-stable-covered-tests` task 1.8's read pacing, which was necessary but
  not sufficient. Verified by the PR description.
- [x] 4.2 Push the branch to `origin` (Gitea) and open a pull request with `tea`
  whose body closes #1101. Verified by pull request #1254.
- [x] 4.3 Read every Gitea Actions status on the head SHA back until each is
  `success` or `skipped`, and resolve any merge conflict with `origin/main`.
  Verified: PR #1254 reported 30/30 statuses `success`, combined `success`.
- [x] 4.4 After the pull request is merged, archive the change in its own
  pull request (never merged by the author). Verified: archived as
  `2026-12-15-ping-flood-test-paces-on-writes`.
