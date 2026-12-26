## Context

`describeMcpOperation` builds each prompt from the raw request parameters before
the handler runs. It crosses the MCP permission boundary: the prompt is all the
approver sees.

## Goals / Non-Goals

**Goals:** state what will be applied and what it affects.

**Non-Goals:** change what any operation does, which groups ask, or how the
prompt is drawn.

## Decisions

- Names are looked up in the server's workspace state under the caller's reach
  (project boundary), so a prompt never discloses a name outside it. An
  unreachable item is refused with the handler's own `not_found`.
- Each argument and environment variable is its own detail on one line, with
  control characters made visible, so a value cannot forge a second one and a
  chat that shortens a long detail cannot drop a later one.
- A request its handler would refuse to parse, or a profile larger than one can
  be, is refused before asking.
- Prompts are preformatted details, never truncated: a shortened prompt could
  hide the dangerous part.

## Risks / Trade-offs

- [A template changes between the prompt and the copy] → the server compares
  the template before asking with the one after approval and refuses a change.
  Passing the shown steps to the handler instead was rejected: it would widen
  the dispatcher's handler contract.
- [Long prompts] → a profile is capped at 16 KiB, 64 arguments and 128
  variables, so a prompt stays within the client's 256 details of 64 KiB.
  The strip's details scroll.
