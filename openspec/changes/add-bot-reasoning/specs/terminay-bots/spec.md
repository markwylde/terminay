## MODIFIED Requirements

### Requirement: Chatting with a bot

Each bot SHALL have one durable shared message log independent of executions. Every user post SHALL start a fresh provider execution, including when another execution is active. Only explicit bot-runtime chat posts SHALL appear as replies; provider messages, tools and plans SHALL remain execution diagnostics. Native private reasoning follows the bot CLI runtime privacy contract. The bot SHALL start its container on demand. The complete bounded communication and coordination contract is specified by `bot-message-log`.

#### Scenario: A correction arrives during work

- **WHEN** a user asks for BBC News and then corrects that request to BBC Sport while the first execution runs
- **THEN** the correction starts another execution with bounded recent messages and active execution summaries, and its briefing states that one other execution is active, and it can stop, steer or supersede the first execution or leave it running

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

## ADDED Requirements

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
