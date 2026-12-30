# mcp-server Specification

## Purpose

Terminay provides a local Model Context Protocol server for terminal agents and server-owned agent chats. Project callers act only within their project; workspace callers can inspect and manage the owning server’s projects, workspace windows and permitted app settings. Every operation is constrained by the caller’s canonical capability and the user’s MCP permission policy, and grants no authority on another server.

## Requirements

### Requirement: Project-scoped MCP terminal control

Terminay SHALL provide a local Model Context Protocol server for Claude Code, Codex, Cursor CLI, Antigravity CLI, Grok, and OpenCode processes running inside Terminay terminals. An installed agent in a project terminal SHALL be able to inspect and control terminal tabs in its own project, and to rename, re-icon and recolour that project. It SHALL NOT be able to learn about or control other projects, workspace windows, servers or clients, or the server's settings. A process in a terminal of the automation terminal space SHALL instead hold the workspace scope defined for automation terminals. It SHALL NOT be able to learn about or control other servers, or any client except as the agent's client.

#### Scenario: Agent lists terminals

- **WHEN** an agent launched inside a project terminal lists terminals
- **THEN** it sees only terminal panels belonging to the calling terminal's canonical project

#### Scenario: Agent attempts cross-project control

- **WHEN** an agent in a project terminal attempts to address a terminal in another project or on another server
- **THEN** the request is refused

#### Scenario: Automation terminal lists terminals

- **WHEN** a process in an automation terminal lists terminals
- **THEN** it sees the terminal panels of every project and of the automation terminal space on its own server, and nothing on another server

### Requirement: MCP is independent of agent status observation

MCP terminal control and agent status SHALL be independent product capabilities, even when one extension contributes both a session source and MCP install targets. MCP SHALL register a Terminay stdio server with supported agent clients and give processes launched inside a Terminay terminal a project-scoped control capability. The Agents sidebar and terminal agent status SHALL come only from session sources. Observing any harness SHALL NOT register an MCP client. Installing, enabling, disabling, or removing Terminay MCP SHALL never install, edit, trust, invoke, or remove provider hooks.

#### Scenario: omp observed

- **WHEN** Terminay reports an oh-my-pi session for agent status
- **THEN** no MCP client is registered

#### Scenario: MCP installed

- **WHEN** Terminay MCP is installed, enabled, disabled, or removed
- **THEN** no provider hook configuration is installed, edited, trusted, invoked, or removed

#### Scenario: MCP does not affect agent discovery

- **WHEN** MCP registration state changes
- **THEN** how Terminay discovers or displays agents is unchanged

### Requirement: MCP product outcomes

A user SHALL be able to install or remove the Terminay MCP registration for Claude Code, Codex, Cursor CLI, Antigravity CLI, Grok, and OpenCode independently. Once installed, an agent launched normally inside a Terminay terminal SHALL be able to use Terminay tools without copying a socket path or token. MCP SHALL remain usable when no renderer is attached and across renderer reloads.

#### Scenario: Agent uses tools without manual configuration

- **WHEN** an agent is launched normally inside a Terminay terminal with MCP installed
- **THEN** it can call Terminay tools without the user copying a socket path or token

#### Scenario: No renderer attached

- **WHEN** no renderer is attached or a renderer reloads
- **THEN** MCP operations remain usable

### Requirement: Server ownership of the MCP surface

Terminay Server SHALL own the MCP stdio entry point, local control endpoint, capability issuance and revocation, scope resolution, terminal operations, subscriptions, and workspace mutations. It SHALL resolve operations directly against canonical server-owned project and terminal state. A renderer SHALL never be an authority or a routing hop.

Every Terminay Server SHALL serve this surface, whether Desktop embeds it or it runs standalone. A standalone server SHALL start its control endpoint, issue terminal capabilities, enforce the permission policy, and offer the same tools, app windows, workspace view and connected MCP servers as an embedded one. No host SHALL serve the MCP surface without the permission policy, app windows, or workspace view.

#### Scenario: Operation resolution

- **WHEN** an MCP operation is executed
- **THEN** it resolves directly against canonical server-owned project and terminal state without passing through a renderer

#### Scenario: Standalone server terminal

- **WHEN** an agent in a terminal launched by a standalone server, with MCP enabled, calls `list_terminals`
- **THEN** it receives that server's terminals in its project, exactly as it would on Desktop

#### Scenario: Server started with MCP disabled

- **WHEN** a server starts with **Enable Terminay MCP server** off in its stored settings, and restores terminals, runs automations and starts bot executions during startup
- **THEN** no terminal, chat or bot receives a capability, and terminals launched after the user turns MCP on receive one

#### Scenario: Standalone server capabilities

- **WHEN** a client attaches to a standalone server of the same release
- **THEN** the server advertises `mcp-approvals.v1`, `workspace-view.v1`, `app-windows.v1`, `app-window-mirror.v1` and `app-window-attachments.v1`, and the connection is not shown as degraded

### Requirement: Local-only control endpoint

The control endpoint SHALL be local to the server machine. It SHALL NOT use WebRTC, remote-device credentials, browser storage, or the hosted signalling service. It SHALL use a user-only Unix domain socket or the platform-equivalent local IPC transport and SHALL never listen on a TCP interface. A Unix domain socket SHALL be readable and writable by its owner only, and the directory that holds it SHALL be accessible to its owner only.

#### Scenario: Endpoint transport

- **WHEN** the MCP control endpoint is created
- **THEN** it uses a user-only Unix domain socket or platform-equivalent local IPC and listens on no TCP interface

#### Scenario: Remote credential presented

- **WHEN** a request attempts to reach the control endpoint using remote-device credentials or the hosted signalling service
- **THEN** it is not served

#### Scenario: Socket and directory permissions

- **WHEN** the control endpoint is listening on a Unix domain socket
- **THEN** the socket grants access to its owner only and so does the directory that holds it

### Requirement: Registration management surface

Terminay SHALL expose an **Install Terminay MCP** action in Settings for the server a window shows, whether that server is Desktop's own or a standalone server. The targets SHALL be detected and installed on that server's machine, with that server's own MCP entry as the registered command. Its management surface SHALL list every MCP install target contributed by an enabled extension. The built-in agents extension contributes Claude Code, Codex, Cursor CLI, Antigravity CLI, Grok, and OpenCode. For each target the surface SHALL:

- show one of not installed, installed, changed, unavailable, or error
- identify the provider-owned configuration scope being changed
- install and remove that target independently

Server Core SHALL route every detection, install, and removal to the contributing extension with the host-supplied MCP server command. When no enabled extension contributes a target, the surface SHALL say that MCP install targets come from the built-in agents extension and that it is disabled or missing, and SHALL offer no install action.

#### Scenario: Registration state shown

- **WHEN** a user opens the MCP management surface
- **THEN** each contributed target shows one of not installed, installed, changed, unavailable, or error, together with the provider-owned configuration scope being changed

#### Scenario: Independent install

- **WHEN** a user installs the registration for one target
- **THEN** the other targets' registrations are unchanged

#### Scenario: Agents extension disabled

- **WHEN** the built-in agents extension is disabled and the user opens the MCP management surface
- **THEN** it explains that install targets come from that extension and offers no install action

#### Scenario: Installing on a standalone server

- **WHEN** a window shows a standalone server and the user installs the Claude Code target
- **THEN** the registration is written into Claude Code's configuration on that server's machine, naming that server's own Node binary and MCP entry by absolute path, and nothing changes on the machine running the window

### Requirement: Terminay-owned registration entry

Registration SHALL use the provider's supported MCP configuration contract or CLI. Terminay SHALL create only its own named `terminay` stdio-server entry containing the stable command and arguments needed to start the packaged Terminay MCP adapter. The entry SHALL contain no terminal capability token, socket path, provider secret, project path, or hook configuration.

#### Scenario: Entry written

- **WHEN** Terminay writes its registration entry
- **THEN** the entry is named `terminay`, carries the stable command and arguments for the packaged adapter, and contains no token, socket path, provider secret, project path, or hook configuration

### Requirement: Installation safety

Unrelated provider configuration SHALL be preserved and removal SHALL delete only the Terminay-owned MCP entry. A matching entry SHALL be treated as already installed. An existing but changed `terminay` entry SHALL be shown for review and SHALL NOT be overwritten silently. Writes SHALL be atomic when Terminay writes configuration directly. Provider configuration parse or validation failures SHALL never cause a destructive rewrite. Diagnostics SHALL redact secrets and SHALL NOT include unrelated provider configuration. Registration SHALL NOT grant blanket tool approval or alter the provider's normal MCP trust and approval policy. No install, uninstall, detection, or repair path SHALL read or write provider hook configuration.

#### Scenario: Existing changed entry

- **WHEN** a `terminay` entry exists but differs from what Terminay would write
- **THEN** it is shown for review and is not overwritten silently

#### Scenario: Matching entry

- **WHEN** the existing `terminay` entry matches
- **THEN** the registration is treated as already installed

#### Scenario: Unparsable provider configuration

- **WHEN** a provider configuration file fails to parse or validate
- **THEN** no destructive rewrite occurs

#### Scenario: Removal

- **WHEN** a user removes the Terminay registration
- **THEN** only the Terminay-owned MCP entry is deleted and unrelated provider configuration is preserved

#### Scenario: Trust policy

- **WHEN** the registration is installed
- **THEN** the provider's normal MCP trust and approval policy is unchanged and no blanket tool approval is granted

### Requirement: Installation through a symbolic link keeps the link

When a provider configuration path is a symbolic link, every configuration write (install, replace, repair, and uninstall) SHALL write the content to the file the link resolves to and SHALL leave the link, and every link in a chain of links, in place. The atomic temporary file SHALL be created beside that file and SHALL replace it, keeping its permissions. A link whose target does not exist SHALL have its target, and any missing folder above it, created, but not a missing folder that a later `..` in the link steps back out of, which fails the write; a linked candidate file counts as existing even when its target does not. A path that cannot be resolved, such as a link loop, or that resolves to something other than a regular file, SHALL fail the write and leave the path unchanged.

#### Scenario: Linked configuration

- **WHEN** a provider configuration path is a symbolic link to a file in another folder and Terminay writes it
- **THEN** the target holds the new content with its permissions unchanged, the path is still a symbolic link with the same link text, and no temporary file is left

#### Scenario: Chain of links

- **WHEN** the path links, with relative link text, to another link
- **THEN** the final target is written and both links are unchanged

#### Scenario: Uninstall through a link

- **WHEN** a user removes the registration from a linked configuration
- **THEN** the entry is removed from the target and the path is still a symbolic link

#### Scenario: Dangling link

- **WHEN** the link's target and its folder do not exist
- **THEN** the target is created and the path is still a symbolic link

#### Scenario: Link stepping back out of a missing folder

- **WHEN** a link's target is reached through a missing folder followed by `..`
- **THEN** the write fails, and no folder is created and no file is changed

#### Scenario: Dangling OpenCode candidate

- **WHEN** `opencode.jsonc` is a symbolic link whose target does not exist and the user installs
- **THEN** the target is created and no `opencode.json` is created

#### Scenario: Missing configuration

- **WHEN** nothing exists at the path
- **THEN** a regular file is created there

#### Scenario: Link loop

- **WHEN** the path's links form a loop
- **THEN** the write fails and the link is unchanged

#### Scenario: Link to a folder

- **WHEN** the path links to something other than a regular file
- **THEN** the write fails and the link and its target are unchanged

### Requirement: Versioned provider registration adapters

Provider configuration formats and commands can change independently of Terminay. Provider-specific registration adapters SHALL live in the extension that contributes the install target, SHALL be versioned, and SHALL be tested against their current supported contracts. They SHALL share no parsing logic with session detection.

#### Scenario: Provider format changes

- **WHEN** a provider changes its MCP configuration contract
- **THEN** only that install target's adapter in the contributing extension changes, and session detection is unaffected

### Requirement: Isolated provider compatibility coverage

