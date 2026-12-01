## MODIFIED Requirements

### Requirement: Git pane menu

The Git pane header SHALL present a pane menu button at its trailing edge. Activating it SHALL open a menu of actions that apply to the repository's worktrees as a whole. The menu SHALL offer "Delete all clean worktrees…". The button SHALL be operable by keyboard and SHALL carry an accessible name.

#### Scenario: Opening the pane menu

- **WHEN** a user activates the pane menu button in the Git pane header
- **THEN** a menu opens anchored to the button
- **AND** it offers "Delete all clean worktrees…"

#### Scenario: No eligible worktrees

- **WHEN** the pane menu opens and no worktree is eligible for bulk deletion
- **THEN** "Delete all clean worktrees…" is shown disabled

#### Scenario: Activating the button does not collapse the pane

- **WHEN** a user activates the pane menu button
- **THEN** the Git pane keeps its collapsed or expanded state
