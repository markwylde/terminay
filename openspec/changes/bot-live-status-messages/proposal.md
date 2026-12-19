## Why

A bot that works through issues fills its chat with one line per step: started, green, merged, cleaned up. In one week the Terminay bot made 213 top-level posts against 29 messages from its user, so the few that needed an answer were hard to find.

Two things cause it. A bot can only add messages, never bring one up to date, so every step of progress has to be a new post. And its briefing tells a scheduled run that its news goes at the top level.

## What Changes

- A bot can edit its own messages with a new runtime tool, `chat_edit`. An edit adds no notification and no unread mark.
- A bot's message can carry a **widget**: a small piece of HTML (checklists, a progress bar, toned words, links) drawn in Terminay's look under the message's text. It runs no script and loads nothing.
- Briefings ask for one message per long piece of work, kept current by editing. Replies in its thread are for what the user must read: a problem, a question, a review.
- The wording for the Terminay bot's own `implement-task` skill is recorded in this change, to be put in place once a release with `chat_edit` runs.

## Capabilities

### New Capabilities
- `bot-live-messages`: a bot editing its own posts, message widgets, and the briefing that asks for one live message per piece of work.

### Modified Capabilities
- `bot-message-log`: the runtime tools include editing the bot's own messages; `chat_edit` is loaded up front; the top-level rule covers live messages.

## Impact

- `packages/protocol`: an optional `widget` on a message, `hasWidget` on a summary, and the size limit.
- `packages/server-core`: message store, bot service, runtime tools and briefing.
- `src/workspace/bots`: a widget parser and view in Chat and the thread panel.
- Stored messages gain one optional field. A server without it ignores the field and still shows the text.
- No new dependency, operation or permission.
