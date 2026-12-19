## MODIFIED Requirements

### Requirement: Header Notifications control

The header SHALL present exactly one Notifications control: an icon button named **Notifications** that is always visible, whether or not anything is listed. The control SHALL carry a single red count badge whose number is the count of notifications the server has published, across every attached connection. A notification that is still within its settle period, and a working terminal, SHALL NOT contribute to the number. The badge SHALL be hidden when the number is zero. The badge SHALL be a circle of one fixed size regardless of the number it displays, with the number centred, the font size stepping down as the digit count grows, and counts above 99 displayed as `99+`. The control's accessible name SHALL state the number of notifications.

#### Scenario: Notifications of both kinds

- **WHEN** one terminal needs attention and two terminals have finished unviewed activity, and all three notifications are published
- **THEN** the header shows one Notifications icon with a single red badge reading `3`

#### Scenario: Working terminals are not counted

- **WHEN** four terminals are working and nothing needs attention or has finished unviewed
- **THEN** the Notifications icon is visible with no badge

#### Scenario: Nothing at all

- **WHEN** no terminal is working, needs attention, or has finished unviewed activity
- **THEN** the Notifications icon is still visible with no badge, and it can be opened

#### Scenario: Counting across attached servers

- **WHEN** one attached server has two published finished notifications and another has one published attention notification
- **THEN** the badge reads `3`

#### Scenario: Count capped at 99+

- **WHEN** more than 99 notifications are published
- **THEN** the badge reads `99+` and its width still equals its height

#### Scenario: A bot counts once

- **WHEN** one terminal has finished unviewed activity and the bot Bird has three unacknowledged posts
- **THEN** the badge reads `2`

#### Scenario: A saved file counts in its window

- **WHEN** one terminal needs attention and the user has just saved one attachment in this window
- **THEN** the badge reads `2`

#### Scenario: A notification within its settle period

- **WHEN** a terminal finished unviewed two seconds ago
- **THEN** its tab indicator shows finished and the header badge does not yet count it

#### Scenario: A notification an agent sent

- **WHEN** an agent's sent notification is published for a terminal that has no other notification
- **THEN** the header badge counts it as one

### Requirement: Notifications list

Opening the Notifications control SHALL show the list of notifications the server has published, attention before finished, newest first within each. Each terminal or bot row SHALL be keyed by its server and its owner: the project and terminal for a terminal notification, or the bot for a bot notification. A saved-file row SHALL be keyed by its window and its own id. A terminal row SHALL read as a notification: its category icon in the colour of its outcome, a headline saying what happened in that terminal (an agent finishing, waiting, or blocked; a command finishing; a terminal needing attention), the terminal's title and its project, and how long ago it happened when that time is known. A row for a notification a process sent SHALL show that notification's title as its headline, or its body where it has no title, followed by its body, and SHALL still name the terminal and project it belongs to; such a row SHALL be ordered with attention rows. Every row SHALL be the shared notification row of the design system, at one height in the header list, the phone sheet and the Home Notifications widget. The category SHALL be the one the server published with the notification; a server upgrade's row SHALL be an update and a saved file's a file. Bot rows SHALL be listed in the attention group. Saved-file rows SHALL be listed after the finished terminal rows, newest first among themselves. Working terminals SHALL NOT appear in the list. When there are no notifications the list SHALL show an empty state reading that there are no notifications. Activating a terminal row SHALL select that terminal on its own server, as selecting its tab does, and close the list. Activating a bot row SHALL behave as the bot-row requirement states. Activating a saved-file row outside its controls SHALL do nothing. The **Show indicator for active tabs** and **Show indicator for finished tabs** settings SHALL govern terminal rows only.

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

#### Scenario: A row for a sent notification

- **WHEN** an agent in `Terminal 1` of `Project 2` sent a notification titled `Review ready` with the body `Three files changed`, and it is published
- **THEN** its row reads `Review ready` and `Three files changed`, and names `Terminal 1` and `Project 2`

### Requirement: Dismissing notifications

Each notification row SHALL carry a dismiss control, and the list SHALL carry a **Clear all** control whenever at least one notification is listed. Dismissing a notification that came from terminal activity SHALL acknowledge that terminal on its own server exactly as selecting its tab does, without selecting the terminal or activating its project, so that its terminal tab dot, its project dot, and the header number clear together on every attached client. Dismissing a notification a process sent SHALL remove that notification on its own server for every attached client and SHALL leave that terminal's other notifications in place. **Clear all** SHALL remove every listed notification on every attached connection. **Clear all** SHALL NOT affect working terminals, whose tab and project dots remain. The list SHALL stay open after a dismissal.

#### Scenario: Dismissing one notification

- **WHEN** a user dismisses a finished notification for a terminal in a background project
- **THEN** the row leaves the list, the header number drops by one, that terminal's tab dot clears, the active project and selected terminal are unchanged, and the list stays open

#### Scenario: Dismissing the last notification of a project

- **WHEN** a user dismisses the only notification in a project that has no working terminal
- **THEN** that project's tab dot hides

#### Scenario: Clear all

- **WHEN** three notifications are listed across two attached servers and one terminal is working, and the user presses **Clear all**
- **THEN** all three notifications are removed on their own servers, the header badge hides, the empty state shows, and the working terminal's tab still shows its working dot

#### Scenario: Dismissal reaches other clients

- **WHEN** two clients are attached to the same server and one dismisses a notification
- **THEN** the notification clears on the other client as well

#### Scenario: Clear all with nothing to clear

- **WHEN** there are no notifications
- **THEN** no **Clear all** control is shown

#### Scenario: Dismissing a bot row

- **WHEN** a user dismisses Bird's row
- **THEN** the row leaves the list, the badge drops by one, no tab opens or changes, and the list stays open

#### Scenario: Clear all with bot rows on two servers

- **WHEN** the list holds Bird's row from one attached server, Pixel's row from another, and one terminal row, and the user presses **Clear all**
- **THEN** each bot's posts are acknowledged on its own server, the terminal is acknowledged, the badge hides, and the empty state shows

#### Scenario: Clear all removes saved-file rows

- **WHEN** the list holds a finished terminal row and two saved-file rows and the user activates **Clear all**
- **THEN** every row leaves the list, the terminal is acknowledged on its server, the saved-file rows tell no server, and their host tokens are released

#### Scenario: Dismissing a sent notification

- **WHEN** a terminal has an agent-finished notification and a notification an agent sent, and the user dismisses the sent one
- **THEN** only that row leaves the list and the header number drops by one
