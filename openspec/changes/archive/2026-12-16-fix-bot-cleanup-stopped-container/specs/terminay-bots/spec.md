## MODIFIED Requirements

### Requirement: Stopping a turn and closing an agent

**Stop** SHALL ask the agent to cancel the running turn. It SHALL then end the session's process group, so that no session-owned command the turn started keeps running: once the agent acknowledges the cancel, or after 10 seconds if it does not, first with a termination signal and then, 5 seconds later, with a kill signal. The turn SHALL be marked stopped, and the agent closed.

Stop SHALL revoke the execution capability, close the execution and retain its diagnostics. The next user message SHALL start a fresh execution.

An agent SHALL be closed whenever its session ends or is suspended, and whenever its bot stops. Closing SHALL first close the agent's input, then end its process group after 5 seconds. An agent SHALL count as closed only once its process group is confirmed gone.

Each session SHALL run under a root supervisor that leads its own kernel session for the whole session. The session's processes are every process in that kernel session, whatever its process group. Ending a session's process group, wherever this specification requires it, SHALL end all of the session's processes. When the session runs on a terminal, that terminal SHALL be the kernel session's controlling terminal, and the session's command SHALL lead its foreground process group, so terminal signals reach the command and never the supervisor. A command stopped by Ctrl+Z that has no shell to resume it SHALL be continued, so its terminal never hangs. The supervisor SHALL hold a root-only record of its process id, the leader's start time, and a random session nonce, and SHALL retire the record once no session process remains. A signal SHALL be sent to the session's processes only while the recorded leader is alive with a matching start time. Otherwise, it SHALL be sent only to processes that are in that kernel session and carry the session's nonce, so that a reused session number never reaches unrelated work. The session view SHALL say that a command that detached into a session of its own is not ended by Stop, but is ended by stopping the bot.

A turn SHALL have no maximum duration, except a remember execution's. The server SHALL run no timer that ends a turn other than the bound that Remembering rules sets for a remember execution, and SHALL launch each agent with its own background-work time limit turned off, so a session runs until its work ends, it fails, or it is stopped. A remember execution that reaches its bound SHALL be stopped as Stop requires, with the same process-group cleanup.

Each request to the container engine that ends a session's process group, or every process group in a bot container, SHALL be allowed 5 minutes to complete before the server treats that request as failed. The limit applies to each request, so closing an agent and its runtime relays can take longer in total.

An execution's cleanup has failed when ending its agent's process group is not confirmed. A failure to end one of its runtime relays SHALL be logged with its error but SHALL NOT count as a cleanup failure. After a cleanup failure, the server SHALL still revoke the execution's capability, release any shared shell or desktop ownership it held, and durably record the execution. Except at the blocking threshold below, a cleanup failure SHALL NOT change the outcome the turn already recorded: a turn whose agent answered stays completed, and a stopped, timed-out or failed turn keeps that outcome. The server SHALL durably append the cleanup failure to that execution's runner output and log it with its error to the server diagnostics, both redacted with the bot's secrets.

Cleanup failures SHALL be counted per bot in the order executions finish. A bot SHALL keep admitting executions until 3 consecutive finished executions of that bot have failed cleanup. An execution that finishes with confirmed cleanup SHALL reset that count while the bot is not blocked. On the third consecutive failure, the bot SHALL be blocked: that execution SHALL be marked failed with cause `engine` and a reason saying the bot is blocked after repeated cleanup failures, waiting work SHALL be cancelled, and new executions SHALL be refused. An execution that finishes after the bot is blocked SHALL NOT unblock it. The bot SHALL be unblocked when the server's startup reconciliation confirms it has ended every session process group in the bot's container, or when the retry below confirms every unconfirmed cleanup.

