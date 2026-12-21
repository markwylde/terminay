## Why

A bot's Chat is noisy at the top level. Every Terminay action an execution makes ("Typed into the terminal …", "Changed a trigger") is a row in the main stream, even when the work belongs to a thread. Scheduled per-issue triggers run every few minutes, so the main chat fills with rows between unrelated messages while the issue's own thread stays quiet (#1420).

Action entries carry no thread, and a trigger has no thread to give its runs, so a bot cannot keep one issue's activity in one place.

## What Changes

- An execution's action entries are recorded in the thread it works in: the thread of the message it answers, else the thread its trigger names, else top-level.
- A trigger may name a thread: `threadId` on `triggers_create` and `triggers_update`, shown by `triggers_get`. Its runs use it as their reply thread: the briefing's Where to post, needs-human posts and action entries. A deleted root falls back to top-level.
- A thread's root summary reports its actions. The reply bar shows them and marks new ones, also when the thread has no replies yet; the thread panel shows them live. New actions alone never pin a thread or count as new replies.
- **BREAKING** (client protocol type): a thread summary's `lastReplyAt` and `lastReplySequence` are null when the thread holds only actions. The UI ships with the server.
- Repeated actions fold within their own thread, so activity elsewhere does not break a fold.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-message-log`: where actions are recorded, the thread summary and reply bar, `replyThreadId`, and the briefing text.
- `bot-triggers`: a trigger can name a thread.
- `bot-execution-resilience`: a blocked trigger's message goes in the trigger's thread.

## Impact

- Protocol: optional `threadId` on `BotTriggerDraft`, trigger session origins; optional `actions` on `BotThreadSummary`.
- `packages/server-core/src/botService/`: `messages.ts`, `service.ts`, `runtime.ts`, `runtimeTriggers.ts`, `runtimeInspect.ts`, `triggers.ts`, `triggerState.ts`, `sourceState.ts`, `sessions.ts`, `checkIns.ts`, `failureFollowUps.ts`.
- `src/workspace/bots/`: `threadModel.ts`, `BotTranscript.tsx`, `BotChat.tsx`, `BotThreadPanel.tsx`, `triggersModel.ts`, `outboxModel.ts`.
- Stored data: new optional fields only. Existing action rows stay where they are.
