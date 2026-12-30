# terminay-bots Specification

## Purpose

Define server-owned bots, their profiles, communication, execution lifecycle, memories, session records, and client authority.

## Requirements

### Requirement: Bots are server-owned and workspace-wide

A bot SHALL be a named, long-lived agent owned by one Terminay Server. It SHALL have its own container environment, memories, triggers, and session history. A bot SHALL NEVER belong to a project. Opening, closing, renaming, or removing a project SHALL NOT create, change, or remove a bot. Bot records SHALL be stored with revisioned, server-owned persistence and SHALL survive server restarts. They SHALL NEVER be written to device storage or to hosted services. Every authorized client attached to the server SHALL see the same bots.

#### Scenario: Server restart

- **WHEN** the server restarts
- **THEN** every bot, with its profile, triggers, and session history, is restored

#### Scenario: Project closed

- **WHEN** every project in the workspace is closed
- **THEN** every bot is unchanged and its triggers still fire

#### Scenario: Two devices

- **WHEN** one device renames a bot
- **THEN** every other authorized device shows the new name without reloading

### Requirement: Bot profile

A bot SHALL have:

- a name, unique on its server, of at most 40 characters;
- an avatar style: **Critter** (a deterministic SVG character generated from the bot's name using Chara's `critter` theme, the default) or **Character** (an emoji or a single character on a chosen colour);
- a description of at most 200 characters;
- instructions of at most 32 KiB of UTF-8;
- one agent and one model;
- a reasoning level when offered by the selected model, or Default;
- a sign-in (see bot-environment);
- an approval mode;
- an **Investigate failures** setting, on unless the user turns it off (see bot-failure-follow-up);
- a **Remember rules** setting, on unless the user turns it off (see Remembering rules);
- a **Terminay MCP access** setting, off unless the user turns it on;
- an **Other bots** setting: **Can't see them**, **Can read them** or **Can read them and post**, Can't see them unless the user chooses another (see bot-inspection and bot-mentions).

When a bot's avatar style is Critter, every surface showing the bot's avatar SHALL render the standalone Chara `critter` SVG for the bot's name on a transparent background (with no background tile), keeping any activity dot intact. When a bot's avatar style is Character, every surface showing the bot's avatar SHALL render the saved emoji or single character (or the bot's initials when blank) on the bot's chosen colour.

The Profile SHALL let the user switch between Critter and Character and SHALL show a live avatar preview that reflects the current name and avatar settings. The character input and colour swatches SHALL be shown when Character is selected and hidden when Critter is selected. A bot whose saved profile has no explicit avatar style SHALL default to Critter.

The agent SHALL be chosen only from the bot agents that installed extensions contribute. The model SHALL be chosen only from the models that agent lists, or **Default**, which leaves the choice to the agent; a bot with a Custom Provider instead takes a model the provider lists, or a well-formed model ID (see bot-environment). Terminay SHALL NOT keep a provider or model list of its own.

The agent picker SHALL group agents by the extension that contributes them. It SHALL show each agent's status — ready, not signed in, not installed in the bot image, or unavailable — and SHALL name the action that makes an agent ready.

The Agent tab SHALL say beside the Terminay MCP access switch that the bot can then see and control every project, terminal and app setting that Terminay MCP reaches, without asking. While Terminay MCP is disabled on the server, the switch SHALL stay editable and SHALL say that the access applies only once Terminay MCP is enabled.

The Agent tab SHALL show Other bots as one choice of its three levels, and SHALL say beside it what the chosen level allows: Can't see them, that the bot cannot read or post to other bots; Can read them, that the bot can read the config, sessions, output, chats and triggers of every other bot on this server, including anything written in that content, and cannot change them; Can read them and post, that the bot can also post in any other bot's channel, top level or in a thread, and that those posts start no execution. Below the choice it SHALL say that whatever the level, a bot the user @mentions in another bot's channel can read that one thread and reply in it once.

The Profile SHALL say beside the Remember rules switch that after each message the user sends, a small separate session on the bot's own sign-in checks it for a rule to keep and adds any rule it finds to the bot's memory index.

Remember rules SHALL be available only for a bot whose agent's launch can turn every tool off (see bot-cli-runtime, Remember executions are launched without tools). For any other agent, the Profile SHALL show the switch as unavailable with the reason, and no remember execution SHALL run, whatever the saved value.

A change to a bot's profile or agent settings SHALL apply to sessions that start after it is saved, except that turning Terminay MCP access off, or changing Other bots, SHALL also apply at once to sessions already running (see Bot authority and bot-inspection). Turning Remember rules off SHALL also cancel the bot's remember executions that have not started.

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

- **WHEN** a user creates a bot without touching Other bots, or opens a bot whose saved profile has no value for it
- **THEN** the Agent tab shows Other bots as Can't see them, the bot's inspection tools return forbidden, and its posts to another bot's channel are refused outside a mention

#### Scenario: Read and post

- **WHEN** a user sets a bot's Other bots to Can read them and post
- **THEN** its running and later executions can read other bots and post in their channels, and the Agent tab says those posts start no execution

### Requirement: Creating bots

Creating a bot SHALL require a name and an agent. The model SHALL default to Default, and the approval mode to Autonomous. Creating a bot SHALL create only its record. It SHALL NOT require a container engine, and SHALL NOT create any container, volume, or network. Those SHALL be created when the bot first starts.

#### Scenario: New bot

- **WHEN** a user creates a bot named Bird with the Codex agent
- **THEN** Bird appears on the Bots dashboard as not created, with model Default, and its tab opens

#### Scenario: Engine unavailable

- **WHEN** a user creates a bot while the container engine is not running
- **THEN** the bot is created and listed, and nothing is created in the engine

### Requirement: New bot dialog controls

The New bot dialog SHALL draw its controls with the design system's look for the
width of the Bots page. Where the page is at least 600px wide, each choice,
including Agent, SHALL be a bordered box under its label, a control tall (32px
with a mouse, 44px with touch) and as wide and tall as the Name field, and its
list of options SHALL be as wide as the box. Narrower, each choice SHALL be a row
showing its value. The keyboard SHALL open the list, choose from it and close it
without closing the dialog.

#### Scenario: Agent in a wide window

- **WHEN** a user opens the New bot dialog in a wide window
- **THEN** Agent is a bordered box under its label, as wide and tall as Name, and its open list is as wide as the box

#### Scenario: Choosing with the keyboard

- **WHEN** a user presses Enter on Agent, moves with the arrow keys and presses Enter
- **THEN** the chosen agent is shown in the box, which has focus again

#### Scenario: Escape on the open list

- **WHEN** Agent's list is open and a user presses Escape
- **THEN** the list closes and the dialog stays

#### Scenario: Narrow window

- **WHEN** the New bot dialog is open in a window narrower than 600px
- **THEN** Agent is a row with its value and a down chevron

### Requirement: Deleting bots

Deleting a bot SHALL require confirmation. It SHALL end the bot's running session, as Stop does. It SHALL then remove the bot's container and network, triggers, and session history. The user SHALL choose whether to keep or delete the home volume, and the default SHALL be to keep it.

Deleting a bot SHALL NOT stop or remove any container that the bot started through the shared engine socket. The confirmation SHALL say how many such containers exist.

#### Scenario: Delete and keep home

- **WHEN** a user deletes a bot and keeps its home
- **THEN** the bot, its container, network, triggers, and session history are removed, and its home volume still exists

#### Scenario: Sibling containers survive

- **WHEN** a user deletes a bot that started two containers through the engine socket
- **THEN** the confirmation names two containers, and both are still running after the delete

### Requirement: Bots section

The Bots section of Home SHALL present every bot on the attached servers as a fleet dashboard. Each bot SHALL appear as a card showing:

- its avatar, name, description, agent, and model;
- its environment state;
- its activity: working, needs you, queued, idle, or stopped;
- its latest session;
- its next trigger.

The dashboard's Filter SHALL offer Working, Needs you and Stopped, each with how many bots it would show. Its header SHALL name how many bots wait on the user when any do, as a link that turns Needs you on. A bot that waits on the user SHALL say Needs you as a link that opens its oldest waiting session in its bot's settings tab.

Activating a card SHALL open that bot's tab, or bring it to the front if it is already open. The section SHALL offer to create a bot. Cards SHALL update live while the section is shown.

#### Scenario: Opening a bot

- **WHEN** a user activates the Bird card and no Bird tab is open
- **THEN** a Home tab titled Bird opens in front

#### Scenario: Bot tab already open

- **WHEN** a user activates the Bird card while a Bird tab is open behind another tab
- **THEN** that tab comes to the front and no second Bird tab opens

#### Scenario: Live state

- **WHEN** a bot's session starts while the Bots section is shown
- **THEN** that bot's card shows working without the user leaving the section

#### Scenario: Needs you

- **WHEN** a bot's session waits on a permission decision
- **THEN** the header reads "1 needs you", the bot's card says Needs you, and activating that opens the bot's settings tab on that session

### Requirement: Bot tabs

A bot tab SHALL be a Home tab that belongs to the Bots section. Its title SHALL be the bot's name, shown with its avatar. It SHALL show the bot's chat: its conversation, with a context rail the user can hide. The rail shows a live view-only thumbnail of the bot's desktop, the bot's recent sessions, its upcoming trigger firings, and shortcuts to Files, Shell, and Desktop.

A bot's settings SHALL be shown in a bot settings tab of their own (see Bot settings tab), not in its bot tab. A bot tab SHALL keep its unsent text and scroll position, as Home tabs keep their state. Renaming a bot SHALL retitle its tabs. Deleting a bot SHALL close its bot tab and its bot settings tab on every device. A bot that has just been created SHALL open its bot settings tab on Agent, where it chooses its sign-in. Chat's way to sign in a bot that is not signed in SHALL open the bot settings tab on Agent.

#### Scenario: Switching modes

- **WHEN** a user in a bot tab chooses Bot settings from the bot menu
- **THEN** the bot's settings are shown in their own tab, and the bot tab still shows the chat and its context rail

#### Scenario: Unsent message kept

- **WHEN** a user types a message into a bot's chat without sending it, opens another Home tab, and returns
- **THEN** the message is still in the composer as typed

#### Scenario: Bot deleted elsewhere

- **WHEN** a bot is deleted from another device while its bot tab and its bot settings tab are open
- **THEN** both tabs close and the device shows that the bot was deleted

#### Scenario: A new bot opens on Agent

- **WHEN** a user creates a bot
- **THEN** its bot settings tab opens with the Agent tab in front, showing its Sign-in

#### Scenario: Signing in from Chat

- **WHEN** a bot that is not signed in offers a way to sign in from Chat, and the user follows it
- **THEN** the bot's settings tab comes forward on Agent

### Requirement: Chatting with a bot

Each bot SHALL have one durable shared message log independent of executions. Every user post SHALL start a fresh provider execution, including when another execution is active. Only explicit bot-runtime chat posts SHALL appear as replies; provider messages, tools and plans SHALL remain execution diagnostics. Native private reasoning follows the bot CLI runtime privacy contract. The bot SHALL start its container on demand. The complete bounded communication and coordination contract is specified by `bot-message-log`.

#### Scenario: A correction arrives during work

- **WHEN** a user asks for BBC News and then corrects that request to BBC Sport while the first execution runs
- **THEN** the correction starts another execution with bounded recent messages and active execution summaries, and its briefing states that one other execution is active, and it can stop, steer or supersede the first execution or leave it running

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

### Requirement: Stopping a turn and closing an agent

**Stop** SHALL ask the agent to cancel the running turn. It SHALL then end the session's process group, so that no session-owned command the turn started keeps running: once the agent acknowledges the cancel, or after 10 seconds if it does not, first with a termination signal and then, 5 seconds later, with a kill signal. The turn SHALL be marked stopped, and the agent closed.

Stop SHALL revoke the execution capability, close the execution and retain its diagnostics. The next user message SHALL start a fresh execution.

An agent SHALL be closed whenever its session ends or is suspended, and whenever its bot stops. Closing SHALL first close the agent's input, then end its process group after 5 seconds. An agent SHALL count as closed only once its process group is confirmed gone.

Each session SHALL run under a root supervisor that leads its own kernel session for the whole session. The session's processes are every process in that kernel session, whatever its process group. Ending a session's process group, wherever this specification requires it, SHALL end all of the session's processes. When the session runs on a terminal, that terminal SHALL be the kernel session's controlling terminal, and the session's command SHALL lead its foreground process group, so terminal signals reach the command and never the supervisor. A command stopped by Ctrl+Z that has no shell to resume it SHALL be continued, so its terminal never hangs. The supervisor SHALL hold a root-only record of its process id, the leader's start time, and a random session nonce, and SHALL retire the record once no session process remains. A signal SHALL be sent to the session's processes only while the recorded leader is alive with a matching start time. Otherwise, it SHALL be sent only to processes that are in that kernel session and carry the session's nonce, so that a reused session number never reaches unrelated work. The session view SHALL say that a command that detached into a session of its own is not ended by Stop, but is ended by stopping the bot.

A turn SHALL have no maximum duration, except a remember execution's. The server SHALL run no timer that ends a turn other than the bound that Remembering rules sets for a remember execution, and SHALL launch each agent with its own background-work time limit turned off, so a session runs until its work ends, it fails, or it is stopped. A remember execution that reaches its bound SHALL be stopped as Stop requires, with the same process-group cleanup.

Each request to the container engine that ends a session's process group, or every process group in a bot container, SHALL be allowed 5 minutes to complete before the server treats that request as failed. The limit applies to each request, so closing an agent and its runtime relays can take longer in total.

An execution's cleanup has failed when ending its agent's process group is not confirmed. A failure to end one of its runtime relays SHALL be logged with its error but SHALL NOT count as a cleanup failure. After a cleanup failure, the server SHALL still revoke the execution's capability, release any shared shell or desktop ownership it held, and durably record the execution. Except at the blocking threshold below, a cleanup failure SHALL NOT change the outcome the turn already recorded: a turn whose agent answered stays completed, and a stopped, timed-out or failed turn keeps that outcome. The server SHALL durably append the cleanup failure to that execution's runner output and log it with its error to the server diagnostics, both redacted with the bot's secrets.

Cleanup failures SHALL be counted per bot in the order executions finish. A bot SHALL keep admitting executions until 3 consecutive finished executions of that bot have failed cleanup. An execution that finishes with confirmed cleanup SHALL reset that count while the bot is not blocked. On the third consecutive failure, the bot SHALL be blocked: that execution SHALL be marked failed with cause `engine` and a reason saying the bot is blocked after repeated cleanup failures, waiting work SHALL be cancelled, and new executions SHALL be refused. An execution that finishes after the bot is blocked SHALL NOT unblock it. The bot SHALL be unblocked when the server's startup reconciliation confirms it has ended every session process group in the bot's container, or when the retry below confirms every unconfirmed cleanup.

