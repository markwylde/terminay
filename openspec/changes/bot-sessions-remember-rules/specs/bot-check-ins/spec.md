## MODIFIED Requirements

### Requirement: A running session gets a check-in every 15 minutes

For every 15 minutes an execution other than a remember execution has run since it was handed its task, the server SHALL start one check-in execution of the same bot, with the *check-in* origin naming the watched execution and its running time. The server SHALL schedule each mark with one timer set for that moment and SHALL NOT poll. A check-in SHALL be started only by the server.

#### Scenario: First mark

- **WHEN** an execution has been running for 15 minutes
- **THEN** one check-in execution of the same bot starts for it

#### Scenario: Later marks

- **WHEN** the same execution is still running at 30 and 45 minutes and no earlier check-in is active
- **THEN** one check-in starts at each mark, stating 30 and then 45 minutes

#### Scenario: Time waiting in the queue

- **WHEN** an execution waits 20 minutes in the queue and is then handed its task
- **THEN** its first check-in is due 15 minutes after hand-over

#### Scenario: Remember executions are not watched

- **WHEN** a remember execution is running
- **THEN** no check-in timer is armed for it, and none starts for it
