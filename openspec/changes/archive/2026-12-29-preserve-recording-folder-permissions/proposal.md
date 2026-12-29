## Why

Starting a recording in an existing shared folder can remove access for other users and services by changing the folder to owner-only. This affects the recording storage used by both standalone and embedded Server.

## What Changes

- Preserve existing directory permissions when opening a recording root or writing a recording.
- Create missing recording directories with user-only permissions where supported.

## Capabilities

### Modified Capabilities

- `recording` adds the Recording folder access requirement for existing directories, new directories, and cast placement.

## Impact

Update `packages/server-core/src/recordingService/storage.ts` and the compatibility implementation in `electron/recording/service.ts`, with tests in `packages/server-core/test/recordingService.test.mjs` and `scripts/recording-service.test.mjs`.
