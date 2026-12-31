# automations Specification

## Purpose
Terminay runs server-owned automations: rules of one trigger, a schedule or a Terminay event, and one action, which run in a terminal space outside every project and are managed from Home or, with the user's permission, through MCP.

## Requirements

### Requirement: Automations are server-owned and workspace-wide

An automation SHALL be a rule of one trigger and one action, owned and executed by one Terminay Server. An automation SHALL NEVER belong to a project: opening, closing, renaming, or removing any project SHALL NOT create, change, disable, or remove an automation, and an automation SHALL fire while the workspace holds no project, only an empty project, or no attached client at all. Automations SHALL be stored with revisioned, server-owned persistence, SHALL survive server restarts, and SHALL NEVER be written to device storage or hosted services.

#### Scenario: Project closed

- **WHEN** every project that was open when an automation was created is closed
- **THEN** the automation is unchanged and still fires on its trigger

#### Scenario: No client attached

- **WHEN** a schedule comes due while no desktop or browser client is attached to the server
- **THEN** the server runs the automation

#### Scenario: Server restart

- **WHEN** the server restarts
- **THEN** every automation, with its enabled state and settings, is restored

### Requirement: Automation definition

An automation SHALL have a name, an enabled state, exactly one trigger, exactly one action, and its run settings: keep terminal after run, record session, loop-guard cooldown, and keep history. A disabled automation SHALL NEVER fire on its trigger. Saving an automation SHALL validate its trigger and action together and SHALL refuse a combination the action cannot serve, naming the reason. Edits SHALL apply to runs that start after the edit and SHALL NOT change a run already in progress.

#### Scenario: Disabled automation

- **WHEN** a disabled automation's trigger occurs
- **THEN** no run starts and no run is logged

#### Scenario: Invalid combination

- **WHEN** a user saves a scheduled automation whose action writes text to the subject terminal
- **THEN** the save is refused with a reason saying scheduled triggers have no subject terminal

#### Scenario: Edit during a run

- **WHEN** an automation is edited while one of its runs is in progress
- **THEN** that run continues under the definition it started with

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

### Requirement: Missed schedules are skipped and reported

A scheduled occurrence that came due while the server was not running SHALL NOT be run on restart. The server SHALL record each automation that missed at least one occurrence, with the number missed and the time of the latest occurrence. The number missed SHALL be counted up to a fixed bound, so working out what was missed SHALL stay within a bounded amount of work that does not grow with the number of missed occurrences beyond that bound: a schedule with very many missed runs, such as a per-minute schedule asleep for months, SHALL NOT be evaluated one occurrence at a time on the server's event loop, and the time of the latest missed occurrence SHALL remain exact. The next time a client with authority over automations attaches, it SHALL present a brief, non-alarming notice listing those automations, each with a control to run it now, and a control to dismiss the notice. Dismissing it or running an automation from it SHALL clear that entry for every client. The notice SHALL NEVER run anything on its own.

#### Scenario: Server closed over a scheduled time

- **WHEN** an hourly automation's server is stopped for three hours and then restarted
- **THEN** none of the three occurrences runs, and the automation is recorded as having missed three runs

#### Scenario: Long outage on a frequent schedule

- **WHEN** a per-minute automation's server is off for months and then starts
- **THEN** the automation is recorded as missed with a count up to the fixed bound and the time of its latest missed occurrence, and the server does not evaluate every missed minute

#### Scenario: Outage longer than the count bound

- **WHEN** an automation misses more occurrences than the fixed bound
- **THEN** it is recorded with the bound as its missed count and the exact time of its latest missed occurrence

#### Scenario: Notice on next attach

- **WHEN** a user attaches after automations were missed
- **THEN** a brief notice explains that these automations were scheduled to run while Terminay was closed, lists them, and offers to run each now

#### Scenario: Running from the notice

- **WHEN** the user runs one automation from the notice
- **THEN** that automation runs once and its entry disappears from the notice on every client

### Requirement: Event triggers

An event trigger SHALL fire on exactly one of these Terminay events, observed across every project on the owning server:

- **Agent finished**: an agent entry enters `done`.
- **Agent needs input**: an agent entry enters `waiting`.
- **Agent blocked**: an agent entry enters `blocked`.
- **Terminal needs attention**: a terminal raises the canonical needs-attention signal.
- **Command finished**: a terminal reports a structured command completion.
- **Terminal idle**: a terminal becomes canonically inactive.
- **Project opened** and **Project closed**.
- **Remote device connected**.

Events SHALL be taken from the same canonical sources the rest of the workspace presents, so an event fires if and only if the matching state change is shown to the user. An event SHALL fire only on a transition into the named state, never on a repeated report of a state already held. A run terminal — the terminal an automation launches to run its command — SHALL NOT raise events, so an automation never triggers on its own runs. Terminals that a run opens through MCP, such as agents spawned by a scheduled script, SHALL raise events like any other terminal.

