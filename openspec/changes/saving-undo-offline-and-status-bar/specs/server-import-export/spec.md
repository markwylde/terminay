## ADDED Requirements

### Requirement: Review always answers
Review SHALL be enabled whenever the matrix is shown. Pressing it with no item ticked, or with no target server ticked, SHALL start no review, say which of the two is missing, and move focus to the first tick box of what is missing.

#### Scenario: Nothing ticked
- **WHEN** a user presses Review with no item ticked
- **THEN** no review starts, a notice says to tick the items to copy first, and focus is on the first item's tick box
