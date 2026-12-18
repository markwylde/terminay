## MODIFIED Requirements

### Requirement: Left column chrome band

The left column SHALL draw a band of project chrome above its content, the same height and colour as the panel tab strip and the sidebar's group tab bar, so the colour continues across all three columns. The band SHALL carry no title. It SHALL hold the left column's tab bar at its leading end. While the Tabs list is shown it SHALL hold, at its trailing end and in this order, the **Search tabs** control and the **Tabs actions** control; while another list is shown both SHALL be absent.

#### Scenario: Band without a title

- **WHEN** the left column renders
- **THEN** the band shows the project chrome colour, the tab icons, and no text

#### Scenario: Tabs actions

- **WHEN** the Tabs tab is selected and a user activates the Tabs actions control at the trailing end of the band
- **THEN** the Tabs actions menu opens

#### Scenario: Search tabs beside Tabs actions

- **WHEN** the Tabs tab is selected
- **THEN** the band's trailing end holds Search tabs and then Tabs actions

#### Scenario: Only the Tabs list

- **WHEN** agent integration is disabled and no Git tab is present, so the band has no tab bar
- **THEN** the band still holds Search tabs and then Tabs actions at its trailing end

#### Scenario: Actions control follows the Tabs tab

- **WHEN** the Agents tab is selected
- **THEN** the band shows neither Tabs actions nor Search tabs

## ADDED Requirements

### Requirement: Search tabs control

Search tabs SHALL be a bare search icon whose spoken name and tooltip are "Search tabs", drawn and sized like the Tabs actions control beside it. Activating it while the Tabs list's search field is closed SHALL open the field as the first row of the Tabs list, above the Folders tree, and move focus into it. Activating it while the field is open SHALL close the field and clear what was typed. It SHALL be shown pressed while the field is open.

#### Scenario: Opening the search

- **WHEN** a user activates Search tabs
- **THEN** a search field is the first row of the Tabs list, it has focus, and Search tabs is shown pressed

#### Scenario: Closing from the control

- **WHEN** the field holds `api` and the user activates Search tabs
- **THEN** the field closes, the tree shows every folder and tab again, and opening the field again shows it empty

### Requirement: Tabs list filter matching

While the search field holds text other than spaces, the Folders tree SHALL show only matches, ignoring case and leading and trailing spaces and matching anywhere in a name. A folder whose name or branch holds the text SHALL be shown with all of its tabs. Any other folder SHALL be shown with only the tabs whose title, as the tree shows it, holds the text, and SHALL be hidden when none does. Every kind of tab SHALL be matched. Folders and tabs SHALL keep their order.

#### Scenario: Filtering by a tab's title

- **WHEN** General holds terminals titled `api server` and `web`, a linked folder `feat/login` holds a terminal titled `api tests`, and the user types `API`
- **THEN** the tree shows General with only `api server` and `feat/login` with only `api tests`

#### Scenario: Filtering by a folder's name

- **WHEN** the user types part of a folder's name and none of the tab titles
- **THEN** that folder is shown with all of its tabs, and no other folder is shown

#### Scenario: General found by its branch

- **WHEN** the project root checkout is on `main` and the user types `main`
- **THEN** General is shown with all of its tabs

#### Scenario: An open file

- **WHEN** a folder holds an open file tab titled `README.md` and the user types `readme`
- **THEN** that tab is shown

#### Scenario: A title a program set

- **WHEN** a program has set its terminal's title to `vim notes.txt` and the user types `notes`
- **THEN** that terminal's row is shown

#### Scenario: Only spaces

- **WHEN** the field holds only spaces
- **THEN** the tree shows every folder and tab as it does with no filter

### Requirement: Filtered Folders tree presentation

While the Tabs list is filtered, the Folders tree of `project-folders` SHALL differ only so: each folder shown is drawn expanded with no collapse control; folders are not reorderable; no New terminal or New folder row is drawn. Stored collapse state SHALL NOT change. A folder's count pill SHALL count every tab it holds, and its header SHALL show the most urgent state of the tabs the filter hid. Folder menus and Tabs actions keep their items.

