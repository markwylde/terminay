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

#### Scenario: Run deletes its own trigger
- **WHEN** a run of a trigger that names thread M calls `triggers_delete` on that trigger
- **THEN** the action entry for the deletion is in thread M

#### Scenario: Post in another bot's channel
- **WHEN** an execution answering message M posts in another bot's channel
- **THEN** its own bot's action entry for that post is in thread M

#### Scenario: Remembered entry
- **WHEN** a rule from the user's reply in thread M is remembered
- **THEN** the Remembered entry is top-level

#### Scenario: Deleting the root
- **WHEN** the user deletes M, whose thread holds two replies and three action entries
- **THEN** all five are deleted with it

### Requirement: Reply bar shows a thread's actions

When a root's thread holds action entries, its reply bar SHALL give the number of actions after the reply count, and SHALL show the time of the latest reply or the latest action, whichever is later, labelled as which it is. A root whose thread holds only action entries SHALL show a reply bar with the bot's avatar and the number of actions. While tool calls are hidden, the bar SHALL leave actions out, and a thread with only actions SHALL show none.

A reply bar that is not marked new, and whose latest action was recorded after this device's read position for that bot, SHALL show its action count in the accent colour, bold, followed by "· new", until that thread is opened on this device, which its read position then remembers, or the read position passes it. Actions hidden with tool calls SHALL NOT advance the read position. This SHALL NOT make the thread one marked new: it SHALL NOT pin the bar, count or announce a thread with new replies, or offer Clear all unreads.

#### Scenario: Replies and actions
- **WHEN** a root has three replies and its execution recorded five actions in the thread, the latest one minute ago
- **THEN** the reply bar under it reads "3 replies · 5 actions" and shows the latest action's time

#### Scenario: Only actions
- **WHEN** a root has no replies and two actions in its thread
- **THEN** a reply bar under it shows the bot's avatar and "2 actions", and activating it opens the thread with those action rows

#### Scenario: Tool calls hidden
- **WHEN** tool calls are hidden, one root's thread holds only actions and another's holds a reply and actions
- **THEN** no reply bar shows under the first, and the second's reads "1 reply" and is not marked for its actions

#### Scenario: New actions only
- **WHEN** a scheduled trigger's run records an action in thread M, or repeats one it folds into, while the user is away, and posts nothing
- **THEN** M's reply bar marks its actions "· new" where it stands, no bar is pinned, and Chat does not say that a thread has new replies

### Requirement: Thread panel shows a thread's actions

The thread panel SHALL show the thread's action entries at their place among its replies, as Action rows in Chat describes, and SHALL show one recorded or folded while it is open without reloading. Its divider SHALL give the reply count and, when it shows any, the number of actions; a thread with neither SHALL say it has no replies yet. While tool calls are hidden, neither the rows nor their count SHALL show, and the panel SHALL load the thread's replies alone.

#### Scenario: Action arrives live
- **WHEN** the panel for M is open and an execution working in M types into a terminal twice
- **THEN** one action row appears in the panel and then shows ×2, without reloading

#### Scenario: Only actions
- **WHEN** the panel opens for a thread with two actions and no replies
- **THEN** its divider says "2 actions"

#### Scenario: Opening what an action touched
- **WHEN** the user presses an action row in the panel that names a terminal still open
- **THEN** that terminal shows, as from a row in Chat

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

A message list without a thread SHALL return top-level messages only. A list naming a thread SHALL return that thread's replies and action entries, newest first, or its replies alone when asked to leave action entries out, with the same page size, response-size bound, scope-bound cursors and snapshot rules as the top-level list; its cursor SHALL be refused for any other thread or for the top-level list. A list with a search SHALL match top-level messages and replies alike, unless it names a thread, when it SHALL match only that thread's entries. Every message and summary SHALL carry its `threadId`, or none for a top-level message.

