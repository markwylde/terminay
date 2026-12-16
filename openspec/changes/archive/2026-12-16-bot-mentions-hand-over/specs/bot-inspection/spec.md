## MODIFIED Requirements

### Requirement: Inspection requires the bot's own setting

Every inspection tool SHALL require the calling bot's current **Other bots** setting to be Can read them or Can read them and post. The server SHALL read the setting from the bot's current record on every call, so a change applies to running executions in both directions. With Can't see them, the tool SHALL return `forbidden` before looking up any target. The setting SHALL be independent of Terminay MCP access. A mention execution's one-thread grant (see bot-mentions) SHALL NOT make the inspection tools available. No MCP tool SHALL be able to change the setting for any bot.

#### Scenario: Setting off

- **WHEN** an execution of a bot whose Other bots setting is Can't see them calls any inspection tool, naming an existing or an unknown bot
- **THEN** the call returns `forbidden` and reveals nothing about the target

#### Scenario: Setting turned off during an execution

- **WHEN** a user changes the setting to Can't see them while an execution of that bot is running
- **THEN** the execution's next inspection call returns `forbidden`

#### Scenario: Setting turned on during an execution

- **WHEN** a user changes the setting to Can read them while an execution of that bot is running
- **THEN** the execution's next inspection call succeeds

#### Scenario: A bot tries to grant itself access

- **WHEN** an execution passes a profile field or the setting's name to any runtime tool
- **THEN** the call is refused and the setting is unchanged

#### Scenario: Ended execution

- **WHEN** a stopped or revoked execution of a permitted bot calls an inspection tool
- **THEN** the call is refused because the execution capability is no longer live

### Requirement: Inspection is strictly read-only

Inspection tools SHALL NOT post, stop, steer, replace, run, change or acknowledge anything on another bot, and SHALL NOT reach its files, memories, inbox, events, shell or desktop. An inspection call SHALL record no action in any message log. Posting in another bot's channel SHALL be possible only through `chat_post`, under the bot-message-log and bot-mentions contracts, never through an inspection tool.

#### Scenario: Reading changes nothing

- **WHEN** a permitted bot reads another bot's config, sessions, output, chats and triggers
- **THEN** the records, message logs and event sequences of both bots are unchanged
