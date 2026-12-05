## Context

`BotAvatar` decides an avatar's look from the `activity` its caller passes
(`botActivity(sessions, environment)`). Today it greys the avatar while that
activity is `stopped`, which is the machine being off, and maps `stopped` to
Chara's `sleeping`. Whether the bot is enabled (`BotProfile.enabled`, missing
reads as enabled) is not consulted, so a disabled bot whose machine is still
running shows in colour and `idle`, and an enabled bot whose machine is off
shows in grey. Every caller that passes an activity (`BotsSection`,
`BotsSidebarList`, `BotsCompactPage`, `BotTab`, `homeOverviewWidgets`) also
passes the full `BotProfile`, so `enabled` is already in hand. The change stays
in the renderer and crosses no host, server or security boundary.

## Goals / Non-Goals

**Goals:**
- Colour says enabled vs disabled; the Critter's state says what the bot does.

**Non-Goals:**
- Changing `botActivity`, activity labels, filters, card status text or
  activity dot colours.
- Changing avatars shown without an activity.

## Decisions

- **Greyscale follows `bot.enabled === false`, only for avatars with an
  activity.** A missing `enabled` reads as enabled, as elsewhere. Alternative:
  add a `disabled` activity to `BotActivity` — rejected, it would ripple into
  filters, labels and ordering that the issue does not ask to change.
- **A disabled bot sleeps.** Its Critter is `sleeping` whatever its activity,
  matching "disabled: gray + sleeping". `stopped` still maps to `sleeping` for
  enabled bots.
- **Rename the marker to "greyscale".** The badge's class and data attribute
  become `bots-avatar--greyscale` / `data-terminay-bot-avatar-greyscale`, so
  they name the look rather than a machine state they no longer track. Nothing
  outside `BotAvatar` and `bots.css` reads them.
- **Words agree with the avatar.** The sidebar roster's tooltip and the Home
  Bots widget's detail wrote the activity ("Idle") beside what is now a grey,
  sleeping avatar. They say "Stopped, turned off" for a disabled bot, as
  `BotsSection`, `BotTab` and `BotsCompactPage` already do (design-system rule
  4: shape and colour repeat the word).
- **`BotAvatar`'s `bot` prop picks `enabled`** so the type says what it reads;
  it is optional on `BotProfile`, so callers without it still type-check.
- **Test by static render, run in CI.** `scripts/bot-avatar-look.test.mjs`
  bundles `BotAvatar` with esbuild, stubs the settings hook (a static render
  has no settings client) and reads Chara's `data-mono` (emitted as
  `data-mono=""`) and `data-state`, a Character tile's background, and the
  picture badge's greyscale class. It joins the `node --test` list in
  `npm run smoke`, which CI runs; `test:bots-ui` is Playwright-only and not in
  CI.

## Risks / Trade-offs

- [A disabled bot whose machine is still up, or finishing a session, shows a
  grey, sleeping Critter beside a green or amber dot] → Intended: the issue
  makes disabled override activity. The dot still reports the activity;
  every status written beside the avatar says "Stopped, turned off".
- [On a phone the compact list also dims a disabled bot's row] → Checked at
  390px in the visual check.