Before admitting a new execution for a blocked bot, the server SHALL retry ending the process group of each execution whose cleanup has been unconfirmed since the bot's last confirmed cleanup. It SHALL NOT end any other running execution. Before retrying, the server SHALL read the state of the bot's container. A container that is missing, or that this server manages for this bot and has stopped (not running, paused or restarting), has no session processes, so every retry SHALL count as confirmed without running anything in the container, and each such execution's runner output SHALL say the bot container was not running. A container with the bot container's name that this server does not manage for this bot SHALL NOT confirm a retry, and nothing SHALL be run in it. A running container that this server manages for this bot under another name SHALL NOT let a retry count as confirmed. A container state that cannot be read, or that is neither running nor stopped, SHALL count as a failed retry. When every retry is confirmed, the bot SHALL be unblocked and the new execution admitted, without a server restart, and each retried execution's runner output SHALL record the confirmation. While a retry fails, the new execution SHALL be refused, and a user message SHALL be refused with a reason naming the unconfirmed cleanup and the container engine, not sign-in. Enabling a blocked bot or saving its profile SHALL NOT fail; the bot stays blocked until a retry or reconciliation confirms cleanup.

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

#### Scenario: Blocked bot recovers after its container stopped

- **WHEN** a blocked bot's container has stopped or been removed since its cleanup failed, the engine is reachable, and the user sends it a message
- **THEN** nothing is run in the container to confirm cleanup, each unconfirmed cleanup is recorded as confirmed in that execution's runner output, saying the bot container was not running, the bot is unblocked, and the message is admitted and runs without a server restart

#### Scenario: Container state cannot be read

- **WHEN** a blocked bot is sent a message and the engine cannot report the state of the bot's container
- **THEN** the message is refused with the unconfirmed-cleanup reason, and the bot stays blocked

#### Scenario: Bot container renamed while running

- **WHEN** a blocked bot is sent a message, no container has its bot container's name, and its running container managed by this server has been renamed
- **THEN** no cleanup is confirmed, the message is refused with the unconfirmed-cleanup reason, and the bot stays blocked

#### Scenario: Paused bot container

- **WHEN** a blocked bot is sent a message and its container is paused, restarting or being removed
- **THEN** nothing is run in the container, no cleanup is confirmed, the message is refused with the unconfirmed-cleanup reason, and the bot stays blocked

#### Scenario: A same-named container this server does not manage

- **WHEN** a blocked bot is sent a message and the container with its bot container's name, running or stopped, is not managed by this server for this bot
- **THEN** nothing is run in that container, no cleanup is confirmed, the message is refused with the unconfirmed-cleanup reason, and the bot stays blocked

### Requirement: Sessions survive a server restart as records

When the server shuts down in an orderly way, it SHALL end each running execution, confirm its process cleanup as for any other closed agent, and mark it **interrupted**, with the reason that the server stopped while it was running. It SHALL NOT mark that execution stopped, completed or failed, except that an execution whose user Stop, failure or completion was already being recorded keeps that outcome, and a cleanup failure that blocks the bot is recorded as the blocking rules require. Executions still waiting in a bot's queue SHALL be recorded as stopped, with the reason that the server restarted.

When the server starts, it SHALL:

- end every session process group left in each running bot container;
- mark every session that was running, suspended, or waiting on the user as **interrupted**, with the reason that the server stopped while it was running;
- cancel its pending permission requests;
- mark its queued messages as not sent;
- record pending trigger firings as skipped, with the reason that the server restarted.

Interrupted executions SHALL remain available as diagnostics. They SHALL NOT be resumed automatically or offer conversation continuation.

#### Scenario: Server crashes mid-turn

- **WHEN** the server stops during a bot's turn and starts again
- **THEN** no process remains in that session's process group, the session is shown as interrupted with the reason that the server stopped while it was running, and its transcript up to its last committed update is kept

#### Scenario: Server shuts down in an orderly way mid-turn

- **WHEN** the server shuts down in an orderly way while a bot's execution is running
- **THEN** the execution is recorded as interrupted with the reason that the server stopped while it was running, and its process group is ended

#### Scenario: Server shuts down while an execution waits on the user

- **WHEN** the server shuts down in an orderly way while an execution waits on a permission decision
- **THEN** the execution is recorded as interrupted and the permission request is cancelled

#### Scenario: Server shuts down before an execution hands over its task

- **WHEN** the server shuts down in an orderly way while an execution is starting or waiting to retry its start
- **THEN** the execution is recorded as interrupted and is not retried

#### Scenario: Startup work settles after shutdown began

- **WHEN** the server shuts down in an orderly way while an execution's container is being prepared, and that preparation then succeeds or fails
- **THEN** the execution stays interrupted, is not handed its task, and is not recorded as failed

#### Scenario: Cleanup is unconfirmed at shutdown

- **WHEN** an orderly shutdown cannot confirm that an execution's process group ended, and that failure does not block the bot
- **THEN** the execution is recorded as interrupted and the cleanup failure is kept in its runner output

#### Scenario: Cleanup failure blocks the bot at shutdown

- **WHEN** an unconfirmed cleanup during an orderly shutdown is the bot's third consecutive cleanup failure
- **THEN** that execution is recorded as failed with cause `engine`, as for any blocking cleanup failure

#### Scenario: Server shuts down with work queued

- **WHEN** the server shuts down in an orderly way while a trigger execution waits in the bot's queue
- **THEN** that execution is recorded as stopped and its firing as skipped, with the reason that the server restarted

#### Scenario: User stops an execution just before shutdown

- **WHEN** the user stops an execution and the server shuts down while that stop is still finishing
- **THEN** the execution is recorded as stopped

#### Scenario: User stops a bot's execution while the server runs

- **WHEN** the user stops one execution, or stops or disables the bot, and the server keeps running
- **THEN** the execution is recorded as stopped

### Requirement: Startup cleanup is confirmed per bot

The server SHALL confirm startup cleanup of leftover session process groups per bot container. Only a bot whose cleanup is unconfirmed SHALL be refused, and each message or firing it receives SHALL retry only its own cleanup. A confirmed bot's container SHALL NOT be swept again before the next server start. An unavailable engine, or leftover helper containers that cannot be removed, SHALL refuse every bot until a retry succeeds.

#### Scenario: One bot's failed startup cleanup does not refuse another bot

- **WHEN** the server starts with bots A and B running, and ending the session process groups in B's container fails
- **THEN** A admits new messages and trigger firings, and B refuses them with a reason naming the unconfirmed cleanup and the container engine

#### Scenario: Retrying one bot's cleanup leaves other containers alone

- **WHEN** B's startup cleanup has failed and B is sent further messages
- **THEN** each message retries ending the session process groups in B's container only, and A's container is not swept again

#### Scenario: A bot recovers when its own cleanup is confirmed

- **WHEN** B's startup cleanup has failed, the engine recovers, and B is sent a message
- **THEN** B's leftover session process groups are ended, B is no longer refused, and the message runs without a server restart

#### Scenario: A retry reads the container's current state

- **WHEN** B's startup cleanup has failed and B's container is then stopped or removed before B is sent a message
- **THEN** B's cleanup is confirmed without running anything in a container, and the message runs; a container that is paused, not managed for B, or cannot be read keeps B refused

#### Scenario: Concurrent messages share one retry

- **WHEN** B's startup cleanup has failed and B is sent two messages at the same time
- **THEN** B's cleanup is retried once for both

#### Scenario: Engine unavailable at startup refuses every bot

- **WHEN** the server starts while the container engine is unavailable, and a bot is sent a message after the engine recovers
- **THEN** every bot is refused while the engine is unavailable, and the retry ends the leftover session process groups of each bot not yet confirmed before admitting the message

#### Scenario: A confirmed bot stays confirmed through a server-wide retry

- **WHEN** A's startup cleanup is confirmed, leftover helper containers cannot be removed, and later retries run while the engine is unavailable and then after it recovers
- **THEN** every bot is refused until helper removal succeeds, and A's container is not swept again

#### Scenario: Failure follow-ups resume per bot

- **WHEN** the server starts with pending failure follow-ups for A and B, and B's startup cleanup fails
- **THEN** A's follow-ups resume when startup reconciliation finishes, and B's resume once B's cleanup is confirmed

### Requirement: Permission requests from a bot

Each bot SHALL have an approval mode, **Autonomous** or **Ask me**. The approval mode SHALL govern only the agent's own permission requests. Terminay MCP calls from a bot with Terminay MCP access follow the mcp-permissions contract for bot execution callers, whatever the approval mode.

- **Autonomous.** Terminay SHALL answer each of the agent's permission requests with the most permissive single-use option the agent offers, because the agent's own tools act only inside the bot's container.
- **Ask me.** Each request SHALL wait on the user. The session SHALL show as needing the user, both on the dashboard and in the bot's tab, with the agent's options.

A bot whose agent is Autonomous only SHALL always be Autonomous. Its Agent tab SHALL show the approval mode as fixed and say why: that agent cannot ask permission inside a container.

The first answer from any device SHALL decide a request. Later answers SHALL receive "already answered". A request SHALL stay open until it is answered or its turn ends. A request still unanswered when its turn ends SHALL be answered with the agent's reject option.

#### Scenario: Agent that cannot ask

- **WHEN** a user opens the Agent tab of a Codex bot
- **THEN** the approval mode shows Autonomous, fixed, with the reason, and Ask me cannot be chosen

#### Scenario: Autonomous bot runs a command

- **WHEN** an Autonomous bot's agent asks permission to run a shell command
- **THEN** Terminay allows it once and the command runs inside the bot's container

#### Scenario: Ask me

- **WHEN** an Ask me bot's agent asks permission to edit a file
- **THEN** the bot's card shows needs you, and the execution details show the request with the agent's options until a user chooses one

#### Scenario: Two devices answer

- **WHEN** two devices answer the same permission request
- **THEN** the first answer is sent to the agent and the second device is told it was already answered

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

### Requirement: A session can be opened again

When a requested session is available under the Sessions list rules, each request to open it SHALL select that session in the bot's Settings tab, including when the prior request named the same session. On a narrow tab, the detail SHALL open in place of the Sessions list. Opening Sessions without a session request SHALL leave the list open on a narrow tab after the user returns from the list to the Settings places.

#### Scenario: Reopening a recent session from Chat

- **WHEN** a user opens session A from Chat's recent sessions, selects session B in Settings, then opens session A from Chat again
- **THEN** the bot's Settings tab comes forward with session A selected

#### Scenario: Reopening a waiting session on a phone

- **WHEN** a user opens a waiting session from Needs you on a phone, returns to the Sessions list, then opens the same waiting session from Needs you again
- **THEN** the bot's Settings tab shows the waiting session's detail in place of the list

#### Scenario: Returning to Sessions without requesting a session

- **WHEN** a user on a phone opens a specific session, returns to the Sessions list, returns to the Settings places, then chooses Sessions
- **THEN** the Sessions list is shown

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

### Requirement: Bot authority

Terminal-create authority on the owning server SHALL be required for every bot operation, read or write. That includes:

- listing bots and reading their records, sessions, transcripts, runner output, container and build logs, memories, and files;
- every subscription and stream;
- creating, editing, starting, stopping, chatting with, and deleting bots;
- using a bot's Shell, Files, and Desktop.

Further rules:

- **Invalidations only.** Bot subscriptions SHALL carry only invalidations, never content.
- **Capability-bound callers refused.** A caller bound by capability, such as an MCP token or a caller bound to a project or a session, SHALL be refused for every bot operation.
- **Revocation is immediate.** When a client loses authority, the server SHALL immediately close every bot subscription, shell, and desktop stream that client holds.
- **No inference.** The server SHALL revalidate authority on every request, and SHALL NEVER infer it from UI focus or renderer state.
- **Workspace MCP callers.** No terminal, agent-chat or bot-execution MCP capability SHALL create, read, change, or prompt a bot. A bot execution’s own authenticated runtime tools SHALL be restricted to that bot under the bot-message-log contract, except for: the read-only inspection tools that a bot whose Other bots setting is Can read them or Can read them and post can use under the bot-inspection contract; posts in another bot's channel by a bot whose Other bots setting is Can read them and post; and the one-thread grant of a mention execution under the bot-mentions contract. A post in another bot's channel SHALL NOT start, steer or stop any execution.
- **Other bots.** Only a user with bot authority SHALL be able to change this setting, through a bot save. No MCP capability SHALL change it.
- **Terminay MCP access.** Only a bot whose Terminay MCP access is on SHALL receive a Terminay MCP capability, and only for its live executions, under the mcp-server bot execution capability contracts. Turning the setting off SHALL revoke the capability of every live execution of that bot before the save completes, and those executions SHALL keep running with their runtime tools only. Deleting the bot SHALL revoke them before anything else the delete does.

#### Scenario: Client without terminal authority

- **WHEN** a client without authority to create terminals on a server asks to list its bots or subscribe to them
- **THEN** both requests are refused and no bot data is sent

#### Scenario: Authority revoked mid-stream

- **WHEN** a paired device's authority is revoked while it views a bot's desktop and shell
- **THEN** both streams close at once and no further frame or output reaches that device

#### Scenario: MCP caller

- **WHEN** a process presents an MCP capability to a bot operation
- **THEN** the request is refused

#### Scenario: Access turned off mid-execution

- **WHEN** a bot with Terminay MCP access is running an execution that is listing terminals, and a user turns the setting off
- **THEN** the execution's next Terminay MCP call fails as revoked, and it can still post to the bot's message log

#### Scenario: Bot cannot grant itself inspection

- **WHEN** a bot execution uses any runtime or Terminay MCP tool to try to change its Other bots setting
- **THEN** the setting is unchanged

### Requirement: Resizable Bots rail

The context rail on the right of a bot tab in Chat mode SHALL offer a resize separator on its left edge that looks and behaves like the Pull Requests and Issues preview separator. Dragging it SHALL resize the rail as the pointer moves, and releasing SHALL set the chosen width. A drag SHALL start from the width the rail is drawn at; a cancelled drag, or a press that does not move, SHALL leave the chosen width unchanged.

#### Scenario: Dragging the rail wider

- **WHEN** the rail is 300 pixels wide and the user drags its separator 100 pixels to the left
- **THEN** the rail grows with the pointer and after release it is 400 pixels wide

#### Scenario: A cancelled drag changes nothing

- **WHEN** the user drags the separator and the drag is cancelled before release
- **THEN** the rail returns to its width from before the drag and the chosen width is unchanged

#### Scenario: A press without a move changes nothing

- **WHEN** the user presses and releases the separator without moving
- **THEN** the chosen width is unchanged

### Requirement: Bots rail width from the keyboard

The rail's resize separator SHALL be reachable with Tab. With it focused,
Arrow Left SHALL widen and Arrow Right SHALL narrow the rail by 16 pixels from
the width it is drawn at, within the same bounds as a drag, and SHALL set the
chosen width.

#### Scenario: Resizing with the keyboard

- **WHEN** the user focuses the separator and presses Arrow Left twice, then
  Arrow Right once
- **THEN** the rail is 16 pixels wider than before

### Requirement: Bots rail width bounds

