## 1. Protocol

- [x] 1.1 Add `resultInBody` to the `query_result` schema in `packages/protocol/src/types.ts`, valid only as `true` with `ok: true`, a `bodyLength` and no `result`; export `QUERY_RESULT_BODY_CAPABILITY = 'query.result-body'`. Verified by protocol tests that accept the valid shape and reject `resultInBody: false`, `ok: false`, missing `bodyLength`, and `result` present.
- [x] 1.2 Add a protocol test that encodes and decodes a `resultInBody` frame of about 200 KB through `encodeFrame`/`decodeFrame`, and that a wrong `bodyLength` is rejected by the frame layer. Verified by `npm test -w @terminay/protocol`.

## 2. Server

- [x] 2.1 Move `queryResultHeaderBytes` from `gitService/protocolBound.ts` into a shared server-core module, keep git using it, and add a test showing it measures the whole `query_result` header (an upper bound on a real frame's header). Verified by that test and the existing git bound tests.
- [x] 2.2 In `ServerConnection.handleQuery`, when the client opted in to `query.result-body` and a successful JSON result's header would exceed the connection's header limit, send it as a `resultInBody` body instead. Verified by connection tests: spills over the limit; stays in the header under it; a client that did not opt in gets a `resource` error `query_result` without `resultInBody` and can make another query; a result over the body limit, and one that fits the body but not the frame, each get a `resource` error and the connection stays open.
- [x] 2.3 In `ForgeService.list`, end a page before its `query_result` header, including the real continuation token, exceeds 48 KB, keeping at least one item; put held-back items back at the front of their own stream buffers and out of `emitted`. Verified by forge service tests: paging two multi-page accounts until no continuation remains gives every item exactly once in order with every page under budget, and one oversized item comes back alone with a continuation.

## 3. Client

- [x] 3.1 Advertise `query.result-body` in the `client-core` hello, and decode `resultInBody` bodies in `TerminayClient.query` (fatal UTF-8, JSON parse, `assertJsonValue`), still rejecting a body without the marker. Verified by client-core tests for a large result, a non-UTF-8 body, invalid JSON, and a body without the marker.

## 4. Documentation and verification

- [x] 4.1 Add ADR-0177 to the index in `openspec/adr/README.md`. Verified by the README listing it.
- [x] 4.2 Build and run the `protocol`, `server-core` and `client-core` test suites with bounded `node --test` runs, plus typecheck. Verified by all passing.
- [x] 4.3 Run `openspec validate --all`. Verified by no errors.
