# builtin-agents-extension Specification

## Purpose
Define the built-in agents extension: how it detects supported agent harnesses and sessions, and the MCP install targets and chat providers it contributes.

## Requirements

### Requirement: Detection is delegated to all-your-agents

The built-in agents extension (`com.terminay.builtin-agents`, package `terminay-builtin-agents`) SHALL detect sessions only through `@markwylde/all-your-agents`. It SHALL pin an exact library version and run one library instance per enabled harness, each built from that harness's built-in provider. It SHALL contain no journal parser, process matcher, status inference, or timer-driven check of its own. The extension SHALL launch the library when its session source starts, SHALL resolve that start without waiting for any harness to catch up, SHALL stop every instance when the source is cancelled, and SHALL NOT poll.

#### Scenario: Status comes from the library

- **WHEN** the library reports a session status change
- **THEN** the extension publishes that status and derives none of its own

#### Scenario: Source cancelled

- **WHEN** agent status is switched off or the extension is disabled
- **THEN** every library instance is stopped and every file and process watch it held is released

### Requirement: Supported harnesses

The extension SHALL declare one session source with six harnesses. Each harness SHALL map to exactly one library provider:

| Harness | Library provider |
|---|---|
| Claude Code | `claude-code` |
| Codex | `codex-cli` |
| Grok | `grok-build` |
| oh-my-pi | `oh-my-pi` |
| Antigravity | `antigravity-cli` |
| OpenCode | `opencode` |

The library SHALL be started with only the providers whose harness is switched on. A change to the enabled set SHALL stop only the harnesses switched off, removing their sessions, and launch only the enabled harnesses that are not running. A session for a provider the extension does not map SHALL NOT be published.

#### Scenario: Only enabled harnesses run

- **WHEN** Grok is switched off
- **THEN** no Grok provider runs and no Grok session is published

#### Scenario: Harness switched back on

- **WHEN** Grok is switched back on
- **THEN** the Grok provider is launched, live Grok sessions are published, and other harnesses' sessions are unchanged

#### Scenario: Antigravity session observed

- **WHEN** the Antigravity harness is switched on and `agy` runs in a Terminay terminal
- **THEN** the library reports the session through its `antigravity-cli` provider and the extension publishes it under the Antigravity harness

#### Scenario: OpenCode session observed

- **WHEN** the OpenCode harness is switched on and `opencode` runs a turn in a Terminay terminal
- **THEN** the library reports the session through its `opencode` provider and the extension publishes it under the OpenCode harness

### Requirement: Library sessions map to bounded snapshots

The extension SHALL publish only live library sessions: those with a `pid`. Each snapshot SHALL carry:

- the library session id and the mapped harness
- `pid` and `cwd`
- the effective title and `model`
- `status` and `waitingFor`, except that a library `waiting` whose `waitingFor` is `shell`, `monitor`, `task`, or `subagent` — a turn that ended while background work it started is still running — SHALL be `running` with no `waitingFor`, because no user input is requested
- the current tool name, the last-turn outcome and end time, and the bounded `activity.error`
- the session's subagents, each with its id, parent id, type, title, and status

The last-turn end time SHALL be published in whole epoch milliseconds: a library end time with a fractional part SHALL be rounded down to the millisecond. An end time that is not a finite number, or that rounds down to a value below zero or above the largest safe integer, SHALL be omitted from the snapshot rather than published, so that no library timestamp can make the host refuse a publication.

`session:create`, `session:open`, `session:status`, `session:update`, `session:activity`, `subagent:start`, and `subagent:end` SHALL publish an upsert. `session:close` SHALL publish a removal. The source SHALL publish one empty reset when it starts. A harness's catch-up events SHALL be collected, and the live sessions they leave published as upserts when that harness's `ready` fires. Transcript, event-stream, and raw record content SHALL never be published. A library `error` event SHALL be reported as a typed extension diagnostic without paths or conversation content, and SHALL NOT stop the source.

#### Scenario: Catch-up at start

