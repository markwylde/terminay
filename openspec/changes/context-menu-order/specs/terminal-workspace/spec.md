## ADDED Requirements

### Requirement: Terminal tab context menu
A terminal tab's context menu, opened from the tab or from that terminal's row in the Folders tree, SHALL end with a line and then **Close**, and Close SHALL be its only destructive item. **Move to project**, and **Move to folder** where it is offered, SHALL be marked as opening another menu.

#### Scenario: Close is last
- **WHEN** a user right-clicks a terminal tab
- **THEN** the menu's last item is Close, with a line above it

#### Scenario: From the left column
- **WHEN** a user right-clicks a terminal's row in the Folders tree
- **THEN** the same menu opens, with Close last and a line above it

#### Scenario: Moving to another project
- **WHEN** the menu is open and another project exists
- **THEN** Move to project carries the submenu mark, and choosing it opens the list of projects

#### Scenario: Moving to another folder
- **WHEN** the menu is open and the project has another folder
- **THEN** Move to folder carries the submenu mark, and choosing it opens the list of folders

#### Scenario: Nowhere to move to
- **WHEN** the menu is open and there is no other project
- **THEN** Move to project cannot be chosen, and still carries the submenu mark

### Requirement: Terminal context menu
The menu opened inside a terminal SHALL be the shared context menu, with an icon on every item, and so SHALL the menu a tapped link opens there. **Copy** and **Paste** SHALL show the shortcut that does the same thing in a terminal on the user's platform: ⌘C and ⌘V on macOS, Ctrl+Shift+C and Ctrl+Shift+V elsewhere.

#### Scenario: Linux or Windows
- **WHEN** a user presses Shift and right-clicks in a terminal on Linux or Windows
- **THEN** Copy shows an icon and Ctrl+Shift+C, and Paste shows an icon and Ctrl+Shift+V

#### Scenario: macOS
- **WHEN** a user opens the terminal's menu on macOS
- **THEN** Copy shows ⌘C and Paste shows ⌘V

#### Scenario: Nothing selected
- **WHEN** the menu opens with no text selected
- **THEN** Copy cannot be chosen, and still shows its icon and shortcut

#### Scenario: A link or a path
- **WHEN** the menu opens on a link, or with a file path selected, and so offers Copy link or Open in tab
- **THEN** that item has an icon too