CI SHALL run a Docker-isolated compatibility test with the supported agent CLIs installed. The test SHALL give Terminay a container-only home directory. It SHALL register the packaged stdio command through the same extension install targets used by the application, and SHALL require each real CLI to load and report the `terminay` registration. It SHALL need no provider credentials, SHALL never use the host home directory, and SHALL fail when a client stops accepting Terminay's configuration contract.

#### Scenario: Client stops accepting the contract

- **WHEN** a supported agent CLI stops accepting Terminay's configuration contract
- **THEN** the Docker-isolated compatibility test fails

#### Scenario: No credentials required

- **WHEN** the compatibility test runs
- **THEN** it uses a container-only home directory and requires no provider credentials or host configuration access

#### Scenario: Antigravity CLI covered

- **WHEN** the compatibility test runs
- **THEN** it installs the current `agy` release, registers Terminay through the Antigravity CLI install target, and requires `agy mcp list` to exit successfully and report the `terminay` server as an enabled stdio server

#### Scenario: Antigravity MCP child inherits the terminal environment

- **WHEN** the compatibility test starts `agy` with a probe registered as its `terminay` server and a marker variable in agy's environment
- **THEN** the probe records that the marker reached it, without signing in and without recording the variable's value

### Requirement: Ambiguous or unsupported provider configuration

When a provider supports multiple user configuration filenames, Terminay SHALL use the existing supported file without creating a competing file. If more than one candidate exists and there is no unambiguous provider precedence contract, Terminay SHALL report the registration unavailable for review. Unsupported syntax, including a configuration dialect Terminay cannot safely round-trip, SHALL also be reported as unavailable without rewriting the file.

#### Scenario: Multiple candidate files

- **WHEN** more than one candidate user configuration file exists with no unambiguous provider precedence contract
- **THEN** the registration is reported unavailable for review and no competing file is created

#### Scenario: Unsupported dialect

- **WHEN** the configuration uses a dialect Terminay cannot safely round-trip
- **THEN** the registration is reported unavailable and the file is not rewritten

### Requirement: MCP enablement switch

Settings SHALL contain an **Enable Terminay MCP server** switch. Disabling MCP SHALL stop accepting new requests, cancel or reject active requests, revoke live capabilities, and prevent new terminals from receiving one, and SHALL NOT remove provider registration. Re-enabling SHALL affect subsequently launched terminals and MAY issue fresh capabilities to eligible live terminals only when their exact canonical identity can be retained safely.

#### Scenario: Disabling MCP

- **WHEN** a user disables the MCP server
- **THEN** new requests are refused, active requests are cancelled or rejected, live capabilities are revoked, new terminals receive none, and provider registration remains installed

#### Scenario: Re-enabling MCP

- **WHEN** a user re-enables the MCP server
- **THEN** subsequently launched terminals receive capabilities, and live terminals receive fresh capabilities only where their exact canonical identity can be retained safely

### Requirement: MCP and agent status settings independence

MCP enablement SHALL be independent from **Agent status and sidebar**. Either feature SHALL be able to be enabled while the other is disabled, and changing one setting SHALL NOT mutate the other setting or its provider configuration.

#### Scenario: Independent settings combinations

- **WHEN** MCP and agent status are set to any of the four enabled and disabled combinations
- **THEN** each feature operates according to its own setting and neither mutates the other's setting or provider configuration

### Requirement: Terminal capability issuance

Each eligible terminal SHALL receive protected launch-environment values identifying the local control endpoint and a random per-terminal capability token. Child processes MAY inherit those values because they already execute with the calling terminal's shell authority, and Terminay SHALL explain this implication where MCP is enabled.

#### Scenario: Terminal launched with MCP enabled

- **WHEN** an eligible terminal is launched
- **THEN** it receives protected launch-environment values for the local control endpoint and a random per-terminal capability token

#### Scenario: Inheritance disclosure

- **WHEN** a user views the MCP enablement surface
- **THEN** Terminay explains that child processes inherit the terminal's capability values under the calling terminal's shell authority

### Requirement: Capability token scope and lifecycle

Presenting a token SHALL resolve to the immutable calling principal and its current canonical scope. The principal SHALL be a terminal, an agent chat, or a bot execution. A terminal’s scope SHALL be its project for a project terminal, or the workspace scope for a terminal in the automation terminal space. A chat’s scope SHALL be its reach, one project or the workspace; its token SHALL be revoked as the Chat capability requirement states. A bot execution’s scope SHALL be the workspace; its token SHALL be revoked as the Bot execution capability revocation requirement states. A project-scope token SHALL grant access only to terminal panels in that project and SHALL never enumerate project identity as an MCP tool concept. No token SHALL address another server. When its terminal moves to another project, or from the automation terminal space into a project, a token SHALL follow the terminal: from the moment of the move it SHALL resolve to the new project and not to the old one, with no instant in which it reaches both, and approvals, session grants, and in-flight requests made under the old scope SHALL end. A token SHALL be revoked when its terminal enters the automation terminal space, and SHALL be revoked on terminal exit, explicit revocation, server shutdown, or MCP disablement. A token SHALL NOT expire with time while its terminal runs. The server SHALL prune the capability of any terminal that is no longer running, when it starts and at least once a day. A token SHALL NOT be widened using a title, panel id, cwd, active tab, renderer state, process name, environment variable, or copied metadata.

#### Scenario: Terminal changes project

- **WHEN** a terminal holding a capability is moved to another project
- **THEN** a call presenting its token reaches the terminals of the new project and none of the old project

#### Scenario: Agent started after the move

- **WHEN** an agent is started in a terminal that was moved to another project
- **THEN** its inherited token resolves to the terminal's new project

#### Scenario: Per-scope state ends at a move

- **WHEN** a terminal is moved to another project while it holds approvals, session grants, or in-flight requests
- **THEN** those approvals and session grants end and those requests are cancelled

#### Scenario: Terminal exits

- **WHEN** a terminal exits, its capability is explicitly revoked, the server shuts down, or MCP is disabled
- **THEN** the token is revoked

#### Scenario: Long-running terminal

- **WHEN** a terminal has been running for several days
- **THEN** its token still resolves to that terminal and its scope

#### Scenario: Terminal ended without an exit event

- **WHEN** a capability's terminal is no longer running but its exit was never observed
- **THEN** the next prune revokes that capability

#### Scenario: Widening attempt

- **WHEN** a caller supplies a title, panel id, cwd, active tab, renderer state, process name, environment variable, or copied metadata to reach another scope
- **THEN** the token's scope is not widened

#### Scenario: Automation terminal moved into a project

- **WHEN** a terminal is moved from the automation terminal space into a project
- **THEN** its token resolves to that project with project scope and no longer has workspace reach

#### Scenario: Terminal moved into the automation space

- **WHEN** a project terminal is moved into the automation terminal space
- **THEN** its token is revoked

#### Scenario: Chat token resolves to its reach

- **WHEN** the agent of a chat with workspace reach presents its token
- **THEN** it resolves to that chat with workspace scope and no calling terminal

#### Scenario: Bot execution token resolves to the workspace

- **WHEN** the host presents the token of a bot execution
- **THEN** it resolves to that bot execution with workspace scope and no calling terminal

### Requirement: Token secrecy

Raw tokens SHALL be protected at rest and excluded from logs, snapshots, settings, client messages, diagnostics, and MCP results.

#### Scenario: Diagnostics captured

- **WHEN** logs, snapshots, settings, client messages, diagnostics, or MCP results are produced
- **THEN** they contain no raw capability token

### Requirement: Stdio adapter lifecycle

The stdio adapter SHALL start with the agent client and SHALL read its connection details from its launch environment. That environment is inherited from the terminal for a terminal agent, and supplied by the host in the MCP server entry for a chat's agent. It SHALL validate the endpoint and token before advertising tools and SHALL exit cleanly when stdin closes or authority is revoked.

#### Scenario: Adapter start

- **WHEN** the stdio adapter starts
- **THEN** it reads connection details from its launch environment and validates the endpoint and token before advertising tools

#### Scenario: Authority revoked

- **WHEN** stdin closes or the adapter's authority is revoked
- **THEN** the adapter exits cleanly

#### Scenario: Adapter started for a chat

- **WHEN** a chat's agent starts the Terminay MCP adapter from the host-supplied MCP server entry
- **THEN** the adapter validates the chat's token and advertises the Terminay tools

### Requirement: Bounded local control protocol

Control requests and responses SHALL be correlated, framed, size-bounded, and runtime-validated. Concurrency, output size, and pending waits SHALL be bounded. Request lifetime SHALL be bounded, except that while a request waits on a pending MCP approval its lifetime SHALL be bounded by that approval's lifecycle instead of a timer. Invalid tokens and malformed requests SHALL return bounded failures that do not reveal valid scopes. Cancellation SHALL reach the terminal operation or pending approval, and an aborted request SHALL NOT start a later backend mutation or publish a stale result.

#### Scenario: Malformed request

- **WHEN** a malformed or unauthenticated control request arrives
- **THEN** it returns a bounded failure that reveals no valid scopes

#### Scenario: Cancelled request

- **WHEN** a control request is cancelled
- **THEN** cancellation reaches the terminal operation and no later backend mutation starts and no stale result is published

#### Scenario: Request waiting on approval

- **WHEN** a request has waited on a pending approval longer than the ordinary request lifetime
- **THEN** it keeps waiting, and it ends only as the approval lifecycle defines

#### Scenario: Cancelled while awaiting approval

- **WHEN** a request waiting on a pending approval is cancelled
- **THEN** the approval is withdrawn from every client and the operation never runs, even if a user approves at the same moment

### Requirement: Explicit operation dispatch

The server SHALL dispatch validated operations through an explicit operation-to-handler table. Handlers SHALL receive immutable resolved scope and a cancellation signal and SHALL never receive the raw token. Unsupported operations SHALL return a stable unsupported error rather than falling through to a renderer or local fallback. Unexpected failures SHALL become bounded generic errors.

#### Scenario: Unsupported operation

- **WHEN** a request names an operation the server does not support
- **THEN** it returns a stable unsupported error with no renderer or local fallback

#### Scenario: Handler input

- **WHEN** a handler executes
- **THEN** it receives immutable resolved scope and a cancellation signal and not the raw token

### Requirement: Project-implicit tool surface

Terminay SHALL expose the following project-implicit tools:

- `get_mcp_capabilities` reports the MCP operations available to the caller.
- `list_terminals` lists terminal panels in scope with opaque handles, display names, state, and active status.
- `read_terminal` reads either a bounded lossless raw-output range or a bounded current terminal-presentation snapshot.
- `search_terminal` searches a bounded current text presentation snapshot and returns bounded matching visual-row context.
- `get_terminal_status` returns canonical activity, attention, cwd, and last-exit information.
- `write_terminal` writes exact validated text to one live terminal.
- `run_command` writes one command and submits it once as a paste followed by Enter, framed with bracketed paste only when the foreground program has enabled it.
- `open_terminal` creates one terminal in the same project. It takes an optional display name, an optional policy-valid cwd, and an optional shell profile id from `list_shell_profiles`. The terminal can optionally be placed beside a tab and optionally brought to the front on the agent's client.
- `close_terminal` ends one terminal and removes its tab, or, when asked, ends it and keeps its tab.
- `focus_terminal` shows one terminal's project, folder, and tab on the agent's client.
- `rename_terminal` changes one terminal's display title.
- `update_terminal` changes one terminal tab's icon, colour, note, and activity tracking.
- `split_terminal` creates exactly one new terminal beside a target terminal on the agent's client.
- `wait_for_idle` waits for bounded canonical terminal inactivity.
- `wait_for_command` waits for the next structured command completion and returns bounded exit information.
- `wait_for_attention` waits for the next canonical needs-attention signal.
- The view and folder tools of the MCP workspace view.

A shell profile given to `open_terminal` SHALL be resolved as the New Terminal action resolves a chosen profile, and an unknown or unavailable profile SHALL fail without creating a terminal. A tool SHALL report a view change only when the agent's client has applied it, and its result SHALL carry that client's layout afterwards.

