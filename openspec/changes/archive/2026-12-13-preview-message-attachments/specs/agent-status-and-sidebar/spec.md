## MODIFIED Requirements

### Requirement: Header Notifications control

The header SHALL present exactly one Notifications control: an icon button named **Notifications** that is always visible, whether or not anything is listed. The control SHALL carry a single red count badge whose number is the count of notifications across every attached connection: terminals that need attention, terminals with finished unviewed activity, bots with unacknowledged posts, one per bot, and the saved-file notifications of that window. Working terminals SHALL NOT contribute to the number. The badge SHALL be hidden when the number is zero. The badge SHALL be a circle of one fixed size regardless of the number it displays, with the number centred, the font size stepping down as the digit count grows, and counts above 99 displayed as `99+`. The control's accessible name SHALL state the number of notifications.

#### Scenario: Notifications of both kinds

- **WHEN** one terminal needs attention and two terminals have finished unviewed activity
- **THEN** the header shows one Notifications icon with a single red badge reading `3`

#### Scenario: Working terminals are not counted

- **WHEN** four terminals are working and nothing needs attention or has finished unviewed
- **THEN** the Notifications icon is visible with no badge

#### Scenario: Nothing at all

- **WHEN** no terminal is working, needs attention, or has finished unviewed activity
- **THEN** the Notifications icon is still visible with no badge, and it can be opened

#### Scenario: Counting across attached servers

- **WHEN** one attached server has two finished unviewed terminals and another has one terminal needing attention
- **THEN** the badge reads `3`

#### Scenario: Count capped at 99+

- **WHEN** more than 99 terminals have finished unviewed activity
- **THEN** the badge reads `99+` and its width still equals its height

#### Scenario: A bot counts once

- **WHEN** one terminal has finished unviewed activity and the bot Bird has three unacknowledged posts
- **THEN** the badge reads `2`

#### Scenario: A saved file counts in its window

- **WHEN** one terminal needs attention and the user has just saved one attachment in this window
- **THEN** the badge reads `2`

### Requirement: Notifications list

Opening the Notifications control SHALL show the list of notifications, attention before finished, newest first within each. Each terminal or bot row SHALL be keyed by its server and its owner: the project and terminal for a terminal notification, or the bot for a bot notification. A saved-file row SHALL be keyed by its window and its own id. A terminal row SHALL read as a notification: its status dot, a headline saying what happened in that terminal (an agent finishing, waiting, or blocked; a command finishing; a terminal needing attention), the terminal's title and its project, and how long ago it happened when that time is known. Bot rows SHALL be listed in the attention group. Saved-file rows SHALL be listed after the finished terminal rows, newest first among themselves. Working terminals SHALL NOT appear in the list. When there are no notifications the list SHALL show an empty state reading that there are no notifications. Activating a terminal row SHALL select that terminal on its own server, as selecting its tab does, and close the list. Activating a bot row SHALL behave as the bot-row requirement states. Activating a saved-file row outside its controls SHALL do nothing. The **Show indicator for active tabs** and **Show indicator for finished tabs** settings SHALL govern terminal rows only.

#### Scenario: Order and contents

- **WHEN** one terminal needs attention, one has finished unviewed, and one is working
- **THEN** the list shows the attention row, then the finished row, and no row for the working terminal

#### Scenario: A row says what happened

- **WHEN** an agent in the terminal titled `Terminal 1` of the project `Project 2` finished 23 seconds ago and stays unacknowledged
- **THEN** its row reads `Agent finished`, names `Terminal 1` and `Project 2`, and says `23 seconds ago`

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

### Requirement: Dismissing notifications

Each notification row SHALL carry a dismiss control, and the list SHALL carry a **Clear all** control whenever at least one notification is listed. Dismissing a terminal notification SHALL acknowledge that terminal on its own server exactly as selecting its tab does, without selecting the terminal or activating its project, so that its terminal tab dot, its project dot, and the header number clear together on every attached client. Dismissing a bot notification SHALL acknowledge that bot's posts on its own server without opening its tab, so that the notification clears on every attached client. Dismissing a saved-file notification SHALL remove it from its window and release its host token, and SHALL tell no server. **Clear all** SHALL do the same for every listed notification on every attached connection and every saved-file notification of the window. **Clear all** SHALL NOT affect working terminals, whose tab and project dots remain. The list SHALL stay open after a dismissal.

#### Scenario: Dismissing one notification

- **WHEN** a user dismisses a finished notification for a terminal in a background project
- **THEN** the row leaves the list, the header number drops by one, that terminal's tab dot clears, the active project and selected terminal are unchanged, and the list stays open

#### Scenario: Dismissing the last notification of a project

- **WHEN** a user dismisses the only notification in a project that has no working terminal
- **THEN** that project's tab dot hides

#### Scenario: Clear all

- **WHEN** three notifications are listed across two attached servers and one terminal is working, and the user presses **Clear all**
- **THEN** all three notifications are acknowledged on their own servers, the header badge hides, the empty state shows, and the working terminal's tab still shows its working dot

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

## ADDED Requirements

### Requirement: Saved file notification rows

A saved-file notification SHALL belong to the window whose client saved the file, SHALL NOT be shared with other clients or windows, and SHALL NOT survive a reload or restart. Its row SHALL show a file icon, the headline `File saved`, the suggested file name, and how long ago it was saved in the shared time format. It SHALL carry a reveal action labelled for the operating system — **Show in Finder** on macOS, **Show in Explorer** on Windows, **Show in Files** on Linux — and, for a file the host may open, an open action: **Open in browser** for an HTML file and **Open** otherwise. Activating an action SHALL leave the row and the list open. A window SHALL keep at most 20 saved-file rows, dropping the oldest.

#### Scenario: A saved-file row reads as a saved file

- **WHEN** a user on macOS has just saved `xclio-rack-3d.html`
- **THEN** its row shows a file icon, `File saved`, `xclio-rack-3d.html`, `now`, **Show in Finder** and **Open in browser**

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
