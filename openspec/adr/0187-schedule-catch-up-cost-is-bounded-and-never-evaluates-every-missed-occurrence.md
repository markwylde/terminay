# ADR-0187: Schedule catch-up cost is bounded and never evaluates every missed occurrence

Status: accepted
Date: 2026-12-06
Supersedes: none

## Context

The one `ScheduleEngine` shared by automations and bot triggers computes the
occurrences that fell in a window when it registers, wakes, or fires a timer
late. It walked that window one occurrence at a time through the Intl-backed
cron search, and the bot trigger recovery path did the same through a
1001-step preview. Measured on `main`: a per-minute cron one day behind made
about 5.2 million `Intl.DateTimeFormat` lookups and blocked the event loop for
about 15 seconds, eight days for about 91 seconds, and the count cap of one
million occurrences meant a months-long outage stalled for minutes. The
server's event loop is shared by PTY fan-out, remote transport, MCP and every
other service, so a catch-up that runs for seconds is an outage — the same
argument ADR-0114 makes for Git watches. The missed count itself is only ever
shown to the user and is never replayed automatically. The measurements are in
[`evidence/schedule-catch-up-cost.md`](./evidence/schedule-catch-up-cost.md).

## Decision

Catching up over a window is bounded and never scales with the number of
missed occurrences:

1. The latest occurrence in a window is found by searching backwards from the
   window end (`previousOccurrence` in `@terminay/cron`), not by walking
   forward one occurrence at a time.
2. A cron's missed occurrences are counted in one batched search
   (`nextOccurrences` with an upper bound), and the recorded count is capped.
   The time of the latest missed occurrence stays exact.
3. A source that recovers its own missed occurrences is asked only whether any
   were missed, because the window it is handed is enough for it to recover.
4. Any future schedule-like catch-up is held to this: its work is bounded by a
   fixed cap and never grows with the number of missed occurrences beyond that
   cap.

## Consequences

- A long outage costs a bounded, sub-second catch-up instead of blocking the
  event loop for seconds or minutes.
- A very long outage (more than the cap, 1000 occurrences) under-reports the
  missed count; the count is informational, and the latest time stays exact.
- `previousOccurrence` and `nextOccurrences` with `until` are the cron lookups
  a catch-up path uses. A per-occurrence forward walk on a catch-up path is
  not acceptable.
- The cron search's own per-call cost (a lookback of up to fifteen hours of
  candidate minutes for one result) is paid once per armed entry and is
  outside this decision.
