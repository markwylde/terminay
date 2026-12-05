## MODIFIED Requirements

### Requirement: One left edge at every width
Every page part SHALL start its visible content on the page edge: 16px when its page is under 600px wide and 24px from 600px. On a launch page the edge SHALL be measured from the launch column rather than from the pane. A label that follows a mark SHALL start 28px after the edge, whatever the mark. A bot or person header is the only part whose label starts later.

#### Scenario: Parts are measured on a phone
- **WHEN** every kitchen sink page is shown at 320px, 390px and 599px
- **THEN** every mark, heading and field text starts 16px in, and every label beside a mark starts 44px in

#### Scenario: Parts are measured on a wide page
- **WHEN** every kitchen sink page is shown at 600px, 960px and 1440px
- **THEN** every mark, heading and field text starts 24px in, and every label beside a mark starts 52px in

#### Scenario: Parts are measured on a launch page
- **WHEN** the kitchen sink's launch page is shown at 1440px
- **THEN** every mark and heading starts 24px from the launch column's edge, and every label beside a mark starts 52px from it

#### Scenario: Nothing scrolls sideways
- **WHEN** a kitchen sink page is shown at any width from 320px
- **THEN** the page itself does not scroll sideways

## ADDED Requirements

### Requirement: A launch page centres one column
The package SHALL offer a launch page for a place a person lands on before anything is open. A launch page SHALL be one column: a heading, then cards. From 600px of pane the column SHALL be at most 640px wide, border box included, centred in its pane, with a fixed space above it. Under 600px of pane the column SHALL be the pane. Text SHALL stay left-aligned within the column, and what the page says SHALL sit on a card's ground, never on the bare page.

#### Scenario: A launch page in a wide pane
- **WHEN** a launch page is shown in a pane 1440px wide
- **THEN** its column is 640px wide with the same space before and after it, and its heading and cards start on the column's edge

#### Scenario: A launch page on a phone
- **WHEN** a launch page is shown in a pane 390px wide
- **THEN** its marks start 16px in, its cards reach both edges, and nothing scrolls sideways

### Requirement: A launch page's starts are rows
Each start on a launch page SHALL be a row in a card with a mark, a name, an optional second line, and, where it has one, its shortcut drawn by the package's shortcut part at the row's end. A start that opens a page SHALL end in a right chevron, and a start that acts at once or opens a window SHALL end in no mark. A launch page SHALL have no filled button among its starts. A start's row SHALL be able to take focus when the page is shown and to be unavailable while a choice is being made.

#### Scenario: Every start is drawn the same
- **WHEN** the start chooser, Home with no tabs and an empty folder are each shown
- **THEN** each of their starts is a row on its card's ground, and none is a filled button

#### Scenario: A shortcut at a start's end
- **WHEN** Home with no tabs shows Search and an empty folder shows New terminal
- **THEN** both shortcuts are drawn by the same shared part at the end of their rows