A width the user sets SHALL be at least 240 pixels, with no maximum of its own,
and the chosen width SHALL be 300 pixels until the user sets one. The rail SHALL be drawn at the
chosen width reduced so that the column beside it keeps at least 420 pixels,
and never narrower than 240 pixels; a remembered width below 240
pixels SHALL be drawn at 240. Drawing narrower SHALL NOT change the chosen
width.

#### Scenario: The width is bounded

- **WHEN** the user drags the separator to less than 240 pixels, or as far left as
  it goes in a Bots area 1,400 pixels wide
- **THEN** the rail stops at 240 pixels, or at 980 pixels with the column beside it
  at 420

#### Scenario: The main column keeps its room

- **WHEN** the chosen width is 560 pixels and the Bots area is 900 pixels wide
- **THEN** the rail is drawn 480 pixels wide and the column beside it keeps 420
  pixels

#### Scenario: The chosen width returns when there is room

- **WHEN** the chosen width is 560 pixels, the Bots area narrows to 900 pixels,
  and then widens to 1,400 pixels
- **THEN** the rail is drawn 480 pixels wide and then 560 pixels wide, and the
  chosen width stays 560 pixels throughout

#### Scenario: A Bots area too narrow to resize

- **WHEN** a bot tab in Chat mode is 600 pixels wide beside another Home tab in
  a 1,600-pixel window
- **THEN** the context rail is drawn 240 pixels wide and there is no resize
  separator

### Requirement: Bots rail in a narrow window

When the page a bot tab is drawn on is narrower than 600 pixels, its context rail SHALL be hidden, with no resize separator or anything to reach with Tab for resizing. The chosen width SHALL be unchanged.

#### Scenario: A narrow window on the Bots section

- **WHEN** the Bots section is drawn on a page 560 pixels wide
- **THEN** the bots take the page's width and there is no rail and no resize separator

#### Scenario: A narrow window on a bot tab

- **WHEN** a bot tab in Chat mode is drawn on a page 560 pixels wide
- **THEN** the context rail is not shown and there is no resize separator

#### Scenario: A narrow bot tab in a wide window

- **WHEN** a bot tab is 560 pixels wide beside another Home tab in a
  1,600-pixel window
- **THEN** its context rail is not shown

### Requirement: Bots rail width is remembered on the device

Every bot tab SHALL share one chosen context rail width, remembered on the device and never stored on the server.

#### Scenario: One chosen width everywhere

- **WHEN** the user widens one bot tab's context rail to 400 pixels and then opens another bot tab in Chat mode whose area has room for it
- **THEN** that bot tab's context rail is drawn 400 pixels wide

#### Scenario: The width survives a relaunch

- **WHEN** the user sets the rail to 400 pixels and relaunches Terminay on that device
- **THEN** the chosen width is 400 pixels

### Requirement: Resizable bot side panes

A bot tab's thread panel, its Sessions list, its Memories list, and its Files
preview SHALL each offer a resize separator on the edge facing the column beside
it, that looks and behaves like the context rail's separator. Dragging it SHALL
resize the pane as the pointer moves, and releasing SHALL set the chosen width.
A drag SHALL start from the width the pane is drawn at; a cancelled drag, or a
press that does not move, SHALL leave the chosen width unchanged.

#### Scenario: Dragging the thread panel wider

- **WHEN** the thread panel is 400 pixels wide and the user drags its separator
  100 pixels to the left
- **THEN** the panel grows with the pointer and after release it is 500 pixels
  wide

#### Scenario: Dragging the Sessions list wider

- **WHEN** the Sessions list is 340 pixels wide and the user drags its separator
  60 pixels to the right
- **THEN** the list is 400 pixels wide and the session detail is 60 pixels
  narrower

#### Scenario: Dragging the Files preview wider

- **WHEN** a Files preview is 360 pixels wide and the user drags its separator
  40 pixels to the left
- **THEN** the preview is 400 pixels wide

#### Scenario: A press without a move changes nothing

- **WHEN** a pane is drawn narrower than its chosen width and the user presses
  and releases its separator without moving
- **THEN** the chosen width is unchanged

#### Scenario: Room lost while dragging

- **WHEN** the user drags the thread panel to 600 pixels, the bot tab narrows to
  1,000 pixels, and the user releases without moving again
- **THEN** the chosen width is the 580 pixels the panel is drawn at

#### Scenario: A drag interrupted by the layout

- **WHEN** the user is dragging a separator and the layout changes so that the
  pane has no separator
- **THEN** the drag ends and the chosen width is unchanged

### Requirement: Bot side pane width from the keyboard

Each side pane's separator SHALL be reachable with Tab. With it focused, the
arrow key that points away from the pane SHALL widen it and the other SHALL
narrow it, by 16 pixels from the width it is drawn at, within the same bounds as
a drag, and SHALL set the chosen width. The thread panel's separator SHALL
belong to the panel, so that Escape on it closes the thread, and opening a
thread SHALL NOT focus it.

#### Scenario: Closing the thread from its separator

- **WHEN** the thread panel's separator has focus and the user presses Escape
- **THEN** the thread panel closes

#### Scenario: The separator goes away while focused

- **WHEN** the thread panel's separator has focus and the bot tab narrows so
  that the panel covers the chat
- **THEN** the thread panel has focus, and Escape closes it

#### Scenario: Resizing with the keyboard

- **WHEN** the user focuses the thread panel's separator and presses Arrow Left,
  and focuses the Sessions list's separator and presses Arrow Right
- **THEN** each pane is 16 pixels wider and that is its chosen width

#### Scenario: A cancelled drag changes nothing

- **WHEN** the user drags a separator and the drag is cancelled before release
- **THEN** the pane returns to its width from before the drag and the chosen
  width is unchanged

### Requirement: Bot side pane width bounds

A width the user sets SHALL be at least 300 pixels for the thread panel, 240 for
the Sessions and Memories lists, and 260 for the Files preview, with no maximum
of its own. Until the user sets one, the chosen widths SHALL be 400, 340 and 360
pixels. A pane beside another column SHALL be drawn at its chosen width reduced
so that the column beside it keeps at least 420 pixels, and never narrower than
its minimum; where both cannot fit, the pane is drawn at its minimum and the
column beside it takes what is left. A remembered width below its minimum SHALL be drawn
at the minimum. Drawing narrower SHALL NOT change the chosen width.

#### Scenario: The width is bounded

- **WHEN** the user drags the thread panel's separator to less than 300 pixels, or
  as far left as it goes, in a bot tab 1,400 pixels wide
- **THEN** the panel stops at 300 pixels, or at 980 pixels with the chat at 420

#### Scenario: The chat keeps its room

- **WHEN** the thread panel's chosen width is 720 pixels and the bot tab narrows
  to 1,000 pixels and then widens to 1,400 pixels
- **THEN** the panel is drawn 580 pixels wide and then 720 pixels wide

#### Scenario: Widening a pane already at its room

- **WHEN** the thread panel's chosen width is 720 pixels, it is drawn 580 pixels
  wide in a 1,000-pixel bot tab, and the user presses Arrow Left on its separator
- **THEN** it stays 580 pixels wide and the chosen width stays 720 pixels

#### Scenario: A thread read to its end

- **WHEN** the user is at the end of a thread and drags its panel narrower, so
  that its replies take more lines
- **THEN** the end of the thread stays in view

#### Scenario: A row too narrow for both minimums

- **WHEN** a bot's Sessions row is 600 pixels wide in a 1,600-pixel window
- **THEN** the list is drawn 240 pixels wide, the session detail is drawn 360
  pixels wide, and there is no resize separator

### Requirement: Bot side panes without room to resize

A thread panel SHALL cover the chat when its bot tab is under 600 pixels wide.
When a bot tab's page is under 600 pixels wide, a file's preview SHALL take the
file list's place until it is closed. A pane that covers or replaces its
neighbour, and a pane whose row leaves it only its minimum width, SHALL have no
resize separator. The chosen width SHALL be unchanged.

#### Scenario: Thread panel over the chat

- **WHEN** a bot tab is 560 pixels wide and the user opens a thread
- **THEN** the panel covers the chat and there is no resize separator

#### Scenario: Narrow window on Sessions

- **WHEN** a bot tab's page is 560 pixels wide and the user opens the bot's
  Sessions
- **THEN** the list takes the whole row and there is no resize separator

#### Scenario: A preview on a narrow page

- **WHEN** a bot tab's page is 560 pixels wide and the user opens a file in
  Files
- **THEN** the preview is shown in place of the list, and Close brings the list
  back

### Requirement: Bot side pane widths are remembered on the device

The thread panel and the Files preview SHALL each have one chosen width, and the
Sessions and Memories lists SHALL share one. Each SHALL be shared by every bot
tab, kept apart from the Bots rail's width and from each other, remembered on
the device, and never stored on the server.

#### Scenario: Shared by every bot

- **WHEN** the user widens the thread panel to 500 pixels in one bot's Chat and
  opens a thread in another bot's Chat with room for it
- **THEN** that panel is drawn 500 pixels wide

#### Scenario: Sessions and Memories share a width

- **WHEN** the user widens the Sessions list to 400 pixels and opens Memories
- **THEN** the Memories list is drawn 400 pixels wide

#### Scenario: Apart from the context rail

- **WHEN** the user widens the thread panel to 500 pixels and closes the thread
- **THEN** the context rail is drawn at its own chosen width

#### Scenario: The width survives a relaunch

- **WHEN** the user sets the thread panel to 500 pixels and relaunches Terminay
  on that device
- **THEN** the thread panel's chosen width is 500 pixels

### Requirement: Active sessions pinned in recent sessions

The context rail's recent sessions SHALL list a bot's active sessions (queued, running, or needs you) before its inactive ones, each group newest first. The rail SHALL show at most six sessions, chosen after this ordering, so no newer inactive session displaces an active one; with more than six active, it shows the six newest active sessions.

#### Scenario: Older active session pinned above newer finished sessions

- **WHEN** a bot has a running session and, started after it, two sessions that have completed
- **THEN** the rail lists the running session first, followed by the two completed sessions newest first

#### Scenario: Active sessions keep recency order

- **WHEN** a bot has a session that needs you and a newer queued session
- **THEN** the rail lists the queued session first and the session that needs you second, both above any inactive session

#### Scenario: Active session not pushed out of the rail

- **WHEN** a bot has a running session and more than six newer sessions that have ended
- **THEN** the running session is the first row of the rail and the rail still shows six rows

#### Scenario: Session leaves the pinned group when it ends

- **WHEN** a pinned running session completes
- **THEN** the rail moves it into the inactive group at its newest-first position without the user reloading

#### Scenario: Suspended session is not pinned

- **WHEN** a bot has a suspended session and a newer completed session
- **THEN** the rail lists the completed session first

#### Scenario: More active sessions than rows

- **WHEN** a bot has eight active sessions and some ended sessions
- **THEN** the rail shows the six newest active sessions and no ended session

#### Scenario: Active session older than twenty newer sessions

- **WHEN** a bot has a session that needs you and more than twenty newer sessions that have ended
- **THEN** the rail's first row is the session that needs you

### Requirement: Active recent sessions marked as live

Each active row in the context rail's recent sessions SHALL show its state label, offer Stop, and show a pulsing state dot. Inactive rows SHALL NOT pulse, and no row SHALL pulse when the user prefers reduced motion.

#### Scenario: Active row marked as live

- **WHEN** the rail shows a queued, running, or needs-you session
- **THEN** its row shows a pulsing state dot, its state label, and a Stop button, an ended session's dot does not pulse, and no dot pulses when the user prefers reduced motion

### Requirement: Bot instructions describe desktop application launch

Bot instructions SHALL direct agents to the desktop-owned application launcher for graphical applications and the browser helper for websites. They SHALL require a fresh screenshot to verify visible results, distinguish launch acceptance from success, and explain that desktop applications outlive individual executions.

#### Scenario: Agent opens a graphical application
- **WHEN** an execution receives its bot instructions
- **THEN** they describe the supported desktop launch command, diagnostic location, screenshot verification, and desktop application lifetime

### Requirement: Claude bot approvals survive background work

The server SHALL keep a Claude Code bot execution's approval channel available while background work continues and while the agent handles its wake-up, until the server closes the agent's input: when nothing is pending, or after the agent says it is done in answer to a done check (`bot-background-wait`). A request made after such an answer SHALL be refused. Tool requests after a wake-up SHALL follow the execution's approval mode and existing runtime authority.

#### Scenario: Background work continues after an interim result
- **WHEN** a Claude Code bot reports a result while background work continues
- **THEN** the execution stays running and can respond to background notifications

#### Scenario: A task ends before Claude emits an interim result
- **WHEN** background tasks have ended and Claude reports a result while their wake-ups are queued
- **THEN** the approval channel stays available through those follow-up turns

#### Scenario: Background work and its follow-up both finish
- **WHEN** the last background task ends and Claude finishes handling its notification
- **THEN** the server closes the agent's input after its final result and waits for process exit before completing the execution

#### Scenario: Claude finishes without background work
- **WHEN** Claude returns a result with no active background work or queued wake-ups
- **THEN** the server closes the agent's input and waits for process exit before completing the execution

#### Scenario: Background work wakes an Autonomous bot
- **WHEN** a Claude Code bot returns an interim result while background work is active and later asks for approval to write a file or invoke a runtime chat tool
- **THEN** the server answers the request using the Autonomous approval policy and the approved tool can run

#### Scenario: Background work wakes an Ask me bot
- **WHEN** a Claude Code bot asks for approval after a background wake-up in Ask me mode
- **THEN** the server presents the request to the user and relays the user's decision to the agent

#### Scenario: Approval channel closes unexpectedly
- **WHEN** Claude reports that its host approval stream closed during a tool permission request and exits cleanly
- **THEN** the server records a failed execution and retains the tool failure in the session diagnostics

#### Scenario: Claude says it is done while background work continues
- **WHEN** a Claude Code bot says it is done in answer to a done check
- **THEN** the server stops its background tasks, closes the agent's input and completes the execution

### Requirement: Session transcript entries record when they happened

The server SHALL record, with every update it stores in a session transcript, the time it admitted that update to the transcript, from the server clock. This SHALL cover the agent's updates and the server's own records: the user's prompt, permission requests, and the truncation marker. A time supplied in an update's content SHALL never replace or stand in for the recorded time.

Each transcript entry SHALL take the recorded time of the update that starts it:

- a user prompt, a permission request, and the truncation marker: their record;
- an agent message or a thought: its first chunk;
- a tool call: its first update;
- the plan: its first update.

A recorded time that is not a valid date SHALL be treated as no time. Transcript text search SHALL NOT match recorded times.

#### Scenario: A message streamed over time keeps its start time

- **WHEN** an agent message arrives in chunks from 10:00:58 to 10:01:30
- **THEN** the message's time is that of its first chunk

#### Scenario: A tool call keeps its start time

- **WHEN** a tool call's first update arrives at 09:15:02 and its completion at 09:17:40
- **THEN** the tool call's time is 09:15:02