#### Scenario: Agent finishes in any project

- **WHEN** an agent in any project on the server moves from `working` to `done`
- **THEN** every enabled automation triggered by Agent finished fires once

#### Scenario: Repeated state report

- **WHEN** an agent already in `waiting` reports `waiting` again
- **THEN** no Agent needs input event fires

#### Scenario: Run terminal finishes a command

- **WHEN** a command finishes in a run terminal launched by an automation
- **THEN** no Command finished event fires

#### Scenario: Spawned agent needs input

- **WHEN** an agent in a terminal opened through MCP by a scheduled script enters `waiting`
- **THEN** every enabled automation triggered by Agent needs input fires for it

### Requirement: Event subject and context

Each event SHALL carry a subject: a terminal for agent and terminal events, a project for project events, and a device for the remote-device event. A run started by an event SHALL receive that event's context, and a run started by a schedule or by a user SHALL receive the trigger kind and fire time. Context SHALL be passed to a command as environment variables prefixed `TERMINAY_`, naming at least the event, the fire time, the automation, and, where they apply, the subject terminal's opaque handle and title, its project's title, the agent's provider and state, the command's exit code, and the device's name. Context SHALL NEVER include capability tokens, secrets, terminal output, or provider journal content.

#### Scenario: Context for a command

- **WHEN** an Agent finished event runs a command
- **THEN** the command sees `TERMINAY_EVENT`, the subject terminal's handle and title, its project's title, and the agent's provider and state in its environment

#### Scenario: No sensitive context

- **WHEN** any run's environment is built
- **THEN** it contains no capability token, secret, terminal output, or provider journal content

### Requirement: Run command action

A run-command action SHALL run a user-given command line in a new terminal in the automation terminal space, using a chosen shell profile and a working directory chosen on the automation, which defaults to the user's home directory and never to a project root. The run SHALL end when the command's process exits, and the run's outcome SHALL be the exit code. A run SHALL have a maximum duration set on the automation, with a default of one hour; a run that exceeds it SHALL be stopped and logged as timed out. A failed start SHALL leave no command running.

#### Scenario: Scheduled script

- **WHEN** an hourly automation runs `~/bin/fix-conflicted-prs.sh`
- **THEN** the script runs in a new automation terminal in the configured working directory and the run is logged with its exit code

#### Scenario: Run exceeds its maximum duration

- **WHEN** a run is still going when its maximum duration elapses
- **THEN** the run is stopped and logged as timed out

#### Scenario: Run log cannot be written

- **WHEN** writing the run log fails just after a run's terminal started, such as on a full disk, even if later writes fail too
- **THEN** the command is stopped, and once its process exits the run ends as failed and the automation has no run in progress

#### Scenario: Terminal of a failed start

- **WHEN** a run fails to start after its terminal was shown
- **THEN** the terminal is closed once its process exits, unless the automation keeps terminals after a run

#### Scenario: Terminal cannot be shown

- **WHEN** a run's terminal cannot join the automation terminal space
- **THEN** its command is stopped and the run links no terminal

#### Scenario: Run log write is slow

- **WHEN** a run's maximum duration elapses while the run log write after its start is still pending
- **THEN** the command is stopped, and the run is logged as timed out once the write completes

#### Scenario: Command ignores the close

- **WHEN** a failed start's command does not exit when its terminal is closed
- **THEN** the run stays in progress, can be stopped, and no scheduled run starts beside it

#### Scenario: Command exits during a slow write

- **WHEN** a command exits successfully within its maximum duration while the run log write is pending past it
- **THEN** the run is logged as succeeded

### Requirement: Subject terminal actions

For an event whose subject is a terminal, an automation MAY instead run a Macro on the subject terminal or write text into it. Running a Macro SHALL follow the macro run rules for that terminal, and the automation SHALL supply values for the Macro's fields when it is saved; a Macro field that cannot be supplied SHALL make the save fail. Writing text SHALL write the exact configured text, optionally followed by a submit, and MAY use the same template rendering as Macro type steps over the event context. If the subject terminal no longer exists, or has changed identity, when the action would begin, the run SHALL be logged as skipped because the subject was gone and SHALL NOT act on any other terminal. These actions SHALL NEVER be offered for schedule, project, or device triggers.

#### Scenario: Answer an agent that needs input

- **WHEN** an Agent needs input event fires for an automation that writes `continue` and submits
- **THEN** `continue` is written to the subject terminal and submitted

#### Scenario: Subject closed before the action

- **WHEN** the subject terminal is closed before its automation's action begins
- **THEN** nothing is written to any terminal and the run is logged as skipped because the subject was gone

### Requirement: Stop prevents pending automation input and launches

