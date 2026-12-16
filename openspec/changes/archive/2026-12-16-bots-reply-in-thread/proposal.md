## Why

When the user writes a top-level message such as "can you go and implement X",
the bot sometimes answers top-level and sometimes in a thread, and its
follow-ups (issue filed, PR ready, a question about the queue) scatter across
the main chat ([#817](https://git.i.wylde.net/markwylde/terminay/issues/817)).

The cause is the briefing. It says to answer in a thread only when the user
wrote in one, and otherwise "post top-level unless replying in a thread is
clearly better", which steers bots to top-level by default. The `chat_post`
tool description and the follow-up prompts (check-ins, failure investigation,
the silent-chat follow-up) say nothing about where a reply belongs.

## What Changes

- A chat-triggered briefing on a top-level user message tells the bot to reply
  in that message's thread, naming the message ID to pass as `threadId`, for
  progress updates and the final result too.
- A briefing on a thread reply keeps telling the bot to answer in that thread,
  naming the root ID.
- A briefing with no trigger message says top-level is right for unprompted
  news not tied to any message (something a scheduled trigger found, a new
  failure, an announcement), and that a report on work a user message started
  goes in that message's thread when its ID is known.
- Every briefing says: if unsure, prefer the thread of the message that caused
  the work.
- Execution summaries (`otherExecutions`, `recentFailures`, `sessions_list`,
  `sessions_get`) carry `replyThreadId`: the thread where that execution's
  request is answered, or null when no user message started it.
- A check-in on a chat request is briefed with that request's thread ID; the
  check-in and failure prompts say a post about a request's work goes in its
  `replyThreadId`; the silent-chat follow-up says to reply in the message's
  thread; the briefing says a follow-up trigger names the request's thread ID
  in its prompt.
- A `needs-human` report without a trigger posts in the execution's
  `replyThreadId` instead of top-level.
- The `chat_post` description agrees with the briefing.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: "Executions from a thread reply" also covers a top-level
  message; new requirements for top-level news, `replyThreadId`, follow-up
  prompts and follow-up triggers.
- `bot-execution-resilience`: a trigger-less `needs-human` post goes in the
  execution's request thread.

## Impact

- `packages/server-core/src/botService/`: `runtime.ts` (briefing line,
  `chat_post` description, execution summary), `checkIns.ts`,
  `failureFollowUps.ts`, `native.ts` (prompt text), and the trigger-less
  `needs-human` post in `runtime.ts`.
- Tests: `bot-runtime.test.mjs` (briefing for each case, summary field,
  tool description, needs-human placement), and prompt assertions in
  `bot-check-ins.test.mjs`, `bot-failure-follow-ups.test.mjs` and
  `bot-chat-follow-up.test.mjs`.
- No new ADR; no stored shape, protocol or authority change.