#### Scenario: Listing terminals

- **WHEN** an agent calls `list_terminals`
- **THEN** it receives opaque handles, display names, state, and active status for terminal panels in scope

#### Scenario: Focusing a terminal

- **WHEN** an agent calls `focus_terminal`
- **THEN** the agent's client shows that terminal's project, folder, and tab in front, and no other client's view changes

#### Scenario: Splitting a terminal

- **WHEN** an agent calls `split_terminal` with `direction: "right"`
- **THEN** exactly one new terminal is created, the agent's client shows it in a new pane to the right of the target, and the result carries the new terminal's handle and the resulting layout

#### Scenario: Opening without taking focus

- **WHEN** an agent calls `open_terminal` without `focus`
- **THEN** the terminal is created and the tab in front on the agent's client is unchanged

#### Scenario: Opening and focusing

- **WHEN** an agent calls `open_terminal` with `focus: true`
- **THEN** the agent's client shows the new terminal in front, including when it is in another project or the automation space

#### Scenario: Opening with a shell profile

- **WHEN** an agent calls `open_terminal` with the id of a durable bash profile
- **THEN** the terminal launches with that profile

#### Scenario: Unknown shell profile

- **WHEN** an agent calls `open_terminal` with a profile id that does not exist
- **THEN** the call fails and no terminal is created

#### Scenario: Placement without a client

- **WHEN** an agent calls `split_terminal` and no agent's client is reachable
- **THEN** the terminal is still created, and the result reports `placed: false` with the reason instead of a layout

#### Scenario: Running a multiline command

- **WHEN** an agent calls `run_command` with multiline input and the foreground program has enabled bracketed paste
- **THEN** the command is written once using bracketed paste and submitted once

#### Scenario: Running a command where bracketed paste is off

- **WHEN** an agent calls `run_command` and the foreground program has not enabled bracketed paste
- **THEN** the command is written without bracketed-paste markers, each line break is sent as a carriage return, and the command is submitted with a final carriage return

#### Scenario: Leading assignment in a shell without bracketed paste

- **WHEN** an agent calls `run_command` with `X=1 sh -c 'echo $X'` in a shell that has not enabled bracketed paste
- **THEN** the shell reads the assignment as an assignment and prints `1`

### Requirement: Names are not identities

Tool names for terminals SHALL be conveniences and not identities. A tool SHALL resolve a terminal reference only as an opaque handle, so no name SHALL select a terminal or make a handle ambiguous. Tool results SHALL never expose capability tokens, filesystem secrets, other projects, or other server connections.

#### Scenario: Ambiguous terminal name

- **WHEN** a supplied terminal name matches more than one terminal
- **THEN** the call fails with `terminal_not_found` and no terminal is chosen

#### Scenario: A name is given as the terminal

- **WHEN** a caller supplies a terminal's display name where a handle is expected
- **THEN** the call fails with `terminal_not_found`, no terminal is chosen, nothing is written, and no approval is asked

#### Scenario: A terminal is named after another's handle

- **WHEN** one terminal's display name is another terminal's handle and a caller supplies that handle
- **THEN** the tool acts on the terminal the handle belongs to

### Requirement: Restored terminals in listings

`list_terminals` SHALL include in-scope restored terminal records even when no live activity record exists for them, and those records SHALL use the bounded idle and no-attention fallback rather than failing the complete listing.

#### Scenario: Restored terminal without activity state

- **WHEN** an in-scope restored terminal has no live activity record
- **THEN** it appears in the listing with the bounded idle and no-attention fallback and the listing succeeds

### Requirement: Two distinct output representations

Terminal output SHALL have two deliberately different MCP representations. A raw stream position SHALL be a non-negative byte position in the PTY-output stream and SHALL NOT be a screen-row, command, or presentation cursor. Presentation rows are stateful because cursor movement, erasure, wrapping, and resize can change an earlier row, so Terminay SHALL never represent a raw-stream range as an exact range of rendered rows.

#### Scenario: Raw range interpreted as rows

- **WHEN** a caller reads a raw-stream range
- **THEN** the response does not describe it as an exact range of rendered rows

### Requirement: Canonical stream positions

Every terminal SHALL expose `replay_from`, the first retained raw byte position, and `output_position`, the exclusive position after the most recently accepted output byte. They SHALL be canonical server-owned positions, scoped to one terminal session, and invalid after that session is gone.

#### Scenario: Session ends

- **WHEN** a terminal session is gone
- **THEN** its previously issued `replay_from` and `output_position` values are invalid

### Requirement: Raw output range reads

`read_terminal` with `format: "raw"` SHALL be the lossless cursor and pagination operation taking `{ terminal, format: "raw", after?: position, max_bytes?: integer }`. `after` SHALL mean the raw-stream position immediately after bytes the caller has already consumed and the returned range SHALL be `[from, next)`. Omitting `after` SHALL start at `replay_from`; supplying the preceding response's `next` SHALL continue without resending retained bytes. `after` greater than `output_position` SHALL be an invalid request. If `after` precedes `replay_from`, the response SHALL begin at `replay_from` and set `history_lost: true` and SHALL NOT silently substitute a tail while claiming the requested history was available.

#### Scenario: Continuing pagination

- **WHEN** a caller supplies the preceding response's `next` as `after`
- **THEN** the response continues from that position without resending retained bytes

#### Scenario: after beyond output_position

- **WHEN** `after` is greater than `output_position`
- **THEN** the request is invalid

#### Scenario: after precedes retained history

- **WHEN** `after` precedes `replay_from`
- **THEN** the response begins at `replay_from` and sets `history_lost: true`

#### Scenario: after omitted

- **WHEN** `after` is omitted
- **THEN** the response begins at `replay_from`

### Requirement: Raw response payload and fields

The raw payload SHALL be exact PTY bytes encoded as Base64 and SHALL NOT be a lossy decoded string. The response SHALL contain `terminal`, `format: "raw"`, `encoding: "base64"`, `output`, `from`, `next`, `replay_from`, `output_position`, `history_lost`, and `truncated_tail`. `truncated_tail` SHALL mean more retained raw output existed at the captured `output_position` than fits the requested response budget, with `next` remaining the exclusive position of the emitted bytes so the caller can page forward. A response with no available bytes SHALL have `from` equal to `next`. `history_lost` SHALL be distinct from pagination and from a presentation that was shortened to fit.

#### Scenario: Budget exceeded by retained output

- **WHEN** more retained raw output exists than fits the requested budget
- **THEN** `truncated_tail` is true and `next` is the exclusive position of the emitted bytes

#### Scenario: No bytes available

- **WHEN** no bytes are available to return
- **THEN** `from` equals `next`

### Requirement: Current presentation snapshot reads

`read_terminal` with `format: "text"` or `format: "ansi"` SHALL read the current canonical emulated terminal presentation including its bounded retained scrollback, not a raw-output delta, and SHALL reject `after`. `text` SHALL return plain visual rows from the current emulator, where a visual row is a single xterm buffer row at the snapshot geometry including a wrapped portion of a logical line, and row strings SHALL contain no terminal control sequences. `lines`, when present, SHALL select the most recent visual rows. `ansi` SHALL return an ANSI serialization of the same emulated presentation suitable for recreating that presentation and SHALL NOT be a decoding of raw PTY bytes. Both responses SHALL report the captured `output_position` and `dimensions` and SHALL state whether older presentation content was omitted to meet a row or payload budget.

#### Scenario: after supplied to a presentation read

- **WHEN** `after` is supplied with `format: "text"` or `format: "ansi"`
- **THEN** the request is rejected

#### Scenario: lines requested

- **WHEN** `lines` is supplied
- **THEN** the most recent visual rows are selected

#### Scenario: Presentation response fields

- **WHEN** a presentation snapshot is returned
- **THEN** it reports the captured `output_position`, `dimensions`, and whether older presentation content was omitted

### Requirement: Presentation snapshots are not transcripts

Presentation snapshots MAY contain rows already returned by an earlier snapshot because they describe a current screen state rather than an append-only transcript. Agents SHALL use raw ranges when they require cursor-based, non-repeating delivery.

#### Scenario: Repeated rows across snapshots

- **WHEN** two presentation snapshots are taken in sequence
- **THEN** rows may repeat between them without indicating an error

### Requirement: Output response budgets

All output operations SHALL take `max_bytes`, defaulting to 16 KiB, bounding the UTF-8 byte length of the returned representation — Base64 characters for `raw`, text rows for `text`, and serialized ANSI text for `ansi`. The public maximum SHALL be 64 KiB, reserving space below the control endpoint's 256 KiB response limit for JSON, result fields, and MCP framing. The implementation SHALL also measure the complete serialized control and MCP result and reduce the payload if necessary, so a valid output read never fails only because output is large.

#### Scenario: max_bytes omitted

- **WHEN** an output operation omits `max_bytes`
- **THEN** the 16 KiB default bounds the returned representation

#### Scenario: Large output requested

- **WHEN** a valid output read would exceed the serialized result limit
- **THEN** the payload is reduced and the read succeeds rather than failing because output is large

### Requirement: Truncation boundaries

Raw pagination SHALL select only complete emitted Base64 quanta and SHALL advance `next` by exactly the decoded raw bytes. Text and ANSI presentation reads SHALL omit whole oldest rows or a complete valid presentation fragment without splitting a UTF-8 character or terminal control sequence, and SHALL report `presentation_truncated: true`. ANSI reads SHALL omit oldest scrollback before dropping any active screen content. If the ANSI serialization cannot fit without scrollback, the read SHALL return plain display text from the newest occupied rows of the active screen, separated by CRLF and within the UTF-8 byte budget. The newest row SHALL contribute its longest complete UTF-8 suffix if it cannot fit whole. For ANSI reads, `dropped_bytes` SHALL report the reduction from the full retained ANSI serialization in UTF-8 bytes, and `dropped_rows` SHALL count wholly omitted normal scrollback rows and active screen rows, excluding unused trailing blank screen rows. Validation, authority, cancellation, and terminal-lifecycle failures SHALL remain errors. The no-size-failure rule SHALL apply only to a valid output payload.

#### Scenario: Presentation shortened to fit

- **WHEN** a text or ANSI read must shorten its result
- **THEN** it omits whole oldest rows or a complete valid fragment, never splits a UTF-8 character or control sequence, and reports `presentation_truncated: true`

#### Scenario: ANSI scrollback exceeds the budget

- **WHEN** the current ANSI screen fits the budget after omitting older scrollback
- **THEN** the result replays the current screen and includes any retained scrollback in its original order

#### Scenario: ANSI screen exceeds the budget

- **WHEN** the ANSI serialization still exceeds the budget with no scrollback
- **THEN** the result contains a replayable display text fragment from the newest active rows, or is empty if no complete character of the suffix fits

#### Scenario: Alternate screen fragment

- **WHEN** the active screen is the alternate buffer and the ANSI serialization cannot fit without scrollback
- **THEN** the fragment contains display text from the alternate buffer and omits the hidden normal buffer and terminal mode changes

#### Scenario: Authority failure on a read

- **WHEN** a read fails validation, authority, cancellation, or terminal lifecycle
- **THEN** it returns an error

### Requirement: Presentation search input

`search_terminal` SHALL be separate from `read_terminal` and SHALL search the current emulated text presentation, never raw bytes or ANSI source. Its input SHALL be `{ terminal, query, case_sensitive?, context_lines?, max_matches?, max_bytes? }`. `query` SHALL be a non-empty literal Unicode string and not a regular expression. Matching SHALL default to case-sensitive; when `case_sensitive: false`, matching SHALL use Unicode simple case folding. `context_lines` SHALL default to 2 and be capped at 20. `max_matches` SHALL default to 20 and be capped at 100.

#### Scenario: Regular expression supplied

- **WHEN** a caller supplies a query
- **THEN** it is matched as a literal Unicode string and not as a regular expression

#### Scenario: Case-insensitive search

- **WHEN** `case_sensitive: false` is supplied
- **THEN** matching uses Unicode simple case folding

