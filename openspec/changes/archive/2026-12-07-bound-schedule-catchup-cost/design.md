## Context

`ScheduleEngine` is the single scheduler shared by automations and bot
triggers. It owns one timer across all registered sources and, on registration,
on wake and when a timer fires late, computes the occurrences that fell in a
window: strictly after `after`, at or before `through`.

The cron package resolves one occurrence at a time with `nextOccurrence`,
which starts its day-by-day search up to fifteen hours before the instant it
is given (`MAX_OFFSET`). `occurrencesBetween` walked the window by calling
`nextOccurrence` once per occurrence, so a window with N missed occurrences
cost about N searches of up to fifteen hours of candidate minutes each.
Measured on `main`: a per-minute cron one day behind made about 5.2 million
`Intl.DateTimeFormat` lookups and blocked for about 15 seconds; eight days
made about 36 million and took about 91 seconds. The count was capped at one
million occurrences, which is hours, not seconds. `previousOccurrenceBefore`,
used when a late fire lands on an on-time occurrence to find the one before
it, had no cap at all. Bot trigger recovery had the same shape: it enumerated
up to 1001 occurrences with `previewSchedule`, one expensive search each.

The server's event loop is shared by PTY fan-out, remote transport, MCP,
workspace state and every other service, so a catch-up that runs for seconds
is an outage (ADR-0114 makes the same argument for Git watches). The missed
count itself is only ever shown in a notice and is never replayed
automatically.

This change crosses two boundaries. The first is the shared server event loop:
the scheduler is one service on it, and a catch-up that walks missed
occurrences is an outage for every other service. The second is the public
`@terminay/cron` API: the fix adds `previousOccurrence` and an upper bound on
`nextOccurrences`, both exported from `packages/cron`.

## Goals / Non-Goals

**Goals:**

- Catching up after an outage costs a bounded amount of work. It grows
  one-for-one with missed occurrences only up to a small fixed cap, then stays
  flat instead of growing with the outage.
- The latest occurrence in a window stays exact; it is what a late-but-on-time
  fire passes to `onDue` and what the missed notice shows.
- The missed count stays exact for the common case and is only bounded for a
  very long outage.
- No protocol or UI shape change.

**Non-Goals:**

- Changing the cron search's own cost. `nextOccurrence` still scans up to
  fifteen hours of candidate minutes for one result; that is paid once per
  scheduled entry when it is armed, not once per missed occurrence, and is out
  of scope here.
- Replaying missed occurrences (bot trigger recovery). That is opted into and
  is inherently one step per recovered occurrence.
- A polling watch or timer of any kind (ADR-0022, ADR-0028).

## Decisions

1. **Add `previousOccurrence` to `@terminay/cron`: the last occurrence
   strictly before an instant.** It walks calendar days backwards, so finding
   the most recent occurrence costs at most a bounded number of days
   independent of how many occurrences preceded it. Alternatives considered:
   an exponential search with `nextOccurrence` (still O(missed) in the gap it
   must cross); a day-based exact count (correct but re-implements DST gap and
   overlap handling the package already owns). The new function mirrors
   `nextOccurrence`'s day iteration and DST rules so the two agree, including
   at transitions.

2. **Count a window with one batched `nextOccurrences` call, capped.** Add an
   optional `until` bound to `nextOccurrences` so the search stops at `through`
   and does not pay for occurrences beyond it. The engine counts a cron's
   missed occurrences in one call capped at `MAX_COUNTED_OCCURRENCES` (1000),
   which is exact up to the cap and flat above it. Alternatives: keep one
   `nextOccurrence` per occurrence (the bug); make the count exact with a
   day-based counter (more DST surface than the fix needs). The count is
   informational, so a bounded count is acceptable; the latest time is not
   bounded. `until` is a fifth positional argument to match the existing
   `nextOccurrences(expression, from, count, timeZone)` shape; an options
   object would be a larger API change for one optional field.

3. **Short-circuit to existence when the source recovers missed occurrences
   itself.** `ScheduleSource.recoverMissed` receives only the window, not the
   count, so a source that provides it needs to know only whether anything was
   missed. The engine passes `counted: false` and reports 0 or 1 instead of
   counting.

4. **Bound the engine's backward walk.** `previousOccurrenceBefore` uses
   `previousOccurrence` rather than stepping forward from the fired occurrence,
   so it too is bounded.

5. **Count bot trigger recovery with the batched search.** `recover` computes
   the missed count for a cron with `nextOccurrences(..., until)`, capped at
   the same 1000 bound as the engine, instead of a 1001-step `previewSchedule`
   loop. `every` and `once` stay analytic and cheap, so the bound only applies
   to a cron.

## Risks / Trade-offs

- [A very long outage under-reports the missed count.] → The count is
  informational and never replayed; the notice and the latest time stay
  correct, and the spec now states the bound. Exactness is kept for any outage
  within the bound (1000 occurrences, about 16 hours of a per-minute schedule).
- [`previousOccurrence` could disagree with the forward search at a DST
  transition.] → It mirrors the forward search's day iteration and uses the
  same `earliestInstantForWall`; tests cover the spring-forward gap and the
  fall-back overlap on both directions.
- [The one batched search still pays the fifteen-hour lookback once, and the
  backward search starts its day one lookback ahead of the instant.] → Each is
  one bounded search per schedule, not one per missed occurrence; the measured
  cost is in `openspec/adr/evidence/schedule-catch-up-cost.md`, and the
  call-count tests hold both to a fixed ceiling.
- [Many schedules catching up on one loop add up.] → Entries are processed in
  turn and each is bounded (a handful of searches), so N frequent schedules
  cost N × a few milliseconds; that is orders of magnitude below the time one
  schedule used to take. A per-server budget is not introduced here.
- [The notice shows a bounded count for a very long outage.] → The count is
  informational, the latest time stays exact, and the spec states the bound;
  the notice renders the number it is given. Showing "N or more" would need a
  protocol field and is out of scope.

## Migration Plan

No persisted shape changes and no migration. Deploy with the server; a restart
picks the new behaviour up.

## Open Questions

None.
