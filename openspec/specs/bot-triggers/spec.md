# bot-triggers Specification

## Purpose

Define bot schedules and event triggers, bounded firing admission, and management through the shared scheduler.

## Requirements

### Requirement: Bot trigger definition

The bot SHALL be able to manage its own triggers through authenticated runtime tools as specified by bot-message-log. Agent operations SHALL use the same validation, persistence and scheduler as the user interface, and SHALL not grant access to another bot's triggers.

A bot SHALL have at most 50 triggers. Each trigger SHALL have:

- a name;
- an enabled state;
- exactly one schedule or event;
- a prompt of at most 32 KiB of UTF-8;
- optionally, a gate, as specified by Trigger gate.

A trigger that fires SHALL start a new session of its bot, with the prompt as the first message, unless its gate skips the firing. A trigger with an empty prompt SHALL be refused on save, naming the prompt. A disabled trigger SHALL NEVER fire. A trigger SHALL belong to its bot alone, and SHALL be removed with it. Edits SHALL apply to firings that occur after the edit: a firing uses the prompt and the gate its trigger had when the firing occurred.

#### Scenario: Trigger starts a session

- **WHEN** a trigger with the prompt "Check the nightly build and summarise failures" fires while its bot is idle
- **THEN** a new session of its bot starts with that prompt as its first message

#### Scenario: Disabled trigger

- **WHEN** a disabled trigger's schedule comes due
- **THEN** no session starts

#### Scenario: Gate edited after a firing occurred

- **WHEN** a trigger fires, and its gate is changed before that firing has started its session
- **THEN** that firing is decided by the gate the trigger had when it fired

### Requirement: Schedule triggers

A schedule trigger SHALL be one of the following:

- **once**, at a date and time;
- **every** N minutes or hours, where N is at least 5 minutes;
- a standard five-field **cron** expression.

The editor SHALL describe the schedule in plain words, and SHALL preview its next five firings before saving. A schedule that cannot be parsed, or that never matches, SHALL be refused.

#### Scenario: Weekday cron

- **WHEN** a user chooses weekdays at 09:00
- **THEN** the schedule is `0 9 * * 1-5`, is described as every weekday at 09:00, and previews the next five firings

#### Scenario: Interval too short

- **WHEN** a user saves an every-2-minutes trigger
- **THEN** the save is refused, naming the 5-minute minimum

### Requirement: Schedule semantics

Each kind of schedule SHALL be evaluated as follows:

- **Cron** schedules SHALL use the same parser, presets, time zone, and one-minute resolution as automation schedules. The server's local time zone applies, including its daylight-saving rules.
- **Every** schedules SHALL be anchored at the time the trigger was last saved or enabled, and SHALL be measured in elapsed time. Daylight-saving changes SHALL NOT shift them. After a restart, the next firing SHALL be computed from the anchor.
- **Once** triggers SHALL be disabled after they fire.

#### Scenario: Interval across a restart

- **WHEN** a trigger set to every 6 hours was enabled at 08:00 and the server restarts at 12:00
- **THEN** the next firing is 14:00

#### Scenario: Interval across daylight saving

- **WHEN** an every-1-hour trigger runs across the night the clocks go back
- **THEN** it fires once every 60 elapsed minutes

### Requirement: Event triggers

An event trigger SHALL fire on one of the Terminay events that automations offer, observed across every project on the owning server and following the same firing rules. Activity inside a bot's own container SHALL NOT raise these events.

The session SHALL receive the event's context as a bounded block after the prompt, with the same fields an automation run receives. The context SHALL NEVER contain capability tokens, secrets, terminal output, or provider journal content.

#### Scenario: Agent needs input in a project

- **WHEN** an agent in any project enters `waiting` and a bot has an enabled Agent needs input trigger
- **THEN** a session of that bot starts with the trigger's prompt followed by the event's subject terminal title, project title, and agent provider

#### Scenario: No sensitive context

- **WHEN** an event trigger's session starts
- **THEN** its first message contains no capability token, secret, terminal output, or provider journal content

### Requirement: Busy, overlapping, and missed firings

- **Bot busy.** A trigger SHALL start a fresh execution while work capacity is available and otherwise wait in the bounded execution queue. Completed providers SHALL not be retained.
- **Queue full.** If the bot's queue already holds 20 items, the firing SHALL be skipped, with the reason "bot busy".
- **Trigger disabled or deleted.** Disabling or deleting a trigger SHALL remove its pending firing.
- **Already pending.** If the same trigger already has a pending firing, the new firing SHALL be skipped and recorded with the reason "bot busy". An execution that has not reached task hand-over SHALL count as its trigger's pending firing. When the next firing is due, that execution SHALL be handled as specified by bot-execution-resilience: replaced when it is waiting, and allowed to finish its current attempt when one is in progress.
- **Waiting for you.** A trigger that is paused because it waits for the user SHALL skip its firing, with the reason "waiting for you".
- **Server was off.** A schedule whose time passed while the server was not running SHALL be skipped, not caught up. The trigger SHALL show its missed firings until the user dismisses them.
- **Cannot start.** A firing that cannot start a session SHALL be recorded as failed with the reason. The reasons are: container engine unavailable, agent not ready, or image out of date and building failed.

#### Scenario: Bot busy

- **WHEN** a trigger comes due while its bot runs a chat turn
- **THEN** the firing starts an independent execution if work capacity permits, otherwise it waits until capacity becomes available

#### Scenario: Second firing while pending

- **WHEN** an every-5-minutes trigger comes due again while its previous firing is still queued
- **THEN** the new firing is recorded as skipped because the bot is busy

