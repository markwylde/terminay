## ADDED Requirements

### Requirement: The chrome around a terminal uses shared parts
The terminal search bar, the approval strip, the notices for input, paste, drop and the clipboard, and the retry for a failed connection SHALL use the shared buttons and tokens. They SHALL stay where they were, and SHALL NOT resize the terminal, cover a live prompt they did not cover before, or take its focus. The terminal's context menu SHALL look like the shared menu. Project tabs and terminal tabs SHALL be unchanged.

#### Scenario: Searching a terminal
- **WHEN** a user opens the terminal search and types a word
- **THEN** the bar shows the count, Previous and Next in words and Close, and the terminal keeps its size

### Requirement: Tab dialogs and tool windows are cards of shared parts
Edit Project Tab, Edit Terminal Tab and Install Terminay MCP SHALL be named cards of shared fields, choices, switches and rows, with one primary button first. The Performance Log SHALL be a page of named cards that keeps its tables.

#### Scenario: Editing a terminal tab
- **WHEN** a user opens Edit Terminal Tab
- **THEN** Name, Icon, the hue and Track activity are rows of one card, Track activity is a switch, and Save comes before Cancel
