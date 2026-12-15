## MODIFIED Requirements

### Requirement: Action rows in Chat
Chat SHALL show each action entry at its place in the log as one compact row, without an avatar or author header, aligned with message text and set in smaller, muted type than a message. A row SHALL show an icon for its link target's kind, the description, a done or failed mark, a ×N count when it holds more than one action, and the time on hover. A failed row SHALL show its reason. A row SHALL offer no message menu.

Consecutive action rows SHALL be shown as one tight group. A group of more than three rows SHALL show its latest three and a control naming how many earlier actions are hidden, which shows them all. A group the user expanded SHALL stay expanded as rows arrive or fold into it. The unread divider SHALL never sit above an action row.

At every width, each row's icon and the text of the control for earlier actions SHALL start on the same line as the text of the messages around the group. A group SHALL be spaced as a row of Chat: the space between its rows and the row above or below SHALL be the same as between two messages, so it never overlaps or touches the row above, that row's tint, or its thread bar.

#### Scenario: Long run of actions
- **WHEN** a bot records six action entries in a row between two messages
- **THEN** Chat shows one group with the latest three rows and a control saying 3 earlier actions, and activating it shows all six

#### Scenario: Failed row
- **WHEN** Chat shows an action entry whose outcome is failed
- **THEN** its row shows a failed mark and the reason

#### Scenario: Action reaches Chat
- **WHEN** a bot execution's `open_terminal` call succeeds while its Chat is open
- **THEN** a row for it appears without reloading Chat

#### Scenario: Under your message with a thread on a phone
- **WHEN** Chat is 390px wide and shows your message with a thread bar, followed by its execution's action group and the bot's reply
- **THEN** each row's icon and the control for earlier actions start at the left edge of your message's text, and the gap between the group and your message's row equals the gap between the group and the bot's reply and the gap between two messages

#### Scenario: Desktop width
- **WHEN** the same Chat is 1280px wide, collapsed or expanded
- **THEN** the rows still start at the left edge of the message text with the same gaps above and below the group
