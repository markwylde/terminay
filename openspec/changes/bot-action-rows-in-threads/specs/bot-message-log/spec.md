## ADDED Requirements

### Requirement: Actions are recorded in the execution's thread

An action entry of an execution SHALL be recorded in the thread that execution works in: its `replyThreadId`, which is the thread of the message it answers, or else the thread its trigger named. An execution without one SHALL have its actions recorded top-level. The thread SHALL be resolved when the entry is recorded, so an entry whose thread was deleted while the call ran SHALL be recorded top-level, and no action is lost for want of a thread. This SHALL hold for every entry the execution's own calls record: Terminay calls, trigger tools, and posts in another bot's channel. Remembered entries SHALL be top-level. A thread's action entries SHALL be deleted with its root.

#### Scenario: Answering a top-level message
- **WHEN** an execution started by the user's top-level message M calls `write_terminal`
- **THEN** the action row appears in thread M and not among top-level messages

#### Scenario: Answering a thread reply
- **WHEN** an execution started by a reply in thread M calls `open_terminal`
- **THEN** the action entry has `threadId` M

#### Scenario: Scheduled run with a thread
- **WHEN** a trigger that names thread M runs every 5 minutes and each run calls `write_terminal`
- **THEN** each run's action entry is in thread M and the top-level log gains none

#### Scenario: No thread
- **WHEN** a run of a trigger that names no thread calls `write_terminal`
- **THEN** the action entry is top-level

#### Scenario: Thread deleted during a call
- **WHEN** the user deletes message M while a `run_command` call of the execution answering it is running
- **THEN** the action entry is recorded top-level

### Requirement: A trigger's runs post in its thread

The briefing of an execution whose trigger named a thread SHALL name that thread under Where to post and tell the agent to pass its ID as `threadId` to `chat_post`, for progress and results alike, and to read it with `chat_list` when it needs what was said there. When the thread's root no longer exists, the briefing SHALL be that of a run without a thread.

#### Scenario: Run with a thread
- **WHEN** a trigger that names thread M starts an execution
- **THEN** its briefing's Where to post names M and tells the agent to pass `threadId` M to `chat_post`

#### Scenario: Root deleted
- **WHEN** M has been deleted and the trigger that names it starts an execution
- **THEN** the briefing names no thread and says top-level is right for unprompted news

## MODIFIED Requirements

### Requirement: Folding repeated actions
When the newest entry of the place an action is recorded in, its thread or the top level, is an action entry from the same execution with the same tool, description, outcome, reason and link target, the server SHALL fold the new action into it, increasing its count and revision, instead of adding an entry. The folded entry SHALL keep its place in the log.

#### Scenario: Repeated typing folds
- **WHEN** an execution calls `write_terminal` five times in a row on the terminal titled "api" and each call succeeds
- **THEN** the log holds one action entry for it with a count of five

#### Scenario: Different commands do not fold
- **WHEN** an execution runs `npm test` and then `npm run build` in the same terminal
- **THEN** the log holds two action entries

#### Scenario: Another thread's action lands between repeats
- **WHEN** an execution working in thread M types into the same terminal twice, and an execution working in thread N records an action between the two
- **THEN** M holds one action entry with a count of two, and N holds its own entry

### Requirement: Thread reads and events

A message list without a thread SHALL return top-level messages only. A list naming a thread SHALL return that thread's replies and action entries, newest first, with the same page size, response-size bound, scope-bound cursors and snapshot rules as the top-level list; its cursor SHALL be refused for any other thread or for the top-level list. A list with a search SHALL match top-level messages and replies alike, unless it names a thread, when it SHALL match only that thread's replies. Every message and summary SHALL carry its `threadId`, or none for a top-level message.

A root with at least one reply or action entry in its thread SHALL carry a thread summary: its reply count, the time and sequence of its latest reply, the sequence of its latest bot reply, and which authors, the user or the bot, have replied, most recent first. Action entries SHALL NOT count as replies: when the thread holds any, the summary SHALL also carry how many actions they stand for, repeats included, and the time and sequence of the latest. A root with neither SHALL carry none. The summary SHALL be derived from the replies and action entries present when it is read, so edits, deletions and clears are reflected without stored counters, and SHALL NOT be persisted with the root or change the root's revision.

Posting or deleting a reply, and recording or folding an action entry in a thread, SHALL emit, besides the entry's own event, a `message.thread` event whose subject is the root, so clients and executions following events can refresh the root's summary. Events SHALL remain bounded summaries without bodies.