- **WHEN** a harness starts with three live sessions and then emits `ready`
- **THEN** the extension publishes those three sessions

#### Scenario: Session waits on a background shell

- **WHEN** the library reports a session `waiting` with `waitingFor` `shell`
- **THEN** the extension publishes it as `running` with no `waitingFor`

#### Scenario: Session closes

- **WHEN** the library emits `session:close`
- **THEN** the extension publishes a removal for that session id

#### Scenario: Historical session

- **WHEN** the library knows a session with no `pid`
- **THEN** it is not published

#### Scenario: Provider error

- **WHEN** the library emits a provider error
- **THEN** a typed diagnostic is recorded and other sessions continue to be published

#### Scenario: Antigravity session waits on background work

- **WHEN** the library reports an Antigravity session `waiting` with `waitingFor` `task` or `subagent`
- **THEN** the extension publishes it as `running` with no `waitingFor`

#### Scenario: Antigravity session asks for approval

- **WHEN** the library reports an Antigravity session `waiting` with `waitingFor` `approval`
- **THEN** the extension publishes it as `waiting` with `waitingFor` `approval`

#### Scenario: Sub-millisecond turn end time

- **WHEN** the library reports a live Antigravity session whose last turn ended at `1795772970190.7083`
- **THEN** the extension publishes its last-turn end time as `1795772970190`
- **AND** the host accepts the publication

#### Scenario: Sub-millisecond end time in the catch-up reset

- **WHEN** the catch-up reset holds a Claude Code session and an Antigravity session whose last turn ended at a fractional millisecond
- **THEN** the host accepts the reset and both sessions are published

#### Scenario: Unusable turn end time

- **WHEN** the library reports a last-turn end time that is `NaN`, infinite, negative, or larger than the largest safe integer
- **THEN** the extension publishes the session without a last-turn end time

#### Scenario: Session closes during catch-up
- **WHEN** a session opens and closes before its harness's `ready`
- **THEN** it is not published

### Requirement: Process-exit detection

The extension SHALL ship the library's optional native process-watch dependency so a session is closed as soon as its process exits on platforms where that dependency loads. Where it cannot load, the extension SHALL keep running on the library's file-change re-validation, and SHALL report the degraded mode once as a diagnostic.

#### Scenario: Agent process killed

- **WHEN** an agent process is killed and the native process watch is available
- **THEN** its session is removed without waiting for another file change

#### Scenario: Native watch unavailable

- **WHEN** the native dependency cannot load
- **THEN** the source still runs, and one diagnostic records the degraded exit detection

### Requirement: Built-in MCP install targets

The extension SHALL contribute MCP install targets for Claude Code, Codex, Cursor CLI, Antigravity CLI, Grok, and OpenCode. Each target SHALL implement that client's user-wide registration contract, installation safety, and ambiguous-configuration rules exactly as the MCP server capability specifies, using the MCP server command the host supplies. The targets SHALL write configuration atomically. They SHALL NOT depend on the session source or on any harness switch.

#### Scenario: Harness switched off

- **WHEN** the Codex harness is switched off
- **THEN** the Codex MCP install target still reports status and can install and uninstall

#### Scenario: Install uses the host command

- **WHEN** a target installs the registration
- **THEN** the `terminay` entry it writes carries the executable, arguments, and environment the host supplied and nothing else

#### Scenario: Antigravity target independent of its harness

- **WHEN** the Antigravity harness is switched off
- **THEN** the Antigravity CLI MCP install target still reports status and can install and uninstall

### Requirement: Built-in chat providers

The extension SHALL contribute two chat providers:

- **Claude Code** (`claude-code`) SHALL run each session as one long-lived `claude` process in print mode, with streaming-JSON input and output. It SHALL be started with built-in tools disabled, only the host-supplied MCP server loaded under strict MCP configuration, the Terminay MCP tools allowed, every other permission prompt denied, session persistence off, the host's working directory, and the host's instruction appended to the system prompt.
- **Codex** (`codex`) SHALL run each session as one `codex app-server` process speaking its JSON-RPC protocol over stdio. It SHALL hold one ephemeral thread started in the host's working directory, with a read-only sandbox, the approval policy that asks before running anything that is not trusted, the host-supplied MCP server as the only MCP server with its tools pre-approved so that Terminay's own permission policy decides them, its browser, computer-use and app features off, and the host's instruction as developer instructions. It SHALL decline every command-execution, file-change and permission approval request the app server sends.

