## ADDED Requirements

### Requirement: Hiding tool calls

Chat SHALL show action rows by default. Choosing Hide tool calls from the bot menu SHALL remove every action row from Chat and from its thread panel, for every bot, on this device; choosing Show tool calls SHALL bring them back in place. The choice SHALL be kept on the device across restarts and SHALL NOT change the message log, unread state, or what other devices show.

#### Scenario: Hide tool calls

- **WHEN** a bot's chat holds two messages and four action rows and the user chooses Hide tool calls
- **THEN** Chat shows the two messages and no action rows, and the bot menu offers Show tool calls

#### Scenario: Shown by default

- **WHEN** a device that has never chosen opens a bot's chat with action entries
- **THEN** the action rows are shown and the bot menu offers Hide tool calls

#### Scenario: Kept on the device

- **WHEN** the user hides tool calls and restarts Terminay
- **THEN** Chat still hides action rows, and another device attached to the same server still shows them

## MODIFIED Requirements

### Requirement: Action links

A row with a link target SHALL itself be the control that opens it: activating anywhere on the row SHALL reveal the target, and the row SHALL show no separate link. A row without a link target SHALL not be activatable. Activating a row SHALL reveal the target on the bot's server through the workspace's existing navigation, the same way choosing it elsewhere in the workspace does. A project or terminal SHALL be revealed as Tabs reveals it, a terminal's workflow by revealing its terminal, an automation in Automations, a workflow template or Settings in Settings, a trigger by bringing the bot's settings tab forward on Triggers, and the memory index by bringing it forward on Memories with the index selected.

When the window holds the inventory the target belongs to (the projects and terminals of the server it shows) and that inventory no longer has the target, activating the row SHALL say so in the row and change nothing else. An automation or workflow template is opened on its own page, which says when it no longer exists. A terminal on a server whose panels the window does not hold SHALL be revealed by revealing its project, as the dashboard does for such a server's agents. When the target lives in Settings and the window shows a different server than the bot's, the row SHALL say it is not available from this window.

#### Scenario: Open the created terminal

- **WHEN** Chat shows a done action row for `open_terminal` and the user activates the row
- **THEN** the workspace reveals that terminal as choosing it in Tabs does

#### Scenario: Target gone

- **WHEN** the user activates a `create_project` row whose project has since been closed
- **THEN** the row says the project no longer exists and the view does not change

#### Scenario: Open triggers

- **WHEN** the user activates a row for `triggers_create`
- **THEN** the bot's settings tab comes forward on its Triggers tab

#### Scenario: Open memories

- **WHEN** the user activates a Remembered row
- **THEN** the bot's settings tab comes forward on Memories with the memory index selected, where the user can edit or remove the recorded line

#### Scenario: No separate link

- **WHEN** Chat shows a done action row for `open_terminal`
- **THEN** the row shows no Open terminal link, and the row itself is a button named by its description
