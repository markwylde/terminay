## MODIFIED Requirements

### Requirement: Sessions survive a server restart as records

When the server shuts down in an orderly way, it SHALL end each running execution, confirm its process cleanup as for any other closed agent, and mark it **interrupted**, with the reason that the server stopped while it was running. It SHALL NOT mark that execution stopped, completed or failed, except that an execution whose user Stop, failure or completion was already being recorded keeps that outcome, and a cleanup failure that blocks the bot is recorded as the blocking rules require. Executions still waiting in a bot's queue SHALL be recorded as stopped, with the reason that the server restarted.

When the server starts, it SHALL:

- end every session process group left in each running bot container;
- mark every session that was running, suspended, or waiting on the user as **interrupted**, with the reason that the server stopped while it was running;
- cancel its pending permission requests;
- mark its queued messages as not sent;
- record pending trigger firings as skipped, with the reason that the server restarted.

Interrupted executions SHALL remain available as diagnostics. They SHALL NOT be resumed automatically or offer conversation continuation.

#### Scenario: Server crashes mid-turn

- **WHEN** the server stops during a bot's turn and starts again
- **THEN** no process remains in that session's process group, the session is shown as interrupted with the reason that the server stopped while it was running, and its transcript up to its last committed update is kept

#### Scenario: Server shuts down in an orderly way mid-turn

- **WHEN** the server shuts down in an orderly way while a bot's execution is running
- **THEN** the execution is recorded as interrupted with the reason that the server stopped while it was running, and its process group is ended

#### Scenario: Server shuts down while an execution waits on the user

- **WHEN** the server shuts down in an orderly way while an execution waits on a permission decision
- **THEN** the execution is recorded as interrupted and the permission request is cancelled

#### Scenario: Server shuts down before an execution hands over its task

- **WHEN** the server shuts down in an orderly way while an execution is starting or waiting to retry its start
- **THEN** the execution is recorded as interrupted and is not retried

#### Scenario: Startup work settles after shutdown began

- **WHEN** the server shuts down in an orderly way while an execution's container is being prepared, and that preparation then succeeds or fails
- **THEN** the execution stays interrupted, is not handed its task, and is not recorded as failed

#### Scenario: Cleanup is unconfirmed at shutdown

- **WHEN** an orderly shutdown cannot confirm that an execution's process group ended, and that failure does not block the bot
- **THEN** the execution is recorded as interrupted and the cleanup failure is kept in its runner output

#### Scenario: Cleanup failure blocks the bot at shutdown

- **WHEN** an unconfirmed cleanup during an orderly shutdown is the bot's third consecutive cleanup failure
- **THEN** that execution is recorded as failed with cause `engine`, as for any blocking cleanup failure

#### Scenario: Server shuts down with work queued

- **WHEN** the server shuts down in an orderly way while a trigger execution waits in the bot's queue
- **THEN** that execution is recorded as stopped and its firing as skipped, with the reason that the server restarted

#### Scenario: User stops an execution just before shutdown

- **WHEN** the user stops an execution and the server shuts down while that stop is still finishing
- **THEN** the execution is recorded as stopped

#### Scenario: User stops a bot's execution while the server runs

- **WHEN** the user stops one execution, or stops or disables the bot, and the server keeps running
- **THEN** the execution is recorded as stopped
