## ADDED Requirements

### Requirement: A card holds more than fields
A card of settings SHALL also hold content that is not a field: a part with its own label and help, search as the first row of a list, and an empty state. Each SHALL sit on the card's ground with a line between it and its neighbours and start on the card's edge. While the pane that holds the card is narrower than 480px, each field's control SHALL sit under its label at the card's width, whatever the window's width.

#### Scenario: An empty list in a card
- **WHEN** a card's list has nothing to show
- **THEN** the empty message and its action are on the card's ground, not on the page

#### Scenario: A card beside a list
- **WHEN** a card is shown in a 320px pane beside a list in a 916px window
- **THEN** each choice and field is under its label and no wider than the card
