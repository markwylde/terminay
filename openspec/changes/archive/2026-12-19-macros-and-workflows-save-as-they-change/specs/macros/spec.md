## REMOVED Requirements

### Requirement: Window-level save

**Reason**: Macros save as they change, like every other setting, so there is no change set to save or discard.

**Migration**: None is needed: stored macros are unchanged. Deleting a macro asks first, in place of Discard.

## ADDED Requirements

### Requirement: Macros save as they change

Macros and their categories SHALL save on their own, with no Save or Discard. Choices, switches, and adding, duplicating, deleting, moving or reordering SHALL save at once. Text SHALL save one second after the last key or when its field is left, except a macro's script and an input's choices, which SHALL save only when left. The keyboard's save shortcut SHALL save at once. A save SHALL NOT replace text typed meanwhile.

#### Scenario: Editing a macro

- **WHEN** the user changes a macro's description and stops typing for a second
- **THEN** the macro is stored, the header says "Saved", and no Save or Discard is shown

#### Scenario: Editing a script

- **WHEN** the user types in a macro's script and has not left it
- **THEN** the header says "Not saved yet" and the stored macro is unchanged until the script is left, and is then stored

#### Scenario: Typing during a save

- **WHEN** the user types in a field while an earlier change is being saved
- **THEN** the typed text stays and is saved next

#### Scenario: The save shortcut

- **WHEN** the user presses the save shortcut while typing a script
- **THEN** the script is stored at once

#### Scenario: Deleting a macro

- **WHEN** the user deletes a macro and confirms
- **THEN** it is removed from the server and the list shows

### Requirement: A macro that cannot be saved keeps its edits

A macro with no name, or with a select input that is invalid, SHALL NOT be saved: it SHALL keep its edits, the reason SHALL be shown, and other macros SHALL still save. A save the server refuses or does not receive SHALL keep the edits, say why, and offer Try again.

#### Scenario: An invalid macro beside a valid one

- **WHEN** a macro has a select input with no options and the user edits another macro
- **THEN** the other macro is stored, the first keeps its edits, and the window states which input is invalid

#### Scenario: A macro without a name

- **WHEN** the user clears a macro's name
- **THEN** the stored name is unchanged and the window says the macro needs a name

#### Scenario: A failed save

- **WHEN** the server refuses a save
- **THEN** the edits remain, the window says why, and Try again sends them again

### Requirement: Macro edits made on two clients are merged

When the server's macros change elsewhere, macros edited and not yet saved here SHALL keep these edits, and every other macro SHALL take the server's state. A save refused because the macros changed SHALL be made again on the newer state without asking.

#### Scenario: Changed on another client

- **WHEN** another client changes one macro while the user has an unsaved change to a different one
- **THEN** both changes are stored

#### Scenario: Deleted on another client

- **WHEN** another client deletes a macro that is not being edited here
- **THEN** the macro leaves this client's list and is not stored again

## MODIFIED Requirements

### Requirement: Macros window library

The Macros window SHALL list the macros of the window's server grouped by category, in category order, followed by the macros that have no category. It SHALL offer a filter that matches a macro's name, description, category, and script text, and while a filter is active it SHALL show only the groups that hold a match. Each macro whose changes could not be saved SHALL be marked in the list. A category's actions and handle SHALL appear when its header is hovered or focused without changing the position or size of any row in the list.

#### Scenario: Filtering by script text

- **WHEN** the user types a word that appears only inside one macro's script
- **THEN** only that macro and its category are listed

#### Scenario: Hovering a category

- **WHEN** the pointer moves over a category header
- **THEN** its actions and handle are shown and every header and macro in the list stays where it was

#### Scenario: Unsaved marker

- **WHEN** the user leaves a macro whose changes could not be saved and opens the list
- **THEN** that macro is marked as not saved and its edits are retained
