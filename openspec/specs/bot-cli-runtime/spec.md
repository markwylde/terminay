# bot-cli-runtime Specification

## Purpose

A bot runs native agent CLIs as executions the host owns and scopes to that bot. This capability defines how those executions keep credentials with their bot, enforce approvals, stay separate from bot communication, and end with confirmed process cleanup.

## Requirements

### Requirement: Native CLI executions are host-owned and bot-scoped

The server SHALL run native CLI executions inside their owning bot container as `bot` in `/home/bot`, under its session supervisor. Installed extensions SHALL supply validated agent/model selections, not host paths, arbitrary engine arguments or remote runners. Each execution SHALL record its driver and runtime version and emit bounded normalized diagnostics, tool activity, permissions and outcomes.

#### Scenario: Execution starts

- **WHEN** a signed-in bot receives a user message or trigger
- **THEN** a fresh native CLI execution starts inside its own container with its snapshotted agent, model, instructions and bounded briefing

#### Scenario: Unsupported driver

- **WHEN** a contribution names a driver the server does not implement
- **THEN** it is rejected with an actionable compatibility reason and no process starts

### Requirement: Communication and coordination remain independent of CLI output

Only explicit execution-scoped chat posts SHALL create bot replies. Normalized native stdout, stderr, final answers and tools SHALL be diagnostic records, subject to the existing transcript/output storage limits and chunk-safe credential redaction. Concurrent admission, work ownership, revision-checked replacement, revocation and bounded runtime tools SHALL follow the bot message-log contract. A CLI final answer SHALL NOT implicitly post a message or start another execution. The native driver SHALL discard structured private thinking and reasoning before emitting diagnostics, including when the execution uses the default effort.

#### Scenario: CLI prints a final answer

- **WHEN** an execution emits an answer without invoking chat posting
- **THEN** the answer appears in execution diagnostics and the shared message log receives no bot reply

#### Scenario: Replaced execution posts late

- **WHEN** a replaced execution attempts a chat post or a desktop action
- **THEN** its revoked capability is refused before the action takes effect

### Requirement: Credentials stay with their owning bot

Native drivers SHALL use only the bot's selected sign-in, without reading host or other-bot credentials. Device login/refresh SHALL be owned by the pinned CLI inside the bot home. Vault tokens SHALL reach only the execution environment, never arguments, config files or storage; tool shells SHALL exclude their variables. Exact injected values SHALL be redacted across chunks before storage/delivery. Same-user bot processes SHALL NOT be described as isolated from these credentials.

#### Scenario: Two bots use the same provider

- **WHEN** one bot signs in and another bot using that provider starts without a configured sign-in
- **THEN** the second bot remains not signed in and receives none of the first bot's credentials

#### Scenario: Token mode with a saved login

- **WHEN** a bot with an existing device login selects an API key and starts work
- **THEN** the execution uses the selected API key, no key is saved to its home, and tool-shell output contains no injected credential variable

### Requirement: Approvals are enforced by the selected runtime

Claude Code SHALL support Autonomous and Ask me. Ask me requests SHALL become server-owned pending permission records; the first authorized device answer SHALL decide a request, later answers SHALL be refused, and expiry SHALL reject. Codex SHALL be Autonomous only with an explanation. An unsupported permission/control capability SHALL make the affected runtime unavailable with a reason; it SHALL NOT cause an Ask me execution to run with permissions bypassed.

#### Scenario: Claude asks permission

- **WHEN** an Ask me Claude execution requests a restricted tool action
- **THEN** the action waits for the server's permission decision and the bot shows needs you

#### Scenario: Control channel unavailable

- **WHEN** the pinned CLI cannot enforce Ask me
- **THEN** the execution is refused with a compatibility reason instead of launching autonomously

### Requirement: Native execution termination confirms process cleanup

Every terminal path SHALL revoke tools and confirm supervised process cleanup before releasing credential/work leases. Stop SHALL allow ten seconds for cancellation, then terminate and kill the session's remaining processes after five seconds. PID/start-time/nonce checks SHALL protect unrelated reused sessions. Restart SHALL interrupt unfinished work without replay. Success SHALL require a valid terminal protocol outcome and successful exit, except that an execution whose done answer has been accepted (`bot-background-wait`) does not depend on its exit status; failures SHALL retain bounded redacted diagnostics.

#### Scenario: CLI exits but a tool remains

- **WHEN** a CLI exits while a command in its supervised session still runs
- **THEN** the session's processes are cleaned up before the execution's lease is released

#### Scenario: Server restarts

- **WHEN** the server restarts during a native execution
- **THEN** its session's processes are cleaned up, pending permissions are cancelled, and the record becomes interrupted without resuming the CLI

#### Scenario: Agent is ended after saying it is done

- **WHEN** an agent whose done answer was accepted does not exit and its process group is ended
- **THEN** the execution is completed, subject to the usual cleanup rules

### Requirement: Remember executions are launched without tools

A remember execution (see terminay-bots, Remembering rules) SHALL run as a native CLI execution of the bot's own agent and sign-in, inside the bot's container as `bot` in `/home/bot`, under the same session supervisor, redaction, process cleanup and credential rules as any other execution. It SHALL differ from a work execution in these ways:

