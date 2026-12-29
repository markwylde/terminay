## ADDED Requirements

### Requirement: A session can be opened again

When a requested session is available under the Sessions list rules, each request to open it SHALL select that session in the bot's Settings tab, including when the prior request named the same session. On a narrow tab, the detail SHALL open in place of the Sessions list. Opening Sessions without a session request SHALL leave the list open on a narrow tab after the user returns from the list to the Settings places.

#### Scenario: Reopening a recent session from Chat

- **WHEN** a user opens session A from Chat's recent sessions, selects session B in Settings, then opens session A from Chat again
- **THEN** the bot's Settings tab comes forward with session A selected

#### Scenario: Reopening a waiting session on a phone

- **WHEN** a user opens a waiting session from Needs you on a phone, returns to the Sessions list, then opens the same waiting session from Needs you again
- **THEN** the bot's Settings tab shows the waiting session's detail in place of the list

#### Scenario: Returning to Sessions without requesting a session

- **WHEN** a user on a phone opens a specific session, returns to the Sessions list, returns to the Settings places, then chooses Sessions
- **THEN** the Sessions list is shown
