## ADDED Requirements

### Requirement: Schedule presets preserve run days

The description and selected preset SHALL reflect the days matched by the schedule. Within a selected month, a date SHALL match either day field if neither starts with `*`, and SHALL match both if either starts with `*`. The editor SHALL keep a schedule custom when no preset is equivalent. Changing only a preset's time of day SHALL preserve the scheduled days.

#### Scenario: Every date of the month combined with weekdays

- **WHEN** at 08:00 UTC on Friday 25 December 2026 a user on a UTC server enters `0 9 1-31 * 1-5` and changes only the preset time to `10:00`
- **THEN** the preset and description show every day at 09:00 before the edit and the preview includes Saturday and Sunday at 10:00 after the edit

#### Scenario: Every day of the week combined with the first of the month

- **WHEN** a user enters `0 9 1 * 0-6` and changes only the preset time to `10:00`
- **THEN** the preset and description show every day at 09:00 before the edit and the schedule still runs every day at 10:00 after the edit

#### Scenario: A leading star limits matching to weekdays

- **WHEN** a user enters `0 9 */1 * 1-5`
- **THEN** the preset and description show weekdays at 09:00 and the preview excludes weekends

#### Scenario: The selected month still limits the schedule

- **WHEN** a user enters `0 9 1-31 jan 1-5`
- **THEN** the expression stays custom and the description matches that of `0 9 * jan *`, with the time and month and no weekday restriction

#### Scenario: A leading star in the weekday field preserves the date restriction

- **WHEN** a user enters `0 9 1 * */1`
- **THEN** the expression stays custom and the description says it runs on the first day of each month at 09:00

#### Scenario: Neither day field covers its whole range

- **WHEN** a user enters `0 9 1 * 1-5`
- **THEN** the expression stays custom and the description includes both the first of the month and weekdays as alternatives

#### Scenario: An hourly preset with an explicit day range

- **WHEN** a user enters `0 * 1-31 * 1-5`
- **THEN** the preset and description show every hour on the hour
