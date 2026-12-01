## ADDED Requirements

### Requirement: The Agents pane says a state in the shared status words
The Agents pane SHALL say each agent's state as one of the shared status words in sentence case: Working, Needs you, Done or Idle. A waiting agent SHALL read Needs you and a blocked agent SHALL read Needs you, blocked. The marks and edges SHALL keep their colours: red for an agent that needs you, amber for working, green for done.

#### Scenario: An agent waiting for approval
- **WHEN** an agent asks for approval
- **THEN** its row reads Needs you in red

#### Scenario: A blocked agent
- **WHEN** an agent reports that it is blocked
- **THEN** its row reads Needs you, blocked
