## Why

A user talking to one bot often needs another bot's knowledge. In Quackie's channel they want to write "@Terminay can you tell us how you set up your nightly job". Today they have to leave, ask Terminay in its own channel, and carry the answer back by hand. Each bot's message log, container and runtime tools are scoped to that bot. No bot can post in another bot's channel. A bot with Inspect other bots on can only read.

## What Changes

- A user post in a bot's channel may @mention other bots on the same server. The server hands the message over in order. The channel's own bot (the host) runs first, as it does for any message, and is told that bots are waiting so it can add context or act. Each mentioned bot then runs in turn, in the order written, once the previous execution has ended. Each sees the thread so far and replies in it.
- An @mentioned bot gets a one-time grant whatever its settings: it may read the mentioned message's thread in the host's channel and post replies in that thread, for that one execution only.
- A reply a bot posts in another bot's channel shows that bot as its author: its name and avatar, not the host's. The mentioned bot's own channel records an action entry linking to the thread it answered.
- Handing over has no deadline. A running host is watched by the existing 15-minute check-ins. When it is holding up a hand-over, the check-in names the waiting bots. A new `mention_hand_over` runtime tool lets the host, or its check-in, let the waiting bots go before the host ends.
- The rule that bot posts never start executions stays. An @mention in a bot's post starts nothing, so bots cannot ping-pong.
- **BREAKING (setting):** the **Inspect other bots** switch is replaced by one **Other bots** choice: **Can't see them** (default), **Can read them**, or **Can read them and post**. A bot set to Can read them and post may post anywhere in another bot's channel, top level or in a thread, through `chat_post` with a `botId`. Bots saved with Inspect other bots on load as Can read them.
- A new ADR records the general rule that nothing waiting on an agent has a deadline: waits are watched by reminders and steering. The ADR supersedes ADR-0149. It is a design principle. Today's waits on agents (bot turns, background waits, queued work) already follow it, so the only new behaviour is that a hand-over waits on its host without a deadline. A second ADR records how one bot reaches another bot's channel, superseding ADR-0138 in part.

## Capabilities

### New Capabilities

- `bot-mentions`: @mentions in a user's post, the ordered hand-over from host to mentioned bots, the one-time thread grant, guest authorship, hand-over durability, cancellation, unreachable bots and the `mention_hand_over` tool.

### Modified Capabilities

- `terminay-bots`: the Bot profile's Inspect other bots switch becomes the three-level Other bots choice. Bot authority permits the scoped cross-bot post. The Agent tab's Access card holds the new choice.
- `bot-inspection`: the inspection tools require Other bots to be Can read them or Can read them and post. The read-only rule names the separate posting path.
- `bot-message-log`: a message records a bot author other than the log's owner. `chat_post` accepts a `botId` to post in another bot's channel. Briefings name guest authors and mention hand-overs.
- `bot-check-ins`: the check-in prompt says when the watched execution is holding up a hand-over, and how to release it.

## Impact

- `packages/protocol/src/bots.ts`: `otherBots` replaces `inspectOtherBots` on the profile. Messages gain `authorBotId` and `mentions`. A new `mention` session origin.
- `packages/server-core/src/botService/`: the profile store (`store.ts`) with the load mapping, the message store (`messages.ts`), new durable hand-over state (`mentions.ts`), wiring in the session-state listener (`service.ts`), runtime tools (`runtime.ts`, `runtimeInspect.ts`), the briefing, and the check-in prompt (`checkIns.ts`).
- `src/workspace/bots/`: the Agent tab's Access card (`BotAgentPanel.tsx`), guest author rendering in the transcript and thread panel, mention highlighting, and `botsModel.ts`.
- `packages/client-core/src/bots.ts`: the profile field.
- Tests: server-core unit tests for parsing, ordering, durability, grants and authority; client model tests; an e2e for the setting and a guest reply in a thread.
- ADRs: a new ADR superseding ADR-0149 (no deadlines on waiting for an agent), and a new ADR superseding ADR-0138 in part (cross-bot posting).
