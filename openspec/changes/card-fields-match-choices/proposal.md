## Why

In Settings on a light system, choices (`Tree`, `Expanded`) are white boxes with a border, while number fields (`320`) and text fields (App server, Session server, WebRTC ICE servers) beside them are filled grey, so they look disabled (#1335). Design-system rules 16 and 28 say a choice is the same box as a field.

## What Changes

- In the light palette, a text, number or multi-line field in a card has the same white ground, line and corners as a choice's box, at every pane width.
- In the dark palette nothing changes: fields in a card keep the ground they have now, so the dark workspace pages (New automation) look exactly as they do today.
- The fix is in the design system's shared field style, so every card of settings gets it and no page carries a rule of its own.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: adds "A field in a card is the same box as a choice".

## Impact

- `packages/design-system/src/styles.css`: one new colour token and the two places a card sets its field's ground.
- `packages/design-system/kitchen-sink/entries.tsx`: the dark surface shows a field.
- Tests: `e2e/design-system.spec.ts` (the shared parts) and `e2e/settings-visual.spec.ts` (Settings and New automation in the app).
- No component API, server, preload or stored-state change.
