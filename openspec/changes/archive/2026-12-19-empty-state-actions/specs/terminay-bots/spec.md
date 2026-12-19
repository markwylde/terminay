## ADDED Requirements

### Requirement: The empty Bots page offers one New bot

While an attached server offers bots and none has one, the Bots section SHALL say there are no bots and what a bot is, and SHALL offer New bot exactly once on the page: in a wide workspace as the header's primary action, and in a compact workspace as the empty state's action, with no New bot in the header.

#### Scenario: No bots on a wide page

- **WHEN** a user opens Bots at 1280px and there are no bots
- **THEN** the page says there are no bots, its only New bot is the primary button in its header, and pressing it opens the New bot dialog

#### Scenario: No bots on a phone

- **WHEN** a user opens Bots at 390px and there are no bots
- **THEN** the page's only New bot is under the sentence that says there are none, and pressing it opens the New bot dialog

#### Scenario: The first bot on a phone

- **WHEN** a compact workspace shows Bots and there is at least one bot
- **THEN** the header offers New bot