After Stop succeeds for a run, a Write text action SHALL begin no more terminal
writes, including its separate Enter, and a Run command or Prompt agent action
SHALL begin no new terminal process. A Macro action still being looked up SHALL
never start. A run canceled during one of these actions SHALL finish as stopped.
This applies to Stop from a workspace client or MCP.

#### Scenario: Stop between typing and pressing Enter

- **WHEN** Stop succeeds while a Write text action is waiting for its text write
  to finish and it has yet to press Enter
- **THEN** the terminal keeps any text already delivered, receives no Enter from
  the run, and the run finishes as stopped

#### Scenario: Stop while input is queued

- **WHEN** Stop succeeds while the run's Write text input is queued behind
  another terminal write
- **THEN** the queued automation input is removed, the other writers keep their
  order, and the run finishes as stopped

#### Scenario: Stop while resolving a run terminal

- **WHEN** Stop succeeds while a Run command or Prompt agent action is resolving
  its home directory or terminal launch
- **THEN** no process or terminal panel starts for the run and the run finishes
  as stopped

#### Scenario: Stop after terminal creation is issued

- **WHEN** Stop is requested after terminal creation reaches the PTY backend
  but before it returns a session
- **THEN** Stop waits for creation to settle and requests termination if a
  terminal was created before reporting success. A live process retains its
  panel, and its exit finishes the run as stopped.

#### Scenario: Stop while looking up a Macro

- **WHEN** Stop succeeds while a run is looking up its Macro
- **THEN** the Macro never starts and the run finishes as stopped

#### Scenario: Stop while the final input is in flight

- **WHEN** Stop succeeds while a Write text action is waiting for its last
  terminal write to finish
- **THEN** any bytes already delivered stay in the terminal and the run
  finishes as stopped

### Requirement: Loop guard

After an automation fires for an event whose subject is a terminal, it SHALL NOT fire again for that same terminal until its loop-guard cooldown has elapsed, whatever its action. A run that starts for such a terminal SHALL arm the cooldown, a manual or MCP run included, but only a trigger-started fire SHALL be suppressed. The default cooldown SHALL be one minute. A subject-terminal action's cooldown SHALL NEVER be zero and SHALL be at least five seconds; a run-command or prompt-agent automation SHALL use its configured cooldown as given, and zero SHALL disable the guard. Events suppressed by the guard SHALL be counted in the run log rather than logged individually. The server SHALL also bound how many runs of all automations may be in progress at once, and SHALL log a run that would exceed that bound as skipped. The bound SHALL hold however closely together triggers fire.

#### Scenario: Writing text re-triggers the event

- **WHEN** an automation writes text to an agent that then enters `waiting` again within the cooldown
- **THEN** the automation does not fire for that terminal and the suppressed event is counted

#### Scenario: A run-terminal automation re-triggers its event

- **WHEN** a run-command or prompt-agent automation fires for an agent that raises the same event again within the cooldown
- **THEN** no second run starts for that terminal and the suppressed event is counted

#### Scenario: Two events for one terminal arrive together

- **WHEN** two events for the same terminal reach a run-terminal automation at the same moment
- **THEN** one run starts and the other is counted as suppressed

#### Scenario: A manual run arms the cooldown

- **WHEN** a user starts a run-terminal automation for a terminal and a trigger for that terminal arrives within the cooldown
- **THEN** the trigger is suppressed and counted, and the manual run itself was never suppressed

#### Scenario: The same terminal fires again after the cooldown

- **WHEN** the cooldown has elapsed and the same terminal raises the event again
- **THEN** the automation fires for that terminal

#### Scenario: A cooldown of zero disables the guard

- **WHEN** a run-terminal automation's cooldown is zero
- **THEN** it fires on every event for the terminal

#### Scenario: Different terminal inside the cooldown

- **WHEN** a different terminal raises the same event inside another terminal's cooldown
- **THEN** the automation fires for the different terminal

#### Scenario: A burst of triggers fires at once

- **WHEN** ten terminals go idle at the same moment under `terminal.idle` automations, with no runs already in progress and a bound of eight
- **THEN** while all eight are still in progress, exactly eight runs have started and the other two are logged as skipped because of the concurrency limit

#### Scenario: A start known not to run holds no place

- **WHEN** a burst of triggers includes some that cannot run because their subject terminal is already gone or the automation space is already full, alongside others that can run
- **THEN** none of the others is skipped because of the concurrency limit on account of the ones that cannot run

### Requirement: Automation terminal space

Terminals launched by automations, and terminals that automation commands open through MCP, SHALL live in an automation terminal space on the owning server. That space SHALL NOT be a project: it SHALL NEVER appear in project ordering, project tabs, or the switcher, and SHALL persist independently of every project. Its terminals SHALL be listed in the Automations section, grouped by run, and in the Tabs section after every project, and opening one SHALL show it in a Home tab of its own, where a user can view, focus, type into, and close it as an ordinary terminal. Closing that Home tab SHALL leave the terminal running and listed; the terminal SHALL be closed only by its own close action. When a run ends, its terminal SHALL close unless the automation's "keep terminal after run" setting is on; terminals opened by a run through MCP SHALL remain open until closed.