- it SHALL be launched with no MCP servers, so it has neither bot-runtime nor Terminay MCP tools, nor any MCP server configured in the bot's home;
- it SHALL load none of the agent's configuration in the bot's home: no settings files, permission rules, hooks or plugins;
- it SHALL be launched with every built-in tool of the agent turned off. Only a driver whose pinned CLI can turn every tool off SHALL run remember executions; in this change that is Claude Code, with `--tools ""`. For any other driver, including Codex, remembering SHALL be unavailable, and no remember execution SHALL start;
- it SHALL register no tools, receive no shell or desktop capability, and hold no runtime capability;
- it SHALL run in Autonomous mode, and a permission request from it SHALL be denied at once rather than becoming a pending permission record;
- it SHALL use the background model that the agent contribution declares, otherwise the bot's own model. A bot with a Custom Provider SHALL always use its own model. The declared model SHALL be checked in two stages. When the contribution is loaded, it SHALL be a well-formed model ID. When a remember execution is launched, it SHALL be one of the models the agent's runtime lists. When the model list cannot be read, or no longer holds the declared model, the execution SHALL use the bot's own model;
- its prompt SHALL be sent as its one user message, and it SHALL receive no execution briefing and no context block;
- the server SHALL read only its final answer, and SHALL treat that answer as untrusted data that it validates as terminay-bots requires, never as instructions.

#### Scenario: Claude Code remember execution

- **WHEN** a remember execution starts for a Claude Code bot whose agent declares the background model `haiku`
- **THEN** the CLI is launched with model `haiku`, with no MCP servers and with its built-in tools off, and its final answer is the only thing the server reads

#### Scenario: Codex cannot remember

- **WHEN** a Codex bot is sent a message
- **THEN** no remember execution starts, because the Codex driver cannot turn every tool off

#### Scenario: Background model no longer listed

- **WHEN** a Claude Code agent declares the background model `haiku` and its runtime's model list does not include it, or cannot be read
- **THEN** the remember execution runs with the bot's own model

#### Scenario: Malformed background model

- **WHEN** an extension's bot agent contribution declares a background model that is not a well-formed model ID
- **THEN** the contribution is rejected when it is loaded, with a reason naming the field

#### Scenario: Agent declares no background model

- **WHEN** a remember execution starts for a bot whose agent declares no background model
- **THEN** it runs with the bot's own model

#### Scenario: Remember execution asks for a permission

- **WHEN** a remember execution's agent requests permission to use a tool
- **THEN** the request is denied at once, no permission record is shown to the user, and the bot does not show needs you

#### Scenario: Configuration in the bot's home is not loaded

- **WHEN** a Claude Code bot's home configures an MCP server and settings, and a remember execution starts
- **THEN** the execution has no MCP server and loads no settings file

#### Scenario: Remember execution with a Custom Provider

- **WHEN** a remember execution starts for a Claude Code bot with a Custom Provider
- **THEN** it runs with the bot's own model against the provider's Base URL, with its built-in tools off

### Requirement: Claude Code work executions load the bot's own configuration

A Claude Code work execution SHALL load the configuration in the bot's home as a non-interactive Claude Code run started by hand in `/home/bot` loads it: the MCP servers configured there, the settings files, and `CLAUDE.md`. Terminay's MCP servers SHALL be given on the command line and SHALL be used instead of a configured server of the same name. The launch SHALL be the same for every sign-in way, and Terminay SHALL give the agent only the selected sign-in.

#### Scenario: A server added in the container reaches the bot's sessions

- **WHEN** the user runs `claude mcp add notes …` in a Claude Code bot's Shell tab and then sends the bot a message
- **THEN** the execution's agent lists the `notes` tools beside Terminay's bot-runtime tools

#### Scenario: Terminay's server wins a name clash

- **WHEN** the bot's `~/.claude.json` configures a server named `terminay_bot`
- **THEN** the execution's `terminay_bot` server is the one Terminay gives it

#### Scenario: API key launch

- **WHEN** a Claude Code bot signed in with an API key starts a work execution
- **THEN** it loads the MCP servers, settings and `CLAUDE.md` in the bot's home, as a bot signed in any other way does

#### Scenario: A credential the bot configures itself

- **WHEN** the bot's own settings set `apiKeyHelper`
- **THEN** Terminay still passes only the selected sign-in, and what the agent does with the bot's own helper is the bot's configuration, not Terminay's sign-in

#### Scenario: API key with a saved device login

- **WHEN** a Claude Code bot whose home holds a device login is set to an API key and starts a work execution
- **THEN** the execution authenticates with the API key

### Requirement: Terminay's launch settings take precedence over the bot's configuration

A Claude Code work execution SHALL pass Terminay's own settings on the command line, where they take precedence over every settings file in the bot's home. They SHALL fix the environment the agent contribution declares for its launch, such as the tool-shell prefix, and the list of credential variable names. For a Custom Provider they SHALL also fix its Base URL and model aliases and empty the agent's own token variables. When the agent declares a native memory location, they SHALL also keep native memory on, at that location. These settings SHALL hold no secret.

