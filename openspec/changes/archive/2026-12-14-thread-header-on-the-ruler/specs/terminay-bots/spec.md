## ADDED Requirements

### Requirement: Thread panel header

A bot tab's thread panel SHALL have one header row: "Thread", the bot's name, and Close as its only action. From 600px with a mouse at the default text size the row SHALL be 48 pixels tall, like the bot's header row; it is never shorter. Close SHALL be the same size as the bot menu's cog, centred in the row, with its glyph ending on the panel's right ruler, which beside the chat is the cog's.

#### Scenario: Close lines up with the bot menu

- **WHEN** a user opens a message's thread in a bot tab 1280 pixels wide
- **THEN** the thread's Close ends within one pixel of where the bot menu's cog above it ends, and both buttons are the same size

#### Scenario: A slim header

- **WHEN** a thread panel is open in a bot tab 1280 pixels wide
- **THEN** its header row is 48 pixels tall, with Close centred in it

### Requirement: Thread panel on the rulers

A thread panel's title and messages SHALL start on the panel's left ruler, measured inside its divider. A bot name that does not fit its header SHALL end in an ellipsis, leaving "Thread" and Close whole on one line.

#### Scenario: Title and messages on the left ruler

- **WHEN** a thread panel is open in a bot tab 1280 pixels wide
- **THEN** "Thread" and the root message's avatar start 24 pixels inside the panel's divider

#### Scenario: A long bot name

- **WHEN** a bot with a 40-character name has a thread open in a 300-pixel thread panel
- **THEN** the header is one 48-pixel row, "Thread" is whole, the name ends in an ellipsis, and Close is fully visible on the right ruler

#### Scenario: A narrow tab

- **WHEN** a thread is open in a bot tab 390 pixels wide
- **THEN** the thread covers the chat, its header is one row, "Thread" starts 16 pixels in, and Close ends on the ruler 16 pixels from the right
