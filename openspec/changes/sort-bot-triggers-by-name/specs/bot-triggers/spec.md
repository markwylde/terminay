## ADDED Requirements

### Requirement: Triggers are listed by name

A bot's triggers SHALL be listed in order of name, compared case-insensitively, with triggers whose names compare equal ordered by trigger id. This order SHALL hold in the Triggers tab, whatever order the server returns them in, and in the bot protocol's trigger list. Enabling, disabling or editing a trigger without renaming it SHALL NOT change its position.

#### Scenario: Names in mixed case

- **WHEN** a bot has triggers named `charlie`, `Bravo` and `alpha`, created in that order
- **THEN** the Triggers tab lists them as `alpha`, `Bravo`, `charlie`

#### Scenario: Switching a trigger off and on

- **WHEN** a user switches off the first trigger in the Triggers tab, then switches it back on
- **THEN** every trigger stays in the row it was in before

#### Scenario: Editing a trigger without renaming it

- **WHEN** a user changes the prompt of the first trigger and saves it
- **THEN** it stays in the first row

#### Scenario: Renaming a trigger

- **WHEN** a user renames trigger `alpha` to `zulu`
- **THEN** it moves to its new name's place, after the other triggers
