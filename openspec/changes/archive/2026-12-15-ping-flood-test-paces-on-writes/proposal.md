## Why

The "Workspace tests" CI job intermittently fails on
`apps/terminay-server/test/websocket-ping-flood.test.mjs` › "a peer that floods
pings without reading the pongs is disconnected", unrelated to the pull request
under test (issue #1101):

```
AssertionError [ERR_ASSERTION]: dropped after only 120 pings, before the kernel buffers could fill
    at websocket-ping-flood.test.mjs:90:9
```

The test pauses the flooding client and sends pings in batches of 30. It now
paces the next batch on the pings the server has **read** (commit `db1e9d383`,
recorded in `fast-stable-covered-tests` task 1.8). But the bound it exercises —
`ws`'s `maxPendingAutoPongs` (60) — counts pongs the server has not yet
**written**. Reading is not writing: on a loaded runner the write completions
lag the reads, so the pending-pong count piles up and the relay drops the peer
after about four batches (120 pings), long before the kernel buffers fill. The
test then fails its `sent > 1000` assertion even though the server behaved
exactly as specified: the peer was dropped for a burst the pacing was meant to
prevent, not for the backlog it means to prove.

Pacing on reads did not remove the timing dependence; it moved it. The test's
verdict still depends on how the machine schedules the server.

## What Changes

- The flood test paces the next batch on the pongs the server has **completed
  writing** — the quantity the cap actually bounds — instead of on the pings it
  has read.
- Once the kernel buffers fill, writes cannot complete, so the test stops
  pacing on the server's **own queued-bytes signal** (`writableLength` /
  `writableNeedDrain`), never on a wall-clock bound. Machine speed therefore
  never decides the verdict.
- The test reproduces the loaded-runner condition deterministically, by
  deferring each server-side write completion by a fixed number of event-loop
  turns. On the current read-pacing the test fails with the issue's exact
  `dropped after only 120 pings` message; on the new write-pacing it passes. The
  pull request's reproduction also records the runner's socket buffer sizes, so
  the evidence distinguishes a pacing trip from a genuinely small kernel buffer.
- The test still proves the backlog case rather than one burst: the flooding
  peer is dropped only after the kernel buffers fill (`sent > 1000`), and the
  second client keeps working.
- No server behaviour changes. No CI job, timeout or workflow change.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. The server behaviour the test exercises is already required by
`server-runtime-and-protocol` ("WebSocket pings cannot exhaust server memory")
and does not change. The change declares `skip_specs`, as
`userdata-lock-waits-out-contention` did for the same kind of fix.

## Impact

- `apps/terminay-server/test/websocket-ping-flood.test.mjs` (test pacing, a
  deterministic loaded-runner simulation, and per-connection write counting).
- No product, protocol, dependency, or CI workflow change.

## Out of scope

- `fast-stable-covered-tests` task 1.8 is not edited; this change records that
  its read pacing is necessary but not sufficient, and does not reopen its other
  fixes.