A root with at least one reply or action entry in its thread SHALL carry a thread summary: its reply count, the time and sequence of its latest reply, the sequence of its latest bot reply, and which authors, the user or the bot, have replied, most recent first. Action entries SHALL NOT count as replies: when the thread holds any, the summary SHALL also carry how many actions they stand for, repeats included, and the time and sequence of the latest, a folded repeat being the latest when it happened last. A thread with no replies SHALL report a reply count of 0, no authors, and a null time and sequence for its latest reply. A root with neither SHALL carry none. The summary SHALL be derived from the replies and action entries present when it is read, so edits, deletions and clears are reflected without stored counters, and SHALL NOT be persisted with the root or change the root's revision.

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

Each top-level message in Chat SHALL offer **Reply in thread**, both as the toolbar's **Reply** action and as an item of its message menu after Quote. A reply SHALL NOT offer Reply in thread. A root with replies SHALL show a reply bar beneath it naming who has replied, the reply count and when the latest reply was posted, or a later action recorded (see Reply bar shows a thread's actions); activating the reply bar SHALL open that thread. Thread replies SHALL NOT appear in the main stream, and the unread divider SHALL count top-level messages only.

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

### Requirement: Thread runtime tools

`chat_post` SHALL accept an optional `threadId`. With it, the bot's post SHALL be a reply in that thread under the rules of Message threads; without it, a top-level message. `chat_list` SHALL accept an optional `threadId` and then list that thread's replies and action entries, or its replies alone when asked to leave actions out. `chat_list` summaries and `chat_get` SHALL show each message's `threadId` and a root's thread summary. A thread named by a runtime tool SHALL belong to the calling execution's bot; any other SHALL be refused without revealing whether it exists. Runtime tools SHALL stay within their existing item, byte and authority bounds.

#### Scenario: Bot replies in a thread
- **WHEN** a live execution calls `chat_post` with text "Done" and `threadId` M
- **THEN** a bot reply with `threadId` M is stored and Chat shows it in M's thread, not in the main stream

#### Scenario: Bot reads a thread
- **WHEN** a live execution calls `chat_list` with `threadId` M
- **THEN** it receives bounded summaries of M's replies and a continuation cursor when more remain

#### Scenario: Another bot's thread
- **WHEN** an execution calls `chat_post` with the ID of another bot's message as `threadId`
- **THEN** the post is refused and neither bot's log changes

### Requirement: Action entries are not posts
An action entry SHALL NOT raise or change a bot notification, SHALL NOT count as an unacknowledged post or an unread message, and SHALL NOT start an execution. It SHALL be refused by message edit and delete, and SHALL be removed by Clear chat. Execution briefings SHALL leave action entries out of their recent message excerpts, thread excerpts, reply counts and message counts, a mentioned bot's thread included. Runtime message list, search and get SHALL return action entries marked as actions, with their description as text. A client SHALL NOT show an entry whose action data is malformed.

#### Scenario: No notification
- **WHEN** a bot whose posts are all acknowledged records three action entries and posts nothing
- **THEN** no bot notification is raised and Chat shows no unread divider when opened

#### Scenario: Pending notification unchanged
- **WHEN** a bot has one unacknowledged post with a notification and then records two action entries
- **THEN** the notification still counts one post and shows that post

#### Scenario: Edit refused
- **WHEN** a client asks to edit or delete an action entry
- **THEN** the request is refused and the entry is unchanged

#### Scenario: Clear chat
- **WHEN** the user clears a bot's chat
- **THEN** its action entries are removed with its messages

#### Scenario: Briefing for a busy thread
- **WHEN** the user replies in thread M, whose newest ten entries are actions recorded after four replies
- **THEN** the execution's briefing carries the latest replies of M and no action, and gives the reply count without the actions

### Requirement: Action rows in Chat
Chat SHALL show each action entry at its place in the log as one compact row, without an avatar or author header, aligned with message text and set in smaller, muted type than a message. A row SHALL show an icon for its link target's kind, the description, a done or failed mark, a ×N count when it holds more than one action, and the time on hover. A failed row SHALL show its reason. A row SHALL offer no message menu.

Consecutive action rows SHALL be shown as one tight group. A group of more than three rows SHALL show its latest three and a control naming how many earlier actions are hidden, which shows them all. A group the user expanded SHALL stay expanded as rows arrive or fold into it. The unread divider SHALL never sit above an action row.

