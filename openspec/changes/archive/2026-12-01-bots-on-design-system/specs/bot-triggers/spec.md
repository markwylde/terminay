## MODIFIED Requirements

### Requirement: Trigger status pill agrees with the switches

The Triggers table SHALL show the status Stopped, turned off, in a neutral tone, for a trigger that is disabled or whose bot is disabled. It SHALL never show a trigger as turned off while both the trigger and its bot are enabled, whatever health state the server sends. A trigger's status SHALL be one of the shared status words, followed by the trigger's own state as detail where the word alone would lose it.

#### Scenario: A disabled trigger

- **WHEN** a trigger's switch is off
- **THEN** its row shows a neutral Stopped, turned off status

#### Scenario: A disabled bot

- **WHEN** a trigger's switch is on but its bot is disabled
- **THEN** its row shows a neutral Stopped, turned off status

#### Scenario: The table never contradicts the switch

- **WHEN** the server sends `disabled` health for a trigger whose switch is on and whose bot is enabled
- **THEN** the row shows Idle, waiting, not Stopped, turned off

#### Scenario: A trigger that is retrying

- **WHEN** a trigger is retrying its source
- **THEN** its row shows Working, retrying

### Requirement: Needs you is shown on the trigger

The Triggers table row and the editor sheet of a trigger that is waiting for the user SHALL show a **Needs you** status in an attention tone, the stored reason and action, and a **Resume** control. The turned-off status SHALL take precedence over Needs you in the row's status. Resume SHALL also be offered while the trigger or its bot is disabled.

#### Scenario: Row shows the action

- **WHEN** a trigger is waiting for the user with the action "Add the support portal password to the bot's secrets"
- **THEN** its row shows Needs you, that action, and Resume

#### Scenario: Disabled and waiting

- **WHEN** a trigger waiting for the user is disabled
- **THEN** its row status shows Stopped, turned off and the row still offers Resume
