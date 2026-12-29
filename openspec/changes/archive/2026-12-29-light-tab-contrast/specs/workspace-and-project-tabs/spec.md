## ADDED Requirements

### Requirement: Readable tabs in Light appearance

When the workspace displays the project and panel tab strips in Light appearance, each usable project and panel tab SHALL have at least 4.5:1 contrast between its label and the rendered tab surface. A visible, enabled close control SHALL have at least 3:1 contrast against its rendered surface. The selected tab SHALL remain identifiable by its fill and label weight among tabs in the same strip.

#### Scenario: Tinted workspace tabs

- **WHEN** a light workspace shows active and inactive project or panel tabs with user-selected colors, including dark custom colors
- **THEN** their labels and enabled close controls meet their respective contrast minima at rest and when hovered, and each selected tab has a distinct fill and stronger label weight

#### Scenario: Light workspace opens

- **WHEN** a workspace opens with its resolved appearance set to Light
- **THEN** its tabs meet the contrast minima on the first visible frame

#### Scenario: Switching to Light

- **WHEN** the resolved appearance changes from Dark to Light while the tab strips are visible, including when System follows an operating system change
- **THEN** the first light frame and subsequent frames meet the same contrast minima
