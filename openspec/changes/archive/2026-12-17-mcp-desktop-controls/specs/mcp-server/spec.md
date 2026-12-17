## MODIFIED Requirements

### Requirement: MCP security and privacy boundaries

Terminay's own MCP tools SHALL expose only the following:

- terminal control;
- the agent's own client's view of projects in scope;
- whether the server desktop is running, through `open_desktop`;
- the running server desktop's screen, windows and input, through the server desktop tools under their own permission group, to every caller except a bot execution;
- automation management, macros and notifications;
- the calling terminal's app windows;
- for a workspace-reach caller, the app-level control the MCP app control capability defines.

The following SHALL remain outside Terminay's own tool surface, for every caller:

- filesystem create, rename, delete and edit, and root-folder browsing;
- Git and worktree actions;
- the MCP permission policies and the Enable Terminay MCP switch;
- stored credentials;
- recordings and recording settings;
- extension administration, device pairing, server upgrade and Remote Access;
- arbitrary native-window management of the user's own device;
- every other desktop operation: status reads beyond the state, turning the desktop on or off, setup, taking control, the desktop stream and its clipboard.

No tool SHALL let a caller change what it, or any other caller, is permitted to do.

`open_file` SHALL NEVER return file content to the agent. The server checks that the path it names is a readable file and opens it in a viewer tab on the agent's client; a file outside the project root opens through a read-only grant held by that client, never by the agent. The only file whose content the surface reads is the document an agent names for `show_window`, read by the stdio adapter and never by the Terminay Server. Its contents are shown to the user in a window, and SHALL NEVER be returned to the agent. The surface MAY additionally carry the tools of MCP servers the user has connected in Settings. Such a tool SHALL be named with its entry's prefix, SHALL be run by that server and never by Terminay, and SHALL NOT gain any Terminay authority.

Every request SHALL revalidate its capability against canonical terminal, project and window state, and SHALL be evaluated against the MCP permission policy before it is dispatched. Output, parameters, errors, candidate lists, and waits SHALL be bounded to resist memory and context exhaustion. The server SHALL NOT infer authority from current UI focus or renderer ownership. The agent's client only decides where a permitted view change is applied. Installing the MCP entry SHALL NOT enable provider hooks or disclose provider journals. Journal records used for agent status SHALL never be routed through MCP, and MCP calls SHALL never synthesize agent-status lifecycle events.

#### Scenario: Filesystem tool requested

- **WHEN** any agent, including a workspace-reach one, seeks file editing, Git, MCP permission, stored credential, recording, extension, pairing, upgrade, or Remote Access control through Terminay's own tools
- **THEN** no such Terminay tool exists in the surface, and no settings tool reaches it

#### Scenario: Agent names a file it wants to read

- **WHEN** an agent calls `show_window` with `html_file` naming a file that is not an HTML document, such as a private key
- **THEN** the file's text is shown to the user in a window, and neither the tool result nor any later tool result carries it to the agent

#### Scenario: Agent opens a file tab

- **WHEN** an agent calls `open_file` for a file in the project, or for a file outside it
- **THEN** the user sees the file in a viewer tab and the agent receives only the tab id and layout

#### Scenario: Connected server offers a file tool

- **WHEN** a server the user connected offers a tool that reads files
- **THEN** it is listed under that entry's prefix, runs in that server, and holds no Terminay capability

#### Scenario: Authority from UI focus

- **WHEN** a request would be satisfied only by current UI focus or renderer ownership
- **THEN** the server does not infer authority from it

#### Scenario: Agent status via MCP

- **WHEN** MCP calls execute
- **THEN** no journal record is routed through MCP and no agent-status lifecycle event is synthesized

#### Scenario: Automation management requires permission

- **WHEN** an agent calls an automation-management tool
- **THEN** the server evaluates the MCP permission policy for it before any automation changes

#### Scenario: Agent opens the server desktop

- **WHEN** an agent calls `open_desktop`
- **THEN** it receives the tab id, the layout and the desktop's state, and no frame, clipboard content, input or failure detail of the desktop

#### Scenario: Agent reads the server desktop

- **WHEN** an agent in a terminal calls `desktop_screenshot` while the server desktop runs and the user allows it
- **THEN** it receives an image of the desktop, and never the display's address, authority cookie, or the desktop's failure detail

### Requirement: Bot execution capability

The server SHALL mint exactly one Terminay MCP capability for each execution of a bot whose Terminay MCP access is on, while Terminay MCP is enabled on the server. Only the server's bot service SHALL obtain it, deciding from the bot's current record when the execution's runtime starts. The capability SHALL have no calling terminal and workspace scope, and SHALL grant the same tools, addressing rules and reach as a workspace-reach chat. `open_terminal` without a project handle SHALL create the terminal in the automation terminal space. Tools that need a calling terminal SHALL return `unsupported_op` without side effects. The server desktop tools (`desktop_screenshot`, `desktop_windows`, `desktop_act`) SHALL return `unsupported_op` without side effects too, because a bot drives its own desktop.

When the capability or its delivery can't be set up, the execution SHALL start without a `terminay` server, SHALL say so in Runner output, and SHALL leave no capability or relay behind.

#### Scenario: Bot lists terminals across projects

- **WHEN** an execution of a bot with Terminay MCP access calls `list_terminals` on a server with two projects
- **THEN** it receives the terminals of both projects and of the automation terminal space, each with an opaque project handle and display title

#### Scenario: Bot without access

- **WHEN** an execution of a bot whose Terminay MCP access is off lists its MCP servers
- **THEN** it has only its runtime, desktop and browser servers, and no `terminay` server

#### Scenario: Access turned on

- **WHEN** a user turns a bot's Terminay MCP access on while one of its executions is running
- **THEN** that execution still has no `terminay` server, and the bot's next execution has one

