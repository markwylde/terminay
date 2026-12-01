## ADDED Requirements

### Requirement: A failed refresh keeps the recordings on show
When reading the recordings fails after they were read before, the timeline SHALL keep showing the recordings it has. A notice SHALL say the recordings may be out of date, when they were last loaded and why, and SHALL offer Try again. The notice SHALL stay while reads keep failing and SHALL go when a read works.

#### Scenario: The timeline cannot be refreshed
- **WHEN** recordings are listed and a later read fails
- **THEN** they stay listed under "These recordings may be out of date", with the time they were last loaded and Try again

#### Scenario: The next read fails too
- **WHEN** the timeline reads itself again and fails again
- **THEN** the notice stays in place and the recordings stay listed

#### Scenario: A read works
- **WHEN** a read succeeds
- **THEN** the notice goes and the timeline shows what was read

### Requirement: Deleting a recording offers Undo
In the Recordings section of Home, where the timeline is a page, deleting a finished recording from its row or its replay SHALL ask nothing: it leaves the timeline and a toast there offers Undo for 10 seconds. The server SHALL be told only when the toast goes. Undo SHALL put the recording back. A refused deletion SHALL put it back and say why. Where no timeline can show the toast, deleting SHALL ask through the shared confirmation.

#### Scenario: Deleting from a replay
- **WHEN** a user deletes a recording from its replay tab while the timeline is open
- **THEN** nothing is asked, the replay closes, the timeline no longer lists the recording and a toast offers Undo

#### Scenario: Undo
- **WHEN** the user presses Undo
- **THEN** the recording is listed again, and a fresh read of the server still lists it

#### Scenario: The toast goes
- **WHEN** the toast is closed or its time runs out
- **THEN** the cast and metadata files are deleted and a fresh read no longer lists the recording

#### Scenario: No timeline to show the toast
- **WHEN** a user deletes a recording from the Recordings window or from a phone's Recordings page
- **THEN** the workspace asks before deleting and names the recording

## MODIFIED Requirements

### Requirement: Timeline listing and actions

The timeline SHALL list recordings newest first and SHALL support search by title, project, cwd, and date; date and project grouping; recording-state and input-present filters; duration, exit status, and file-size display; replay; reveal on the server host where the client has that capability; and deletion of the cast and metadata files, which offers Undo or asks first.

#### Scenario: Searching recordings
- **WHEN** a user searches or filters the timeline
- **THEN** results match by title, project, cwd, date, recording state, and input presence, ordered newest first

#### Scenario: Reveal capability absent
- **WHEN** a client lacks the reveal capability for the server host
- **THEN** reveal is not offered

#### Scenario: Deleting a recording
- **WHEN** a user deletes a recording and does not undo it
- **THEN** its cast and metadata files are deleted

### Requirement: Timeline shows the server's current recordings

The recordings timeline SHALL read the server rather than a cached result when it opens, when a user refreshes it, when it returns to the screen, and periodically while it is on screen. It SHALL show when it last read the server. A recording deleted from the timeline or from its replay SHALL no longer be listed, including while its deletion can still be undone.

#### Scenario: Refreshing
- **WHEN** a recording finishes elsewhere and the user selects refresh
- **THEN** the timeline lists it and shows that it was updated just now

#### Scenario: Deleting from a replay
- **WHEN** a user deletes a recording from its replay tab and returns to the timeline
- **THEN** the recording is not listed

#### Scenario: Deleting from the timeline
- **WHEN** a user deletes a recording from its timeline row
- **THEN** the row disappears without leaving the timeline