#### Scenario: Caps exceeded

- **WHEN** `context_lines` above 20 or `max_matches` above 100 is requested
- **THEN** the values are capped at 20 and 100

### Requirement: Presentation search results

Search SHALL scan the entire bounded retained text presentation. `max_bytes` SHALL bound only the result (16 KiB default, 64 KiB maximum). Matches SHALL include row text and up to the requested surrounding visual rows, oldest match first. Search SHALL shorten context before omitting later matches. Row indexes SHALL identify one snapshot only and SHALL NOT be cursors. Search SHALL report `output_position`, `dimensions`, `matches_truncated`, and `presentation_truncated`.

#### Scenario: Large match set

- **WHEN** the match set would exceed the response budget
- **THEN** context is shortened before later matches are omitted and the budget is not exceeded

#### Scenario: Match ordering

- **WHEN** several rows match
- **THEN** matches are ordered from the oldest retained visual row to the newest with their requested context rows

#### Scenario: Match beyond the byte budget of a presentation read

- **WHEN** a retained visual row matches the query and fits in the search response budget, but would be outside a presentation read bounded by the same byte count
- **THEN** search returns that row when it fits in the ordered match set

#### Scenario: Response omits a match

- **WHEN** the byte or match-count limit omits a match after the entire retained presentation was available for search
- **THEN** `matches_truncated` is true and `presentation_truncated` is false

### Requirement: Terminal write boundary

Writes SHALL target an exact immutable terminal session, SHALL fail after exit or revocation, and SHALL pass through the same authorization, recording, activity, input-ordering, and backpressure boundaries as other non-interactive terminal input. Multiline commands SHALL use the terminal's established paste and submission semantics.

Both MCP hosts SHALL use the canonical terminal mode when submitting plain text with bracketed paste.

#### Scenario: Write after terminal exit

- **WHEN** a write targets a terminal that has exited or whose capability was revoked
- **THEN** the write fails

#### Scenario: Write passes canonical boundaries

- **WHEN** an MCP write is accepted
- **THEN** it traverses the same authorization, recording, activity, input-ordering, and backpressure boundaries as other non-interactive terminal input

#### Scenario: Text and submit with bracketed paste enabled

- **WHEN** a call uses `submit: true` with nonempty plain text and bracketed paste is enabled and the frame fits the terminal's per-write UTF-8 byte limit
- **THEN** the server sends the exact text in one authorized bracketed paste, then writes each named key and the final Enter separately, and reports all PTY bytes written including the frame

#### Scenario: Submitting a long prompt to a paste-aware composer

- **WHEN** one `write_terminal` call supplies a long prompt and `submit: true` to an idle Codex composer with bracketed paste enabled
- **THEN** the composer submits the prompt once, preserving each literal newline in the text

#### Scenario: Bracketed paste is unavailable

- **WHEN** bracketed paste is off or unknown or the text cannot be framed within the per-write limit
- **THEN** the call sends raw text followed by the requested key presses, subject to the usual input limits

#### Scenario: Raw text and explicit keys

- **WHEN** the caller sends text without `submit: true` or the text contains C0 or C1 controls or DEL other than tab, LF and CRLF
- **THEN** the call sends the validated text raw and each requested key separately

#### Scenario: Submitting an existing draft

- **WHEN** the caller requests `submit: true` with no text or named keys
- **THEN** the tool sends one Enter to the existing draft without a paste frame

#### Scenario: Cancelling after the body

- **WHEN** the call is cancelled before all requested key presses have been written
- **THEN** the server sends no remaining key presses and returns the cancellation error

### Requirement: run_command response contract

`run_command` SHALL return `{ terminal, command_id, from, submitted_bytes, submitted: true, bracketed }`. `command_id` SHALL uniquely identify the accepted MCP submission and SHALL NOT be a shell command identity, an activity event, or an exit status. `from` SHALL be the terminal's raw `output_position` captured immediately before the write is accepted and SHALL be a lower bound for observing output after submission rather than proof that bytes in a later raw range were produced by that command, because prompts, background jobs, and other writers can interleave. `submitted_bytes` SHALL be the exact number of PTY input bytes written, including the bracketed-paste wrapper when used and the submission carriage return. `bracketed` SHALL be `true` exactly when the command was framed with bracketed-paste markers, which SHALL happen only when the terminal's canonical emulator reports that the foreground program has enabled bracketed paste; when that state is unknown the command SHALL be sent unframed.

#### Scenario: Command submitted

- **WHEN** `run_command` accepts a submission
- **THEN** it returns `command_id`, the pre-write `output_position` as `from`, the exact `submitted_bytes` including any wrapper and the carriage return, `submitted: true`, and `bracketed`

#### Scenario: Interleaved output after submission

- **WHEN** a caller reads raw output from `from`
- **THEN** `from` is only a lower bound and the range may include prompts, background jobs, and other writers' output

#### Scenario: Bracketed paste state unknown

- **WHEN** `run_command` targets a terminal whose canonical emulator is unavailable
- **THEN** the command is sent without bracketed-paste markers and `bracketed` is `false`

### Requirement: Wait tool semantics

Wait tools SHALL observe canonical server-owned terminal activity and SHALL return on their matching condition, terminal exit, timeout, cancellation, capability revocation, or server shutdown. A renderer reload or disconnected client SHALL NOT interrupt a wait. `wait_for_command` SHALL observe the next host-supported structured command completion and SHALL NOT be correlated to `run_command.command_id`. Hosts lacking structured command-completion or attention observation SHALL report that fact before the operation is called rather than implying an exit status is available.

#### Scenario: Renderer reloads during a wait

- **WHEN** a renderer reloads or disconnects while a wait is pending
- **THEN** the wait is not interrupted

#### Scenario: Host without structured completion

- **WHEN** a host cannot observe structured command completion or attention
- **THEN** that fact is reported before the operation is called

#### Scenario: Wait terminated by revocation

- **WHEN** the capability is revoked or the server shuts down while a wait is pending
- **THEN** the wait returns

### Requirement: Bounded waits

A wait tool SHALL be bounded by its `timeout` in seconds, or else by the 900 second maximum, which the tool schema and the dispatcher enforce. When the bound elapses first, the wait SHALL return its not-reached result with `timedOut: true`, not an error. The request deadline SHALL NOT end a wait before its bound. Pending waits SHALL use a concurrency pool of their own.

#### Scenario: Timeout reached on a busy terminal

- **WHEN** `wait_for_idle` is called with `seconds: 30` and `timeout: 5` on a terminal that keeps printing
- **THEN** after 5 seconds it returns `idle: false` with `timedOut: true` and no error

#### Scenario: Quiet terminal before the timeout

- **WHEN** `wait_for_idle` is called with a `timeout` no shorter than `seconds` on a terminal that stays quiet
- **THEN** it returns `idle: true` with `timedOut: false`

#### Scenario: Not-reached results

- **WHEN** `wait_for_command` or `wait_for_attention` reaches its bound before its condition
- **THEN** it returns `completed: false` or `attention: false` with `timedOut: true`

#### Scenario: No timeout given

- **WHEN** a wait is called without `timeout`
- **THEN** it is bounded by the 900 second maximum

#### Scenario: Wait longer than the ordinary request deadline

- **WHEN** `wait_for_idle` is called with `seconds: 180`, or `wait_for_command` or `wait_for_attention` with `timeout: 600`
- **THEN** the ordinary request deadline does not end the request, and it returns the wait's own result

#### Scenario: Wait approved under Ask Permission

- **WHEN** Read Terminals is Ask Permission and the user approves a wait
- **THEN** the wait is still not ended by the ordinary request deadline before its bound

#### Scenario: A wait that never answers is still ended

- **WHEN** a wait's adapter has not answered by its bound plus the ordinary request deadline
- **THEN** the request ends with `timeout`

#### Scenario: Cancellation still wins

- **WHEN** the caller cancels a pending wait before its bound
- **THEN** it ends as cancelled, not as `timedOut: true`

#### Scenario: Wait above the maximum

- **WHEN** a wait is called with a `timeout` above 900 seconds, or `wait_for_idle` with `seconds` above 900
- **THEN** it is rejected and does not wait

#### Scenario: Pending waits do not starve other operations

- **WHEN** many waits are pending across connections
- **THEN** they are limited by a pool of their own, and ordinary operations still have their own concurrency slots

### Requirement: Capability reporting

`get_mcp_capabilities` SHALL always be available after capability validation. It SHALL return an adapter-global list of tool names. Each tool SHALL carry an `available` boolean and its effective permission as `allow`, `ask`, or `deny`. `available` SHALL account for the bound host, the calling principal, and the caller's reach. A tool that needs workspace reach SHALL be reported unavailable to a project-reach caller. The effective permission SHALL reflect the tool's group policy and any session grant the calling capability holds. Availability SHALL NOT be a property of an individual terminal row.

A tool unavailable for the bound host or the calling principal MAY remain in the MCP registration for a stable client surface. A caller SHALL be able to discover it through this result, and calls to it SHALL return `unsupported_op` without side effects. A call to a tool unavailable for the caller's reach SHALL return `out_of_scope` without side effects. A tool whose permission is `deny` SHALL remain in the registration and SHALL return `permission_denied` without side effects.

#### Scenario: Optional tool unavailable

- **WHEN** an optional tool is unavailable for the bound host
- **THEN** `get_mcp_capabilities` reports it unavailable and calling it returns `unsupported_op` with no side effects

#### Scenario: Permissions reported

- **WHEN** Full Automation Management is Ask Permission and the calling terminal holds no session grant
- **THEN** `get_mcp_capabilities` reports `create_automation` as available with permission `ask`

#### Scenario: Session grant reported

- **WHEN** the calling terminal holds a session grant for Full Automation Management
- **THEN** `get_mcp_capabilities` reports `create_automation` with permission `allow`

#### Scenario: Window tools reported to a chat

- **WHEN** a chat's agent calls `get_mcp_capabilities`
- **THEN** `show_window`, `close_window` and `list_windows` are reported unavailable

#### Scenario: Reach-filtered report

- **WHEN** an agent in a project terminal calls `get_mcp_capabilities`
- **THEN** `create_project`, `update_settings` and `open_workspace_window` are reported unavailable, and `update_project` and `list_projects` are reported available

### Requirement: Cross-host response conformance

Desktop and standalone-server adapters SHALL share required response fields and their meanings. For terminal listings and status the common contract SHALL include the opaque `terminal`, canonical `status`, `output_position`, and `replay_from`, and output and search responses SHALL additionally follow the format contracts. A host MAY add documented presentation metadata such as a display name, local launch cwd, activity, attention, active state, or host-specific status detail. Conformance SHALL assert the required common contract and prohibit conflicting meanings rather than requiring identical host-extension shapes.

#### Scenario: Desktop and standalone listings

- **WHEN** a Desktop adapter and a standalone-server adapter return terminal listings or status
- **THEN** both carry the opaque `terminal`, canonical `status`, `output_position`, and `replay_from` with the same meanings

#### Scenario: Host extension field

- **WHEN** a host adds documented presentation metadata
- **THEN** it is permitted provided it does not conflict with a required common field's meaning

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

### Requirement: MCP failure behaviour

Missing, changed, or invalid provider registration SHALL be reported without changing provider configuration. A missing local endpoint or inherited capability SHALL make the MCP adapter unavailable and SHALL NOT broaden scope or attempt network discovery. Closing or moving the calling terminal, disabling MCP, or restarting the server SHALL invalidate stale authority immediately. A renderer failure SHALL NOT redirect, authorize, or keep alive an MCP request. Provider registration MAY remain installed while the Terminay server is stopped or MCP is disabled, and the provider SHALL receive an ordinary bounded server startup or connection failure.

#### Scenario: Missing endpoint

- **WHEN** the local endpoint or inherited capability is missing
- **THEN** the MCP adapter reports unavailable without broadening scope or attempting network discovery

#### Scenario: Calling terminal moved

