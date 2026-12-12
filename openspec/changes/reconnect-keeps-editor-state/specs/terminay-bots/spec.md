## ADDED Requirements

### Requirement: A reconnect keeps bot tabs as they were
When a server's connection is replaced or drops while the server stays attached, its bots and what was read about them SHALL stay on show until the new connection answers, then be replaced by its answers. A bot tab SHALL NOT fall back to "Loading bot" meanwhile, so its chat draft, unsaved memory edits and open trigger editor are kept. A bot SHALL be treated as deleted only when a list read on the new connection omits it.

#### Scenario: A chat draft through a link blip
- **WHEN** a person has a draft in a bot's message box and the server's connection is replaced
- **THEN** the bot tab stays on show with the draft while the new connection reads the bot list, and after

#### Scenario: The link drops and comes back
- **WHEN** the server stays attached but has no connection for a moment
- **THEN** the bot stays listed and its tab stays on show

#### Scenario: Chat keeps its messages and thread
- **WHEN** a bot's chat shows its messages with a thread open, and the connection is replaced
- **THEN** the messages and the open thread stay on show while the chat re-reads over the new connection

#### Scenario: An unsent message survives
- **WHEN** a message in the outbox has not been stored by the server, or failed, and the connection is replaced
- **THEN** it stays in the chat, and is sent or retried over the new connection

#### Scenario: A new memory keeps its text
- **WHEN** a person is writing a new memory and the connection is replaced
- **THEN** the memory's title and text stay as typed

#### Scenario: A bot deleted while disconnected
- **WHEN** a bot was deleted on another client while this device was reconnecting
- **THEN** its tab closes once the new connection's bot list no longer names it
