## MODIFIED Requirements

### Requirement: Terminal zoom scope

Desktop Zoom In, Zoom Out, and Reset Zoom SHALL change one app-wide content zoom level and SHALL publish it as a `terminal.zoom` host event. That level SHALL change workspace terminal font size, Documentation editor text size, and bot chat text size. They SHALL NOT zoom the surrounding UI.

#### Scenario: Zoom invoked

- **WHEN** the user invokes Desktop Zoom In, Zoom Out, or Reset Zoom
- **THEN** the terminal font size, Documentation text size, and bot chat text size change and a `terminal.zoom` host event is published
- **AND** the surrounding UI is not zoomed

## ADDED Requirements

### Requirement: Content zoom leaves chrome alone

Text surfaces other than terminals SHALL scale by the proportion one zoom step adds to a default 13px terminal. The sidebar, tab bars, panel headers and their buttons, and the status bar SHALL keep their size at every zoom level. Content surfaces SHALL scale their text sizes and SHALL NOT be scaled with CSS `zoom` or `transform`.

#### Scenario: Chrome keeps its size

- **WHEN** the user invokes Zoom In three times with a bot chat open
- **THEN** the bot chat message text is 16/13 of its unzoomed size
- **AND** the home tab, the bot header buttons, and the status bar keep their unzoomed size
