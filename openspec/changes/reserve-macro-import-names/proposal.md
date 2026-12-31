## Why

Import & export can report two successful additions and leave both macros named `Build (2)`. This happens when a user keeps both copies of `Build` and the same target also needs a new macro already named `Build (2)`.

## What Changes

- Preserve the original name of each planned addition, including additions needed by an automation.
- Choose the next free suffix for Keep both after accounting for the target's current names and its planned additions.

## Capabilities

### New Capabilities

### Modified Capabilities

- `server-import-export` reserves the names of planned additions when choosing Keep both names.

## Impact

This affects the shared Import & export apply planner and its model tests. ADR-0111 continues to govern target writes.
