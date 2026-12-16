## ADDED Requirements

### Requirement: Sessions and Memories show one level at a time on a narrow page

When a bot tab's page is under 600 pixels wide, Sessions and Memories SHALL show
their list alone until a session or memory is opened, then that item alone. The
bot's header SHALL then show a back link naming the place beside the item's
title, and the item's actions SHALL stay available. From 600 pixels the list and
the item SHALL sit side by side, with the first item open.

#### Scenario: Opening a session on a phone

- **WHEN** a bot tab's page is 390 pixels wide and the user presses a session in
  Sessions
- **THEN** the session is shown without the list, and the header reads
  "Sessions" as a back link beside the session's title

#### Scenario: Going back to the list

- **WHEN** a session is open on a 390-pixel page and the user presses the
  "Sessions" back link
- **THEN** the list is shown, with its search and filters as they were left

#### Scenario: Nothing opened yet

- **WHEN** the user opens Memories on a 390-pixel page
- **THEN** the list of memories fills the page and no memory is shown

#### Scenario: Widening the page

- **WHEN** a memory is open on a 390-pixel page and the page widens to 800
  pixels
- **THEN** the list and that memory are side by side

### Requirement: The bot Files list folds on a narrow pane

When the Files list is under 560 pixels wide, each entry SHALL be drawn as its
name over one line of its size and when it changed, with its actions at the end
of the row, and no column headings SHALL be shown. From 560 pixels the entries
SHALL be drawn in columns under headings. The list SHALL NOT scroll sideways at
either width.

#### Scenario: Files on a phone

- **WHEN** a bot's Files is shown in a list 358 pixels wide
- **THEN** a file shows its name on one line, its size and age on the next, and
  its More button at the end of the row, with no sideways scroll

#### Scenario: Files in a wide pane

- **WHEN** a bot's Files list is 700 pixels wide
- **THEN** Name, Size and Changed are columns under their headings

## MODIFIED Requirements

### Requirement: Bots rail in a narrow window

When its page is under 600 pixels wide, the Bots section's rail SHALL be
stacked under the bot cards at full width, and a bot tab's context rail SHALL
be hidden. The page's own width SHALL decide, whatever the window's is. Neither
SHALL have a resize separator or anything to reach with Tab for resizing. The
chosen width SHALL be unchanged.

#### Scenario: A narrow window on the Bots section

- **WHEN** the Bots section is drawn on a page 560 pixels wide
- **THEN** the rail is under the bot cards and there is no resize separator

#### Scenario: A narrow window on a bot tab

- **WHEN** a bot tab's page is 560 pixels wide and the user opens it in Chat
  mode
- **THEN** the context rail is not shown and there is no resize separator

#### Scenario: A narrow bot tab in a wide window

- **WHEN** a bot tab is 560 pixels wide beside another Home tab in a
  1,600-pixel window
- **THEN** its context rail is not shown

### Requirement: Bot side panes without room to resize

A thread panel SHALL cover the chat when its bot tab is under 600 pixels wide.
When a bot tab's page is under 600 pixels wide, a file's preview SHALL take the
file list's place until it is closed. A pane that covers or replaces its
neighbour, and a pane whose row leaves it only its minimum width, SHALL have no
resize separator. The chosen width SHALL be unchanged.

#### Scenario: Thread panel over the chat

- **WHEN** a bot tab is 800 pixels wide and the user opens a thread
- **THEN** the panel covers the chat and there is no resize separator

#### Scenario: Narrow window on Sessions

- **WHEN** a bot tab's page is 560 pixels wide and the user opens the bot's
  Sessions
- **THEN** the list takes the whole row and there is no resize separator

#### Scenario: A preview on a narrow page

- **WHEN** a bot tab's page is 560 pixels wide and the user opens a file in
  Files
- **THEN** the preview is shown in place of the list, and Close brings the list
  back
