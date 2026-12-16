## MODIFIED Requirements

### Requirement: Remember executions are launched without tools

A remember execution (see terminay-bots, Remembering rules) SHALL run as a native CLI execution of the bot's own agent and sign-in, inside the bot's container as `bot` in `/home/bot`, under the same session supervisor, redaction, process cleanup and credential rules as any other execution. It SHALL differ from a work execution in these ways:

- it SHALL be launched with no MCP servers, so it has neither bot-runtime nor Terminay MCP tools, nor any MCP server configured in the bot's home;
- it SHALL load none of the agent's configuration in the bot's home: no settings files, permission rules, hooks or plugins;
- it SHALL be launched with every built-in tool of the agent turned off. Only a driver whose pinned CLI can turn every tool off SHALL run remember executions; in this change that is Claude Code, with `--tools ""`. For any other driver, including Codex, remembering SHALL be unavailable, and no remember execution SHALL start;
- it SHALL register no tools, receive no shell or desktop capability, and hold no runtime capability;
- it SHALL run in Autonomous mode, and a permission request from it SHALL be denied at once rather than becoming a pending permission record;
- it SHALL use the background model that the agent contribution declares, otherwise the bot's own model. The declared model SHALL be checked in two stages. When the contribution is loaded, it SHALL be a well-formed model ID. When a remember execution is launched, it SHALL be one of the models the agent's runtime lists. When the model list cannot be read, or no longer holds the declared model, the execution SHALL use the bot's own model;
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