#### Scenario: A collapsed folder with a match

- **WHEN** a folder is collapsed and one of its tabs matches the text
- **THEN** that folder is shown expanded with the matching tab, and once the field is cleared it is collapsed again

#### Scenario: Nothing to add or reorder while filtering

- **WHEN** the field holds text
- **THEN** the tree shows no New terminal row, no New folder row and no collapse control, and folders cannot be reordered

#### Scenario: Count pill while filtered

- **WHEN** a folder holds three tabs and one of them matches
- **THEN** the folder shows one tab row and its count pill shows `3`

#### Scenario: A hidden tab that needs attention

- **WHEN** a folder holds an agent that is waiting and another tab, and only the other tab matches
- **THEN** the folder shows the other tab's row and its header shows the waiting state

### Requirement: Tabs list filter feedback

While the field holds text other than spaces, it SHALL say how many tabs are shown. When no folder is shown, the Tabs list SHALL show, in place of the tree, an empty state that says no tabs match the trimmed text and offers Clear search, which clears the field and keeps it open with focus.

#### Scenario: Match count

- **WHEN** the filter shows two tabs
- **THEN** the field says 2 matches

#### Scenario: No match

- **WHEN** the user types `zzz` and no folder name, branch or tab title holds it
- **THEN** no folder is shown, the list says no tabs match `zzz`, and it offers Clear search

### Requirement: Tabs list filter lifetime

Escape in a field holding text SHALL clear it and keep it open; Escape in an empty field SHALL close it and return focus to Search tabs. Each project SHALL keep its own filter, open or closed with its text, while the window is open: selecting a tab or folder, switching left column tabs, switching projects, or hiding and showing the left column SHALL NOT clear it. The filter SHALL NOT be stored or reach another window or device.

#### Scenario: Escape

- **WHEN** the field holds text and the user presses Escape
- **THEN** the field is cleared and stays open with focus
- **AND** pressing Escape again closes the field and focus returns to Search tabs

#### Scenario: Selecting a tab in another folder

- **WHEN** the tree is filtered and the user selects a shown tab in a folder that is not the selected one
- **THEN** that tab is focused, its folder becomes the selected folder, and the field stays open with its text and the same filtered tree

#### Scenario: Switching left column tabs

- **WHEN** the tree is filtered and the user selects Agents and then Tabs
- **THEN** the field is open with its text and the tree is filtered as before

### Requirement: Find shortcut in the left column

With focus anywhere in the left column, Command+F on macOS and Ctrl+F on other platforms SHALL select the Tabs tab if another tab is selected, open the Tabs list's search field if it is closed, and focus the field with its text selected, and the key SHALL reach nothing else. A row's rename field SHALL keep its keys, as `project-folders` defines, so the chord there does neither.

#### Scenario: Shortcut on a tree row

- **WHEN** focus is on a row of the Folders tree and the user presses the find shortcut
- **THEN** the Tabs list's search field opens with focus

#### Scenario: Shortcut from another left column tab

- **WHEN** the Agents tab is selected, focus is in the left column, and the user presses the find shortcut
- **THEN** the Tabs tab is selected and its search field opens with focus

#### Scenario: Shortcut with the field open

- **WHEN** the field holds `api`, focus is elsewhere in the left column, and the user presses the find shortcut
- **THEN** focus moves into the field with `api` selected

#### Scenario: Shortcut while renaming a row

- **WHEN** a terminal's row is being renamed and the user presses the find shortcut
- **THEN** the rename field keeps focus and the Tabs list's search field does not open

### Requirement: Find shortcut in a terminal

With focus in a terminal, Command+F on macOS and Ctrl+F on other platforms SHALL open that terminal's own search, and the Tabs list's search field SHALL NOT open or change.

#### Scenario: Shortcut in a terminal

- **WHEN** focus is in a terminal and the user presses the find shortcut
- **THEN** that terminal's search opens and the Tabs list's search field stays closed
