## ADDED Requirements

### Requirement: A firing's reason is bounded

A firing's recorded reason SHALL be at most 1 KiB of UTF-8. Whenever a firing is recorded, a longer reason, from any source, SHALL be cut to its first 1 KiB on a character boundary, without NUL characters. A reason left empty or blank SHALL be recorded as no reason.

#### Scenario: A triggered execution fails with a long reason

- **WHEN** a triggered execution fails before hand-over with a reason longer than 1 KiB, such as an adapter check that reports a long traceback
- **THEN** the execution is recorded as failed with its own reason, the firing is recorded as failed with the first 1 KiB of that reason, a failure follow-up starts as for any other lasting failure, and the bot is not blocked, so its next firing starts an execution

#### Scenario: The cut falls inside a character

- **WHEN** a firing's reason has a multi-byte character spanning the 1 KiB boundary
- **THEN** the recorded reason ends before that character and is valid UTF-8 of at most 1 KiB

### Requirement: Firing bookkeeping does not fail its execution

Updating a firing from its execution SHALL NOT change the execution's outcome or reason, its failure follow-up, or whether its bot is blocked. A firing that cannot be updated SHALL be logged and left as it was, and the bot's other firings SHALL still be updated.

#### Scenario: A firing update fails

- **WHEN** updating a firing from its execution's change fails
- **THEN** the failure is logged with the bot, the firing keeps its previous record, the execution keeps the state and reason it was given, and the bot's queue continues
