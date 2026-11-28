## MODIFIED Requirements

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

The Profile SHALL say beside the Terminay MCP access switch that the bot can then see and control every project, terminal and app setting that Terminay MCP reaches, without asking. While Terminay MCP is disabled on the server, the switch SHALL stay editable and SHALL say that the access applies only once Terminay MCP is enabled.

The Profile SHALL say beside the Inspect other bots switch that the bot can then read the config, sessions, output, chats and triggers of every other bot on this server, including anything written in that content, and cannot change them.

The Profile SHALL say beside the Remember rules switch that after each message the user sends, a small separate session on the bot's own sign-in checks it for a rule to keep and adds any rule it finds to the bot's memory index.

Saving a profile SHALL apply to sessions that start after the save, except that turning Terminay MCP access off, or turning Inspect other bots on or off, SHALL also apply at once to sessions already running (see Bot authority and bot-inspection). Turning Remember rules off SHALL also cancel the bot's remember executions that have not started.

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

#### Scenario: Remember rules turned off

- **WHEN** a user turns Remember rules off and saves while one remember execution of the bot is waiting to start, and then posts a message
- **THEN** the waiting remember execution is cancelled, and the new message starts its reply execution and no remember execution

#### Scenario: Terminay MCP access defaults off

- **WHEN** a user creates a bot without touching Terminay MCP access, or opens a bot saved before the setting existed
- **THEN** the profile shows Terminay MCP access off, and the bot's sessions have no Terminay MCP tools

#### Scenario: Terminay MCP disabled on the server

- **WHEN** a user opens a bot's Profile while Enable Terminay MCP is off
- **THEN** the Terminay MCP access switch can still be changed, and says the access applies only once Terminay MCP is enabled

#### Scenario: Inspect other bots defaults off

- **WHEN** a user creates a bot without touching Inspect other bots, or opens a bot whose saved profile has no value for it
- **THEN** the profile shows Inspect other bots off, and the bot's inspection tools return forbidden

### Requirement: Bounded concurrent execution admission

The server SHALL admit four work executions and one reserved user-message coordination execution per bot, plus one check-in execution in a slot of its own that no other execution uses, plus one remember execution in another slot of its own that no other execution uses, with at most twenty waiting executions. Remember executions SHALL wait in a queue of their own of at most ten, which does not count toward the twenty; when it is full, a further remember execution SHALL be skipped without being recorded. Each trigger SHALL have at most one pending firing. Every admitted execution, including one in the reserved coordination slot, SHALL be able to use the bot's shell and desktop alongside the bot's other live executions, without acquiring ownership of either. When an ordinary work slot frees while an execution occupies the reserved coordination slot, the server SHALL move that execution into the ordinary slot so the reserved slot is available for the next user message. A remember execution SHALL never move into another slot, and no other execution SHALL move into the remember slot. Instructions, pinned memories, agent, model, sign-in and approval mode SHALL be snapshotted per execution. Completed providers SHALL close rather than remaining idle for later messages.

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

- list a bot's sessions, newest first;
- filter them by origin, including failure, check-in and remember, and by outcome, and search them by text;
- leave remember sessions out of the list unless the origin filter is set to Remember;
- filter them by the trigger that started them, covering both its firings and its Run now sessions;
- show the trigger filter as a removable control naming the trigger, with the name the trigger had when the filter was applied;
- show a selected session's transcript and its runner output;
- for a failure session, show the failures it was started for, each linking to the failed session or trigger;
- for a remember session, show the line it recorded, or that it recorded nothing, and link to the message it read;
- offer Stop on a running session;
- offer a return to the shared message log without resuming the selected execution.

The listed sessions SHALL be those that match every active filter. Removing the trigger filter, or choosing the Sessions tab itself, SHALL clear only the trigger filter and keep the origin, outcome and text filters. A request to open a specific session SHALL clear the trigger filter, so the requested session is shown, and SHALL show it even when it is a remember session and the origin filter is not Remember. Applying a trigger filter SHALL select the newest matching session.

The trigger filter SHALL match a session by the trigger id recorded in its origin, so a deleted or renamed trigger still finds its retained sessions. The server SHALL apply the trigger filter only within the requested bot's sessions. A trigger id that no session of that bot records, including another bot's trigger id, SHALL return no sessions.

#### Scenario: Trigger run is a session

