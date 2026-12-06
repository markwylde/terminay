## ADDED Requirements

### Requirement: Bots section views

The Bots section SHALL be a collection page offering **Grid** and **List**, opening in Grid. Its search and bot filter SHALL apply to both views, and its rail SHALL be shown beside either.

List SHALL show the bots under Bot, Status, Last session and Next trigger headings, one row per bot:

- its avatar;
- its name, with its agent and model, and its server when more than one is attached;
- its status in words;
- its latest session;
- its next trigger.

Each row SHALL end in a More menu offering Chat, Configure, and Enable bot or Disable bot. Pressing a row's name SHALL open the bot's chat. List SHALL end with no New bot card; the header's New bot remains.

#### Scenario: Bots as a list
- **WHEN** a user switches the Bots section to List
- **THEN** each bot is one row with its name, status, latest session and next trigger, and the rail is still shown

#### Scenario: Opening a bot from its row
- **WHEN** a user presses Bird's name in List
- **THEN** Bird's tab opens on Chat

#### Scenario: Default view
- **WHEN** a device opens the Bots section for the first time
- **THEN** the bots are cards in Grid

## MODIFIED Requirements

### Requirement: The Bots section shows a card for each bot
In the Bots section from 600px, while Grid is shown, each bot SHALL have a card of its own in a grid that fills the pane and wraps. The card SHALL show the bot's avatar, name, agent, status, machine state, description, latest session and next trigger, with Enable bot or Disable bot, Chat and Configure as named buttons. Pressing the avatar or name SHALL open the bot's chat. A New bot card SHALL follow the bots. The search card, with the bot filter, SHALL be the first row above the bots.

#### Scenario: Opening a bot from its card
- **WHEN** a user presses Bird's name on its card
- **THEN** Bird's tab opens on Chat

#### Scenario: Disabling a bot from its card
- **WHEN** a user presses Disable bot on Bird's card
- **THEN** Bird is turned off, its card says Stopped, turned off, and the button reads Enable bot
