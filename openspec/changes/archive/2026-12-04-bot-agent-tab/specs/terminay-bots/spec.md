## ADDED Requirements

### Requirement: Profile and Agent tabs divide a bot's settings

A bot's settings SHALL be divided between two Configure tabs:

- **Profile**: who the bot is and how it behaves. It SHALL hold an Identity card (name, avatar, description, instructions), a Behaviour card (Investigate failures, Remember rules), the Save for those settings, and Delete.
- **Agent**: how the bot's agent runs. It SHALL hold an Agent card (agent, model, approval mode), the Sign-in card (see bot-environment), and an Access card (Terminay MCP access, Inspect other bots).

No setting SHALL appear on both tabs. In the list of Configure's places, Agent SHALL name the bot's agent and model.

Profile SHALL keep its changes until the user saves them, and SHALL say when there are unsaved changes. Each setting on the Agent tab SHALL save as it changes, sending only that setting, so it never undoes unsaved or saved changes on Profile; Profile's Save SHALL send only Profile's settings. When an Agent tab save fails, the setting SHALL show its saved value again, with a message at that setting that says it did not change and why, until a later save works.

#### Scenario: Agent settings are not on Profile

- **WHEN** a user opens a bot's Profile
- **THEN** it shows Identity, Behaviour, Save and Delete, and no agent, model, approval mode, sign-in, Terminay MCP access or Inspect other bots setting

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

- **WHEN** a user changes a bot's approval mode on the Agent tab, and then edits and saves its name on Profile
- **THEN** the Agent tab's save sends only the approval mode, Profile's save sends no agent setting, and the bot has both the new approval mode and the new name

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

### Requirement: Bot tabs

A bot tab SHALL be a Home tab that belongs to the Bots section. Its title SHALL be the bot's name, shown with its avatar. It SHALL offer two modes:

- **Chat**: the bot's conversation, with a context rail. The rail shows a live view-only thumbnail of the bot's desktop, the bot's recent sessions, its upcoming trigger firings, and shortcuts to Files, Shell, and Desktop.
- **Configure**: the tabs Profile, Agent, Environment, Memories, Triggers, and Sessions.

The context rail SHALL be shown only in Chat mode. A bot tab SHALL keep its mode, its chosen configure tab, unsent text, and scroll position, as Home tabs keep their state. Renaming a bot SHALL retitle its tab. Deleting a bot SHALL close its tab on every device. A bot that has just been created SHALL open on Configure › Agent, where it chooses its sign-in. Chat's way to sign in a bot that is not signed in SHALL open Configure › Agent.

#### Scenario: Switching modes

- **WHEN** a user switches a bot tab that has not shown Configure before from Chat to Configure
- **THEN** the configure tabs are shown with Profile in front, and the context rail is hidden

#### Scenario: Unsent message kept

- **WHEN** a user types a message into a bot's chat without sending it, opens another Home tab, and returns
- **THEN** the message is still in the composer as typed

#### Scenario: Bot deleted elsewhere

- **WHEN** a bot is deleted from another device while its tab is open
- **THEN** the tab closes and the device shows that the bot was deleted

#### Scenario: A new bot opens on Agent

- **WHEN** a user creates a bot
- **THEN** its tab opens on Configure with the Agent tab in front, showing its Sign-in

#### Scenario: Signing in from Chat

- **WHEN** a bot that is not signed in offers a way to sign in from Chat, and the user follows it
- **THEN** the tab shows Configure › Agent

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

### Requirement: Configure's places on a narrow bot tab
When a bot tab is narrower than 600px, Configure SHALL show one place at a time under a back link that names the bot. The back link SHALL lead to a list of Configure's places as rows, each with its icon and, where it has one, its count. Choosing Configure from the bot's menu while in Chat SHALL open on that list; opening a named place SHALL open that place. A view opened inside Environment SHALL show a back link to Environment in the same row at every width.

#### Scenario: From Profile to Triggers on a phone
- **WHEN** a user on a narrow bot tab showing Profile presses the back link and then Triggers
- **THEN** the list of places is shown, and then Triggers

#### Scenario: Configure opens on its places on a phone
- **WHEN** a user on a 390px bot tab in Chat chooses Configure from the bot's menu
- **THEN** the list of Configure's places is shown, with no place open

#### Scenario: A new bot on a phone
- **WHEN** a user creates a bot on a 390px tab
- **THEN** Agent is shown under a back link that names the bot

#### Scenario: A named place on a phone
- **WHEN** a user on a 390px bot tab follows a link in Chat to the bot's Triggers, or a notification opens one of its sessions
- **THEN** that place is shown, under a back link that names the bot

#### Scenario: Files inside Environment
- **WHEN** a user opens Files from Environment
- **THEN** the tabs' row shows a link back to Environment and the title Files
