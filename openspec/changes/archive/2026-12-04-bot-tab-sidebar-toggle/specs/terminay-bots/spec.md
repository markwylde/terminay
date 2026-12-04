## ADDED Requirements

### Requirement: Bot tab sidebar toggle

A bot tab's header SHALL offer a sidebar toggle while it shows Chat on a page
600 pixels wide or wider with no thread open. The toggle SHALL sit at the
trailing end of the header's actions, after the Chat and Configure switch, and
SHALL be reachable with Tab. It SHALL be the bare panel-right icon, named
"Toggle sidebar" to assistive technology and in its tooltip, and SHALL be
pressed while the context rail is shown.

#### Scenario: The toggle beside Configure

- **WHEN** a user opens a bot tab in Chat mode on a page 1280 pixels wide
- **THEN** the header's last action is a pressed "Toggle sidebar" button after the Chat and Configure switch, reachable with Tab

#### Scenario: No toggle in Configure

- **WHEN** a user switches a bot tab to Configure
- **THEN** the header shows no sidebar toggle

#### Scenario: No toggle on a narrow page

- **WHEN** a bot tab in Chat mode is on a page narrower than 600 pixels
- **THEN** the header shows no sidebar toggle and its menu offers none

### Requirement: Hiding a bot tab's context rail

Pressing the sidebar toggle while the context rail is shown SHALL hide the
rail and its resize separator, and the chat column SHALL take the freed width.
Pressing it while the rail is hidden SHALL show the rail at its chosen width.
A hidden rail SHALL have nothing reachable with Tab.

#### Scenario: Hiding the context rail

- **WHEN** a user presses "Toggle sidebar" while the context rail is shown
- **THEN** the context rail and its resize separator are gone, the chat column fills the row, and the toggle is not pressed

#### Scenario: Showing the context rail again

- **WHEN** the user presses "Toggle sidebar" while the context rail is hidden
- **THEN** the context rail is shown at its chosen width and the toggle is pressed

### Requirement: Bot tab sidebar toggle and threads

Opening a thread SHALL show its thread panel whether the context rail is shown
or hidden. While a thread is open the header SHALL show no sidebar toggle; the
thread panel closes with its own Close. Closing the thread SHALL show the
context rail if it is chosen to be shown, and leave the chat column filling
the row if it is chosen to be hidden.

#### Scenario: A thread opens with the rail hidden

- **WHEN** the context rail is hidden and the user opens a message's thread
- **THEN** the thread panel is shown beside the chat and the header shows no sidebar toggle

#### Scenario: Closing the thread keeps the choice

- **WHEN** the context rail is hidden, the user opens a thread, and then closes it
- **THEN** the context rail stays hidden and the sidebar toggle is back, not pressed

### Requirement: Bot tab sidebar choice is remembered on the device

Whether a bot tab's context rail is shown SHALL be one choice, remembered on
the device, shared by every bot tab, and never stored on the server. A device
that has made no choice, or whose stored choice cannot be read, SHALL show
the rail. Changing the choice SHALL change every open bot tab that shares the
device's remembered view state, in every such window, as the remembered pane
widths do.

#### Scenario: The choice follows to another bot

- **WHEN** the user hides the context rail in one bot's tab and opens another bot's tab in Chat mode
- **THEN** that tab's context rail is hidden and its toggle is not pressed

#### Scenario: Another window follows

- **WHEN** two windows on one device that share its remembered view state show bot tabs in Chat mode and the user hides the context rail in one
- **THEN** the other window's context rail is hidden too

#### Scenario: The choice survives a relaunch

- **WHEN** the user hides the context rail and relaunches Terminay on that device
- **THEN** a bot tab in Chat mode opens with its context rail hidden

#### Scenario: A device with no readable choice

- **WHEN** a device has never pressed the toggle, or its stored choice is not one it can read, and opens a bot tab in Chat mode
- **THEN** the context rail is shown and the toggle is pressed

## MODIFIED Requirements

### Requirement: Bot tabs

A bot tab SHALL be a Home tab that belongs to the Bots section. Its title SHALL be the bot's name, shown with its avatar. It SHALL offer two modes:

- **Chat**: the bot's conversation, with a context rail the user can hide. The rail shows a live view-only thumbnail of the bot's desktop, the bot's recent sessions, its upcoming trigger firings, and shortcuts to Files, Shell, and Desktop.
- **Configure**: the tabs Profile, Agent, Environment, Memories, Triggers, and Sessions.

The context rail SHALL be shown only in Chat mode. A bot tab SHALL keep its mode, its chosen configure tab, unsent text, and scroll position, as Home tabs keep their state. Renaming a bot SHALL retitle its tab. Deleting a bot SHALL close its tab on every device. A bot that has just been created SHALL open on Configure › Agent, where it chooses its sign-in. Chat's way to sign in a bot that is not signed in SHALL open Configure › Agent.

#### Scenario: Switching modes

- **WHEN** a user switches a bot tab that has not shown Configure before from Chat to Configure
- **THEN** the configure tabs are shown with Profile in front, and the context rail is hidden

#### Scenario: Unsent message kept

- **WHEN** a user types a message into a bot's chat without sending it, opens another Home tab, and returns
- **THEN** the message is still in the composer as typed

#### Scenario: Bot deleted elsewhere

- **WHEN** a bot is deleted from another device while its tab is open
- **THEN** the tab closes and the device shows that the bot was deleted

#### Scenario: A new bot opens on Agent

- **WHEN** a user creates a bot
- **THEN** its tab opens on Configure with the Agent tab in front, showing its Sign-in

#### Scenario: Signing in from Chat

- **WHEN** a bot that is not signed in offers a way to sign in from Chat, and the user follows it
- **THEN** the tab shows Configure › Agent

### Requirement: Bots rail in a narrow window

When the page the Bots section or a bot tab is drawn on is narrower than 600
pixels, the Bots section's rail SHALL be stacked under the bot cards at full
width, and a bot tab's context rail SHALL be hidden. Neither SHALL have a
resize separator or anything to reach with Tab for resizing. The chosen width
SHALL be unchanged.

#### Scenario: A narrow window on the Bots section

- **WHEN** the Bots section is drawn on a page 560 pixels wide
- **THEN** the rail is under the bot cards and there is no resize separator

#### Scenario: A narrow window on a bot tab

- **WHEN** a bot tab in Chat mode is drawn on a page 560 pixels wide
- **THEN** the context rail is not shown and there is no resize separator
