## ADDED Requirements

### Requirement: An empty timeline offers Settings

While the selected server holds no recordings, the Recordings section of Home SHALL say there are none and how one is made, and SHALL offer exactly one action, **Open Settings › Recording**, which opens Settings at Recording. It SHALL NOT show the search, a count, when it last read the server, or a refresh control. A selector with more than one server to offer SHALL stay.

#### Scenario: Nothing recorded

- **WHEN** a user opens Recordings and the server holds no recordings
- **THEN** the section says there are none, shows no search, count, updated time or refresh, and its one action opens Settings at Recording

#### Scenario: Nothing recorded on one of two servers

- **WHEN** two servers are attached and the selected one holds no recordings
- **THEN** the server selector is still offered, with no updated time or refresh

#### Scenario: Deleting the last recording

- **WHEN** a user deletes the only recording
- **THEN** the empty message is shown at once, and Undo is still offered

#### Scenario: A later read fails

- **WHEN** the server's last answer held no recordings and a later read fails
- **THEN** the section says the recordings may be out of date and offers Try again, and still shows the empty message and its action

#### Scenario: The first recording

- **WHEN** a recording is made while the empty timeline is on screen and the timeline next reads the server
- **THEN** the recording is listed, with the search, the count, the updated time and refresh

### Requirement: The timeline is empty only once the server says so

The Recordings section SHALL treat the timeline as empty only when the server's last answer held no recordings at all. Until its first answer it SHALL say recordings are loading and state no count. A search that matches nothing SHALL keep the search on screen, and the search SHALL keep its focus while it is cleared.

#### Scenario: Before the first answer

- **WHEN** a user opens Recordings and the server has not answered yet
- **THEN** the section says recordings are loading, and does not say there are none or show a count

#### Scenario: The first read fails

- **WHEN** the server's first answer is a failure
- **THEN** the section says recordings could not be read and offers Try again, and does not say there are none

#### Scenario: A search that matches nothing

- **WHEN** a server holds recordings and a user's search matches none of them
- **THEN** the section says no recordings match, the search stays, and clearing it keeps focus in the search field

## MODIFIED Requirements

### Requirement: Timeline shows the server's current recordings

The recordings timeline SHALL read the server rather than a cached result when it opens, when a user refreshes it, when it returns to the screen, and periodically while it is on screen. While it holds recordings it SHALL show when it last read the server. A recording deleted from the timeline or from its replay SHALL no longer be listed, including while its deletion can still be undone.

#### Scenario: Refreshing
- **WHEN** a recording finishes elsewhere and the user selects refresh
- **THEN** the timeline lists it and shows that it was updated just now

#### Scenario: Deleting from a replay
- **WHEN** a user deletes a recording from its replay tab and returns to the timeline
- **THEN** the recording is not listed

#### Scenario: Deleting from the timeline
- **WHEN** a user deletes a recording from its timeline row
- **THEN** the row disappears without leaving the timeline

### Requirement: Recordings screens are built from shared parts in cards
The Recordings section of Home and the Recordings window SHALL be built from the shared parts. While there are recordings, the search SHALL be the first row of the card above them, and in Home's section each day SHALL have its name above a card holding one row for each recording. While there are none, Home's section SHALL show the shared empty state in a card. The player's own drawing SHALL be unchanged.

#### Scenario: A day of recordings
- **WHEN** a user opens Recordings with three recordings made today
- **THEN** a card named Today holds three rows, each with its colour mark, title, time, length and size

#### Scenario: No recordings
- **WHEN** a user opens Recordings in Home and there are none
- **THEN** the empty message and its action are in a card, with no search above them
