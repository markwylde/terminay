## ADDED Requirements

### Requirement: Display settings open only when asked for

A bot's desktop SHALL open its Display settings window only when a user or a program asks for it. A change to the bot desktop's size, or its screen disconnecting and connecting again, SHALL NOT open it, including on a desktop where the window was opened before.

#### Scenario: Screen returns

- **WHEN** the bot desktop's screen disconnects and connects again
- **THEN** no Display settings window opens

#### Scenario: Screen returns after the window was used

- **WHEN** a user has opened and closed Display settings, and the bot desktop's screen later disconnects and connects again
- **THEN** no Display settings window opens

#### Scenario: Asked for

- **WHEN** a user opens Display from the application menu
- **THEN** the Display settings window opens

#### Scenario: Asked for by a program

- **WHEN** a program on the desktop starts Display settings
- **THEN** the Display settings window opens