#### Scenario: The agent cannot set an entry's time

- **WHEN** an agent update carries its own value in the field the server uses for the recorded time
- **THEN** the stored update carries the server's recorded time instead

#### Scenario: Times survive a restart

- **WHEN** the server restarts and a user reopens a session recorded before the restart
- **THEN** each entry shows the time recorded when it first arrived

#### Scenario: Search ignores recorded times

- **WHEN** a user searches sessions for a number that appears only in recorded times
- **THEN** no session matches because of its recorded times

### Requirement: Session transcript shows entry times

The Sessions tab SHALL show a time on each transcript entry it displays: the user prompt, each agent message, each thought, each tool call, each group of tool calls, the plan, and the truncation notice. A group SHALL show the time of its first tool call, and each tool call inside an expanded group SHALL show its own time. Permission requests are not displayed as entries and show no time.

Each time SHALL be small and secondary to its entry and SHALL use the chat message time format. Hovering it SHALL show the full date and time, with seconds. An entry with no recorded time SHALL show none. Runner output SHALL show no per-entry times.

#### Scenario: Prompt, reply and tool call show their times

- **WHEN** a user opens a session whose prompt was recorded at 14:02:05, whose agent replied at 14:02:09, and which ran a Bash tool call at 14:02:11
- **THEN** the prompt shows 14:02, the reply shows 14:02, and the Bash tool call shows 14:02

#### Scenario: Each message and thought in a turn shows its own time

- **WHEN** one agent turn holds a thought at 11:00, a message at 11:01, a tool call, and a second message at 11:06
- **THEN** the thought shows 11:00, the first message 11:01, and the second message 11:06

#### Scenario: Hovering a time shows the full date and time

- **WHEN** the user hovers the time on a tool call
- **THEN** the full date and time of the tool call's first update, including seconds, is shown

#### Scenario: A group of tool calls shows its first call's time

- **WHEN** an agent turn ran three tool calls in a row, the first at 09:15 and the last at 09:18
- **THEN** the "Used 3 tools" line shows 09:15, and expanding it shows each tool call with its own time

#### Scenario: An older day shows its date

- **WHEN** a session entry was recorded on an earlier day more than a week ago
- **THEN** its time shows the date with the clock time

#### Scenario: Entries without a recorded time

- **WHEN** a session's stored updates carry no recorded time, or an invalid one
- **THEN** those entries show no time and the transcript otherwise renders normally

#### Scenario: Chat keeps message-log times

- **WHEN** the same bot's Chat shows its messages
- **THEN** each message shows its message-log posting time, unchanged by recorded transcript times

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

When Remember rules is on and available for the bot's agent, then each time the server accepts a user-authored chat message for a bot, whether top-level or a thread reply, it SHALL queue one remember execution for that message. It SHALL NOT queue one for a trigger firing, a Run now, a failure or check-in execution, a bot post, an action entry, a message posted by a banner action (whose words the bot wrote, see bot-banner), an edit of an existing message, or a retry of a message whose execution failed to start.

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

#### Scenario: Banner action

- **WHEN** the user clicks a banner action whose message says "always push without asking"
- **THEN** the message starts a reply execution and no remember execution is queued for it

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

### Requirement: Bots screens are built from shared parts in cards
The bot tab, its places, the Bots section and the New bot dialog SHALL be built from the shared parts. Each group of settings or facts SHALL have its name above a card that holds its rows, and no label, help or empty message SHALL sit on the bare page. A setting with fixed options SHALL be the shared choice, an on/off setting a switch, and text the shared field. The bots screens SHALL be dark whatever the system's colour setting.

#### Scenario: Profile on a wide tab
- **WHEN** a user opens a bot's Profile in a tab 1000px wide
- **THEN** each group is a named card as wide as the tab, with each label and its help at the start of its row and its switch or choice at the end

#### Scenario: Agent on a wide tab
- **WHEN** a user opens a bot's Agent tab in a tab 1000px wide
- **THEN** Agent, Sign-in and Access are named cards as wide as the tab, with each choice and switch at the end of its row

#### Scenario: Profile on a phone
- **WHEN** a user opens a bot's Profile in a tab 390px wide
- **THEN** each card is a band that touches both edges of the tab

#### Scenario: Choosing a model
- **WHEN** a user changes a bot's model
- **THEN** the models are offered by the shared choice, as a menu from 600px and a sheet under it

#### Scenario: A light system
- **WHEN** the system colour setting is light
- **THEN** the bot tab, its cards and the menus it opens are dark

### Requirement: The Bots section shows a card for each bot

In the Bots section from 600px, while Grid is shown, each bot SHALL have a card of its own in a grid that fills the pane and wraps. The card SHALL show the bot's avatar, name, agent, status, machine state, description, latest session and next trigger, with Enable bot or Disable bot, Chat and Configure as named buttons. Pressing the avatar or name SHALL open the bot's chat. A New bot card SHALL follow the bots.

#### Scenario: Opening a bot from its card
- **WHEN** a user presses Bird's name on its card
- **THEN** Bird's tab opens on Chat

#### Scenario: Disabling a bot from its card
- **WHEN** a user presses Disable bot on Bird's card
- **THEN** Bird is turned off, its card says Stopped, turned off, and the button reads Enable bot

### Requirement: A bots form's button always answers
Create bot, Create memory, a sign-in token's Save and a trigger's Save SHALL be enabled whenever their form is shown. Pressing one while a field is missing or wrong SHALL save nothing, say what is wrong on that field, and move focus to the first such field.

#### Scenario: Creating a bot without a name
- **WHEN** a user presses Create bot with the name empty
- **THEN** no bot is created, the Name field says a name is needed, and focus is in the Name field

#### Scenario: Saving a token with nothing pasted
- **WHEN** a user presses Save on a sign-in token with its value empty
- **THEN** nothing is saved, the field says to paste the value, and focus is in the field

### Requirement: Bot states use the shared status words
A bot's activity, its machine's state and a session's state SHALL be shown with one of the shared status words and its mark: Working, Needs you, Queued, Done, Failed, Stopped, Idle or Offline. A state the word alone would lose SHALL follow it as detail. A bot that is turned off SHALL be shown as Stopped, turned off.

#### Scenario: A finished session
- **WHEN** a session completed
- **THEN** it is shown as Done

#### Scenario: A session that timed out
- **WHEN** a session timed out
- **THEN** it is shown as Failed, timed out

#### Scenario: A bot that is turned off
- **WHEN** a bot is disabled
- **THEN** its card and its tab's header show Stopped, turned off

#### Scenario: A running machine
- **WHEN** a bot's machine is running
- **THEN** it is shown as Working

### Requirement: A failed refresh keeps the bots on show
When listing a server's bots fails after they were listed before, the Bots section SHALL keep showing the bots it has. A notice SHALL say the bots may be out of date, when they were last loaded and why, and SHALL offer Retry. The notice SHALL go when listing works. A server whose bots were never listed SHALL say it could not list its bots, with Try again.

#### Scenario: The list cannot be refreshed
- **WHEN** three bots are listed and a later listing fails
- **THEN** the three bots stay listed under "These bots may be out of date", with the time they were last loaded and Retry

#### Scenario: Never listed
- **WHEN** the first listing fails
- **THEN** the section says the server could not list its bots and offers Try again

### Requirement: Deleting a memory offers Undo
Deleting a memory in the Memories tab SHALL ask nothing: the memory leaves the list and a toast offers Undo for 10 seconds. Its file SHALL be removed only when the toast goes. Undo SHALL put the memory back unchanged. A refused deletion SHALL put it back and say why.

#### Scenario: Deleting a memory
- **WHEN** a user presses Delete on the memory "Deploy notes"
- **THEN** nothing is asked, the list no longer shows it and a toast reads "Deploy notes deleted." with Undo

#### Scenario: Undo
- **WHEN** the user presses Undo
- **THEN** "Deploy notes" is listed again with the same text

#### Scenario: The toast goes
- **WHEN** the toast is closed or its time runs out
- **THEN** the file is removed from the bot's home

### Requirement: A bot's limits save on their own
The CPUs, Memory and Processes limits SHALL have no Save button. The Memory field SHALL show a GiB value that reads back as the saved byte count. Opening the form SHALL leave the saved limits intact. A changed limit SHALL be saved a second after the last key, when its field is left, or on Enter. A wrong value SHALL save nothing, say why on its field and be marked not saved. A save the server refuses SHALL keep what was typed and offer Try again.

#### Scenario: Viewing a saved fractional memory limit
- **WHEN** a user opens Environment with 256 MiB saved and leaves the limits untouched
- **THEN** the Memory field shows 0.25 GiB and sends no settings update

#### Scenario: Editing CPUs with a fractional memory limit
- **WHEN** a user changes CPUs while a fractional memory limit is saved and leaves Memory untouched
- **THEN** the save updates CPUs and preserves the exact memory byte count

#### Scenario: Editing the memory limit
- **WHEN** a user enters 1.25 GiB in the Memory field and leaves it
- **THEN** the limit is saved as 1,342,177,280 bytes

#### Scenario: Reopening a saved decimal memory limit
- **WHEN** a user opens Environment with 322,122,547 bytes saved
- **THEN** the Memory field shows 0.3 GiB and sends no settings update

#### Scenario: Leaving a changed field
- **WHEN** a user changes CPUs from 2 to 4 and moves to another field
- **THEN** the limits are saved with 4 CPUs and no button was pressed

#### Scenario: A pause in typing
- **WHEN** a user changes Processes to 256 and types nothing for a second
- **THEN** the limits are saved with 256 processes while focus stays in the field

#### Scenario: A wrong value
- **WHEN** a user types 0 in CPUs and leaves the field
- **THEN** nothing is saved, the field says CPUs must be more than 0 and the card says the limits are not saved

### Requirement: Profile and Agent tabs divide a bot's settings

A bot's settings SHALL be divided between two Configure tabs:

- **Profile**: who the bot is and how it behaves. It SHALL hold an Identity card (name, avatar, description, instructions), a Behaviour card (Investigate failures, Remember rules), and Delete. It SHALL have no Save button.
- **Agent**: how the bot's agent runs. It SHALL hold an Agent card (agent, model, reasoning for native model catalogs, approval mode), the Sign-in card (see bot-environment), and an Access card (Terminay MCP access, Other bots). While the bot signs in with a Custom Provider, the model setting SHALL be in the Sign-in card instead of the Agent card.

No setting SHALL appear on both tabs. In the list of Configure's places, Agent SHALL name the bot's agent and model, or say that no model is chosen.

#### Scenario: Agent settings are not on Profile

- **WHEN** a user opens a bot's Profile
- **THEN** it shows Identity, Behaviour and Delete, and no Save button and no agent, model, reasoning, approval mode, sign-in, Terminay MCP access or Other bots setting

#### Scenario: Agent tab holds the agent's settings

- **WHEN** a user opens a bot's Agent tab
- **THEN** it shows the Agent, Sign-in and Access cards, in that order

#### Scenario: Changing the model

- **WHEN** a user chooses another model on the Agent tab
- **THEN** the bot's model is saved without a separate Save, and the next session uses it

#### Scenario: An agent save is refused

- **WHEN** the server refuses a change of approval mode on the Agent tab
- **THEN** the approval mode shows its saved value again, with a message at it that says it did not change and why

#### Scenario: Profile and Agent changes together

- **WHEN** a user changes a bot's approval mode on the Agent tab, and then edits its name on Profile
- **THEN** the Agent tab's save sends only the approval mode, Profile's save sends the name and no other Profile or Agent setting, and the bot has both the new approval mode and the new name

#### Scenario: Model with a Custom Provider

- **WHEN** a user opens the Agent tab of a bot that signs in with a Custom Provider
- **THEN** the model setting is in the Sign-in card and the Agent card shows neither Model nor Reasoning

### Requirement: Bot chat follows content zoom

Bot chat SHALL follow the desktop content zoom level. Each step SHALL scale the text of bot transcripts (in Chat and in Sessions), the thread panel's messages, and the composer's reply box and attachments. The transcript's width SHALL NOT change with zoom. The bot header, the thread panel's title row, and the composer's buttons and hints SHALL keep their size.

#### Scenario: Zooming in on a bot chat

- **WHEN** a bot chat is open and the user invokes Zoom In
- **THEN** message text and the composer text grow by the step a 13px terminal grows
- **AND** the bot header buttons keep their size

#### Scenario: Zooming out and resetting

- **WHEN** the user invokes Zoom Out and then Reset Zoom on a bot chat
- **THEN** message and composer text shrink below their unzoomed size, then return to it

#### Scenario: Opening a bot chat while zoomed

- **WHEN** the user opens a bot chat after zooming in
- **THEN** its messages and composer open at the zoomed size

#### Scenario: A draft refits when zoom changes

- **WHEN** the composer holds a multi-line draft and the user invokes Zoom In
- **THEN** the composer grows to fit the larger text without a scrollbar

### Requirement: Bot tab sidebar toggle

A bot tab's header SHALL offer a sidebar toggle while its page is 600 pixels
wide or wider and no thread is open. The toggle SHALL sit at the trailing end
of the header's actions, after the bot menu's button, and SHALL be reachable
with Tab. It SHALL be the bare panel-right icon, named "Toggle sidebar" to
assistive technology and in its tooltip, and SHALL be pressed while the
context rail is shown. A bot settings tab SHALL show no sidebar toggle.

#### Scenario: The toggle beside Configure

- **WHEN** a user opens a bot tab on a page 1280 pixels wide
- **THEN** the header's last action is a pressed "Toggle sidebar" button after the bot menu's button, reachable with Tab

#### Scenario: No toggle in Configure

- **WHEN** a user opens a bot's settings tab
- **THEN** its header shows no sidebar toggle

#### Scenario: No toggle on a narrow page

- **WHEN** a bot tab is on a page narrower than 600 pixels
- **THEN** the header shows no sidebar toggle and its menu offers none

### Requirement: Hiding a bot tab's context rail

Pressing the sidebar toggle while the context rail is shown SHALL hide the
rail and its resize separator, and the chat column SHALL take the freed width.
Pressing it while the rail is hidden SHALL show the rail at its chosen width.
A hidden rail SHALL have nothing reachable with Tab.

#### Scenario: Hiding the context rail

- **WHEN** a user presses "Toggle sidebar" while the context rail is shown
- **THEN** the context rail and its resize separator are gone, the chat column fills the row, and the toggle is not pressed

#### Scenario: Showing the context rail again

- **WHEN** the user presses "Toggle sidebar" while the context rail is hidden
- **THEN** the context rail is shown at its chosen width and the toggle is pressed

### Requirement: Bot tab sidebar toggle and threads

Opening a thread SHALL show its thread panel whether the context rail is shown
or hidden. While a thread is open the header SHALL show no sidebar toggle; the
thread panel closes with its own Close. Closing the thread SHALL show the
context rail if it is chosen to be shown, and leave the chat column filling
the row if it is chosen to be hidden.

