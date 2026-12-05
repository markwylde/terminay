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

### Requirement: Profile and Agent tabs divide a bot's settings

A bot's settings SHALL be divided between two Configure tabs:

- **Profile**: who the bot is and how it behaves. It SHALL hold an Identity card (name, avatar, description, instructions), a Behaviour card (Investigate failures, Remember rules), the Save for those settings, and Delete.
- **Agent**: how the bot's agent runs. It SHALL hold an Agent card (agent, model, approval mode), the Sign-in card (see bot-environment), and an Access card (Terminay MCP access, Other bots).

No setting SHALL appear on both tabs. In the list of Configure's places, Agent SHALL name the bot's agent and model.

Profile SHALL keep its changes until the user saves them, and SHALL say when there are unsaved changes. Each setting on the Agent tab SHALL save as it changes, sending only that setting, so it never undoes unsaved or saved changes on Profile; Profile's Save SHALL send only Profile's settings. When an Agent tab save fails, the setting SHALL show its saved value again, with a message at that setting that says it did not change and why, until a later save works.

#### Scenario: Agent settings are not on Profile

- **WHEN** a user opens a bot's Profile
- **THEN** it shows Identity, Behaviour, Save and Delete, and no agent, model, approval mode, sign-in, Terminay MCP access or Other bots setting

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
