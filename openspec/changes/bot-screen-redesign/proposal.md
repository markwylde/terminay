## Why

A bot's screen spends its space on controls the user rarely touches (issue
#852). The message box is three lines tall with Attach, Clear chat and a status
line under it even when nobody is typing, and the thread panel's reply box does
the same. The header spends a line on the agent, model and container and a row
of buttons on Disable bot, Chat and Configure, while what the bot is doing sits
off to the right as a small chip. And when a bot replies inside a thread, the
only sign is a reply bar somewhere up the transcript, so the user cannot tell
whether or where unread threads are.

## What Changes

- A bot's tab is its chat. Configure is no longer a mode of that tab: **Bot
  settings** opens the bot's settings (Profile, Agent, Environment, Memories,
  Triggers, Sessions) in a Home tab of their own, one per bot, beside the chat.
  Everything that used to switch the tab to Configure (a new bot, Chat's sign-in
  link, the context rail's shortcuts, a Needs you entry for a session) opens
  that settings tab instead, and the settings tab's links back to a message or
  session bring the chat tab forward.
- The header names the bot and, where the agent line was, says what it is doing:
  its status word, and how many sessions are active, at every width. The agent, model and
  container line, Disable bot, and the Chat/Configure switch leave the header.
- One settings button (a cog) at the end of the header opens the bot's menu,
  joined to the button: Bot settings, Clear all unreads, Stop all sessions,
  Disable bot or Enable bot, and Clear chat… last after a line. The settings tab
  has the same menu with Chat in place of Bot settings and without the chat-only
  items. The context rail's toggle stays at the header's trailing end.
- The chat's message box and the thread's reply box are folded to one line while
  they are empty and not focused, with no controls showing. Focusing one opens
  it, with a short animation, to its usual size and shows its controls: Attach
  as a paperclip icon, and Send or Reply. Clear chat and the status words leave
  the composer.
- When threads in Chat have replies this device has not read, a band pinned to
  the top of the message area says how many ("2 threads with new replies"), with
  **Open**, which opens the earliest of them, and **Mark all read**. A thread
  opened in this visit no longer counts as new.
- **Clear all unreads** (in the menu and the band) marks everything in the chat
  read on this device and acknowledges the bot's posts for every client.
- The design system allows two more bare icons, both asked for in the issue: the
  cog that opens a bot's menu and the paperclip that attaches files in a bot's
  composer.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: bot tabs become chat only with a separate bot settings tab;
  the header shows status in place of the agent line and gathers its actions in
  one bot menu; the composers fold until focused; unread threads are announced
  in a pinned band and can all be marked read; Needs you opens the settings tab.
- `bot-message-log`: links and read rules that named Configure name the bot's
  settings tab; a thread opened on this device is no longer marked new.

## Impact

- Renderer only: `src/workspace/bots/` (BotTab, BotChat, BotComposer,
  BotThreadPanel, botFocus, botTabHost, CSS), `src/workspace/homeTabs.ts`,
  `src/workspace/HomeWorkspace.tsx`, `src/App.tsx`.
- `packages/design-system`: two new bare icons (cog, paperclip), rule 35 and
  the visual guide's exceptions table, kitchen sink.
- E2E: `e2e/bots.spec.ts` reaches Configure through the settings tab; new cases
  for the header, the bot menu, folded composers and the unread-threads band.
  The bots UI harness (`scripts/bots-ui-harness.tsx`, `scripts/bots-ui.test.mjs`)
  follows.
- `openspec/changes/bot-composer-grows-with-text`: its three-line minimum now
  applies while the box is focused or holds text.
- No server, protocol, preload or privileged-host change. Acknowledging,
  clearing and stopping use the bot client calls Chat already makes.
- Works with `bot-chat-full-width` (#853), which makes the same chat fill its
  pane; this change does not touch width.
