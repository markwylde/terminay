## Why

A bot's avatar goes grey whenever its machine is off, so a bot that is turned
on but asleep looks the same as one the user has disabled, and a disabled bot
whose machine is still up looks awake. The user cannot tell at a glance which
bots will wake when a trigger fires (#894). The colour should say whether the
bot is enabled; the Critter's pose should say what it is doing.

## What Changes

- Only a **disabled** bot draws its avatar in greyscale, and its Critter sleeps,
  whatever its machine or sessions are doing.
- An enabled bot keeps its colour in every activity:
  - machine off (stopped) → colour, `sleeping`;
  - machine on, idle → colour, `idle`;
  - working → colour, `working`; queued → colour, `thinking`; needs you →
    colour, `idle`.
- Home's sidebar roster tooltip and Home's Bots widget say "Stopped, turned
  off" for a disabled bot, as its card and tab header already do, so the words
  agree with the grey avatar.
- The activity dot and avatars shown without an activity are unchanged.
- The requirement "Stopped bots have greyscale avatars" becomes "Disabled bots
  have greyscale avatars".

Both requirements this revises are added to `terminay-bots` by the unarchived
change `greyscale-dormant-bot-avatars`; that change archives first, then this
one.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: avatar greyscale follows whether the bot is enabled rather
  than whether its machine runs; a disabled bot's Critter sleeps, and its
  status in words says it is turned off wherever the avatar's status is
  written.

## Impact

- `src/workspace/bots/BotAvatar.tsx` (reads `bot.enabled`; the greyscale
  marker is renamed from "dormant" to "greyscale").
- `src/workspace/bots/bots.css` (selector and comment for the greyscale
  picture).
- `src/workspace/bots/botsModel.ts` (`botStatusLabel`, tested in
  `botsModel.test.ts`), used by `src/workspace/bots/BotsSidebarList.tsx` and
  `src/workspace/homeOverviewWidgets.tsx` for a disabled bot's status words.
- New test `scripts/bot-avatar-look.test.mjs`, run by `npm run smoke` in
  `package.json`.