Before admitting a new execution for a blocked bot, the server SHALL retry ending the process group of each execution whose cleanup has been unconfirmed since the bot's last confirmed cleanup. It SHALL NOT end any other running execution. Before retrying, the server SHALL read the state of the bot's container. A container that is missing, or that this server manages for this bot and has stopped (not running, paused or restarting), has no session processes, so every retry SHALL count as confirmed without running anything in the container, and each such execution's runner output SHALL say the bot container was not running. A container with the bot container's name that this server does not manage for this bot SHALL NOT confirm a retry, and nothing SHALL be run in it. A running container that this server manages for this bot under another name SHALL NOT let a retry count as confirmed. A container state that cannot be read, or that is neither running nor stopped, SHALL count as a failed retry. When every retry is confirmed, the bot SHALL be unblocked and the new execution admitted, without a server restart, and each retried execution's runner output SHALL record the confirmation. While a retry fails, the new execution SHALL be refused, and a user message SHALL be refused with a reason naming the unconfirmed cleanup and the container engine, not sign-in. Enabling a blocked bot or saving its profile SHALL NOT fail; the bot stays blocked until a retry or reconciliation confirms cleanup.

Any other failure while finishing an execution SHALL block the bot at once, with the same recovery.

Desktop-owned graphical applications SHALL remain outside execution process groups and SHALL survive execution closure and Stop. Stopping the bot container SHALL end them. The session view SHALL explain this lifetime distinction.

#### Scenario: Agent honours cancel, but its command keeps running

- **WHEN** a user chooses Stop while the agent runs `sleep 300`, and the agent acknowledges the cancel at once
- **THEN** the session's process group is ended, `sleep 300` no longer runs, the turn is marked stopped, and the user's next message starts a fresh execution

#### Scenario: Agent ignores cancel

- **WHEN** a user chooses Stop and the agent is still running after 10 seconds
- **THEN** the session's process group is ended, no process from that group remains, and the turn is marked stopped

#### Scenario: Agent crashes

- **WHEN** the agent process exits during a turn
- **THEN** the session is marked failed, the reason and runner output are kept, and the bot's card shows the failure

#### Scenario: Slow engine finishes cleanup within the deadline

- **WHEN** a turn completes and the container engine takes 45 seconds to run the request that ends its process group
- **THEN** the cleanup succeeds, the turn stays completed, and the bot's next trigger firing runs

#### Scenario: One cleanup failure after a completed turn

- **WHEN** a trigger turn's agent answers and ending its agent's process group then fails
- **THEN** the turn stays completed, its capability is revoked, its shared-work ownership is released, its stored runner output records the redacted cleanup failure, the failure is logged, and the trigger's next firing starts a new execution

#### Scenario: Cleanup failure keeps a stopped or timed-out outcome

- **WHEN** a turn is recorded as stopped or timed out and ending its agent's process group then fails
- **THEN** the turn stays stopped or timed out, and the cleanup failure is counted and recorded

#### Scenario: A failed turn's cleanup failure counts toward the limit

- **WHEN** a bot has no unconfirmed cleanup, a turn's agent exits with an error mid-turn, ending its agent's process group then fails once, and another message waits behind that turn
- **THEN** the turn stays failed with the reason its agent's failure produced, its capability is revoked, its stored runner output records the redacted cleanup failure, the failure is logged, the bot is not blocked, and the waiting message runs

#### Scenario: Failed turns reach the cleanup-failure limit

- **WHEN** three consecutive turns of one bot fail mid-turn and ending each agent's process group fails
- **THEN** the first two turns stay failed with their own reasons and the bot keeps admitting work, the third is marked failed with cause `engine` and a reason saying the bot is blocked after repeated cleanup failures, and the next message retries the three unconfirmed cleanups, records the confirmation in each turn's runner output, and runs

#### Scenario: Relay cleanup failure

- **WHEN** a turn completes, its agent's process group is confirmed ended, and ending one of its runtime relays fails
- **THEN** the relay failure is logged, the turn stays completed, and the consecutive cleanup-failure count resets

#### Scenario: Successful cleanup resets the count

- **WHEN** two consecutive executions fail cleanup and the next execution to finish has confirmed cleanup
- **THEN** the bot is not blocked, and two further cleanup failures still do not block it

#### Scenario: Concurrent executions finish out of order

- **WHEN** executions A, B and C of one bot start in that order, B and C fail cleanup, and A then finishes with confirmed cleanup
- **THEN** the count is reset when A finishes, and the bot is not blocked

#### Scenario: Third consecutive cleanup failure blocks the bot

- **WHEN** three consecutive finished executions of a bot fail cleanup
- **THEN** the third execution is marked failed with cause `engine` and a reason saying the bot is blocked after repeated cleanup failures, no failure investigation is started for it, its waiting work is cancelled, and new messages and trigger firings are refused while the retried cleanup still fails

