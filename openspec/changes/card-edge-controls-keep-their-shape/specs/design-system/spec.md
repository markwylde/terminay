## ADDED Requirements

### Requirement: A rounded card's corners belong to its edge parts
Where a rounded card's top or bottom edge is a part that draws a focus ring or a highlight (a row, also inside a list, the search, a field, a choice, or a part with its own label), that part SHALL take the card's corners on that edge, so its ring follows them. Everything inside a part SHALL keep its own corners: its top and bottom corners SHALL have the same radius wherever it sits in the card.

#### Scenario: Search on a card's top edge
- **WHEN** search is the first row of a rounded card
- **THEN** the search takes the card's top corners

#### Scenario: A list row on a card's bottom edge
- **WHEN** the last row of a list is the bottom of a rounded card
- **THEN** that row takes the card's bottom corners

#### Scenario: A switch in a card's last row
- **WHEN** a rounded card's last part is a switch row
- **THEN** the row takes the card's bottom corners, and the switch's bottom corners match its top corners

#### Scenario: A button in a card that holds only actions
- **WHEN** a rounded card holds only a part of actions with a button first
- **THEN** the button's top corners match its bottom corners

#### Scenario: A button at the end of a card's last row
- **WHEN** a rounded card's last row ends in a button
- **THEN** the button's bottom corners match its top corners

#### Scenario: Code at the end of a part with its own label
- **WHEN** a rounded card's last part has its own label and ends in code
- **THEN** the code's bottom corners match its top corners
