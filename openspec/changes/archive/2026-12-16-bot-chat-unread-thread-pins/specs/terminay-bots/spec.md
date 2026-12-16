## ADDED Requirements

### Requirement: Unread thread pins

Each loaded top-level thread marked new on this device SHALL show its reply bar as a one-line pin under its root, in root order. A pin whose root is in view SHALL sit under it. A pin whose root is above the view SHALL stay flush at the message area's top edge, below earlier roots' pins; one whose root is below SHALL stay at the bottom edge above the composer, above later roots' pins. With no thread marked new, no pin SHALL be drawn.

#### Scenario: Pins above and below

- **WHEN** threads under messages A, B and C are marked new, and the user has scrolled so A is above the view, B is in view and C is below it
- **THEN** A's pin is at the top of the message area, B's reply bar is under B marked new, and C's pin is at the bottom above the composer

#### Scenario: Scrolling to a pinned message

- **WHEN** A's pin is at the top of the message area and the user scrolls up until A is in view
- **THEN** A's pin shows as A's reply bar, marked new, under A

#### Scenario: Top pins stack in order

- **WHEN** threads under A and B are marked new and both messages are above the view, A before B
- **THEN** A's pin is at the top edge and B's pin is directly beneath it

#### Scenario: Bottom pins stack in order

- **WHEN** threads under A and B are marked new and both messages are below the view, A before B
- **THEN** B's pin is at the bottom edge above the composer and A's pin is directly above it

#### Scenario: No new threads

- **WHEN** no thread in Chat has a reply this device has not read
- **THEN** no pin is shown at either edge

#### Scenario: A reply read as it arrives

- **WHEN** the user is reading at the bottom of Chat and the bot replies in a thread
- **THEN** that thread is not marked new and no pin is shown for it

### Requirement: A stuck pin says which message

A pin stuck at either edge SHALL span the message area and show, on one line: its root's author, its root's time, the start of its root's text on one line with an ellipsis where it is cut, the reply count marked new, and an arrow toward the root, pointing up at the top edge and down at the bottom edge. A root with no text SHALL show what it carries instead, such as "Image" or "2 files". A stuck pin SHALL have an opaque ground, so messages scrolling beneath it never show through.

#### Scenario: A stuck pin at the top

- **WHEN** a thread marked new hangs off the user's message "Your nightly docs update trigger left the PR in a bad state", sent at 09:57, and its pin is stuck at the top
- **THEN** the pin shows "You", "09:57", the message's text cut to one line, the reply count with "new", and an arrow pointing up

#### Scenario: A stuck pin at the bottom

- **WHEN** a thread marked new hangs off a bot message below the view
- **THEN** its pin at the bottom shows the bot's name and an arrow pointing down

#### Scenario: A root of only an image

- **WHEN** the root of a thread marked new is an image with no text and its pin is stuck
- **THEN** the pin's text reads "Image"

### Requirement: Pressing an unread thread pin

Pressing a pin, stuck or not, SHALL open its thread as activating its reply bar does, leaving the thread composer unfocused. Pressing a stuck pin SHALL also bring its root into view clear of the pins still stuck at either edge. Opening a thread by any means SHALL stop it being marked new on this device, so its pin becomes a plain reply bar.

#### Scenario: Pressing a top pin

- **WHEN** the user presses a pin stuck at the top for message A
- **THEN** A scrolls into view below any other stuck pins, A's thread opens beside the chat, and A's reply bar is no longer marked new

#### Scenario: Pressing a bottom pin

- **WHEN** the user presses a pin stuck at the bottom for message C while another pin is stuck below it
- **THEN** C and its reply bar scroll into view above the remaining bottom pins, and C's thread opens

#### Scenario: Opening the thread another way

- **WHEN** A's pin is stuck at the top and the user opens A's thread from A's message menu
- **THEN** A's pin is no longer drawn at the top

### Requirement: Unread thread count is announced

Whenever the number of threads marked new in Chat changes, the chat SHALL politely announce it to assistive technology: "1 thread with new replies" or "N threads with new replies". When none is left, it SHALL announce nothing further.

#### Scenario: Two threads, then one

- **WHEN** Chat opens with two threads marked new and the user then opens one
- **THEN** assistive technology is told "2 threads with new replies", then "1 thread with new replies"

### Requirement: Your messages hang as a tinted row

In Chat and in the thread panel, each of the user's messages SHALL have a tinted background running the full width of the transcript. A bot's message, from this bot or another, SHALL have none. Every message SHALL start on the same line whoever wrote it. The user's avatar SHALL have the size and shape of a bot's picture avatar and show a person mark. Each message SHALL show its own avatar, author name and time, never grouped under a previous message's header.

#### Scenario: Both voices on one ruler

- **WHEN** a chat holds a message from the user followed by one from the bot
- **THEN** the user's message has a full-width tint and a person avatar, the bot's has no tint, and both texts start the same distance from the left edge

#### Scenario: Two messages in a row from one author

