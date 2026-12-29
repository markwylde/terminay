## MODIFIED Requirements

### Requirement: Mentioned bots run after the host, one at a time

A message with mentions SHALL hand over in a fixed order: the host first, then each mentioned bot in the order recorded. The server SHALL store the hand-over in the same step that persists the message, before dispatching the host. The host's execution SHALL start as it does for any user message. Each mentioned bot's execution SHALL be dispatched only after the previous execution in the order has ended, or after it was released early with `mention_hand_over`. An execution has ended when it is completed, failed, stopped, timed out or interrupted. The host's turn also ends when the message's dispatch is recorded as failed, for any reason, including a refused admission, an unavailable agent, or a server stop between persisting the message and starting its execution. A retry of a failed dispatch SHALL NOT rewind a hand-over that has moved on. Each mentioned bot's execution SHALL run in that bot's own container, slots and queue, under its own sign-in, instructions and approval mode.

The host's live dispatch SHALL remain pending during startup reconciliation until it starts or fails. A mentioned bot SHALL keep waiting while the host's dispatch is pending.

The thread the hand-over answers in SHALL be the mentioned message's thread: the message itself when it is top-level, or its root when it is a reply.

Nothing SHALL put a deadline on a hand-over. A hand-over SHALL wait as long as the execution before it runs. That execution SHALL be watched by check-ins (see bot-check-ins), and only they, the user, or the execution itself release it early.

#### Scenario: Host then one bot

- **WHEN** a user posts "@Terminay how is your nightly job set up?" in Quackie's channel
- **THEN** Quackie's execution starts, and Terminay's execution is dispatched only once Quackie's has ended

#### Scenario: First mention after the container engine recovers

- **WHEN** the container engine is unavailable when the server starts, then recovers, and a message mentioning Terminay in Quackie's channel triggers startup reconciliation and starts Quackie's execution
- **THEN** the message goes from pending to started and Terminay waits for Quackie's execution to end

#### Scenario: Another mention arrives during startup reconciliation

- **WHEN** a message mentioning Terminay in Quackie's channel is accepted while the server is retrying startup reconciliation and Quackie's execution can start
- **THEN** the message goes from pending to started and Terminay waits for Quackie's execution to end

#### Scenario: The host is refused after the engine recovers

- **WHEN** a message mentioning Terminay in Quackie's channel triggers successful startup reconciliation after the container engine recovers, and Quackie's execution is refused because it cannot sign in
- **THEN** the message records Quackie's sign-in failure and Terminay is dispatched

#### Scenario: Host then two bots

- **WHEN** a user posts "@Rainy and @Terminay, compare your schedules" in Quackie's channel
- **THEN** Quackie runs first, then Rainy, then Terminay, each starting only after the previous execution ends

#### Scenario: Host fails

- **WHEN** Quackie's execution for a message that mentions Terminay fails
- **THEN** Terminay's execution is dispatched

#### Scenario: Host could not start

- **WHEN** a message mentioning Terminay is accepted but Quackie's execution cannot start
- **THEN** Quackie's start failure is shown as for any message, and Terminay's execution is dispatched

#### Scenario: Host queue full

- **WHEN** a user posts a message mentioning Terminay while Quackie's queue already holds 20 executions
- **THEN** the message's dispatch fails as busy, and Terminay's execution is dispatched

#### Scenario: Server stops before the host starts

- **WHEN** the server stops after persisting a message mentioning Terminay and before Quackie's execution is created
- **THEN** after the restart the message is shown as not sent, and Terminay's execution is dispatched once reconciliation completes

#### Scenario: A mentioned bot fails

- **WHEN** Rainy's execution fails in a hand-over of Quackie, Rainy and Terminay
- **THEN** Terminay's execution is dispatched

#### Scenario: Long host execution

- **WHEN** Quackie's execution for a message that mentions Terminay runs for two hours
- **THEN** Terminay's execution has not been dispatched, and Quackie's execution has received the check-ins due at its 15-minute marks
