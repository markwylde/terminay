## Why

Anyone who can reach the server's unauthenticated health port can stop
terminay-server with one request: `GET // HTTP/1.1` makes the request listener
throw `TypeError: Invalid URL`, nothing catches it, and the process exits,
dropping every connected client (issue #1459).

## What Changes

- The health server answers a `GET` or `HEAD` whose path it cannot read with
  `400`, any other method with `405`, and keeps serving.
- A regression test sends such requests to a real health server in a child
  process.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: the health probe listener contains a request it
  cannot read.

## Impact

- `apps/terminay-server/src/healthServer.ts`.
- `apps/terminay-server/test/health-server.test.mjs`.
- `apps/terminay-server/test/local-ui-stream.test.mjs`.
