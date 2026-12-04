## Why

On a host whose inotify limits are spent — many editors open, or another
Terminay running — no terminal can start, and a standalone server exits before
it is ready with `EMFILE … watch …/session-holder` (issue #757). The server
waits for a newly launched session holder by watching the holder directory for
its record file, and treats a watch that cannot be opened, or that later
fails, as a failed launch. The holder's readiness descriptor and its process
exit already say how the launch went, so losing the watch should cost nothing.

## What Changes

- A session holder launch no longer fails because the holder directory cannot
  be watched. A watch that throws when opened (EMFILE, ENOSPC or any other
  error) or that reports an error later is closed and set aside.
- Without a watch, the launch still settles on the holder's readiness
  descriptor closing and on its process exiting or failing to start, and it
  also looks for the record file at a short fixed interval until it settles.
  That interval never ends the wait.
- A holder exit, a start failure, and an abort still fail the launch exactly as
  before.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds a requirement that a session holder
  launch does not depend on the holder directory being watchable.

## Impact

- `packages/server-core/src/sessionHolder/factory.ts` — `launchSessionHolder`.
- New test `packages/server-core/test/session-holder-watch-unavailable.test.mjs`.
- No protocol, API, persisted-state, or UI change.
