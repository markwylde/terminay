## MODIFIED Requirements

### Requirement: Action rows in Chat
Chat SHALL show each action entry at its place in the log as one compact row, without an avatar or author header, aligned with message text and set in smaller, muted type than a message. A row SHALL show an icon for its link target's kind, the description, a done or failed mark, a ×N count when it holds more than one action, and the time on hover. A failed row SHALL show its reason. A row SHALL offer no message menu.

Consecutive action rows SHALL be shown as one tight group. A group of more than three rows SHALL show its latest three and a control naming how many earlier actions are hidden, which shows them all. A group the user expanded SHALL stay expanded as rows arrive or fold into it. The unread divider SHALL never sit above an action row.

Where Chat is 600px wide or more, each row's icon and the text of the control for earlier actions SHALL start on the same line as the text of the messages around the group, and the group SHALL be spaced as a row of Chat: the same gap and padding as a message, never overlapping the row above, its tint or its thread bar.

#### Scenario: Long run of actions
- **WHEN** a bot records six action entries in a row between two messages
- **THEN** Chat shows one group with the latest three rows and a control saying 3 earlier actions, and activating it shows all six

#### Scenario: Failed row
- **WHEN** Chat shows an action entry whose outcome is failed
- **THEN** its row shows a failed mark and the reason

#### Scenario: Action reaches Chat
- **WHEN** a bot execution's `open_terminal` call succeeds while its Chat is open
- **THEN** a row for it appears without reloading Chat

#### Scenario: Wide Chat keeps the message column
- **WHEN** Chat is 1280px wide and shows your message with a thread bar, followed by its execution's action group and the bot's reply, collapsed or expanded
- **THEN** each row's icon and the control for earlier actions start at the left edge of your message's text, and the gap and padding around the group equal those of a message

## ADDED Requirements

### Requirement: Narrow Chat gives its width to the words
Where the bot tab is narrower than 600px, Chat SHALL show each message's avatar as a 20px mark on its header line, before the name, and SHALL start the message's text, thread bar and action group on the row's own edge rather than past an avatar column.

An action group of more than one row SHALL fold to one full-width summary row that names how many actions it holds, the latest action with its done or failed mark, and how many failed when any did. Activating the summary SHALL show every row of the group in place, full width, and activating it again SHALL fold them. A group of one row SHALL show that row.

An action group SHALL sit inside the block of the message before it: joined to it with no gap, edge to edge, with that message's tint and selection fill.

#### Scenario: Phone-width message with a thread and actions
- **WHEN** Chat is 390px wide and shows your message with a thread bar, followed by its execution's four actions, one of them failed
- **THEN** your message's text starts within 16px of its row's left edge, its avatar sits on the header line before your name, and below the thread bar one summary row says 4 actions, the latest action and 1 failed, joined to your message's tinted block

#### Scenario: Opening the summary
- **WHEN** the user activates that summary row
- **THEN** all four rows show inside the same block, each starting on the edge of the message text, and activating the summary again folds them