#### Scenario: Run terminal closes by default

- **WHEN** a run of an automation with "keep terminal after run" off exits
- **THEN** its terminal closes and the run log keeps its outcome and output tail

#### Scenario: Keep terminal after run

- **WHEN** a run of an automation with "keep terminal after run" on exits
- **THEN** its terminal stays listed in the Automations section until the user closes it

#### Scenario: Agent spawned by a scheduled script

- **WHEN** a scheduled script opens a terminal through MCP and starts an agent in it
- **THEN** that terminal is listed in the Automations section under the run that opened it and stays open after the script exits

#### Scenario: Not a project

- **WHEN** projects are ordered, shown as project tabs, or listed in the switcher
- **THEN** the automation terminal space is absent

#### Scenario: Listed in Tabs

- **WHEN** the space holds a terminal and the user opens the Tabs section
- **THEN** that terminal is listed under Automations, after the projects

#### Scenario: Closing the tab keeps the terminal

- **WHEN** a user closes the Home tab showing a running automation terminal
- **THEN** the terminal keeps running and is still listed in the Automations section

### Requirement: Run log

The server SHALL keep a bounded log of automation runs, retaining at most 100 runs per automation, less any runs a user has deleted or pruned and any runs outside the automation's keep-history period. When a run write exceeds the limit, the log SHALL drop the earliest recorded finished entries to make room. A run in progress SHALL stay in the log and remain addressable by its original run ID for Stop until it finishes. Each entry SHALL record the automation, the trigger kind and fire time, the subject, whether it was started by a trigger, by a user, or by an agent through MCP, the outcome — succeeded, failed with exit code, timed out, stopped, or skipped with a reason — the duration, and a bounded tail of the run terminal's final output. The log SHALL be server-owned, SHALL survive restart, and SHALL be available to clients that have authority over automations.

If the initial write for a running entry is rejected, the server SHALL refuse the start, discard the entry, and retain earlier entries subject to the usual retention rules.

#### Scenario: Output tail after the terminal closed

- **WHEN** a user opens a finished run whose terminal has closed
- **THEN** the run's outcome, exit code, duration, and final output tail are shown

#### Scenario: Log bound

- **WHEN** an automation has 150 finished runs and none of its runs have been deleted, pruned, or aged out
- **THEN** its oldest runs are dropped and its latest 100 remain

#### Scenario: Run started by an agent

- **WHEN** an agent starts a run with `run_automation`
- **THEN** the run is logged as started by an agent through MCP

#### Scenario: Skipped occurrences fill the log while a run is in progress

- **WHEN** 100 scheduled occurrences are skipped while the same run remains in progress
- **THEN** the log retains the live run and the newest 99 skipped occurrences, and Stop by the original ID ends the run and records its stopped outcome

#### Scenario: Initial run-log write is rejected

- **WHEN** saving a new running entry fails before the automation starts
- **THEN** the start is rejected before its action runs
- **AND** the rejected run is absent from history after the rejection and after the next successful log write
- **AND** the rejected write leaves earlier history entries available, subject to the usual retention rules

### Requirement: Optional session recording for runs

An automation's "record session" setting, off by default, SHALL record each run's terminal through the existing session recording feature, subject to that feature's storage, consent, and privacy rules, and SHALL link the recording from the run's log entry. A recording failure SHALL NOT fail the run.

#### Scenario: Recorded run

- **WHEN** an automation with "record session" on runs
- **THEN** its terminal is recorded and the run's log entry links to the recording

### Requirement: Automations section

The Automations section of Home SHALL list the automations of the selected server with each one's name, enabled state, trigger in plain words, next scheduled run where it has one, and last run outcome. When more than one connection is attached, the section SHALL offer a server selector, as the Macros surface does. From it a user SHALL be able to create, edit, duplicate, enable, disable, delete, and run an automation now; see its run history and open any run; and see the automation terminal space's terminals. The section SHALL stay a list: creating, opening, editing, and duplicating an automation, opening a run, and opening an automation terminal SHALL each open a Home tab and SHALL leave the list as it was. Running now SHALL start an ordinary logged run marked as started by a user and SHALL open that run's tab; for a subject-terminal action it SHALL ask the user to choose a subject terminal. Deleting an automation SHALL stop none of its runs already in progress and SHALL ask for confirmation.

#### Scenario: Creating a scheduled automation

- **WHEN** a user creates an automation with a daily-at-09:00 schedule that runs a command, and saves it enabled
- **THEN** it is listed with its trigger described in plain words and its next run time

