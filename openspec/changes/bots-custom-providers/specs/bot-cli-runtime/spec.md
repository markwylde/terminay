## ADDED Requirements

### Requirement: Custom Provider executions use the harness's own settings

An execution of a bot with a Custom Provider SHALL reach it only through the pinned CLI's supported environment variables and configuration overrides, and SHALL NOT also receive the bot's saved tokens or device login. The key SHALL travel only in the execution environment, SHALL be redacted like any token, and SHALL be excluded from tool shells. Claude Code's model aliases SHALL name the chosen model.

#### Scenario: Claude Code launch

- **WHEN** a Claude Code bot with a Custom Provider starts a session
- **THEN** the CLI receives the Base URL, the key as its auth token and the chosen model in every model alias, and no argument holds the key

#### Scenario: Codex launch

- **WHEN** a Codex bot with a Custom Provider starts a session
- **THEN** the CLI is configured with a provider at the Base URL that reads the key from the environment, keeps no login, and tool shells do not receive the key

## MODIFIED Requirements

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
