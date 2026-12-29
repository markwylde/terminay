## Why

Typing `10` or `19` into **Every (minutes)** removes the field after the first digit. A person can save an automation that runs every minute instead of at the interval they intended.

## What Changes

- Keep **Every N minutes** and its numeric field available while editing an interval of `1`.
- Allow the field to be cleared and retyped. If an interval is incomplete or outside the allowed range, hide the next runs and require a valid interval before saving.
- Update the cron expression and next-run preview for typed, pasted, or stepped values. Saving an intentional `1` creates an every-minute schedule.
- Exercise the same interaction in the wide desktop and compact touch layouts shown in issue #1738.

## Capabilities

### Modified Capabilities

- `automations` gains an explicit contract for editing the minute interval and saving its schedule.

## Impact

The shared automation editor changes how it displays the chosen preset. Existing cron expressions, scheduling, and server persistence continue to define when the automation runs.
