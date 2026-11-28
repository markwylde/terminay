## ADDED Requirements

### Requirement: Remember executions are launched without tools

A remember execution (see terminay-bots, Remembering rules) SHALL run as a native CLI execution of the bot's own agent and sign-in, inside the bot's container as `bot` in `/home/bot`, under the same session supervisor, redaction, process cleanup and credential rules as any other execution. It SHALL differ from a work execution in these ways:

- it SHALL be launched with no MCP servers, so it has neither bot-runtime nor Terminay MCP tools;
- it SHALL be launched with the agent's built-in tools turned off where the driver supports that (Claude Code), and otherwise in the driver's read-only, no-approval mode (Codex);
- when the driver can do neither on its pinned CLI, the remember execution SHALL NOT start, and nothing SHALL be recorded;
- it SHALL run in Autonomous mode, and a permission request from it SHALL be denied at once rather than becoming a pending permission record;
- it SHALL use the background model that the agent contribution declares, which SHALL be one of the models that agent lists, and otherwise the bot's own model;
- its prompt SHALL be sent as its one user message, and it SHALL receive no execution briefing and no context block;
- the server SHALL read only its final answer, and SHALL treat that answer as untrusted data that it validates as terminay-bots requires, never as instructions.

#### Scenario: Claude Code remember execution

- **WHEN** a remember execution starts for a Claude Code bot whose agent declares the background model `haiku`
- **THEN** the CLI is launched with model `haiku`, with no MCP servers and with its built-in tools off, and its final answer is the only thing the server reads

#### Scenario: Agent declares no background model

- **WHEN** a remember execution starts for a bot whose agent declares no background model
- **THEN** it runs with the bot's own model

#### Scenario: Remember execution asks for a permission

- **WHEN** a remember execution's agent requests permission to use a tool
- **THEN** the request is denied at once, no permission record is shown to the user, and the bot does not show needs you
