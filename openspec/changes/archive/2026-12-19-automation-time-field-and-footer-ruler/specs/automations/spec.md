## MODIFIED Requirements

### Requirement: Schedule trigger

A schedule trigger SHALL be a standard five-field cron expression evaluated in the server's local time zone, with a resolution of one minute. The editor SHALL offer presets — every minute, every N minutes, hourly at a minute, daily at a time, on weekdays at a time, weekly on a day at a time — that produce cron expressions, and SHALL accept a raw cron expression. The editor SHALL describe the schedule in plain words and SHALL preview its next five run times before saving. The editor SHALL write a preset's time of day as 24-hour hours and minutes, the way the description and the preview write it, whatever the device's language or clock setting. It SHALL take that time typed with or without the hour's leading zero and the colon, and SHALL show it as `HH:MM` once the field is left. Text that is not a time of day SHALL be refused on the field itself, when the field is left and when the automation is saved, and the next run times SHALL NOT be shown while it is refused. An expression that never matches or cannot be parsed SHALL be refused. A schedule SHALL fire at most once per matching minute, and a run SHALL NOT start while the same automation's previous run is still in progress; that occurrence SHALL be logged as skipped because the previous run was still running.

#### Scenario: Preset produces an expression

- **WHEN** a user chooses "every hour at minute 0"
- **THEN** the schedule is `0 * * * *`, is described as every hour on the hour, and previews the next five run times

#### Scenario: Unparseable expression

- **WHEN** a user saves the expression `61 * * * *`
- **THEN** the save is refused with a reason naming the invalid field

#### Scenario: Previous run still running

- **WHEN** an hourly automation comes due while its previous run is still running
- **THEN** no new run starts and the occurrence is logged as skipped because the previous run was still running

#### Scenario: A failed outcome write does not block the next occurrence

- **WHEN** the write that finishes a scheduled run fails, and the automation next comes due
- **THEN** the new occurrence runs rather than being logged as skipped because the previous run was still running

#### Scenario: A preset's time is on the 24-hour clock

- **WHEN** a user whose device uses a 12-hour clock opens a schedule of `0 9 * * *` and types `15:45` as its time
- **THEN** the field first reads `09:00` with no AM or PM, the schedule becomes `45 15 * * *`, and it is described as every day at 15:45

#### Scenario: A time typed without a colon

- **WHEN** a user types `905` as the time of a daily schedule and leaves the field
- **THEN** the field reads `09:05` and the schedule is `5 9 * * *`

#### Scenario: Text that is not a time

- **WHEN** a user types `25:00` as the time of a daily schedule and saves
- **THEN** nothing is saved, the reason is shown on the time field, and the field takes focus

#### Scenario: Leaving a time that is not one

- **WHEN** a user types `25:00` as the time of a daily schedule, leaves the field and edits the name
- **THEN** the reason stays on the time field and no next run times are shown, until a time is typed or the schedule is set another way

#### Scenario: A refused time no longer asked for

- **WHEN** a user leaves `25:00` as the time and then changes the trigger to an event, or sets the schedule by another preset or the cron expression
- **THEN** the time is no longer refused and the automation can be saved

### Requirement: Automations screens are built from shared parts in cards
The Automations list, an automation's page, a run's page, the editor and the notice for missed schedules SHALL be built from the shared parts. Each group of settings or facts SHALL have its name above a card that holds its rows, and no label, help or empty message SHALL sit on the bare page. A setting with fixed options SHALL be the shared choice, an on/off setting a switch, and text the shared field. The editor's Save SHALL start on the page's ruler, its fill level with the words of the cards' labels at every width. The screens SHALL be dark whatever the system's colour setting.

#### Scenario: The list on a wide Home
- **WHEN** a user opens Automations in a Home 1280px wide with four automations
- **THEN** they are rows in one card as wide as the pane, each with its mark, name, trigger in plain words, last run, next run and a switch

#### Scenario: The editor on a phone
- **WHEN** a user opens the editor in a Home 390px wide
- **THEN** Automation, When, Do and After it runs are named bands that touch both edges, and Save stays in reach at the foot

#### Scenario: The editor's buttons on the ruler
- **WHEN** a user opens the editor in a window 1280px or 390px wide
- **THEN** the left edge of Save's fill is level with the left edge of the words of the Name label
