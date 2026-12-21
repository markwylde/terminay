## MODIFIED Requirements

### Requirement: Bot settings tab

A bot's settings SHALL open as a Home tab of their own in the Bots section, one per bot per device; opening it again SHALL bring the open one forward. This tab is the bot's Configure view. Its title SHALL be the bot's name followed by "settings", shown with the bot's avatar. It SHALL show the bot's header and Configure's places: Profile, Agent, Environment, Memories, Bookmarks, Triggers, Workflows, and Sessions; Bookmarks only when the bot's server keeps bookmarks (bot-bookmarks), with its count beside it as Memories, Triggers and Sessions show theirs, and Workflows only when it keeps workflows, with how many are unfinished beside it (bot-workflows). From 600px it SHALL open on Profile the first time; it SHALL keep its chosen place as Home tabs keep their state. It SHALL NOT acknowledge the bot's posts.

Every way into a bot's settings SHALL open this tab, at the place it names when it names one: the bot menu's Bot settings, the context rail's shortcuts, including Bookmarks and Workflows, Chat's links to a setting, a trigger or the memory index, Chat's link to sign in, a new bot, and a Needs you entry for one of the bot's sessions. A link in the settings tab to a message or to Chat SHALL bring the bot's tab forward, showing that message.

#### Scenario: Opening Bot settings

- **WHEN** a user chooses Bot settings from a bot tab's menu
- **THEN** a Home tab titled with the bot's name and "settings" opens beside the bot tab, showing Profile, and the bot tab stays open showing its chat

#### Scenario: Opening it again

- **WHEN** a bot's settings tab is open on Triggers behind another tab and the user chooses Bot settings again
- **THEN** that tab comes forward on Triggers and no second settings tab opens

#### Scenario: A rail shortcut names a place

- **WHEN** a user presses Files in a bot tab's context rail
- **THEN** the bot's settings tab comes forward on Environment showing Files

#### Scenario: A session from Needs you

- **WHEN** a user opens a Needs you entry for one of a bot's sessions
- **THEN** the bot's settings tab comes forward on Sessions with that session selected

#### Scenario: Back to the chat

- **WHEN** a user in a bot's settings tab opens a session's message in Chat
- **THEN** the bot's tab comes forward with that message in view

#### Scenario: Bookmarks from the context rail

- **WHEN** a user presses Bookmarks in the Shortcuts of a bot tab's context rail
- **THEN** the bot's settings tab comes forward on Bookmarks, listing that bot's bookmarks

#### Scenario: Opening a bookmark from settings

- **WHEN** a user activates a bookmark in the bot's settings tab
- **THEN** the bot's tab comes forward with that message in view and highlighted

#### Scenario: Workflows from the context rail

- **WHEN** a bot's settings tab is open on Triggers and the user presses Workflows in the Shortcuts of the bot tab's context rail
- **THEN** that settings tab comes forward on Workflows and no second settings tab opens