Each provider SHALL map its agent's streamed output to the platform's chat events: reply text deltas, tool activity with MCP server and tool names, and failures, and SHALL resolve each turn's prompt when the agent finishes it. Each SHALL cancel a turn through its protocol's own interrupt, and SHALL end the process when the session closes. The providers SHALL NOT depend on the session source or on any harness switch.

#### Scenario: Claude Code session

- **WHEN** the host opens a Claude Code session with a Terminay MCP entry and the user asks to read a terminal
- **THEN** the provider's `claude` process calls the Terminay `read_terminal` tool, the chat shows the activity, and the reply streams back

#### Scenario: Codex declines a shell command

- **WHEN** a Codex session's app server asks for approval to run a command
- **THEN** the provider declines it and the command does not run

#### Scenario: Harness switched off

- **WHEN** the Claude Code harness switch for agent status is off
- **THEN** the Claude Code chat provider is still available

### Requirement: Locating the agent CLIs

Each provider SHALL locate its agent executable on the server account in this order:

1. an absolute path set in `TERMINAY_CLAUDE_CODE_COMMAND` or `TERMINAY_CODEX_COMMAND`;
2. the server environment's `PATH`;
3. the PATH that the account's login shell reports, read once per extension activation with a bounded timeout;
4. the agent's documented per-user install locations, including Node version manager directories, newest first.

A provider whose executable is not found SHALL report `not_installed`. A provider whose agent reports that it is not signed in SHALL report `not_signed_in`, and the agent's error SHALL name the sign-in command (`claude` or `codex login`). A located executable SHALL be invoked directly, never through a shell.

#### Scenario: Desktop launched from the Dock

- **WHEN** Terminay Desktop is launched from the Dock, `claude` is installed only in `~/.local/bin`, and the server environment's PATH lacks that directory
- **THEN** the Claude Code provider finds `claude` through the login shell PATH or the per-user install location, and reports available

#### Scenario: Codex not installed

- **WHEN** no `codex` executable can be found
- **THEN** the Codex provider reports `not_installed`

### Requirement: Built-in terminal launchers

The extension SHALL declare the `agent-launch` permission and two terminal launchers:

| Launcher | Display name | Harness |
|---|---|---|
| `com.terminay.builtin-agents/launch-claude-code` | Claude Code | `claude-code` |
| `com.terminay.builtin-agents/launch-codex` | Codex | `codex` |

Each launcher's `resolve` SHALL locate its agent executable the way its chat provider does, under "Locating the agent CLIs", and SHALL report available with that executable's absolute path, or `not_installed` when it is not found. The extension SHALL list Claude Code before Codex. It SHALL NOT pass the agent arguments, environment, or input, and SHALL NOT write to the agent's configuration.

#### Scenario: Claude Code installed

- **WHEN** the Claude Code harness is switched on and `claude` is installed in `~/.local/bin`
- **THEN** the Claude Code launcher is available and resolves to that executable's absolute path

#### Scenario: Codex not installed

- **WHEN** no `codex` executable can be found
- **THEN** the Codex launcher reports `not_installed` and is not offered

#### Scenario: Harness switched off

- **WHEN** the Claude Code harness is switched off
- **THEN** the Claude Code launcher is not offered, whether or not `claude` is installed

### Requirement: Built-in bot agents

The extension SHALL contribute Claude Code (`claude-code`) and Codex (`codex`) bot agents, independent of session detection, harness switches and chat providers. They SHALL satisfy the native CLI runtime and built-in native CLI bot agent contracts, including pinned direct CLI installation, per-bot credentials, guided sign-in, model selection, approvals and executable conformance. The host SHALL own native command assembly and execution.

