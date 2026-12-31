## MODIFIED Requirements

### Requirement: Remembered command outcomes are bounded in size

Remembered command outcomes SHALL be bounded in number and total bytes.
They SHALL NOT each retain a workspace snapshot. The oldest outcome SHALL
be evicted first.

Both bounds SHALL apply independently to macro and settings repository
successes and revision conflicts, including their command IDs. A retry with
a retained outcome SHALL return the original reply without reapplying the
mutation. When replay is unavailable, the repository SHALL evaluate the
command against the current revision.

#### Scenario: Many commands on a large workspace

- **WHEN** more commands commit than the byte bound has room for
- **THEN** the oldest outcomes are dropped and the retained total stays within
  the bound

#### Scenario: Duplicate within the bound

- **WHEN** a client resends a command id whose outcome is still remembered
- **THEN** the recorded outcome is returned and the mutation is not applied
  again

#### Scenario: Repeated macro or settings edits

- **WHEN** direct edits exceed a repository's byte or entry budget
- **THEN** it evicts the oldest successes or conflicts first and returns the
  exact original outcome for a retained retry

#### Scenario: Direct command outcome exceeds the repository budget

- **WHEN** the outcome and ID of a direct command cannot fit in the repository's
  byte budget
- **THEN** the original caller receives the outcome, older retained outcomes
  remain available, and a later retry is evaluated against the current revision
