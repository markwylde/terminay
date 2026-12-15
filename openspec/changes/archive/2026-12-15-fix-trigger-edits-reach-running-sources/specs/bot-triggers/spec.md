## ADDED Requirements

### Requirement: Edits apply to a running source's next event

Saving an enabled SSE or file-watch trigger without changing its source SHALL NOT restart that source: an SSE stream SHALL keep its connection and cursor, and a file watch its baseline. The next event that source reports SHALL be recorded with the trigger's saved name, prompt and gate. A firing recorded before the save SHALL keep the name, prompt and gate it was recorded with.

#### Scenario: Prompt and name edited on a running SSE trigger

- **WHEN** an enabled SSE trigger named "Old name" with the prompt "OLD" is saved as "New name" with the prompt "NEW" and the same URL, and its stream then delivers a new event
- **THEN** the stream is not reconnected, the firing is recorded under "New name", and its session starts with "NEW"

#### Scenario: Gate added to a running file-watch trigger

- **WHEN** a gate is added to an enabled file-watch trigger without changing its path, and a watched file then changes
- **THEN** the gate runs for that change, and a gate that prints text skips the firing

#### Scenario: Gate replaced on a running trigger

- **WHEN** an enabled SSE or file-watch trigger's gate "/old.sh" is replaced by "/new.sh" without changing its source, and the source then reports an event
- **THEN** "/new.sh" runs for that event and "/old.sh" does not

#### Scenario: Gate removed from a running trigger

- **WHEN** the gate is removed from an enabled SSE or file-watch trigger without changing its source, and the source then reports an event
- **THEN** no gate runs and the session starts with the saved prompt

#### Scenario: Source position survives the edit

- **WHEN** an SSE trigger's stream has delivered event "e1" and the trigger is saved with a new prompt and the same URL, and the stream then delivers "e1" again
- **THEN** "e1" is not fired a second time

#### Scenario: A firing recorded before the edit keeps its definition

- **WHEN** a running trigger records a firing and is then saved with a new name, prompt and gate before the source reports another event
- **THEN** the earlier firing keeps its original name, and only later events use the saved definition

#### Scenario: A condition failure after a rename

- **WHEN** a running SSE or file-watch trigger is renamed without changing its source, and its source then fails
- **THEN** the condition failure follow-up names the trigger by its new name
