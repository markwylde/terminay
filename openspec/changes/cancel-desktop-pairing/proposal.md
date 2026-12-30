## Why

Cancelling Desktop pairing during Connecting can still close the current workspace's auxiliary windows and switch it to the newly paired server. The privileged pairing attempt needs to honor cancellation while preparing the connection.

## What Changes

- Cancel the first connection after enrollment and release any unmounted transport.
- Preserve the enrolled profile so the user can connect later from the saved servers list.
- Cover cancellation and late connection completion in the Desktop pairing regression tests.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts` specifies cancellation after approval while Desktop prepares the remote workspace.

## Impact

Desktop's privileged pairing orchestration and remote connection preparation, plus its focused Node tests.
