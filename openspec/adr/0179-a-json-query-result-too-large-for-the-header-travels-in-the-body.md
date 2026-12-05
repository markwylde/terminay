# ADR-0179: A JSON query result too large for the header travels in the body

Status: accepted
Date: 2026-12-05

## Context

A frame has a JSON header capped at 64 KB and a body capped at about 8 MB. A
JSON query result was always carried in the header, so any result over 64 KB
failed with `resource: response exceeded protocol limits`, before anything was
sent. Home › Pull requests failed this way for a user with many open pull
requests across accounts. The git service had already worked around the limit
for its own results by trimming them to fit. Every operation that can grow
would have needed the same workaround, and would have found the limit only in
production.

## Decision

1. A client opts in by listing `query.result-body` among the capabilities in
   its hello, as with `events.resync`. It is not a server capability. For a
   client that opted in, the connection sends a successful JSON query result
   that does not fit its header limit as canonical UTF-8 JSON in the frame
   body, with `resultInBody: true` and `bodyLength` in the header and no
   `result`. The body and frame limits still apply. A result over either
   fails with a `resource` error, and the connection stays open.
2. A client returns a body-carried result to its caller exactly as a header
   result. A `resultInBody` envelope that is not successful, has no
   `bodyLength`, or also carries `result` is malformed.
3. Operations still bound their own results where the size of one answer
   matters to the user, such as forge pages, which stay under a 48 KB budget
   and continue on the next page. A single item larger than that budget
   is returned on a page of its own rather than hidden. The body is the safety
   net, not the page size.

## Consequences

- The header limit no longer caps JSON query results for current clients.
  Clients without the capability see no change.
- Results are not split across frames: one result is still bounded by the
  body limit, and anything larger must be paged by its operation.
- Command results remain header-only. Extending the same mechanism to
  commands would need its own capability.
