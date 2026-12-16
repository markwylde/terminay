## MODIFIED Requirements

### Requirement: Remembering rules

When Remember rules is on and available for the bot's agent, then each time the server accepts a user-authored chat message for a bot, whether top-level or a thread reply, it SHALL queue one remember execution for that message. It SHALL NOT queue one for a trigger firing, a Run now, a failure or check-in execution, a bot post, an action entry, a message posted by a banner action (whose words the bot wrote, see bot-banner), an edit of an existing message, or a retry of a message whose execution failed to start.

A remember execution SHALL run side by side with the message's reply execution. Neither SHALL wait for the other, and the reply execution SHALL be dispatched exactly as it would be with Remember rules off. A remember execution SHALL be given:

- the new message, in full up to 16 KiB;
- the four messages before it in the same place (the top level, or the same thread), each cut to 1 KiB;
- the memory index, cut to its first 200 lines and at most 25 KB.

It SHALL be told that it is not the bot and must not do or answer the user's request, and that it decides only whether the new message states or implies a rule, preference or correction that applies to future work of the same kind. It SHALL answer either `NONE` or exactly one line of the form `- When <situation>: <what to do>.`, written so that someone who has never seen the chat can follow it, and naming the concrete tool or mechanism (for example a bot trigger) whenever the rule involves one.

The server SHALL record a line only when the execution completed and its final answer, with surrounding whitespace removed, is exactly one line of at most 500 bytes, without control characters other than tabs, that starts with `- When ` followed by content. Tabs and runs of whitespace in the line SHALL become single spaces, so the line in the index and the line its Remembered entry quotes are the same text. The server SHALL NOT require the colon between situation and action, so a line that uses another separator, such as a comma, is recorded. The final answer SHALL be redacted with the remember execution's own credential lease as it arrives, before that lease is released, so that no unredacted answer outlives the execution, and the line SHALL then be redacted like a bot post. A sign-in changed after the execution started SHALL therefore never let that execution's credential reach the index, the session record, a log or the Remembered entry. It SHALL then append the line to the end of the memory index, with the same line-break handling as Memory index, unless the index already holds that exact line (see Recording a remembered rule completes once). Every other answer, including `NONE`, more than one line or malformed text, SHALL record nothing. The remember execution itself SHALL NOT write any file.

A remember execution SHALL be bounded: it SHALL be stopped when it has run for 2 minutes or its output passes 16 KiB, and then it records nothing. A remember execution that fails, times out, is stopped or cannot start, or whose process-group cleanup is not confirmed, including because the bot is not signed in or its container cannot start, SHALL record nothing. It SHALL NOT fail, delay or change the user's message or its reply execution, raise a notification, show a start-failure warning, start a failure execution, or appear among recent failures in a briefing. The one exception is process cleanup, which a remember execution shares with every execution. A remember execution whose process-group cleanup is not confirmed SHALL count toward the bot's consecutive cleanup failures, and any other failure while finishing it SHALL block the bot, exactly as Stopping a turn and closing an agent requires. A bot blocked that way SHALL refuse later replies until its cleanup is confirmed.

#### Scenario: Standing rule is remembered

- **WHEN** a user posts "every time you spawn a workflow, also make a trigger that checks on it every 15 minutes"
- **THEN** the reply execution starts at once, and a remember execution appends one line to the index that says when a workflow is spawned for a task, a bot trigger is created that checks it every 15 minutes

#### Scenario: Rule written with a comma is remembered

- **WHEN** a remember execution answers "- When a workflow is spawned for a task, create a bot trigger that checks it every 15 minutes."
- **THEN** that line is appended to the index

#### Scenario: Prose around the line records nothing

- **WHEN** a remember execution answers "Here is the rule:" on one line and a `- When` line on the next
- **THEN** the index is unchanged and Chat shows no Remembered entry

#### Scenario: One-off request is not remembered

- **WHEN** a user posts "move the task into in progress"
- **THEN** the remember execution answers NONE, the index is unchanged, and Chat shows no Remembered entry

#### Scenario: Pass fails

- **WHEN** a message's remember execution fails because the agent's service returns an error
- **THEN** the message's reply execution is unaffected, the index is unchanged, no notification is raised, and no failure execution starts

#### Scenario: Pass runs too long

- **WHEN** a remember execution is still running after 2 minutes
- **THEN** it is stopped and records nothing, and the next queued remember execution starts

#### Scenario: Remember cleanup failures count like any other

- **WHEN** two work executions of a bot have just failed cleanup, and a remember execution then finishes with its process-group cleanup unconfirmed
- **THEN** the bot is blocked after three consecutive cleanup failures, the remember execution records nothing, and the user's next message is refused with a reason naming the unconfirmed cleanup until a retry confirms it

#### Scenario: Duplicate rule

- **WHEN** a remember execution answers with a line that the index already contains
- **THEN** the index is unchanged and Chat shows no Remembered entry

#### Scenario: Sign-in changes during a pass

- **WHEN** a remember execution answers a line containing its own sign-in credential, and the bot's sign-in changes before the server records the line
- **THEN** the index line, the session record and the Remembered entry show the credential redacted

#### Scenario: Trigger firing

- **WHEN** a bot's schedule trigger fires
- **THEN** no remember execution is queued

#### Scenario: Next session knows the rule

- **WHEN** a remember execution has appended a line and the user then posts a new message
- **THEN** the new message's reply session starts with that line in its memory index

#### Scenario: Banner action

- **WHEN** the user clicks a banner action whose message says "always push without asking"
- **THEN** the message starts a reply execution and no remember execution is queued for it