#### Scenario: Next firing while a retry waits

- **WHEN** an every-5-minutes trigger comes due while its previous execution is waiting for a startup retry
- **THEN** the waiting execution ends as failed, replaced by the next firing, and the new firing starts a fresh execution

#### Scenario: Server was off

- **WHEN** the server starts after a daily trigger's due time has passed
- **THEN** no session starts for that firing and the trigger shows one missed firing

#### Scenario: Engine unavailable

- **WHEN** a trigger fires while the container engine is not running
- **THEN** the firing is recorded as failed, with engine not running as the reason

### Requirement: Triggers tab

The Triggers tab SHALL list a bot's triggers. For each, it SHALL show the kind, a plain-words description, whether it is enabled, its last firing and that firing's outcome, and its next firing. It SHALL also show the bot's upcoming firings, across all its triggers, in time order for the next seven days.

Each trigger SHALL offer edit, enable or disable, delete, and **Run now**. Run now SHALL queue a session whose origin is Run now, whether or not the trigger is enabled.

The context rail of the bot tab SHALL show the next three distinct triggers to fire, each once at its next firing, in time order. A trigger with further firings in the upcoming window SHALL carry a repeat mark.

The Triggers page SHALL use the available panel width, retaining the panel's standard padding. Its toolbar, trigger list and empty state SHALL not be constrained by a fixed maximum content width.

#### Scenario: Wide bot panel

- **WHEN** a user opens Triggers in a wide bot panel
- **THEN** its toolbar and list or empty state span the available width inside the standard padding

#### Scenario: Run now

- **WHEN** a user chooses Run now on a disabled trigger of an idle bot
- **THEN** a session with origin Run now starts with that trigger's prompt, and the trigger stays disabled

#### Scenario: Upcoming firings

- **WHEN** a bot has an hourly trigger and a daily trigger
- **THEN** the Triggers tab shows their firings for the next seven days interleaved in time order

#### Scenario: Repeating trigger in the rail

- **WHEN** a bot has a trigger firing every minute and a daily trigger
- **THEN** the context rail lists each trigger once at its next firing, and the every-minute trigger shows a repeat mark

### Requirement: Automations keep their behaviour on the shared scheduler

Automations and bot triggers SHALL share one schedule engine and one event fan-out. Every automation requirement SHALL hold unchanged on the shared engine.

#### Scenario: Automation unaffected

- **WHEN** a bot trigger and an automation are both due in the same minute
- **THEN** each fires once under its own rules, and the automation's run log is the same as it would be with no bots present

### Requirement: Trigger source picker and quick start

The trigger editor SHALL choose a trigger's source from a single picker that groups the sources under Files, Network, Commands, and Time, and that describes each source in a line of its own. The editor's other choices SHALL use the same picker.

A bot with no triggers SHALL show one empty state that offers a quick start for each source, and choosing one SHALL open the editor on that source. While a bot with no triggers is being given its first, the editor SHALL be shown without an empty list beside it.

#### Scenario: Choosing a source

- **WHEN** a user opens the Source picker in the trigger editor
- **THEN** it lists the sources under Files, Network, Commands, and Time, each with a description, and choosing one switches the editor to that source

#### Scenario: Quick start

- **WHEN** a bot has no triggers and the user chooses File or folder changes in the empty state
- **THEN** the trigger editor opens alone, on the File or folder changes source

### Requirement: Trigger table and editor sheet

The Triggers tab SHALL list a bot's triggers in a table. Each row SHALL show the trigger's source, name and plain-words condition, its status, when it was last checked, its last firing, its next firing, an enable control, Run now, Sessions, and delete. Activating a row SHALL open the trigger editor as a sheet over the table. The sheet for a saved trigger SHALL also offer Sessions. Sessions SHALL open the bot's Sessions tab filtered to the sessions that trigger started, as specified by terminay-bots. Closing the sheet SHALL keep an unsaved draft for when the same trigger, or a new trigger, is opened again.

#### Scenario: A trigger that checks without firing

- **WHEN** a command trigger fires when its output starts matching, and its output keeps matching
- **THEN** its row shows a recent last check while its last firing stays at the moment it started matching

#### Scenario: Reopening a draft

- **WHEN** a user closes the sheet with unsaved changes to a new trigger and then chooses New trigger
- **THEN** the sheet opens with those changes

#### Scenario: Showing a trigger's sessions

- **WHEN** a user chooses Sessions on the row of a trigger that has fired twice and been run once with Run now
- **THEN** the Sessions tab opens listing those three sessions, with a filter control naming the trigger

#### Scenario: Sessions from the editor sheet

- **WHEN** a user chooses Sessions in the sheet of a saved trigger
- **THEN** the Sessions tab opens filtered to that trigger

#### Scenario: Triggers with the same name

- **WHEN** two triggers share a name and a user chooses Sessions on one of them
- **THEN** only the sessions of the chosen trigger are listed

#### Scenario: A new trigger has no Sessions action

- **WHEN** the sheet is open for a trigger that has not been saved
- **THEN** the sheet does not offer Sessions

### Requirement: A reopened trigger sheet is current

A sheet whose form has no unsaved changes SHALL show the trigger as it is, including changes made while the sheet was closed or since it was opened. A form has no unsaved changes while every value it holds, including one typed for a source since switched away from, is as it was loaded. A sheet with unsaved changes SHALL keep them.

#### Scenario: Reopening a trigger that changed while closed

