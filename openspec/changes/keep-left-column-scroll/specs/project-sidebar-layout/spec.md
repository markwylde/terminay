## ADDED Requirements

### Requirement: Left column scroll position

While the window is open, each server's project SHALL keep its left column's
scroll positions and open checks lists. No selection, tab or project switch, or
hiding of the column SHALL move them, so a clicked row in view SHALL NOT move. A
list still loading SHALL return to its position once long enough, unless the
user acts first or ten seconds pass. Neither SHALL be stored or leave the window.

#### Scenario: Clicking a terminal of another folder

- **WHEN** the Tabs list is scrolled down and the user clicks a terminal in a
  folder that is not the selected one
- **THEN** that terminal is focused and its folder becomes the selected folder
- **AND** the list stays where it was scrolled to and the clicked row does not
  move

#### Scenario: Clicking a folder or a terminal of the selected folder

- **WHEN** the Tabs list is scrolled down and the user clicks a folder's row or a
  terminal in the selected folder
- **THEN** the list does not scroll

#### Scenario: Hiding and showing the column

- **WHEN** a scrolled column is hidden and shown again
- **THEN** its lists are where they were

#### Scenario: A list that loads again

- **WHEN** a scrolled Git pane is loaded again after the selected folder changes
- **THEN** it returns to its position once it is long enough
- **AND** it is left where it is if the user has scrolled it first
