## Why

A running Codex turn can read idle after a restart when its journal exceeds the runtime string limit. A fresh instance waiting for its first prompt can read working simply because it holds the foreground.

## What Changes

- Stream the detector's startup replay and continue watching the live file.
- Let an identified foreground program report idle or working for terminal fallback before a journal binds. Keep agent status under the existing session source.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `builtin-agents-extension` — catch up large live Codex journals.
- `terminal-activity-signals` — use root program reports for matching foreground fallback.

## Impact

The server activity service and reducer change. The built-in extension pins [all-your-agents 1.8.2](https://github.com/markwylde/all-your-agents/releases/tag/v1.8.2), which includes the journal replay fix from [#30](https://github.com/markwylde/all-your-agents/pull/30). No renderer or protocol change.
