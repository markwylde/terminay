## MODIFIED Requirements

### Requirement: Memory index

Every bot SHALL have a memory index, `MEMORY.md` in its `memories` directory, in which each line names one memory. Terminay SHALL make every ordinary memory reachable from the index. Each time it prepares an execution of the bot other than a remember execution, and each time a memory is created through the Memories tab, Terminay SHALL:

- create the index when it is missing, with an exclusive create that leaves alone an index the user or the agent created in the meantime;
- append one line for each ordinary memory that the index does not reference, in the form `- [<title>](<file name>): <description>`, where the title and description come from the memory's frontmatter `name` and `description`. When there is no frontmatter title, the title SHALL come from the memory's first `#` heading after its frontmatter, or else from its file name. A memory with no description SHALL get a line without the `: <description>` part. A memory that cannot be read SHALL still get a line, titled by its file name, and SHALL NOT keep the other memories from getting theirs.

The index SHALL reference a memory only when it holds a Markdown link whose target is exactly that memory's file name, or holds the file name as a whole word, neither preceded nor followed by a letter, digit, `-`, `_` or `.`. A file name that appears only inside a longer name SHALL NOT count, so `notes.md` is not referenced by `release-notes.md`.

A generated title and description SHALL each be made one line: line breaks and tabs become single spaces, and `[`, `]` and `\` in the title are escaped with a backslash. A generated line SHALL be at most 500 bytes. To fit, the description SHALL be cut first and then the title, each on a UTF-8 boundary, and the `](<file name>)` reference SHALL always be kept whole.

Terminay SHALL only append to the index, writing at its end and never replacing the file. When the index does not end with a line break, Terminay SHALL write one before the first line it appends. It SHALL NEVER rewrite, reorder or remove a line that is already there. Every line Terminay appends SHALL end with a line break. Appends to one bot's index, from reconciliation and from Remembering rules, SHALL be made one at a time. A failure to read or append to the index SHALL be logged and SHALL NOT stop or fail the execution being prepared.

Terminay SHALL never read the whole of an index larger than it needs: what reaches a session or a remember execution SHALL be at most its first 200 lines and 25 KB, and every other read SHALL keep at most its first 1 MiB. Each read SHALL be stopped once the server holds that much, so what is transferred is bounded by that amount plus the Files helper's read-ahead, whatever the index's size. Reconciliation of an index larger than 1 MiB SHALL append nothing, because it cannot tell which memories the unread part references, and SHALL log that the index was not reconciled. It SHALL NOT rewrite or shorten the index, and the execution SHALL be prepared as it would be otherwise.

#### Scenario: Existing bot with no index

- **WHEN** a bot whose memories directory holds 35 memory files and no `MEMORY.md` starts its next execution
- **THEN** `MEMORY.md` exists with 35 lines, one naming each file, before the agent is handed its task

#### Scenario: Index misses a memory

- **WHEN** the bot's agent writes `memories/release-steps.md` with frontmatter name "Release steps" and description "how to cut a release", without touching the index, and a later execution is prepared
- **THEN** the index gains the line `- [Release steps](release-steps.md): how to cut a release` at its end, and every earlier line is unchanged and in its old order

#### Scenario: User-edited lines are kept

- **WHEN** the user rewrites the index's first line in the Memories tab and deletes its second line, while both memories still exist
- **THEN** at the next execution Terminay keeps the rewritten first line, and appends a line only for the memory whose file name no longer appears in the index

#### Scenario: A longer name does not hide a memory

- **WHEN** the index holds a line linking `release-notes.md` and the memories directory also holds `notes.md`, which no line references
- **THEN** reconciliation appends a line for `notes.md`

#### Scenario: Index without a trailing line break

- **WHEN** the user's last edit left the index ending in `- [Deploy](deploy.md)` with no line break, and a memory is missing from it
- **THEN** the appended line starts on a new line, and the user's last line is unchanged

#### Scenario: Multi-line frontmatter and a long title

- **WHEN** a memory's frontmatter description spans three lines and its title is 600 bytes long
- **THEN** its index line is a single line of at most 500 bytes that ends with the complete `](<file name>)` reference, with the description dropped and the title cut to fit

#### Scenario: Index created meanwhile

- **WHEN** a bot has no index and no ordinary memories, and the user creates `MEMORY.md` with a line of their own after reconciliation found it missing and before it creates it
- **THEN** the index holds the user's line, unchanged, and reconciliation reports no error

#### Scenario: Index too large to reconcile

- **WHEN** a bot's index is larger than 1 MiB and a memory exists that its first 1 MiB does not reference
- **THEN** the next execution is prepared and starts as usual, nothing is appended to the index, the index is unchanged, and the skipped reconciliation is logged

#### Scenario: Index cannot be read

- **WHEN** reading a bot's index fails while an execution is being prepared
- **THEN** the execution starts as it would otherwise, and the failure is logged

#### Scenario: A memory cannot be read

- **WHEN** the index misses `a.md`, `big-notes.md` and `c.md`, and `big-notes.md` cannot be read
- **THEN** Terminay appends a line for each of the three, titling `big-notes.md` by its file name, and logs that it could not read it

### Requirement: Remembering rules

When Remember rules is on and available for the bot's agent, then each time the server accepts a user-authored chat message for a bot, whether top-level or a thread reply, it SHALL queue one remember execution for that message. It SHALL NOT queue one for a trigger firing, a Run now, a failure or check-in execution, a bot post, an action entry, an edit of an existing message, or a retry of a message whose execution failed to start.

A remember execution SHALL run side by side with the message's reply execution. Neither SHALL wait for the other, and the reply execution SHALL be dispatched exactly as it would be with Remember rules off. A remember execution SHALL be given:

- the new message, in full up to 16 KiB;
- the four messages before it in the same place (the top level, or the same thread), each cut to 1 KiB;
- the memory index, cut to its first 200 lines and at most 25 KB.

It SHALL be told that it is not the bot and must not do or answer the user's request, and that it decides only whether the new message states or implies a rule, preference or correction that applies to future work of the same kind. It SHALL answer either `NONE` or exactly one line of the form `- When <situation>: <what to do>.`, written so that someone who has never seen the chat can follow it, and naming the concrete tool or mechanism (for example a bot trigger) whenever the rule involves one.

The server SHALL record a line only when the execution completed and its final answer, with surrounding whitespace removed, is exactly one line of at most 500 bytes, without control characters other than tabs, that starts with `- When ` followed by content. Tabs and runs of whitespace in the line SHALL become single spaces, so the line in the index and the line its Remembered entry quotes are the same text. The server SHALL NOT require the colon between situation and action, so a line that uses another separator, such as a comma, is recorded. The final answer SHALL be redacted with the remember execution's own credential lease as it arrives, before that lease is released, so that no unredacted answer outlives the execution, and the line SHALL then be redacted like a bot post. A sign-in changed after the execution started SHALL therefore never let that execution's credential reach the index, the session record, a log or the Remembered entry. It SHALL then append the line to the end of the memory index, with the same line-break handling as Memory index, unless the index already holds that exact line (see Recording a remembered rule completes once). Every other answer, including `NONE`, more than one line or malformed text, SHALL record nothing. The remember execution itself SHALL NOT write any file.

A remember execution SHALL be bounded: it SHALL be stopped when it has run for 2 minutes or its output passes 16 KiB, and then it records nothing. A remember execution that fails, times out, is stopped or cannot start, or whose process-group cleanup is not confirmed, including because the bot is not signed in or its container cannot start, SHALL record nothing. It SHALL NOT fail, delay or change the user's message or its reply execution, raise a notification, show a start-failure warning, start a failure execution, or appear among recent failures in a briefing. The one exception is process cleanup, which a remember execution shares with every execution. A remember execution whose process-group cleanup is not confirmed SHALL count toward the bot's consecutive cleanup failures, and any other failure while finishing it SHALL block the bot, exactly as Stopping a turn and closing an agent requires. A bot blocked that way SHALL refuse later replies until its cleanup is confirmed.

#### Scenario: Standing rule is remembered

- **WHEN** a user posts "every time you spawn a workflow, also make a trigger that checks on it every 15 minutes"
- **THEN** the reply execution starts at once, and a remember execution appends one line to the index that says when a workflow is spawned for a task, a bot trigger is created that checks it every 15 minutes

#### Scenario: Rule written with a comma is remembered

- **WHEN** a remember execution answers "- When a workflow is spawned for a task, create a bot trigger that checks it every 15 minutes."
- **THEN** that line is appended to the index

#### Scenario: Prose around the line records nothing

- **WHEN** a remember execution answers "Here is the rule:" on one line and a `- When` line on the next
- **THEN** the index is unchanged and Chat shows no Remembered entry

#### Scenario: One-off request is not remembered

- **WHEN** a user posts "move the task into in progress"
- **THEN** the remember execution answers NONE, the index is unchanged, and Chat shows no Remembered entry

#### Scenario: Pass fails

- **WHEN** a message's remember execution fails because the agent's service returns an error
- **THEN** the message's reply execution is unaffected, the index is unchanged, no notification is raised, and no failure execution starts

#### Scenario: Pass runs too long

- **WHEN** a remember execution is still running after 2 minutes
- **THEN** it is stopped and records nothing, and the next queued remember execution starts

#### Scenario: Remember cleanup failures count like any other

- **WHEN** two work executions of a bot have just failed cleanup, and a remember execution then finishes with its process-group cleanup unconfirmed
- **THEN** the bot is blocked after three consecutive cleanup failures, the remember execution records nothing, and the user's next message is refused with a reason naming the unconfirmed cleanup until a retry confirms it

#### Scenario: Duplicate rule

- **WHEN** a remember execution answers with a line that the index already contains
- **THEN** the index is unchanged and Chat shows no Remembered entry

#### Scenario: Sign-in changes during a pass

- **WHEN** a remember execution answers a line containing its own sign-in credential, and the bot's sign-in changes before the server records the line
- **THEN** the index line, the session record and the Remembered entry show the credential redacted

#### Scenario: Trigger firing

- **WHEN** a bot's schedule trigger fires
- **THEN** no remember execution is queued

#### Scenario: Next session knows the rule

- **WHEN** a remember execution has appended a line and the user then posts a new message
- **THEN** the new message's reply session starts with that line in its memory index

### Requirement: Remember executions stay in the background

A remember execution SHALL hold no bot-runtime capability and no Terminay MCP capability, SHALL register no tools, and SHALL receive no context block, no execution briefing, and no shell or desktop access. It SHALL NOT appear in a runtime session list, in a briefing's other or queued executions, in the context rail's recent sessions, in the Needs you list, or as a bot card's latest session. It SHALL NOT make a bot card's activity read working, and it SHALL NOT get a check-in. It SHALL count as a running session for idle stop, so the container is not stopped under it. When a run decides whether to update an out-of-date container, a remember execution that has not begun preparing the container SHALL NOT count as a running session, and it SHALL begin preparing only after the work executions that were already starting have prepared. From the moment a remember execution begins preparing until it ends, no run SHALL recreate the container: the run proceeds on the running container without waiting, and the update stays ready for a later run. A remember execution SHALL never update the container itself.

#### Scenario: Remember pass is not a sibling

- **WHEN** a reply execution starts while the same message's remember execution runs
- **THEN** its briefing reports no other active execution, and its sessions_list shows no remember execution

#### Scenario: Waiting remember pass does not hold back an update

- **WHEN** a user posts a message with Remember rules on while the bot's running container is out of date and no shell or desktop is open
- **THEN** the reply's container is recreated from the current image before the reply runs, and the message's remember execution then runs in the new container

#### Scenario: Running remember pass keeps its container

- **WHEN** a run is about to start while a remember execution is running in the bot's out-of-date container
- **THEN** the run starts at once on the running container, the remember execution is not stopped, and the Overview shows that an update is ready

#### Scenario: Dashboard stays idle

- **WHEN** only a remember execution of a bot is running
- **THEN** the bot's card does not show working, and its recent sessions do not list the remember execution

### Requirement: What a session is told about its memories

The context block SHALL tell every session other than a remember execution that its memory index, `/home/bot/memories/MEMORY.md`, is already in its context, with one line per memory. It SHALL tell the session to read a memory file when that file's index line is relevant to its task, and to write durable notes as Markdown files in `/home/bot/memories`, each with a line in the index.

#### Scenario: Session is told where its memory is

- **WHEN** any execution of a bot other than a remember execution starts
- **THEN** its context block says the index is already loaded, to read a memory file when its line is relevant, and to write durable notes in `/home/bot/memories` with an index line

### Requirement: Recording a remembered rule completes once

Once a remember execution's answer has been validated, the server SHALL complete its recording in three steps, in this order, and SHALL persist the step reached on the remember session record before taking the next:

1. **Marked.** Under the bot's index lock, the server SHALL persist the redacted line, whether the index already held that exact line, and the message log's epoch at that moment. When the index cannot be read, the line SHALL be persisted as not yet checked. Step 2 SHALL then check the index first: when it already holds the line, the line SHALL be recorded as already held, nothing SHALL be appended and no entry SHALL be recorded; otherwise the line SHALL be recorded as not already held before it is appended.
2. **Appended.** When the index did not already hold the line, the server SHALL append it. When it already did, it SHALL append nothing, and recording SHALL end there with no entry.
3. **Entry recorded.** The server SHALL record the Remembered entry for that remember execution, at most once, and SHALL then mark the recording done. When the message log's epoch has changed since step 1, because the chat was cleared, the server SHALL record no entry and SHALL mark the recording done. The rule stays in the index.

At startup, the server SHALL finish every recording that is not done from the step it reached, exactly once. At step 2 it SHALL append the line only when the index still lacks it, so a crash after the append neither duplicates the line nor loses its entry. A failed append SHALL leave the recording at step 1, to be retried at each later startup and before each later execution of the bot is prepared, at most three attempts in all. After the third failure, the server SHALL log the failure, record nothing, and mark the recording dropped, a final step of its own that is never retried and is never shown as recorded. Recording an entry SHALL be keyed by the remember execution, so a retry never adds a second entry.

When the index is larger than 1 MiB, whether it already holds the line SHALL be decided from its first 1 MiB alone: a line found there is a duplicate, and a copy beyond it is not seen, so the line is appended again rather than lost.

#### Scenario: Crash after the append

- **WHEN** the server stops after appending a remember line and before recording its entry
- **THEN** at the next startup the index holds the line once and Chat gains exactly one Remembered entry for it

#### Scenario: Crash before the append

- **WHEN** the server stops after persisting step 1 and before appending
- **THEN** at the next startup the line is appended once and its Remembered entry is recorded once

#### Scenario: Line already in the index

- **WHEN** a remember execution answers a line that the index already held at step 1
- **THEN** nothing is appended, no entry is recorded, and a restart does not record one later

#### Scenario: Append fails

- **WHEN** appending a remember line fails because the Files helper is unavailable, and succeeds when the bot's next execution is prepared
- **THEN** the line is appended then, once, and its Remembered entry is recorded then

#### Scenario: Index unreadable when the line is marked

- **WHEN** a remember execution completes with a valid line while the Files helper is unavailable, and the helper is back when the bot's next execution is prepared
- **THEN** the line is marked as not yet checked, appended then, once, and its Remembered entry is recorded then

#### Scenario: Duplicate rule while the index is unreadable

- **WHEN** a remember execution completes with a line the index already holds while the Files helper is unavailable, and the helper is back when the bot's next execution is prepared
- **THEN** the line is recorded as already held, the index is unchanged, and Chat shows no Remembered entry

#### Scenario: Append fails three times

- **WHEN** all three attempts to append a remember line fail
- **THEN** the recording is marked dropped, the failure is logged, no entry is recorded, no later startup or execution retries it, and the remember session says the line was not recorded

#### Scenario: Chat cleared during completion

- **WHEN** the user clears the bot's chat after step 1 of a recording and before its entry is recorded
- **THEN** the rule stays in the index, and the cleared log gains no Remembered entry

### Requirement: Bot profile

A bot SHALL have:

- a name, unique on its server, of at most 40 characters;
- an avatar style: **Critter** (a deterministic SVG character generated from the bot's name using Chara's `critter` theme, the default) or **Character** (an emoji or a single character on a chosen colour);
- a description of at most 200 characters;
- instructions of at most 32 KiB of UTF-8;
- one agent and one model;
- a sign-in (see bot-environment);
- an approval mode;
- an **Investigate failures** setting, on unless the user turns it off (see bot-failure-follow-up);
- a **Remember rules** setting, on unless the user turns it off (see Remembering rules);
- a **Terminay MCP access** setting, off unless the user turns it on;
- an **Inspect other bots** setting, off unless the user turns it on (see bot-inspection).

When a bot's avatar style is Critter, every surface showing the bot's avatar SHALL render the standalone Chara `critter` SVG for the bot's name on a transparent background (with no background tile), keeping any activity dot intact. When a bot's avatar style is Character, every surface showing the bot's avatar SHALL render the saved emoji or single character (or the bot's initials when blank) on the bot's chosen colour.

The Profile SHALL let the user switch between Critter and Character and SHALL show a live avatar preview that reflects the current name and avatar settings. The character input and colour swatches SHALL be shown when Character is selected and hidden when Critter is selected. A bot whose saved profile has no explicit avatar style SHALL default to Critter.

The agent SHALL be chosen only from the bot agents that installed extensions contribute. The model SHALL be chosen only from the models that agent lists, or **Default**, which leaves the choice to the agent. Terminay SHALL NOT keep a provider or model list of its own.

The agent picker SHALL group agents by the extension that contributes them. It SHALL show each agent's status — ready, not signed in, not installed in the bot image, or unavailable — and SHALL name the action that makes an agent ready.

The Agent tab SHALL say beside the Terminay MCP access switch that the bot can then see and control every project, terminal and app setting that Terminay MCP reaches, without asking. While Terminay MCP is disabled on the server, the switch SHALL stay editable and SHALL say that the access applies only once Terminay MCP is enabled.

The Agent tab SHALL say beside the Inspect other bots switch that the bot can then read the config, sessions, output, chats and triggers of every other bot on this server, including anything written in that content, and cannot change them.

The Profile SHALL say beside the Remember rules switch that after each message the user sends, a small separate session on the bot's own sign-in checks it for a rule to keep and adds any rule it finds to the bot's memory index.

Remember rules SHALL be available only for a bot whose agent's launch can turn every tool off (see bot-cli-runtime, Remember executions are launched without tools). For any other agent, the Profile SHALL show the switch as unavailable with the reason, and no remember execution SHALL run, whatever the saved value.

A change to a bot's profile or agent settings SHALL apply to sessions that start after it is saved, except that turning Terminay MCP access off, or turning Inspect other bots on or off, SHALL also apply at once to sessions already running (see Bot authority and bot-inspection). Turning Remember rules off SHALL also cancel the bot's remember executions that have not started.

#### Scenario: Agents come from extensions

- **WHEN** the built-in agents extension and one third-party extension each contribute bot agents
- **THEN** the agent picker lists exactly those agents, grouped under each extension's name

#### Scenario: Models follow the agent

- **WHEN** a user changes a bot's agent from Claude Code to Codex
- **THEN** the model picker lists Default plus the models Codex reports, and the model resets to Default

#### Scenario: Agent not signed in

- **WHEN** a user opens the agent picker and Claude Code has no sign-in on the server
- **THEN** Claude Code is shown as not signed in, with the action that signs it in

#### Scenario: Extension removed

- **WHEN** the extension that contributes a bot's agent is disabled or uninstalled
- **THEN** the bot keeps its saved agent and model, shows the agent as unavailable, and starts no session until a ready agent is chosen

#### Scenario: Duplicate name

- **WHEN** a user saves a bot with the name of another bot on the same server
- **THEN** the save is refused, naming the conflict

#### Scenario: Avatar defaults to Critter

- **WHEN** a user creates a bot without choosing an avatar style, or opens a bot whose saved profile has no avatar style
- **THEN** the bot's avatar renders as a Chara Critter generated from its name, and the Profile shows Critter selected with no character input or colour swatches

#### Scenario: Switching to a character avatar

- **WHEN** a user switches a bot's avatar style from Critter to Character in Profile, enters an emoji or single character, picks a colour, and saves
- **THEN** the bot's avatar across the workspace renders that character on the chosen colour and persists across restarts

#### Scenario: Renaming a Critter bot updates its avatar

- **WHEN** a user edits the name of a Critter bot in Profile
- **THEN** the live avatar preview updates immediately to the Critter for the new name, and saving updates the bot's avatar everywhere

#### Scenario: Investigate failures defaults on

- **WHEN** a user creates a bot without touching Investigate failures, or opens a bot saved before the setting existed
- **THEN** the profile shows Investigate failures on

#### Scenario: Remember rules defaults on

- **WHEN** a user creates a bot without touching Remember rules, or opens a bot whose saved profile has no value for it
- **THEN** the profile shows Remember rules on, with the note about the separate session beside it

#### Scenario: Remember rules unavailable for an agent that cannot turn tools off

- **WHEN** a user opens the Profile of a Codex bot and then posts it a message
- **THEN** the Remember rules switch is shown as unavailable with the reason that this agent cannot run without tools, and no remember execution is queued

#### Scenario: Remember rules turned off

- **WHEN** a user turns Remember rules off and saves while one remember execution of the bot is waiting to start, and then posts a message
- **THEN** the waiting remember execution is cancelled, and the new message starts its reply execution and no remember execution

#### Scenario: Terminay MCP access defaults off

- **WHEN** a user creates a bot without touching Terminay MCP access, or opens a bot saved before the setting existed
- **THEN** the Agent tab shows Terminay MCP access off, and the bot's sessions have no Terminay MCP tools

#### Scenario: Terminay MCP disabled on the server

- **WHEN** a user opens a bot's Agent tab while Enable Terminay MCP is off
- **THEN** the Terminay MCP access switch can still be changed, and says the access applies only once Terminay MCP is enabled

#### Scenario: Inspect other bots defaults off

- **WHEN** a user creates a bot without touching Inspect other bots, or opens a bot whose saved profile has no value for it
- **THEN** the Agent tab shows Inspect other bots off, and the bot's inspection tools return forbidden

### Requirement: Bounded concurrent execution admission

The server SHALL admit four work executions and one reserved user-message coordination execution per bot, plus one check-in execution in a slot of its own that no other execution uses, plus one remember execution in another slot of its own that no other execution uses, with at most twenty waiting executions. Remember executions SHALL wait in a queue of their own of at most ten, which does not count toward the twenty; when it is full, a further remember execution SHALL be skipped without being recorded. Each trigger SHALL have at most one pending firing. Every admitted execution other than a remember execution, including one in the reserved coordination slot, SHALL be able to use the bot's shell and desktop alongside the bot's other live executions, without acquiring ownership of either. A remember execution SHALL have no shell or desktop access. When an ordinary work slot frees while an execution occupies the reserved coordination slot, the server SHALL move that execution into the ordinary slot so the reserved slot is available for the next user message. A remember execution SHALL never move into another slot, and no other execution SHALL move into the remember slot. Instructions, pinned memories, agent, model, sign-in and approval mode SHALL be snapshotted per execution. Completed providers SHALL close rather than remaining idle for later messages.

#### Scenario: Coordination while work capacity is full

- **WHEN** four work executions run and a user posts a correction
- **THEN** a reserved coordination execution can inspect, message, stop or replace older work, and can run shell commands of its own

#### Scenario: Check-in while work capacity is full

- **WHEN** four work executions and a reserved-slot execution run, and one of them reaches a 15-minute mark
- **THEN** its check-in runs in the check-in slot

#### Scenario: Stuck check-in does not block a user message

- **WHEN** four work executions run, a check-in is stuck in the check-in slot, and a user posts a correction
- **THEN** the correction is admitted into the reserved coordination slot

#### Scenario: Remember pass never takes work capacity

- **WHEN** four work executions and a reserved-slot execution run and a user posts a message
- **THEN** the message's remember execution runs in the remember slot, and the message's reply execution waits for a work slot as it would without remembering

#### Scenario: Remember pass has no shell or desktop

- **WHEN** a remember execution is running
- **THEN** it holds no capability for the bot's shell or desktop, and a shell or desktop request made with its identity is refused

#### Scenario: Remember passes wait for one another

- **WHEN** a user posts three messages within a second
- **THEN** their three remember executions run one after another in the remember slot, in the order the messages were posted, and none of them occupies a work, coordination or check-in slot

#### Scenario: Profile edited during work

- **WHEN** a user edits the bot's instructions during an execution
- **THEN** that execution retains its snapshot and subsequent executions use the revised profile

#### Scenario: Reserved slot is returned

- **WHEN** four work executions and a reserved-slot execution run, and one work execution ends
- **THEN** the reserved-slot execution moves into the freed work slot, and a further user message is admitted into the reserved slot immediately

#### Scenario: Unrelated work overlaps

- **WHEN** a trigger execution is running shell commands and a user posts an unrelated request
- **THEN** the new execution runs its own shell commands while the trigger execution keeps running, and neither is refused for the other's activity

### Requirement: Sessions

Every user-message execution, every trigger run, every failure investigation, every check-in and every remember pass SHALL be a session of exactly one bot. A session SHALL record:

- its origin: chat, trigger (naming the trigger), Run now (naming the trigger), failure (naming the failures it was started for), check-in (naming the session it watches and how long that session had run), or remember (naming the message it read);
- the agent and model it ran with;
- its start time, end time, and duration;
- its state: queued, running, suspended, needs you, completed, stopped, timed out, failed, or interrupted;
- its transcript of user messages, agent replies, tool activity, and plan updates.

The Sessions tab SHALL:

- list a bot's active sessions (queued, running, or needs you) above its other sessions, each group newest first;
- filter them by origin, including failure, check-in and remember, and by outcome, and search them by text;
- leave remember sessions out of the list unless the origin filter is set to Remember;
- filter them by the trigger that started them, covering both its firings and its Run now sessions;
- show the trigger filter as a removable control naming the trigger, with the name the trigger had when the filter was applied;
- show a selected session's transcript and its runner output;
- for a failure session, show the failures it was started for, each linking to the failed session or trigger;
- for a remember session, show the line it recorded, that it recorded nothing, or that its line could not be written to the memory index, and link to the message it read. Following that link SHALL show the message in Chat, first loading older history as far as the message when it is older than the history shown;
- offer Stop on a running session;
- offer a return to the shared message log without resuming the selected execution.

The listed sessions SHALL be those that match every active filter. Removing the trigger filter, or choosing the Sessions tab itself, SHALL clear only the trigger filter and keep the origin, outcome and text filters. A request to open a specific session SHALL clear the trigger filter, so the requested session is shown, and SHALL show it even when it is a remember session and the origin filter is not Remember. Until the user chooses a session, the first listed session SHALL be selected, and SHALL stay selected while it is listed, even when it ends and moves down the list. A chosen session SHALL stay selected while the list reorders. Applying a trigger filter SHALL select the first listed matching session: the newest active one, or the newest when none is active.

The trigger filter SHALL match a session by the trigger id recorded in its origin, so a deleted or renamed trigger still finds its retained sessions. The server SHALL apply the trigger filter only within the requested bot's sessions. A trigger id that no session of that bot records, including another bot's trigger id, SHALL return no sessions.

#### Scenario: Trigger run is a session

- **WHEN** a schedule trigger fires
- **THEN** a session with origin trigger, naming that trigger, appears in the bot's Sessions tab and recent sessions

#### Scenario: Active sessions listed first

- **WHEN** a bot has a running session and, started after it, four sessions that have completed and one that is suspended
- **THEN** the Sessions tab lists the running session first, followed by the suspended and completed sessions newest first

#### Scenario: Active sessions keep recency order

- **WHEN** a bot has a session that needs you, an older running session and a newer queued session
- **THEN** the Sessions tab lists the queued, running and needs-you sessions newest first, above every session that is not active

#### Scenario: Ended session leaves the active group

- **WHEN** a listed running session completes
- **THEN** the Sessions tab moves it into the other sessions at its newest-first place without the user reloading

#### Scenario: The session being read stays selected when it ends

- **WHEN** the user is reading a running session, either chosen or shown first because nothing was chosen, and it completes
- **THEN** the list moves it among the ended sessions and the same session stays selected and shown

#### Scenario: Reading an ended execution

- **WHEN** a user opens an ended execution
- **THEN** its diagnostics are shown independently of the shared chat, and sending another message creates a fresh execution

#### Scenario: Failure session

- **WHEN** a trigger run fails and the server starts a failure investigation
- **THEN** a session with origin failure appears, the Failure origin filter shows it, and opening it links to the failed trigger run

#### Scenario: Remember sessions are hidden by default

- **WHEN** a user posts two messages to a bot with Remember rules on and then opens its Sessions tab with no origin filter
- **THEN** the list shows the two chat sessions and no remember session

#### Scenario: Inspecting a remember session

- **WHEN** the user sets the origin filter to Remember
- **THEN** the list shows the bot's remember sessions, active ones first and each group newest first, and selecting one shows the line it recorded or that it recorded nothing, with a link to the message it read

#### Scenario: Remember session whose line could not be written

- **WHEN** the user selects a remember session whose line was dropped after every append to the memory index failed
- **THEN** it shows the line and says it was not recorded because the line could not be written to the memory index, and does not say it was recorded

#### Scenario: Opening an older message from a remember session

- **WHEN** the user follows the message link of a remember session whose top-level message is older than the history Chat has loaded
- **THEN** Chat loads older history up to that message, scrolls it into view and highlights it

#### Scenario: Filtering by trigger

- **WHEN** a bot has sessions from chat, from trigger A firing, from Run now on trigger A, and from trigger B, all ended, and the Sessions tab is filtered to trigger A
- **THEN** only the two sessions started by trigger A are listed, newest first, and the newest is selected

#### Scenario: Filtering by a trigger with an active session

- **WHEN** the Sessions tab is filtered to trigger A, whose older session is still running and whose newer session has completed
- **THEN** the running session is listed first and is selected

#### Scenario: Trigger filter combines with other filters

- **WHEN** the Sessions tab is filtered to trigger A and the origin filter is set to Run now
- **THEN** only trigger A's Run now sessions are listed

#### Scenario: No session matches every filter

- **WHEN** the Sessions tab is filtered to a trigger that has never started a session
- **THEN** the list says no sessions match and still shows the trigger filter control

#### Scenario: Clearing the trigger filter

- **WHEN** a user removes the trigger filter control while the outcome filter is set to Failed
- **THEN** the list shows every failed session of the bot, and the outcome filter stays set

#### Scenario: Choosing the Sessions tab clears the trigger filter

- **WHEN** the Sessions tab is filtered to a trigger and the user chooses the Sessions tab
- **THEN** the trigger filter is removed and the other filters are kept

#### Scenario: Opening a specific session clears the trigger filter

- **WHEN** the Sessions tab is filtered to trigger A and the user opens a session of trigger B from Needs you or the recent sessions
- **THEN** the trigger filter is removed and trigger B's session is selected

#### Scenario: Deleted trigger keeps its history

- **WHEN** the Sessions tab is filtered to a trigger that is then deleted, and its sessions are retained
- **THEN** its sessions stay listed under the filter

#### Scenario: Trigger filter is scoped to the bot

- **WHEN** a client asks for a bot's sessions filtered by the id of another bot's trigger
- **THEN** no sessions are returned

### Requirement: Session storage bounds and redaction

A session's transcript SHALL be stored as durably replaced files. Updates SHALL be committed at these points:

- the end of each turn;
- each permission request;
- each status change;
- every 256 updates;
- no later than 2 seconds after the first uncommitted update.

After a crash, the transcript SHALL end at its last committed update, and the session view SHALL say that later updates may be lost. A transcript file that the session's metadata does not count SHALL be set aside as corrupt, never deleted.

Storage SHALL be bounded:

- a session's transcript SHALL be capped at 8 MiB, after which further updates are recorded as truncated;
- runner output SHALL be capped at its last 256 KiB;
- a bot SHALL keep its newest 200 sessions or all sessions from the last 30 days, whichever is more, counting no remember session;
- a bot SHALL keep its newest 50 remember sessions or all remember sessions from the last 7 days, whichever is more, so remember sessions never displace other sessions.

**Redaction.** Before anything is stored or sent to a client, every exact occurrence of a token value that Terminay injected into the bot SHALL be replaced with `[redacted]`. That covers transcripts, runner output, container logs, and errors, and includes a value split across stream chunks. Token values SHALL be held in server memory only while a session that uses them, or a log view of that bot, is open.

Settings SHALL say what redaction cannot catch:

- a login that a device sign-in saved in the bot's home;
- a rotated token;
- a credential that the agent reads, transforms, or writes into its home.

#### Scenario: Agent prints its token

- **WHEN** a bot whose Sign-in is an API key runs `env` and the output arrives in two chunks that split the key
- **THEN** the stored and displayed transcript shows `[redacted]` where the key was

#### Scenario: Crash mid-turn

- **WHEN** the server stops during a turn
- **THEN** after restart the transcript ends at its last committed update and the session view says later updates may be lost

#### Scenario: Remember sessions do not crowd out work

- **WHEN** a bot has 200 chat sessions older than 30 days and the user posts 300 more messages in one day, each with a remember session
- **THEN** the bot keeps the 300 chat sessions from the last 30 days, which are more than the newest 200, removes the 200 older chat sessions, and keeps all 300 remember sessions from the last 7 days; no remember session is counted toward the chat bound

#### Scenario: Newest remember sessions are kept when all are old

- **WHEN** a bot has 60 remember sessions, all older than 7 days
- **THEN** it keeps the newest 50 of them and removes the 10 oldest

### Requirement: Memories

A bot's memories SHALL be the Markdown files in the `memories` directory of its home. One of them, `MEMORY.md`, SHALL be the bot's memory index (see Memory index); every other Markdown file there SHALL be an ordinary memory. The Memories tab SHALL list the ordinary memories, showing each memory's title, when it last changed, and whether it is pinned. It SHALL let the user search, read, create, edit, pin, unpin, and delete memories, whether the bot's container is running or stopped.

The Memories tab SHALL show the index as its own entry, above the ordinary memories and marked as the index. The user SHALL be able to read and edit the index there while it is at most 1 MiB, the size up to which the tab opens and saves any memory; opening a larger index SHALL show an error and change nothing. The tab SHALL NOT offer to pin or delete the index. It SHALL show the index's line count and size. The size SHALL be the whole file's. The line count SHALL be counted in at most the index's first 1 MiB; for a larger index the tab SHALL show it as more than that many lines. When the index has more than 200 lines or more than 25 KB, the tab SHALL show a warning beside it saying that only the first 200 lines, up to 25 KB, reach a session. Terminay SHALL NOT shorten, prune or reorder the index to clear that warning.

At the start of each session other than a remember execution, Terminay SHALL give the agent a context block containing:

- the bot's instructions;
- what the session is told about its memories (see What a session is told about its memories);
- its pinned memories, newest first, up to 16 KiB in total;
- the memory index, cut at a line boundary to its first 200 lines and at most 25 KB, but only when the session's launch does not load the index natively (see bot-environment, Native memory location).

Every fresh session other than a remember execution SHALL therefore start with the memory index in its context, whether the agent loads it natively or Terminay supplies it. A remember execution SHALL receive no context block; its prompt carries the index instead (see Remembering rules).

Terminay SHALL NOT write any agent instruction file, such as `CLAUDE.md` or `AGENTS.md`, and SHALL NOT change an agent's own settings. The memory index is not an agent instruction file: it is a bot memory in the bot's `memories` directory, which the user, the bot and Terminay all edit. Terminay writes to it only as Memory index and Remembering rules require. A memory the bot writes SHALL appear in the Memories tab without the user reloading.

#### Scenario: Bot writes a memory

- **WHEN** a bot's agent creates `memories/deploy-notes.md` during a session
- **THEN** the Memories tab lists Deploy notes

#### Scenario: Pinned memory reaches the agent

- **WHEN** a user pins a memory and then starts a new chat
- **THEN** that memory's text is part of the new session's context block

#### Scenario: Container stopped

- **WHEN** a user edits a memory while the bot's container is stopped
- **THEN** the edit is saved and the container is still stopped

#### Scenario: Index shown apart from memories

- **WHEN** a user opens the Memories tab of a bot whose memories directory holds `MEMORY.md` and three other memory files
- **THEN** the tab shows the index as one entry above a list of three memories, and the index entry offers edit but neither pin nor delete

#### Scenario: Index past the load limit

- **WHEN** a bot's index grows to 240 lines
- **THEN** the Memories tab warns beside the index that only the first 200 lines, up to 25 KB, reach a session, and the index still holds all 240 lines

#### Scenario: Agent without native memory

- **WHEN** a session starts for a bot whose agent declares no native memory location
- **THEN** the session's context block contains the first 200 lines of the memory index, at most 25 KB, after the pinned memories

#### Scenario: Agent with native memory

- **WHEN** a Claude Code session signed in with a sign-in token starts
- **THEN** the context block does not repeat the memory index, and the agent loads it from its native memory location

#### Scenario: Index larger than 1 MiB

- **WHEN** a bot's index has grown past 1 MiB and a session starts whose launch does not load the index natively
- **THEN** the session's context block holds the index's first 200 lines, at most 25 KB, and the Memories tab shows the index's size and that it has more than the number of lines in its first 1 MiB

### Requirement: Stopping a turn and closing an agent

**Stop** SHALL ask the agent to cancel the running turn. It SHALL then end the session's process group, so that no session-owned command the turn started keeps running: once the agent acknowledges the cancel, or after 10 seconds if it does not, first with a termination signal and then, 5 seconds later, with a kill signal. The turn SHALL be marked stopped, and the agent closed.

Stop SHALL revoke the execution capability, close the execution and retain its diagnostics. The next user message SHALL start a fresh execution.

An agent SHALL be closed whenever its session ends or is suspended, and whenever its bot stops. Closing SHALL first close the agent's input, then end its process group after 5 seconds. An agent SHALL count as closed only once its process group is confirmed gone.

Each session SHALL run under a root supervisor that leads its own kernel session for the whole session. The session's processes are every process in that kernel session, whatever its process group. Ending a session's process group, wherever this specification requires it, SHALL end all of the session's processes. When the session runs on a terminal, that terminal SHALL be the kernel session's controlling terminal, and the session's command SHALL lead its foreground process group, so terminal signals reach the command and never the supervisor. A command stopped by Ctrl+Z that has no shell to resume it SHALL be continued, so its terminal never hangs. The supervisor SHALL hold a root-only record of its process id, the leader's start time, and a random session nonce, and SHALL retire the record once no session process remains. A signal SHALL be sent to the session's processes only while the recorded leader is alive with a matching start time. Otherwise, it SHALL be sent only to processes that are in that kernel session and carry the session's nonce, so that a reused session number never reaches unrelated work. The session view SHALL say that a command that detached into a session of its own is not ended by Stop, but is ended by stopping the bot.

A turn SHALL have no maximum duration, except a remember execution's. The server SHALL run no timer that ends a turn other than the bound that Remembering rules sets for a remember execution, and SHALL launch each agent with its own background-work time limit turned off, so a session runs until its work ends, it fails, or it is stopped. A remember execution that reaches its bound SHALL be stopped as Stop requires, with the same process-group cleanup.

Each request to the container engine that ends a session's process group, or every process group in a bot container, SHALL be allowed 5 minutes to complete before the server treats that request as failed. The limit applies to each request, so closing an agent and its runtime relays can take longer in total.

An execution's cleanup has failed when ending its agent's process group is not confirmed. A failure to end one of its runtime relays SHALL be logged with its error but SHALL NOT count as a cleanup failure. After a cleanup failure, the server SHALL still revoke the execution's capability, release any shared shell or desktop ownership it held, and durably record the execution. Except at the blocking threshold below, a cleanup failure SHALL NOT change the outcome the turn already recorded: a turn whose agent answered stays completed, and a stopped, timed-out or failed turn keeps that outcome. The server SHALL durably append the cleanup failure to that execution's runner output and log it with its error to the server diagnostics, both redacted with the bot's secrets.

Cleanup failures SHALL be counted per bot in the order executions finish. A bot SHALL keep admitting executions until 3 consecutive finished executions of that bot have failed cleanup. An execution that finishes with confirmed cleanup SHALL reset that count while the bot is not blocked. On the third consecutive failure, the bot SHALL be blocked: that execution SHALL be marked failed with cause `engine` and a reason saying the bot is blocked after repeated cleanup failures, waiting work SHALL be cancelled, and new executions SHALL be refused. An execution that finishes after the bot is blocked SHALL NOT unblock it. The bot SHALL be unblocked when the server's startup reconciliation confirms it has ended every session process group in the bot's container, or when the retry below confirms every unconfirmed cleanup.

Before admitting a new execution for a blocked bot, the server SHALL retry ending the process group of each execution whose cleanup has been unconfirmed since the bot's last confirmed cleanup. It SHALL NOT end any other running execution. When every retry is confirmed, the bot SHALL be unblocked and the new execution admitted, without a server restart, and each retried execution's runner output SHALL record the confirmation. While a retry fails, the new execution SHALL be refused, and a user message SHALL be refused with a reason naming the unconfirmed cleanup and the container engine, not sign-in. Enabling a blocked bot or saving its profile SHALL NOT fail; the bot stays blocked until a retry or reconciliation confirms cleanup.

Any other failure while finishing an execution SHALL block the bot at once, with the same recovery.

Desktop-owned graphical applications SHALL remain outside execution process groups and SHALL survive execution closure and Stop. Stopping the bot container SHALL end them. The session view SHALL explain this lifetime distinction.

#### Scenario: Agent honours cancel, but its command keeps running

- **WHEN** a user chooses Stop while the agent runs `sleep 300`, and the agent acknowledges the cancel at once
- **THEN** the session's process group is ended, `sleep 300` no longer runs, the turn is marked stopped, and the user's next message starts a fresh execution

#### Scenario: Agent ignores cancel

- **WHEN** a user chooses Stop and the agent is still running after 10 seconds
- **THEN** the session's process group is ended, no process from that group remains, and the turn is marked stopped

#### Scenario: Agent crashes

- **WHEN** the agent process exits during a turn
- **THEN** the session is marked failed, the reason and runner output are kept, and the bot's card shows the failure

#### Scenario: Slow engine finishes cleanup within the deadline

- **WHEN** a turn completes and the container engine takes 45 seconds to run the request that ends its process group
- **THEN** the cleanup succeeds, the turn stays completed, and the bot's next trigger firing runs

#### Scenario: One cleanup failure after a completed turn

- **WHEN** a trigger turn's agent answers and ending its agent's process group then fails
- **THEN** the turn stays completed, its capability is revoked, its shared-work ownership is released, its stored runner output records the redacted cleanup failure, the failure is logged, and the trigger's next firing starts a new execution

#### Scenario: Cleanup failure keeps a stopped or timed-out outcome

- **WHEN** a turn is recorded as stopped or timed out and ending its agent's process group then fails
- **THEN** the turn stays stopped or timed out, and the cleanup failure is counted and recorded

#### Scenario: A failed turn's cleanup failure counts toward the limit

- **WHEN** a bot has no unconfirmed cleanup, a turn's agent exits with an error mid-turn, ending its agent's process group then fails once, and another message waits behind that turn
- **THEN** the turn stays failed with the reason its agent's failure produced, its capability is revoked, its stored runner output records the redacted cleanup failure, the failure is logged, the bot is not blocked, and the waiting message runs

#### Scenario: Failed turns reach the cleanup-failure limit

- **WHEN** three consecutive turns of one bot fail mid-turn and ending each agent's process group fails
- **THEN** the first two turns stay failed with their own reasons and the bot keeps admitting work, the third is marked failed with cause `engine` and a reason saying the bot is blocked after repeated cleanup failures, and the next message retries the three unconfirmed cleanups, records the confirmation in each turn's runner output, and runs

#### Scenario: Relay cleanup failure

- **WHEN** a turn completes, its agent's process group is confirmed ended, and ending one of its runtime relays fails
- **THEN** the relay failure is logged, the turn stays completed, and the consecutive cleanup-failure count resets

#### Scenario: Successful cleanup resets the count

- **WHEN** two consecutive executions fail cleanup and the next execution to finish has confirmed cleanup
- **THEN** the bot is not blocked, and two further cleanup failures still do not block it

#### Scenario: Concurrent executions finish out of order

- **WHEN** executions A, B and C of one bot start in that order, B and C fail cleanup, and A then finishes with confirmed cleanup
- **THEN** the count is reset when A finishes, and the bot is not blocked

#### Scenario: Third consecutive cleanup failure blocks the bot

- **WHEN** three consecutive finished executions of a bot fail cleanup
- **THEN** the third execution is marked failed with cause `engine` and a reason saying the bot is blocked after repeated cleanup failures, no failure investigation is started for it, its waiting work is cancelled, and new messages and trigger firings are refused while the retried cleanup still fails

#### Scenario: A success after blocking does not unblock

- **WHEN** a bot is blocked by its third consecutive cleanup failure and another execution that was already running then finishes with confirmed cleanup
- **THEN** the bot stays blocked

#### Scenario: Reconciliation unblocks only after confirmed cleanup

- **WHEN** the server starts with a blocked bot and ending every session process group in its container fails
- **THEN** the bot stays blocked, and when a later reconciliation confirms those groups are gone, the bot admits new executions

#### Scenario: Blocked bot recovers on the next message

- **WHEN** a bot is blocked by three consecutive cleanup failures, the engine has recovered, and the user sends it a message
- **THEN** the server ends each of those three executions' process groups again, records the confirmation in their runner output, unblocks the bot, and runs the message without a server restart

#### Scenario: Retried cleanup still fails

- **WHEN** a blocked bot is sent a message and ending an unconfirmed execution's process group fails again
- **THEN** the message is refused with a reason naming the unconfirmed cleanup and the container engine, not sign-in, and the next message retries the cleanup again

#### Scenario: Re-enabling a blocked bot

- **WHEN** a user disables and re-enables a blocked bot
- **THEN** neither action fails, and the bot's next execution retries the unconfirmed cleanup before it runs

#### Scenario: Turn runs for hours

- **WHEN** a turn is still working after several hours
- **THEN** the server does not time it out and the session stays running

#### Scenario: Background monitor outlasts ten minutes

- **WHEN** a Claude Code bot ends its turn with a background monitor that finishes 40 minutes later
- **THEN** the agent is still running when the monitor finishes, and the monitor wakes it

#### Scenario: Stop preserves the desktop application

- **WHEN** a user stops an execution with a desktop-owned Gridcraft workbook and a session-owned `sleep 300` command
- **THEN** the command ends, Gridcraft stays open with its workbook, and the session view explains that stopping the bot container ends desktop apps

#### Scenario: A remember execution is the one bounded turn

- **WHEN** a remember execution has run for 2 minutes while a chat execution of the same bot has run for 3 hours
- **THEN** the remember execution is stopped with its process group ended and confirmed, and the chat execution keeps running

#### Scenario: A job in its own process group is still ended

- **WHEN** a session's command starts a job in a process group of its own, and the session's process group is then ended
- **THEN** that job no longer runs and the session's record is retired

#### Scenario: Ctrl+C on a terminal session without job control

- **WHEN** a session runs a plain command on a terminal, such as a device sign-in, and the user presses Ctrl+C
- **THEN** the command ends, the supervisor completes its cleanup, and the session's record is retired

#### Scenario: Ctrl+Z in a terminal session without a shell

- **WHEN** a session runs a plain command on a terminal, such as a device sign-in, and the user presses Ctrl+Z
- **THEN** the command keeps running and the terminal stays usable
