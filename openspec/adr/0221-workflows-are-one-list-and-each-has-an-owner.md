# ADR-0221: Workflows are one list, and each has an owner

Status: accepted, supersedes ADR-0097 in part
Date: 2026-12-19

## Context

ADR-0097 bound a workflow to one terminal session, and a terminal to one
workflow, living exactly as long as the session. A terminal that works through
several issues at once cannot track them, a bot has nowhere to keep one, and a
message cannot point at something that disappears.

## Decision

1. **Workflows are records in one server-wide list.** Each has its own id and
   can be created, read, updated and deleted.
2. **Each workflow has exactly one owner, a terminal session or a bot.** An
   owner may have several. This replaces decision 1 of ADR-0097.
3. **The end of a session ends its workflows but does not delete them.** They
   leave the working surfaces and stay readable by id, within a bound.
4. **A bot manages its own workflows with its runtime tools.** That needs no
   Terminay control. Terminals' workflows still do.
5. **A message refers to a workflow by id and holds no copy.** The reader's
   client resolves it under the reader's authority.

Decisions 2 and 3 of ADR-0097 stand: the agent does the work and reports it, and
Terminay never runs a step.

## Rejected alternatives

- **Several slots per terminal, and a hidden terminal per bot.** It keeps the
  address of a workflow tied to something that is not the work.
- **Workflows with no owner.** Nobody would be expected to update or clear them,
  and reach could not be decided.
- **A copy of the workflow in the message.** It is stale as soon as a step moves.

## Consequences

- Every surface is a view of one list filtered by owner.
- Ended records need a bound, since no session end removes them.
- A new kind of owner must say who may see and change what it owns.
