## MODIFIED Requirements

### Requirement: Collapsed workflow rail

Collapsed, the vertical panel SHALL be a narrow rail of one marker per step, arranged as the expanded panel arranges them: steps in sequence joined by a line, and each bracket drawn as a capsule around its tracks, coloured as the bracket is, with a short rule between tracks when any track holds more than one step. The rail SHALL be 36 pixels wide, and wider by 8 pixels for each level a capsule nests inside another. A marker SHALL show the step's icon, or, when the step has none, a check for `done`, a dot for `running`, a cross for `failed`, an exclamation mark for `needs_input`, a dash for `skipped`, and nothing for `not_started`. The marker SHALL be filled green for `done`, outlined amber for `running`, filled red for `failed` and `needs_input`, outlined grey for `not_started`, and dashed grey and dimmed for `skipped`. Each marker SHALL have an accessible name made of the step's title and status. At the foot of the rail, below the markers, the rail SHALL show the workflow's title, or its name when it has none, rotated to read from bottom to top, shortened with an ellipsis when the rail is too short for it.

#### Scenario: Collapsed rail

- **WHEN** a terminal's workflow is a plain list with four steps done, one running, and five not started, and the panel is collapsed
- **THEN** the rail is 36 pixels wide and shows four green markers, one amber marker, and five grey markers in order, and the terminal ends to the left of the rail

#### Scenario: A nested bracket widens the rail

- **WHEN** a workflow's arrangement holds a bracket inside another bracket and the panel is collapsed
- **THEN** the rail is 44 pixels wide and shows a capsule inside a capsule

#### Scenario: Every level widens the rail

- **WHEN** a workflow's brackets nest six levels deep and the panel is collapsed
- **THEN** the rail is 76 pixels wide

#### Scenario: Step without an icon

- **WHEN** a done step has no icon
- **THEN** its marker shows a check

#### Scenario: Skipped step on the rail

- **WHEN** a step with an icon is skipped and the panel is collapsed
- **THEN** its marker shows its icon, dashed grey and dimmed, distinct from both a done marker and a not-started marker, and its accessible name ends with "skipped"

### Requirement: Workflow panel width

The expanded workflow panel SHALL offer a resize separator on its left edge; the collapsed rail and the narrow-pane overlay SHALL have none. Dragging the separator SHALL resize the panel as the pointer moves, with the terminal refitting to stay left of it, and releasing SHALL set the chosen width. A cancelled drag SHALL leave the chosen width unchanged. The chosen width SHALL be at least 200 pixels, with no maximum of its own, and SHALL be 264 pixels until the user resizes it.

#### Scenario: Dragging the panel wider

- **WHEN** the panel is expanded at 264 pixels and the user drags its separator 100 pixels to the left
- **THEN** the panel grows with the pointer, the terminal stays left of the panel throughout, and after release the panel is 364 pixels wide

#### Scenario: A cancelled drag changes nothing

- **WHEN** the user drags the separator and the drag is cancelled before release
- **THEN** the panel and the terminal return to their widths from before the drag, and the chosen width is unchanged

#### Scenario: Width is bounded

- **WHEN** the user drags the separator past the minimum width
- **THEN** the panel stops at 200 pixels
- **AND** in a wide pane it can be dragged past 640 pixels, until the terminal is at 60 columns

#### Scenario: The drag cannot cost the terminal its minimum

- **WHEN** the user drags the separator toward a width that would leave the terminal narrower than 60 columns
- **THEN** the panel stops at the widest width that keeps the terminal at 60 columns

### Requirement: Panel width is a device-local setting

The workflow panel's chosen width SHALL be a device-local user setting, kept and shared exactly as the panel's collapse setting is, and SHALL NOT be stored on the server or in a template. Each pane SHALL draw the chosen width reduced as its own space requires.

#### Scenario: One chosen width for every terminal

- **WHEN** two terminals in split panes of one window show expanded workflow panels and the user resizes one of them
- **THEN** both panels take the new chosen width, each reduced only as its own pane requires, and other devices are unchanged

#### Scenario: The width survives a relaunch

- **WHEN** the user resizes the panel and relaunches Terminay on that device
- **THEN** the expanded panel opens at the width the user chose

#### Scenario: A stored width that cannot be used

- **WHEN** the device's stored width is unreadable or under 200 pixels
- **THEN** the panel opens at 264 pixels

#### Scenario: A wide choice in a narrow pane

- **WHEN** the stored width is 900 pixels and the panel is expanded over a pane 400 pixels wide
- **THEN** the overlay is 340 pixels wide, and the stored width stays 900 pixels