#### Scenario: Main stream excludes replies
- **WHEN** Bird's log holds two top-level messages and one of them has four replies
- **THEN** the top-level list returns two items, and the one with replies carries a summary with a reply count of 4

#### Scenario: Summary survives a root edit
- **WHEN** a root with two replies is edited and its execution dispatch is updated, and the server restarts
- **THEN** the root's revision reflects only the edit and its summary still reports two replies

#### Scenario: Read a thread
- **WHEN** a client lists thread M with a limit of 2 and its thread has five replies
- **THEN** it receives the two newest replies and a cursor that continues to the older replies of M only

#### Scenario: Cursor from another thread
- **WHEN** a cursor issued for thread M is used to list thread N or the top-level list
- **THEN** the request is refused without revealing the other scope

#### Scenario: Search finds a reply
- **WHEN** a client searches for "staging" and only a reply in thread M contains it
- **THEN** the result contains that reply with `threadId` M

#### Scenario: Reply event
- **WHEN** Bird posts a reply in thread M
- **THEN** the event stream carries `message.posted` for the reply and `message.thread` for M

#### Scenario: Action in a thread
- **WHEN** an execution working in thread M, which has two replies, types into a terminal three times in a row
- **THEN** M's summary still reports two replies and their latest time, and reports three actions, and the event stream carries `message.thread` for M

#### Scenario: Thread with only actions
- **WHEN** an execution records an action in the thread of top-level message M before anyone replied
- **THEN** M carries a summary with a reply count of 0 and one action, and the action is absent from the top-level list

### Requirement: Reply in thread

Each top-level message in Chat SHALL offer **Reply in thread**, both as the toolbar's **Reply** action and as an item of its message menu after Quote. A reply SHALL NOT offer Reply in thread. A root with replies SHALL show a reply bar beneath it naming who has replied, the reply count and when the latest reply was posted. When the thread holds action entries, the bar SHALL also give the number of actions, and its time SHALL be that of the latest reply or action, whichever is later. A root whose thread holds only action entries SHALL show the bar with the bot's avatar and the number of actions. While tool calls are hidden, the bar SHALL leave actions out, and a thread with only actions SHALL show none. Activating the reply bar SHALL open that thread. Thread replies SHALL NOT appear in the main stream, and the unread divider SHALL count top-level messages only.

#### Scenario: Start a thread from the hover action

- **WHEN** the user points at a bot message and activates Reply
- **THEN** the thread panel opens for that message
- **AND** its composer does not have focus

#### Scenario: Reply bar

- **WHEN** a root has three replies, the latest from the bot five minutes ago
- **THEN** the reply bar under it shows the bot's avatar, "3 replies" and the latest reply's time

#### Scenario: New replies while away

- **WHEN** the bot replies in thread M while the user is on another screen, and the user then opens Chat
- **THEN** M's reply bar is marked new, reading "1 reply · new" in the accent colour, and the main stream gains no message for the reply

#### Scenario: Only the user replied since

- **WHEN** thread M's only bot reply is older than this device's read position and the user has replied since
- **THEN** M's reply bar is not marked new

#### Scenario: Reply bar with actions
- **WHEN** a root has three replies and its execution recorded five actions in the thread, the latest one minute ago
- **THEN** the reply bar under it reads "3 replies · 5 actions" and shows the latest action's time

#### Scenario: Only actions
- **WHEN** a root has no replies and two actions in its thread
- **THEN** a reply bar under it shows the bot's avatar and "2 actions", and activating it opens the thread with those two action rows

#### Scenario: Tool calls hidden
- **WHEN** tool calls are hidden and a root's thread holds only actions
- **THEN** no reply bar shows under that root

### Requirement: A reply bar says whether it is new

A reply bar SHALL be marked new when the thread's latest bot reply was posted, or its latest action entry recorded, after this device's read position for that bot, until that thread is opened on this device. A thread that is new only for its actions SHALL be marked in place: it SHALL NOT be pinned, counted among threads with new replies, or raise a notification. Hidden tool calls SHALL NOT mark a bar new. A reply bar marked new SHALL show its counts in the accent colour, bold, followed by "· new". A reply bar not marked new SHALL show its counts in the secondary text colour at normal weight, like the time beside it.

#### Scenario: A new reply bar

- **WHEN** the bot posts two replies in thread M while the user is away
- **THEN** M's reply bar reads "2 replies · new" in the accent colour, bold

