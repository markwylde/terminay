## ADDED Requirements

### Requirement: Interface text uses one spelling of colour

Text Terminay shows a user SHALL spell the word "colour", in labels, descriptions, options, and messages. Search SHALL find a command or a setting by either spelling. Identifiers, style properties, protocol fields, and tool parameters are not interface text.

#### Scenario: Theme settings

- **WHEN** a user opens Theme in Settings
- **THEN** every label, description, and option spells it "colour"

#### Scenario: Searching with the other spelling

- **WHEN** a user types "color" into the Command bar
- **THEN** **Edit active tab** is found

#### Scenario: Searching Settings with the other spelling

- **WHEN** a user types "text color" into the Settings search
- **THEN** the Theme settings that mention text colour are found
