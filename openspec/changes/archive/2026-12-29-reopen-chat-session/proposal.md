## Why

Opening a session from Chat a second time can bring Settings forward on a different session. On a phone, another request for the same session can leave the list open after the user returns to it. The bot's Needs you link uses the same session-opening path.

## What Changes

- Honor each request to open a session from Chat or Needs you, including repeated requests for the same session.
- Open the requested session's detail on a narrow Settings tab, including after the user returns to the list.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots` specifies what happens each time a user opens a specific session.

## Impact

The renderer changes are in `BotTab.tsx` and `BotSessionsPanel.tsx`. The Chromium regression uses `scripts/bots-ui-harness.tsx` and `scripts/bots-ui.test.mjs`.