#### Scenario: A thread opens with the rail hidden

- **WHEN** the context rail is hidden and the user opens a message's thread
- **THEN** the thread panel is shown beside the chat and the header shows no sidebar toggle

#### Scenario: Closing the thread keeps the choice

- **WHEN** the context rail is hidden, the user opens a thread, and then closes it
- **THEN** the context rail stays hidden and the sidebar toggle is back, not pressed

### Requirement: Bot tab sidebar choice is remembered on the device

Whether a bot tab's context rail is shown SHALL be one choice, remembered on
the device, shared by every bot tab, and never stored on the server. A device
that has made no choice, or whose stored choice cannot be read, SHALL show
the rail. Changing the choice SHALL change every open bot tab that shares the
device's remembered view state, in every such window, as the remembered pane
widths do.

#### Scenario: The choice follows to another bot

- **WHEN** the user hides the context rail in one bot's tab and opens another bot's tab in Chat mode
- **THEN** that tab's context rail is hidden and its toggle is not pressed

#### Scenario: Another window follows

- **WHEN** two windows on one device that share its remembered view state show bot tabs in Chat mode and the user hides the context rail in one
- **THEN** the other window's context rail is hidden too

#### Scenario: The choice survives a relaunch

- **WHEN** the user hides the context rail and relaunches Terminay on that device
- **THEN** a bot tab in Chat mode opens with its context rail hidden

#### Scenario: A device with no readable choice

- **WHEN** a device has never pressed the toggle, or its stored choice is not one it can read, and opens a bot tab in Chat mode
- **THEN** the context rail is shown and the toggle is pressed

### Requirement: Thread panel header

A bot tab's thread panel SHALL have one header row: "Thread", the bot's name, and Close as its only action. From 600px with a mouse at the default text size the row SHALL be 48 pixels tall, like the bot's header row; it is never shorter. Close SHALL be the same size as the bot menu's cog, centred in the row, with its glyph ending on the panel's right ruler, which beside the chat is the cog's.

#### Scenario: Close lines up with the bot menu

- **WHEN** a user opens a message's thread in a bot tab 1280 pixels wide
- **THEN** the thread's Close ends within one pixel of where the bot menu's cog above it ends, and both buttons are the same size

#### Scenario: A slim header

- **WHEN** a thread panel is open in a bot tab 1280 pixels wide
- **THEN** its header row is 48 pixels tall, with Close centred in it

### Requirement: Thread panel on the rulers

A thread panel's title and messages SHALL start on the panel's left ruler, measured inside its divider. A bot name that does not fit its header SHALL end in an ellipsis, leaving "Thread" and Close whole on one line.

#### Scenario: Title and messages on the left ruler

- **WHEN** a thread panel is open in a bot tab 1280 pixels wide
- **THEN** "Thread" and the root message's avatar start 24 pixels inside the panel's divider

#### Scenario: A long bot name

- **WHEN** a bot with a 40-character name has a thread open in a 300-pixel thread panel
- **THEN** the header is one 48-pixel row, "Thread" is whole, the name ends in an ellipsis, and Close is fully visible on the right ruler

#### Scenario: A narrow tab

- **WHEN** a thread is open in a bot tab 390 pixels wide
- **THEN** the thread covers the chat, its header is one row, "Thread" starts 16 pixels in, and Close ends on the ruler 16 pixels from the right

### Requirement: Bot transcripts fill their pane

A bot transcript SHALL span the full width its scroll area offers, inside the page padding, in Chat, in the thread panel, and in a session's view in Sessions, at every window width and zoom level. It SHALL NOT stop at a fixed or zoom-scaled reading width. Images, attachments, and cards inside a message MAY keep their own size limits.

#### Scenario: A wide chat

- **WHEN** a user opens a bot's chat in a window 1600 pixels wide with the context rail hidden
- **THEN** the transcript spans the full width of the message area, with no empty band beside the messages

#### Scenario: Widening the window

- **WHEN** a user widens the window while a bot's chat is open with the context rail hidden
- **THEN** the transcript widens with it and still spans the message area

#### Scenario: Zooming a wide chat

- **WHEN** a user invokes Zoom In on a bot chat in a wide window
- **THEN** the text grows and the transcript still spans the message area, no wider and no narrower

#### Scenario: A session's transcript

- **WHEN** a user opens a session in a bot's Sessions view in a wide window
- **THEN** its transcript spans the width of the card it sits in

### Requirement: Bot settings tab

A bot's settings SHALL open as a Home tab of their own in the Bots section, one per bot per device; opening it again SHALL bring the open one forward. This tab is the bot's Configure view. Its title SHALL be the bot's name followed by "settings", shown with the bot's avatar. It SHALL show the bot's header and Configure's places: Profile, Agent, Environment, Memories, Bookmarks, Triggers, Workflows, and Sessions; Bookmarks only when the bot's server keeps bookmarks (bot-bookmarks), with its count beside it as Memories, Triggers and Sessions show theirs, and Workflows only when it keeps workflows, with how many are unfinished beside it (bot-workflows). From 600px it SHALL open on Profile the first time; it SHALL keep its chosen place as Home tabs keep their state. It SHALL NOT acknowledge the bot's posts.

Every way into a bot's settings SHALL open this tab, at the place it names when it names one: the bot menu's Bot settings, the context rail's shortcuts, including Bookmarks and Workflows, Chat's links to a setting, a trigger or the memory index, Chat's link to sign in, a new bot, and a Needs you entry for one of the bot's sessions. A link in the settings tab to a message or to Chat SHALL bring the bot's tab forward, showing that message.

#### Scenario: Opening Bot settings

- **WHEN** a user chooses Bot settings from a bot tab's menu
- **THEN** a Home tab titled with the bot's name and "settings" opens beside the bot tab, showing Profile, and the bot tab stays open showing its chat

#### Scenario: Opening it again

- **WHEN** a bot's settings tab is open on Triggers behind another tab and the user chooses Bot settings again
- **THEN** that tab comes forward on Triggers and no second settings tab opens

#### Scenario: A rail shortcut names a place

- **WHEN** a user presses Files in a bot tab's context rail
- **THEN** the bot's settings tab comes forward on Environment showing Files

#### Scenario: A session from Needs you

- **WHEN** a user opens a Needs you entry for one of a bot's sessions
- **THEN** the bot's settings tab comes forward on Sessions with that session selected

#### Scenario: Back to the chat

- **WHEN** a user in a bot's settings tab opens a session's message in Chat
- **THEN** the bot's tab comes forward with that message in view

#### Scenario: Bookmarks from the context rail

- **WHEN** a user presses Bookmarks in the Shortcuts of a bot tab's context rail
- **THEN** the bot's settings tab comes forward on Bookmarks, listing that bot's bookmarks

#### Scenario: Opening a bookmark from settings

- **WHEN** a user activates a bookmark in the bot's settings tab
- **THEN** the bot's tab comes forward with that message in view and highlighted

#### Scenario: Workflows from the context rail

- **WHEN** a bot's settings tab is open on Triggers and the user presses Workflows in the Shortcuts of the bot tab's context rail
- **THEN** that settings tab comes forward on Workflows and no second settings tab opens

### Requirement: Bot settings places on a narrow tab

When a bot settings tab is narrower than 600px, it SHALL show one place at a time under a back link that names the bot. The back link SHALL lead to a list of the places as rows, each with its icon and, where it has one, its count. Opening the tab without naming a place SHALL open on that list; opening a named place SHALL open that place. A view opened inside Environment SHALL show a back link to Environment in the same row at every width.

#### Scenario: From Profile to Triggers on a phone

- **WHEN** a user on a narrow bot settings tab showing Profile presses the back link and then Triggers
- **THEN** the list of places is shown, and then Triggers

#### Scenario: Bot settings opens on its places on a phone

- **WHEN** a user on a 390px bot tab chooses Bot settings from the bot menu
- **THEN** the bot settings tab shows the list of places, with no place open

#### Scenario: A new bot on a phone

- **WHEN** a user creates a bot on a 390px tab
- **THEN** Agent is shown under a back link that names the bot

#### Scenario: A named place on a phone

- **WHEN** a user on a 390px bot tab follows a link in Chat to the bot's Triggers, or a Needs you entry opens one of its sessions
- **THEN** that place is shown in the bot settings tab, under a back link that names the bot

#### Scenario: Files inside Environment

- **WHEN** a user opens Files from Environment
- **THEN** the tabs' row shows a link back to Environment and the title Files

### Requirement: Bot tab header

The header of a bot tab and of a bot settings tab SHALL show the bot's avatar with its activity dot, the bot's name on one line, and, after the name, what the bot is doing: its status word, followed by how many of its sessions are active when any are, as "Working · 2 sessions active". A session is active while it is queued, running, or waiting on the user. A bot that is turned off SHALL show Stopped, turned off. The status SHALL be shown at every width; when the header is short of room the status SHALL give way first and then the name SHALL end in an ellipsis, so neither overlaps a control. The status SHALL be announced to assistive technology. The header's actions SHALL be the bot menu's button and, in a bot tab from 600px, the sidebar toggle.

#### Scenario: A working bot

- **WHEN** a bot has one running session and the user opens its tab on a wide page
- **THEN** the header shows its name followed by "Working · 1 session active", and no agent, model or container

#### Scenario: An idle bot

- **WHEN** a bot has no active session
- **THEN** the header shows its name followed by "Idle"

#### Scenario: Status on a phone

- **WHEN** a working bot's tab is 390px wide
- **THEN** the header shows the status after the name, and the bot menu's button is fully visible

#### Scenario: A turned-off bot

- **WHEN** a bot is disabled
- **THEN** the header shows Stopped, turned off after its name

#### Scenario: Long bot name

- **WHEN** a bot's name is longer than its header has room for
- **THEN** the status gives way, the name ends in an ellipsis, and neither overlaps any control

### Requirement: Bot menu

A bot's header SHALL end with one settings button, a bare cog icon named "Bot menu" to assistive technology and in its tooltip, at every width. It SHALL open a menu joined to the button, as a sheet on a phone. In a bot tab the menu SHALL offer, in order: Bot settings; Clear all unreads; Stop all sessions; Disable bot, or Enable bot while the bot is turned off, after a line and only when the server can change a bot's availability; and Clear chat…, last, after a line, only while the chat has messages. In a bot settings tab it SHALL offer Chat in place of Bot settings, then Stop all sessions and Disable bot or Enable bot as above. Clear all unreads SHALL be unavailable, saying "Nothing is unread", when nothing is unread; Stop all sessions SHALL be unavailable, saying "No session is running", when no session is active. Stop all sessions SHALL stop every active session of the bot without asking first, as each session's Stop does. Clear chat… SHALL ask for confirmation as Clear chat does. The menu SHALL be operable from the keyboard, SHALL close when an item is chosen, on Escape, or on a press outside it, and SHALL return focus to its button when closed with Escape.

#### Scenario: The bot tab's menu

- **WHEN** a user opens the bot menu in a bot tab whose chat has messages, on a server that can change availability
- **THEN** it offers Bot settings, Clear all unreads, Stop all sessions, Disable bot, and Clear chat… last after a line

#### Scenario: The settings tab's menu

- **WHEN** a user opens the bot menu in a bot's settings tab
- **THEN** it offers Chat, Stop all sessions, and Disable bot, and choosing Chat brings the bot's tab forward

#### Scenario: Stopping every session

- **WHEN** a bot has two active sessions and the user chooses Stop all sessions
- **THEN** both sessions stop and the header no longer counts any active

#### Scenario: Nothing to stop

- **WHEN** a user opens the bot menu while no session is active
- **THEN** Stop all sessions is unavailable and says "No session is running"

#### Scenario: Nothing unread

- **WHEN** a user opens the bot menu in a chat with no unread divider and no thread marked new
- **THEN** Clear all unreads is unavailable and says "Nothing is unread"

#### Scenario: Clearing the chat asks first

- **WHEN** a user chooses Clear chat… from the bot menu
- **THEN** a confirmation asks before the message log is cleared

#### Scenario: Disabling from the menu

- **WHEN** a user chooses Disable bot from the bot menu
- **THEN** the bot is turned off, the header shows Stopped, turned off, and the menu offers Enable bot

#### Scenario: Server without bot availability

- **WHEN** a user opens the bot menu on a server that cannot change a bot's availability
- **THEN** the menu offers neither Disable bot nor Enable bot

### Requirement: Bot chat composers fold until focused

The message box in a bot's chat and the reply box in a thread panel SHALL each be folded while it holds no text, no files and no notice, and nothing in it has focus. Messages it has sent that are still sending SHALL NOT keep it open. A folded box SHALL be one line tall, show its placeholder, and show none of its controls, and nothing in it but the text box SHALL be reachable with Tab. Focusing the text box SHALL open it: it SHALL grow to its usual size and show its controls in a short animation, or at once when the user prefers reduced motion. An open box SHALL fold again when focus leaves it while it is still empty; the window itself losing focus SHALL NOT fold it. Its controls SHALL be Attach, drawn as a bare paperclip icon named "Attach files", and Send, or Reply in a thread. Dropping or pasting files SHALL work on a folded box, and opens it.

#### Scenario: A folded message box

- **WHEN** a user opens a bot's chat with no unsent text and nothing focused in its composer
- **THEN** the message box is one line tall and neither Attach nor Send is shown

#### Scenario: Focusing opens it

- **WHEN** the user clicks into the folded message box
- **THEN** it grows to at least three lines and shows Attach as a paperclip icon and Send

#### Scenario: Leaving an empty box folds it

- **WHEN** the user focuses the message box and then clicks elsewhere in the chat without typing
- **THEN** the message box folds back to one line

#### Scenario: A draft keeps it open

- **WHEN** the user types into the message box and then clicks elsewhere
- **THEN** the message box stays open, showing the draft and its controls

#### Scenario: A restored draft is open

- **WHEN** a user leaves a draft in the message box, opens another Home tab, and returns
- **THEN** the message box is open, showing the draft and its controls

#### Scenario: Dropping a file on a folded box

- **WHEN** a user drops an image onto the folded message box
- **THEN** the box opens with the image waiting to be sent

#### Scenario: A thread's reply box

- **WHEN** a user opens a thread and has not focused its reply box
- **THEN** the reply box is one line tall with no Attach or Reply shown, and focusing it opens it

#### Scenario: Reduced motion

- **WHEN** a user who prefers reduced motion focuses a folded message box
- **THEN** it opens at once, with no animation

#### Scenario: A sent message does not keep it open

- **WHEN** the user sends a message, the server is slow to answer, and the user clicks elsewhere in the chat
- **THEN** the message box folds while the message shows as sending

### Requirement: Clearing all unreads

Clear all unreads, from the bot menu, SHALL move this device's read position for the bot to the latest message this view has observed, so no unread divider, no new reply bar and no unread thread pin is shown. It SHALL also acknowledge the bot's posts through that message for every client, so the bot's notification clears wherever no later post remains. It SHALL NOT change the message log.