- **WHEN** a schedule trigger fires
- **THEN** a session with origin trigger, naming that trigger, appears in the bot's Sessions tab and recent sessions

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
- **THEN** the list shows the bot's remember sessions newest first, and selecting one shows the line it recorded or that it recorded nothing, with a link to the message it read

#### Scenario: Filtering by trigger

- **WHEN** a bot has sessions from chat, from trigger A firing, from Run now on trigger A, and from trigger B, and the Sessions tab is filtered to trigger A
- **THEN** only the two sessions started by trigger A are listed, newest first, and the newest is selected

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
- **THEN** the bot keeps every one of the 500 chat sessions from the counted bound and its remember sessions from the last 7 days, and no chat session is removed to make room for a remember session

### Requirement: Memories

A bot's memories SHALL be the Markdown files in the `memories` directory of its home. One of them, `MEMORY.md`, SHALL be the bot's memory index (see Memory index); every other Markdown file there SHALL be an ordinary memory. The Memories tab SHALL list the ordinary memories, showing each memory's title, when it last changed, and whether it is pinned. It SHALL let the user search, read, create, edit, pin, unpin, and delete memories, whether the bot's container is running or stopped.

The Memories tab SHALL show the index as its own entry, above the ordinary memories and marked as the index. The user SHALL be able to read and edit the index there. The tab SHALL NOT offer to pin or delete the index. It SHALL show the index's line count and size. When the index has more than 200 lines or more than 25 KB, the tab SHALL show a warning beside it saying that only the first 200 lines, up to 25 KB, reach a session. Terminay SHALL NOT shorten, prune or reorder the index to clear that warning.

At the start of each session, Terminay SHALL give the agent a context block containing:

- the bot's instructions;
- what the session is told about its memories (see What a session is told about its memories);
- its pinned memories, newest first, up to 16 KiB in total;
- the memory index, cut at a line boundary to its first 200 lines and at most 25 KB, but only when the session's launch does not load the index natively (see bot-environment, Native memory location).

Every fresh session SHALL therefore start with the memory index in its context, whether the agent loads it natively or Terminay supplies it.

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

## ADDED Requirements

### Requirement: Memory index

Every bot SHALL have a memory index, `MEMORY.md` in its `memories` directory, in which each line names one memory. Terminay SHALL make every ordinary memory reachable from the index. Each time it prepares an execution of the bot, and each time a memory is created through the Memories tab, Terminay SHALL:

- create the index when it is missing;
- append one line for each ordinary memory whose file name the index does not contain, in the form `- [<title>](<file name>): <description>`, where the title and description come from the memory's frontmatter `name` and `description`. When there is no frontmatter title, the title SHALL come from the memory's first `#` heading, or else from its file name. A memory with no description SHALL get a line without the `: <description>` part.

Terminay SHALL only append to the index, writing at its end and never replacing the file. It SHALL NEVER rewrite, reorder or remove a line that is already there. Each appended line SHALL be at most 500 bytes, cut on a UTF-8 boundary. Appends to one bot's index, from reconciliation and from Remembering rules, SHALL be made one at a time. A failure to read or append to the index SHALL be logged and SHALL NOT stop or fail the execution being prepared.

#### Scenario: Existing bot with no index

- **WHEN** a bot whose memories directory holds 35 memory files and no `MEMORY.md` starts its next execution
- **THEN** `MEMORY.md` exists with 35 lines, one naming each file, before the agent is handed its task

#### Scenario: Index misses a memory

- **WHEN** the bot's agent writes `memories/release-steps.md` with frontmatter name "Release steps" and description "how to cut a release", without touching the index, and a later execution is prepared
- **THEN** the index gains the line `- [Release steps](release-steps.md): how to cut a release` at its end, and every earlier line is unchanged and in its old order

#### Scenario: User-edited lines are kept

- **WHEN** the user rewrites the index's first line in the Memories tab and deletes its second line, while both memories still exist
- **THEN** at the next execution Terminay keeps the rewritten first line, and appends a line only for the memory whose file name no longer appears in the index

#### Scenario: Index cannot be read

- **WHEN** reading a bot's index fails while an execution is being prepared
- **THEN** the execution starts as it would otherwise, and the failure is logged

### Requirement: Remembering rules

When Remember rules is on, then each time the server accepts a user-authored chat message for a bot, whether top-level or a thread reply, it SHALL queue one remember execution for that message. It SHALL NOT queue one for a trigger firing, a Run now, a failure or check-in execution, a bot post, an action entry, an edit of an existing message, or a retry of a message whose execution failed to start.

