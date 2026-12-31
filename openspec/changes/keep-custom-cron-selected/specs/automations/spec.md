## MODIFIED Requirements

### Requirement: Schedule trigger

A schedule trigger SHALL be a standard five-field cron expression evaluated in the server's local time zone, with a resolution of one minute. The editor SHALL offer presets — every minute, every N minutes, hourly at a minute, daily at a time, on weekdays at a time, weekly on a day at a time — that produce cron expressions, and SHALL accept a raw cron expression. The editor SHALL describe the schedule in plain words and SHALL preview its next five run times before saving. The editor SHALL write a preset's time of day as 24-hour hours and minutes, the way the description and the preview write it, whatever the device's language or clock setting. It SHALL take that time typed with or without the hour's leading zero and the colon, and SHALL show it as `HH:MM` once the field is left. Text that is not a time of day SHALL be refused on the field itself, when the field is left and when the automation is saved, and the next run times SHALL NOT be shown while it is refused. An expression that never matches or cannot be parsed SHALL be refused. A schedule SHALL fire at most once per matching minute, and a run SHALL NOT start while the same automation's previous run is still in progress; that occurrence SHALL be logged as skipped because the previous run was still running. An admitted start SHALL count as in progress while its initial run-history write is pending, including a start requested through Run now. If that initial write fails, the failed start SHALL NOT prevent a later scheduled occurrence from running.

The **Every (minutes)** field SHALL remain available at an interval of `1`. Entering `1` SHALL keep focus in the field while typing, and leaving the field SHALL keep it available until the schedule is set with another preset or the raw cron expression. Whole-minute intervals from 1 through 59 entered by typing, pasting, or stepping SHALL update the cron expression and next-run preview. The editor SHALL keep incomplete or out-of-range input available for correction, hide its next runs, and refuse to save it with a reason on the interval field. These interactions SHALL work in the desktop and compact layouts.

In the desktop and compact editor, choosing **Custom (cron)** in **Repeat** SHALL preserve the current expression, clear any preset-only input drafts, hide the preset-only fields, and focus the **Cron expression** field with the whole expression selected. An editor whose initial expression has no matching preset SHALL open in Custom mode. In Custom mode the editor SHALL keep **Custom (cron)** selected while the expression is edited, including when it matches a preset, until a preset is chosen in Repeat. The schedule description and next runs SHALL reflect the current expression.

#### Scenario: Open Custom from a preset

- **WHEN** a user selects **Custom (cron)** from a default 15-minute or pasted 10-minute interval
- **THEN** Repeat reads **Custom (cron)**, the interval field is hidden, and the existing expression is focused and selected with its next five runs still shown

#### Scenario: Edit a custom expression that matches a preset

- **WHEN** a user edits a custom expression to one that matches a preset
- **THEN** the editor remains in Custom mode and previews that expression's next five runs
- **WHEN** the user then chooses a preset in Repeat
- **THEN** that preset is selected and determines the expression and next runs

#### Scenario: Open Custom with a refused preset input

- **WHEN** a user enters an invalid time for a daily preset and then chooses **Custom (cron)**
- **THEN** the time field and its error are hidden, and the last valid expression determines the preview and can be saved

#### Scenario: Reopen an expression with no matching preset

- **WHEN** a user opens an automation with a schedule that matches no preset and edits it to one that matches a preset
- **THEN** Repeat starts and stays on **Custom (cron)** and the preview reflects the edited expression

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

#### Scenario: Typing a two-digit minute interval

- **WHEN** a user selects the default interval and types `10` or `19` one digit at a time
- **THEN** the field stays focused, the expression and next runs reflect the completed interval, and saving stores `*/10 * * * *` or `*/19 * * * *`, respectively

#### Scenario: Saving an intentional one-minute interval

- **WHEN** a user deliberately enters `1` as the interval and saves
- **THEN** the editor previews every minute, the saved expression is `* * * * *`, and reopening shows **Every minute**

#### Scenario: Pasting and stepping an interval

- **WHEN** a user pastes `2`, steps down to `1`, then steps up to `2` and saves
- **THEN** the field stays available, the expression and next runs reflect each value, and the saved expression is `*/2 * * * *`

#### Scenario: Setting the schedule another way

- **WHEN** the minute interval is `1` and the user chooses **Every minute** or enters a different expression directly
- **THEN** the editor shows the chosen or inferred preset and only its applicable fields

#### Scenario: Clearing the minute interval before retyping

- **WHEN** a user clears the current interval with Backspace and tries to save
- **THEN** the field keeps the empty value, the next runs stay hidden, and saving focuses the field and asks for a whole number from 1 through 59
- **WHEN** the user types a valid interval
- **THEN** the preview reflects that interval and the automation can be saved
