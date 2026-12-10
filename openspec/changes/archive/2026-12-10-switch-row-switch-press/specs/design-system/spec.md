## ADDED Requirements

### Requirement: A switch row changes from anywhere on it
The package SHALL offer a switch row: a setting's label, its optional detail and a switch drawn at the row's end, exposed as one switch control with the label as its spoken name, reachable and changeable from the keyboard. Pressing anywhere on the row, the drawn switch included, SHALL change the setting exactly once. A row that cannot be used SHALL NOT change from any press on it, and SHALL NOT show a pressable pointer over any part of it.

#### Scenario: Pressing the switch of a row that is on
- **WHEN** a user presses the switch drawn at the end of a switch row that is on
- **THEN** the setting turns off

#### Scenario: Pressing the switch of a row that is off
- **WHEN** a user presses the switch drawn at the end of a switch row that is off
- **THEN** the setting turns on

#### Scenario: Pressing the row's words
- **WHEN** a user presses a switch row's label or its detail
- **THEN** the setting changes exactly once

#### Scenario: Pressing the space between the words and the switch
- **WHEN** a user presses the blank space of a switch row between its words and its switch
- **THEN** the setting changes exactly once

#### Scenario: Pressing a switch row under touch
- **WHEN** a user taps the switch drawn at the end of a switch row in a window 390px wide with a touch pointer
- **THEN** the setting changes exactly once

#### Scenario: A row that cannot be used
- **WHEN** a user presses the switch drawn at the end of a switch row that cannot be used, or its label
- **THEN** the setting does not change and the pointer over the switch is not a pressable one
