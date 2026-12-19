## MODIFIED Requirements

### Requirement: Notifications list

Opening the Notifications control SHALL show the list of notifications, attention before finished, newest first within each. Each terminal or bot row SHALL be keyed by its server and its owner: the project and terminal for a terminal notification, or the bot for a bot notification. A saved-file row SHALL be keyed by its window and its own id. A terminal row SHALL read as a notification: its category icon in the colour of its outcome, a headline saying what happened in that terminal (an agent finishing, waiting, or blocked; a command finishing; a terminal needing attention), the terminal's title and its project, and how long ago it happened when that time is known. Every row SHALL be the shared notification row of the design system, at one height in the header list, the phone sheet and the Home Notifications widget. The category SHALL be the one the server published with the notification; a server upgrade's row SHALL be an update and a saved file's a file. Bot rows SHALL be listed in the attention group. Saved-file rows SHALL be listed after the finished terminal rows, newest first among themselves. Working terminals SHALL NOT appear in the list. When there are no notifications the list SHALL show an empty state reading that there are no notifications. Activating a terminal row SHALL select that terminal on its own server, as selecting its tab does, and close the list. Activating a bot row SHALL behave as the bot-row requirement states. Activating a saved-file row outside its controls SHALL do nothing. The **Show indicator for active tabs** and **Show indicator for finished tabs** settings SHALL govern terminal rows only.

#### Scenario: Order and contents

- **WHEN** one terminal needs attention, one has finished unviewed, and one is working
- **THEN** the list shows the attention row, then the finished row, and no row for the working terminal

#### Scenario: A row says what happened

- **WHEN** an agent in the terminal titled `Terminal 1` of the project `Project 2` finished 23 seconds ago and stays unacknowledged
- **THEN** its row reads `Agent finished`, names `Terminal 1` and `Project 2`, and says `now`

#### Scenario: Newest first

- **WHEN** two terminals have finished unviewed activity at different times
- **THEN** the more recent one is listed above the older one

#### Scenario: Only working terminals

- **WHEN** two terminals are working and there are no notifications
- **THEN** the list shows only the empty state

#### Scenario: Activating a notification

- **WHEN** a user activates a finished row for a terminal in a background project on another attached server
- **THEN** that project is activated, that terminal is selected on its own server, the list closes, and the notification clears as it would on clicking that terminal's tab

#### Scenario: Rows from two attached servers

- **WHEN** two attached servers each hold a terminal needing attention
- **THEN** the list shows both rows, each naming its own server and project

#### Scenario: Bot row among terminal rows

- **WHEN** one terminal has finished unviewed activity and Bird has an unacknowledged post
- **THEN** Bird's row is listed in the attention group, above the finished terminal row

#### Scenario: Indicator settings off

- **WHEN** **Show indicator for finished tabs** is off and Bird posts
- **THEN** Bird's row is still listed and counted

#### Scenario: Saved-file rows come last

- **WHEN** a bot has posted, a terminal has finished unviewed, and the user saved two attachments
- **THEN** the list shows the bot row, then the finished terminal row, then the two saved-file rows with the newer first

#### Scenario: One size for every notification

- **WHEN** the list holds a bot message, a finished agent, a sent message, a failed server upgrade and a saved file
- **THEN** every row has the same height and each shows its category's icon

#### Scenario: A sent notification with no title

- **WHEN** a process sends only the body `Build finished` from `Terminal 1`
- **THEN** its row's headline is `Build finished` and its second line names `Terminal 1`

#### Scenario: A server upgrade that failed

- **WHEN** an upgrade this window followed fails
- **THEN** its row reads `Server upgrade failed` with the update icon in the failed colour, and the reason is its second line

#### Scenario: An upgrade that had nothing to install

- **WHEN** an upgrade ends with the server already on that version
- **THEN** its row reads `Server already up to date`, not that it was upgraded

#### Scenario: A category this window does not know

- **WHEN** a newer server publishes a sent notification with a category this window does not know
- **THEN** the notification is listed with the info icon

#### Scenario: A server that gives no category

- **WHEN** a window lists an agent-finished notification from a server that published no category
- **THEN** its row shows the agent icon

### Requirement: Bot notification rows

A bot row SHALL show the message icon of the bot category, the headline `New message` or `<n> new messages`, the bot's name beside its small avatar, the excerpt of its latest post, and how long ago that post was made. The row SHALL be resolved on the server that published it, so bots with the same id on two servers are two rows. Activating a bot row SHALL open that bot's tab on its own server in Chat, or bring that tab to the front in Chat, and close the list.

#### Scenario: A bot row reads as a message

- **WHEN** Bird's notification covers two posts, the latest `Build is green`, posted 10 seconds ago
- **THEN** its row shows the message icon, `2 new messages`, Bird's small avatar beside `Bird`, `Build is green`, and `now`

#### Scenario: Opening a bot from the list

- **WHEN** a user activates Bird's row while another Home tab is in front
- **THEN** Bird's tab opens in Chat in front, the list closes, and Bird's notification is removed on every client

#### Scenario: Same bot id on two servers

- **WHEN** two attached servers each have a bot with the same id and each has posted
- **THEN** the list shows two rows, and activating or dismissing one acts only on the server that published it

### Requirement: Saved file notification rows

A saved-file notification SHALL belong to the window whose client saved the file, SHALL NOT be shared with other clients or windows, and SHALL NOT survive a reload or restart. Its row SHALL show the file category icon, the headline `File saved`, the suggested file name, and how long ago it was saved in the shared time format. Its **More** menu SHALL hold a reveal action labelled for the operating system — **Show in Finder** on macOS, **Show in Explorer** on Windows, **Show in Files** on Linux — and, for a file the host may open, an open action: **Open in browser** for an HTML file and **Open** otherwise. Activating an action SHALL leave the row and the list open, and one the host refuses SHALL say so at the start of the row's second line. A window SHALL keep at most 20 saved-file rows, dropping the oldest.

#### Scenario: A saved-file row reads as a saved file

- **WHEN** a user on macOS has just saved `xclio-rack-3d.html`
- **THEN** its row shows a file icon, `File saved`, `xclio-rack-3d.html`, and `now`, and its **More** holds **Show in Finder** and **Open in browser**

#### Scenario: Labels follow the platform and the file

- **WHEN** a user on Windows saves `report.pdf`, and then `logs.zip`
- **THEN** the `report.pdf` row offers **Show in Explorer** and **Open**, and the `logs.zip` row offers only **Show in Explorer**

#### Scenario: Actions keep the list open

- **WHEN** a user activates **Show in Finder** on a saved-file row
- **THEN** the row and the list stay open

#### Scenario: The oldest row is dropped

- **WHEN** a window holds 20 saved-file rows and the user saves another attachment
- **THEN** the oldest row leaves the list and its host token is released

#### Scenario: Rows stay with their window

- **WHEN** a user saves a file in one Terminay Desktop window and opens the Notifications list in another
- **THEN** the other window lists no row for that save

#### Scenario: The Home Notifications widget

- **WHEN** the Home Notifications widget lists a saved-file row
- **THEN** it shows the same actions, activating the row outside them does nothing, and dismissing it does what dismissing it from the Notifications control does

#### Scenario: A file that has moved

- **WHEN** a user activates **Show in Finder** for a saved file that has since been moved
- **THEN** its row's second line starts with `Moved or deleted`, followed by the file name
