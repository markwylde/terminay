## Why

In the kitchen sink’s Bots collection at 390 px, Search, Filter, Display and New bot leave no room for the title and cover part of the count and alert. A tap at the center of “1 needs you” opens Filter. At 320 px the actions wrap onto extra rows. The alert’s target is about 19 px high at both widths.

## What Changes

- Give the title and count room beside a separate, visibly tinted “1 needs you” button sized for the pointer.
- Keep icon buttons for New bot and More on narrow pages. More lists Search, Filter and Display. On a phone, choosing Filter or Display replaces the More sheet with that command’s controls.
- Keep Search, Filter, Display and the labeled New bot directly available on wide pages.

## Capabilities

### New Capabilities

### Modified Capabilities

- `collection-pages` names the alert as a button.
- `design-system` gains a requirement for the collection header’s alert target and the Bots kitchen-sink layout.

## Impact

The change affects the shared collection alert, the Bots kitchen-sink example, and its browser E2E coverage. The shared target also applies to the alert in Home’s Tabs, Bots and Workflows. Issue #1758 supplies the desktop and phone layouts.