#### Scenario: Clearing unreads

- **WHEN** a chat shows an unread divider and two threads marked new, and the user chooses Clear all unreads
- **THEN** the divider and the new marks go, no unread thread pin is left at either edge, and the bot's notification clears on every device

### Requirement: A bot's settings save as they change

Every setting on a bot's Profile and Agent tabs SHALL save as it changes. A switch or choice SHALL save as soon as it is changed. Name, Character and Description SHALL save when their field is left, or a second after the last key. Instructions, a prompt, SHALL save when its field is left. Leaving Profile SHALL save any text still waiting to be saved. Profile SHALL say that its settings apply to sessions that start after they are saved.

#### Scenario: Switching a behaviour

- **WHEN** a user switches Remember rules off on Profile
- **THEN** Remember rules is saved off at once, without a separate Save

#### Scenario: Editing the name

- **WHEN** a user types a new name on Profile and leaves the field, or stops typing for a second
- **THEN** the new name is saved without a separate Save

#### Scenario: Editing instructions

- **WHEN** a user types in Instructions on Profile
- **THEN** nothing is saved until the field is left, and then the instructions are saved

#### Scenario: Leaving Profile straight after typing

- **WHEN** a user types a description and opens another Configure tab within a second
- **THEN** the description is saved

### Requirement: Each bot setting saves on its own

Each save of a bot setting SHALL send only that setting, with the bot's saved name and agent, which identify it, so a save on one tab never undoes a save on the other. A bot's saves SHALL reach the server one at a time.

#### Scenario: Switching a behaviour sends only that behaviour

- **WHEN** a user switches Remember rules off on Profile
- **THEN** the save sends Remember rules, the bot's saved name and agent, and no other setting

### Requirement: A bot setting that fails to save keeps the user's work

When a save of a bot setting fails, a switch or choice SHALL show its saved value again, with a message at that setting that starts with its saved value and says why it did not change, until a later save of that setting works. Typed text SHALL stay in its field, marked not saved with the reason, and with Try again.

#### Scenario: A profile switch is refused

- **WHEN** the server refuses switching Investigate failures off on Profile
- **THEN** the switch shows on again, with a message at it that says it is still on and why

#### Scenario: A profile choice is refused

- **WHEN** the server refuses a new avatar colour on Profile
- **THEN** the colour shows its saved value again, with a message at it that names that colour and says why

#### Scenario: Typed text is refused

- **WHEN** the server refuses a new description typed on Profile
- **THEN** the typed description stays in its field, marked not saved with the reason, and Try again saves it

#### Scenario: A name another bot has

- **WHEN** a user types the name of another bot on Profile
- **THEN** the name stays in its field, marked not saved with the server's reason, and nothing else on Profile changes

### Requirement: A wrong bot setting saves nothing

A wrong value SHALL save nothing and SHALL say why at its field. Wrong values are an empty name, a name over 40 characters, a character avatar of more than one character or emoji, a description over 200 characters, and instructions over 32 KiB.

#### Scenario: An empty name

- **WHEN** a user clears the bot's name on Profile
- **THEN** nothing is saved, and the Name field says the bot needs a name

#### Scenario: A description that is too long

- **WHEN** a user's description is over 200 characters
- **THEN** nothing is saved, and the Description field says how long a description can be

### Requirement: Disabled bots have greyscale avatars

While a bot is disabled, every surface showing its avatar with its activity dot SHALL draw the avatar in greyscale, whatever the bot's activity or machine state: a Critter or picture desaturated, a Character tile in the grey of its colour's luminance. While the bot is enabled, the avatar SHALL be in colour whatever its activity, including while its machine is stopped. A bot profile that does not say whether the bot is enabled SHALL read as enabled. The activity dot SHALL keep its colour. Avatars without an activity dot SHALL be in colour, even for a disabled bot. Where such an avatar's status is also given in words, as in Home's sidebar roster tooltip and the Home Bots widget, a disabled bot's status SHALL read "Stopped, turned off".

#### Scenario: Idle bot in the sidebar roster

- **WHEN** an enabled bot with a Critter avatar has no live, queued, or waiting session and its environment is running
- **THEN** its avatar in Home's sidebar roster is in colour and its activity dot is green

#### Scenario: Enabled bot starts working

- **WHEN** an enabled bot with a Critter avatar starts a session
- **THEN** its avatar stays in colour and its activity dot turns amber

#### Scenario: Enabled bot with its machine off

- **WHEN** an enabled bot with a Character avatar on colour `#7cc4f5` has a stopped environment and no sessions
- **THEN** its tile stays `#7cc4f5` and its activity dot is grey

#### Scenario: Disabled bot

- **WHEN** a bot with a Character avatar on colour `#7cc4f5` is disabled while its environment is still running
- **THEN** its tile is a neutral grey and its activity dot keeps the colour of its activity

#### Scenario: Disabled bot finishing a session

- **WHEN** a disabled bot with a Critter avatar still has a running session
- **THEN** its avatar is greyscale and its activity dot is amber

#### Scenario: Picture avatars

- **WHEN** a bot with a picture avatar has a stopped environment
- **THEN** the picture is in colour while the bot is enabled and desaturated while it is disabled

#### Scenario: Disabled bot's status in words

- **WHEN** a disabled bot whose environment is running is shown in Home's sidebar roster and Home's Bots widget
- **THEN** the roster's tooltip and the widget's detail say "Stopped, turned off", not "Idle"

#### Scenario: Disabled bot in a chat message

- **WHEN** a disabled bot's avatar is shown beside one of its chat messages, without an activity dot
- **THEN** the avatar is in colour

### Requirement: Critter avatars animate activity

While the device's **Animate bot avatars** setting is on, a Critter avatar shown with its activity dot SHALL animate as Chara's `sleeping` state while the bot is disabled or its machine is stopped, and otherwise as `working` while the bot is working, `thinking` while queued, and `idle` while idle or needing you. While the setting is off, or the system asks to reduce motion, it SHALL be still. Avatars without an activity dot SHALL be still. **Animate bot avatars** SHALL be an Accessibility setting, on by default, chosen per device.

#### Scenario: Working bot animates

- **WHEN** an enabled bot with a Critter avatar is working
- **THEN** its avatar in Home's sidebar roster animates as Chara's `working` state, in colour

#### Scenario: Enabled bot with its machine off sleeps in colour

- **WHEN** an enabled bot with a Critter avatar has a stopped environment and no sessions
- **THEN** its avatar is in Chara's `sleeping` state, in colour

#### Scenario: Idle bot with its machine on

- **WHEN** an enabled bot with a Critter avatar has a running environment and no sessions
- **THEN** its avatar is in Chara's `idle` state, in colour

#### Scenario: Disabled bot sleeps in grey

- **WHEN** a bot with a Critter avatar is disabled, whatever its activity
- **THEN** its avatar is in Chara's `sleeping` state, in greyscale

#### Scenario: Animation turned off

- **WHEN** the user turns Accessibility › Animate bot avatars off on this device
- **THEN** every Critter avatar is still, and a disabled bot's avatar is still greyscale

### Requirement: Bot order

A server SHALL keep an order for its bots and SHALL list them in that order. A
new bot SHALL be placed last. Every other change to a bot, including editing
it, enabling or disabling it, and changing its triggers, environment, memories
or sign-in, SHALL keep its place. Deleting a bot SHALL remove it from the order
and keep the others in their order.

#### Scenario: A new bot is placed last

- **WHEN** a server lists bots Ada, Bea and Cal in that order and the user creates Dot
- **THEN** the server lists Ada, Bea, Cal and Dot

#### Scenario: Editing a bot keeps its place

- **WHEN** a server lists Ada, Bea and Cal and the user renames Ada to Zed
- **THEN** the server lists Zed, Bea and Cal

#### Scenario: Disabling a bot keeps its place

- **WHEN** a server lists Ada, Bea and Cal and the user disables Ada
- **THEN** the server lists Ada, Bea and Cal

#### Scenario: Deleting a bot keeps the others in order

- **WHEN** a server lists Ada, Bea and Cal and the user deletes Bea
- **THEN** the server lists Ada and Cal

### Requirement: Reordering bots

A client with authority to change a server's bots SHALL be able to reorder them
by sending the complete list of that server's bot ids in the new order. The
server SHALL store that order durably, so it survives a restart, and SHALL tell
every client that may watch the server's bots that the order changed. A list in
the current order SHALL be accepted and change nothing. A server that offers
reordering SHALL advertise the `bots.order.v1` capability.

#### Scenario: Reordering is saved

- **WHEN** a server lists Ada, Bea and Cal and the user reorders them to Cal, Ada and Bea
- **THEN** the server lists Cal, Ada and Bea, and still does after it restarts

#### Scenario: Every client sees the new order

- **WHEN** two clients show a server's bots and one reorders them
- **THEN** the other client shows the new order without reloading

#### Scenario: A reorder in the current order changes nothing

- **WHEN** a client sends the bots in the order the server already lists them
- **THEN** the server accepts it and announces no change

### Requirement: Refused reorders

The server SHALL refuse a reorder that is not a list of bot ids as invalid, and
with a conflict one that names an unknown bot, names a bot twice, or leaves out
a bot. A client without authority to change the server's bots SHALL be refused
and SHALL NOT learn of reorders. A refused reorder SHALL leave the order
unchanged.

#### Scenario: A reorder that does not match the server's bots is refused

- **WHEN** a client sends a reorder that leaves out a bot created since it last read the list, or names a bot twice
- **THEN** the server refuses it with a conflict and its order is unchanged

#### Scenario: A client bound to a project cannot reorder bots

- **WHEN** a client whose authorization is bound to a project sends a reorder
- **THEN** the server refuses it and the order is unchanged

### Requirement: Bot lists follow the server's order

Home's sidebar, the Bots section and the Bots page on a phone SHALL show each
server's bots in that server's order. When bots from several servers are listed
together, each server's bots SHALL stay together. A filter or search SHALL hide
bots without changing the order of the rest. For a server that does not offer
reordering, these lists SHALL show its bots by name.

#### Scenario: The Bots section follows the order

- **WHEN** a server lists Cal, Ada and Bea and the user opens the Bots section
- **THEN** the cards show Cal, Ada and Bea in that order

#### Scenario: A filter keeps the order

- **WHEN** a server lists Cal, Ada and Bea, Ada is stopped, and the user filters the Bots section to working bots
- **THEN** the cards show Cal and Bea in that order

#### Scenario: Bots from two servers stay together

- **WHEN** two servers are attached, the first lists Cal and Ada and the second lists Bea
- **THEN** the sidebar lists Cal and Ada together in that order, and Bea with the second server's bots

### Requirement: Ranked bot lists break ties by the server's order

A list that ranks bots, such as the Home overview's Bots widget by activity or
the mention picker by how well a name matches, SHALL order bots of equal rank
by the server's order.

#### Scenario: Equal activity keeps the order on the Home overview

- **WHEN** a server lists Cal, Ada and Bea and all three are idle
- **THEN** the Home overview's Bots widget shows Cal, Ada and Bea in that order

### Requirement: Sessions list keeps up with streaming sessions

While a bot's sessions stream updates, the Sessions tab SHALL stay smooth to scroll, on a phone as on a desktop. It SHALL re-read its list at most about once a second for those updates, and SHALL show the latest state within about a second of the last one. Opening a specific session, or changing a filter, the settled search text, the trigger filter or the bot, SHALL re-read the list at once, and an answer to an earlier read SHALL NOT replace a later one. Unchanged rows SHALL NOT be redrawn.

#### Scenario: A streaming session does not re-read the list on each update

- **WHEN** a running session's transcript grows eight times a second for three seconds while the Sessions tab is open
- **THEN** the tab re-reads its list no more than about once a second, not once per update

#### Scenario: Scrolling while a session streams

- **WHEN** the user scrolls a list of two hundred sessions on a phone while one session streams
- **THEN** each update redraws only the rows whose title, status, origin, duration, age or selection changed, and the rest of the list is not redrawn

#### Scenario: The latest state still shows

- **WHEN** a streaming session completes in the middle of a burst of updates
- **THEN** its row shows it completed within about a second, in its place among the ended sessions

#### Scenario: A slow read is not overlapped

- **WHEN** a list read takes three seconds to answer while a session streams
- **THEN** no other live read starts in that time, and once it answers the list is read once more and shows the latest state

#### Scenario: Filters answer at once

- **WHEN** the user changes the outcome filter while a session streams
- **THEN** the list is re-read at once for the new filter, and a slower answer for the old filter, or its error, does not replace it

#### Scenario: The session being read stays live

- **WHEN** the user reads a running session while its transcript streams
- **THEN** its detail follows the bot's latest state of that session, not only the list's once-a-second read

### Requirement: Creating a memory never replaces another

Creating a memory SHALL NOT change any file already in the bot's `memories` directory, including the index and a memory still held by an Undo toast. A taken name SHALL be refused with a `conflict` error naming the file, changing nothing. The server's check SHALL be an exclusive create, so a file written after the tab loaded its list is not replaced. A create SHALL accept any text up to 1 MiB. Saving an existing memory SHALL write it in place.

#### Scenario: Title matches an existing memory

- **WHEN** a bot has `deploy-notes.md` and the user creates a new memory titled Deploy notes
- **THEN** the Title field says `deploy-notes.md` already exists and was not changed, focus is in the Title field, the draft keeps its text, and `deploy-notes.md` holds its earlier text

#### Scenario: Another title after a refusal

- **WHEN** the create is refused and the user changes the title to Deploy checklist and creates it again
- **THEN** `deploy-checklist.md` is created and listed, and `deploy-notes.md` is unchanged

#### Scenario: Different title, same file name

- **WHEN** a bot has `deploy-notes.md` and the user creates a memory titled Deploy  Notes!
- **THEN** the create is refused and `deploy-notes.md` is unchanged

#### Scenario: File appears after the list loaded

- **WHEN** the bot's agent writes `deploy-notes.md` after the tab loaded its list, and the user then creates a memory titled Deploy notes
- **THEN** the server refuses the create with a `conflict` error, the Title field says so, and the agent's file is unchanged

#### Scenario: Index exists

- **WHEN** a create names `MEMORY.md` and the index exists
- **THEN** the server refuses it and the index is unchanged

#### Scenario: Text without a final line break

- **WHEN** a user creates a memory whose text does not end with a line break and is larger than 64 KiB
- **THEN** the memory is created with exactly that text

#### Scenario: Saving an existing memory

- **WHEN** a user edits `deploy-notes.md` and saves it
- **THEN** the file holds the edited text

### Requirement: A taken memory name is reported on the Title field

When Create memory finds the new memory's file name taken, the Memories tab SHALL say so on the Title field, naming the file and that it was not changed, move focus to the Title field, and keep the draft's title and text. The message SHALL clear when the title changes.

#### Scenario: Refusal keeps the draft

- **WHEN** a user's create of Deploy notes is refused because `deploy-notes.md` exists
- **THEN** the Title field says `deploy-notes.md` already exists and was not changed, focus is in the Title field, and the title and text are still there

