## MODIFIED Requirements

### Requirement: Bot menu

A bot's header SHALL end with one settings button, a bare cog icon named "Bot menu" to assistive technology and in its tooltip, at every width. It SHALL open a menu joined to the button, as a sheet on a phone. In a bot tab the menu SHALL offer, in order: Bot settings; Clear all unreads; Hide tool calls, or Show tool calls while tool calls are hidden; Stop all sessions; Disable bot, or Enable bot while the bot is turned off, after a line and only when the server can change a bot's availability; and Clear chat…, last, after a line, only while the chat has messages. In a bot settings tab it SHALL offer Chat in place of Bot settings, then Stop all sessions and Disable bot or Enable bot as above. Clear all unreads SHALL be unavailable, saying "Nothing is unread", when nothing is unread; Stop all sessions SHALL be unavailable, saying "No session is running", when no session is active. Stop all sessions SHALL stop every active session of the bot without asking first, as each session's Stop does. Clear chat… SHALL ask for confirmation as Clear chat does. The menu SHALL be operable from the keyboard, SHALL close when an item is chosen, on Escape, or on a press outside it, and SHALL return focus to its button when closed with Escape.

#### Scenario: The bot tab's menu

- **WHEN** a user opens the bot menu in a bot tab whose chat has messages, on a server that can change availability
- **THEN** it offers Bot settings, Clear all unreads, Hide tool calls, Stop all sessions, Disable bot, and Clear chat… last after a line

#### Scenario: The settings tab's menu

- **WHEN** a user opens the bot menu in a bot's settings tab
- **THEN** it offers Chat, Stop all sessions, and Disable bot, and choosing Chat brings the bot's tab forward

#### Scenario: Stopping every session

- **WHEN** a bot has two active sessions and the user chooses Stop all sessions
- **THEN** both sessions stop and the header no longer counts any active

#### Scenario: Nothing to stop

- **WHEN** a user opens the bot menu while no session is active
- **THEN** Stop all sessions is unavailable and says "No session is running"

#### Scenario: Nothing unread

- **WHEN** a user opens the bot menu in a chat with no unread divider and no thread marked new
- **THEN** Clear all unreads is unavailable and says "Nothing is unread"

#### Scenario: Clearing the chat asks first

- **WHEN** a user chooses Clear chat… from the bot menu
- **THEN** a confirmation asks before the message log is cleared

#### Scenario: Disabling from the menu

- **WHEN** a user chooses Disable bot from the bot menu
- **THEN** the bot is turned off, the header shows Stopped, turned off, and the menu offers Enable bot

#### Scenario: Server without bot availability

- **WHEN** a user opens the bot menu on a server that cannot change a bot's availability
- **THEN** the menu offers neither Disable bot nor Enable bot