- **WHEN** the bot posts two top-level messages in a row
- **THEN** each shows the bot's avatar, its name and its own time

#### Scenario: Another bot posts

- **WHEN** another bot posts in this bot's chat
- **THEN** its message shows that bot's own avatar and name and has no tint

### Requirement: A message's avatar sits on its header line

Each message's avatar in Chat and the thread panel SHALL be centred on its header line, whose name and time share one baseline. With a mouse the line SHALL be as tall as the avatar; on touch, where More sits on it, a touch target tall.

#### Scenario: With a mouse

- **WHEN** a message is shown with a mouse
- **THEN** its avatar's centre is level with its name's

#### Scenario: On a phone

- **WHEN** a message is shown on a phone, with More at the end of its header line
- **THEN** its avatar's centre is still level with its name's, not with the top of the row

### Requirement: Message hover toolbar

A message in Chat or the thread panel SHALL show a toolbar while the pointer is over it, while keyboard focus is within it, or while its menu is open. The toolbar SHALL sit on the message's top edge, toward its end, as a tab in the message's opaque hover fill, joined to it with no gap or line, never covering the message's own text. Where the area above the message is not in view, the toolbar SHALL sit just inside the message's top edge, at the end of its header line.

#### Scenario: Hovering a message

- **WHEN** the user points at a top-level bot message in Chat
- **THEN** a tab with Reply and More shows on its top edge in its hover fill, and its text is not covered

#### Scenario: Keyboard focus shows the toolbar

- **WHEN** the user moves keyboard focus into a message
- **THEN** its toolbar shows and the message shows the accent ring

#### Scenario: The first message under the header

- **WHEN** the user points at a message whose top edge is at the top of the message area
- **THEN** its toolbar shows inside the message at the end of its header line, not cut off

### Requirement: The toolbar on touch

On a device without hover, every message in Chat and the thread panel SHALL always show its **More** button at the end of its header line, its menu holding every action the toolbar offers, so no action waits on hover (rule 24).

#### Scenario: Touch

- **WHEN** the chat is shown on a phone
- **THEN** every message shows More at the end of its header line without being pressed first

### Requirement: The toolbar's actions

A top-level message in Chat SHALL offer **Reply** (named "Reply in thread" to assistive technology) and **More**; the thread's root and replies SHALL offer **Quote** and **More**. Quote SHALL be omitted for a message without text, and SHALL quote a selection lying wholly inside the message, as the menu's Quote does. More SHALL open the message's right-click menu, joined to More as one shape (rule 27), or as a sheet on a narrow window.

#### Scenario: More opens the message menu

- **WHEN** the user presses More on their own top-level message
- **THEN** a menu with Quote, Reply in thread, Edit message and Delete message opens joined to More, and the message keeps its hover fill and toolbar while it is open

#### Scenario: A reply's toolbar

- **WHEN** the user points at a reply in the thread panel
- **THEN** its toolbar shows Quote and More, and no Reply

#### Scenario: Quote from the toolbar

- **WHEN** the user selects a phrase inside a reply and presses its Quote
- **THEN** the phrase is quoted into the thread composer's draft

#### Scenario: A message with no text

- **WHEN** the user points at a message that is only an attachment
- **THEN** its toolbar offers no Quote

### Requirement: Message fill, selection and focus ring

A message whose menu is open, or whose thread is open in the thread panel, SHALL keep its hover fill. While the user drag-selects text in a transcript, no toolbar SHALL show. A message SHALL show the accent ring only when it has keyboard focus.

#### Scenario: Open thread keeps the fill

- **WHEN** the thread panel is open for message A and the pointer is elsewhere
- **THEN** A keeps its hover fill and shows no toolbar

#### Scenario: Selecting text

- **WHEN** the user presses in a message's text and drags across it and the message above
- **THEN** no toolbar shows until the button is released

#### Scenario: Pointer press does not draw the ring

- **WHEN** the user clicks in a message
- **THEN** the message shows no accent ring, and its toolbar goes when the pointer leaves

## MODIFIED Requirements

### Requirement: Clearing all unreads

Clear all unreads, from the bot menu, SHALL move this device's read position for the bot to the latest message this view has observed, so no unread divider, no new reply bar and no unread thread pin is shown. It SHALL also acknowledge the bot's posts through that message for every client, so the bot's notification clears wherever no later post remains. It SHALL NOT change the message log.

#### Scenario: Clearing unreads

- **WHEN** a chat shows an unread divider and two threads marked new, and the user chooses Clear all unreads
- **THEN** the divider and the new marks go, no unread thread pin is left at either edge, and the bot's notification clears on every device

## REMOVED Requirements

### Requirement: Unread threads band

**Reason**: A count of threads with new replies doesn't say which messages they belong to. Each such thread now pins its own reply bar to the edge of the message area until its message is reached.
**Migration**: Use "Unread thread pins". Pressing a pin opens its thread, as pressing the band's words did. Clear all unreads stays in the bot menu.