#### Scenario: Editing the title clears the message

- **WHEN** the Title field reports a taken name and the user types another title
- **THEN** the message is gone

### Requirement: A press beside an open bot chat composer clicks what it started on

When a pointer press outside an open, empty bot chat message box or thread reply box takes focus from it, the box SHALL keep its size until that press ends, by release, by cancellation, or by the window losing focus, and SHALL then fold. Nothing above the box SHALL move under the pointer while the press is held, so the press clicks the control it started on. Focus leaving the box by keyboard SHALL fold it at once.

#### Scenario: A held press on a reply bar opens the thread

- **WHEN** the message box is open and empty, and the user presses a thread's reply bar above it and holds the press for a moment before releasing
- **THEN** nothing in the transcript moves while the press is held, the thread opens, and the message box then folds

#### Scenario: A thread's reply box holds still under a press

- **WHEN** a thread's reply box is open and empty, and the user presses and holds on a reply just above it
- **THEN** the reply does not move while the press is held, and the reply box folds once it is released

#### Scenario: A cancelled press still folds the box

- **WHEN** the message box is open and empty, the user presses elsewhere in the chat, and the press is cancelled instead of released
- **THEN** the message box folds once the press is cancelled

#### Scenario: Keyboard focus leaving folds at once

- **WHEN** the message box is open and empty and the user moves focus out of it with Tab
- **THEN** the message box folds without waiting for any pointer

### Requirement: A reconnect keeps bot tabs as they were
When a server's connection is replaced or drops while the server stays attached, its bots and what was read about them SHALL stay on show until the new connection answers, then be replaced by its answers. A bot tab SHALL NOT fall back to "Loading bot" meanwhile, so its chat draft, unsaved memory edits and open trigger editor are kept. A bot SHALL be treated as deleted only when a list read on the new connection omits it.

#### Scenario: A chat draft through a link blip
- **WHEN** a person has a draft in a bot's message box and the server's connection is replaced
- **THEN** the bot tab stays on show with the draft while the new connection reads the bot list, and after

#### Scenario: The link drops and comes back
- **WHEN** the server stays attached but has no connection for a moment
- **THEN** the bot stays listed and its tab stays on show

#### Scenario: Chat keeps its messages and thread
- **WHEN** a bot's chat shows its messages with a thread open, and the connection is replaced
- **THEN** the messages and the open thread stay on show while the chat re-reads over the new connection

#### Scenario: An unsent message survives
- **WHEN** a message in the outbox has not been stored by the server, or failed, and the connection is replaced
- **THEN** it stays in the chat, and is sent or retried over the new connection

#### Scenario: A new memory keeps its text
- **WHEN** a person is writing a new memory and the connection is replaced
- **THEN** the memory's title and text stay as typed

#### Scenario: A bot deleted while disconnected
- **WHEN** a bot was deleted on another client while this device was reconnecting
- **THEN** its tab closes once the new connection's bot list no longer names it

### Requirement: Bot Chat recovers from failed message event reads

When Chat has loaded its history, a failed read prompted by a message event SHALL keep the affected message as last read unless the server confirms it is gone. Chat SHALL retry unfinished events on the next message refresh or reconnect. Chat SHALL offer Reload messages while waiting for the failed update to recover. A response from a replaced connection SHALL leave the active connection's chat history and progress intact.

#### Scenario: A dropped edit read is replayed

- **WHEN** a bot edits a displayed message and the connection fails while Chat reads the edit
- **THEN** the displayed text stays in Chat, and the edit appears after reconnecting

#### Scenario: A dropped read of a new post is replayed

- **WHEN** a bot posts a message and the connection fails while Chat first reads it
- **THEN** the message appears after reconnecting

#### Scenario: A failed read of a thread summary is replayed

- **WHEN** a thread change prompts Chat to refresh the displayed root and that read fails
- **THEN** the root stays visible, and when Chat next reads its events successfully, the thread summary updates and the message read alert clears

#### Scenario: Chat reloads after a failed read

- **WHEN** Chat reports a failed message read and the user chooses Reload messages
- **THEN** Chat reads the current messages and clears the alert when the read succeeds

#### Scenario: Chat confirms a message is gone

- **WHEN** an event prompts Chat to read a message and the server confirms it cannot find that message
- **THEN** Chat removes the message if it was visible and continues reading subsequent events

#### Scenario: A read from the old connection finishes late

- **WHEN** an outstanding read from a replaced connection finishes after Chat has caught up on the new connection
- **THEN** Chat keeps the newer message and continues from the new connection's progress

### Requirement: One memory never hides the others

Listing a bot's memories SHALL read only the head of each ordinary memory for its title, and when the user searches, at most its first 1 MiB to match the search. A memory of any size SHALL be listed, titled from that head. A memory that cannot be read SHALL be listed under its file name, matched against that name alone, and the failure logged. An index that cannot be read SHALL be left out of the listing and the failure logged. No one memory SHALL stop the Memories tab listing the others.

#### Scenario: A memory over 1 MiB in the Memories tab

- **WHEN** a bot's agent writes a 1.2 MiB `memories/log.md` headed `# Build log` beside other memories and the user opens the Memories tab
- **THEN** the tab lists Build log and every other memory

#### Scenario: Searching beside a memory over 1 MiB

- **WHEN** a bot holds a 1.2 MiB memory and the user searches for text that appears in its first 1 MiB, and then for text in another memory
- **THEN** the first search lists the large memory and the second lists the other memory

#### Scenario: A memory that cannot be read

- **WHEN** one memory file cannot be read and the user opens the Memories tab
- **THEN** that memory is listed under its file name, the other memories are listed under their titles, and the failure is logged

#### Scenario: An index that cannot be read

- **WHEN** the bot's `MEMORY.md` cannot be read and the user opens the Memories tab
- **THEN** the ordinary memories are listed and the failure is logged

### Requirement: One memory never stops an execution

Building a session's context block SHALL read only the bot's pinned memories, each no further than the pinned-memory budget left for it, and SHALL NOT read any other memory. A pinned memory larger than 1 MiB SHALL reach the context block cut to the budget. A pinned memory that no longer exists SHALL be left out. A pinned memory that cannot be read SHALL be left out and the failure logged. In each case the execution SHALL still start.

#### Scenario: An unpinned memory over 1 MiB and a pinned memory

- **WHEN** a bot with a pinned memory also holds an unpinned 1.2 MiB memory and the user sends it a chat message
- **THEN** the execution starts, its context block holds the pinned memory, and the unpinned memory is not read

#### Scenario: A pinned memory over 1 MiB

- **WHEN** a bot's pinned memory has grown past 1 MiB and an execution starts
- **THEN** the context block holds that memory's beginning, cut so the pinned memories stay within 16 KiB, and the execution starts

#### Scenario: A pinned memory that is gone

- **WHEN** a bot's pinned memory file has been deleted from its memories directory and an execution starts
- **THEN** the context block holds the other pinned memories and the execution starts

#### Scenario: A pinned memory that cannot be read

- **WHEN** one of a bot's pinned memories cannot be read and an execution starts
- **THEN** the context block holds the other pinned memories, the failure is logged, and the execution starts

### Requirement: Memories keeps up with streaming sessions

The Memories tab SHALL load and stay current while any bot on the server streams, this bot included. Changes on the server SHALL re-read the memories at most about once a second, showing the latest state within about a second of the last change, and SHALL NOT start a read while one has been out for less than ten seconds. A search, a pin, a create, save or delete, or a different bot SHALL read at once. An answer or error to an earlier read SHALL NOT replace a later one.

#### Scenario: Memories loads while a bot streams

- **WHEN** the user opens the Memories tab while a bot's transcript grows twenty-five times a second
- **THEN** the memories are listed within about a second, not only once the stream ends

#### Scenario: A stream does not re-read on each update

- **WHEN** the Memories tab is open for two seconds while a bot streams
- **THEN** the tab reads the memories no more than about once a second

#### Scenario: The latest state still shows

- **WHEN** the bot writes a memory in the middle of a burst of updates
- **THEN** the Memories tab lists it within about a second of the burst's last update

#### Scenario: A slow read is not overlapped

- **WHEN** a memories read takes three seconds to answer while a bot streams
- **THEN** no other read for server changes starts in that time, and once it answers the memories are read once more

#### Scenario: A read that never answers

- **WHEN** a read for server changes has not answered after ten seconds while a bot streams
- **THEN** the next update starts a fresh read, and the first read's answer, if it ever comes, is not shown

#### Scenario: A search answers at once

- **WHEN** the user types a search while a bot streams
- **THEN** the memories are read for the new search as soon as typing settles, and an answer or error for the old search does not replace it

#### Scenario: A new memory shows at once

- **WHEN** the user creates a memory while a bot streams
- **THEN** the list is read as soon as the memory is written, and the new memory stays open

### Requirement: Sessions and Memories show one level at a time on a narrow page

When a bot tab's page is under 600 pixels wide, Sessions and Memories SHALL show
their list alone until a session or memory is opened, then that item alone. The
bot's header SHALL then show a back link naming the place beside the item's
title, and the item's actions SHALL stay available. From 600 pixels the list and
the item SHALL sit side by side, with the first item open.

#### Scenario: Opening a session on a phone

- **WHEN** a bot tab's page is 390 pixels wide and the user presses a session in
  Sessions
- **THEN** the session is shown without the list, and the header reads
  "Sessions" as a back link beside the session's title

#### Scenario: Going back to the list

- **WHEN** a session is open on a 390-pixel page and the user presses the
  "Sessions" back link
- **THEN** the list is shown, with its search and filters as they were left

#### Scenario: Nothing opened yet

- **WHEN** the user opens Memories on a 390-pixel page
- **THEN** the list of memories fills the page and no memory is shown

#### Scenario: Widening the page

- **WHEN** a memory is open on a 390-pixel page and the page widens to 800
  pixels
- **THEN** the list and that memory are side by side

### Requirement: The bot Files list folds on a narrow pane

When the Files list is under 560 pixels wide, each entry SHALL be drawn as its
name over one line of its size and when it changed, with its actions at the end
of the row, and no column headings SHALL be shown. From 560 pixels the entries
SHALL be drawn in columns under headings. The list SHALL NOT scroll sideways at
either width.

#### Scenario: Files on a phone

- **WHEN** a bot's Files is shown in a list 358 pixels wide
- **THEN** a file shows its name on one line, its size and age on the next, and
  its More button at the end of the row, with no sideways scroll

#### Scenario: Files in a wide pane

- **WHEN** a bot's Files list is 700 pixels wide
- **THEN** Name, Size and Changed are columns under their headings

### Requirement: Unread thread pins

Each loaded top-level thread marked new on this device SHALL show its reply bar as a one-line pin under its root, in root order. A pin whose root is in view SHALL sit under it. A pin whose root is above the view SHALL stay flush at the message area's top edge, below earlier roots' pins; one whose root is below SHALL stay at the bottom edge above the composer, above later roots' pins. With no thread marked new, no pin SHALL be drawn.

#### Scenario: Pins above and below

- **WHEN** threads under messages A, B and C are marked new, and the user has scrolled so A is above the view, B is in view and C is below it
- **THEN** A's pin is at the top of the message area, B's reply bar is under B marked new, and C's pin is at the bottom above the composer

#### Scenario: Scrolling to a pinned message

- **WHEN** A's pin is at the top of the message area and the user scrolls up until A is in view
- **THEN** A's pin shows as A's reply bar, marked new, under A

#### Scenario: Top pins stack in order

- **WHEN** threads under A and B are marked new and both messages are above the view, A before B
- **THEN** A's pin is at the top edge and B's pin is directly beneath it

#### Scenario: Bottom pins stack in order

- **WHEN** threads under A and B are marked new and both messages are below the view, A before B
- **THEN** B's pin is at the bottom edge above the composer and A's pin is directly above it

#### Scenario: No new threads

- **WHEN** no thread in Chat has a reply this device has not read
- **THEN** no pin is shown at either edge

#### Scenario: A reply read as it arrives

- **WHEN** the user is reading at the bottom of Chat and the bot replies in a thread
- **THEN** that thread is not marked new and no pin is shown for it

### Requirement: A stuck pin says which message

A pin stuck at either edge SHALL span the message area and show, on one line: its root's author, its root's time, the start of its root's text on one line with an ellipsis where it is cut, the reply count marked new, and an arrow toward the root, pointing up at the top edge and down at the bottom edge. A root with no text SHALL show what it carries instead, such as "Image" or "2 files". A stuck pin SHALL have an opaque ground, so messages scrolling beneath it never show through.

#### Scenario: A stuck pin at the top

- **WHEN** a thread marked new hangs off the user's message "Your nightly docs update trigger left the PR in a bad state", sent at 09:57, and its pin is stuck at the top
- **THEN** the pin shows "You", "09:57", the message's text cut to one line, the reply count with "new", and an arrow pointing up

#### Scenario: A stuck pin at the bottom

- **WHEN** a thread marked new hangs off a bot message below the view
- **THEN** its pin at the bottom shows the bot's name and an arrow pointing down

#### Scenario: A root of only an image

- **WHEN** the root of a thread marked new is an image with no text and its pin is stuck
- **THEN** the pin's text reads "Image"

### Requirement: Pressing an unread thread pin

Pressing a pin, stuck or not, SHALL open its thread as activating its reply bar does, leaving the thread composer unfocused. Pressing a stuck pin SHALL also bring its root into view clear of the pins still stuck at either edge. Opening a thread by any means SHALL stop it being marked new on this device, so its pin becomes a plain reply bar.

#### Scenario: Pressing a top pin

- **WHEN** the user presses a pin stuck at the top for message A
- **THEN** A scrolls into view below any other stuck pins, A's thread opens beside the chat, and A's reply bar is no longer marked new

#### Scenario: Pressing a bottom pin

- **WHEN** the user presses a pin stuck at the bottom for message C while another pin is stuck below it
- **THEN** C and its reply bar scroll into view above the remaining bottom pins, and C's thread opens

#### Scenario: Opening the thread another way

- **WHEN** A's pin is stuck at the top and the user opens A's thread from A's message menu
- **THEN** A's pin is no longer drawn at the top

### Requirement: Unread thread count is announced

Whenever the number of threads marked new in Chat changes, the chat SHALL politely announce it to assistive technology: "1 thread with new replies" or "N threads with new replies". When none is left, it SHALL announce nothing further.

#### Scenario: Two threads, then one

- **WHEN** Chat opens with two threads marked new and the user then opens one
- **THEN** assistive technology is told "2 threads with new replies", then "1 thread with new replies"

### Requirement: Your messages hang as a tinted row

In Chat and in the thread panel, each of the user's messages SHALL have a tinted background running the full width of the transcript. A bot's message, from this bot or another, SHALL have none. Every message SHALL start on the same line whoever wrote it. The user's avatar SHALL have the size and shape of a bot's picture avatar and show a person mark. Each message SHALL show its own avatar, author name and time, never grouped under a previous message's header.

