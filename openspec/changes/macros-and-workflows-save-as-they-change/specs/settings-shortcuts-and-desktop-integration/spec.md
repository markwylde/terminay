## ADDED Requirements

### Requirement: Leaving a server or closing Settings saves first

Choosing another place in Settings, or closing Settings shown inside a project window, SHALL first save macro and workflow edits that are waiting, to the server they were made on. If all are stored it SHALL go on without a question. Otherwise it SHALL ask whether to discard what could not be saved or keep editing.

#### Scenario: Leaving just after typing
- **WHEN** the user types in a macro and chooses another place before it has saved
- **THEN** the edit is stored on the server it was made on and the other place shows, without a question

#### Scenario: Leaving with an edit that cannot be saved
- **WHEN** a macro has no name and the user chooses another place
- **THEN** Settings asks whether to discard it or keep editing, and Keep editing stays on the macro's server

## MODIFIED Requirements

### Requirement: Auxiliary windows fit their display and close by shortcut

Terminay Desktop SHALL open each native auxiliary window (Settings, Remote Control, Recordings, Performance Log) no larger than the work area of the display that holds the project window it was opened from, centred in that work area, so its title bar and window controls are on screen. A display with room SHALL show the window at its preferred 1180×820 size. The close-terminal command, from its keyboard shortcut or the Terminal menu, SHALL close a focused auxiliary window. Closing Settings SHALL first save macro and workflow edits that are waiting to be saved, and SHALL ask before closing only when some could not be saved.

#### Scenario: Settings on a small display

- **WHEN** a user opens Settings from a project window on a display whose work area is smaller than 1180×820
- **THEN** the Settings window fits inside that work area and its close button is visible

#### Scenario: Settings from a full-screen window

- **WHEN** a user opens Settings from a full-screen project window on macOS and presses ⌘W
- **THEN** the Settings window closes

#### Scenario: Closing just after typing

- **WHEN** the user types in a macro and closes Settings before it has saved
- **THEN** the edit is stored and Settings closes without a question

#### Scenario: Close shortcut with unsaved macro edits

- **WHEN** Settings holds a macro that cannot be saved and the user presses the close-terminal shortcut
- **THEN** Terminay asks whether to discard the changes before closing Settings

### Requirement: Quitting resolves unsaved Settings edits before shutdown

Once the person has accepted a quit, Desktop SHALL close its native auxiliary windows before graceful shutdown begins, so a Settings window saves macro and workflow edits that are waiting, and asks whether to discard any that could not be saved, while the local server, its terminals, local dictation and the MCP endpoint are still running. A repeated quit while those windows are closing SHALL NOT start another pass or begin shutdown early.

#### Scenario: Waiting edits are saved by a quit
- **WHEN** Settings holds an edit that has not saved yet and the person quits
- **THEN** the edit is stored, no question about it is asked, and graceful shutdown begins after Settings closes

#### Scenario: Discarding edits quits
- **WHEN** Settings holds edits that could not be saved and the person quits and chooses Discard Changes
- **THEN** Settings closes before graceful shutdown begins and Terminay quits

#### Scenario: Nothing unsaved
- **WHEN** no auxiliary window holds unsaved edits and the person quits
- **THEN** the auxiliary windows close without a question and graceful shutdown begins

#### Scenario: Quitting again while Settings is asking
- **WHEN** Settings is asking about unsaved edits during a quit and the person quits again
- **THEN** Desktop asks no second question and begins no shutdown until the first is answered

### Requirement: Keep Editing cancels the quit

When the person chooses Keep Editing for Settings edits that could not be saved during a quit, Desktop SHALL cancel the quit entirely: no shutdown step runs, project windows and terminals stay open, the choice made in any running-terminals question is forgotten, and a Restart to update that started the quit is cancelled. A later quit SHALL ask again and complete.

#### Scenario: Keep editing cancels the quit
- **WHEN** Settings holds a macro edit that cannot be saved and the person quits Terminay and chooses Keep Editing
- **THEN** Terminay stays open with its project windows and Settings still showing the edits
- **AND** the local server and MCP endpoint keep running, so the edits save once they are put right

#### Scenario: Keep editing after choosing to end terminals
- **WHEN** a terminal is running, the person quits choosing Quit and End Terminals, and then chooses Keep Editing in Settings
- **THEN** every terminal keeps running and the next quit asks about running terminals again

#### Scenario: Keep editing during Restart to update
- **WHEN** Settings holds edits that could not be saved, the person chooses Restart to update, and then chooses Keep Editing
- **THEN** Terminay stays open on its current version and Restart to update remains available

#### Scenario: Quitting again after keeping edits
- **WHEN** the person chose Keep Editing on a quit and later quits again choosing Discard Changes
- **THEN** Terminay asks again, then shuts down gracefully and quits

### Requirement: A Settings collection's actions are in the page header
While a Settings collection's list is shown, its add action (Add server…, New macro, New workflow, Install extension…) SHALL be in the page header and SHALL open what it adds in place of the list. While an item is shown, its own controls SHALL be in the page header. Macros and Workflows SHALL show the save status there and SHALL NOT show Save or Discard.

#### Scenario: The add action
- **WHEN** the user opens Settings › Local › Macros
- **THEN** New macro is in the page header and not in the list

#### Scenario: An item's controls
- **WHEN** the user opens a macro
- **THEN** the page header says "Saved" and has no Save or Discard

#### Scenario: Installing an extension
- **WHEN** the user presses Install extension… in the page header of Extensions
- **THEN** the install page opens in place of the list, with a back link "Extensions"

### Requirement: A Settings collection's list keeps unsaved changes and errors in view
Macros and Workflows SHALL show in the page header, both on the list and inside an item, "Saving…" while a change is on its way, "Saved" once it is stored, "Not saved yet" while text that saves on leaving its field is typed, and "Not saved" when a change could not be saved. What could not be saved, and why, SHALL show under the page header at either level, as SHALL a load error.

#### Scenario: Unsaved changes made from the list
- **WHEN** the user clears a macro's name and goes back to the list
- **THEN** the page header says "Not saved", a banner says the macro needs a name, and the macro is marked in the list

#### Scenario: A change made from the list
- **WHEN** the user renames a category in the list
- **THEN** the change is stored and the page header says "Saved"
