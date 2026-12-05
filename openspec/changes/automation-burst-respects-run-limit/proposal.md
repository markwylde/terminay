## Why

When many automation triggers fire at the same moment — ten terminals going idle at once under a `terminal.idle` automation — more runs start than the server allows at once, so a burst can spawn well over eight shells. The executor checks the number of runs in progress synchronously, but a run is only counted once it has been recorded, several awaits later; triggers are dispatched without awaiting one another, so every fire in a burst sees the old count (#743).

## What Changes

- The executor reserves a run slot in the same synchronous step that checks the server-wide bound, and holds it until the run is counted as in progress or its start ends without a run.
- A burst of fires that together exceed the bound starts exactly as many runs as the bound allows; every other fire is logged as skipped because of the concurrency limit.
- A start that ends without a run frees its slot before it is logged, and a start that reaches the run log after the server begins stopping does not spawn.
- No change to the bound's value (8), to its skip reason, or to the user-visible run log format.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `automations`: the "Loop guard" requirement states that the bound on runs in progress holds however closely together triggers fire, with a scenario for a burst.

## Impact

- `packages/server-core/src/automationService/executor.ts` — `fire()`, `startCommand()`, `startSubjectAction()`, `begin()`.
- `packages/server-core/test/automation-executor.test.mjs` — a burst regression test.
- No protocol, persistence, UI, or dependency changes.