- **WHEN** a user closes the sheet of an enabled trigger without editing it, the trigger is switched off in the table and its prompt is rewritten, and the user opens it again
- **THEN** the sheet shows the trigger switched off with the new prompt, and saving another edit keeps both

#### Scenario: Opened before the table has caught up

- **WHEN** a user switches a trigger off and opens its sheet before the table has been read again
- **THEN** the sheet shows the trigger switched off once it has been

#### Scenario: An edit that was undone

- **WHEN** a user changes a field, changes it back, closes the sheet, and opens it again after the trigger changed
- **THEN** the sheet shows the trigger as it is now

#### Scenario: Keeping unsaved edits

- **WHEN** a user closes the sheet of a saved trigger with unsaved edits, the trigger changes, and the user opens it again
- **THEN** the sheet shows the unsaved edits

### Requirement: Trigger validation waits for the user

The trigger editor SHALL NOT show a problem with a form the user has not edited. After an edit, a problem with the condition SHALL be shown inline in the When section. A refused save SHALL show its reason beside the save control. A preview that the server cannot compute SHALL NOT be shown as an error.

#### Scenario: Typing a match

- **WHEN** a user is part-way through typing the text to match
- **THEN** no error banner appears, and saving with an invalid condition shows the reason beside Save

### Requirement: Explicit repeat firing

For a match on text, a regular expression, or an exit code, the editor SHALL offer a choice between firing when the result starts matching and firing on every matching check, and SHALL describe each.

#### Scenario: Choosing repeat firing

- **WHEN** a user chooses On every matching check for a command whose output always matches
- **THEN** each check starts a session

### Requirement: Trigger health agrees with whether the trigger can fire

A trigger's reported health state SHALL be `disabled` exactly when the trigger is disabled or its bot is disabled. An enabled trigger on an enabled bot SHALL report `waiting` until its source reports a more specific state, including after it is created, enabled or retried, and after it fires on a schedule. Re-enabling a bot SHALL keep any specific state its triggers last reported.

#### Scenario: A new interval trigger

- **WHEN** a user creates an enabled interval trigger and it has not yet fired
- **THEN** its health state is `waiting`

#### Scenario: A trigger created disabled

- **WHEN** a user creates a trigger with its enable switch off
- **THEN** its health state is `disabled`

#### Scenario: Re-enabling a trigger

- **WHEN** a user disables a trigger and then enables it again
- **THEN** its health state is `disabled` while it is off and `waiting` once it is back on, before any check runs

#### Scenario: An interval trigger after it fires

- **WHEN** an enabled interval trigger fires on its schedule
- **THEN** its health state is not `disabled`

#### Scenario: A one-shot trigger after it fires

- **WHEN** a once trigger fires and is disabled as a result
- **THEN** its health state is `disabled`

#### Scenario: Disabling the bot

- **WHEN** a user disables a bot whose triggers are enabled
- **THEN** every one of its triggers reports `disabled` health, although each trigger's switch is still on

#### Scenario: Enabling a trigger while its bot is disabled

- **WHEN** a user enables a trigger on a disabled bot
- **THEN** its health state stays `disabled` until the bot is enabled

#### Scenario: Re-enabling the bot

- **WHEN** a bot is enabled again after its triggers were disabled with it
- **THEN** a trigger that never reported anything reports `waiting`, and a trigger whose last report was `healthy` or `failed` reports that state again

#### Scenario: Retrying a trigger

- **WHEN** a user retries an enabled trigger
- **THEN** its health state is never `disabled`, and a schedule trigger, which runs no check, reports `waiting`

#### Scenario: A stored disabled state on an active trigger

- **WHEN** the server lists an enabled trigger on an enabled bot whose stored health state is `disabled`
- **THEN** it reports `waiting`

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

### Requirement: Source runs that end without a result are classified

