## ADDED Requirements

### Requirement: Automations screens are built from shared parts in cards
The Automations list, an automation's page, a run's page, the editor and the notice for missed schedules SHALL be built from the shared parts. Each group of settings or facts SHALL have its name above a card that holds its rows, and no label, help or empty message SHALL sit on the bare page. A setting with fixed options SHALL be the shared choice, an on/off setting a switch, and text the shared field. The screens SHALL be dark whatever the system's colour setting.

#### Scenario: The list on a wide Home
- **WHEN** a user opens Automations in a Home 1280px wide with four automations
- **THEN** they are rows in one card as wide as the pane, each with its mark, name, trigger in plain words, last run, next run and a switch

#### Scenario: The editor on a phone
- **WHEN** a user opens the editor in a Home 390px wide
- **THEN** Automation, When, Do and After it runs are named bands that touch both edges, and Save stays in reach at the foot

### Requirement: Run outcomes use the shared status words
A run's outcome SHALL be shown as one of the shared status words, with the finer state as detail where the word alone would lose it: Working for a run in progress, Done for one that succeeded, Failed with its exit code or "timed out", and Stopped for one that was stopped or skipped, with the reason it was skipped.

#### Scenario: A command that exits with 3
- **WHEN** a run's command exits with code 3
- **THEN** the run reads Failed, exit 3

#### Scenario: A run that was skipped
- **WHEN** an occurrence is skipped because the previous run was still running
- **THEN** it reads Stopped, skipped: the previous run was still running

### Requirement: Deleting an automation asks through the shared confirmation
Delete SHALL be offered from the automation's More menu. It SHALL ask through the shared confirmation, naming the automation and saying that its run history goes with it and that runs in progress keep going.

#### Scenario: Deleting from the More menu
- **WHEN** a user chooses Delete automation from the More menu of "Nightly build"
- **THEN** the workspace asks "Delete Nightly build?" and nothing is deleted until the user confirms

### Requirement: The editor's Save always answers
The editor's Save SHALL never be disabled while the form can be edited. Pressing it with a value the form cannot send SHALL show the reason on that field and move focus there. A refusal from the server SHALL be shown above the form in the server's words.

#### Scenario: A cooldown that is not a number
- **WHEN** a user types "soon" as the cooldown and presses Save
- **THEN** the cooldown field says it must be a whole number of seconds and has focus, and nothing is sent