- **WHEN** the calling terminal is closed or moved, MCP is disabled, or the server restarts
- **THEN** stale authority is invalidated immediately

#### Scenario: Server stopped with registration installed

- **WHEN** an agent starts the Terminay MCP adapter while the server is stopped or MCP is disabled
- **THEN** the provider receives an ordinary bounded startup or connection failure

#### Scenario: Renderer failure during a request

- **WHEN** a renderer fails while an MCP request is in flight
- **THEN** the failure does not redirect, authorize, or keep alive the request

### Requirement: MCP verification coverage

Registrations SHALL install and uninstall independently while preserving unrelated provider configuration, and install, uninstall, enable, disable, and repair operations SHALL create no provider hooks and SHALL NOT mutate provider hook, trust, or agent-status configuration. An installed agent inside a Terminay terminal SHALL be able to list and control only sibling terminals in its exact canonical project, and a copied token, title, panel id, cwd, or terminal name SHALL NOT cross project or server boundaries. Reads SHALL work without an attached renderer and pending waits SHALL survive renderer reload. Writes SHALL use the canonical terminal input boundary including correct multiline command submission. Disablement, terminal exit, project transfer, and server shutdown SHALL revoke old capabilities and release pending waits. The local endpoint SHALL never listen on a network interface and SHALL reject malformed, oversized, unauthenticated, stale, and cross-scope requests. Packaged Desktop and standalone-server artifacts SHALL start the same bounded stdio MCP adapter using their supported runtime layout.

#### Scenario: Copied identifier

- **WHEN** a token, title, panel id, cwd, or terminal name is copied to another project or server
- **THEN** it does not grant access there

#### Scenario: Project transfer during a wait

- **WHEN** a terminal is transferred to another project while a wait is pending
- **THEN** the old capability is revoked and the pending wait is released

#### Scenario: Packaged artifacts

- **WHEN** the packaged Desktop or standalone-server artifact starts MCP
- **THEN** both start the same bounded stdio adapter using their supported runtime layout

#### Scenario: Hostile control request

- **WHEN** a malformed, oversized, unauthenticated, stale, or cross-scope control request arrives
- **THEN** it is rejected and the endpoint remains off any network interface

### Requirement: MCP non-goals

MCP SHALL NOT provide:

- provider hooks of any kind, agent lifecycle detection, Agents sidebar population, or terminal agent-status inference;
- cross-project control for a project-reach caller, or cross-server control for any caller;
- a public or remotely discoverable network MCP endpoint;
- any tool in the excluded set the MCP security boundaries name.

It SHALL NOT read or modify an agent CLI's own MCP server configuration beyond Terminay's own registration entry. It SHALL NOT establish trust based on terminal title, process name, cwd, active UI focus, or renderer state.

#### Scenario: Remote discovery attempted

- **WHEN** a remote party attempts to discover or reach the MCP endpoint over a network
- **THEN** no publicly discoverable network MCP endpoint exists

#### Scenario: Trust from terminal title

- **WHEN** a request presents a matching terminal title, process name, or cwd instead of a valid capability
- **THEN** no trust is established

#### Scenario: Agent's other MCP servers

- **WHEN** an agent CLI has other MCP servers configured
- **THEN** Terminay does not read, list, or change them

### Requirement: MCP eligibility on the server

MCP SHALL be available to every project on the server, because the server provides a proven server-local control transport for the sessions it owns. MCP SHALL NOT fall back to another machine or to a similarly named project or terminal.

#### Scenario: Project on the server

- **WHEN** a project on the server enables MCP
- **THEN** it is served through the proven server-local control transport

#### Scenario: Similarly named project or terminal

- **WHEN** a request names a project or terminal that merely resembles the scoped one
- **THEN** it is not served and no fallback to that project, terminal, or another machine occurs

### Requirement: One MCP socket per server and no cross-server addressing

Each Terminay Server SHALL expose its own MCP control socket and capability
tokens, and a client SHALL reach a server's MCP only over that server's own
connection. A server SHALL refuse a request naming a project, terminal, or
capability token issued by another server, and SHALL NEVER forward it. No socket,
token, or tool listing SHALL span attached servers.

#### Scenario: Two attached servers

- **WHEN** a window attaches two servers that both enable MCP
- **THEN** each server exposes its own socket and tokens, and neither lists the
  other's projects or terminals

#### Scenario: Token from another server

- **WHEN** a request presents a capability token issued by a different server
- **THEN** the request is refused and is not forwarded to the issuing server

#### Scenario: Colliding ids

- **WHEN** two attached servers hold a terminal with the same id and a request
  names that id
- **THEN** it resolves only on the server it was sent to

### Requirement: Workspace scope for automation terminals

Only a terminal in the automation terminal space, which Home shows, SHALL receive a workspace-scope capability. The server SHALL decide that from the terminal's canonical placement alone. A workspace-scope capability SHALL grant every project-scope tool, over the terminal panels of every project and of the automation terminal space on the owning server. It SHALL also grant the app-level tools that need workspace reach: projects, workspace windows, settings, shell profiles, cross-project terminal moves, and Home. With that scope:

- `list_terminals` and `list_projects` SHALL identify each project by an opaque project handle and its display title;
- `open_terminal` SHALL create the terminal in the automation terminal space, unless the caller names a project handle from a listing;
- every other tool SHALL address terminals, projects and windows only by the opaque handles those listings return.

A workspace scope SHALL NEVER grant anything the MCP security boundaries exclude. Every tool it grants SHALL be governed by the MCP permission policy exactly as a project scope's tools are.

#### Scenario: Script opens an agent terminal

- **WHEN** a scheduled script with a workspace-scope capability calls `open_terminal` without a project handle
- **THEN** the terminal is created in the automation terminal space and receives its own workspace-scope capability

#### Scenario: Script opens a terminal in a project

- **WHEN** a workspace-scope caller calls `open_terminal` with a project handle it obtained from `list_terminals`
- **THEN** the terminal is created in that project and receives a project-scope capability

#### Scenario: Home terminal creates a project

- **WHEN** an agent in a terminal the user opened under Home calls `create_project`, and the request is permitted
- **THEN** the project is created, and the agent can open terminals in it by its handle

#### Scenario: Project terminal cannot obtain workspace scope

- **WHEN** a process in a project terminal presents its own token, or copies an automation terminal's environment variables into a new shell inside the project terminal
- **THEN** its own token resolves only to its project, and a copied token remains bound to the automation terminal it was minted for and is revoked when that terminal exits

#### Scenario: Automation run asks to manage automations

- **WHEN** a process in an automation run terminal calls `create_automation` while Full Automation Management is Ask Permission
- **THEN** the run terminal's pane shows the approval prompt and nothing is created until a user allows it

### Requirement: Automation management tools

Terminay SHALL expose these automation tools:

- `list_automations` lists the owning server's automations, each with its id, name, enabled state, trigger, action kind, next scheduled run where there is one, and the most recent run's status, outcome and start time.
- `get_automation` returns one automation's full definition.
- `list_automation_runs` returns a bounded page of one automation's most recent runs, newest first.
- `create_automation` creates an automation.
- `update_automation` replaces one automation's name, trigger, action, or settings, and requires the revision the caller last read.
- `delete_automation` deletes one automation without stopping runs already in progress.
- `set_automation_enabled` enables or disables one automation.
- `run_automation` starts one run now.
- `stop_automation_run` stops one run in progress.
- `remove_automation_run` deletes one finished run from an automation's run log.
- `prune_automation_runs` removes an automation's finished runs that started more than a given number of whole days ago.
- `dismiss_missed_runs` clears the missed-schedule notice for one automation, or for all automations.

Automations are server-wide, so these tools SHALL address every automation on the owning server from both project-scope and workspace-scope capabilities. They SHALL NEVER address another server's automations. Definitions SHALL be validated exactly as automations saved from the Automations section are. Removing, pruning and dismissing SHALL follow the same rules as the Automations section: a run in progress is never removed, and dismissing runs nothing. They SHALL be audited with the MCP principal as the actor. `run_automation` for a subject-terminal action SHALL require a subject terminal handle that the caller could address with its own scope. A project-scope caller SHALL NEVER see the subject terminal, subject project, or output tail of a run whose subject lies outside its project; those fields SHALL be withheld from its results. Every automation tool SHALL be governed by the MCP permission policy.

#### Scenario: Agent schedules a script

- **WHEN** an agent in a project terminal calls `create_automation` with a daily 09:00 schedule that runs `~/bin/report.sh`, and the request is permitted
- **THEN** the automation is created on the owning server, appears in every client's Automations section, and the tool returns its id

#### Scenario: Stale update

- **WHEN** an agent calls `update_automation` with a revision older than the automation's current one
- **THEN** the update fails with a conflict and the automation is unchanged

#### Scenario: Run log from another project

- **WHEN** a project-scope caller lists the runs of an automation triggered by an agent finishing in a different project
- **THEN** the run outcomes and times are returned without the subject terminal, subject project, or output tail

#### Scenario: Subject terminal outside scope

- **WHEN** a project-scope caller calls `run_automation` for a write-text automation naming a terminal handle outside its project
- **THEN** the request is refused and nothing runs

#### Scenario: Pruning keeps a run in progress

- **WHEN** an agent calls `prune_automation_runs` with zero days while one run is in progress
- **THEN** every finished run is removed and the run in progress remains

#### Scenario: The newest run is the last run and the newest page

- **WHEN** an automation has five runs, its first run failed and its fifth run succeeded, and an agent lists its automations and calls `list_automation_runs` with a limit of 2
- **THEN** `list_automations` reports the fifth run's status, outcome and start time as `last_run`, and `list_automation_runs` returns the fifth and fourth runs, newest first

### Requirement: show_window offers the Terminay window

`show_window`'s description SHALL call what it opens a Terminay window, SHALL say to use it when the user asks to see something in a Terminay window and to show the user a file, an image or a preview, SHALL say that a local image is shown by embedding it in the document as a `data:` URI, and SHALL say it opens from a terminal. The descriptions of `close_window` and `list_windows` SHALL describe their subject as the Terminay windows that `show_window` or an MCP App opens.

#### Scenario: Show an image in a Terminay window

- **WHEN** an agent reads `show_window`'s description to show the user a PNG on disk "in a Terminay window"
- **THEN** it reads that `show_window` opens a Terminay window, that it shows files, images and previews, and that the image goes into the document as a `data:` URI

#### Scenario: Closing and listing Terminay windows

- **WHEN** an agent reads the descriptions of `close_window` and `list_windows`
- **THEN** each describes the Terminay windows that `show_window` or an MCP App opens

### Requirement: Terminay's other tools point to show_window

Among Terminay's own MCP tools, `open_file`'s description SHALL say it opens a viewer tab and SHALL name `show_window` for a floating preview. Each workspace window tool's description SHALL say a workspace window is a group of projects, not a Terminay window, and SHALL name `show_window`. No other Terminay tool's description SHALL use the phrase "Terminay window" except to say what is not one; a tool acting on the screen the agent talks from SHALL call it the Terminay view.

#### Scenario: open_file points to show_window

- **WHEN** an agent reads `open_file`'s description
- **THEN** it says the file opens in a viewer tab and names `show_window` for a floating preview

#### Scenario: Workspace windows are something else

- **WHEN** an agent reads the description of `list_workspace_windows`, `open_workspace_window`, `rename_workspace_window` or `close_workspace_window`
- **THEN** it says a workspace window is a group of projects, not a Terminay window, and names `show_window`

#### Scenario: The view tools name the Terminay view

- **WHEN** an agent lists Terminay's own MCP tools
- **THEN** `open_terminal`, `focus_terminal`, `split_terminal` and the view tools such as `get_layout` call the screen they act on the Terminay view, and no tool other than `show_window`, `close_window` and `list_windows` calls anything a Terminay window

### Requirement: Control endpoint socket placement

