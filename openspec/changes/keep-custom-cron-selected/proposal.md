## Why

Choosing **Custom (cron)** in **Repeat** closes the picker and leaves the previous preset selected. The person editing has to find the cron field and cannot tell whether their choice took effect. This is reported in [issue #1750](https://git.i.wylde.net/markwylde/terminay/issues/1750).

## What Changes

- Choose **Custom (cron)** to keep the current expression, hide the preset's controls, and focus and select the expression for editing.
- Keep **Custom (cron)** selected while editing in Custom mode. Switch to a preset when the person chooses one in **Repeat**. Direct edits from a preset still infer the corresponding selection.
- Keep the schedule description and next five run times in sync with the expression on desktop and compact layouts.

## Capabilities

### Modified Capabilities

- `automations` defines Custom as an editing mode for the schedule trigger.

## Impact

The shared automation editor and its Docker browser tests cover the change. The saved cron expression continues to define the schedule.