#### Scenario: Codex bot signs in with ChatGPT

- **WHEN** a user chooses Sign in with ChatGPT for a Codex bot and approves the code in their browser
- **THEN** the bot's sessions run signed in, and the login is saved only in that bot's `~/.codex`

#### Scenario: Claude Code sign-in

- **WHEN** a user opens Sign-in for a Claude Code bot, on any platform
- **THEN** it offers Sign in with Claude through its own sign-in terminal, a sign-in token from `claude setup-token`, and an API key

#### Scenario: Codex bot with an API key

- **WHEN** a Codex bot whose Sign-in is an API key runs a session that uses its shell tool
- **THEN** the agent is signed in, the key is in no file in the bot's home, and the tool's shell has no credential variable

#### Scenario: Model chosen

- **WHEN** a Codex bot's model is set to one of the listed models
- **THEN** its sessions run with that model selected

#### Scenario: Harness switched off

- **WHEN** the Codex harness switch for agent status is off
- **THEN** the Codex bot agent is still available

### Requirement: Built-in native CLI bot agents

The extension SHALL contribute stable Claude Code and Codex bot ids using supported native drivers and exact public CLI pins, with valid models, credentials and bot config. The host SHALL own execution. Claude SHALL offer guided login, setup token, API key and both approval modes; Codex SHALL offer guided login/API key and Autonomous only. Selected credentials SHALL take precedence. Default SHALL defer model choice to the CLI. Detection/chat switches SHALL NOT govern bot availability.

#### Scenario: Chosen model

- **WHEN** a user selects a listed model and starts a bot execution
- **THEN** the pinned CLI runs with that model and diagnostics record it

#### Scenario: Detection disabled

- **WHEN** a Codex detection harness is switched off
- **THEN** its bot agent remains available

#### Scenario: Guided sign-in

- **WHEN** a user chooses either built-in agent's guided sign-in
- **THEN** its pinned CLI performs login inside that bot's persistent home and its next execution uses that login without host credential access

### Requirement: Native bot drivers have executable compatibility evidence

Each built-in driver SHALL prove streaming, model selection, MCP/tool use, explicit posting, authentication failure, cancellation/cleanup, token non-persistence and shell exclusion in the bot image. Claude SHALL prove approval/rejection and races. Guided login/logout SHALL be verified against the pinned CLI per supported architecture. Bot tasks SHALL NOT execute a native CLI on the host.

A check SHALL treat the driver's completed turn as its evidence, not a clean process exit within a fixed budget. Once the check has observed the driver's terminal marker for the turn, it SHALL allow a bounded grace for the process to exit and SHALL accept the turn even if the process must then be killed. A check that has not observed the terminal marker within its budget SHALL fail with a message that names the timeout, not an exit-code comparison. An authentication-rejection check SHALL require an exit the process makes on its own.

#### Scenario: CLI version changes

- **WHEN** a built-in CLI pin changes
- **THEN** its executable compatibility checks pass in the bot image before that version is declared available

#### Scenario: Saved bot agent ids

- **WHEN** a saved profile names `com.terminay.builtin-agents/claude-code` or `com.terminay.builtin-agents/codex`
- **THEN** it resolves to the corresponding native bot agent without rewriting its identity

#### Scenario: Slow teardown after a completed turn

- **WHEN** a pinned CLI prints its turn's terminal marker and its proof, then does not exit within the grace period
- **THEN** the check kills the process and accepts the completed turn instead of failing on the process exit

#### Scenario: An ordinary check fails on its own

- **WHEN** a pinned CLI running an ordinary conformance check exits on its own with a non-zero status
- **THEN** the check fails

#### Scenario: Authentication rejection

- **WHEN** a check expects authentication to be rejected
- **THEN** it requires the CLI to exit non-zero on its own and fails if the process must be killed instead

#### Scenario: A turn that never completes

- **WHEN** a pinned CLI neither prints its terminal marker nor exits within the check's budget
- **THEN** the check fails with a message that names the timeout

