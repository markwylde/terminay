## ADDED Requirements

### Requirement: A tile grid has no holes

The shared tile grid SHALL place small tiles (one cell), wide tiles (two columns) and tall tiles (two rows) in the order given, left to right and top to bottom, in as many equal columns of at least 260px as its own width holds. Every cell of every row, the last included, SHALL be covered by exactly one tile: a tile SHALL grow into cells that no later tile takes, and no later tile SHALL be placed before an earlier one. With one column a wide tile SHALL take that column and a tall tile SHALL keep its two rows. The number of columns SHALL settle when a scrollbar comes or goes with a column.

#### Scenario: Two wide tiles in three columns

- **WHEN** a wide tile is followed by another wide tile in a grid three columns wide
- **THEN** the first covers all three columns and the second starts the next row

#### Scenario: Cells beside a tall tile

- **WHEN** a small, a tall and a small tile are followed by a wide tile in a grid three columns wide
- **THEN** both small tiles grow down to two rows, as high as the tall one, and the wide tile starts below them

#### Scenario: A tall tile at the end of its row

- **WHEN** a small and a tall tile are followed by a wide tile in a grid three columns wide
- **THEN** the tall tile covers two columns over both its rows, the small tile grows down beside it, and the wide tile starts below them

#### Scenario: The last row

- **WHEN** the last row holds two small tiles in a grid three columns wide
- **THEN** the second covers two columns

#### Scenario: The pane narrows

- **WHEN** the pane holding the grid narrows until fewer columns fit
- **THEN** the tiles are placed again for that many columns, in the same order, with no empty cell and nothing scrolling sideways

### Requirement: A tile's actions share their lines

The buttons of the shared tile actions SHALL stand on one line when they fit. When they do not, they SHALL take as few lines as they can, broken so that the lines are as even in width as possible. They SHALL start on the tile's content edge, stand 8px apart and SHALL NOT scroll sideways.

#### Scenario: Five buttons that fit

- **WHEN** five buttons are in a tile wide enough for all of them
- **THEN** they stand on one line

#### Scenario: Five buttons that almost fit

- **WHEN** five buttons of similar width are in a tile with room for four of them on a line
- **THEN** they stand on two lines, and the last holds more than one

### Requirement: The rules say a grid of mixed tiles has no holes

Rule 23 and its drawn guide SHALL say that a grid of tiles of mixed sizes has no holes and that cards of one size keep their width on a short last row, and the agents' skill SHALL name the shared parts for each.

#### Scenario: An agent adds a grid of tiles

- **WHEN** an agent reads rule 23 and the skill before drawing tiles of mixed sizes
- **THEN** they say to leave no holes and name the shared tile grid
