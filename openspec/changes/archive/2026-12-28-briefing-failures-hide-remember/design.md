## Context

`BotExecutionRuntime.briefing` reads a bounded page from the session index. The
index's shared filter already excludes remember executions with `hideRemember`.
The other peer and session queries do not filter after a limit.

## Goals / Non-Goals

**Goals:** remember executions never displace a failure in a briefing.

**Non-Goals:** changing the 24-hour window, the entry fields or the trim order.

## Decisions

- **Filter in the index query (`hideRemember: true`).** The briefing keeps its
  check of each record, as it does for state and end time. Raising the limit was rejected: any fixed number of extra
  places can be used up by more failed passes.

No security boundary is crossed: the query stays scoped to the bot.

## Risks / Trade-offs

The index does not cover origin kind, so SQLite reads the excluded rows of the
24-hour window. The window bounds it, so no index change.
