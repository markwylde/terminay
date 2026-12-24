## MODIFIED Requirements

### Requirement: Executions name their reply thread

Each execution summary a bot's runtime tools return for its own executions (`otherExecutions`, `recentFailures`, `sessions_list`, `sessions_get`) SHALL carry `replyThreadId`: the trigger message's thread when it is a reply, the trigger message's own ID when it is top-level, the hand-over's thread for a host's closing execution (see bot-mentions, The host answers last), or, when neither a user message nor a hand-over started it, the thread its trigger named for the run (see bot-triggers, A trigger can name a thread). It SHALL be null when there is none of these, or when that message or thread no longer exists. Summaries of another bot's executions, read through inspection, SHALL NOT carry it.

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

#### Scenario: Closing execution
- **WHEN** a bot reads its closing execution for a hand-over in thread T
- **THEN** it shows `replyThreadId` T

### Requirement: Actions are recorded in the execution's thread

An action entry of an execution SHALL be recorded in the thread that execution works in: its `replyThreadId`, which is the thread of the message it answers, the thread of the hand-over it closes, or else the thread its trigger named. An execution without one SHALL have its actions recorded top-level. The thread SHALL be resolved when the entry is recorded, so an entry whose thread was deleted while the call ran SHALL be recorded top-level, and no action is lost for want of a thread. This SHALL hold for every entry the execution's own calls record: Terminay calls, trigger tools, and posts in another bot's channel. Remembered entries SHALL be top-level. A thread's action entries SHALL be deleted with its root.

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

#### Scenario: Closing a hand-over
- **WHEN** a host's closing execution for a hand-over in thread M calls `write_terminal`
- **THEN** the action entry is in thread M
