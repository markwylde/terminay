## MODIFIED Requirements

### Requirement: Schedule trigger

A schedule trigger SHALL be a standard five-field cron expression evaluated in the server's local time zone, with a resolution of one minute. The editor SHALL offer presets — every minute, every N minutes, hourly at a minute, daily at a time, on weekdays at a time, weekly on a day at a time — that produce cron expressions, and SHALL accept a raw cron expression. The editor SHALL describe the schedule in plain words and SHALL preview its next five run times before saving. The editor SHALL write a preset's time of day as 24-hour hours and minutes, the way the description and the preview write it, whatever the device's language or clock setting. It SHALL take that time typed with or without the hour's leading zero and the colon, and SHALL show it as `HH:MM` once the field is left. Text that is not a time of day SHALL be refused on the field itself, when the field is left and when the automation is saved, and the next run times SHALL NOT be shown while it is refused. An expression that never matches or cannot be parsed SHALL be refused. A schedule SHALL fire at most once per matching minute, and a run SHALL NOT start while the same automation's previous run is still in progress; that occurrence SHALL be logged as skipped because the previous run was still running. An admitted start SHALL count as in progress while its initial run-history write is pending, including a start requested through Run now. If that initial write fails, the failed start SHALL NOT prevent a later scheduled occurrence from running.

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

#### Scenario: Run now is still writing its first history entry

- **WHEN** Run now has been admitted for a scheduled automation, its initial run-history write is pending, and its schedule comes due
- **THEN** the scheduled occurrence starts no terminal and is logged as skipped because the previous run was still running

#### Scenario: An initial history write fails

- **WHEN** an admitted start fails because its initial run-history write fails, and the automation next comes due with no other run in progress
- **THEN** the later scheduled occurrence runs

#### Scenario: Another start is still pending after one fails

- **WHEN** two Run now starts for an automation are pending, one fails, and the schedule comes due while the other remains pending
- **THEN** no new run starts and the scheduled occurrence is logged as skipped because the previous run was still running

#### Scenario: A trigger or MCP start is writing its first history entry

- **WHEN** an admitted trigger or MCP start is still writing its first history entry and a scheduled occurrence for that automation arrives
- **THEN** no new run starts and the scheduled occurrence is logged as skipped because the previous run was still running
