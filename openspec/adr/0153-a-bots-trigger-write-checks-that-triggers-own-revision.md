# ADR-0153: A bot's trigger write checks that trigger's own revision

Status: accepted
Date: 2026-11-29
Supersedes: none

## Context

Bot trigger tools required the server-wide bot store revision. That number also
counts scheduler evaluation, firing status and other bots' changes, so a bot
with periodic triggers made its own writes stale although no trigger definition
had changed. Create had nothing to observe, yet needed the same number.

## Decision

1. Each trigger has a revision owned by the store. It advances when the
   trigger's definition or blocker changes, and with every accepted trigger tool
   write, including run, reset and retry. Scheduler and run bookkeeping and
   refused requests never advance it.
2. A bot's write to an existing trigger names the revision it observed, and the
   store checks it in the same synchronous step as the write.
3. A bot's create names no revision. A name already used by one of that bot's
   triggers is refused, which is what stops a repeated create.
4. User commands keep their server-wide expected revision.

## Consequences

- A conflict means that trigger really changed.
- A new field on a trigger must be placed on one side of the line: definition,
  which advances the revision, or bookkeeping, which does not.
- A bot cannot create two triggers with the same name. A create repeated after
  its trigger was renamed or deleted is a new create.
