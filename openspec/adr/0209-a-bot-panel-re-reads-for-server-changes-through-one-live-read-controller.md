# ADR-0209: A bot panel re-reads for server changes through one live-read controller

Status: accepted
Date: 2026-12-15
Supersedes: none

## Context

`ServerBots.revision` moves on every transcript append of every bot on a
server, many times a second while any bot streams. Panels that re-read when
it moved either cancelled their own read each time (Memories never loaded) or
started overlapping reads whose answers landed in any order (Triggers), issue
#1066. Sessions had solved this with its own inline throttle and sequence
guard.

## Decision

1. A bot panel that re-reads because the server changed does so through
   `src/workspace/bots/liveReads.ts` (`useLiveReads`): at most once per second, at once after
   a quiet second and otherwise when the second is up, so the last change
   always shows.
2. While a read is out, a server change waits for it, and one more read
   follows its answer. A read out for ten seconds no longer holds changes
   back, so a lost request cannot freeze a panel. A read the user asked for
   (new input, an action) starts at once.
3. Only the newest read started may deliver its answer or error.
4. A panel never keys a cancelling effect on `ServerBots.revision` or on
   the projection's per-bot arrays, and compares a read's inputs by value.

Alternatives rejected: an inline copy of the Sessions logic in each panel
(subtle timer code, untestable without a browser), and throttling the
revision with `useThrottledValue` as an effect key (it neither orders
answers nor waits for a read that is out).

## Consequences

- New revision-driven panels get correct throttling and ordering by using
  the controller, and its timing is unit-tested with fake timers.
- A server change takes up to a second to show in those panels.
- Sessions keeps its own equivalent logic, which also pages; folding it into
  the controller is open to a later change.
