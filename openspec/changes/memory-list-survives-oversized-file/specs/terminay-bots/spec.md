## ADDED Requirements

### Requirement: One memory never hides the others

Listing a bot's memories SHALL read only the head of each ordinary memory for its title, and when the user searches, at most its first 1 MiB to match the search. A memory of any size SHALL be listed, titled from that head. A memory that cannot be read SHALL be listed under its file name, matched against that name alone, and the failure logged. An index that cannot be read SHALL be left out of the listing and the failure logged. No one memory SHALL stop the Memories tab listing the others.

#### Scenario: A memory over 1 MiB in the Memories tab

- **WHEN** a bot's agent writes a 1.2 MiB `memories/log.md` headed `# Build log` beside other memories and the user opens the Memories tab
- **THEN** the tab lists Build log and every other memory

#### Scenario: Searching beside a memory over 1 MiB

- **WHEN** a bot holds a 1.2 MiB memory and the user searches for text that appears in its first 1 MiB, and then for text in another memory
- **THEN** the first search lists the large memory and the second lists the other memory

#### Scenario: A memory that cannot be read

- **WHEN** one memory file cannot be read and the user opens the Memories tab
- **THEN** that memory is listed under its file name, the other memories are listed under their titles, and the failure is logged

#### Scenario: An index that cannot be read

- **WHEN** the bot's `MEMORY.md` cannot be read and the user opens the Memories tab
- **THEN** the ordinary memories are listed and the failure is logged

### Requirement: One memory never stops an execution

Building a session's context block SHALL read only the bot's pinned memories, each no further than the pinned-memory budget left for it, and SHALL NOT read any other memory. A pinned memory larger than 1 MiB SHALL reach the context block cut to the budget. A pinned memory that no longer exists SHALL be left out. A pinned memory that cannot be read SHALL be left out and the failure logged. In each case the execution SHALL still start.

#### Scenario: An unpinned memory over 1 MiB and a pinned memory

- **WHEN** a bot with a pinned memory also holds an unpinned 1.2 MiB memory and the user sends it a chat message
- **THEN** the execution starts, its context block holds the pinned memory, and the unpinned memory is not read

#### Scenario: A pinned memory over 1 MiB

- **WHEN** a bot's pinned memory has grown past 1 MiB and an execution starts
- **THEN** the context block holds that memory's beginning, cut so the pinned memories stay within 16 KiB, and the execution starts

#### Scenario: A pinned memory that is gone

- **WHEN** a bot's pinned memory file has been deleted from its memories directory and an execution starts
- **THEN** the context block holds the other pinned memories and the execution starts

#### Scenario: A pinned memory that cannot be read

- **WHEN** one of a bot's pinned memories cannot be read and an execution starts
- **THEN** the context block holds the other pinned memories, the failure is logged, and the execution starts
