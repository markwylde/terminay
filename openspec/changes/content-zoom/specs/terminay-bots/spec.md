## ADDED Requirements

### Requirement: Bot chat follows content zoom

Bot chat SHALL follow the desktop content zoom level. Each step SHALL scale the text of bot transcripts (in Chat and in Sessions), the thread panel's messages, and the composer's reply box and attachments, and SHALL scale the transcript's reading width with it. The bot header, the thread panel's title row, and the composer's buttons and hints SHALL keep their size.

#### Scenario: Zooming in on a bot chat

- **WHEN** a bot chat is open and the user invokes Zoom In
- **THEN** message text and the composer text grow by the step a 13px terminal grows
- **AND** the bot header buttons keep their size

#### Scenario: Zooming out and resetting

- **WHEN** the user invokes Zoom Out and then Reset Zoom on a bot chat
- **THEN** message and composer text shrink below their unzoomed size, then return to it

#### Scenario: Opening a bot chat while zoomed

- **WHEN** the user opens a bot chat after zooming in
- **THEN** its messages and composer open at the zoomed size

#### Scenario: A draft refits when zoom changes

- **WHEN** the composer holds a multi-line draft and the user invokes Zoom In
- **THEN** the composer grows to fit the larger text without a scrollbar
