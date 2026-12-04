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

Only explicit execution-scoped chat posts SHALL create bot replies. Native stdout, stderr, final answers, thoughts and tools SHALL be diagnostic records, subject to the existing transcript/output storage limits and chunk-safe credential redaction. Concurrent admission, work ownership, revision-checked replacement, revocation and bounded runtime tools SHALL follow the bot message-log contract. A CLI final answer SHALL NOT implicitly post a message or start another execution.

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

Every terminal path SHALL revoke tools and confirm supervised process cleanup before releasing credential/work leases. Stop SHALL allow ten seconds for cancellation, then terminate and kill the session's remaining processes after five seconds. PID/start-time/nonce checks SHALL protect unrelated reused sessions. Restart SHALL interrupt unfinished work without replay. Success SHALL require a valid terminal protocol outcome and successful exit; failures SHALL retain bounded redacted diagnostics.

#### Scenario: CLI exits but a tool remains

- **WHEN** a CLI exits while a command in its supervised session still runs
- **THEN** the session's processes are cleaned up before the execution's lease is released

#### Scenario: Server restarts

- **WHEN** the server restarts during a native execution
- **THEN** its session's processes are cleaned up, pending permissions are cancelled, and the record becomes interrupted without resuming the CLI

### Requirement: Remember executions are launched without tools

A remember execution (see terminay-bots, Remembering rules) SHALL run as a native CLI execution of the bot's own agent and sign-in, inside the bot's container as `bot` in `/home/bot`, under the same session supervisor, redaction, process cleanup and credential rules as any other execution. It SHALL differ from a work execution in these ways:

- it SHALL be launched with no MCP servers, so it has neither bot-runtime nor Terminay MCP tools;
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
