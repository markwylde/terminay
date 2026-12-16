## MODIFIED Requirements

### Requirement: A bot is woken by its own failures

When **Investigate failures** is on for a bot, the server SHALL start a failure execution for that bot after any of these failures, except where the requirements below exclude it:

- one of the bot's executions, other than a check-in or a remember execution, ends as failed or timed out;
- one of the bot's trigger firings is recorded as failed;
- a failure episode starts for one of the bot's trigger condition checks.

The exclusions are temporary startup failures, failures with a cause that stops any execution, failures of failure executions, failures of remember executions, and failures inside an open execution episode of the same trigger. A failure execution SHALL have the *failure* origin and SHALL be started only by the server, never by another execution, by the user or by a trigger.

#### Scenario: Trigger condition starts failing

- **WHEN** a command trigger's last check was healthy and its next check exits with an error
- **THEN** a failure execution starts that names the trigger and the check's error

#### Scenario: Trigger run fails

- **WHEN** an execution started by a trigger ends as failed after hand-over, and the trigger has no open execution episode
- **THEN** exactly one failure execution starts that names the failed execution and its trigger

#### Scenario: Investigate failures is off

- **WHEN** a bot with Investigate failures off has an execution fail
- **THEN** the failure is recorded in Sessions as before and no failure execution starts

#### Scenario: Check-in fails

- **WHEN** a check-in execution ends as failed
- **THEN** it appears in Sessions as failed and no failure execution starts for it

#### Scenario: Remember execution fails

- **WHEN** a remember execution ends as failed or timed out
- **THEN** it appears in Sessions under the Remember origin filter as failed, no failure execution starts for it, and no later briefing lists it among recent failures