#### Scenario: Run now

- **WHEN** a user runs a scheduled automation now
- **THEN** a run starts at once, is logged as started by a user, and its tab opens in front

#### Scenario: Two servers attached

- **WHEN** two connections are attached
- **THEN** the section offers a server selector and lists only the selected server's automations

#### Scenario: Opening an automation leaves the list

- **WHEN** a user activates an automation in the list
- **THEN** that automation's tab opens in front and the Automations tab is still open, showing the list, behind it

### Requirement: Automation authority

Creating, editing, enabling, running, and deleting automations SHALL require the same authority on the owning server as creating a terminal there, and SHALL be refused to any client, device, or extension without it. An MCP caller SHALL manage automations only through the MCP automation tools. Those tools SHALL be evaluated against the MCP permission policy, and a caller SHALL be permitted only when the policy allows it or a user with terminal-create authority on the server approves it. The server SHALL revalidate authority on every request and SHALL NEVER infer it from UI focus or renderer state.

#### Scenario: MCP caller attempts to create an automation

- **WHEN** a process with an MCP capability presents it to the client automation operations instead of the MCP automation tools
- **THEN** the request is refused and nothing is created

#### Scenario: MCP caller creates an automation with approval

- **WHEN** an agent calls `create_automation`, Full Automation Management is Ask Permission, and the user chooses Allow one time
- **THEN** the automation is created

#### Scenario: MCP caller denied

- **WHEN** an agent calls `create_automation` and Full Automation Management is Never Allow
- **THEN** nothing is created and the caller receives `permission_denied`

#### Scenario: Client without terminal authority

- **WHEN** a client without authority to create terminals on a server attempts to save an automation there
- **THEN** the request is refused

### Requirement: Deleting and pruning runs

A user with authority over automations SHALL be able to delete a single finished run from an automation's run log, and to prune an automation's run log by removing every finished run that started more than a chosen number of whole days ago, where zero days removes every finished run. A run still in progress SHALL NEVER be deleted or pruned: deleting one SHALL be refused, and pruning SHALL leave it in place. Deleting a run that does not exist SHALL be refused. Deleted and pruned runs SHALL be removed from the server's stored log and SHALL NOT come back after restart. Each deletion and prune SHALL be audited with the acting client and the number of runs removed. When runs are removed, the server SHALL publish an event naming only the automation and the removed run ids, so that other clients refresh. Deleting or pruning runs SHALL NOT change the automation's definition or its revision.

#### Scenario: Deleting one run

- **WHEN** a user deletes a finished run
- **THEN** that run is gone from the automation's history on every client, and its other runs remain

#### Scenario: Deleting a running run

- **WHEN** a user tries to delete a run that is still in progress
- **THEN** the request is refused and the run continues and stays in the log

#### Scenario: Pruning old runs

- **WHEN** an automation has finished runs from 2, 10, and 40 days ago and a user prunes runs older than 7 days
- **THEN** the runs from 10 and 40 days ago are removed and the run from 2 days ago remains

#### Scenario: Pruning everything

- **WHEN** a user prunes an automation's runs older than 0 days while one of its runs is in progress
- **THEN** every finished run is removed and the run in progress remains

#### Scenario: Pruned runs stay gone

- **WHEN** a user prunes runs and the server then restarts
- **THEN** the pruned runs are still absent from the log

### Requirement: Remembered prune choice

The server SHALL remember, for each automation, the number of days a user last submitted in a prune of that automation's runs, SHALL return it with that automation's run log, and SHALL keep it across restart. The remembered choice SHALL be shared by every client of the server and SHALL NOT change the automation's definition or its revision. An automation that has never been pruned SHALL have no remembered choice.

#### Scenario: Choice shared across clients

- **WHEN** a user prunes an automation's runs older than 14 days on one client and then opens that automation's Prune form on another client
- **THEN** the form is pre-filled with 14 days

### Requirement: Run history retention

An automation's keep-history setting SHALL be either off, which is the default, or a whole number of days from 1 to 3650. When it is set, the server SHALL treat every finished run that started more than that many days ago as removed: such a run SHALL NEVER be returned in the automation's run log to any client or MCP caller. The server SHALL remove such runs from its stored log no later than the next change to the run log, the next read of it, or the next restart, whichever comes first, and SHALL NOT use a recurring timer to do so. A run still in progress SHALL NEVER be removed by retention. Shortening the setting SHALL apply to existing runs as soon as the automation is saved. Turning the setting off SHALL NOT restore runs that have already been removed.

#### Scenario: Old runs age out

- **WHEN** an automation keeps history for 7 days and one of its finished runs started 8 days ago
- **THEN** that run is absent from its run history on every client

#### Scenario: Setting shortened

- **WHEN** a user changes an automation from keeping history for 30 days to 1 day and saves it
- **THEN** its finished runs that started more than 1 day ago are no longer listed

