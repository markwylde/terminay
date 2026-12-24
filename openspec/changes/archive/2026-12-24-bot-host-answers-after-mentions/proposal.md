## Why

A user talking to Puzzy writes "@Terminay please tell Puzzy how to set up a trigger". Puzzy runs first and has nothing to do, Terminay answers in the thread, and then nothing happens: Puzzy never learns that the answer arrived. The user has to post again to get the bot they are talking to to read it. The hand-over ends with the last mentioned bot, and a bot's post never starts an execution.

## What Changes

- The bot whose channel it is (the host) gets the last turn. The order becomes user, host, each mentioned bot in turn, then the host again.
- The host's closing turn runs once per hand-over, after every execution of the hand-over has ended, and only when a mentioned bot's reply is in the thread. With several mentioned bots, the host is woken once at the end, not after each reply.
- The closing turn is told that the mentioned bots replied and in which thread, is shown the latest replies, and is told that it should act on what the user asked for, and that ending without posting is right when nothing is left to do.
- The host's first turn is told that it will be run again if a mentioned bot replies, so it need not wait.
- The user stopping an execution the hand-over still waits on, deleting the message or its thread's root, clearing the channel or deleting the host cancels the closing turn too.
- An execution stopped by another execution of its bot (`sessions_stop`, `sessions_replace`) counts as ended, as the bot-mentions contract already says. Today it wrongly cancels the hand-over as if the user had stopped it.
- An edit after every mentioned bot has had its turn starts no further bot.
- Unchanged: a bot's post never starts an execution, and an @mention in a bot's post is plain text. The closing turn comes from the user's message, and it can start no further turn, so bots still cannot loop.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-mentions`: adds the host's closing turn and what it is told; the host's first briefing says it will be run again; cancelling and editing cover the closing turn.
- `bot-message-log`: a closing execution's reply thread is its hand-over's thread, so its actions are recorded there.

## Impact

- `packages/server-core/src/botService/`: `mentions.ts` (hand-over state machine), `service.ts` (wiring), `messages.ts` (whether a mentioned bot's reply is in the thread), `runtime.ts` (briefing, where to post), `sessions.ts` (stored origin).
- `packages/protocol/src/bots.ts`: a new session origin, `mention-replies`.
- `src/workspace/bots/botsModel.ts`: the origin's label, chip and filter in the Sessions tab. No layout changes.
- `packages/protocol/src/bots.ts` also types a queued item's kind as every origin that can be queued.
- One extra agent execution of the host for each hand-over that got a reply.
