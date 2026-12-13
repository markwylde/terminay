## ADDED Requirements

### Requirement: A project's colour is never drawn as a dot

A project's colour SHALL NOT be drawn as a mark beside its name where the colour already surrounds it: in the compact chrome row, on its project-coloured band, and in the compact switcher's header, beside the project's selected rail tile. Anywhere else a colour mark SHALL be a small rounded square, the shape of the project's rail tile, and never round, since a round mark is always a status.

#### Scenario: Chrome row

- **WHEN** the compact chrome row names a project
- **THEN** no colour mark is drawn before the project name

#### Scenario: Switcher header

- **WHEN** the compact switcher presents a project
- **THEN** its header shows the project's name and status summary with no colour mark

#### Scenario: Search results

- **WHEN** the compact switcher's search lists terminals under a project's name
- **THEN** that name is preceded by a rounded square in the project's colour, not a circle

## MODIFIED Requirements

### Requirement: Project switcher rows show the activity dot

Each project row in the project switcher menu SHALL show the same activity dot as that project's tab, before the project name, with the same state, colour, breathing effect, and hiding behaviour, so projects that have overflowed out of the strip remain covered. A row's dot SHALL reflect only terminals of that row's own project on its own server. A project header in the compact switcher SHALL NOT show the activity dot; it presents the project's status summary.

#### Scenario: Overflowed project with activity

- **WHEN** a project has overflowed out of the tab strip and has two working terminals
- **THEN** its row in the project switcher menu shows one amber breathing dot before its name

#### Scenario: Same project id on two servers

- **WHEN** two attached servers each hold a project with the same id and one of them has a working terminal
- **THEN** only that project's row shows the dot

#### Scenario: Compact switcher header carries no dot

- **WHEN** the compact switcher lists a project that has a working terminal
- **THEN** that project's header shows its name and status summary, with no activity dot and no colour mark

### Requirement: Compact title block

The compact chrome row's title block SHALL name what is on screen. While a project is in front, its first line SHALL name the active panel: a terminal's live title, a file panel's file name, or a folder panel's title. When the project has no active panel, such as an empty folder or the project's start chooser, the first line SHALL be the project name. Its second line SHALL show the project name and the selected folder's name, with no colour mark: the band behind the row carries the project's colour. The workflow dial SHALL appear on the second line only when the active panel is a terminal with an attached workflow. While Home is selected, the first line SHALL be the title of the Home tab in front, which is its section name for a section tab, and the second line SHALL be the word Home. The project name SHALL truncate before the folder name. Pressing anywhere on the title block SHALL open the switcher. Its accessible name SHALL state the active panel, the folder, and the project, or the Home tab. It SHALL never describe a panel other than the one on screen.

#### Scenario: Terminal in a worktree folder
- **WHEN** terminal "Collapsed mobile workflow overlap" in folder `worktree-mobile-workflow-rail-overlap` of project terminay is on screen
- **THEN** the title block shows that title over terminay › mobile-workflow-rail-overlap

#### Scenario: Home
- **WHEN** Home is selected with Workflows in front
- **THEN** the title block shows Workflows over Home

#### Scenario: File panel in front
- **WHEN** a file panel showing `README.md` is the active panel of project terminay
- **THEN** the title block shows `README.md` over terminay › General and no workflow dial

#### Scenario: Empty folder in front
- **WHEN** the selected folder of project terminay holds no panel
- **THEN** the title block's first line is terminay and no terminal title is shown