#### Scenario: Settings try to replace the tool-shell prefix

- **WHEN** the bot's `~/.claude/settings.json` sets `env.CLAUDE_CODE_SHELL_PREFIX` or `env.TERMINAY_CREDENTIAL_VARIABLES`
- **THEN** tool commands, hooks and configured MCP servers still start through Terminay's tool shell, without the bot's credential variables or Terminay's runtime tokens

#### Scenario: Settings try to turn native memory off

- **WHEN** the bot's settings set `autoMemoryEnabled` to false, move `autoMemoryDirectory`, or set `CLAUDE_CODE_DISABLE_AUTO_MEMORY`
- **THEN** the execution still loads `MEMORY.md` from the declared native memory location

#### Scenario: The bot's settings name another address

- **WHEN** a Claude Code bot with a Custom Provider has `env.ANTHROPIC_BASE_URL` in its own settings
- **THEN** the execution still uses the Base URL Terminay gives it

### Requirement: Codex work executions load the bot's own configuration

A Codex work execution SHALL load `~/.codex/config.toml` from the bot's home, including its `mcp_servers`. Terminay's servers SHALL be given as configuration overrides, which take precedence over the file.

#### Scenario: Codex configuration

- **WHEN** a Codex bot's `~/.codex/config.toml` configures `[mcp_servers.notes]` and the bot starts a work execution
- **THEN** the agent has the `notes` server and Terminay's servers

### Requirement: The approval mode is set by Terminay

A work execution SHALL set the bot's approval mode on the command line, so a default permission mode configured in the bot's home SHALL NOT change it. In Ask me mode, a tool call that a permission rule or hook in the bot's home already allows or denies SHALL be decided by that rule, as the agent decides it; every other restricted tool call SHALL still become a pending permission record.

#### Scenario: Configured permission mode

- **WHEN** a bot in Ask me mode has `"defaultMode": "bypassPermissions"` in its `~/.claude/settings.json`
- **THEN** the execution still runs in Ask me mode, and a restricted tool call it has no rule for waits for the server's permission decision

#### Scenario: Configured allow rule

- **WHEN** a bot in Ask me mode has `"allow": ["Bash(git status)"]` in its settings and runs `git status`
- **THEN** the command runs without a pending permission record

### Requirement: Claude Code work executions offer the Artifact tool by default

A Claude Code work execution SHALL start with `CLAUDE_CODE_ARTIFACT=1` in its environment, so Claude Code offers its Artifact tool in the non-interactive launch. The value SHALL be a default under the bot's own configuration, never one of Terminay's pinned launch settings. A remember execution SHALL NOT receive it.

#### Scenario: A bot is asked to make an artifact

- **WHEN** a Claude Code bot signed in to an account that supports artifacts starts a work execution
- **THEN** the execution's tools include Claude Code's Artifact tool

#### Scenario: The bot's settings turn artifacts off

- **WHEN** the bot's `~/.claude/settings.json` sets `env.CLAUDE_CODE_ARTIFACT` to `0`
- **THEN** the bot's setting holds, because Terminay's `--settings` does not pin the variable

#### Scenario: Remember and Codex launches

- **WHEN** a remember execution, or a Codex execution, starts
- **THEN** its environment has no `CLAUDE_CODE_ARTIFACT`

### Requirement: Custom Provider executions use the harness's own settings

An execution of a bot with a Custom Provider SHALL reach it only through the pinned CLI's supported environment variables and configuration overrides, and SHALL NOT also receive the bot's saved tokens or device login. The key SHALL travel only in the execution environment, SHALL be redacted like any token, and SHALL be excluded from tool shells. Claude Code's model aliases SHALL name the chosen model.

#### Scenario: Claude Code launch

- **WHEN** a Claude Code bot with a Custom Provider starts a session
- **THEN** the CLI receives the Base URL, the key as its auth token and the chosen model in every model alias, and no argument holds the key

#### Scenario: Codex launch

- **WHEN** a Codex bot with a Custom Provider starts a session
- **THEN** the CLI is configured with a provider at the Base URL that reads the key from the environment, keeps no login, and tool shells do not receive the key

### Requirement: Native work launches apply supported reasoning levels

The server SHALL accept only recognized levels from the native model catalog of the owning bot for the selected agent, model and sign-in. An explicit level in a work snapshot SHALL be applied through the native CLI's supported effort setting when the server verified it against the native model catalog at save and the native driver accepts the identifier. Default SHALL pass no effort override. Background executions that choose their own model SHALL pass no work effort override.

#### Scenario: A work execution starts with a verified effort

- **WHEN** a Codex or Claude Code work execution starts with a verified High in its snapshot
- **THEN** it applies High through its native effort setting and future profile edits do not affect it

#### Scenario: Default work execution

- **WHEN** a work execution has no verified override in its snapshot
- **THEN** the execution uses the agent's default effort

#### Scenario: Private reasoning arrives with a normal message

- **WHEN** a native work execution emits structured private reasoning and a normal agent message
- **THEN** the normal agent message remains diagnostic output and the private reasoning is discarded before storage or delivery
