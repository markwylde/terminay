## Why

Home › Pull requests shows "Could not load pull requests — response exceeded
protocol limits" for anyone with enough open pull requests across their
accounts, and Retry fails the same way, so the list never appears. A query's
JSON result travels in the frame header, which is capped at 64 KB. One merged
`forge.list` page of up to 50 summaries, with their labels and worktree
matches, goes over that cap. Encoding the frame throws before anything is
sent. Paging cannot help because the first page itself is what fails.

## What Changes

- A client can opt in by listing `query.result-body` in its hello, as it
  already does for `events.resync`. It then receives a JSON query result that
  does not fit the header limit in the frame body instead. The header marks it
  with `resultInBody: true` and carries `bodyLength`. The client decodes the
  body as JSON and returns it exactly as if it had come in the header. The
  body and frame limits (about 8 MB) still apply. A result over either still
  fails with a `resource` error, and the connection stays open.
- A client that does not opt in keeps today's behaviour and never receives the
  new field.
- `client-core` advertises `query.result-body` and decodes such results in
  `TerminayClient.query`.
- The host forge service limits each merged `forge.list` page by encoded size
  (a 48 KB budget, measured the way the frame header is) as well as by page
  size. It always returns at least one item. Items that do not fit are held
  back for the next page behind the usual continuation token, so the existing
  "load more" streams the rest. This keeps every page small and responsive,
  and keeps the list working for clients without the capability.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds a requirement that, for clients that ask
  for it, JSON query results too large for the header are carried in the
  frame body.
- `forge-sources`: the host forge service also limits a merged page by
  encoded size and holds back items that do not fit for the next page.

## Impact

- `packages/protocol`: the `query_result` envelope gets an optional
  `resultInBody` field with validation, plus the capability constant.
- `packages/server-core`: the connection query path moves oversized results
  into the body when the client has the capability, and `forge/service.ts`
  gets the byte budget for pages.
- `packages/client-core`: advertises the capability and decodes body results
  in `query`.
- Protocol conformance and unit tests in `protocol`, `server-core` and
  `client-core`.
- No UI, settings or storage changes. No change to the protocol version.
