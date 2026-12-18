## ADDED Requirements

### Requirement: A terminal's text sits 8px in from its pane

A terminal's pane SHALL paint its surface to every edge with no radius, border or shadow. The text grid SHALL start 8px from the pane's left edge and 8px below the pane's top or the row above the terminal. The terminal's box, which holds the grid and scrollbar, SHALL end 8px from the pane's right edge and 8px above its bottom or the row below. This SHALL hold at every width and in every split pane, with the grid refitted to the inset space.

#### Scenario: A terminal in a wide window

- **WHEN** a terminal is shown in a window 1280px wide
- **THEN** its pane has no border, radius or shadow, its text grid starts 8px from the pane's left and top edges, and its box ends 8px from the pane's right and bottom edges

#### Scenario: A terminal on a phone

- **WHEN** the window holding that terminal is narrowed to 390px wide
- **THEN** the terminal refits to fewer columns, its text grid starts 8px from the pane's left and top edges, its box ends 8px from the pane's right and bottom edges, and its grid ends inside its box

#### Scenario: Each pane of a split

- **WHEN** a terminal is split to the right and then downwards
- **THEN** in each of the three panes the text grid starts 8px from its own pane's left and top edges and the terminal's box ends 8px from its pane's right and bottom edges
