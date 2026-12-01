## ADDED Requirements

### Requirement: A row can end in a switch of its own
The package SHALL offer a switch that stands at the end of a row which also opens a page. Pressing the switch SHALL change it without opening the row, and pressing the rest of the row SHALL open it without changing the switch. The switch SHALL have a spoken name, SHALL be reachable and changeable from the keyboard, and SHALL be at least 44px tall under touch.

#### Scenario: Turning one item of a list off
- **WHEN** a user presses the switch at the end of a row that opens a page
- **THEN** the switch changes and the page does not open

#### Scenario: Opening the row
- **WHEN** a user presses the name on the same row
- **THEN** the page opens and the switch keeps its state

### Requirement: The headings of a list in a card line up with its columns
Column headings above rows in a card SHALL be as wide as the card. Where the rows end in a control of their own, the headings SHALL leave the same room for it, so each heading starts where its column starts.

#### Scenario: A list with a switch on every row
- **WHEN** a card 900px wide lists rows with two columns, a switch and a chevron
- **THEN** each heading starts within a pixel of the column under it
