## ADDED Requirements

### Requirement: Resizable bot side panes

A bot tab's thread panel, its Sessions list, its Memories list, and its Files
preview SHALL each offer a resize separator on the edge facing the column beside
it, that looks and behaves like the context rail's separator. Dragging it SHALL
resize the pane as the pointer moves, and releasing SHALL set the chosen width.
A drag SHALL start from the width the pane is drawn at; a cancelled drag, or a
press that does not move, SHALL leave the chosen width unchanged.

#### Scenario: Dragging the thread panel wider

- **WHEN** the thread panel is 400 pixels wide and the user drags its separator
  100 pixels to the left
- **THEN** the panel grows with the pointer and after release it is 500 pixels
  wide

#### Scenario: Dragging the Sessions list wider

- **WHEN** the Sessions list is 340 pixels wide and the user drags its separator
  60 pixels to the right
- **THEN** the list is 400 pixels wide and the session detail is 60 pixels
  narrower

#### Scenario: Dragging the Files preview wider

- **WHEN** a Files preview is 360 pixels wide and the user drags its separator
  40 pixels to the left
- **THEN** the preview is 400 pixels wide

#### Scenario: A press without a move changes nothing

- **WHEN** a pane is drawn narrower than its chosen width and the user presses
  and releases its separator without moving
- **THEN** the chosen width is unchanged

#### Scenario: Room lost while dragging

- **WHEN** the user drags the thread panel to 600 pixels, the bot tab narrows to
  1,000 pixels, and the user releases without moving again
- **THEN** the chosen width is the 580 pixels the panel is drawn at

#### Scenario: A drag interrupted by the layout

- **WHEN** the user is dragging a separator and the layout changes so that the
  pane has no separator
- **THEN** the drag ends and the chosen width is unchanged

### Requirement: Bot side pane width from the keyboard

Each side pane's separator SHALL be reachable with Tab. With it focused, the
arrow key that points away from the pane SHALL widen it and the other SHALL
narrow it, by 16 pixels from the width it is drawn at, within the same bounds as
a drag, and SHALL set the chosen width. The thread panel's separator SHALL
belong to the panel, so that Escape on it closes the thread, and opening a
thread SHALL NOT focus it.

#### Scenario: Closing the thread from its separator

- **WHEN** the thread panel's separator has focus and the user presses Escape
- **THEN** the thread panel closes

#### Scenario: The separator goes away while focused

- **WHEN** the thread panel's separator has focus and the bot tab narrows so
  that the panel covers the chat
- **THEN** the thread panel has focus, and Escape closes it

#### Scenario: Resizing with the keyboard

- **WHEN** the user focuses the thread panel's separator and presses Arrow Left,
  and focuses the Sessions list's separator and presses Arrow Right
- **THEN** each pane is 16 pixels wider and that is its chosen width

#### Scenario: A cancelled drag changes nothing

- **WHEN** the user drags a separator and the drag is cancelled before release
- **THEN** the pane returns to its width from before the drag and the chosen
  width is unchanged

### Requirement: Bot side pane width bounds

A width the user sets SHALL be between 300 and 720 pixels for the thread panel,
240 and 560 for the Sessions and Memories lists, and 260 and 720 for the Files
preview. Until the user sets one, the chosen widths SHALL be 400, 340 and 360
pixels. A pane beside another column SHALL be drawn at its chosen width reduced
so that the column beside it keeps at least 420 pixels, and never narrower than
its minimum; where both cannot fit, the pane is drawn at its minimum and the
column beside it takes what is left. A remembered width outside its bounds SHALL be drawn
within them. Drawing narrower SHALL NOT change the chosen width.

#### Scenario: The width is bounded

- **WHEN** the user drags the thread panel's separator past 720 pixels, or to
  less than 300, in a bot tab 1,400 pixels wide
- **THEN** the panel stops at 720 or 300 pixels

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

### Requirement: Bot side panes without room to resize

A thread panel that covers the chat SHALL have no resize separator. When the
window is 860 pixels wide or narrower, the Sessions and Memories lists SHALL be
drawn at 44% of their row, the Files preview SHALL be hidden, and none of them
SHALL have a resize separator. A pane whose row leaves it only its minimum width
SHALL have no resize separator. The chosen width SHALL be unchanged.

#### Scenario: Thread panel over the chat

- **WHEN** a bot tab is 800 pixels wide and the user opens a thread
- **THEN** the panel covers the chat and there is no resize separator

#### Scenario: Narrow window on Sessions

- **WHEN** the window is 800 pixels wide and the user opens a bot's Sessions
- **THEN** the list takes 44% of its row and there is no resize separator

### Requirement: Bot side pane widths are remembered on the device

The thread panel and the Files preview SHALL each have one chosen width, and the
Sessions and Memories lists SHALL share one. Each SHALL be shared by every bot
tab, kept apart from the Bots rail's width and from each other, remembered on
the device, and never stored on the server.

#### Scenario: Shared by every bot

- **WHEN** the user widens the thread panel to 500 pixels in one bot's Chat and
  opens a thread in another bot's Chat with room for it
- **THEN** that panel is drawn 500 pixels wide

#### Scenario: Sessions and Memories share a width

- **WHEN** the user widens the Sessions list to 400 pixels and opens Memories
- **THEN** the Memories list is drawn 400 pixels wide

#### Scenario: Apart from the context rail

- **WHEN** the user widens the thread panel to 500 pixels and closes the thread
- **THEN** the context rail is drawn at its own chosen width

#### Scenario: The width survives a relaunch

- **WHEN** the user sets the thread panel to 500 pixels and relaunches Terminay
  on that device
- **THEN** the thread panel's chosen width is 500 pixels
