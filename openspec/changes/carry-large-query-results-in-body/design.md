## Context

Every framed message is a binary header length, a JSON header and an optional
body (`packages/protocol/src/frame.ts`). The default limits allow a 64 KB
header and an 8 MB body. The dispatcher puts a JSON query result in the
envelope's `result`, so it lands in the header. Only binary query results
(`isBinaryQueryResult`, for example file content ranges) use the body, with
`bodyLength` declaring its size. `TerminayClient.query` rejects any
`query_result` that has a body.

When a result is too large, `encodeFrame` throws `RangeError("header exceeds
limit")`. `ServerConnection.handleQuery` turns that into
`resource: response exceeded protocol limits`, which is the error on Home ›
Pull requests. A `forge.list` page holds up to 50 merged `ForgeListItem`s,
each a summary plus labels and worktree matches. With several accounts and
many open pull requests, that page goes over 64 KB.

The git service already works around the same limit for its own results by
trimming them to fit the header (`gitService/protocolBound.ts`,
`queryResultHeaderBytes`). That fixes one operation at a time.

Boundaries this change touches: the application protocol contract between the
server and every client (desktop renderer, PWA, remote web), and the server's
forge service. It does not touch Electron privilege, project/window or
terminal-session boundaries. The forge page budget applies after authority
narrowing, so it cannot widen what a caller sees.

## Goals / Non-Goals

**Goals:**

- Home › Pull requests and Issues load whatever the number of items.
- Any JSON query result up to the body limit reaches a client that can read
  it, without each operation having to trim its own result.
- Older peers keep working unchanged, with no protocol version bump.
- Forge pages stay small, so the first page arrives quickly and "load more"
  streams the rest.

**Non-Goals:**

- Command results (`command_result`) stay header-only. No command is known to
  produce a large result, and the same mechanism can be added later.
- Binary query results whose JSON metadata is itself too large are not
  covered.
- Changing the default protocol limits.
- Any UI change. The list already pages with `nextCursor` and "load more".

## Decisions

### 1. Carry oversized JSON results in the body when the client opts in

`query.result-body` is a client-declared opt-in, the same kind as
`events.resync` and `terminal.binary-output`. The client lists it in its
hello. The server records the client's capabilities as it already does
(`clientCapabilities`) and honours the opt-in for that connection. It is not a
server capability and does not appear in the server hello. A client that lists
it is claiming it can read `resultInBody`. The server cannot check that claim,
and does not need to, because `client-core` is the only client and its own
code makes the claim.

In `handleQuery`, after the dispatcher answers, if the envelope is successful,
has a `result`, has no `bodyLength`, and the client opted in, the connection
measures the encoded header (`encodeCanonicalJson`) against its header limit.
If it does not fit, the connection sends
`{ type, queryId, ok: true, resultInBody: true, bodyLength }` with the
canonical JSON of `result` as the body. `encodeFrame` checks both the body
limit and the total frame limit. A result over either throws a `RangeError`,
which `responseFailureError` already maps to the `resource` error. That error
envelope is small and is sent on the same connection, so the connection stays
open. A client that did not opt in gets the same `resource` error envelope as
today, from the header overflow.

`client-core` advertises the capability unconditionally, as it does for
`events.resync`. In `query()`, a `resultInBody` envelope's body is decoded
with a fatal `TextDecoder`, parsed, checked with `assertJsonValue`, and
returned as `result`. A plain query with a body and no `resultInBody` is
still rejected as today.

The protocol validator adds `resultInBody` to the `query_result` schema. If
present it must be `true`, and the envelope must have `ok: true`, a
`bodyLength`, and no `result`. `encodeFrame` and `decodeFrame` already check
that `bodyLength` matches the body.

Alternatives considered:
- *Raise `maxHeaderBytes`.* That only moves the cliff, makes every header
  buffer larger, and needs every peer to agree on new limits.
- *Spill unconditionally.* An older client would reject a body on a JSON
  query and an unknown envelope field. The capability follows the precedent
  of `events.resync` and `connection.deflate-frames` (ADR-0168).
- *Stream results over the stream lane.* Far heavier for a one-shot reply,
  and the body already exists, is length-checked, and is fragmented over
  remote channels.
- *Spill in the dispatcher.* The dispatcher does not know the client's
  capabilities or the connection's header limit. The connection owns both.

### 2. Limit each forge page by encoded size

`ForgeService.list` keeps its page-size limit and adds a 48 KB budget,
measured with the same probe the git bound uses (`queryResultHeaderBytes` on
the whole `ForgeListResult`, including `sources` and the real continuation
token when one will be issued).
After draining and matching worktrees, while the page holds more than one
item and goes over the budget, the last item is removed. Each removed item
goes back to the front of the buffer of the stream it was drained from, and
its key comes out of the `emitted` set, so the next page returns it first and
in order. At least one item is always returned. An item that alone goes over
the budget is a deliberate exception and is returned on a page of its own:
dropping or failing it would hide a real pull request. A client that opted
in to body results receives it in the body. A client that did not still
fails only if that single page goes over its 64 KB header, which needs one
summary of more than 16 KB beyond the page's other content. The summary
limits in `extension-api` already make that unlikely. 48 KB stays under the 64 KB
header with room to spare, so even clients without the capability get a
working list, and pages stay quick to render.

The probe helper moves from `gitService/protocolBound.ts` to a shared
server-core module, and git keeps using it. The helper gets its own test: it
measures the full `query_result` header with the longest query id, so its
answer is an upper bound for any real frame.

Alternatives considered:
- *Lower `forgePageSize`.* Summary size varies a lot with labels and
  worktrees. A count cannot guarantee a byte limit, and it would also shrink
  extension pages.
- *Rely only on Decision 1.* Each page could then be up to 8 MB, and older
  remote clients would still fail.

## Risks / Trade-offs

- [The client marks `resultInBody` results the same as header results, so a
  bug in decoding shows up as wrong data] → Protocol and client tests
  round-trip large and Unicode-heavy results through `encodeFrame` and
  `decodeFrame`.
- [Measuring each result costs one extra canonical encode] → Only results
  for clients that opted in are measured, and only once each. A JSON result
  is at most 64 KB unless it spills, so the encode is small next to the
  frame encode that follows. `forge.list` measures once per page plus once
  per held-back item.
- [Removing items from the page's tail could reorder or skip items] → Items
  go back to the front of their own stream's buffer in reverse removal order.
  A test pages through a large fixture and checks the concatenation matches
  the unpaged order with no duplicates.
- [Deflate (ADR-0168) wraps the whole frame] → It runs after encoding, so the
  body is compressed too. No interaction.

## Migration Plan

This change is additive. A new server with an old client never spills. An old
server with a new client never sends `resultInBody`, and the client keeps
reading header results. Rolling back removes the capability, and clients fall
back to header-only results.

## Open Questions

None. No in-force ADR is contradicted. ADR-0106 (forge sources) already
defines pull-based paging with an opaque continuation, and this change only
adds a second reason to end a page.
