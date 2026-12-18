## ADDED Requirements

### Requirement: A terminal's text sits 8px in from its pane

A terminal's pane SHALL paint its surface to every edge with no radius, border or shadow. The text grid SHALL start 8px from the pane's left edge and 8px below the pane's top or the row above the terminal. The terminal's content box SHALL end 8px from the pane's right edge and 8px above its bottom or the row below. The gutter SHALL belong to the terminal, so a click or tap in it reaches the terminal. This SHALL hold at every width and in every split pane, with the grid refitted to the inset.

#### Scenario: A terminal in a wide window

- **WHEN** a terminal is shown in a window 1280px wide
- **THEN** its pane has no border, radius or shadow, its text grid starts 8px from the pane's left and top edges, its content box ends 8px from the pane's right and bottom edges, and a click in the gutter focuses the terminal

#### Scenario: A terminal on a phone

- **WHEN** the window holding that terminal is narrowed to 390px wide
- **THEN** the terminal refits to fewer columns, its text grid starts 8px from the pane's left and top edges, its content box ends 8px from the pane's right and bottom edges, and its grid ends inside that box

#### Scenario: Each pane of a split

- **WHEN** a terminal is split to the right and then downwards
- **THEN** in each of the three panes the text grid starts 8px from its own pane's left and top edges and the terminal's content box ends 8px from its pane's right and bottom edges

#### Scenario: A note above the terminal

- **WHEN** a terminal has a note
- **THEN** its text grid starts 8px below the note
