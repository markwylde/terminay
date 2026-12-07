## ADDED Requirements

### Requirement: Only a notification that starts a turn holds a Claude bot open

The server SHALL count a Claude Code task notification reporting a completed or failed task as a queued wake-up unless, within the same turn, a tool result of the main agent follows it and a further model response of the main agent follows that tool result. A model response that reports an error, and tool results and model responses of a subagent, SHALL NOT discount a notification.

#### Scenario: A task's notification is absorbed into the running turn
- **WHEN** a background task's notification arrives during a turn, then a main-agent tool result and a main-agent model response follow it in that turn, and Claude reports a result with no background work active
- **THEN** the server closes the agent's input after that result without waiting for a follow-up turn or a done check

#### Scenario: A failed task's notification is absorbed the same way
- **WHEN** a notification reporting a failed background task is followed in the same turn by a main-agent tool result and a main-agent model response, and Claude reports a result with no background work active
- **THEN** the server closes the agent's input after that result

#### Scenario: A foreground command finishes
- **WHEN** Claude reports a notification for a command it ran in the foreground, that command's tool result and a main-agent model response follow it, and Claude reports a result with no background work active
- **THEN** the server closes the agent's input after that result

#### Scenario: A subagent finishes inside the turn
- **WHEN** notifications for a foreground subagent and the commands it ran arrive during a turn, and the main agent's tool result for that subagent and a main-agent model response follow them
- **THEN** none of those notifications holds the execution open after the turn's result

#### Scenario: Only a subagent's tool result follows a notification
- **WHEN** a background task's notification is followed in the turn only by a subagent's tool result, and Claude then reports a result
- **THEN** the execution keeps the agent's input open for the follow-up turn

#### Scenario: A task ends during the turn's last model call
- **WHEN** a background task's notification arrives after the turn's last main-agent tool result and Claude then reports a result
- **THEN** the execution keeps the agent's input open for the follow-up turn that notification starts

#### Scenario: A turn ends right after a tool result
- **WHEN** a background task's notification is followed by a main-agent tool result but the turn ends with no further main-agent model response
- **THEN** the execution keeps the agent's input open for the follow-up turn

#### Scenario: Only an errored model response follows the tool result
- **WHEN** a background task's notification is followed by a main-agent tool result and then only by a main-agent model response that reports an error before Claude reports a result
- **THEN** the execution keeps the agent's input open for the follow-up turn

#### Scenario: A carried and an uncarried notification in one turn
- **WHEN** one notification is followed by a main-agent tool result and model response, and a second arrives during the turn's last model call
- **THEN** only the second holds the execution open, until its follow-up turn's result

#### Scenario: A task ends after the result
- **WHEN** a background task's notification arrives after a result, including while a done check or chat follow-up has been sent but its turn has not started
- **THEN** the notification still counts as a queued wake-up

#### Scenario: Sessions stops showing an absorbed follow-up
- **WHEN** a notification counted while a turn runs is absorbed by that turn
- **THEN** the background-wait state the server reports for the session no longer counts it as an expected follow-up turn