#### Scenario: Retention off by default

- **WHEN** a user creates an automation without choosing a keep-history period
- **THEN** its runs are removed only by the 100-run bound or by a user deleting or pruning them

### Requirement: Run history controls

In the Automations section, an automation's run history SHALL offer a Delete control on each finished run and a Prune control for the whole history. Delete SHALL remove the run without asking for confirmation. Prune SHALL always open a form that asks how many days of history to keep, where 0 means remove every finished run. The form SHALL be pre-filled with the automation's remembered prune choice, or with 30 days when there is none, and SHALL be editable before it is submitted. The form SHALL state how many finished runs the prune will remove, and SHALL require confirmation before it removes any. The automation editor SHALL offer the keep-history setting as "Keep history for N days", empty meaning off.

#### Scenario: Prune form remembers the last choice

- **WHEN** a user prunes an automation's runs older than 3 days and later opens its Prune form again
- **THEN** the form opens pre-filled with 3 days, and the user can change the value before confirming

#### Scenario: Prune form shows the count

- **WHEN** a user enters 7 days in the Prune form of an automation that has 5 finished runs older than 7 days
- **THEN** the form says 5 runs will be removed, and nothing is removed until the user confirms

#### Scenario: Deleting a run from the history

- **WHEN** a user presses Delete on a finished run in the run history
- **THEN** the run is removed at once without a confirmation prompt

### Requirement: Automation tabs

Each of the following SHALL be shown in a Home tab of its own: an automation, with its definition in plain words, its controls, and its run history; an automation's editor; a new automation being created; a single run, with its outcome, duration, and output; and an automation terminal. Opening an automation, an automation's editor, a run, or an automation terminal that already has a tab SHALL bring that tab to the front rather than opening a second. Several new automation drafts MAY be open at once. A tab SHALL be titled with the automation's name, a new automation's tab with the name typed so far or "New automation", and a run's tab with the automation's name and the run's start time. With more than one connection attached, a tab SHALL name the server that owns what it shows.

Saving in an editor or a new automation tab SHALL close that tab and bring the saved automation's tab to the front, opening it where it is not open. Cancelling SHALL close the tab and change nothing. A save the server refuses SHALL keep the tab open with everything typed and SHALL say why.

A tab SHALL follow what it shows. When an automation is renamed, its tabs SHALL take the new name. When an automation is deleted, on this or any other client, its tab, its editor, and its runs' tabs SHALL close. When a run is deleted, pruned, or aged out, its tab SHALL close. When a connection is no longer attached, the tabs showing that server's automations, runs, and terminals SHALL close.

#### Scenario: Automation and run side by side

- **WHEN** a user opens an automation and then opens one of its runs
- **THEN** the automation's tab and the run's tab are both open and can be arranged side by side

#### Scenario: Opening the same automation twice

- **WHEN** a user activates an automation whose tab is already open
- **THEN** that tab comes to the front and no second tab opens

#### Scenario: Two drafts at once

- **WHEN** a user activates Duplicate on two automations
- **THEN** two new automation tabs are open, each holding its own fields

#### Scenario: Saving a new automation

- **WHEN** a user saves a new automation tab
- **THEN** that tab closes, the automation's tab opens in front, and the automation is in the list

#### Scenario: Refused save

- **WHEN** the server refuses a save
- **THEN** the tab stays open with every field as typed and shows the reason

#### Scenario: Automation deleted elsewhere

- **WHEN** another client deletes an automation whose tab and editor are open on this device
- **THEN** both tabs close

### Requirement: New automation reuses its open draft

New automation SHALL bring that server's open new automation tab that it started blank to the front, with everything typed into it, and SHALL open a new automation tab only when there is none. Duplicate, and a starting point that fills in the form, SHALL each open a new automation tab of their own every time.

#### Scenario: New automation twice

- **WHEN** a user activates New automation, types a name, and activates New automation again
- **THEN** one new automation tab is open, in front, with the name as typed

#### Scenario: Duplicate beside a draft

- **WHEN** a user activates New automation and then Duplicate on an automation
- **THEN** two new automation tabs are open, each holding its own fields

### Requirement: Unsaved automation edits

An editor or new automation tab whose fields differ from what was last saved, or from an empty new automation, SHALL be marked as having unsaved edits on its tab. Closing such a tab — by its close control, by Cancel, or by a keyboard close — SHALL ask the user to discard the edits or keep editing, and SHALL close only on discard. A tab without unsaved edits SHALL close without asking. When a tab with unsaved edits must close because its automation was deleted or its connection is no longer attached, it SHALL close and the workspace SHALL say that the edits were dropped and why.

#### Scenario: Marked as unsaved

- **WHEN** a user changes a field in an automation's editor
- **THEN** the editor's tab is marked as having unsaved edits

