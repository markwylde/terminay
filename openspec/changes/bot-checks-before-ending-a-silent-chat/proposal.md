## Why

When someone writes to a bot and its session ends without calling `chat_post`,
they get no reply at all. Whatever the agent "said" sits in the session
history, which the user never reads
([#800](https://git.i.wylde.net/markwylde/terminay/issues/800)).

The briefing describes provider output as "diagnostic", which does not tell the
agent plainly that the user only sees chat, and nothing notices a chat session
that ends silently.

## What Changes

- The briefing says plainly that the user won't read the session history or
  output, only chat, and that if the user seems to expect a reply the agent
  posts it with `chat_post`.
- When a chat-triggered Claude Code session's turn ends with nothing left
  pending and it has not posted to chat, Terminay sends it ONE calm follow-up
  turn asking it to double-check, and says no reply is fine when none is
  needed. The session then ends normally, whatever the agent does.
- No follow-up when the session posted (a `chat_post`, or a needs-human
  outcome report, which posts for it), for any non-chat origin, after a
  session's done answer to the background-wait check, or a second time.
- The follow-up is recorded in the session transcript.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: the "Silent execution" scenario becomes a single
  follow-up for a chat execution that posted nothing; the briefing's wording
  about who reads what is specified.

## Impact

- `packages/server-core/src/botService/`: `runtime.ts` (briefing line),
  `native.ts` (the follow-up turn), `service.ts` (whether to offer it, and the
  transcript entry), `messages.ts` (whether an execution has posted).
- Tests: `bot-runtime.test.mjs` (briefing), `bot-native.test.mjs` /
  `bot-done-check.test.mjs` (driver), a service test with the native fixture.
- New ADR-0163. Extra model usage: at most one short turn per silent chat
  session.
