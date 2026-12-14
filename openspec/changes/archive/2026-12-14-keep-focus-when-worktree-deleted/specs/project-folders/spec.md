## ADDED Requirements

### Requirement: The terminal in front follows its deleted folder

When the folder a device is showing is deleted, the terminal that was in front of it SHALL be in front of the folder it was moved to, which SHALL become the device's selected folder. When its project is on screen, that terminal SHALL take keyboard focus unless focus is in another input. No other moved panel SHALL become the tab in front, and a device showing another folder SHALL keep its view.

#### Scenario: Deleting the worktree on screen

- **WHEN** a device shows a linked folder holding two terminals, the first in front with keyboard focus, and the user deletes the worktree leaving Close its terminals too off
- **THEN** General is selected, the first terminal is the tab in front with keyboard focus, and keys typed go to it
- **AND** neither the second terminal nor General's own terminal is in front

#### Scenario: Worktree on screen removed outside Terminay

- **WHEN** a device shows a linked folder whose only terminal is in front with keyboard focus, and the worktree is removed from a shell with `git worktree remove`
- **THEN** General is selected and the moved terminal is the tab in front with keyboard focus

#### Scenario: Deleting the plain folder on screen

- **WHEN** a device shows a plain folder whose terminal is in front, and the user deletes the folder leaving Close its terminal too off
- **THEN** General is selected and that terminal is the tab in front with keyboard focus

#### Scenario: A file tab was in front

- **WHEN** the folder on screen is deleted while a file tab, not a terminal, was in front of it
- **THEN** no moved terminal becomes the tab in front

#### Scenario: Deleted folder in a project not on screen

- **WHEN** the folder a device last showed in a project that is not on screen is deleted
- **THEN** that project's selected folder and tab in front follow the terminal that was in front, and the device's keyboard focus and the project on screen do not change

#### Scenario: Another folder on screen

- **WHEN** a device shows General and a worktree whose folder holds a terminal is deleted
- **THEN** the device keeps General's tab in front, and the moved terminal is added behind it
