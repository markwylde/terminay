## Why

The extension install review hides what a package asks for and reports a clean
audit that never ran (issue #1489). A person confirming trusted code sees
"0 critical, 0 high, 0 moderate, 0 low" and nothing about the permissions.

## What Changes

- The review shows the requested permissions, the declared dependencies, and the
  trusted-code warning, all as rows in the existing review.
- The audit row reads "Not checked" unless the server has an audit result.
- The preview reports a missing audit as `null` instead of all zeros, and sends
  the declared dependencies instead of an empty list.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `extension-platform`: adds what an install or update review states, including
  that an audit which did not run is never shown as a result.

## Impact

- `src/components/ExtensionManager.tsx`, `packages/client-core/src/extensions.ts`
- `packages/server-core/src/extensions/` (`operations.ts`, `npmClient.ts`,
  `installer.ts`, `installerTypes.ts`)
- The preview DTO's `audit` becomes nullable.