#### Scenario: A read thread is plain

- **WHEN** the user opens thread M, then closes it
- **THEN** M's reply bar shows its count in the secondary text colour at normal weight, with no "new"

#### Scenario: New actions only

- **WHEN** a scheduled trigger's run records an action in thread M while the user is away, and posts nothing
- **THEN** M's reply bar is marked "· new" where it stands, and Chat does not say that a thread has new replies

### Requirement: Executions name their reply thread

Each execution summary a bot's runtime tools return for its own executions (`otherExecutions`, `recentFailures`, `sessions_list`, `sessions_get`) SHALL carry `replyThreadId`: the trigger message's thread when it is a reply, the trigger message's own ID when it is top-level, or, when no user message started it, the thread its trigger named for the run (see bot-triggers, A trigger can name a thread). It SHALL be null when there is neither or the message that roots the thread no longer exists. Summaries of another bot's executions, read through inspection, SHALL NOT carry it.

#### Scenario: Top-level request
- **WHEN** a bot reads an execution started by top-level message M with `sessions_get`
- **THEN** it shows `replyThreadId` M

#### Scenario: Request in a thread
- **WHEN** a bot reads an execution started by a reply in thread T
- **THEN** it shows `replyThreadId` T

#### Scenario: No request
- **WHEN** a bot reads an execution started by a scheduled trigger that names no thread, or one whose trigger message was deleted
- **THEN** it shows `replyThreadId` null

#### Scenario: Trigger with a thread
- **WHEN** a bot reads an execution started by a trigger that names thread T
- **THEN** it shows `replyThreadId` T, or null once T's root is deleted

### Requirement: Follow-ups post in the request's thread

A check-in for an execution with a `replyThreadId`, and a failure investigation whose failed executions share one `replyThreadId`, SHALL be briefed to post anything about that work in that thread, naming its ID. The check-in prompt and the failure investigation prompt SHALL say that a post about an execution goes in its `replyThreadId` when it has one, and top-level otherwise. The silent-chat follow-up SHALL say to post the reply in the thread of the message being answered.

#### Scenario: Check-in on a chat request
- **WHEN** a check-in runs for an execution started by top-level message M
- **THEN** its briefing tells the agent to post about that execution with `threadId` M

#### Scenario: Failure of a chat request
- **WHEN** a failure investigation starts for an execution started by message M
- **THEN** its prompt says to post about that execution in its `replyThreadId`, and `recentFailures` shows `replyThreadId` M

#### Scenario: Silent chat follow-up
- **WHEN** a chat execution ends without posting and receives the follow-up
- **THEN** the follow-up says to post the reply in the thread of the message it is answering

### Requirement: Follow-up triggers name the request's thread

The briefing SHALL tell the agent that a trigger it creates to follow up a user's request names that request's thread as the trigger's `threadId`, so the trigger's runs post there and their actions are recorded there. It SHALL say the same of a trigger that keeps working on something the bot already has a message for.

#### Scenario: Follow-up trigger
- **WHEN** an execution reads its briefing
- **THEN** the briefing says a trigger created to follow up a user's request names that request's thread as its `threadId`

### Requirement: Top-level is for news not tied to a message

The briefing of an execution with no trigger message, and whose trigger names no thread, SHALL say that top-level is right for unprompted news not tied to any message, such as something a scheduled trigger found or a new failure, and that a report on work a user message started belongs in that message's thread. It SHALL also say that work the bot started itself gets one top-level message that later runs keep current, as bot-live-messages requires, and not a top-level message for each step. Every briefing SHALL add that, when unsure, the agent prefers the thread of the message that caused the work. The `chat_post` description SHALL agree with the briefing.

#### Scenario: Scheduled trigger
- **WHEN** a scheduled trigger starts an execution with no trigger message
- **THEN** its briefing says top-level is right for unprompted news not tied to a message, and that a report on work a user message started goes in that message's thread

#### Scenario: Unsure
- **WHEN** any execution starts
- **THEN** its briefing says that, when unsure, the agent prefers the thread of the message that caused the work

#### Scenario: Tool description
- **WHEN** an agent reads the `chat_post` description
- **THEN** it says a reply to a user message goes in that message's thread and top-level is for news not tied to any message

#### Scenario: Work a schedule started
- **WHEN** a scheduled trigger's execution is briefed
- **THEN** its briefing says work the bot started itself gets one top-level message kept current with `chat_edit`, not one for each step
