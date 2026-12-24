# ADR-0232: A user's mention gives the host bot one closing turn

Status: accepted, supersedes ADR-0177 in part
Date: 2026-12-23
Supersedes: ADR-0177 (decision 4, only so far as a mentioned bot's reply now decides whether a turn that the user's message already scheduled is run. Posts still never start, steer or stop executions, and every other ADR-0177 decision continues.)

## Context

Under ADR-0177 a user's @mention runs the host bot, then each mentioned bot, and ends there. The mentioned bot answers in the host's thread, but the host has already finished, and a post starts nothing. A user who asks one bot to tell another something has to post again before the other reads it (change `bot-host-answers-after-mentions`).

ADR-0177 rejected letting a post wake the channel's bot, because bots could then loop and drive each other. That reasoning still holds.

## Decision

1. **A user's message with mentions buys a fixed set of turns**: the host, each mentioned bot once, then the host once more. The server schedules the closing turn as the last step of the hand-over.
2. **A post is a condition, never a cause.** The closing turn runs only if a mentioned bot's reply is in the thread. A post outside a hand-over still starts nothing, whatever the poster's Other bots level.
3. **The closing turn is terminal.** Nothing waits on it, its posts resolve no mentions, and it schedules nothing. The number of executions a message can start is fixed when the user writes it.
4. **It waits for the whole hand-over**, including executions released early, and has no deadline (ADR-0178).

## Rejected alternatives

- **Wake the host on any post by another bot in its channel.** This loops, and gives a bot with the post level a way to drive another bot.
- **A host turn after each mentioned bot.** It costs one run for each bot, and the host would answer before it has read them all.
- **Let bots' posts resolve mentions, with a depth limit.** A limit bounds the loop but still lets one bot start another without the user.

## Consequences

- The bot the user is talking to always has the last word on a hand-over that got a reply.
- Still only the user can make a bot act: a message starts at most its mentioned bots plus two host executions.
- Text written by another bot reaches a host execution without a new user message. It stays marked as untrusted data.
