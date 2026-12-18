## ADDED Requirements

### Requirement: Home tab strip never scrolls

Each of Home's tab rows SHALL NEVER scroll or draw a scrollbar, and SHALL show only the tabs that fit in it whole. Every other tab SHALL be in that row's overflow menu, whose control shows how many it holds and is absent when every tab fits. The tab in front SHALL always be shown whole in its row: bringing a tab to the front, from the menu or from anywhere else, SHALL move it into the row without scrolling.

#### Scenario: Every section open at 1280px

- **WHEN** a user opens every Home section in a window 1280px wide
- **THEN** the tab row shows no scrollbar, no tab is cut by its edge, and the tabs that do not fit are listed in the overflow menu, whose control shows their number

#### Scenario: Choosing a tab from the overflow menu

- **WHEN** a user chooses a tab from the overflow menu
- **THEN** that tab is in front and shown whole in the row, the row is not scrolled, and the menu holds the tabs the row no longer shows

#### Scenario: Reopening a section whose tab is in the menu

- **WHEN** a user opens, from the Home sidebar, a section whose tab is in the overflow menu
- **THEN** that section's tab is in front and shown whole in the row, and no second tab opens

#### Scenario: Opening a new tab into a full row

- **WHEN** a user opens a new automation while the row is full
- **THEN** the new automation's tab is in front and shown whole in the row, and the row is not scrolled

#### Scenario: Widening the window

- **WHEN** a user widens the window until every open tab fits
- **THEN** every tab is shown in the row and the overflow control is gone
