## ADDED Requirements

### Requirement: Save name always answers
While a connection is being renamed, Save name SHALL be enabled. Pressing it with no name SHALL rename nothing, say on the field that a name is needed, and move focus to the field.

#### Scenario: Saving an empty name
- **WHEN** a user clears the connection name and presses Save name
- **THEN** the connection keeps its name, the field says "Give the connection a name." and focus is in the field