The control endpoint's Unix domain socket SHALL be placed inside the server's data directory whenever the socket's path there is within the platform's limit for a Unix socket path. When it is not, the socket SHALL be placed in a runtime directory outside the data directory: a directory whose name is derived from the data directory's path, inside the user's runtime directory where the platform provides one and the system temporary directory otherwise. The same data directory SHALL always resolve to the same socket path, so that a terminal launched before a restart can still reach the endpoint after it.

A runtime directory SHALL be used only when it is a directory, is not a symbolic link, is owned by the user the server runs as, and grants no access to any other user. The server SHALL create it with those properties when it does not exist. The server SHALL NOT use, repair, or replace a path that exists and fails any of those conditions.

The platform limit SHALL be measured in bytes of the encoded path, not characters.

#### Scenario: Data directory at an ordinary path

- **WHEN** the socket's path inside the data directory is within the platform limit
- **THEN** the socket is created inside the data directory and no runtime directory is created

#### Scenario: Data directory at a long path

- **WHEN** the socket's path inside the data directory exceeds the platform limit
- **THEN** the server starts, the socket is created in an owner-only runtime directory outside the data directory, and a terminal launched by that server reaches the endpoint

#### Scenario: Same data directory, same address

- **WHEN** a server whose socket is in a runtime directory is stopped and started again with the same data directory
- **THEN** the socket is at the same path as before

#### Scenario: Two data directories

- **WHEN** two servers run with different data directories whose socket paths both exceed the limit
- **THEN** each uses its own runtime directory and neither listens on the other's socket

#### Scenario: Runtime directory prepared by someone else

- **WHEN** the runtime directory's path already exists and is a symbolic link, is not a directory, is owned by another user, or grants access to another user
- **THEN** the server does not listen there and does not change that path

#### Scenario: Non-ASCII data directory

- **WHEN** the data directory's path contains multi-byte characters and its socket path is within the limit in characters but over it in bytes
- **THEN** the socket is placed in a runtime directory

### Requirement: Reporting a control endpoint that cannot be placed

When the control endpoint's socket cannot be placed, because the data directory's path is too long and no runtime directory is usable, the server SHALL say so in place of a general failure message. Desktop SHALL say it in its launch recovery state. A standalone server SHALL refuse to start, SHALL write the message to standard error, and SHALL exit with a non-zero status. The message SHALL state that the data directory's path is too long for a local socket, SHALL give the data directory's path, the length of the socket path, and the limit, and SHALL state that a shorter data directory resolves it. When a runtime directory was refused, the message SHALL name that directory and the reason. Desktop SHALL also record the failure in Desktop diagnostics. The message SHALL NOT include a capability token.

#### Scenario: No usable placement

- **WHEN** Desktop starts with a data directory whose socket path is too long and the runtime directory's path is also over the limit
- **THEN** the launch recovery state says the data directory's path is too long for a local socket, gives the path and the limit, and says to use a shorter data directory

#### Scenario: Runtime directory refused

- **WHEN** Desktop starts with a data directory whose socket path is too long and the runtime directory exists but is owned by another user
- **THEN** the launch recovery state names that directory and says it is not owned by the current user, and Desktop does not listen there

#### Scenario: Recorded for support

- **WHEN** the control endpoint cannot be placed
- **THEN** Desktop diagnostics hold a record of the failure with the paths and lengths involved and no capability token

#### Scenario: Standalone server with no usable placement

- **WHEN** a standalone server starts with a data root whose socket path is too long and no usable runtime directory
- **THEN** it writes the same explanation to standard error, does not start serving, and exits with a non-zero status

### Requirement: Terminal names over MCP

`rename_terminal` SHALL set the terminal's named title, which is displayed in place of any program title. `list_terminals` SHALL report each terminal's displayed title as its display name, whether that is a named title, a program title, or a default name. A display name SHALL NOT identify a terminal to any tool; tools SHALL address terminals by opaque handle only.

#### Scenario: Renaming over a program title

- **WHEN** an agent calls `rename_terminal` on a terminal showing a program title
- **THEN** the tab shows the name the agent gave, and later program title sequences do not change it

#### Scenario: Listing a terminal with a program title

- **WHEN** an agent calls `list_terminals` and a terminal in scope has a program title and no named title
- **THEN** that terminal's display name is the program title

#### Scenario: Program title matching another terminal's name

- **WHEN** a program sets its title to another terminal's display name and an agent addresses a terminal by handle
- **THEN** the tool acts on the terminal the handle names

### Requirement: Chat capability

The server SHALL mint exactly one capability for each provider session of an agent chat whose reach is a project or the workspace. It SHALL mint none for a chat with reach `none`. Only the server's agent chat service SHALL be able to obtain a chat capability. A chat capability SHALL have no calling terminal, and its scope SHALL be the chat's reach: one project's scope, or the workspace scope of the owning server. With workspace scope it SHALL grant the same tools as a workspace-scope terminal capability, under the same addressing rules, and `open_terminal` without a project handle SHALL create the terminal in the automation terminal space. With project scope it SHALL grant what a project-scope terminal capability grants in that project, and `open_terminal` SHALL create the terminal in that project. Tools that need a calling terminal, namely the app window tools, SHALL be reported unavailable to a chat capability and SHALL return `unsupported_op` without side effects. A chat capability SHALL be revoked when its provider session ends for any reason, when the chat is cleared or closed, on MCP disablement, and on server shutdown. No client message, terminal, extension or MCP caller SHALL be able to request, copy into effect or widen a chat capability.

#### Scenario: Workspace chat lists terminals across projects

- **WHEN** a chat with workspace reach calls `list_terminals` on a server with two projects and an automation run
- **THEN** it receives the terminals of both projects and of the automation terminal space, each with an opaque project handle and display title

#### Scenario: Chat calls show_window

- **WHEN** a chat's agent calls `show_window`
- **THEN** it receives `unsupported_op` and no window opens

#### Scenario: Session ends

- **WHEN** a chat's provider session ends
- **THEN** its capability is revoked, and a later request presenting it fails without revealing any scope

#### Scenario: Terminal cannot obtain chat reach

- **WHEN** a process in a project terminal presents its own token or tries to obtain a chat capability
- **THEN** its token resolves only to its project and no chat capability is issued

### Requirement: Notification tools

Terminay SHALL expose three notification tools:

- `send_notification` SHALL take a body of at most 280 characters, an optional title of at most 80 characters and an optional category, add a notification to the calling terminal, and return its opaque handle. Given the handle of a notification the calling terminal sent, it SHALL replace that notification's title and body in place and add no second notification.
- `list_notifications` SHALL return the published notifications of terminals the caller can address, each with an opaque handle, its kind, its category, its title and body, and its terminal's handle. The result SHALL be bounded.
- `dismiss_notification` SHALL remove one notification by handle. The handle is one the calling terminal received from `send_notification`, or one `list_notifications` returned to the caller.

The tools SHALL address only notifications that belong to a terminal. `list_notifications` SHALL NOT return a bot notification, whatever the caller's reach, and no handle SHALL resolve to one.

Dismissing a notification that came from terminal activity SHALL acknowledge its terminal exactly as a user's dismissal from the Notifications list does. Dismissing a sent notification SHALL remove it for every client. A handle SHALL resolve only for a notification of a terminal the caller can address. A workspace-reach caller can therefore dismiss any terminal notification on its server, and a project-reach caller only those of its own project.

`send_notification` SHALL need a calling terminal. `list_notifications` and `dismiss_notification` SHALL NOT need one. All three SHALL be operations of the local control endpoint, dispatched with the resolved scope of the capability that called, so that any process holding that capability can call them and the stdio adapter only presents them as tools. The owning terminal of a sent notification SHALL be resolved from the capability and SHALL NOT be a parameter. The tools' descriptions SHALL tell the agent the following:

- a sent notification is shown to the user only if it is still present after a short settle period;
- a sent notification is removed when the user interacts with the terminal, including within that period.

#### Scenario: Sending a notification

- **WHEN** an agent calls `send_notification` with the title `Review ready` and the body `Three files changed`
- **THEN** a notification with that text is added to the calling terminal and the call returns its handle

#### Scenario: Updating a notification

- **WHEN** an agent calls `send_notification` with the handle of a notification it sent and a new body
- **THEN** the same notification carries the new body and no second notification is added

#### Scenario: Dismissing a notification

- **WHEN** an agent calls `dismiss_notification` with the handle of a notification it sent
- **THEN** that notification is removed for every client

#### Scenario: Sent and dismissed quickly

- **WHEN** an agent calls `send_notification` and then `dismiss_notification` with its handle two seconds later
- **THEN** no client is ever shown that notification

#### Scenario: Pixel clears an agent-finished notification

- **WHEN** Pixel lists notifications and dismisses an agent-finished notification of a terminal in project "web"
- **THEN** that terminal is acknowledged on every client and its tab dot clears

#### Scenario: Handle from another terminal

- **WHEN** an agent in project "api" calls `dismiss_notification` with a handle of a notification belonging to a terminal in project "web"
- **THEN** the call fails as not found and no notification is removed

#### Scenario: A terminal's activity notification

- **WHEN** an agent calls `dismiss_notification` with the handle `list_notifications` gave it for its own terminal's agent-finished notification
- **THEN** that terminal is acknowledged and the notification is removed for every client

#### Scenario: Called over the socket without an MCP client

- **WHEN** a process in a terminal sends the send-notification operation to the control endpoint with that terminal's capability
- **THEN** a notification is added to that terminal exactly as the tool adds one

#### Scenario: Body too long

- **WHEN** an agent calls `send_notification` with a body over 280 characters
- **THEN** the call fails with a bounded error and no notification is added

#### Scenario: Bot notifications are not listed

- **WHEN** the bot Bird's notification is published and a workspace-reach caller calls `list_notifications`
- **THEN** the result holds no entry for Bird

#### Scenario: A bot notification's id is not a handle

- **WHEN** a workspace-reach caller passes the id of Bird's notification to `dismiss_notification`
- **THEN** the call fails as not found and Bird's notification remains

### Requirement: Terminal metadata and project moves

`update_terminal` SHALL change one terminal tab's icon, colour, note, and whether its activity is tracked. It SHALL apply them as the tab editor does, and every client SHALL observe the change. Both reaches SHALL be able to use it for any terminal they can address. `move_terminal_to_project` SHALL move one terminal to another project, through the same server-committed move a user's drag uses. The terminal SHALL keep its PTY and scrollback. It SHALL leave its old project's identity behind and take one in the target project, while its MCP handle stays the same. The result SHALL carry that handle. After the move, the terminal SHALL NOT be addressable by any caller whose reach covers the old project but not the target project. It SHALL require workspace reach and SHALL fail with `out_of_scope` for project reach. Neither tool SHALL move a terminal into or out of the automation terminal space.

#### Scenario: Agent notes what a tab is for

- **WHEN** an agent calls `update_terminal` with a note and an icon for a terminal in its project
- **THEN** every client shows that tab with the new icon and note

#### Scenario: Moving a terminal between projects

- **WHEN** a workspace-reach caller calls `move_terminal_to_project` for a running terminal
- **THEN** the terminal appears in the target project with its output intact, the result carries the same handle it had before the move, and a caller in the old project gets `terminal_not_found` for that handle

#### Scenario: Project terminal moves a terminal out

- **WHEN** an agent in a project terminal calls `move_terminal_to_project`
- **THEN** the call fails with `out_of_scope` and nothing moves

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

### Requirement: Bot relay UTF-8 frames

The `terminay` and `terminay_bot` relays SHALL preserve Unicode in both directions and cap each forwarded frame at 131072 UTF-8 bytes including its envelope and newline. If forwarding a bounded message would exceed the limit, the call SHALL receive a bounded JSON-RPC error with its original ID if the error fits. Oversized frames without a correlatable call SHALL be discarded. The connection SHALL remain usable.

#### Scenario: Large Unicode tool result

- **WHEN** the host sends a tool result containing accented text, Cyrillic, box-drawing characters and emoji that fits the relay limit
- **THEN** the agent receives the original text and can make another call on the same connection

#### Scenario: Large Unicode tool request