A remember execution SHALL run side by side with the message's reply execution. Neither SHALL wait for the other, and the reply execution SHALL be dispatched exactly as it would be with Remember rules off. A remember execution SHALL be given:

- the new message, in full up to 16 KiB;
- the four messages before it in the same place (the top level, or the same thread), each cut to 1 KiB;
- the memory index, cut to its first 200 lines and at most 25 KB.

It SHALL be told that it is not the bot and must not do or answer the user's request, and that it decides only whether the new message states or implies a rule, preference or correction that applies to future work of the same kind. It SHALL answer either `NONE` or exactly one line of the form `- When <situation>: <what to do>.`, written so that someone who has never seen the chat can follow it, and naming the concrete tool or mechanism (for example a bot trigger) whenever the rule involves one.

The server SHALL record a line only when the execution completed and its final answer is exactly one such line of at most 500 bytes. It SHALL redact that line like a bot post, and SHALL then append it to the end of the memory index (see Memory index), unless the index already contains the same line. Every other answer, including `NONE`, more than one line or malformed text, SHALL record nothing. The remember execution itself SHALL NOT write any file.

A remember execution SHALL be bounded: it SHALL be stopped when it has run for 2 minutes or its output passes 16 KiB, and then it records nothing. A remember execution that fails, times out, is stopped or cannot start, including because the bot is not signed in or its container cannot start, SHALL record nothing. It SHALL NOT fail, delay or change the user's message or its reply execution, raise a notification, show a start-failure warning, start a failure execution, or appear among recent failures in a briefing.

#### Scenario: Standing rule is remembered

- **WHEN** a user posts "every time you spawn a workflow, also make a trigger that checks on it every 15 minutes"
- **THEN** the reply execution starts at once, and a remember execution appends one line to the index that says when a workflow is spawned for a task, a bot trigger is created that checks it every 15 minutes

#### Scenario: One-off request is not remembered

- **WHEN** a user posts "move the task into in progress"
- **THEN** the remember execution answers NONE, the index is unchanged, and Chat shows no Remembered entry

#### Scenario: Pass fails

- **WHEN** a message's remember execution fails because the agent's service returns an error
- **THEN** the message's reply execution is unaffected, the index is unchanged, no notification is raised, and no failure execution starts

#### Scenario: Pass runs too long

- **WHEN** a remember execution is still running after 2 minutes
- **THEN** it is stopped and records nothing, and the next queued remember execution starts

#### Scenario: Duplicate rule

- **WHEN** a remember execution answers with a line that the index already contains
- **THEN** the index is unchanged and Chat shows no Remembered entry

#### Scenario: Trigger firing

- **WHEN** a bot's schedule trigger fires
- **THEN** no remember execution is queued

#### Scenario: Next session knows the rule

- **WHEN** a remember execution has appended a line and the user then posts a new message
- **THEN** the new message's reply session starts with that line in its memory index

### Requirement: Remember executions stay in the background

A remember execution SHALL hold no bot-runtime capability and no Terminay MCP capability. It SHALL NOT appear in a runtime session list, in a briefing's other or queued executions, in the context rail's recent sessions, in the Needs you list, or as a bot card's latest session. It SHALL NOT make a bot card's activity read working, and it SHALL NOT get a check-in. It SHALL count as a running session for idle stop, so the container is not stopped under it.

#### Scenario: Remember pass is not a sibling

- **WHEN** a reply execution starts while the same message's remember execution runs
- **THEN** its briefing reports no other active execution, and its sessions_list shows no remember execution

#### Scenario: Dashboard stays idle

- **WHEN** only a remember execution of a bot is running
- **THEN** the bot's card does not show working, and its recent sessions do not list the remember execution

### Requirement: What a session is told about its memories

The context block SHALL tell every session that its memory index, `/home/bot/memories/MEMORY.md`, is already in its context, with one line per memory. It SHALL tell the session to read a memory file when that file's index line is relevant to its task, and to write durable notes as Markdown files in `/home/bot/memories`, each with a line in the index.

#### Scenario: Session is told where its memory is

- **WHEN** any execution of a bot starts
- **THEN** its context block says the index is already loaded, to read a memory file when its line is relevant, and to write durable notes in `/home/bot/memories` with an index line
