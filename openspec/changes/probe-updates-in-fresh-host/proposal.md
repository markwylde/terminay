## Why

Updating a running extension to a broken version replaces the working one: the update is accepted, the extension shows Failed and the old version is gone until the user rolls back (#1454). The pre-selection probe goes through the shared host, which returns at once while the old version's child is running, so the new slot is never started and the probe then stops the old one.

## What Changes

- Every probe starts the candidate slot in its own temporary extension host and stops only that host.
- The running version is neither started, stopped nor unpublished by a probe. A failed probe fails the operation and leaves the active pointer and the running version as they were.
- A failed update reports the reason to the client the same way a failed install does.
- Selecting a different version clears the replaced version's quarantine and crash history, so the version that just proved it starts is the one that runs.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `extension-platform`: the fresh-host probe leaves the running version untouched.

## Impact

`packages/server-core/src/extensions/{manager,composition,operations}.ts` and `packages/server-core/test/extension-update-probe.test.mjs`. It applies to every probed selection: update, enable, rollback, override removal, pending activation and built-in replacement.
