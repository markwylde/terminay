## MODIFIED Requirements

### Requirement: Needing a human is reported once per block

A `needs-human` report for a trigger that has no blocker SHALL record one, with the reason, the action, the reporting execution, the time and a pending notice. It SHALL then post one bot message, with an idempotency key derived from the blocker, and mark the notice posted. That message SHALL be a reply in the thread the trigger names, or top-level when it names none or that thread no longer exists. After a restart, a pending notice SHALL be posted with the same key, so exactly one message appears. Reports for the same bot SHALL be applied one at a time. A report for a trigger that already has a blocker SHALL update its reason and action without posting. A report without a trigger SHALL post once per execution and record no blocker; that post SHALL be a reply in the thread of the request it concerns (the execution's own `replyThreadId`, or for a check-in or failure execution the one request thread of the work it looks into), falling back to top-level when there is none or that thread no longer exists. `fixed` SHALL clear the trigger's blocker.

#### Scenario: Keep-running trigger asks again

- **WHEN** a trigger set to Keep running has a blocker and its next execution also reports `needs-human`
- **THEN** no second message is posted and the trigger still shows Needs you

#### Scenario: Crash before the post

- **WHEN** the server stops after recording a blocker and before posting its message, and then restarts
- **THEN** exactly one message for that blocker is posted

#### Scenario: Two executions report together

- **WHEN** two executions of one trigger report `needs-human` at the same moment
- **THEN** one blocker is recorded and one message is posted

#### Scenario: Bot fixes it after the user replies

- **WHEN** the user sends the missing password in chat and the chat execution reports `fixed`, naming that trigger with its current revision
- **THEN** the trigger's blocker clears and, if it was paused, it fires again at its next due time

#### Scenario: Chat execution needs a human

- **WHEN** a chat execution started by top-level message M reports `needs-human` without naming a trigger
- **THEN** one bot message with the reason and action is posted in M's thread and no trigger changes

#### Scenario: Check-in needs a human

- **WHEN** a check-in for an execution started by top-level message M reports `needs-human` without naming a trigger
- **THEN** the bot message is posted in M's thread

#### Scenario: Request thread deleted before the post

- **WHEN** the request message is deleted while a `needs-human` post for its thread is being made
- **THEN** the message is posted top-level instead and the report succeeds

#### Scenario: Blocked trigger with a thread

- **WHEN** a run of a trigger that names thread M reports `needs-human`
- **THEN** the message is posted in M's thread

#### Scenario: Thread deleted before a pending post

- **WHEN** the server stops after recording a blocker for a trigger that names thread M, M is deleted, and the server restarts
- **THEN** exactly one message for that blocker is posted, top-level

#### Scenario: Blocked trigger whose thread is gone

- **WHEN** a run of a trigger that names thread M reports `needs-human` after M was deleted
- **THEN** the message is posted top-level
