## ADDED Requirements

### Requirement: Bot transcripts fill their pane

A bot transcript SHALL span the full width its scroll area offers, inside the page padding, in Chat, in the thread panel, and in a session's view in Sessions, at every window width and zoom level. It SHALL NOT stop at a fixed or zoom-scaled reading width. Images, attachments, and cards inside a message MAY keep their own size limits.

#### Scenario: A wide chat

- **WHEN** a user opens a bot's chat in a window 1600 pixels wide with the context rail hidden
- **THEN** the transcript spans the full width of the message area, with no empty band beside the messages

#### Scenario: Widening the window

- **WHEN** a user widens the window while a bot's chat is open with the context rail hidden
- **THEN** the transcript widens with it and still spans the message area

#### Scenario: Zooming a wide chat

- **WHEN** a user invokes Zoom In on a bot chat in a wide window
- **THEN** the text grows and the transcript still spans the message area, no wider and no narrower

#### Scenario: A session's transcript

- **WHEN** a user opens a session in a bot's Sessions view in a wide window
- **THEN** its transcript spans the width of the card it sits in

## MODIFIED Requirements

### Requirement: Bot chat follows content zoom

Bot chat SHALL follow the desktop content zoom level. Each step SHALL scale the text of bot transcripts (in Chat and in Sessions), the thread panel's messages, and the composer's reply box and attachments. The transcript's width SHALL NOT change with zoom. The bot header, the thread panel's title row, and the composer's buttons and hints SHALL keep their size.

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
