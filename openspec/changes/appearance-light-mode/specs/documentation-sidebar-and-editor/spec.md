## MODIFIED Requirements

### Requirement: Reading canvas typography and rhythm

Rich text SHALL use the application's Open Sans reading face, a comfortable body line height, and deliberate vertical rhythm for headings, paragraphs, lists, quotes, code, and tables. Task-list controls SHALL remain visually distinct to the left of their labels with a consistent readable gutter. The reading canvas SHALL use a compact leading inset and SHALL expand fluidly at desktop widths without producing edge-to-edge prose, then SHALL tighten its type and margins at narrower breakpoints. After the final block, the canvas SHALL retain scrollable trailing space equal to 80% of the Documentation tab height. Editor controls and popup menus SHALL use the same palette as the Documentation surface, which follows the appearance.

#### Scenario: Reading at desktop width
- **WHEN** a Documentation panel is wide
- **THEN** the reading canvas expands fluidly without edge-to-edge prose

#### Scenario: Task list rendering
- **WHEN** a Markdown task list is displayed
- **THEN** each checkbox sits to the left of, and is clearly separated from, its label by a consistent gutter

#### Scenario: Scrolling to the end
- **WHEN** a user scrolls past the final block
- **THEN** trailing space equal to 80% of the Documentation tab height remains scrollable

#### Scenario: Opening a toolbar dropdown
- **WHEN** a user opens an editor control or popup menu
- **THEN** it uses the same palette as the Documentation surface

### Requirement: Fenced code block editing

Inserting a fenced code block SHALL open a registered CodeMirror editor in the appearance's palette and SHALL NEVER take down the surrounding rich editor.

#### Scenario: Inserting a code block
- **WHEN** a user inserts a fenced code block
- **THEN** a registered CodeMirror editor in the appearance's palette opens inside the surrounding rich editor, which continues to function
