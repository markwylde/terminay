## ADDED Requirements

### Requirement: Triggers tab keeps up with streaming sessions

The Triggers tab SHALL read a bot's triggers, recent firings and upcoming firings together, as one read. Changes on the server SHALL re-read them at most about once a second, showing the latest state within about a second of the last change, and SHALL NOT start a read while one has been out for less than ten seconds. A trigger action, a save in the trigger editor, or a different bot SHALL read at once. An answer or error to an earlier read SHALL NOT replace a later one.

#### Scenario: A stream does not re-read on each update

- **WHEN** a bot's transcript grows ten times in 300 ms while the Triggers tab is open
- **THEN** the triggers, firings and upcoming firings are each read at most twice for that burst, once at its start and once after it, not once per update

#### Scenario: The latest state still shows

- **WHEN** a trigger fires in the middle of a burst of updates
- **THEN** the Triggers tab shows that firing within about a second of the burst's last update

#### Scenario: A slow read is not overlapped

- **WHEN** a triggers read takes three seconds to answer while a bot streams
- **THEN** no other read for server changes starts in that time, and once it answers the lists are read once more

#### Scenario: A read that never answers

- **WHEN** a read for server changes has not answered after ten seconds while a bot streams
- **THEN** the next update starts a fresh read, and the first read's answer, if it ever comes, is not shown

#### Scenario: An older answer never replaces a newer one

- **WHEN** the user chooses Run now while a slow read for an earlier update is still out, and the slow read answers last
- **THEN** the tab shows what the read after Run now returned, and the slow read's lists, or its error, are not shown

#### Scenario: An action answers at once

- **WHEN** the user enables a trigger while a bot streams
- **THEN** the tab reads the triggers as soon as the enable is answered, without waiting for the once-a-second read
