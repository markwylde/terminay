## ADDED Requirements

### Requirement: Bots section views

The Bots section SHALL be a collection page offering **Grid** and **List**, opening in Grid. Its search and Filter SHALL apply to both views, and the bots SHALL take the section's full width in either.

List SHALL show the bots under Bot, Status, Last session and Next trigger headings, one row per bot:

- its avatar;
- its name, with its agent and model, and its server when more than one is attached;
- its status in words;
- its latest session;
- its next trigger.

Each row SHALL end in a More menu offering Chat, Configure, and Enable bot or Disable bot. Pressing a row's name SHALL open the bot's chat. List SHALL end with no New bot card; the header's New bot remains.

#### Scenario: Bots as a list
- **WHEN** a user switches the Bots section to List
- **THEN** each bot is one row with its name, status, latest session and next trigger

#### Scenario: Opening a bot from its row
- **WHEN** a user presses Bird's name in List
- **THEN** Bird's tab opens on Chat

#### Scenario: Default view
- **WHEN** a device opens the Bots section for the first time
- **THEN** the bots are cards in Grid

### Requirement: Container engine in Settings

Settings SHALL offer a **Bots** category, under Automation, for each server place that runs bots. It SHALL show the server's container engine: which engine is in use (Docker or Podman), whether it is available, how many bot containers are running, and whether the image is built and current, with Check again and the image's build details.

#### Scenario: Reading the engine
- **WHEN** a user opens Settings › Bots for the server Bird runs on
- **THEN** it says the engine is Docker and available, two of three bot containers are running, and the image is built and current

#### Scenario: A device place
- **WHEN** a user picks This device in Settings
- **THEN** no Bots category is offered

### Requirement: The Bots section speaks of the engine only when it needs attention

The Bots section SHALL show a banner about the container engine only while the engine is unavailable, its state cannot be read, or the bot image is not built or its build failed. The banner SHALL say which, and SHALL offer Open settings, which opens Settings › Bots for that server, and Check again. While the engine and image are fine, the section SHALL say nothing about the engine.

#### Scenario: Engine stopped
- **WHEN** Docker is not running on the server
- **THEN** the Bots section shows a banner saying the container engine is unavailable, with Open settings and Check again

#### Scenario: Engine fine
- **WHEN** the engine is available and the image is built
- **THEN** the Bots section shows no engine banner

## MODIFIED Requirements

### Requirement: Bots section

The Bots section of Home SHALL present every bot on the attached servers as a fleet dashboard. Each bot SHALL appear as a card showing:

- its avatar, name, description, agent, and model;
- its environment state;
- its activity: working, needs you, queued, idle, or stopped;
- its latest session;
- its next trigger.

The dashboard's Filter SHALL offer Working, Needs you and Stopped, each with how many bots it would show. Its header SHALL name how many bots wait on the user when any do, as a link that turns Needs you on. A bot that waits on the user SHALL say Needs you as a link that opens its oldest waiting session in its bot's settings tab.

Activating a card SHALL open that bot's tab, or bring it to the front if it is already open. The section SHALL offer to create a bot. Cards SHALL update live while the section is shown.

#### Scenario: Opening a bot

- **WHEN** a user activates the Bird card and no Bird tab is open
- **THEN** a Home tab titled Bird opens in front

#### Scenario: Bot tab already open

- **WHEN** a user activates the Bird card while a Bird tab is open behind another tab
- **THEN** that tab comes to the front and no second Bird tab opens

#### Scenario: Live state

- **WHEN** a bot's session starts while the Bots section is shown
- **THEN** that bot's card shows working without the user leaving the section

#### Scenario: Needs you

- **WHEN** a bot's session waits on a permission decision
- **THEN** the header reads "1 needs you", the bot's card says Needs you, and activating that opens the bot's settings tab on that session

### Requirement: Resizable Bots rail

The context rail on the right of a bot tab in Chat mode SHALL offer a resize separator on its left edge that looks and behaves like the Pull Requests and Issues preview separator. Dragging it SHALL resize the rail as the pointer moves, and releasing SHALL set the chosen width. A drag SHALL start from the width the rail is drawn at; a cancelled drag, or a press that does not move, SHALL leave the chosen width unchanged.

#### Scenario: Dragging the rail wider

- **WHEN** the rail is 300 pixels wide and the user drags its separator 100 pixels to the left
- **THEN** the rail grows with the pointer and after release it is 400 pixels wide

#### Scenario: A cancelled drag changes nothing

- **WHEN** the user drags the separator and the drag is cancelled before release
- **THEN** the rail returns to its width from before the drag and the chosen width is unchanged

#### Scenario: A press without a move changes nothing

- **WHEN** the user presses and releases the separator without moving
- **THEN** the chosen width is unchanged

### Requirement: Bots rail in a narrow window

When the page a bot tab is drawn on is narrower than 600 pixels, its context rail SHALL be hidden, with no resize separator or anything to reach with Tab for resizing. The chosen width SHALL be unchanged.

#### Scenario: A narrow window on the Bots section

- **WHEN** the Bots section is drawn on a page 560 pixels wide
- **THEN** the bots take the page's width and there is no rail and no resize separator

#### Scenario: A narrow window on a bot tab

- **WHEN** a bot tab's page is 560 pixels wide and the user opens it in Chat
  mode
- **THEN** the context rail is not shown and there is no resize separator

#### Scenario: A narrow bot tab in a wide window

- **WHEN** a bot tab is 560 pixels wide beside another Home tab in a
  1,600-pixel window
- **THEN** its context rail is not shown

### Requirement: Bots rail width is remembered on the device

Every bot tab SHALL share one chosen context rail width, remembered on the device and never stored on the server.

#### Scenario: One chosen width everywhere

- **WHEN** the user widens one bot tab's context rail to 400 pixels and then opens another bot tab in Chat mode whose area has room for it
- **THEN** that bot tab's context rail is drawn 400 pixels wide

#### Scenario: The width survives a relaunch

- **WHEN** the user sets the rail to 400 pixels and relaunches Terminay on that device
- **THEN** the chosen width is 400 pixels

### Requirement: The Bots section shows a card for each bot

In the Bots section from 600px, while Grid is shown, each bot SHALL have a card of its own in a grid that fills the pane and wraps. The card SHALL show the bot's avatar, name, agent, status, machine state, description, latest session and next trigger, with Enable bot or Disable bot, Chat and Configure as named buttons. Pressing the avatar or name SHALL open the bot's chat. A New bot card SHALL follow the bots.

#### Scenario: Opening a bot from its card
- **WHEN** a user presses Bird's name on its card
- **THEN** Bird's tab opens on Chat

#### Scenario: Disabling a bot from its card
- **WHEN** a user presses Disable bot on Bird's card
- **THEN** Bird is turned off, its card says Stopped, turned off, and the button reads Enable bot
