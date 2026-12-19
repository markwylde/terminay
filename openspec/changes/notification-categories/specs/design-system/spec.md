## ADDED Requirements

### Requirement: One notification row

Every notification on every surface SHALL be drawn by the package's one notification row. Rows SHALL share one height for one pointer, the two-line row height, whatever their category or text. The first line SHALL hold the headline and the age, and the second the source and any message. Each SHALL stay on one line and end in an ellipsis where it is cut.

#### Scenario: A long message and a short one

- **WHEN** a list holds a bot message of 280 characters and an agent-finished notification
- **THEN** both rows have the same height

#### Scenario: Touch and mouse

- **WHEN** the same list is shown for a mouse and then for touch
- **THEN** its rows are 52px and then 60px tall

### Requirement: Reading a cut notification

A notification row whose headline or second line is cut SHALL offer **Show all text** in its **More** menu, and **Show less** once shown. A row with actions of its own SHALL hold them in the same menu. A row with neither SHALL carry no **More**. Closing the menu SHALL leave the list it is in open.

#### Scenario: Reading the whole message

- **WHEN** a user chooses **Show all text** on a cut row
- **THEN** that row shows its whole message, the other rows keep their height, and the list stays open

#### Scenario: Cutting it again

- **WHEN** a user chooses **Show less** on a row that shows all its text
- **THEN** the row returns to the shared height

#### Scenario: A new message in an open row

- **WHEN** a bot posts again while its row shows all of the last message
- **THEN** the row shows the new message cut, at the shared height

#### Scenario: Closing only the menu

- **WHEN** **More** is open on a phone's notifications sheet and the user presses Escape
- **THEN** the menu closes and the sheet stays open

#### Scenario: Nothing more to show

- **WHEN** a row's text fits and it has no actions of its own
- **THEN** it carries no **More**

### Requirement: Notification categories

Every notification row SHALL carry exactly one category, drawn as a small icon in the mark slot: agent, bot, terminal, run, update, file, info, success, warning or error. Each category SHALL have its own icon. The icon's colour SHALL say the outcome: finished well, needs the user or failed, warning, news, or neutral. A screen reader SHALL hear the category and, where the category does not say it, the outcome, so that neither icon nor colour is the only way to learn them. A row SHALL NOT be drawable without a category.

#### Scenario: Two outcomes of one category

- **WHEN** one agent has finished and another is waiting
- **THEN** both rows show the agent icon, the first in the finished colour and the second in the needs-you colour

#### Scenario: Read aloud

- **WHEN** a screen reader reads a warning notification
- **THEN** it says that the notification is a warning

#### Scenario: A failed run read aloud

- **WHEN** a screen reader reads a run that failed
- **THEN** it says both that it is a run and that it failed

### Requirement: Notifications have a written rule

The rules SHALL include rule 65, "Give every notification one shape and one category", checked by test, with a do and a don't. It SHALL list each category, its icon and when to use it. The visual guide SHALL draw it and the UI skill SHALL point a new notification to it.

#### Scenario: Reading the rules

- **WHEN** the design-system rules and visual guide are read
- **THEN** both hold rule 65 with the same title, and it lists every category the component accepts

## MODIFIED Requirements

### Requirement: Searching lives in the Command Bar

The rules SHALL include rule 64, "Search from the Command Bar", checked by review: finding a command, a place or what was said in a chat is done from the Command Bar, and a screen adds no search box of its own for what the Command Bar finds. Narrowing a list on screen, as in rules 29 and 36, stays with the list. The visual guide SHALL draw the rule, and the UI skill SHALL point a new search to it.

#### Scenario: Rules list rule 64

- **WHEN** the design-system rules and visual guide are read
- **THEN** rule 64 is "Search from the Command Bar", with a do, a don't and "Checked by: review"