### Requirement: Terminal program status reaches the library

For each library instance it runs, the extension SHALL subscribe to terminal program status. It SHALL attach each terminal to that instance with the terminal's opaque id and shell pid, pass each payload through the library's OSC hint for code 7501, and close the library's terminal handle on the terminal's close notice. It SHALL dispose the subscription when it stops the instance. The extension SHALL NOT interpret the payloads itself, and SHALL pass `OPENCODE_DB` to the library when the server sets it.

#### Scenario: OpenCode session bound to its terminal

- **WHEN** a terminal running OpenCode reports a working session
- **THEN** the library reports that session with the OpenCode TUI's pid and the extension publishes it, so the host binds it to that terminal by process ancestry

#### Scenario: Harness switched on later

- **WHEN** OpenCode is switched on while a terminal has already reported a working session
- **THEN** the new library instance receives that terminal's replayed records and the session is published

#### Scenario: Terminal closed

- **WHEN** a terminal's close notice arrives
- **THEN** the library's handle for that terminal is closed

### Requirement: OpenCode runs with a private server in Terminay terminals

The built-in agents extension SHALL declare a terminal command default for the command `opencode` that names no harness, so it applies whether or not the OpenCode harness is switched on. It SHALL apply only when opencode is found on the server account and the installed opencode's `--help` lists `--standalone` itself as an option, not only a longer option starting with it. It SHALL then report the argument `--standalone` and, as first-argument exceptions, the subcommands opencode 2.4.2 refuses it before (`upgrade`, `update`, `uninstall`, `acp`, `debug`, `mcp`, `plugin`, `service`, `pair` and `serve`) whether or not the help lists them, every other subcommand and alias the help lists except `run` and `mini`, and `--server`. A wrapped description line in the help SHALL NOT be read as a subcommand. Otherwise it SHALL report that it does not apply.

#### Scenario: Supporting opencode installed

- **WHEN** the installed opencode lists `--standalone` in its `--help` and a new integrated terminal starts
- **THEN** `opencode` typed there runs with `--standalone` before the user's arguments, so its MCP servers are its own children and inherit that terminal's control token

#### Scenario: Two opencode terminals use their own identities

- **WHEN** opencode runs in two Terminay terminals, each with its own workflow, and each agent calls `get_workflow` without naming a terminal
- **THEN** each call returns the workflow of the terminal that agent runs in

#### Scenario: Subcommands keep working

- **WHEN** the installed opencode's help lists the subcommands `upgrade, update`, `stats`, `run` and `mini`
- **THEN** the default's exceptions are the known refusing subcommands, then `stats`, then `--server`, and `opencode upgrade` and `opencode debug config` run without `--standalone`

#### Scenario: opencode without the option

- **WHEN** the installed opencode's `--help` does not list `--standalone`
- **THEN** the command default does not apply

#### Scenario: opencode not installed

- **WHEN** no opencode executable is found on the server account
- **THEN** the command default does not apply

#### Scenario: OpenCode harness switched off

- **WHEN** the OpenCode harness for agent status is switched off and the installed opencode lists `--standalone`
- **THEN** the command default still applies

### Requirement: The opencode check writes nothing of the user's

The extension SHALL locate `opencode` on the server's PATH, the login shell's PATH, then the per-user directories it searches for the other agent CLIs and `~/.opencode/bin`. It SHALL learn whether opencode has `--standalone` only by running the found executable with `--help`, bounded in time and output, with `HOME` and the XDG configuration, data, state and cache directories pointed at a temporary directory it removes afterwards. It SHALL NOT read or write opencode's configuration or files to decide. It SHALL run the check again when the executable changes size or modification time, and reuse its last result otherwise. A check that fails, times out or exceeds its output bound SHALL report that the default does not apply and SHALL NOT be remembered.

#### Scenario: Probe leaves the home directory alone