#### Scenario: A success after blocking does not unblock

- **WHEN** a bot is blocked by its third consecutive cleanup failure and another execution that was already running then finishes with confirmed cleanup
- **THEN** the bot stays blocked

#### Scenario: Reconciliation unblocks only after confirmed cleanup

- **WHEN** the server starts with a blocked bot and ending every session process group in its container fails
- **THEN** the bot stays blocked, and when a later reconciliation confirms those groups are gone, the bot admits new executions

#### Scenario: Blocked bot recovers on the next message

- **WHEN** a bot is blocked by three consecutive cleanup failures, the engine has recovered, and the user sends it a message
- **THEN** the server ends each of those three executions' process groups again, records the confirmation in their runner output, unblocks the bot, and runs the message without a server restart

#### Scenario: Retried cleanup still fails

- **WHEN** a blocked bot is sent a message and ending an unconfirmed execution's process group fails again
- **THEN** the message is refused with a reason naming the unconfirmed cleanup and the container engine, not sign-in, and the next message retries the cleanup again

#### Scenario: Re-enabling a blocked bot

- **WHEN** a user disables and re-enables a blocked bot
- **THEN** neither action fails, and the bot's next execution retries the unconfirmed cleanup before it runs

#### Scenario: Turn runs for hours

- **WHEN** a turn is still working after several hours
- **THEN** the server does not time it out and the session stays running

#### Scenario: Background monitor outlasts ten minutes

- **WHEN** a Claude Code bot ends its turn with a background monitor that finishes 40 minutes later
- **THEN** the agent is still running when the monitor finishes, and the monitor wakes it

#### Scenario: Stop preserves the desktop application

- **WHEN** a user stops an execution with a desktop-owned Gridcraft workbook and a session-owned `sleep 300` command
- **THEN** the command ends, Gridcraft stays open with its workbook, and the session view explains that stopping the bot container ends desktop apps

#### Scenario: A remember execution is the one bounded turn

- **WHEN** a remember execution has run for 2 minutes while a chat execution of the same bot has run for 3 hours
- **THEN** the remember execution is stopped with its process group ended and confirmed, and the chat execution keeps running

#### Scenario: A job in its own process group is still ended

- **WHEN** a session's command starts a job in a process group of its own, and the session's process group is then ended
- **THEN** that job no longer runs and the session's record is retired

#### Scenario: Ctrl+C on a terminal session without job control

- **WHEN** a session runs a plain command on a terminal, such as a device sign-in, and the user presses Ctrl+C
- **THEN** the command ends, the supervisor completes its cleanup, and the session's record is retired

#### Scenario: Ctrl+Z in a terminal session without a shell

- **WHEN** a session runs a plain command on a terminal, such as a device sign-in, and the user presses Ctrl+Z
- **THEN** the command keeps running and the terminal stays usable

#### Scenario: Blocked bot recovers after its container stopped

- **WHEN** a blocked bot's container has stopped or been removed since its cleanup failed, the engine is reachable, and the user sends it a message
- **THEN** nothing is run in the container to confirm cleanup, each unconfirmed cleanup is recorded as confirmed in that execution's runner output, saying the bot container was not running, the bot is unblocked, and the message is admitted and runs without a server restart

#### Scenario: Container state cannot be read

- **WHEN** a blocked bot is sent a message and the engine cannot report the state of the bot's container
- **THEN** the message is refused with the unconfirmed-cleanup reason, and the bot stays blocked

#### Scenario: Bot container renamed while running

- **WHEN** a blocked bot is sent a message, no container has its bot container's name, and its running container managed by this server has been renamed
- **THEN** no cleanup is confirmed, the message is refused with the unconfirmed-cleanup reason, and the bot stays blocked

#### Scenario: Paused bot container

- **WHEN** a blocked bot is sent a message and its container is paused, restarting or being removed
- **THEN** nothing is run in the container, no cleanup is confirmed, the message is refused with the unconfirmed-cleanup reason, and the bot stays blocked

#### Scenario: A same-named container this server does not manage

- **WHEN** a blocked bot is sent a message and the container with its bot container's name, running or stopped, is not managed by this server for this bot
- **THEN** nothing is run in that container, no cleanup is confirmed, the message is refused with the unconfirmed-cleanup reason, and the bot stays blocked
