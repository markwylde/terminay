## MODIFIED Requirements

### Requirement: Bots rail width bounds

A width the user sets SHALL be at least 240 pixels, with no maximum of its own,
and the chosen width SHALL be 300 pixels until the user sets one. The rail SHALL be drawn at the
chosen width reduced so that the column beside it keeps at least 420 pixels,
and never narrower than 240 pixels; a remembered width below 240
pixels SHALL be drawn at 240. Drawing narrower SHALL NOT change the chosen
width.

#### Scenario: The width is bounded

- **WHEN** the user drags the separator to less than 240 pixels, or as far left as
  it goes in a Bots area 1,400 pixels wide
- **THEN** the rail stops at 240 pixels, or at 980 pixels with the column beside it
  at 420

#### Scenario: The main column keeps its room

- **WHEN** the chosen width is 560 pixels and the Bots area is 900 pixels wide
- **THEN** the rail is drawn 480 pixels wide and the column beside it keeps 420
  pixels

#### Scenario: The chosen width returns when there is room

- **WHEN** the chosen width is 560 pixels, the Bots area narrows to 900 pixels,
  and then widens to 1,400 pixels
- **THEN** the rail is drawn 480 pixels wide and then 560 pixels wide, and the
  chosen width stays 560 pixels throughout

#### Scenario: A Bots area too narrow to resize

- **WHEN** a bot tab in Chat mode is 600 pixels wide beside another Home tab in
  a 1,600-pixel window
- **THEN** the context rail is drawn 240 pixels wide and there is no resize
  separator

### Requirement: Bot side pane width bounds

A width the user sets SHALL be at least 300 pixels for the thread panel, 240 for
the Sessions and Memories lists, and 260 for the Files preview, with no maximum
of its own. Until the user sets one, the chosen widths SHALL be 400, 340 and 360
pixels. A pane beside another column SHALL be drawn at its chosen width reduced
so that the column beside it keeps at least 420 pixels, and never narrower than
its minimum; where both cannot fit, the pane is drawn at its minimum and the
column beside it takes what is left. A remembered width below its minimum SHALL be drawn
at the minimum. Drawing narrower SHALL NOT change the chosen width.

#### Scenario: The width is bounded

- **WHEN** the user drags the thread panel's separator to less than 300 pixels, or
  as far left as it goes, in a bot tab 1,400 pixels wide
- **THEN** the panel stops at 300 pixels, or at 980 pixels with the chat at 420

#### Scenario: The chat keeps its room

- **WHEN** the thread panel's chosen width is 720 pixels and the bot tab narrows
  to 1,000 pixels and then widens to 1,400 pixels
- **THEN** the panel is drawn 580 pixels wide and then 720 pixels wide

#### Scenario: Widening a pane already at its room

- **WHEN** the thread panel's chosen width is 720 pixels, it is drawn 580 pixels
  wide in a 1,000-pixel bot tab, and the user presses Arrow Left on its separator
- **THEN** it stays 580 pixels wide and the chosen width stays 720 pixels

#### Scenario: A thread read to its end

- **WHEN** the user is at the end of a thread and drags its panel narrower, so
  that its replies take more lines
- **THEN** the end of the thread stays in view

#### Scenario: A row too narrow for both minimums

- **WHEN** a bot's Sessions row is 600 pixels wide in a 1,600-pixel window
- **THEN** the list is drawn 240 pixels wide, the session detail is drawn 360
  pixels wide, and there is no resize separator