#### Scenario: MCP disabled on the server

- **WHEN** Terminay MCP is disabled and a bot with Terminay MCP access starts an execution
- **THEN** the execution starts with no `terminay` server and runs with its runtime tools

#### Scenario: Delivery fails to start

- **WHEN** the second relay can't start after the capability has been minted
- **THEN** the capability is revoked, Runner output says Terminay MCP is unavailable for that execution, and the execution runs with its runtime tools

#### Scenario: Bot calls show_window

- **WHEN** a bot execution calls `show_window`
- **THEN** it receives `unsupported_op` and no window opens

### Requirement: Bot execution capability delivery

The agent SHALL receive the capability only as a `terminay` MCP server, relayed into the bot's container over an authenticated engine exec relay of its own. The raw token SHALL stay in server memory and SHALL never enter the container. The container SHALL hold only a separate execution-bound relay secret, which the server checks on every frame before it dispatches with the capability. The relay secret SHALL be redacted like every other value Terminay injects into a bot.

The `terminay` server SHALL speak MCP only over its own relay, and the runtime server only over the runtime relay. Each server's socket and secret SHALL reach the agent under names belonging to that server alone. Each adapter SHALL select exactly one pair and SHALL never fall back to the other when its own pair is missing or invalid. Where the agent can forward variables to a server by name, it SHALL forward only that server's names. No secret SHALL appear on the agent's command line or in its MCP configuration. While a bot has no Terminay MCP access, neither the `terminay` server nor its pair SHALL be given to the agent.

Each adapter connection on the relay SHALL be its own MCP session, with its own initialization, request ids, cancellation and notifications. Closing one connection SHALL cancel only that connection's in-flight requests. The number of connections and of outstanding requests per connection SHALL be bounded.

#### Scenario: Codex or Claude Code bot lists workspace tools

- **WHEN** a Codex or Claude Code bot with Terminay MCP access starts an execution and its agent lists the `terminay` server's tools
- **THEN** it receives the workspace tools, such as `list_projects` and `open_terminal`, and not the bot runtime tools

#### Scenario: Secrets stay off the command line

- **WHEN** the agent for a bot with Terminay MCP access is launched
- **THEN** neither the runtime secret nor the relay secret appears in its arguments or its MCP configuration

#### Scenario: Terminay pair missing

- **WHEN** the `terminay` adapter starts and its own pair is absent or malformed while a valid runtime pair is present
- **THEN** it exits with an error and sends nothing to either relay

#### Scenario: Runtime pair missing

- **WHEN** the runtime adapter starts and its own pair is absent or malformed while a valid `terminay` pair is present
- **THEN** it exits with an error and sends nothing to either relay

#### Scenario: Bot without Terminay MCP access

- **WHEN** a bot without Terminay MCP access starts an execution
- **THEN** the agent is given no `terminay` server and no `terminay` pair, and its runtime tools work

#### Scenario: Bot image without the Terminay MCP adapter

- **WHEN** a bot with Terminay MCP access runs on an image whose adapter cannot select the `terminay` pair
- **THEN** the `terminay` server fails to start, no MCP message from it reaches the bot runtime relay, and the bot image is reported as out of date

#### Scenario: Two adapters use the same request id

- **WHEN** two `terminay` adapter connections in one execution each send a request with id 1
- **THEN** each receives only its own response

#### Scenario: Adapter disconnects mid-wait

- **WHEN** an adapter connection closes while its `wait_for_idle` call is pending
- **THEN** that call is cancelled and another connection's requests continue

#### Scenario: Wrong relay secret

- **WHEN** a frame arrives on the relay with a missing or wrong secret
- **THEN** it is refused and nothing is dispatched

#### Scenario: Agent prints its environment

- **WHEN** a bot with Terminay MCP access runs `env` and the output includes the relay secret
- **THEN** stored and displayed runner output and transcripts show `[redacted]` in its place

### Requirement: Bot execution capability revocation

A bot execution capability SHALL be revoked when:

- the execution ends for any reason, including stop, timeout, replacement and failure;
- the bot's Terminay MCP access is turned off;
- the bot is deleted;
- Terminay MCP is disabled;
- the server shuts down.

Revocation SHALL cancel the execution's in-flight Terminay MCP requests and SHALL end its watches and waits, so no later effect or data reaches the container. A save that turns access off, or a delete, SHALL complete only after the revocation. An execution whose runtime is starting while access is turned off SHALL NOT mint a capability afterwards. Turning access back on, or re-enabling Terminay MCP, SHALL NOT restore a revoked capability: only an execution started after that holds one. No client message, terminal, chat, extension, MCP caller, or process in a bot's container SHALL be able to request, copy into effect or widen a bot execution capability.

#### Scenario: Access turned off during a wait

- **WHEN** a bot execution is blocked in `wait_for_command` and a user turns the bot's Terminay MCP access off
- **THEN** the wait is cancelled at once, its result never reaches the container, and later calls fail as revoked

#### Scenario: Toggle-off races a starting execution

- **WHEN** a bot execution's runtime is starting and a user turns Terminay MCP access off before the capability is minted
- **THEN** the execution starts without a `terminay` server

#### Scenario: Off then on

- **WHEN** a user turns a bot's access off and on again while one of its executions keeps running
- **THEN** that execution's Terminay MCP calls still fail as revoked

#### Scenario: Execution ends

- **WHEN** a bot execution holding a capability ends
- **THEN** its capability is revoked, and a later request presenting its relay secret fails without revealing any scope

#### Scenario: Bot asks for the server desktop

- **WHEN** a bot execution calls `desktop_screenshot`
- **THEN** it fails with `unsupported_op` and nothing is captured
