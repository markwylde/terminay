# ADR-0181: A server's bot order is its store order, and a reorder names every bot

Status: accepted, supersedes ADR-0153 in part
Date: 2026-12-05
Supersedes: ADR-0153 (rule 4, for `bots.reorder` only)

## Context

Users want to arrange their bots and see that arrangement on every device
(issue #900). Bots are server-owned. ADR-0153 kept the server-wide expected
revision for user commands, but that revision advances with scheduler and
firing bookkeeping, so it is a poor guard for a reorder: a bot with periodic
triggers would make the user's drags fail although nothing they could see had
changed. The `bots.changed` event's payload is parsed strictly by released
clients and cannot grow a field.

## Decision

1. The order of the `bots` array in the server's bot store is the bots' order.
   A new bot is appended; every other write keeps a bot's place.
2. A reorder names the complete set of the server's bot ids. The store accepts
   it only when the ids are exactly its current bots, and checks no revision.
   This replaces ADR-0153's rule 4 for this command; every other user command
   keeps its server-wide expected revision.
3. A reorder is announced with its own transient event, `bots.reordered`, and
   negotiated with its own capability, `bots.order.v1`. Clients re-read the
   list on the event.
4. A store file without the `ordered` marker is sorted by name, with a fixed
   collation, when loaded; the marker is written with the next write.

Alternatives rejected:

- A separate order list beside the array, as shell profiles keep: two sources
  of truth to keep consistent for no gain.
- Checking the store revision: refuses reorders that conflict with nothing.
- A field or sentinel id on `bots.changed`: breaks released clients' parser.
- A store version bump instead of the marker: an older server would refuse the
  whole file instead of reading it.

## Consequences

- Any future write path in the bot store must keep a bot in place, or it
  silently reorders the user's bots.
- A reorder racing a create or delete is refused and must be retried against
  the new list; reorders never conflict with trigger bookkeeping.
- Clients that do not know `bots.reordered` keep working and keep their own
  sort; clients on servers without `bots.order.v1` keep name order.
