## RENAMED Requirements

- FROM: `### Requirement: A launch page centres one column`
- TO: `### Requirement: A launch page is one column`

## ADDED Requirements

### Requirement: Content fills its pane
No surface SHALL cap a width. Content SHALL fill the pane it is in, at every width and on every device. Source SHALL NOT use `max-width`, `max-inline-size`, a maximum-width utility class, or a width written with `min()`, `clamp()` or `fit-content()` around a length. A layout that depends on width SHALL be written as a range query, such as `(width <= 599px)`. The rules, the skill and the kitchen sink SHALL state this as one plain rule with no exception.

#### Scenario: A form in a wide pane
- **WHEN** a page with a form, prose, a list, search and code is shown in a pane 1440px wide
- **THEN** each ends on the pane's trailing edge

#### Scenario: A bot's checklist and progress in a wide chat
- **WHEN** a bot's message holds a checklist and a progress bar in a chat 1280px wide
- **THEN** both are as wide as the message

#### Scenario: A picture wider than its pane
- **WHEN** a picture wider than its pane is shown in a message, a document or a pull request
- **THEN** it is drawn as wide as the pane with its proportions kept, and a smaller picture keeps its own size

#### Scenario: A dialog wider than its window
- **WHEN** a dialog, a menu or a toast is open in a window narrower than its own width
- **THEN** it shrinks to the window and nothing scrolls sideways

#### Scenario: A tab name longer than its strip
- **WHEN** a terminal's, a Home tab's or a project's name is longer than the tab strip it is in
- **THEN** the name is cut before its tab's close button, which stays inside the strip

#### Scenario: A cap is written
- **WHEN** a source or test file of the app, its hosts' pages, the design system or the kitchen sink caps a width, as `max-width`, as `width: min(640px, 100%)`, as an inline style or as a utility class
- **THEN** the check names the file, the line and what it found, and fails

### Requirement: Content ends on one trailing edge
The trailing edge SHALL be measured as the leading edge is: 16px in from the right of the page under 600px and 24px from 600px, inside the page's scroller. A page header's last control (a bare icon by its glyph), a group's summary, and the content of a card that ends a full row of a card grid SHALL end on it. A card's box SHALL hang past it as far as past the leading edge.

#### Scenario: Shared parts are measured on a wide page
- **WHEN** every kitchen sink page is shown at 600px, 960px and 1440px
- **THEN** every header's last control, every group's summary and the content of each card that ends a full row of a card grid end 24px from the page's right edge

#### Scenario: Shared parts are measured on a phone
- **WHEN** every kitchen sink page is shown at 320px, 390px and 599px
- **THEN** every header's last control, every group's summary and every card's content end 16px from the page's right edge

#### Scenario: A bare icon ends by its glyph
- **WHEN** a page header ends with an icon button that has no text
- **THEN** the icon's glyph ends on the trailing edge and its hit area reaches past it

#### Scenario: A row with fewer cards than columns
- **WHEN** a card grid at 1440px holds fewer cards than it has columns
- **THEN** no card is expected to reach the trailing edge, and every card still starts its row on the leading edge

#### Scenario: Sideways content
- **WHEN** a row of tiles scrolls sideways
- **THEN** it is measured at the leading edge only

#### Scenario: Rows end on the edge
- **WHEN** a list, search, code, a form or prose is shown in a pane 1440px wide
- **THEN** its content ends on the trailing edge, as it starts on the leading edge

#### Scenario: A card hangs evenly
- **WHEN** a settings card or a card grid is shown at least 600px wide
- **THEN** its box reaches 16px past the leading edge and 16px past the trailing edge

#### Scenario: A part one pixel off is caught
- **WHEN** the kitchen sink is shown at 960px with its card grid, a header or a settings card moved one pixel
- **THEN** the trailing-edge measurement reports it

## REMOVED Requirements

### Requirement: One trailing edge at every width
**Reason**: It let a list's rows stop before the trailing edge.
**Migration**: "Content ends on one trailing edge" keeps every other measurement.

## MODIFIED Requirements

### Requirement: One left edge at every width
Every page part SHALL start its visible content on the page edge: 16px when its page is under 600px wide and 24px from 600px. A label that follows a mark SHALL start 28px after the edge, whatever the mark. A bot or person header is the only part whose label starts later.

#### Scenario: Parts are measured on a phone
- **WHEN** every kitchen sink page is shown at 320px, 390px and 599px
- **THEN** every mark, heading and field text starts 16px in, and every label beside a mark starts 44px in

#### Scenario: Parts are measured on a wide page
- **WHEN** every kitchen sink page is shown at 600px, 960px and 1440px
- **THEN** every mark, heading and field text starts 24px in, and every label beside a mark starts 52px in

#### Scenario: Parts are measured on a launch page
- **WHEN** the kitchen sink's launch page is shown at 1440px
- **THEN** every mark and heading starts 24px from the pane's edge, and every label beside a mark starts 52px from it

#### Scenario: Nothing scrolls sideways
- **WHEN** a kitchen sink page is shown at any width from 320px
- **THEN** the page itself does not scroll sideways

### Requirement: A launch page is one column
The package SHALL offer a launch page for a place a person lands on before anything is open. A launch page SHALL be one column: a heading, then cards. The column SHALL be as wide as its pane at every width, with a fixed space above it from 600px of pane. Text SHALL stay left-aligned within the column, and what the page says SHALL sit on a card's ground, never on the bare page.

#### Scenario: A launch page in a wide pane
- **WHEN** a launch page is shown in a pane 1440px wide
- **THEN** its column is 1440px wide, and its heading and cards start on the page edge and its cards end on the pane's trailing edge

#### Scenario: A launch page on a phone
- **WHEN** a launch page is shown in a pane 390px wide
- **THEN** its marks start 16px in, its cards reach both edges, and nothing scrolls sideways
