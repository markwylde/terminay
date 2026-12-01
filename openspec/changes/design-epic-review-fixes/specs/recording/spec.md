## MODIFIED Requirements

### Requirement: Deleting a recording offers Undo
In the Recordings section of Home, on a wide window and on a phone alike, deleting a finished recording from its row or its replay SHALL ask nothing: it leaves the timeline and a toast there offers Undo for 10 seconds. On a phone the toast SHALL sit along the bottom edge of the Recordings page, on its 16px ruler. The server SHALL be told only when the toast goes. Undo SHALL put the recording back. A refused deletion SHALL put it back and say why. Where no timeline can show the toast, deleting SHALL ask through the shared confirmation.

#### Scenario: Deleting from a replay
- **WHEN** a user deletes a recording from its replay tab
- **THEN** nothing is asked, the replay closes, the timeline comes forward without the recording and a toast there offers Undo

#### Scenario: Undo
- **WHEN** the user presses Undo
- **THEN** the recording is listed again, and a fresh read of the server still lists it

#### Scenario: The toast goes
- **WHEN** the toast is closed or its time runs out
- **THEN** the cast and metadata files are deleted and a fresh read no longer lists the recording

#### Scenario: Deleting on a phone
- **WHEN** a user chooses Delete recording from a row's More control on a phone's Recordings page
- **THEN** nothing is asked, the row leaves the page and a toast along its bottom edge offers Undo

#### Scenario: Undo on a phone
- **WHEN** the user presses Undo on that toast on a phone
- **THEN** the recording is listed again under its day

#### Scenario: No timeline to show the toast
- **WHEN** a user deletes a recording from the Recordings window
- **THEN** the workspace asks before deleting and names the recording
