## MODIFIED Requirements

### Requirement: Terminal close protection

Closing an idle terminal SHALL proceed immediately. Closing a terminal SHALL evaluate foreground-process state only for that terminal's exact session; activity, output, agent work, or process observation in another terminal SHALL NOT delay it. Closing a terminal whose PTY has a non-shell foreground process SHALL ask whether to **Close terminal** or **Keep running** before terminating it. A silent interactive process SHALL remain busy even when it has helper children, and a unique running command SHALL NOT be required. Close protection SHALL obtain a bounded fresh observation for that session. If the sample cannot complete, Terminay SHALL still close immediately unless a committed or partial sample already identified a non-shell foreground process; missing observation SHALL NOT be treated as a running process.

#### Scenario: Idle terminal
- **WHEN** a terminal at its shell prompt is closed
- **THEN** it closes immediately

#### Scenario: Busy terminal
- **WHEN** a terminal with a non-shell foreground process is closed
- **THEN** Terminay asks whether to Close terminal or Keep running before terminating it

#### Scenario: Silent interactive process with helper children
- **WHEN** a silent interactive foreground process has helper children
- **THEN** it still counts as busy and triggers the warning

#### Scenario: Observation sample cannot complete
- **WHEN** the bounded fresh observation does not complete and no committed or partial sample identified a non-shell foreground process
- **THEN** the terminal closes immediately

#### Scenario: Busy sibling terminal
- **WHEN** another terminal is producing sustained output or has slow foreground observation
- **THEN** the close of the target terminal is not delayed

### Requirement: Project close protection

Closing a project SHALL proceed immediately when all of its terminals are at their shell prompts. If one or more project terminals have non-shell foreground processes, Terminay SHALL report the affected terminal count and ask whether to **Close project** or **Keep running**. Moving a project or terminal between views SHALL NOT be a close and SHALL NEVER trigger this warning.

#### Scenario: All terminals idle
- **WHEN** a project whose terminals are all at their shell prompts is closed
- **THEN** it closes immediately

#### Scenario: Busy project terminals
- **WHEN** one or more of a project's terminals have non-shell foreground processes
- **THEN** the affected terminal count is reported and Close project or Keep running is offered

#### Scenario: Moving instead of closing
- **WHEN** a project or terminal moves between views
- **THEN** no close warning is triggered

### Requirement: Window close protection

Closing a native project-host window SHALL use the same bounded fresh foreground-process observation for terminals in that window's workspace view. Activity snapshots SHALL NOT be sufficient, because a command that has already started may not yet be committed as `foregroundBusy`. If one or more of those terminals have a non-shell foreground process, Terminay SHALL ask whether to **Close window** or **Keep running**; the final project-host window SHALL use **Quit Terminay** instead. If the sample cannot complete, the window SHALL close immediately unless a committed or partial sample already identified a non-shell foreground process.

#### Scenario: Busy terminal in a window
- **WHEN** a project-host window with a busy terminal is closed while other windows remain
- **THEN** Terminay asks whether to Close window or Keep running, and confirming closes only that window

#### Scenario: Final window
- **WHEN** the final project-host window with a busy terminal is closed
- **THEN** the Quit Terminay warning and graceful shutdown path are used

#### Scenario: Recently started command
- **WHEN** a command has started but is not yet committed as `foregroundBusy`
- **THEN** the bounded fresh observation, not an activity snapshot, determines whether to warn

### Requirement: Compact switcher closing

Closing from the compact switcher SHALL go through the same paths and close protection as the wide workspace. A panel row SHALL be closable from its row menu and, in edit mode, from its close control. A project SHALL be closable in edit mode from its close control in the rail. A folder SHALL be removable from its ⋯ menu and, in edit mode, from its close control, which SHALL offer the action the folder context menu offers for that folder: Delete worktree for a linked folder and Delete folder for a plain folder, each with its existing confirmation; General SHALL offer no removal. Closing a panel or a project SHALL leave the switcher open. Removing a folder, like every folder action other than a new terminal, SHALL dismiss the switcher and run with that folder's project and folder in front, so its confirmation is shown over the workspace it affects. Closing the last panel in a project SHALL close the project. Close protection SHALL still ask whether to **Close terminal** or **Keep running** when that terminal's PTY has a non-shell foreground process, and SHALL still ask whether to **Close project** or **Keep running** when a project has such a terminal.

#### Scenario: Closing a terminal from the switcher
- **WHEN** a user long-presses a terminal row and chooses Close
- **THEN** that terminal closes and the switcher stays open

#### Scenario: Closing a file from the switcher
- **WHEN** a user in edit mode presses the close control on a file row
- **THEN** that file panel closes and the switcher stays open

#### Scenario: Closing a busy terminal from the switcher
- **WHEN** a user closes a terminal whose PTY has a non-shell foreground process
- **THEN** Terminay asks whether to Close terminal or Keep running before terminating it

#### Scenario: Closing a project from the switcher
- **WHEN** a user in edit mode presses the close control on a rail project whose terminals are all at their shell prompts
- **THEN** that project closes and the switcher stays open

#### Scenario: Removing a linked folder
- **WHEN** a user in edit mode presses the close control on a linked folder
- **THEN** the switcher closes with that folder's project in front, Terminay asks to confirm Delete worktree for that folder's worktree, and the folder goes only after the user confirms

#### Scenario: General cannot be removed
- **WHEN** edit mode is on
- **THEN** General shows no close control

#### Scenario: Closing the last panel closes the project
- **WHEN** a user closes the last remaining panel of a project from the switcher
- **THEN** the project closes

### Requirement: Compact switcher terminal row menu

A long press on a panel row, a press on its ⋯ control, a secondary click, or the context-menu key or Shift+F10 while it has focus SHALL open a menu for that panel. A terminal row's menu SHALL offer **Open**, **Rename…**, **Move to folder…**, and **Close**; a file row's menu SHALL offer **Open** and **Close**. Open SHALL activate the panel and dismiss the switcher. Rename… SHALL open the terminal's editor. Move to folder SHALL list the project's other folders and move the panel through the server-committed panel folder move, and SHALL be absent when the project has one folder. Close SHALL close the panel under the switcher's closing rules. A short press on the row outside its ⋯ control SHALL activate the panel and SHALL NOT open the menu. The ⋯ control's accessible name SHALL name the panel.

#### Scenario: Moving a terminal to another folder
- **WHEN** a user long-presses a terminal row, chooses Move to folder, and chooses folder beta
- **THEN** the terminal is presented under beta with the same session, and its process keeps running

#### Scenario: Short press
- **WHEN** a user taps a terminal row without holding
- **THEN** that terminal is activated and no menu opens

#### Scenario: Opening the row menu from its ⋯ control
- **WHEN** a user presses the ⋯ control on a terminal row
- **THEN** that row's menu opens and the terminal on screen is unchanged

#### Scenario: Opening the row menu from the keyboard
- **WHEN** a terminal row has focus and the user presses Shift+F10
- **THEN** the row menu opens with focus on Open, and dismissing it returns focus to the row
