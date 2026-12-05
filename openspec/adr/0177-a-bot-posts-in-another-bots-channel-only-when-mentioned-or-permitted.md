# ADR-0177: A bot posts in another bot's channel only when the user mentions it or its owner permits it

Status: accepted, supersedes ADR-0138 in part
Date: 2026-12-05
Supersedes: ADR-0138 (decision 1, the on/off setting, which becomes a three-level setting; and decision 3 and the consequence that the tools "grant no way to act on another bot", only so far as this decision lets a bot post in another bot's channel. Every other ADR-0138 decision continues.)

## Context

A user talking to one bot wants to ask another bot in the same conversation ("@Terminay how is your nightly job set up?"), without carrying answers between channels (change `bot-mentions-hand-over`). ADR-0138 lets a permitted bot read other bots, never write. To answer in the host's thread, the mentioned bot must write into a log it does not own. Some bots, such as coordinators, should also be able to post to other bots whenever they choose.

## Decision

1. **One setting with three levels.** Each bot has **Other bots**: Can't see them (default), Can read them (ADR-0138's read path), or Can read them and post. Only an authenticated user's bot save can change it, and it is read from the current record on every call.
2. **A user's @mention is a narrower, automatic grant.** It covers one execution of the mentioned bot, and lets it read and reply in the mentioned message's thread in the host's channel. It needs no setting, because the user asked for it in that thread. It is derived from the execution's origin, so it ends with the execution and never passes to another one.
3. **Posting goes through the bot's own runtime `chat_post` with a target bot ID.** It does not go through Terminay MCP, whose callers remain refused for every bot operation.
4. **Posts never start, steer or stop executions.** Only a user's post resolves @mentions. A bot's post that names a bot is text. Bots therefore cannot drive each other, and cannot loop.
5. **Provenance is kept.** A post records the posting bot as its author in the host's log, is redacted with the poster's credentials, and is marked as untrusted data wherever another bot reads it. The poster's own log records an action entry linking to it.
6. **Refusals reveal nothing.** A post or read without access is refused as forbidden before the target is looked up.

## Rejected alternatives

- **Mirror the answer into the mentioned bot's own channel with a link.** The conversation splits across two channels, and the host never sees the answer.
- **Let posts in another channel wake its bot.** This creates loops, and gives one bot a way to drive another bot's agent and credentials without the user.
- **Grant through Terminay MCP.** This crosses the boundary ADR-0100 and ADR-0138 keep closed.

## Consequences

- A bot can contribute to another bot's conversation, but only the user can make a bot act.
- Host bots read guest-authored text, so prompt injection between bots now has a write path. It is limited to threads the user opened by mentioning, or to bots the user set to post.
- Each new cross-bot capability needs its own level or grant. A level never silently gains new authority.
