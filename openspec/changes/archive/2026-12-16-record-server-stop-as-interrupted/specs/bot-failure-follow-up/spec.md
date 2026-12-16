## MODIFIED Requirements

### Requirement: The user is told when the server stopped during an execution

When the server starts, it SHALL post exactly one fixed notice to the bot's chat for each execution recorded as interrupted because the server stopped while it was running, if that execution had been handed its task or was started by a chat message. The notice SHALL name the execution, say that the server stopped while it was running and that its task may be unfinished, and say that sending a message starts a new execution to carry on. Remember executions and check-ins SHALL NOT get a notice. A notice lost to a failed write or a crash SHALL be posted when the server next reconciles, unless the chat has since been cleared or the execution's record is no longer kept. Session retention SHALL NOT remove an interrupted execution before the first attempt to post its notice.

An execution interrupted because the server stopped is not a failure. It SHALL NOT start a failure execution, and SHALL NOT open or close a trigger's failure episode.

#### Scenario: Server restarts during a chat execution

- **WHEN** the server stops while a chat execution is running and starts again
- **THEN** the bot's chat holds one notice naming that execution, and no new execution starts

#### Scenario: Server restarts again

- **WHEN** a notice was posted for an interrupted execution and the server restarts again
- **THEN** no second notice is posted for that execution

#### Scenario: Several executions were running

- **WHEN** the server stops while a chat execution and a trigger execution of one bot are running and starts again
- **THEN** the bot's chat holds one notice for each of them

#### Scenario: Notice write fails

- **WHEN** the notice cannot be written when the server reconciles
- **THEN** the server posts it once at its next reconciliation

#### Scenario: Chat cleared before reconciliation

- **WHEN** an execution was interrupted and the user clears the chat before its notice is posted
- **THEN** reconciliation does not post the notice

#### Scenario: Trigger execution interrupted before hand-over

- **WHEN** the server stops while a trigger execution has not been handed its task
- **THEN** the execution is recorded as interrupted and no notice is posted for it

#### Scenario: Remember execution or check-in interrupted

- **WHEN** the server stops while a remember execution or a check-in is running
- **THEN** it is recorded as interrupted and no notice is posted for it

#### Scenario: Investigate failures is on

- **WHEN** the server stops during an execution, Investigate failures is on, and the server starts again
- **THEN** no failure execution starts for that execution

#### Scenario: Trigger with an open failure episode

- **WHEN** the server stops during an execution of a trigger whose failure episode is open
- **THEN** that episode stays open

#### Scenario: Trigger without a failure episode

- **WHEN** the server stops during an execution of a trigger that has no open failure episode
- **THEN** no episode opens

#### Scenario: Old execution beyond the retained count

- **WHEN** an execution that started more than 30 days ago, and is not among the newest 200, is interrupted because the server stopped
- **THEN** its notice is posted at the next start before retention may remove its record

#### Scenario: Engine unavailable at startup

- **WHEN** the server starts after a stop during an execution and the container engine is unavailable
- **THEN** the execution is recorded as interrupted and its notice is posted

#### Scenario: User stopped the execution

- **WHEN** the user stopped an execution before the server stopped
- **THEN** no notice is posted for it
