## ADDED Requirements

### Requirement: Memories keeps up with streaming sessions

The Memories tab SHALL load and stay current while any bot on the server streams, this bot included. Changes on the server SHALL re-read the memories at most about once a second, showing the latest state within about a second of the last change, and SHALL NOT start a read while one has been out for less than ten seconds. A search, a pin, a create, save or delete, or a different bot SHALL read at once. An answer or error to an earlier read SHALL NOT replace a later one.

#### Scenario: Memories loads while a bot streams

- **WHEN** the user opens the Memories tab while a bot's transcript grows twenty-five times a second
- **THEN** the memories are listed within about a second, not only once the stream ends

#### Scenario: A stream does not re-read on each update

- **WHEN** the Memories tab is open for two seconds while a bot streams
- **THEN** the tab reads the memories no more than about once a second

#### Scenario: The latest state still shows

- **WHEN** the bot writes a memory in the middle of a burst of updates
- **THEN** the Memories tab lists it within about a second of the burst's last update

#### Scenario: A slow read is not overlapped

- **WHEN** a memories read takes three seconds to answer while a bot streams
- **THEN** no other read for server changes starts in that time, and once it answers the memories are read once more

#### Scenario: A read that never answers

- **WHEN** a read for server changes has not answered after ten seconds while a bot streams
- **THEN** the next update starts a fresh read, and the first read's answer, if it ever comes, is not shown

#### Scenario: A search answers at once

- **WHEN** the user types a search while a bot streams
- **THEN** the memories are read for the new search as soon as typing settles, and an answer or error for the old search does not replace it

#### Scenario: A new memory shows at once

- **WHEN** the user creates a memory while a bot streams
- **THEN** the list is read as soon as the memory is written, and the new memory stays open
