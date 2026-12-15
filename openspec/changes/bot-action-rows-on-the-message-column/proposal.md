## Why

On a phone, a bot's action rows in Chat ("Show 4 earlier actions", "Changed a
trigger ✓") start left of the message text above them and ride up into the
tinted row of your message, against its thread bar, then sit almost on the
next message. They read as stray markings rather than part of the
conversation (#1261). Chat avatars grew from 22px to 28px and Chat's rows
moved to a 4px gap with 8px padding, but the action group kept a fixed 34px
indent and a −10px top margin from the old layout, so the same fault is on a
desktop, only less visible.

## What Changes

- In Chat, an action group starts on the message column: every row's icon and
  Show N earlier actions begin on the same line as the message text, at every
  width, collapsed or expanded.
- An action group is spaced as a row of Chat: the same gap and padding as a
  message, so it never overlaps the tinted row above or its thread bar.
- The unread thread pin derives its indent from the same column measure
  instead of a fixed 40px.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: Action rows in Chat states where the rows start and how
  the group is spaced.

## Impact

- `src/workspace/bots/botPanels.css` (chat column measure, action group, thread pin).
- E2E: `e2e/bots.spec.ts`, a new case at 390×844 and 1280×850.
- No protocol, server, or Electron change.