#### Scenario: Closing with unsaved edits

- **WHEN** a user closes a new automation tab after typing a name
- **THEN** the workspace asks whether to discard the edits, and the tab stays open with the name as typed when the user chooses to keep editing

#### Scenario: Closing without edits

- **WHEN** a user opens an automation's editor and closes it without changing anything
- **THEN** the tab closes without asking

#### Scenario: Automation deleted under an edit

- **WHEN** an automation is deleted on another client while its editor holds unsaved edits on this device
- **THEN** the editor closes and the workspace says the edits were dropped because the automation was deleted

### Requirement: Prompt agent action

A prompt-agent action SHALL run a user-given command line exactly as a run-command action does — in a new terminal in the automation terminal space, with the same shell profile, working directory, maximum duration, outcome, and run settings, and for every trigger a run-command action serves — and SHALL additionally carry a prompt: free multi-line text of at most 32 KiB of UTF-8. The prompt SHALL reach the command as the environment variable `PROMPT`, byte for byte as the user wrote it, including its line breaks, and SHALL replace any inherited `PROMPT` value. Terminay SHALL NEVER splice the prompt into the command line, expand or template it, or interpret it. The action SHALL be agent-neutral: Terminay SHALL NOT name, detect, or add arguments for any agent program, and the command that receives the prompt is solely the one the user wrote. A prompt-agent action with an empty command or an empty prompt SHALL be refused on save. The prompt SHALL be shown in full wherever the automation's definition is shown.

#### Scenario: Multi-line prompt with shell metacharacters

- **WHEN** an automation with command `claude "$PROMPT"` and a three-line prompt containing quotes, `$(date)`, and a backtick runs
- **THEN** the command's process receives the prompt as one argument, identical to what the user typed, and no part of it is executed by the shell

#### Scenario: Any agent program

- **WHEN** an automation's command is `printenv PROMPT`
- **THEN** the run's output is the prompt text and nothing agent-specific is added to the command or its environment

#### Scenario: Scheduled prompt

- **WHEN** a daily automation prompts an agent
- **THEN** the command runs in a new automation terminal in the configured working directory and the run is logged with its exit code

#### Scenario: Missing prompt

- **WHEN** a user saves a prompt-agent action whose prompt is empty
- **THEN** the save is refused, naming the prompt

#### Scenario: Run-command runs carry no prompt

- **WHEN** a run-command action runs
- **THEN** Terminay sets no `PROMPT` variable for it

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

### Requirement: Run outcomes use the shared status words
A run's outcome SHALL be shown as one of the shared status words, with the finer state as detail where the word alone would lose it: Working for a run in progress, Done for one that succeeded, Failed with its exit code or "timed out", and Stopped for one that was stopped or skipped, with the reason it was skipped.

#### Scenario: A command that exits with 3
- **WHEN** a run's command exits with code 3
- **THEN** the run reads Failed, exit 3

#### Scenario: A run that was skipped
- **WHEN** an occurrence is skipped because the previous run was still running
- **THEN** it reads Stopped, skipped: the previous run was still running

### Requirement: The editor's Save always answers
Save SHALL stay enabled while the form can be edited. The editor SHALL focus a locally refused field and show its error on that field. A blank Name SHALL stop submission, retain the draft, and bring the field and its accessible error description into view together. A server refusal SHALL appear above the form in the server's words, except a conflict governed by **Saving keeps changes made elsewhere**.

#### Scenario: A cooldown that is not a number
- **WHEN** a user types "soon" as the cooldown and presses Save
- **THEN** the cooldown field says it must be a whole number of seconds and has focus, and nothing is sent

#### Scenario: Creating an automation with an empty name
- **WHEN** a user leaves Name empty or enters only whitespace, fills the other fields with valid values, and presses Create automation from the bottom of the form
- **THEN** Name and its inline error are visible together, Name has focus and is described by “Enter a name for this automation.”, the draft retains its values, and nothing is sent
- **AND** supplying a valid name clears the error and allows the original draft to be saved

#### Scenario: Clearing the name in an existing automation
- **WHEN** a user clears the Name of an existing automation and submits the editor
- **THEN** the editor shows and focuses Name with the same inline error, keeps other unsaved edits, and does not change the saved automation
- **AND** supplying a valid name allows the edits to be saved

### Requirement: Saving keeps changes made elsewhere

Saving an automation's editor SHALL NEVER overwrite a change made to that automation since the editor read it, whether made on another client, in another tab or by an agent. When the automation has changed, the server SHALL NOT be written, and the editor SHALL stay open with what was typed, say that the automation changed elsewhere, and offer to load the newer copy in place of what was typed. A save of a deleted automation SHALL NOT recreate it. A change to another automation SHALL NOT stop a save unless automations keep changing while it is sent, in which case the editor SHALL say that nothing was saved.

#### Scenario: Changed and disabled on another client