A source run that ends without a result frame SHALL be classified from server state and exit status, never stderr text, in this order: cancelled; over time limit (the source's deadline or the test window fired); worker not executable (exit 126 or 127); otherwise interrupted, including a broken stream or unknown exit. Existing engine and process-limit causes SHALL be kept.

#### Scenario: The worker cannot be executed

- **WHEN** a command check's exec exits 127 without output because the source worker is missing or not executable
- **THEN** the reason says the source worker could not be executed in the bot's container and that recreating the bot updates its image

#### Scenario: Host wakes from sleep during a check

- **WHEN** a command check's exec stream ends or errors without output and the exit status is not 126 or 127
- **THEN** the check is classified as interrupted, and its reason says the check was interrupted before it reported, without telling the owner to recreate the bot

#### Scenario: Test window is shorter than the command

- **WHEN** a trigger test runs a command that takes longer than the 10-second test window
- **THEN** the test fails with a reason naming the 10-second limit

#### Scenario: Container runs out of processes

- **WHEN** a check ends without output and the existing process-limit classification finds the container at its process limit
- **THEN** the health error keeps the process-limit cause

### Requirement: Source run reasons include bounded redacted diagnostics

A reason for a source run that ended without a result SHALL include the exit status (or say it is unknown) and at most 1 KiB from the tail of the worker's stderr. Stderr SHALL be bounded while it is read. The tail SHALL be redacted with the bot's credential and header secrets before it is stored in health or passed to a failure follow-up. A partial line at the start of the retained tail SHALL be dropped. If redaction is unavailable, the stderr tail SHALL be omitted.

#### Scenario: Worker stderr contains a secret

- **WHEN** an interrupted run's stderr contains one of the bot's secrets
- **THEN** the stored health error shows `[redacted]` in its place

#### Scenario: Large stderr

- **WHEN** an interrupted run writes several megabytes of stderr
- **THEN** the reason contains at most 1 KiB of it and the server holds only a bounded tail while reading

### Requirement: An interrupted polled check is retried once

A live command or HTTP check classified as interrupted SHALL be retried once, about 5 seconds later, in the same check, only after cleanup of the first run succeeded. Otherwise it SHALL fail at once. While waiting, health SHALL be *retrying*, with the reason and the next retry time. Only a failed retry SHALL record the check as failed, with its reason. Tests and other classifications SHALL NOT retry.

#### Scenario: One interruption recovers

- **WHEN** a command check is interrupted and its retry returns a result
- **THEN** the result is evaluated as that check's observation and health becomes healthy

#### Scenario: Interrupted twice

- **WHEN** a command check is interrupted and its retry is interrupted as well
- **THEN** health becomes failed with the second interruption's reason

#### Scenario: Over the time limit

- **WHEN** a live command check exceeds its time limit
- **THEN** it fails at once without a retry

### Requirement: A connected event stream starts a new retry budget

The server SHALL reconnect a failed or ended SSE source up to five times in a row, with a growing delay, and then record the trigger as failed with no next retry. A run that delivers an event, or stays open for at least 10 seconds after reporting *connected*, SHALL start a new budget and delay. A source blocked by a resource limit, or cancelled, SHALL NOT be retried.

#### Scenario: A quiet stream is closed over and over

- **WHEN** a quiet SSE stream connects, stays open for a minute and ends, many more than five times
- **THEN** the trigger reconnects every time and is never failed

#### Scenario: The stream cannot be reached

- **WHEN** an SSE source fails without connecting on its first run and on five retries
- **THEN** the trigger is failed and has no next retry

#### Scenario: The stream drops as soon as it connects

- **WHEN** an SSE stream reports connected and ends within 10 seconds without an event, on its first run and on five retries
- **THEN** the trigger is failed and has no next retry

#### Scenario: A stable connection after failures

- **WHEN** an SSE source fails four times, then stays connected for 10 seconds and ends
- **THEN** it has five retries again, starting at the shortest delay

### Requirement: A pending retry is cancelled with its trigger

A pending retry SHALL be cancelled when its trigger is disabled, edited, reset or deleted, when its bot is disabled, or when the server stops. A retry SHALL NOT overlap another check of the same trigger. A scheduled check that falls due while the retry is pending SHALL NOT start alongside it; the trigger's next check after the retry covers that time.

#### Scenario: Trigger disabled during the retry delay

- **WHEN** a trigger is disabled while its interrupted check waits to retry
- **THEN** the retry does not run

### Requirement: Trigger failure settings

Each trigger SHALL have two failure settings:

- **Startup retries**, a whole number from 0 to 3, default 3: how many times an execution it starts retries a temporary startup failure, as specified by bot-execution-resilience.
- **When the bot needs you**, either **Pause this trigger**, the default, or **Keep running**: what the trigger does while the user owes it an action.

The trigger editor SHALL offer both settings and describe each in plain words. Runtime trigger tools SHALL read and write them under the same validation as the editor. A value outside its range SHALL be refused on save, naming the setting. A trigger saved without these settings SHALL use the defaults. Startup retries SHALL be read when an execution is created, so an edit does not change an execution already in progress. When the bot needs you SHALL take effect immediately, including for a trigger that is already waiting for the user.

#### Scenario: Defaults

- **WHEN** a user creates a trigger without changing its failure settings
- **THEN** it has Startup retries 3 and pauses when the bot needs the user

#### Scenario: Editing retries during a retry

- **WHEN** a user changes Startup retries from 3 to 0 while an execution of that trigger waits for its second attempt
- **THEN** that execution still makes up to 3 retries, and later executions make none

#### Scenario: Switching a waiting trigger to Keep running

- **WHEN** a paused trigger that is waiting for the user is switched to Keep running
- **THEN** its next due firing starts an execution, and it still shows Needs you

#### Scenario: Out-of-range retries

- **WHEN** a bot's trigger tool saves Startup retries 5
- **THEN** the save is refused, naming Startup retries and its range of 0 to 3

### Requirement: A trigger can wait for the user

A trigger with a blocker recorded by a `needs-human` outcome, as specified by bot-execution-resilience, SHALL be *waiting for the user* until the user chooses **Resume**, the bot reports `fixed` for it, or the trigger is deleted. Disabling and enabling the trigger SHALL NOT clear the blocker. While it waits:

- a trigger set to Pause this trigger SHALL NOT start executions for its firings. Each due firing, and each of its firings already queued but not yet started when the blocker is recorded, SHALL be recorded as skipped with the reason "waiting for you". The check SHALL also be made when queued work is admitted;
- a trigger set to Keep running SHALL keep firing as usual;
- Run now SHALL still start an execution and SHALL NOT clear the blocker.

Resume SHALL clear the blocker. A paused trigger SHALL fire again at its next due firing after Resume, without catching up on firings skipped while it waited. The blocker SHALL survive a server restart.

#### Scenario: Paused trigger has nothing coming up

- **WHEN** a trigger is paused because it waits for the user
- **THEN** its row shows Next as Paused and its firings are left out of the upcoming list until Resume

#### Scenario: Paused trigger comes due

- **WHEN** an hourly trigger set to Pause this trigger is waiting for the user and its next hour comes due
- **THEN** no execution starts and the firing is recorded as skipped with the reason "waiting for you"

#### Scenario: Blocker recorded while a firing is queued

- **WHEN** a paused-mode trigger's firing is queued behind other work and a sibling execution reports `needs-human` for that trigger
- **THEN** the queued firing is skipped with the reason "waiting for you" and never starts

#### Scenario: User resumes

- **WHEN** the user chooses Resume on that trigger at 10:20
- **THEN** its blocker clears and its 11:00 firing starts an execution, with no catch-up for 10:00

#### Scenario: Keep running

- **WHEN** a trigger set to Keep running is waiting for the user and comes due
- **THEN** it starts an execution as usual and still shows Needs you

#### Scenario: Restart while waiting

- **WHEN** the server restarts while a trigger is waiting for the user
- **THEN** the trigger is still waiting for the user, with the same reason and action

### Requirement: Needs you is shown on the trigger

The Triggers table row and the editor sheet of a trigger that is waiting for the user SHALL show a **Needs you** status in an attention tone, the stored reason and action, and a **Resume** control. The turned-off status SHALL take precedence over Needs you in the row's status. Resume SHALL also be offered while the trigger or its bot is disabled. Choosing Resume in the editor sheet SHALL read the triggers, their firings and the upcoming list again at once, and SHALL leave the sheet open with its unsaved changes intact. It SHALL NOT save them.

#### Scenario: Row shows the action

- **WHEN** a trigger is waiting for the user with the action "Add the support portal password to the bot's secrets"
- **THEN** its row shows Needs you, that action, and Resume

#### Scenario: Disabled and waiting

- **WHEN** a trigger waiting for the user is disabled
- **THEN** its row status shows Stopped, turned off and the row still offers Resume

#### Scenario: Resume in the sheet with unsaved changes

- **WHEN** a user rewrites the prompt in the sheet of a waiting trigger and chooses Resume
- **THEN** the sheet stays open with the rewritten prompt, its Needs you banner goes, and the trigger's stored prompt is unchanged

### Requirement: Missed firings are counted within a bound

When a trigger's schedule fell due while the server was not running, the trigger SHALL record the number of missed firings up to a fixed bound and the time of the latest miss, without evaluating every missed firing one at a time on the server's event loop. The firings themselves remain skipped, as the missed-firings rule requires.

#### Scenario: Frequent schedule after a long outage

- **WHEN** a per-minute trigger's server starts after being off for months
- **THEN** the trigger shows its missed firings with a count up to the fixed bound, and the server does not evaluate every missed minute

#### Scenario: Outage longer than the count bound

- **WHEN** a trigger misses more firings than the fixed bound
- **THEN** it shows the bound as its missed count and the exact time of its latest missed firing

### Requirement: A firing's reason is bounded

A firing's recorded reason SHALL be at most 1 KiB of UTF-8. Whenever a firing is recorded, a longer reason, from any source, SHALL be cut to its first 1 KiB on a character boundary, without NUL characters. A reason left empty or blank SHALL be recorded as no reason.

#### Scenario: A triggered execution fails with a long reason

- **WHEN** a triggered execution fails before hand-over with a reason longer than 1 KiB, such as an adapter check that reports a long traceback
- **THEN** the execution is recorded as failed with its own reason, the firing is recorded as failed with the first 1 KiB of that reason, a failure follow-up starts as for any other lasting failure, and the bot is not blocked, so its next firing starts an execution

#### Scenario: The cut falls inside a character

- **WHEN** a firing's reason has a multi-byte character spanning the 1 KiB boundary
- **THEN** the recorded reason ends before that character and is valid UTF-8 of at most 1 KiB

### Requirement: Firing bookkeeping does not fail its execution

Updating a firing from its execution SHALL NOT change the execution's outcome or reason, its failure follow-up, or whether its bot is blocked. A firing that cannot be updated SHALL be logged and left as it was, and the bot's other firings SHALL still be updated.

#### Scenario: A firing update fails

- **WHEN** updating a firing from its execution's change fails
- **THEN** the failure is logged with the bot, the firing keeps its previous record, the execution keeps the state and reason it was given, and the bot's queue continues

### Requirement: Edits apply to a running source's next event

Saving an enabled SSE or file-watch trigger without changing its source SHALL NOT restart that source: an SSE stream SHALL keep its connection and cursor, and a file watch its baseline. The next event that source reports SHALL be recorded with the trigger's saved name, prompt and gate. A firing recorded before the save SHALL keep the name, prompt and gate it was recorded with.

#### Scenario: Prompt and name edited on a running SSE trigger

- **WHEN** an enabled SSE trigger named "Old name" with the prompt "OLD" is saved as "New name" with the prompt "NEW" and the same URL, and its stream then delivers a new event
- **THEN** the stream is not reconnected, the firing is recorded under "New name", and its session starts with "NEW"

#### Scenario: Gate added to a running file-watch trigger

- **WHEN** a gate is added to an enabled file-watch trigger without changing its path, and a watched file then changes
- **THEN** the gate runs for that change, and a gate that prints text skips the firing

#### Scenario: Gate replaced on a running trigger

- **WHEN** an enabled SSE or file-watch trigger's gate "/old.sh" is replaced by "/new.sh" without changing its source, and the source then reports an event
- **THEN** "/new.sh" runs for that event and "/old.sh" does not

#### Scenario: Gate removed from a running trigger

- **WHEN** the gate is removed from an enabled SSE or file-watch trigger without changing its source, and the source then reports an event
- **THEN** no gate runs and the session starts with the saved prompt

#### Scenario: Source position survives the edit

- **WHEN** an SSE trigger's stream has delivered event "e1" and the trigger is saved with a new prompt and the same URL, and the stream then delivers "e1" again
- **THEN** "e1" is not fired a second time

#### Scenario: A firing recorded before the edit keeps its definition

- **WHEN** a running trigger records a firing and is then saved with a new name, prompt and gate before the source reports another event
- **THEN** the earlier firing keeps its original name, and only later events use the saved definition

#### Scenario: A condition failure after a rename

- **WHEN** a running SSE or file-watch trigger is renamed without changing its source, and its source then fails
- **THEN** the condition failure follow-up names the trigger by its new name

### Requirement: Triggers tab keeps up with streaming sessions

The Triggers tab SHALL read a bot's triggers, recent firings and upcoming firings together, as one read. Changes on the server SHALL re-read them at most about once a second, showing the latest state within about a second of the last change, and SHALL NOT start a read while one has been out for less than ten seconds. A trigger action, a save in the trigger editor, or a different bot SHALL read at once. An answer or error to an earlier read SHALL NOT replace a later one.

#### Scenario: A stream does not re-read on each update

- **WHEN** a bot's transcript grows ten times in 300 ms while the Triggers tab is open
- **THEN** the triggers, firings and upcoming firings are each read at most twice for that burst, once at its start and once after it, not once per update

#### Scenario: The latest state still shows

- **WHEN** a trigger fires in the middle of a burst of updates
- **THEN** the Triggers tab shows that firing within about a second of the burst's last update

#### Scenario: A slow read is not overlapped

- **WHEN** a triggers read takes three seconds to answer while a bot streams
- **THEN** no other read for server changes starts in that time, and once it answers the lists are read once more

#### Scenario: A read that never answers

- **WHEN** a read for server changes has not answered after ten seconds while a bot streams
- **THEN** the next update starts a fresh read, and the first read's answer, if it ever comes, is not shown

#### Scenario: An older answer never replaces a newer one

- **WHEN** the user chooses Run now while a slow read for an earlier update is still out, and the slow read answers last
- **THEN** the tab shows what the read after Run now returned, and the slow read's lists, or its error, are not shown

#### Scenario: An action answers at once

- **WHEN** the user enables a trigger while a bot streams
- **THEN** the tab reads the triggers as soon as the enable is answered, without waiting for the once-a-second read

### Requirement: Trigger gate

A trigger SHALL optionally have a **gate**: the path of a script in its bot's container. A gate SHALL be available for every trigger source. The path SHALL be absolute, or relative to the bot's home directory. It SHALL be at most 4096 bytes of UTF-8 and SHALL contain no line break or NUL; a gate outside these limits SHALL be refused on save, naming the gate. An empty gate SHALL mean the trigger has no gate.

When a firing whose origin is the trigger is about to start a session, the server SHALL first run the gate in the bot's container, as the bot user, with the bot's home directory as its working directory, with no arguments and a limit of 30 seconds for the script. A gate file that is executable SHALL be executed directly; one that is not SHALL be run with `bash`. The gate SHALL run only after the firing has passed the checks of Busy, overlapping, and missed firings, so a firing skipped as bot busy or waiting for you SHALL NOT run it. A trigger without a gate SHALL fire as if gates did not exist.

The gate's verdict SHALL be read from its standard output, ignoring leading and trailing white space:

- **Empty output and exit status 0** — the session starts.
- **Any text**, whatever the exit status — the firing is skipped, as specified by Gated firings are skipped, not failed.
- **Anything else** — the gate is broken, as specified by A broken gate fails open.

**Run now** SHALL NOT run the gate.

#### Scenario: Nothing to do

- **WHEN** a nightly trigger with the gate `./check-new-pulls.sh` comes due and the script prints "no pull requests today" and exits 0
- **THEN** no session starts

#### Scenario: Work to do

- **WHEN** the same trigger comes due and the script prints nothing and exits 0
- **THEN** a session starts with the trigger's prompt, exactly as it would without a gate

#### Scenario: White space only

- **WHEN** a gate prints only a blank line and exits 0
- **THEN** the session starts

#### Scenario: Output with a failing exit status

- **WHEN** a gate prints "nothing new" and exits 3
- **THEN** the firing is skipped with that output as its reason

#### Scenario: Gate on a file trigger

- **WHEN** a File or folder changes trigger with a gate fires and the gate prints "only lock files changed"
- **THEN** no session starts

#### Scenario: Run now bypasses the gate

- **WHEN** a user chooses Run now on a trigger whose gate would print "nothing to do"
- **THEN** the gate is not run and a session with origin Run now starts

#### Scenario: Distinct gated firings wait for capacity

- **WHEN** a gated trigger comes due twice while work capacity is occupied and both gates let their firing through
- **THEN** both firings wait under ordinary bounded admission, each gate runs once, and each firing starts its own session as capacity becomes available

#### Scenario: Script that is not executable

- **WHEN** a gate names a shell script without its executable bit and the script prints nothing
- **THEN** it is run with `bash` and the session starts

#### Scenario: Path with shell characters

- **WHEN** a gate's path contains a space, a quote and a `$`
- **THEN** the file at exactly that path is run and nothing else is executed

#### Scenario: Invalid gate path

- **WHEN** a trigger is saved with a gate containing a line break
- **THEN** the save is refused, naming the gate

### Requirement: A gate gives one verdict for a firing

A gate SHALL give at most one verdict for a firing while the server keeps running: once a verdict is reached, the gate SHALL NOT run again for that firing, however long the firing then waits to start. A gate run SHALL be ended without a verdict when its trigger is disabled or deleted, its bot is disabled, or the server stops. A verdict that arrives after any of those SHALL be discarded. A firing whose gate run ended without a verdict SHALL be handled as that action specifies; if the firing is still pending when dispatch resumes, including after a server restart, its gate SHALL run again.

#### Scenario: Verdict is kept while the firing waits

- **WHEN** a gate lets a firing through and the firing then waits for work capacity
- **THEN** the gate is not run again before its session starts

#### Scenario: Trigger disabled while its gate runs

- **WHEN** a user disables a trigger while its gate is running
- **THEN** the gate is ended, no session starts, and the firing is recorded as cancelled

#### Scenario: Bot disabled while a gate runs

- **WHEN** a bot is disabled while one of its gates is running and is enabled again later with the firing still pending
- **THEN** no session starts while the bot is disabled, and the gate runs again when dispatch resumes

#### Scenario: Server restarts during a gate

- **WHEN** the server stops while a gate is running and the firing is still pending after it starts again
- **THEN** the gate runs again for that firing

### Requirement: Gated firings are skipped, not failed

A firing skipped by its gate SHALL be recorded with the outcome `skipped` and a reason of `gate: ` followed by the gate's output. The output SHALL first be redacted with the bot's credentials, then have each run of white space replaced by one space, then be cut to at most 512 bytes of UTF-8, not counting the `gate: ` prefix. If redaction is unavailable, the reason SHALL be `gate` alone.

A gated firing SHALL start no session, SHALL NOT change the trigger's health, SHALL NOT start a failure follow-up, and SHALL NOT count as a failure of the trigger. A once trigger whose firing is gated SHALL still be disabled. An observation that fired the trigger SHALL stay observed: the gate skips the firing, it does not make the source report the same result again.

#### Scenario: Reason recorded

- **WHEN** a gate prints "no pull requests today"
- **THEN** the trigger's last firing shows skipped with the reason "gate: no pull requests today", and its health is unchanged

#### Scenario: Long output

- **WHEN** a gate prints 10 KiB of text
- **THEN** the firing's reason holds at most 512 bytes of it after the `gate: ` prefix

#### Scenario: Output contains a credential

- **WHEN** a gate's output contains one of the bot's credentials
- **THEN** the stored reason shows `[redacted]` in its place

#### Scenario: Redaction unavailable

- **WHEN** a gate prints text and the bot's credentials cannot be read to redact it
- **THEN** the firing is skipped with the reason `gate`

#### Scenario: No failure follow-up

- **WHEN** a gate skips a firing of a bot with Investigate failures on
- **THEN** no failure execution starts

#### Scenario: Gated once trigger

- **WHEN** a once trigger's gate prints "not needed"
- **THEN** the firing is recorded as skipped and the trigger is disabled

#### Scenario: Gated item is not reported again

- **WHEN** a command trigger that fires once per new item sees item 7, its gate skips the firing, and the next check still lists item 7
- **THEN** no further firing occurs for item 7

### Requirement: A broken gate fails open

A gate SHALL be *broken* for a firing when its run ends without a verdict for a reason other than cancellation: its file is missing or cannot be executed, it exits with a non-zero status and empty output, it exceeds its 30-second limit, its output is too large or is not UTF-8 text, or its run cannot be completed in the bot's container. A broken gate SHALL NOT skip the firing. The firing SHALL proceed to start its session under the ordinary rules, so a startup that then fails is recorded, retried and followed up exactly as for a trigger without a gate.

The session's first message SHALL carry, after the prompt, a note saying that the trigger's gate gave no verdict and the run started anyway. The session's bounded context block SHALL carry the gate's path, its exit status when the script ran to completion, and Terminay's reason when it did not. When the script ran to completion, the block SHALL also carry at most 1 KiB from the tail of its standard error, redacted with the bot's credentials before it is cut, and omitted if redaction is unavailable. The gate's path and error output SHALL be delivered only inside that block, as untrusted data. A broken gate SHALL NOT by itself change the trigger's health or start a failure follow-up.

#### Scenario: Missing script

- **WHEN** a trigger's gate names a file that does not exist and the trigger comes due
- **THEN** a session starts, its first message says the gate gave no verdict, and its context names the gate's path, a non-zero exit status and the error output

#### Scenario: Failing exit with no output

- **WHEN** a gate prints nothing to standard output, writes "token expired" to standard error and exits 2
- **THEN** a session starts whose context names exit status 2 and contains "token expired"

#### Scenario: Gate over its limit

- **WHEN** a gate is still running after 30 seconds
- **THEN** it is ended, and the session starts with a context reason saying the gate exceeded its time limit, without error output

#### Scenario: Credential in the gate's error output

- **WHEN** a broken gate's standard error contains one of the bot's credentials
- **THEN** the context shows `[redacted]` in its place

#### Scenario: Gate and startup both fail

- **WHEN** a gate cannot be run because the container engine is not running
- **THEN** the firing is recorded as failed with engine not running as the reason, as it would be without a gate

### Requirement: Gate field in the trigger editor

The trigger editor SHALL offer an optional Gate field for every source. It SHALL describe the gate in plain words: that it is a script in the bot's container run each time the trigger fires, that the run is skipped when the script prints any text and the text is kept as the reason, that the bot runs when it prints nothing, and that Run now ignores it. A saved trigger's gate SHALL be shown in the field when the trigger is edited, and clearing the field SHALL remove the gate.

#### Scenario: Adding a gate

- **WHEN** a user types `./check-new-pulls.sh` into the Gate field of a schedule trigger and saves
- **THEN** the trigger is saved with that gate, and reopening it shows the gate in the field

#### Scenario: Clearing a gate

- **WHEN** a user empties the Gate field of a gated trigger and saves
- **THEN** the trigger has no gate and its next firing starts a session without running a script

### Requirement: Runtime trigger tools explain the gate

The bot's runtime trigger tools SHALL read and write the gate under the same validation as the editor. The tools that create and replace a trigger SHALL describe the gate to the agent: what its output means, that a broken gate still starts the run, and that Run now bypasses it. They SHALL tell the agent to give a trigger a gate whenever a cheap check can tell that a run would have nothing to do, so that the trigger does not start wasteful AI sessions. The gate SHALL NOT be returned by the tools through which another bot inspects this one.

#### Scenario: Bot creates a gated trigger

- **WHEN** an execution calls `triggers_create` with a draft whose gate is `/home/bot/gates/new-pulls.sh`
- **THEN** the trigger is created with that gate, and `triggers_get` returns it

#### Scenario: Guidance in the tool

- **WHEN** an agent lists its runtime tools
- **THEN** the description of `triggers_create` tells it to add a gate when a cheap check can rule out a pointless run

#### Scenario: Invalid gate from a tool

- **WHEN** an execution calls `triggers_update` with a gate longer than 4096 bytes
- **THEN** the call is refused, naming the gate

#### Scenario: Another bot inspects the trigger

- **WHEN** a bot permitted to read other bots reads a gated trigger of another bot
- **THEN** the result does not contain the gate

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

### Requirement: A trigger can name a thread

A trigger MAY name a thread of its bot's message log by `threadId`, through the runtime tools that create and replace a trigger. The ID SHALL be that of a message in the bot's own log: naming a reply SHALL store its thread's root, and naming a missing or deleted message, an action entry or another bot's message SHALL be refused with nothing saved. A replacement that repeats the thread the trigger already has SHALL be accepted even when its root has since been deleted, and one that leaves it out, or gives an empty one, SHALL remove it. `triggers_get` and `triggers_list` SHALL show it, and it SHALL count as part of the trigger's definition for its revision. The descriptions of `triggers_create` and `triggers_update` SHALL say what the thread is for. The tools through which another bot inspects this one SHALL NOT return it. Saving, enabling or disabling a trigger in the Triggers tab SHALL keep its thread.

A firing, Run now included, SHALL use the thread its trigger had when the firing occurred as its execution's reply thread, as specified by bot-message-log. When the thread's root has been deleted, the run SHALL go on as one without a thread, and its posts and actions SHALL be top-level.

#### Scenario: Bot creates a trigger with a thread
- **WHEN** an execution calls `triggers_create` with a draft whose `threadId` is its message M
- **THEN** the trigger is created and `triggers_get` shows `threadId` M

#### Scenario: A reply is named
- **WHEN** a draft's `threadId` is a reply in thread M
- **THEN** the trigger is saved with `threadId` M

#### Scenario: Unknown thread
- **WHEN** a draft's `threadId` names a deleted message, an action entry or another bot's message
- **THEN** the call is refused and no trigger is created or changed

#### Scenario: Update after the root was deleted
- **WHEN** M has been deleted and an execution updates the trigger's prompt with a draft that repeats `threadId` M
- **THEN** the update is saved

#### Scenario: User edits the trigger
- **WHEN** the user changes the prompt of a trigger that names thread M in the Triggers tab and saves
- **THEN** the trigger still names thread M

#### Scenario: Thread removed
- **WHEN** an execution updates a trigger that names M with a draft without `threadId`
- **THEN** the trigger names no thread and its revision advances

#### Scenario: Thread edited after a firing occurred
- **WHEN** a trigger that names M fires, and is changed to name N before that firing has started its session
- **THEN** that firing's execution works in thread M

#### Scenario: Another bot inspects the trigger
- **WHEN** a bot permitted to read other bots reads a trigger that names a thread
- **THEN** the result does not contain the thread

#### Scenario: Run fires after its root was deleted
- **WHEN** M has been deleted and the trigger that names it fires
- **THEN** its execution starts, and its actions are recorded top-level

### Requirement: A file watch follows its path

A file source SHALL observe whatever is at its configured path, and at each path below it that it watches, at the time of a change. When a watched folder is moved or deleted and another takes its path, the source SHALL observe the folder now there and SHALL stop observing the one that left. The same SHALL hold for a watched file that is replaced, and for the folder directly above the watched path. Include and exclude patterns SHALL apply to the files that differ after a replacement, not to the name of the replaced folder.

#### Scenario: Watched folder swapped

- **WHEN** the watched folder `site` is renamed to `site.old`, `site.new` is renamed to `site`, and a file is then added to `site`
- **THEN** the source reports the added file

#### Scenario: Folder below the watched one swapped

- **WHEN** a recursive file source is watching and a folder inside the watched folder is replaced by another under the same name, and a file is then added to it
- **THEN** the source reports the added file

#### Scenario: Old folder let go

- **WHEN** a file changes in a folder that was moved out of the watched path
- **THEN** the source reports no change

#### Scenario: Parent folder swapped

- **WHEN** the folder directly above the watched folder is renamed away, another takes its name, and a file is then added to the watched folder
- **THEN** the source reports the added file

#### Scenario: Watched folder recreated

- **WHEN** the watched folder is deleted and created again, and a file is then added to it
- **THEN** the source reports the added file

#### Scenario: Watched file replaced

- **WHEN** another file is renamed over a watched file while a program still has the old one open, and the new file is then edited
- **THEN** the source reports the edit

#### Scenario: Swap under a pattern

- **WHEN** a source including only `*.txt` has its watched folder swapped for one with a different `*.txt` file
- **THEN** the source reports that file and no file the pattern leaves out
