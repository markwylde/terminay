## MODIFIED Requirements

### Requirement: Configure's places on a narrow bot tab
When a bot tab is narrower than 600px, Configure SHALL show one place at a time under a back link that names the bot. The back link SHALL lead to a list of Configure's places as rows, each with its icon and, where it has one, its count. Choosing Configure from the bot's menu while in Chat SHALL open on that list; opening a named place SHALL open that place. A view opened inside Environment SHALL show a back link to Environment in the same row at every width.

#### Scenario: From Profile to Triggers on a phone
- **WHEN** a user on a narrow bot tab showing Profile presses the back link and then Triggers
- **THEN** the list of places is shown, and then Triggers

#### Scenario: Configure opens on its places on a phone
- **WHEN** a user on a 390px bot tab in Chat chooses Configure from the bot's menu
- **THEN** the list of Configure's places is shown, with no place open

#### Scenario: A named place on a phone
- **WHEN** a user on a 390px bot tab follows a link in Chat to the bot's Triggers, or a notification opens one of its sessions
- **THEN** that place is shown, under a back link that names the bot

#### Scenario: Files inside Environment
- **WHEN** a user opens Files from Environment
- **THEN** the tabs' row shows a link back to Environment and the title Files
