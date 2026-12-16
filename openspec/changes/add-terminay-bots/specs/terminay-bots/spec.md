## MODIFIED Requirements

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
- a sign-in (see bot-environment);
- an approval mode;
- an **Investigate failures** setting, on unless the user turns it off (see bot-failure-follow-up);
- a **Remember rules** setting, on unless the user turns it off (see Remembering rules);
- a **Terminay MCP access** setting, off unless the user turns it on;
- an **Other bots** setting: **Can't see them**, **Can read them** or **Can read them and post**, Can't see them unless the user chooses another (see bot-inspection and bot-mentions).

When a bot's avatar style is Critter, every surface showing the bot's avatar SHALL render the standalone Chara `critter` SVG for the bot's name on a transparent background (with no background tile), keeping any activity dot intact. When a bot's avatar style is Character, every surface showing the bot's avatar SHALL render the saved emoji or single character (or the bot's initials when blank) on the bot's chosen colour.

The Profile SHALL let the user switch between Critter and Character and SHALL show a live avatar preview that reflects the current name and avatar settings. The character input and colour swatches SHALL be shown when Character is selected and hidden when Critter is selected. A bot whose saved profile has no explicit avatar style SHALL default to Critter.

The agent SHALL be chosen only from the bot agents that installed extensions contribute. The model SHALL be chosen only from the models that agent lists, or **Default**, which leaves the choice to the agent. Terminay SHALL NOT keep a provider or model list of its own.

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

Each bot SHALL have one durable shared message log independent of executions. Every user post SHALL start a fresh provider execution, including when another execution is active. Only explicit bot-runtime chat posts SHALL appear as replies; provider output, thoughts, tools and plans SHALL remain execution diagnostics. The bot SHALL start its container on demand. The complete bounded communication and coordination contract is specified by `bot-message-log`.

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
- **Workspace MCP callers.** No terminal, agent-chat or bot-execution MCP capability SHALL create, read, change, or prompt a bot. A bot execution’s own authenticated runtime tools SHALL be restricted to that bot under the bot-message-log contract, except for the read-only inspection tools that a bot with Inspect other bots on can use under the bot-inspection contract.
- **Inspect other bots.** Only a user with bot authority SHALL be able to change this setting, through a bot save. No MCP capability SHALL change it.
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