- **WHEN** the agent sends a request with Unicode text and the authenticated relay frame fits the limit
- **THEN** the host receives the original text and the relay stays connected

#### Scenario: Request exceeds the forwarding limit

- **WHEN** a complete request fits the receiving hop's limit but its forwarding envelope exceeds the byte budget
- **THEN** that request gets a JSON-RPC error with its own ID and the next call can complete on the same connection

#### Scenario: Response exceeds the forwarding limit

- **WHEN** the host sends a bounded response that exceeds the byte budget when re-encoded for the adapter
- **THEN** the agent receives a size error for that response's ID if the error fits, and its next call can complete

#### Scenario: Notification exceeds the forwarding limit

- **WHEN** a notification fits the receiving hop's limit but exceeds the budget when forwarded
- **THEN** the relay path discards the notification without replying and the next call can complete on the same connection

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

### Requirement: Bot relay cancellation releases its request slot

When its MCP session cancels an outstanding request, the bot relay SHALL release that request's reservation on the originating adapter connection even without a response. The per-connection request limit and duplicate-ID check SHALL continue to apply to live requests.

#### Scenario: An adapter cancels an outstanding call

- **WHEN** an adapter cancels an outstanding call on its Terminay MCP session and the session sends no reply for that call
- **THEN** the relay makes one request slot available on that connection and keeps the reservations for its other live requests

#### Scenario: Other calls stay live after cancellation

- **WHEN** an adapter submits a duplicate ID for a call that remains live after a cancellation
- **THEN** the relay refuses the duplicate

#### Scenario: A notification does not cancel a live call

- **WHEN** a notification is malformed or names no outstanding call on its adapter connection
- **THEN** the relay retains the reservations for all live calls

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

### Requirement: The OpenCode registration never holds a terminal's capability

The OpenCode MCP install target SHALL NOT write a `TERMINAY_CONTROL_TOKEN` or `TERMINAY_CONTROL_SOCKET` value into opencode's user configuration; a terminal's capability SHALL reach the Terminay MCP server only through the environment the server process inherits from that terminal. When a `terminay` entry, in `mcp` or in `mcp.servers`, carries either variable in its `environment`, even as an empty string, registration status SHALL report the entry as changed, whatever the other entry holds.

#### Scenario: A persisted token is reported

- **WHEN** the `terminay` entry in opencode's configuration carries `TERMINAY_CONTROL_TOKEN` in its `environment`
- **THEN** the OpenCode target reports the registration as changed, without showing the token

#### Scenario: A persisted token in the servers layout is reported

- **WHEN** the `terminay` entry sits under `mcp.servers` and carries `TERMINAY_CONTROL_TOKEN`
- **THEN** the OpenCode target reports the registration as changed

#### Scenario: Install never writes a capability

- **WHEN** Terminay registers with OpenCode and the MCP server command it is given carries `TERMINAY_CONTROL_TOKEN` or `TERMINAY_CONTROL_SOCKET`
- **THEN** the written `terminay` entry carries neither

### Requirement: Install and repair remove a persisted terminal capability

When the user installs, repairs or removes the OpenCode registration and a `terminay` entry, in `mcp` or in `mcp.servers`, carries `TERMINAY_CONTROL_TOKEN` or `TERMINAY_CONTROL_SOCKET` in its `environment`, the target SHALL remove those variables, dropping `environment` when nothing else is left in it, even when it otherwise refuses to change the entry. Apart from that removal and the registration itself, the file SHALL stay unchanged. A `mcp.servers` entry SHALL otherwise be left as it is: after the removal the action SHALL succeed with a message that the layout still needs review, and status SHALL then report the entry as unavailable. No value of either variable SHALL appear in any message, status or log.

#### Scenario: Install removes a persisted token

- **WHEN** the user installs the OpenCode registration and an otherwise matching `terminay` entry carries `TERMINAY_CONTROL_TOKEN`
- **THEN** the written configuration has no `TERMINAY_CONTROL_TOKEN`, other configuration is preserved, and status reports installed

#### Scenario: Repair of a servers-layout entry

- **WHEN** the user repairs a `mcp.servers.terminay` entry carrying `TERMINAY_CONTROL_SOCKET` and `TERMINAY_CONTROL_TOKEN`
- **THEN** both are removed, `environment` is dropped, the action reports that the layout still needs review, and status reports unavailable

#### Scenario: Other environment is kept

- **WHEN** the entry's `environment` also holds `ELECTRON_RUN_AS_NODE`
- **THEN** that variable stays

#### Scenario: Both layouts at once

- **WHEN** opencode's configuration has a `mcp.servers.terminay` entry without a capability and a `mcp.terminay` entry carrying `TERMINAY_CONTROL_TOKEN`
- **THEN** status reports changed, and install removes the token from `mcp.terminay` and reports that the `mcp.servers` layout still needs review

#### Scenario: Removing a registration that carries a capability

- **WHEN** the user removes the OpenCode registration and its entry matches Terminay's apart from a persisted `TERMINAY_CONTROL_TOKEN`
- **THEN** the entry is removed; an entry that differs otherwise is refused but loses the token

### Requirement: Provider compatibility results come from their assertions

The isolated provider compatibility test SHALL pass or fail on its
compatibility assertions alone. Before removing its scratch directory it SHALL
end the processes working or holding files inside that directory, and SHALL
retry the removal a bounded number of times. A cleanup that still cannot
finish SHALL produce a warning naming the directory and the error, and SHALL
NOT fail the test.

#### Scenario: A client's leftover child is still writing at cleanup

- **WHEN** every compatibility assertion has passed and a process started by a
  client keeps writing inside the scratch directory while cleanup runs, with
  its working directory inside the scratch directory
- **THEN** cleanup ends that process, removes the scratch directory, and the
  test passes

#### Scenario: The scratch directory cannot be removed

- **WHEN** every compatibility assertion has passed and the scratch directory
  still cannot be removed after the retries
- **THEN** the test prints a warning naming the directory and the error, and
  passes

#### Scenario: Process inspection is unavailable

- **WHEN** the host has no process table to inspect, or reading or signalling a
  process fails
- **THEN** cleanup skips that process and still attempts the removal without
  failing

#### Scenario: Unrelated processes are left alone

- **WHEN** cleanup runs while other processes work in a sibling directory that
  shares the scratch directory's path prefix
- **THEN** those processes are not signalled, and neither is the test's own
  process nor PID 1

#### Scenario: An assertion fails

- **WHEN** a compatibility assertion fails and cleanup then cannot remove the
  scratch directory
- **THEN** the test fails with that assertion's message

### Requirement: Closing a terminal

`close_terminal` SHALL take an optional boolean `keep_tab`, `false` when left out, and SHALL end the target terminal's session. With `keep_tab` false it SHALL then remove the terminal's tab from the workspace, without the close protection a person closing the tab meets and without needing the agent's client. With `keep_tab` true the tab SHALL stay, showing the terminal's last output marked as ended, as any ended terminal's tab does. Its result SHALL be `{ terminal, closed: true, tab_kept }`, where `tab_kept` says whether a tab for the terminal still shows.

#### Scenario: Closing removes the tab

- **WHEN** an agent calls `close_terminal` without `keep_tab` on a running terminal
- **THEN** the terminal's session ends, its tab disappears from every client, the result has `tab_kept: false`, and once its process has exited the terminal is no longer listed by `list_terminals`

#### Scenario: Closing a busy terminal without close protection

- **WHEN** an agent calls `close_terminal` on a terminal running a foreground program that closing the tab by hand would ask about
- **THEN** no close-protection prompt is shown, the session ends, and the tab is removed

#### Scenario: MCP permission still applies

- **WHEN** `close_terminal` is set to Ask Permission and an agent calls it
- **THEN** the approval prompt says whether the tab will be kept or removed, and nothing happens until the user approves

#### Scenario: Closing with no client reachable

- **WHEN** a headless bot calls `close_terminal` and no agent's client is reachable
- **THEN** the session ends and the tab is removed

#### Scenario: Keeping the tab for audit

- **WHEN** an agent calls `close_terminal` with `keep_tab: true`
- **THEN** the terminal's session ends, its tab stays open showing its last output marked as ended, the terminal is still listed and readable, and the result has `tab_kept: true`

#### Scenario: Cleaning up a kept tab later

- **WHEN** an agent calls `close_terminal` without `keep_tab` on a terminal the server still lists whose session already ended and whose tab still shows
- **THEN** the tab is removed and the result has `tab_kept: false`

#### Scenario: A terminal with no tab

- **WHEN** an agent calls `close_terminal`, with or without `keep_tab`, on a terminal that has no tab
- **THEN** the session ends and the result has `closed: true` and `tab_kept: false`

#### Scenario: The tab is closed meanwhile

- **WHEN** a client closes the terminal's tab while `close_terminal` is ending the session
- **THEN** the call succeeds with `tab_kept: false`

#### Scenario: An invalid keep_tab

- **WHEN** an agent calls `close_terminal` with a `keep_tab` that is not a boolean
- **THEN** the call fails with `bad_request`, and neither the session nor the tab changes

#### Scenario: A terminal outside the caller's scope

- **WHEN** an agent calls `close_terminal` on a terminal its capability does not reach
- **THEN** the call fails, and neither the session nor the tab changes

#### Scenario: The session cannot be ended

- **WHEN** an agent calls `close_terminal` and ending the session fails
- **THEN** the call fails and the tab stays in place

#### Scenario: The tab cannot be removed

- **WHEN** the session ends but the workspace refuses to remove the tab
- **THEN** the call fails with an error saying the terminal ended and its tab could not be removed

### Requirement: App window tools take content of any size

Terminay SHALL expose three tools that act on the calling terminal's app windows. `show_window` SHALL take a title of at most 80 characters and an HTML document of any size, open an agent-authored window in the calling terminal, and return the new window's opaque handle; given the handle of an existing agent-authored window of the calling terminal, it SHALL replace that window's title and content in place and restore it. `show_window` SHALL return as soon as the server has created or replaced the window, and SHALL NOT wait for any client to fetch, load or show its content. `close_window` SHALL close one window of the calling terminal by handle. `list_windows` SHALL return the calling terminal's windows with handle, title, source, and open or minimised state. A window handle SHALL be valid only for the terminal that owns the window.

The tools' descriptions SHALL tell the agent that the HTML may use inline and `https` resources, that a document and its data have no size limit, and that the document may send a message back through the provided script interface.

#### Scenario: Hello world

- **WHEN** an agent calls `show_window` with the title "Hello" and an HTML document containing a heading
- **THEN** a window titled "Hello" opens in the calling terminal showing the heading, and the call returns its handle

#### Scenario: Updating a window

- **WHEN** an agent calls `show_window` with the handle of a window it opened and new HTML
- **THEN** the same window shows the new content and no second window is created

#### Scenario: A document of several megabytes

- **WHEN** an agent calls `show_window` with a 3 MB HTML document that inlines an image as a `data:` URI
- **THEN** a window opens with that document unchanged, and the call returns its handle

#### Scenario: Replacing a window with a large document

- **WHEN** an agent calls `show_window` with the handle of a window it opened, a 3 MB document and 256 KiB of data
- **THEN** the same window holds the new document and data

#### Scenario: No client is fetching the window

- **WHEN** an agent calls `show_window` with a large document while no client is connected to fetch it
- **THEN** the call returns the window's handle once the window exists, without waiting for any client

#### Scenario: Handle from another terminal

- **WHEN** an agent calls `close_window` with a handle that belongs to another terminal
- **THEN** the call fails as not found and no window closes

#### Scenario: Listing windows

- **WHEN** an agent calls `list_windows` in a terminal with one agent-authored window and one MCP App window
- **THEN** it receives both, each with its handle, title, source, and state

### Requirement: show_window loads a document of any size from a file and carries data

