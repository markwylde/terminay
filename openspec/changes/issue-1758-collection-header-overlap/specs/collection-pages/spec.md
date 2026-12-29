## MODIFIED Requirements

### Requirement: The header names what needs the user

When some of a collection page's items need the user, its header count SHALL be followed by how many, as an alert button, such as "1 needs you". Pressing it SHALL show only those items through the Filter, as a chip. A count of none SHALL never be shown, and status counts SHALL NOT stand in the header otherwise.

#### Scenario: One workflow needs the user
- **WHEN** one of three workflows is waiting on the user
- **THEN** the Workflows header reads 3 · 1 needs you, and pressing "1 needs you" shows that workflow alone with a Needs you chip

#### Scenario: Nothing waiting
- **WHEN** no bot is waiting on the user
- **THEN** the Bots header shows only its count
