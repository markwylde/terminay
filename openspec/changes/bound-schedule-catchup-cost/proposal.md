## Why

Starting or waking the server after a long outage can freeze Terminay: a
schedule with many missed occurrences stalls the shared event loop, so
terminals, remote access and MCP all go quiet for seconds to minutes. The
scheduler worked out what it had missed by evaluating each missed occurrence
through the Intl-backed cron search. Measured on `main`: a per-minute cron one
day behind made about 5.2 million `Intl.DateTimeFormat` lookups and blocked for
about 15 seconds, eight days for about 91 seconds, and the old cap only stopped
at a million occurrences, so a months-long outage stalled for minutes. The fix
bounds that catch-up work (issue #764).

## What Changes

- The schedule engine no longer runs one cron search per missed occurrence. It
  finds the latest occurrence at or before "now" by searching backwards from
  now, and counts a cron's missed occurrences with one batched search.
- The recorded missed count is bounded; the record still carries the exact
  latest missed time, which is what the notice and the on-time firing use.
- A source that recovers its own missed occurrences (bot triggers) only needs
  to know whether any were missed, so the engine short-circuits to a single
  existence check instead of counting.
- The engine's second unbounded walk — the occurrence just before a fired one —
  is bounded too.
- `@terminay/cron` gains `previousOccurrence` and an optional upper bound on
  `nextOccurrences`. Bot trigger recovery counts a cron with the batched search
  as well.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations`: the missed-schedule record counts up to a fixed bound, and
  catch-up work stays within a bound instead of growing with the number of
  missed occurrences.
- `bot-triggers`: the missed-firing record and recovery are bounded the same
  way.

## Impact

- `packages/cron` (`occurrences.ts`, `index.ts`).
- `packages/server-core` (`scheduleEngine/scheduler.ts`,
  `botService/triggers.ts`).
- No protocol or record shape change: `missedCount` stays a number and
  `latestDueAt` stays the exact latest occurrence. The only user-visible change
  is that a very long outage (more than the bound) reports the bound as the
  count instead of an exact figure; the notice already renders whatever number
  it is given, so no UI change is needed.