- **WHEN** a user saves a new name in an editor opened before another client changed the automation's command and disabled it
- **THEN** the automation keeps the new command and stays disabled, and the editor says it changed elsewhere and keeps the typed name

#### Scenario: Loading the newer copy

- **WHEN** the user loads the newer copy from that notice
- **THEN** the editor shows the automation as it now is, and saving it works

#### Scenario: Another automation changed

- **WHEN** a user saves an editor after a different automation was changed
- **THEN** the automation is saved without a notice

#### Scenario: Deleted before saving

- **WHEN** a user saves an editor whose automation another client has just deleted
- **THEN** the automation is not recreated

### Requirement: A failed refresh keeps the automations on show
When reading a server's automations fails after they were read before, the Automations section, an automation and a run SHALL keep showing what was read. A notice above SHALL say the automations may be out of date, when they were last loaded and why, and SHALL offer Retry. The notice SHALL go when a read works. A server whose automations were never read SHALL show that they are unavailable, with Try again.

#### Scenario: The server cannot be read
- **WHEN** two automations are listed and a later read fails
- **THEN** both stay listed under "These automations may be out of date", with the time they were last loaded and Retry

#### Scenario: The read works again
- **WHEN** a read succeeds
- **THEN** the notice goes

#### Scenario: Never read
- **WHEN** the first read of a server's automations fails
- **THEN** the section says this server's automations are unavailable and offers Try again

### Requirement: Deleting an automation offers Undo
Delete automation SHALL ask nothing, on a wide window and on a phone alike: the automation's tab closes, the list comes forward without it and a toast on the list's page offers Undo for 10 seconds. The server SHALL be told only when the toast goes. Undo SHALL put the automation back with its history. A refused deletion SHALL put it back and say why. Where the list cannot show the toast, Delete SHALL ask through the shared confirmation.

#### Scenario: Deleting from the More menu
- **WHEN** a user chooses Delete automation from the More menu of "Nightly build"
- **THEN** nothing is asked, the list shows no "Nightly build" and a toast reads "Nightly build deleted." with Undo

#### Scenario: Undo
- **WHEN** the user presses Undo on that toast
- **THEN** "Nightly build" is listed again with the same runs, and the server was never told to delete it

#### Scenario: The toast goes
- **WHEN** the toast is closed or its time runs out
- **THEN** the automation is deleted on the server, and tabs that held edits to it close and say so

#### Scenario: The server refuses
- **WHEN** the server refuses the deletion
- **THEN** the automation is listed again under a notice that says it was not deleted and why

#### Scenario: Deleting on a phone
- **WHEN** a user chooses Delete automation from the More menu of "Nightly build" on a phone
- **THEN** nothing is asked, the Automations page comes back without "Nightly build", and a toast along its bottom edge reads "Nightly build deleted." with Undo

#### Scenario: Undo on a phone
- **WHEN** the user presses Undo on that toast on a phone
- **THEN** "Nightly build" is listed again and its tab counts are as they were

#### Scenario: A list with no toast
- **WHEN** the Automations list cannot be brought on screen when an automation is deleted
- **THEN** the workspace asks "Delete Nightly build?" and nothing is deleted until the user confirms

### Requirement: A reconnect keeps automation tabs as they were
When a server's connection is replaced or drops while the server stays attached, the automations, runs and missed records read from it SHALL stay on show until the new connection answers, and SHALL then be replaced by what it answers. An editor or new automation tab SHALL keep its fields, including unsaved edits, through the reconnect, and SHALL NOT fall back to a loading placeholder.

#### Scenario: Typing through a link blip
- **WHEN** a person has typed a name into a new automation and the server's connection is replaced
- **THEN** the editor stays on show with the typed name while the new connection reads, and after it answers

#### Scenario: The link drops and comes back
- **WHEN** the server stays attached but has no connection for a moment, then reconnects
- **THEN** the editor stays on show with its unsaved fields throughout

### Requirement: Runs are unknown until read
A server's runs SHALL be unknown until a runs read on one of its connections has answered. A Run tab SHALL NOT judge its run removed while runs are unknown; once they are known, it SHALL close only as the rules for a removed run say.

#### Scenario: Definitions answer before runs
- **WHEN** a Run tab is open, the connection is replaced, and the new connection answers the automations read before the runs read
- **THEN** the Run tab stays open showing its run, and stays open once the runs read lists the run

#### Scenario: Runs cannot be read
- **WHEN** a Run tab is open and the server answers the automations read but refuses the runs read, before runs were ever read
- **THEN** the tab says the server's runs could not be read, with the reason and Try again, and does not close

#### Scenario: A run removed while disconnected
- **WHEN** a run was removed on another client while this device was reconnecting
- **THEN** its Run tab stays open until a runs read on the new connection answers, and closes when that read no longer lists the run