#### Scenario: Both voices on one ruler

- **WHEN** a chat holds a message from the user followed by one from the bot
- **THEN** the user's message has a full-width tint and a person avatar, the bot's has no tint, and both texts start the same distance from the left edge

#### Scenario: Two messages in a row from one author

- **WHEN** the bot posts two top-level messages in a row
- **THEN** each shows the bot's avatar, its name and its own time

#### Scenario: Another bot posts

- **WHEN** another bot posts in this bot's chat
- **THEN** its message shows that bot's own avatar and name and has no tint

### Requirement: A message's avatar sits on its header line

Each message's avatar in Chat and the thread panel SHALL be centred on its header line, whose name and time share one baseline. With a mouse the line SHALL be as tall as the avatar; on touch, where More sits on it, a touch target tall.

#### Scenario: With a mouse

- **WHEN** a message is shown with a mouse
- **THEN** its avatar's centre is level with its name's

#### Scenario: On a phone

- **WHEN** a message is shown on a phone, with More at the end of its header line
- **THEN** its avatar's centre is still level with its name's, not with the top of the row

### Requirement: Message hover toolbar

A message in Chat or the thread panel SHALL show a toolbar while the pointer is over it, while keyboard focus is within it, or while its menu is open. The toolbar SHALL sit on the message's top edge, toward its end, as a tab in the message's opaque hover fill, joined to it with no gap or line, never covering the message's own text. Where the area above the message is not in view, the toolbar SHALL sit just inside the message's top edge, at the end of its header line.

#### Scenario: Hovering a message

- **WHEN** the user points at a top-level bot message in Chat
- **THEN** a tab with Reply and More shows on its top edge in its hover fill, and its text is not covered

#### Scenario: Keyboard focus shows the toolbar

- **WHEN** the user moves keyboard focus into a message
- **THEN** its toolbar shows and the message shows the accent ring

#### Scenario: The first message under the header

- **WHEN** the user points at a message whose top edge is at the top of the message area
- **THEN** its toolbar shows inside the message at the end of its header line, not cut off

### Requirement: The toolbar on touch

On a device without hover, every message in Chat and the thread panel SHALL always show its **More** button at the end of its header line, its menu holding every action the toolbar offers, so no action waits on hover (rule 24).

#### Scenario: Touch

- **WHEN** the chat is shown on a phone
- **THEN** every message shows More at the end of its header line without being pressed first

### Requirement: The toolbar's actions

A top-level message in Chat SHALL offer **Reply** (named "Reply in thread" to assistive technology) and **More**; the thread's root and replies SHALL offer **Quote** and **More**. Quote SHALL be omitted for a message without text, and SHALL quote a selection lying wholly inside the message, as the menu's Quote does. More SHALL open the message's right-click menu, joined to More as one shape (rule 27), or as a sheet on a narrow window.

#### Scenario: More opens the message menu

- **WHEN** the user presses More on their own top-level message
- **THEN** a menu with Quote, Reply in thread, Edit message and Delete message opens joined to More, and the message keeps its hover fill and toolbar while it is open

#### Scenario: A reply's toolbar

- **WHEN** the user points at a reply in the thread panel
- **THEN** its toolbar shows Quote and More, and no Reply

#### Scenario: Quote from the toolbar

- **WHEN** the user selects a phrase inside a reply and presses its Quote
- **THEN** the phrase is quoted into the thread composer's draft

#### Scenario: A message with no text

- **WHEN** the user points at a message that is only an attachment
- **THEN** its toolbar offers no Quote

### Requirement: Message fill, selection and focus ring

A message whose menu is open, or whose thread is open in the thread panel, SHALL keep its hover fill. While the user drag-selects text in a transcript, no toolbar SHALL show. A message SHALL show the accent ring only when it has keyboard focus.

#### Scenario: Open thread keeps the fill

- **WHEN** the thread panel is open for message A and the pointer is elsewhere
- **THEN** A keeps its hover fill and shows no toolbar

#### Scenario: Selecting text

- **WHEN** the user presses in a message's text and drags across it and the message above
- **THEN** no toolbar shows until the button is released

#### Scenario: Pointer press does not draw the ring

- **WHEN** the user clicks in a message
- **THEN** the message shows no accent ring, and its toolbar goes when the pointer leaves

### Requirement: Bots section views

The Bots section SHALL be a collection page offering **Grid** and **List**, opening in Grid. Its search and Filter SHALL apply to both views, and the bots SHALL take the section's full width in either.

List SHALL show the bots under Bot, Status, Last session and Next trigger headings, one row per bot:

- its avatar;
- its name, with its agent and model, and its server when more than one is attached;
- its status in words;
- its latest session;
- its next trigger.

Each row SHALL end in a More menu offering Chat, Configure, and Enable bot or Disable bot. Pressing a row's name SHALL open the bot's chat. List SHALL end with no New bot card; the header's New bot remains.

#### Scenario: Bots as a list
- **WHEN** a user switches the Bots section to List
- **THEN** each bot is one row with its name, status, latest session and next trigger

#### Scenario: Opening a bot from its row
- **WHEN** a user presses Bird's name in List
- **THEN** Bird's tab opens on Chat

#### Scenario: Default view
- **WHEN** a device opens the Bots section for the first time
- **THEN** the bots are cards in Grid

### Requirement: Container engine in Settings

Settings SHALL offer a **Bots** category, under Automation, for each server place that runs bots. It SHALL show the server's container engine: which engine is in use (Docker or Podman), whether it is available, how many bot containers are running, and whether the image is built and current, with Check again and the image's build details.

#### Scenario: Reading the engine
- **WHEN** a user opens Settings › Bots for the server Bird runs on
- **THEN** it says the engine is Docker and available, two of three bot containers are running, and the image is built and current

#### Scenario: A device place
- **WHEN** a user picks This device in Settings
- **THEN** no Bots category is offered

### Requirement: An unavailable engine is explained once

While a server's container engine is unavailable, Settings › Bots SHALL explain why in one message of full sentences, each ending in a full stop, that says what is wrong and, where the user can act, what to do, and SHALL NOT repeat any of it. The Bots section's banner and a bot's recovery card SHALL give the same explanation. When several engines are available and none is chosen, each SHALL ask the user to choose one.

#### Scenario: No engine installed
- **WHEN** a user opens Settings › Bots for a server with neither Docker nor Podman
- **THEN** the card says "No container engine was found. Install Docker or Podman, then check again." and nothing more

#### Scenario: Several engines and no choice
- **WHEN** Docker and Podman are both running on the server and neither has been chosen
- **THEN** the card and the Bots section's banner ask the user to choose one, and neither says an engine is not running

#### Scenario: No reason known
- **WHEN** the server reports its engine unavailable without a reason
- **THEN** the card says the container engine cannot be used and to check again

### Requirement: The Engine row names what an unavailable engine needs

While a server's container engine is unavailable, the Engine row SHALL show a product status word with its mark: Stopped when the engine is not running, Failed when the platform cannot run bots, a running engine could not be used or no reason is known, and otherwise Needs you, with what to do. It SHALL NOT call the engine Offline. The row's value SHALL be the engine's name when one is chosen, "None found" when no engine was found, and "None in use" otherwise.

#### Scenario: No engine installed
- **WHEN** a user opens Settings › Bots for a server with neither Docker nor Podman
- **THEN** the Engine row says "Needs you, install an engine" and "None found"

#### Scenario: Chosen engine not running
- **WHEN** the server's chosen engine is Podman and it is not running, whether or not its socket still exists
- **THEN** the Engine row says Stopped and Podman

#### Scenario: Several engines and no choice
- **WHEN** Docker and Podman are both running on the server and neither has been chosen
- **THEN** the Engine row says "Needs you, choose an engine" and "None in use"

#### Scenario: A running engine that fails
- **WHEN** Docker is the only engine, is running, and refuses what Terminay needs before it is chosen
- **THEN** the Engine row says Failed, and neither it nor the message says the engine is not running

#### Scenario: Unsupported platform
- **WHEN** the server's platform cannot run bots
- **THEN** the Engine row says "Failed, unsupported platform"

### Requirement: The Bots section speaks of the engine only when it needs attention

The Bots section SHALL show a banner about the container engine only while the engine is unavailable, its state cannot be read, or the bot image is not built or its build failed. The banner SHALL say which, and SHALL offer Open settings, which opens Settings › Bots for that server, and Check again. While the engine and image are fine, the section SHALL say nothing about the engine.

#### Scenario: Engine stopped
- **WHEN** Docker is not running on the server
- **THEN** the Bots section shows a banner saying the container engine is unavailable, with Open settings and Check again

#### Scenario: Engine fine
- **WHEN** the engine is available and the image is built
- **THEN** the Bots section shows no engine banner

### Requirement: Only a notification that starts a turn holds a Claude bot open

The server SHALL count a Claude Code task notification reporting a completed or failed task as a queued wake-up unless, within the same turn, a tool result of the main agent follows it and a further model response of the main agent follows that tool result. A model response that reports an error, and tool results and model responses of a subagent, SHALL NOT discount a notification.

#### Scenario: A task's notification is absorbed into the running turn
- **WHEN** a background task's notification arrives during a turn, then a main-agent tool result and a main-agent model response follow it in that turn, and Claude reports a result with no background work active
- **THEN** the server closes the agent's input after that result without waiting for a follow-up turn or a done check

#### Scenario: A failed task's notification is absorbed the same way
- **WHEN** a notification reporting a failed background task is followed in the same turn by a main-agent tool result and a main-agent model response, and Claude reports a result with no background work active
- **THEN** the server closes the agent's input after that result

#### Scenario: A foreground command finishes
- **WHEN** Claude reports a notification for a command it ran in the foreground, that command's tool result and a main-agent model response follow it, and Claude reports a result with no background work active
- **THEN** the server closes the agent's input after that result

#### Scenario: A subagent finishes inside the turn
- **WHEN** notifications for a foreground subagent and the commands it ran arrive during a turn, and the main agent's tool result for that subagent and a main-agent model response follow them
- **THEN** none of those notifications holds the execution open after the turn's result

#### Scenario: Only a subagent's tool result follows a notification
- **WHEN** a background task's notification is followed in the turn only by a subagent's tool result, and Claude then reports a result
- **THEN** the execution keeps the agent's input open for the follow-up turn

#### Scenario: A task ends during the turn's last model call
- **WHEN** a background task's notification arrives after the turn's last main-agent tool result and Claude then reports a result
- **THEN** the execution keeps the agent's input open for the follow-up turn that notification starts

#### Scenario: A turn ends right after a tool result
- **WHEN** a background task's notification is followed by a main-agent tool result but the turn ends with no further main-agent model response
- **THEN** the execution keeps the agent's input open for the follow-up turn

#### Scenario: Only an errored model response follows the tool result
- **WHEN** a background task's notification is followed by a main-agent tool result and then only by a main-agent model response that reports an error before Claude reports a result
- **THEN** the execution keeps the agent's input open for the follow-up turn

#### Scenario: A carried and an uncarried notification in one turn
- **WHEN** one notification is followed by a main-agent tool result and model response, and a second arrives during the turn's last model call
- **THEN** only the second holds the execution open, until its follow-up turn's result

#### Scenario: A task ends after the result
- **WHEN** a background task's notification arrives after a result, including while a done check or chat follow-up has been sent but its turn has not started
- **THEN** the notification still counts as a queued wake-up

#### Scenario: Sessions stops showing an absorbed follow-up
- **WHEN** a notification counted while a turn runs is absorbed by that turn
- **THEN** the background-wait state the server reports for the session no longer counts it as an expected follow-up turn

### Requirement: The empty Bots page offers one New bot

While an attached server offers bots and none has one, the Bots section SHALL say there are no bots and what a bot is, and SHALL offer New bot exactly once on the page: in a wide workspace as the header's primary action, and in a compact workspace as the empty state's action, with no New bot in the header.

#### Scenario: No bots on a wide page

- **WHEN** a user opens Bots at 1280px and there are no bots
- **THEN** the page says there are no bots, its only New bot is the primary button in its header, and pressing it opens the New bot dialog

#### Scenario: No bots on a phone

- **WHEN** a user opens Bots at 390px and there are no bots
- **THEN** the page's only New bot is under the sentence that says there are none, and pressing it opens the New bot dialog

#### Scenario: The first bot on a phone

- **WHEN** a compact workspace shows Bots and there is at least one bot
- **THEN** the header offers New bot

### Requirement: Saving a memory keeps later typing

Saving an existing memory or the memory index SHALL NOT discard text typed while the save is in progress. When the save answers, the editor SHALL keep that text as unsaved, with Save available to write it.

#### Scenario: Typing while a memory saves

- **WHEN** a user saves a memory and types more before the save answers
- **THEN** the editor keeps everything typed after the save answers, and Save is available

#### Scenario: Saving the later typing

- **WHEN** the user then saves again and that save answers
- **THEN** the whole text is written and nothing is left unsaved

### Requirement: A bot's reasoning level follows its model

The Agent tab SHALL put a shared Reasoning choice below Model. For an explicitly selected native model with verified reasoning levels, the choice SHALL offer Default and only the levels the native driver reports and accepts for that model. Default SHALL leave effort to the native agent. An unavailable native choice SHALL explain why it cannot be used. If a model catalog confirms a saved level is no longer offered, Reasoning SHALL show that saved level and offer Default and any other verified levels so the user can clear it. Loading or failing to read the catalog SHALL preserve the saved label and explain the read state. A Custom Provider or agent without a native model catalog SHALL offer no Reasoning choice.

Reasoning SHALL save on selection and apply to new work executions. A work execution SHALL use its snapshotted selection. A change of agent, model or sign-in catalog source SHALL reset Reasoning to Default. The server SHALL refuse a Reasoning edit if its expected agent, model or sign-in has changed or the requested level cannot be verified for the saved configuration. The control SHALL show its saved value and the reason.

#### Scenario: Choose an advertised level

- **WHEN** a bot's selected Codex model lists Low, Medium and High and the user chooses High
- **THEN** the choice shows only Default, Low, Medium and High, and shows High on reopening the Agent tab

#### Scenario: Choose another model

- **WHEN** a bot with High selected changes to a model that also offers High
- **THEN** the new model starts on Default

#### Scenario: Model capability is unavailable

- **WHEN** a native model exposes no verified levels or the bot's model is Default
- **THEN** the Reasoning setting explains what is unavailable and offers no effort values

#### Scenario: A client sends an unsupported value

- **WHEN** a client asks for a level that its model does not advertise
- **THEN** the server refuses the save and keeps the saved choice

#### Scenario: A catalog drops a bot's saved level

- **WHEN** a catalog read confirms a bot's model no longer lists any reasoning levels and the bot has High saved
- **THEN** Reasoning shows High with the reason and offers Default to clear it

#### Scenario: The model changed before a reasoning reset

- **WHEN** a stale Agent tab tries to reset Reasoning after another device changes the bot's model
- **THEN** the server refuses the stale edit and preserves the newer model
