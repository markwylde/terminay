## 1. Reproduce

- [x] 1.1 Run the service and Docker E2E regressions before the fix. Verify that the original session stays failed and the menu item is disabled.

## 2. Restore explicit start

- [x] 2.1 Allow a fresh explicit start after failure. Verify a new ID, capture of post-retry output, idempotent active Start, idle state after Stop, and independent capture on a second session.
- [x] 2.2 Keep the latest failure visible until a successful retry. Verify another failed attempt refreshes the cached state, while output, automatic policy, inactive Stop, and requests for an exited terminal leave the failure in place.
- [x] 2.3 Enable **Start recording** on a running tab showing a recording failure. Verify the failure appears in a second view and both views show active capture after the retry.
- [x] 2.4 Verify a retry after a cast write failure preserves the failed cast and sidecar. Run the adapter tests for project ownership and the running-session boundary.

## 3. Verify

- [x] 3.1 Run the recording service tests and the Docker recording controls E2E suite. Capture review screenshots of the failure indicator and enabled action.
- [x] 3.2 Run OpenSpec validation and the specification coverage check for both amended recording requirements.