Where Chat is 600px wide or more, each row's icon and the text of the control for earlier actions SHALL start on the same line as the text of the messages around the group, and the group SHALL be spaced as a row of Chat: the same gap and padding as a message, never overlapping the row above, its tint or its thread bar.

#### Scenario: Long run of actions
- **WHEN** a bot records six action entries in a row between two messages
- **THEN** Chat shows one group with the latest three rows and a control saying 3 earlier actions, and activating it shows all six

#### Scenario: Failed row
- **WHEN** Chat shows an action entry whose outcome is failed
- **THEN** its row shows a failed mark and the reason

#### Scenario: Action reaches Chat
- **WHEN** a bot execution's `open_terminal` call succeeds while its Chat is open
- **THEN** a row for it appears without reloading Chat

#### Scenario: Wide Chat keeps the message column
- **WHEN** Chat is 1280px wide and shows your message with a thread bar, followed by a top-level action group and the bot's reply, collapsed or expanded
- **THEN** each row's icon and the control for earlier actions start at the left edge of your message's text, and the gap and padding around the group equal those of a message

### Requirement: Narrow Chat gives its width to the words
Where the bot tab is narrower than 600px, Chat SHALL show each message's avatar as a 20px mark on its header line, before the name, and SHALL start the message's text, thread bar and action group on the row's own edge rather than past an avatar column.

An action group of more than one row SHALL fold to one full-width summary row that names how many actions it holds, the latest action with its done or failed mark, and how many failed when any did. Activating the summary SHALL show every row of the group in place, full width, and activating it again SHALL fold them. A group of one row SHALL show that row.

An action group SHALL sit inside the block of the message before it: joined to it with no gap, edge to edge, with that message's tint and selection fill.

#### Scenario: Phone-width message with a thread and actions
- **WHEN** Chat is 390px wide and shows your message with a thread bar, followed by four top-level actions, one of them failed
- **THEN** your message's text starts within 16px of its row's left edge, its avatar sits on the header line before your name, and below the thread bar one summary row says 4 actions, the latest action and 1 failed, joined to your message's tinted block

#### Scenario: Opening the summary
- **WHEN** the user activates that summary row
- **THEN** all four rows show inside the same block, each starting on the edge of the message text, and activating the summary again folds them

### Requirement: Executions name their reply thread

Each execution summary a bot's runtime tools return for its own executions (`otherExecutions`, `recentFailures`, `sessions_list`, `sessions_get`) SHALL carry `replyThreadId`: the trigger message's thread when it is a reply, the trigger message's own ID when it is top-level, or, when no user message started it, the thread its trigger named for the run (see bot-triggers, A trigger can name a thread). It SHALL be null when there is neither, or when the trigger message or the trigger's thread no longer exists. Summaries of another bot's executions, read through inspection, SHALL NOT carry it.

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

#### Scenario: Failure of a run with a thread
- **WHEN** a failure investigation starts for a run of a trigger that names thread T
- **THEN** its briefing tells the agent to post about that work with `threadId` T

### Requirement: Follow-up triggers name the request's thread

The briefing SHALL tell the agent that a trigger it creates to follow up a user's request names that request's thread as the trigger's `threadId`, so the trigger's runs post there and their actions are recorded there. It SHALL say the same of a trigger that keeps working on something the bot already has a message for.

#### Scenario: Follow-up trigger
- **WHEN** an execution reads its briefing
- **THEN** the briefing says a trigger created to follow up a user's request names that request's thread as its `threadId`

### Requirement: Top-level is for news not tied to a message

The briefing of an execution with no trigger message, and whose trigger names no thread, SHALL say that top-level is right for unprompted news not tied to any message, such as something a scheduled trigger found or a new failure, and that a report on work a user message started belongs in that message's thread. It SHALL also say that work the bot started itself gets one top-level message that later runs keep current, as bot-live-messages requires, and not a top-level message for each step. Every briefing SHALL add that, when unsure, the agent prefers the thread of the message that caused the work. The `chat_post` description SHALL agree with the briefing.

#### Scenario: Scheduled trigger
- **WHEN** a scheduled trigger that names no thread starts an execution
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
