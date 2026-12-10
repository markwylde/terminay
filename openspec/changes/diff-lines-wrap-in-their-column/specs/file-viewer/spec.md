## ADDED Requirements

### Requirement: Diff rows fit the pane

Every Diff row SHALL span the width of the pane, and the two sides of a side-by-side row SHALL be equal in width. A line longer than its code column SHALL wrap inside that column under its line number and sign, and its row SHALL grow to fit. Diff SHALL NOT scroll sideways.

#### Scenario: A long line wraps in its column

- **WHEN** a diff contains a line wider than its code column, in either layout
- **THEN** the line wraps inside its column, its row is tall enough for every wrapped line, and no row overlaps the next

#### Scenario: Rows stay aligned

- **WHEN** a side-by-side diff contains a line wider than its code column
- **THEN** every row is the width of the pane, both sides of every row are the same width, and the pane does not scroll sideways
