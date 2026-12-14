## ADDED Requirements

### Requirement: Recording list pages through every recording

Listing recordings SHALL apply every filter, including the server whose recordings the client may see, before it takes a page, and SHALL report as its total the number of recordings that match. Pages SHALL be in one stable order, newest first, so reading them in turn reaches every match exactly once. A recording SHALL be found by its id wherever it sits in that order.

#### Scenario: Another server's recordings in the same library
- **WHEN** the recording root also holds recordings made by another server, newer than this server's
- **THEN** the list skips them before paging, so its first page holds this server's newest recordings and its total counts only them

#### Scenario: Finding one recording by id
- **WHEN** a client asks for a recording older than the newest 200 by its id
- **THEN** the list returns that recording alone, and asking for another server's recording by id returns none

#### Scenario: Searching the working folder
- **WHEN** a client searches for part of a recording's full working-folder path that is not in the folder's name
- **THEN** the recording does not match, so a search reveals nothing of the host's paths

#### Scenario: Paging in turn
- **WHEN** a client reads every page of 250 recordings, 200 at a time
- **THEN** it receives each recording once and every page reports a total of 250

### Requirement: Timeline pages through every recording

The timeline SHALL read one page of recordings at a time and SHALL offer Load more below its last recording while the server holds more than it shows. Searching SHALL ask the server, so a recording matches however far down the timeline it sits. Refreshing SHALL read again as many recordings as the timeline shows.

#### Scenario: More than one page of recordings
- **WHEN** a server holds 250 recordings and the timeline opens
- **THEN** it shows the newest 200, says there are 250, and offers Load more

#### Scenario: Loading more
- **WHEN** a user selects Load more
- **THEN** the next recordings are added below the ones on show, and Load more goes once every recording is shown

#### Scenario: Searching beyond the loaded page
- **WHEN** a user searches for a recording older than the newest 200
- **THEN** the timeline lists it

#### Scenario: Refreshing with more than one page shown
- **WHEN** a user has loaded 246 recordings and refreshes
- **THEN** all 246 stay listed

#### Scenario: Clearing a search
- **WHEN** a user clears a search that matched nothing
- **THEN** the timeline shows its newest page again, without first saying there are no recordings

#### Scenario: Replaying an old recording
- **WHEN** a user opens the replay of a recording older than the newest 200
- **THEN** the replay finds and plays it

#### Scenario: Deleting an old recording
- **WHEN** a user deletes a recording older than the newest 200 from its row
- **THEN** it leaves the timeline and the count is one lower, while its Undo is offered and after it

#### Scenario: Load more on a phone and in the Recordings window
- **WHEN** the timeline holds more than it shows on a phone or in the Recordings window
- **THEN** Load more is offered below the last recording there too, and any count shown is the server's total
