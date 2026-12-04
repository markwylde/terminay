## MODIFIED Requirements

### Requirement: Executions from a thread reply

A user reply in a thread SHALL start a fresh execution, as any accepted user message does. That execution's briefing SHALL name the thread's root ID, carry a bounded excerpt of the root with its author, the thread's reply count and bounded excerpts of its latest replies, and SHALL tell the agent to answer in that thread by passing the root ID as `threadId` to `chat_post` and to read more of it with `chat_list`. Thread context SHALL count towards the briefing budget and SHALL be trimmed as Briefings trim in a fixed order requires. An execution started by a top-level message SHALL carry no thread context, and its briefing SHALL tell the agent to reply in that message's thread by passing the message's ID as `threadId`, for progress updates and the final result as well as the answer. Every briefing SHALL explain that threads are one level deep, that top-level lists show only top-level messages with a reply-count summary and not the replies, and that the agent should read a thread with `chat_list` and its `threadId` when the thread looks relevant to its task.

#### Scenario: Reply starts a threaded execution
- **WHEN** the user replies "and the logs?" in thread M
- **THEN** a fresh execution starts whose briefing names M, its root excerpt and latest replies, and instructs the agent to post with `threadId` M

#### Scenario: Top-level message starts a threaded answer
- **WHEN** the user posts the top-level message M "can you implement X"
- **THEN** the execution's briefing tells the agent to reply in M's thread with `threadId` M, including progress updates and the final result

#### Scenario: Top-level message beside an active thread
- **WHEN** the user posts a top-level message while message M has 6 replies
- **THEN** the briefing lists M with a reply count of 6 and no reply text, and explains that the agent can read M's thread with `chat_list` and `threadId` M when it is relevant

#### Scenario: Large thread
- **WHEN** the user replies in a thread with 200 long replies
- **THEN** the briefing stays within its budget and keeps the trigger message and the thread's root ID

## ADDED Requirements

### Requirement: Top-level is for news not tied to a message

The briefing of an execution with no trigger message SHALL say that top-level is right for unprompted news not tied to any message, such as something a scheduled trigger found or a new failure, and that a report on work a user message started belongs in that message's thread. Every briefing SHALL add that, when unsure, the agent prefers the thread of the message that caused the work. The `chat_post` description SHALL agree with the briefing.

#### Scenario: Scheduled trigger
- **WHEN** a scheduled trigger starts an execution with no trigger message
- **THEN** its briefing says top-level is right for unprompted news not tied to a message, and that a report on work a user message started goes in that message's thread

#### Scenario: Unsure
- **WHEN** any execution starts
- **THEN** its briefing says that, when unsure, the agent prefers the thread of the message that caused the work

#### Scenario: Tool description
- **WHEN** an agent reads the `chat_post` description
- **THEN** it says a reply to a user message goes in that message's thread and top-level is for news not tied to any message

### Requirement: Executions name their reply thread

Each execution summary a bot's runtime tools return for its own executions (`otherExecutions`, `recentFailures`, `sessions_list`, `sessions_get`) SHALL carry `replyThreadId`: the trigger message's thread when it is a reply, the trigger message's own ID when it is top-level, or null when no user message started the execution or that message no longer exists. Summaries of another bot's executions, read through inspection, SHALL NOT carry it.

#### Scenario: Top-level request
- **WHEN** a bot reads an execution started by top-level message M with `sessions_get`
- **THEN** it shows `replyThreadId` M

#### Scenario: Request in a thread
- **WHEN** a bot reads an execution started by a reply in thread T
- **THEN** it shows `replyThreadId` T

#### Scenario: No request
- **WHEN** a bot reads an execution started by a scheduled trigger, or one whose trigger message was deleted
- **THEN** it shows `replyThreadId` null

### Requirement: Follow-ups post in the request's thread

A check-in for an execution with a `replyThreadId`, and a failure investigation whose failed executions share one `replyThreadId`, SHALL be briefed to post anything about that work in that thread, naming its ID. The check-in prompt and the failure investigation prompt SHALL say that a post about an execution that answers a user request goes in its `replyThreadId`, and top-level otherwise. The silent-chat follow-up SHALL say to post the reply in the thread of the message being answered.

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

The briefing SHALL tell the agent that a trigger it creates to follow up a user's request names that request's thread ID in its prompt, so the trigger's runs can post there.

#### Scenario: Follow-up trigger
- **WHEN** an execution reads its briefing
- **THEN** the briefing says a trigger created to follow up a user's request names that request's thread ID in its prompt