`show_window` SHALL take its HTML document either inline as `html` or as `html_file`, the absolute path of a file, and SHALL refuse a call that gives both or neither. For `html_file` the stdio adapter SHALL read the file itself, in the agent's own process tree and with the agent's own filesystem authority, from the file it opened and checked, and SHALL send its contents as the document; the path SHALL NEVER be sent to, or opened by, the Terminay Server. The adapter SHALL read only a regular file, of any size, that is valid UTF-8, and SHALL otherwise fail the call with a bounded error that names the reason and not the file's contents. The contents of the file SHALL NEVER appear in the tool's result.

`show_window` SHALL also take an optional `data`, a JSON value of any size, stored on the window record for the view to read. Replacing a window's content SHALL replace its data. The tool's description SHALL tell the agent that a saved document with `data` avoids writing the document out again, and how the document reads the data.

#### Scenario: A saved questionnaire

- **WHEN** an agent calls `show_window` with a title, `html_file` naming a saved questionnaire document, and `data` holding three questions
- **THEN** a window opens showing that document with those three questions, and the call returns its handle without the document's contents

#### Scenario: A large image page

- **WHEN** an agent calls `show_window` with an `html_file` of about 3 MB that inlines a 2.2 MB PNG
- **THEN** a window opens showing that page, and the call returns its handle

#### Scenario: Large data

- **WHEN** an agent calls `show_window` with a small document and `data` of 256 KiB when serialised
- **THEN** a window opens whose document reads that whole value as its data

#### Scenario: Both html and html_file

- **WHEN** an agent calls `show_window` with both `html` and `html_file`
- **THEN** the call fails with a bounded error and no window is created

#### Scenario: File missing

- **WHEN** an agent calls `show_window` with an `html_file` that does not exist
- **THEN** the call fails with a not-found error and no window is created

#### Scenario: Not a regular file

- **WHEN** an agent calls `show_window` with an `html_file` that names a directory, a device, or a named pipe
- **THEN** the call fails with a bounded error, nothing is read from it, and no window is created

#### Scenario: Not UTF-8

- **WHEN** an agent calls `show_window` with an `html_file` that is not valid UTF-8
- **THEN** the call fails with a bounded error that does not contain the file's contents, and no window is created

#### Scenario: The server never sees the path

- **WHEN** an agent calls `show_window` with `html_file`
- **THEN** the request the adapter sends to the Terminay Server carries the document and no path

### Requirement: show_window sends large content to the server in parts

The stdio adapter SHALL send a document or serialised `data` larger than 256 Ki characters to the Terminay Server as consecutive parts of at most 256 Ki characters, each its own control request through an internal operation that is not offered to the agent as a tool, and SHALL then open or replace the window by naming what it sent. Content that fits in one part SHALL travel in the `show_window` request itself.

#### Scenario: A document sent in parts

- **WHEN** an agent calls `show_window` with a 3 MB document
- **THEN** the adapter sends it as parts of at most 256 Ki characters, each in its own control request, and the window shows the whole document unchanged

#### Scenario: Small content travels inline

- **WHEN** an agent calls `show_window` with a 2 KiB document and small data
- **THEN** the adapter sends one `show_window` request carrying both, and no parts

#### Scenario: Large data sent in parts

- **WHEN** an agent calls `show_window` with data that serialises to 1 MiB
- **THEN** the data is sent in parts and the document reads the whole value

### Requirement: Parts of a window's content belong to one terminal

Parts SHALL be accepted only from a capability with a calling terminal, and only from one whose App windows permission is not Never allow; sending a part SHALL NOT ask the user anything, and the `show_window` request that uses the parts SHALL be subject to the App windows permission as any other. Parts SHALL be usable only by a `show_window` request from the same terminal in the same project, SHALL be used at most once, and a part SHALL be appended only to parts its own terminal sent. Parts that no request uses SHALL be discarded 60 seconds after their terminal last sent a part, except while a `show_window` request naming them waits for the user's approval; such parts SHALL take no further part. A terminal SHALL hold at most four sets of parts: past that its oldest set no request waits on SHALL be discarded, and when every set is in use the new part SHALL be refused with `limit_exceeded`. What one terminal and the whole server keep waiting SHALL be bounded, and a part past either bound SHALL be refused with `limit_exceeded`. Sending a part SHALL NOT consume model context a window left for the agent.

#### Scenario: Parts waiting on approval

- **WHEN** a `show_window` request naming a set of parts waits for the user's approval, and its terminal sends more parts to that set and starts four more sets
- **THEN** the added parts are refused, the set is kept, and the window the user approves shows exactly what they were asked about

#### Scenario: Too much waiting

- **WHEN** a terminal sends parts past what it may keep waiting
- **THEN** the part is refused with `limit_exceeded` and the parts already kept are unchanged

#### Scenario: No calling terminal

- **WHEN** a chat's capability sends a part
- **THEN** it fails as unsupported and nothing is kept

#### Scenario: Never allow

- **WHEN** a terminal whose App windows permission is Never allow sends a part
- **THEN** it fails as permission denied and nothing is kept

#### Scenario: Parts from another terminal

- **WHEN** a `show_window` request, or a further part, names parts sent from a different terminal's capability
- **THEN** it fails as not found and no window is created

#### Scenario: Parts used twice

- **WHEN** a second `show_window` request names parts an earlier request already used
- **THEN** it fails as not found

#### Scenario: Abandoned parts

- **WHEN** parts are sent and no `show_window` request uses them for 60 seconds
- **THEN** the server discards them

#### Scenario: Approval takes longer than a minute

- **WHEN** App windows is Ask permission and the user approves a `show_window` request naming parts two minutes after it was made
- **THEN** the window opens with the whole document

#### Scenario: Data that is not JSON

- **WHEN** a `show_window` request names data parts that do not join into valid JSON
- **THEN** it fails with a bounded error and no window is created

#### Scenario: Model context survives sending parts

- **WHEN** a window left model context for the agent and the agent then shows a large document
- **THEN** the context is attached to the `show_window` result, not lost on a part

### Requirement: User-wide registration contract for each client

Terminay SHALL register each client in its supported user-wide scope so the adapter is available to agents launched from any Terminay project. Claude Code SHALL use the `terminay` entry in `mcpServers` in `~/.claude.json`. Codex SHALL use the `[mcp_servers.terminay]` table in `~/.codex/config.toml`, including an `env_vars` whitelist for the inherited `TERMINAY_CONTROL_SOCKET` and `TERMINAY_CONTROL_TOKEN` capability variables. Cursor CLI SHALL use the `terminay` entry in `mcpServers` in `~/.cursor/mcp.json`, shared with Cursor's user-level MCP configuration. Antigravity CLI SHALL use the `terminay` entry in `mcpServers` in its user-level MCP configuration `~/.gemini/config/mcp_config.json`, the file `agy mcp` manages, retaining Antigravity's normal tool permission policy and touching no other file under `~/.gemini/`. Grok SHALL use the `[mcp_servers.terminay]` table in `~/.grok/config.toml`, or `$GROK_HOME/config.toml` when that environment variable is set, without a Codex-style `env_vars` whitelist because Grok stdio MCP children inherit the terminal environment. OpenCode SHALL use the `terminay` local server in `mcp` in the active stable user configuration under `~/.config/opencode/`, using a command array and no trust or permission override.

#### Scenario: Codex registration

- **WHEN** Terminay registers with Codex
- **THEN** it writes the `[mcp_servers.terminay]` table in `~/.codex/config.toml` with an `env_vars` whitelist for `TERMINAY_CONTROL_SOCKET` and `TERMINAY_CONTROL_TOKEN`

#### Scenario: Grok registration with GROK_HOME

- **WHEN** `$GROK_HOME` is set
- **THEN** Terminay writes the `[mcp_servers.terminay]` table in `$GROK_HOME/config.toml`

#### Scenario: OpenCode registration

- **WHEN** Terminay registers with OpenCode
- **THEN** it writes the `terminay` local server in `mcp` under `~/.config/opencode/` using a command array and no trust or permission override

#### Scenario: Antigravity registration

- **WHEN** Terminay registers with Antigravity CLI
- **THEN** it writes the `terminay` entry in `mcpServers` in `~/.gemini/config/mcp_config.json`, `agy mcp list` reports it enabled, and no other file under `~/.gemini/` is created or changed

#### Scenario: Antigravity permission policy

- **WHEN** an agy session started in a Terminay terminal calls a Terminay tool
- **THEN** agy applies its normal tool permission policy and Terminay's own MCP permission policy decides the operation

### Requirement: TOML registration keeps the client configuration loadable

For Codex and Grok, Terminay SHALL find its entry by the key path `mcp_servers.terminay` however a table header spells it. Uninstall SHALL remove that table and all its sub-tables. Terminay SHALL NOT write a file that does not parse as TOML.

#### Scenario: Uninstall with sub-tables

- **WHEN** `~/.codex/config.toml` holds Terminay's entry and `[mcp_servers.terminay.tools.list_terminals]`, before or after it, and the user uninstalls
- **THEN** both tables are removed and every other table and string is kept

#### Scenario: Sub-tables with no entry

- **WHEN** only `mcp_servers.terminay.*` tables remain, launching nothing, and uninstall runs
- **THEN** they are removed

#### Scenario: Header with a comment or quoted key

- **WHEN** an otherwise current entry's header is `[mcp_servers."terminay"]` or ends in a `#` comment
- **THEN** it counts as installed, and installing adds no second table

#### Scenario: Replacing an entry with sub-tables

- **WHEN** the user replaces an entry that has `.env` and `.tools` sub-tables with one that sets `env`
- **THEN** `env` is defined once and the `.tools` sub-tables are kept

#### Scenario: Result would not parse

- **WHEN** installing or uninstalling in `$GROK_HOME/config.toml` would produce invalid TOML
- **THEN** the file is left unchanged and the action reports the reason

### Requirement: An unreadable TOML registration is reported, not rewritten

For Codex and Grok, a file that does not parse for any reason but a repeated entry table, or that defines `mcp_servers.terminay` with inline or dotted keys or an array of tables, SHALL be reported as `unavailable`. The message SHALL NOT quote the file's contents.

#### Scenario: Duplicated table

- **WHEN** the file holds two `[mcp_servers.terminay]` tables
- **THEN** the entry is reported changed, uninstall removes it only if every copy is current, and an explicit replace leaves one table

#### Scenario: Inline entry

- **WHEN** the server is defined as `terminay = { ... }` under `[mcp_servers]`
- **THEN** the client is reported `unavailable` and uninstall does not report it removed

### Requirement: A sent notification's category

`send_notification` SHALL take an optional category: `info`, `success`, `warning`, `error`, `run-passed` or `run-failed`, where a run is a CI run, build or automation. A notification sent without one SHALL be `info`. Replacing a notification by handle SHALL replace its category only when one is given. Any other value, including a category Terminay gives its own notifications, SHALL fail at the control endpoint with a bounded error and add or change no notification. The tool's description SHALL say what each is for.

#### Scenario: Sending a failed deploy

- **WHEN** an agent calls `send_notification` with the body `Rolled back` and the category `error`
- **THEN** the published notification carries the category `error` and `list_notifications` returns it

#### Scenario: A CI run that failed

- **WHEN** an agent calls `send_notification` with the category `run-failed`
- **THEN** its row shows the run icon in the failed colour

#### Scenario: No category

- **WHEN** an agent calls `send_notification` with only a body
- **THEN** the notification's category is `info`

#### Scenario: A category that is Terminay's own

- **WHEN** an agent calls `send_notification` with the category `update`
- **THEN** the call fails with a bounded error and no notification is added

#### Scenario: Updating keeps the category

- **WHEN** an agent replaces the body of a notification it sent as `warning` and gives no category
- **THEN** the notification is still `warning`

#### Scenario: Updating the category

- **WHEN** an agent replaces a notification it sent as `warning`, giving the category `success`
- **THEN** the notification is `success`

#### Scenario: A value that is no category

- **WHEN** a process sends `send_notification` straight to the control endpoint with the category `urgent`, or with a number
- **THEN** the call fails with a bounded error and no notification is added

#### Scenario: Listing an agent's notification

- **WHEN** a caller lists an agent-finished notification
- **THEN** it has the category `agent`
