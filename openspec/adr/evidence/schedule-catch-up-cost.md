# Schedule catch-up cost (issue #764)

Measurements behind
[ADR-0187](../0187-schedule-catch-up-cost-is-bounded-and-never-evaluates-every-missed-occurrence.md).

Counted with `Intl.DateTimeFormat.prototype.formatToParts`, which is the Intl
work the cron search performs, on Node 24, time zone UTC, a `* * * * *`
(per-minute) schedule.

## Before

`ScheduleEngine.registerSource` after the server was off, one source, one
per-minute cron:

| Outage | Missed occurrences | `formatToParts` calls | Wall time |
| --- | --- | --- | --- |
| 1 day | 1,440 | 5,196,968 | ~15 s |
| 8 days | 10,080 | 36,335,528 | ~91 s |

The number of calls is about 3,600 per missed occurrence: each `nextOccurrence`
starts its day search up to fifteen hours (`MAX_OFFSET`) before the instant it
is given, and `occurrencesBetween` called it once per occurrence. The old cap
of 1,000,000 occurrences therefore bounded a catch-up at hours, not seconds.

Bot trigger recovery after the same one-day outage: 8,815,384 calls, ~24 s.

Reproduce with `packages/server-core/test/schedule-engine-catchup-cost.test.mjs`
and the cron case in `packages/server-core/test/bot-triggers.test.mjs` ("6.1
recovering a per-minute cron after a long outage…").

## After

Same measurement, on the change:

| Scenario | `formatToParts` calls | Wall time |
| --- | --- | --- |
| Engine catch-up, 1 day | under 100,000 (test bound) | ~0.12 s |
| Engine wake, 1 day | under 100,000 (test bound) | ~0.06 s |
| Bot trigger recovery, 1 day | under 200,000 (test bound) | ~0.19 s |

The cost is one backward search plus one capped, batched forward search per
schedule, and it does not grow with the outage beyond the cap of 1,000
occurrences.

The one-off `@terminay/cron` costs that remain: a single
`nextOccurrence`/`previousOccurrence` evaluates about 3,600 candidate minutes
because of the fifteen-hour lookback, and a `nextOccurrences` batch is about
4 calls per occurrence plus that one lookback. Both are paid once per schedule,
never once per missed occurrence.
