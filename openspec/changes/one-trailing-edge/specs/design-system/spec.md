## ADDED Requirements

### Requirement: One trailing edge at every width
The trailing edge SHALL be measured the same way as the leading edge: 16px in from the right of the page when it is under 600px wide, and 24px from 600px. On a launch page it SHALL be measured from the launch column. These SHALL end on it:
- a page header's last control, a bare icon by its glyph;
- a group heading's summary, or the heading itself when it has no summary;
- the content of a card that ends a full row of a card grid;
- the content of a settings card.

A card's box SHALL hang past the trailing edge by the same distance it hangs past the leading edge. Content that scrolls sideways, and rows whose width is capped, SHALL be measured at their leading edge only.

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

#### Scenario: A card hangs evenly
- **WHEN** a settings card, or a card in a one-column card grid, is shown at least 600px wide
- **THEN** its box reaches 16px past the leading edge and 16px past the trailing edge

#### Scenario: A part one pixel off is caught
- **WHEN** the kitchen sink's collection page is shown at 960px with its card grid or its header moved one pixel
- **THEN** the trailing-edge measurement reports it

## MODIFIED Requirements

### Requirement: Settings are grouped in cards
The package SHALL offer a card that groups settings on one ground, with a line between each setting, so that no label or help text sits on the bare page. Under 600px the card SHALL be a band that reaches both edges of the pane, and the pane SHALL NOT keep a scrollbar's width free beside it. From 600px it SHALL be a bordered card that hangs 16px past the leading and trailing edges, with each label and its help at the start of the row and the switch, choice or field at the end; a multi-line text field SHALL take the card's width under its label.

#### Scenario: A phone
- **WHEN** a card of settings is shown in a 390px pane
- **THEN** its ground touches the pane's left and right edges and its help text is on that ground

#### Scenario: A wide pane
- **WHEN** the same card is shown in a 960px pane
- **THEN** it has a border and rounded corners, its box is 8px in from both sides of the pane, and each choice's box ends at the card's inner edge, on the trailing edge
