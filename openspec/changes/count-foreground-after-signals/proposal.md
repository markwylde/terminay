## Why

After one program in a terminal reports `OSC 9;4` progress or an `OSC 133`/`633`
command marker, a later silent command leaves the tab idle for the whole run,
for the rest of that terminal's life. A claim by a structured signal latches and
disables foreground-process evidence as well as the raw-output timer.

## What Changes

- Foreground-process evidence counts again in a claimed terminal.
- The program that was in the foreground when it sent progress or a command
  marker does not count by its presence alone until the shell returns, so its
  turn boundary stands.
- A claimed terminal still ignores the raw-output timer.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-activity-signals`: a new requirement states when a program's own
  signals replace its presence as evidence.

## Impact

`packages/server-core/src/activity/reducer.ts` and its reducer tests. No
protocol, snapshot shape or UI change.
