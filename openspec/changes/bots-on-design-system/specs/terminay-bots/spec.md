## ADDED Requirements

### Requirement: Bots screens are built from shared parts in cards
The bot tab, its places, the Bots section and the New bot dialog SHALL be built from the shared parts. Each group of settings or facts SHALL have its name above a card that holds its rows, and no label, help or empty message SHALL sit on the bare page. A setting with fixed options SHALL be the shared choice, an on/off setting a switch, and text the shared field. The bots screens SHALL be dark whatever the system's colour setting.

#### Scenario: Profile on a wide tab
- **WHEN** a user opens a bot's Profile in a tab 1000px wide
- **THEN** each group is a named card as wide as the tab, with each label and its help at the start of its row and its switch or choice at the end

#### Scenario: Profile on a phone
- **WHEN** a user opens a bot's Profile in a tab 390px wide
- **THEN** each card is a band that touches both edges of the tab

#### Scenario: Choosing a model
- **WHEN** a user changes a bot's model
- **THEN** the models are offered by the shared choice, as a menu from 600px and a sheet under it

#### Scenario: A light system
- **WHEN** the system colour setting is light
- **THEN** the bot tab, its cards and the menus it opens are dark

### Requirement: The Bots section lists bots in one card
In the Bots section from 600px, each bot's card SHALL be a row of one list under column headings, with its avatar, name, status, agent and latest session, and a second line for its machine, next trigger and description. Pressing the row SHALL open the bot's chat. Chat, Configure and Enable or Disable SHALL be in the row's More menu. The filter for bots SHALL be the first row of the list.

#### Scenario: Opening a bot from its row
- **WHEN** a user presses Bird's row
- **THEN** Bird's tab opens on Chat

#### Scenario: Disabling a bot from the list
- **WHEN** a user opens the More menu on Bird's row and chooses Disable bot
- **THEN** Bird is disabled and its row says Disabled

### Requirement: Configure's places on a narrow bot tab
When a bot tab is narrower than 600px, Configure SHALL show one place at a time under a back link that names the bot. The back link SHALL lead to a list of Configure's places as rows, each with its icon and, where it has one, its count. Choosing a row SHALL open that place. A view opened inside Environment SHALL show a back link to Environment in the same row at every width.

#### Scenario: From Profile to Triggers on a phone
- **WHEN** a user on a narrow bot tab showing Profile presses the back link and then Triggers
- **THEN** the list of places is shown, and then Triggers

#### Scenario: Files inside Environment
- **WHEN** a user opens Files from Environment
- **THEN** the tabs' row shows a link back to Environment and the title Files

### Requirement: Bot states use the shared status words
A bot's activity, its machine's state and a session's state SHALL be shown with one of the shared status words and its mark: Working, Needs you, Queued, Done, Failed, Stopped, Idle or Offline. A state the word alone would lose SHALL follow it as detail. A bot or trigger that is turned off SHALL be labelled Disabled.

#### Scenario: A finished session
- **WHEN** a session completed
- **THEN** it is shown as Done

#### Scenario: A session that timed out
- **WHEN** a session timed out
- **THEN** it is shown as Failed, timed out

#### Scenario: A running machine
- **WHEN** a bot's machine is running
- **THEN** it is shown as Working
