## MODIFIED Requirements

### Requirement: Independent communication and executions
A bot SHALL own a durable message log independent of execution diagnostics. Each accepted user message SHALL create a fresh provider execution, linked to its triggering message. User messages SHALL persist before dispatch and remain visible if execution fails. Agent output SHALL appear only in execution diagnostics; user-facing replies SHALL require an explicit scoped chat post. Agent posts SHALL NOT trigger new executions automatically.

#### Scenario: Two messages
- **WHEN** two user messages arrive while the first execution is running
- **THEN** each has a different execution ID and the second can coordinate before the first completes

#### Scenario: Silent execution
- **WHEN** an execution writes stdout or a provider final answer without posting a message
- **THEN** that output remains in execution details and does not become a chat reply, and a chat-triggered execution is asked once whether the user expects a reply

## ADDED Requirements

### Requirement: The briefing says the user only sees chat
An execution's briefing SHALL tell the agent plainly that the user does not read its session history or output, only chat, and that if the user seems to expect a reply it posts one with `chat_post`.

#### Scenario: Briefing explains who reads what
- **WHEN** an execution is briefed
- **THEN** the briefing says the user only sees chat, not the session's history or output, and to post with `chat_post` if the user seems to expect a reply

### Requirement: A chat execution that posted nothing is asked once
When a chat-triggered Claude Code execution finishes a successful turn with nothing pending and has not posted to chat, the server SHALL send the agent one follow-up turn before ending it, and SHALL send no more than one. The follow-up SHALL say nothing was posted, that the user only sees chat, and to post with `chat_post` if the user expects a reply, and that otherwise it need do nothing, without words such as "must", "failure" or "warning".

#### Scenario: Chat session ends without posting
- **WHEN** a chat-triggered execution's turn ends successfully, nothing is pending, and it has not posted
- **THEN** the agent receives one follow-up turn, shown in the transcript, and the execution completes after that turn

#### Scenario: Agent stays silent after the follow-up
- **WHEN** the agent answers the follow-up without posting
- **THEN** the execution completes normally and no second follow-up is sent

#### Scenario: Agent already posted
- **WHEN** a chat-triggered execution posted with `chat_post` or through an outcome report that posts for it, even if that post was later deleted
- **THEN** no follow-up is sent

#### Scenario: Non-chat origin
- **WHEN** a trigger, run-now, failure follow-up, check-in or remember execution ends without posting
- **THEN** no follow-up is sent

#### Scenario: Codex execution
- **WHEN** a chat-triggered Codex execution ends without posting
- **THEN** no follow-up is sent and it completes as usual

#### Scenario: Follow-up turn fails
- **WHEN** the follow-up turn itself ends with an error, or the agent exits non-zero or dies while only that turn is outstanding
- **THEN** the execution still completes, with the error in its runner output

#### Scenario: Stopped during the follow-up
- **WHEN** the user stops the execution during the follow-up turn
- **THEN** the execution ends as stopped

#### Scenario: Ended by a done answer or a failure
- **WHEN** a chat-triggered execution's done answer to a background-wait check is accepted, or its turn fails
- **THEN** no follow-up is sent

#### Scenario: Follow-up turn starts background work
- **WHEN** the agent starts background work in the follow-up turn
- **THEN** the background-wait check applies as usual and no second follow-up is sent