- **WHEN** the extension checks the installed opencode
- **THEN** nothing under the user's `~/.config/opencode`, `~/.local/share/opencode`, `~/.local/state/opencode` or `~/.cache/opencode` is created or changed, and the temporary directory is gone afterwards

#### Scenario: opencode found in its installer's directory

- **WHEN** opencode is only in `~/.opencode/bin`
- **THEN** the extension finds it there

#### Scenario: Probe fails

- **WHEN** `opencode --help` exits non-zero or does not finish in time
- **THEN** the default does not apply, and the next resolution runs the check again

#### Scenario: opencode updated

- **WHEN** the opencode executable is replaced with a different build
- **THEN** the next resolution runs `--help` again before reporting whether the default applies

### Requirement: Harnesses become live independently

The extension SHALL report a harness pending until its `ready` fires and failed when its launch or its provider's start fails. A harness that is slow, hung, or failed SHALL NOT delay, remove, or restart another harness's sessions. A harness SHALL have at most one library instance in flight: it SHALL NOT be launched again until its previous instance has stopped, and that wait SHALL NOT delay another harness. Receiving the enabled set again SHALL relaunch an enabled harness that is not running.

#### Scenario: Antigravity never becomes ready
- **WHEN** Antigravity hangs during start and Claude Code becomes ready
- **THEN** Claude Code sessions and their later changes are published and Antigravity stays pending

#### Scenario: Harness fails to start
- **WHEN** Grok's provider fails during start
- **THEN** Grok is reported failed, the other harnesses stay live, and receiving the enabled set again relaunches only Grok

#### Scenario: Harness stops after publishing
- **WHEN** a live harness's library instance is stopped or fails as a whole
- **THEN** its sessions are removed and it is pending or failed, and an event from the old instance is ignored

#### Scenario: Provider error while live
- **WHEN** a live harness emits a provider error
- **THEN** a diagnostic is recorded and the harness stays live

#### Scenario: Restart while a start is in flight
- **WHEN** the source is cancelled and started again while Antigravity is still starting
- **THEN** Claude Code becomes live again at once and no second Antigravity instance runs until the first has stopped

### Requirement: Large live Codex journals

The bundled detector SHALL recover a live Codex turn on startup even when the journal exceeds the runtime's string limit. It SHALL read the journal in bounded chunks, discard processed transcript records and continue following appends.

#### Scenario: Restart mid-turn

- **WHEN** the server starts after a task start near the end of a large open journal
- **THEN** the source publishes running and publishes idle when the task completes

### Requirement: Codex copies reach the viewing device

The built-in agents extension's `codex` command default SHALL apply when the installed Codex's `--help` lists `--no-daemon`, and SHALL then report that argument and the command environment `HC_TERMINAL_ID=terminay`, so that Codex sends its copies as OSC 52 even when it can also write the server's clipboard. It SHALL report no other variable.

#### Scenario: Codex supports the default

- **WHEN** `codex --help` lists `--no-daemon`
- **THEN** the default reports `--no-daemon` and `HC_TERMINAL_ID=terminay`

#### Scenario: Harness switched off

- **WHEN** the Codex harness is switched off
- **THEN** Terminay gives `codex` neither

### Requirement: Built-in bot models come from the installed CLI

The server SHALL ask the installed Codex or Claude Code CLI for up to 64 unique selectable models and their labels, without starting a conversation, using the host account or waking a bot. The picker SHALL show Default once. New selections and background models SHALL use the same discovery rules. If discovery fails, the user SHALL still be able to keep the saved model or choose Default. Custom Provider models SHALL come from that provider.

#### Scenario: Codex changes its catalog

- **WHEN** Codex lists a new visible model alongside a hidden model
- **THEN** the picker offers the visible model and the server accepts its ID and refuses the hidden ID

#### Scenario: Claude reports its choices

- **WHEN** Claude Code reports Default and two selectable model aliases
- **THEN** the picker shows Default once and both aliases with their CLI labels

#### Scenario: Discovery fails

- **WHEN** the CLI times out or the image is unavailable
- **THEN** the user can still choose Default or keep an existing selection while changing another setting
