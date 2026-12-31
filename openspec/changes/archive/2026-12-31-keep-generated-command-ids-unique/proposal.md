## Why

A client using a valid 127- or 128-character ID can save a workflow template, but its second distinct save is rejected as a conflicting reuse of the first command ID. Issue #1734 tracks the same failure for any mutation using an automatically generated command ID.

## What Changes

- Generate distinct command IDs within the existing protocol field limit across the full range of valid client IDs.
- Exercise two sequential saves over one live connection at each of the two failing lengths.

## Capabilities

### New Capabilities

### Modified Capabilities

- `server-runtime-and-protocol` specifies client-generated IDs alongside connection-scoped command idempotency.

## Impact

The shared `@terminay/client-core` command path generates a bounded opaque ID that existing protocol v1 servers can accept. The server-core composition test verifies saves through the real client and dispatcher.
