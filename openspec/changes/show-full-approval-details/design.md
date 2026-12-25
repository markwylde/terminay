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
- Each environment variable is one line, with line breaks and control characters
  made visible so a value cannot forge a second variable.
- Prompts are preformatted details, never truncated: a shortened prompt could
  hide the dangerous part.

## Risks / Trade-offs

- [A template changes between the prompt and the copy] → the server compares
  the template before asking with the one after approval and refuses a change.
  Passing the shown steps to the handler instead was rejected: it would widen
  the dispatcher's handler contract.
- [Long details] → the request is capped at 64 KiB and a prompt has at most
  about 110 details, within the client's limits. The strip's details scroll; a
  chat shortens a detail over 16 KiB, as it does for long terminal writes.
