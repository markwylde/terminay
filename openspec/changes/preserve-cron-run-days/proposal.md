## Why

A daily automation can appear to run only on weekdays and lose its weekend runs when the user edits just the time (#1716). A daily schedule with the day fields reversed can appear to run once a month.

## What Changes

- Describe the days the scheduler actually matches, including when either explicit day field covers its entire range.
- Recognize any supported preset when the day fields allow every day, including daily for both reported expressions.
- Keep narrower day and month restrictions intact and leave schedules without an equivalent preset as custom cron.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automations` — The schedule description and preset agree with the preview, and editing a preset time preserves the selected days.

## Impact

The shared `@terminay/cron` helpers supply the automation editor with descriptions and presets. Bot triggers and server MCP summaries also use the descriptions. The server's matching behavior, stored expressions, public API and dependencies stay the same.
