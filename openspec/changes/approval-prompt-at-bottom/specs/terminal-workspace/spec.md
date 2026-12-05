## MODIFIED Requirements

### Requirement: The chrome around a terminal uses shared parts
The terminal search bar, the approval strip, the notices for input, paste, drop and the clipboard, and the retry for a failed connection SHALL use the shared buttons and tokens. The approval strip SHALL be a row at the bottom of the terminal's pane, below the terminal output and the app-window rail, that reserves its own height; the terminal SHALL give it rows and nothing SHALL be drawn over it. The others SHALL NOT resize the terminal or cover a live prompt, and none of them SHALL take the terminal's focus. The terminal's context menu SHALL look like the shared menu. Project tabs and terminal tabs SHALL be unchanged.

#### Scenario: Searching a terminal
- **WHEN** a user opens the terminal search and types a word
- **THEN** the bar shows the count, Previous and Next in words and Close, and the terminal keeps its size

#### Scenario: An approval waits at the bottom
- **WHEN** an agent in a terminal asks for permission
- **THEN** the approval strip appears at the bottom of that terminal's pane, the terminal gives up the rows it needs, and the terminal keeps its focus
