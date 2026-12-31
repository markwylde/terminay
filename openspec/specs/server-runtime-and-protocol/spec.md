# server-runtime-and-protocol Specification

## Purpose

`terminay-server` is the authoritative Terminay runtime that owns terminal sessions, workspace state, privileged project services, persistence, pairing, and client authorization, and exposes them through one versioned application protocol carried over transport-neutral authenticated connections.

## Requirements

### Requirement: Single server runtime in two deployment modes

The same `terminay-server` runtime SHALL run either embedded and supervised by Terminay Desktop for the default **Local** connection, or as a standalone headless process on a workstation, VPS, dedicated machine, or another computer. The same build SHALL run in both modes, and server-core SHALL NOT import Electron.

#### Scenario: Embedded mode

- **WHEN** Terminay Desktop starts
- **THEN** it starts one embedded server before opening the default workspace window

#### Scenario: Headless mode

- **WHEN** `terminay-server` is started on a headless host
- **THEN** it runs without Electron, a display server, or a browser

### Requirement: Servers bundle their own workspace UI

Every server SHALL bundle the complete responsive Terminay workspace UI built from the same source as the desktop experience, together with the application-protocol client matching that server. A browser connection SHALL run the UI version shipped with the server it opened, which is that session's primary connection, rather than an independently deployed workspace build.

#### Scenario: Connecting to a server

- **WHEN** a browser host opens a server as its primary connection
- **THEN** it runs that server's bundled workspace UI and matching application-protocol client

#### Scenario: Direct session URL

- **WHEN** a user opens a server's session URL directly
- **THEN** the exact UI bundle shipped by that server is installed and run

### Requirement: A standalone artifact carries a servable workspace UI

A standalone server artifact SHALL contain the server-served workspace UI — the same bundle an embedded server hands its renderer — including the entry file the hosted UI archive loader reads. The Desktop renderer bundle is a different artifact with a different entry and SHALL NOT be staged in its place.

Building an artifact whose staged UI cannot satisfy the hosted archive loader SHALL fail, naming the missing entry, and probing an already-built artifact whose UI cannot SHALL fail the same way. A published artifact that cannot serve a workspace to a paired device is not a releasable artifact, and neither the build nor the probe may pass one.

#### Scenario: The staged UI carries the hosted entry

- **WHEN** a standalone artifact is built
- **THEN** its `ui/` directory contains the entry the hosted UI archive loader reads
- **AND** that entry is the server-served workspace UI, not the Desktop renderer bundle

#### Scenario: A UI without the hosted entry fails the build

- **WHEN** the staged UI has no hosted archive entry
- **THEN** the build fails and names the entry it looked for

#### Scenario: A built artifact is probed for a servable UI

- **WHEN** a built artifact is probed
- **THEN** the probe fails unless its `ui/` directory carries the hosted archive entry

### Requirement: A server without a renderer directory says so

A standalone server configured to expose itself SHALL treat a missing renderer directory as a configuration failure rather than serving a placeholder workspace. A device that pairs successfully and then receives a page with no workspace in it cannot tell a broken server from a broken network, and the server is the only party that knows which.

#### Scenario: Exposed with no renderer directory

- **WHEN** a server is exposed and no renderer directory is configured
- **THEN** it reports that its workspace UI is not configured, rather than serving a placeholder to a paired device

#### Scenario: Renderer directory present

- **WHEN** a renderer directory is configured and carries the hosted entry
- **THEN** a paired device receives that workspace UI

### Requirement: Session entry is distinct from the connection manager

The complete server-owned session entry SHALL be a separate artifact from the `app.terminay.com` connection manager. Embedded and standalone servers SHALL publish the session entry in their signed UI-bundle manifest and SHALL NOT point that manifest at the manager entry.

#### Scenario: Opening a pairing link

- **WHEN** a user opens a pairing link
- **THEN** enrollment and the workspace open from the server's own session entry while the public manager remains a small application-protocol-blind bootstrap

### Requirement: Declared contract gates across components

Hosted bootstrap, signaling, Desktop, and web releases SHALL publish one declared set of current contracts. A component whose required contract does not validate SHALL fail before pairing, profile persistence, bundle launch, or application connection. No adapter SHALL translate between application protocol, bootstrap, transport, bundle, or host-bridge contracts.

#### Scenario: Non-matching contract

- **WHEN** a required contract version does not match at connection time
- **THEN** the attempt fails with a typed, component-specific error before connection state is committed

### Requirement: Embedded local server composition and isolation

The embedded composition boundary SHALL accept a host-injected platform path snapshot and privileged service factory, and the server runtime SHALL NOT call Electron path APIs. The embedded server SHALL use a dedicated data directory and the same canonical repositories as standalone mode, and SHALL NOT import or depend on an Electron-owned workspace store.

#### Scenario: Path resolution

- **WHEN** the embedded server resolves platform paths
- **THEN** it uses the host-injected path snapshot rather than Electron path APIs

#### Scenario: Embedded storage

- **WHEN** the embedded server persists canonical state
- **THEN** it writes to its dedicated data directory through the same canonical repositories used in standalone mode

### Requirement: Embedded server transport and bootstrap credential

The embedded server SHALL accept only Desktop's private authenticated local byte transport until the user explicitly exposes a remote route, and embedded startup SHALL NOT require or publish a network listener. Desktop SHALL receive readiness, private endpoint metadata, server identity, and a short-lived bootstrap credential through a private parent/child channel, and SHALL keep that credential in a private local-transport context only.

#### Scenario: Embedded startup

- **WHEN** the embedded server starts
- **THEN** it accepts only Desktop's private authenticated local byte transport and opens no network listener

#### Scenario: Credential handling

- **WHEN** Desktop receives the bootstrap credential
- **THEN** the credential is never copied into connection profiles, host state, logs, or normal readiness diagnostics

#### Scenario: Restart lease

- **WHEN** the embedded server restarts
- **THEN** it releases the old endpoint and data-root lease before claiming fresh readiness

### Requirement: Embedded server supervision

Closing or reloading an individual renderer SHALL NOT terminate PTYs. Desktop SHALL supervise unexpected server exit and present recovery rather than silently starting a second authority over the same data directory.

#### Scenario: Renderer reload

- **WHEN** a renderer window is closed or reloaded
- **THEN** running PTYs continue

#### Scenario: Unexpected server exit

- **WHEN** the embedded server exits unexpectedly
- **THEN** Desktop presents recovery and does not start a second authority over the same data directory

### Requirement: Standalone server operation

The standalone foreground command SHALL report readiness and a clear data and log location. The pairing command SHALL ask the running server, through the owner-only socket inside its data root, for its live pairing handoff and SHALL print a short-lived secure pairing URL for each active exposure mode; every device that opens one MUST be approved on the host with the match code. The pairing command SHALL fail with a clear message when no server owns the data root. The runtime SHALL handle `SIGINT` and `SIGTERM` with bounded graceful shutdown that finalizes recordings, closes clients, and terminates or preserves child processes according to the session-lifetime policy. Unsupported native dependencies SHALL fail during startup with actionable platform and architecture guidance.

#### Scenario: Foreground start

- **WHEN** the standalone server starts in the foreground
- **THEN** it emits a bounded readiness record naming the data and log locations

#### Scenario: Pairing command

- **WHEN** the operator runs the pairing command against a data root a live server owns
- **THEN** the printed pairing URL belongs to a room that server has registered, or is registering while signaling cannot be reached
- **AND** a device that opens it reaches that server's approval queue and requires explicit approval

#### Scenario: Pairing command with no running server

- **WHEN** the operator runs the pairing command and no server owns the data root
- **THEN** the command fails with a message that names the missing server and prints no pairing material

#### Scenario: Termination signal

- **WHEN** the process receives `SIGINT` or `SIGTERM`
- **THEN** it performs bounded graceful shutdown, finalizing recordings and closing clients

#### Scenario: Unsupported native dependency

- **WHEN** a required native dependency is unsupported on the host
- **THEN** startup fails with actionable platform and architecture guidance

### Requirement: Live pairing lookup over the data-root socket

The running standalone server SHALL answer a `pairing` request on the owner-only data-root socket with its current pairing handoff for each enabled exposure mode: the pairing URL, its expiry, the exposure mode, and the server id. A request MAY ask for a fresh room, in which case the server SHALL rotate the pairing room without disturbing live peers or reconnect availability. The response SHALL contain no host key, device record, or application credential beyond the URL fragment, and the socket SHALL remain unreachable from any network listener.

#### Scenario: Current handoff

- **WHEN** an owner of the data root sends a `pairing` request
- **THEN** the response lists one live pairing URL per enabled exposure mode with its expiry

#### Scenario: Fresh room requested

- **WHEN** the request asks for a fresh room
- **THEN** a replacement room is registered and its URL returned
- **AND** live connections and reconnect registration are unchanged

#### Scenario: Exposure disabled

- **WHEN** no exposure mode is enabled
- **THEN** the response says so and carries no pairing URL

### Requirement: Standalone configuration and diagnostics

The foreground entry SHALL accept explicit `--data-root`, `--server-id`, `--endpoint`, `--log-sink`, `--ui-bundle`, `--app-server`, `--session-server`, `--expose`, and `--direct-origin` values with corresponding `TERMINAY_*` environment variables as fallbacks, and command-line values SHALL take precedence over environment values. `--app-server` SHALL name the connection-manager origin that hosted pairing links point at and SHALL default to `https://app.terminay.com`. `--session-server` SHALL name the session-origin template from which the server provisions its session origin. The template contains `<session>` once, in its leftmost label, and SHALL default to `https://<session>.terminay.com`. `--expose` SHALL accept `hosted`, `direct`, `hosted,direct`, or `off` and SHALL default to `off`. `--direct-origin` SHALL name the advertised HTTPS origin of the server's own signaling listener and SHALL be required when `direct` exposure is enabled. `--version` SHALL be diagnostic only. `--status` SHALL report phase, identity, version, runtime mode, enabled exposure modes, and configured-resource metadata without workspace names, paths, terminal data, device records, or secrets. Health and version diagnostics SHALL similarly expose no workspace, terminal, device, or secret content. For every protocol connection that the server fails or that closes, it SHALL write one JSON line to stderr and the configured log sink naming the route (`hosted` or `local`), the close class, and the queued byte and frame counts, and nothing that identifies the client, its address, or the connection's content.

#### Scenario: Conflicting configuration sources

- **WHEN** both a command-line value and its `TERMINAY_*` environment variable are supplied
- **THEN** the command-line value takes precedence

#### Scenario: Direct exposure without an origin

- **WHEN** `--expose` includes `direct` and no `--direct-origin` is configured
- **THEN** startup fails before any listener opens and names the missing option

#### Scenario: Invalid hosted endpoints

- **WHEN** `--app-server` or `--session-server` breaks the hosted-endpoint rules
- **THEN** startup fails before any listener opens and names the offending option

#### Scenario: Status output

- **WHEN** `--status` is invoked
- **THEN** the output contains only redacted phase, identity, version, runtime-mode, exposure-mode, and configured-resource metadata

#### Scenario: Readiness output

- **WHEN** a normal foreground start emits readiness
- **THEN** the local operator output may identify configured paths, the bound protocol endpoint, and one short-lived pairing handoff per active exposure mode

#### Scenario: A protocol connection ends

- **WHEN** a hosted or local protocol connection is failed by the server or closes
- **THEN** one `server-connection` record names its route, close class, and queued bytes and frames
- **AND** it carries no client identity, address, or protocol payload

### Requirement: Supported runtime matrix

Terminay Desktop SHALL support macOS 13 Ventura or newer on Apple silicon through an arm64 DMG, 64-bit GNU/Linux on x64 through an AppImage, and Windows 10 22H2 or Windows 11 on x64 through a per-user NSIS installer. Terminay Server SHALL support 64-bit GNU/Linux on x64 and arm64 through self-contained archives that contain the pinned Node runtime, server code, matching responsive UI, and target-native dependencies, and SHALL require no system Node, npm, compiler, display server, or browser. Supported GNU/Linux hosts, for Desktop and Server alike, SHALL provide a glibc userspace of version 2.31 or newer, such as Debian 11, Ubuntu 20.04, or anything newer. Windows Desktop SHALL require no WSL, Node, npm, compiler, or Git to start terminals. macOS x64, Linux arm64 Desktop, Windows on ARM, standalone macOS and Windows Server, and Alpine/musl Linux are outside the supported matrix.

#### Scenario: Installing the standalone archive

- **WHEN** an operator installs a standalone server archive on a supported Linux host
- **THEN** the server runs without a system Node, npm, compiler, display server, or browser

#### Scenario: Desktop on the oldest supported glibc

- **WHEN** the Desktop AppImage runs on an x64 host whose glibc is 2.31
- **THEN** it starts terminals

#### Scenario: Desktop on a newer distribution than the build

- **WHEN** the Desktop AppImage runs on a host whose glibc is newer than any runner it could have been built on
- **THEN** it starts terminals

#### Scenario: Desktop on a clean Windows machine

- **WHEN** a user installs `Terminay-Windows-<version>-Setup.exe` on Windows 10 22H2 or Windows 11 x64 with no WSL, Node, or Git installed
- **THEN** Terminay starts and opens a terminal in the system default shell

#### Scenario: Unsupported platform

- **WHEN** the runtime is used on a platform outside the supported matrix
- **THEN** it is not covered by this contract

#### Scenario: Desktop on the oldest supported macOS

- **WHEN** the Desktop DMG is installed on an Apple silicon Mac running macOS 13
- **THEN** it launches and starts terminals

### Requirement: Release packaging validation

Release packaging SHALL publish, for every tagged release, one self-contained server archive per supported Linux architecture, named `terminay-server-<version>-linux-<arch>.tar.gz`, together with a SHA-256 sidecar and an Ed25519 signature over the archive bytes made with the release signing key. Release packaging SHALL validate the standalone distribution manifest, pinned Node engine, required CLI entrypoints, payload hashes, native architecture of the bundled Node and `node-pty`, and absence of Electron imports before publication. Native OS, architecture, and ABI probes SHALL remain release evidence. Native standalone release jobs SHALL establish a version-controlled checkout before building or probing the archive, and runner evidence SHALL be valid only when it binds the probed bytes to the checked-out commit and proves that worktree clean. A `main` prerelease SHALL be rebuilt with the same archives, sidecars, and signatures on every merge to `main`, and its assets SHALL be replaced so a reader sees either the previous complete set or the new complete set.

#### Scenario: Tagged release assets

- **WHEN** a release tag is published
- **THEN** the release carries a linux-x64 and a linux-arm64 server archive, each with a matching SHA-256 sidecar and Ed25519 signature

#### Scenario: Electron import in a server payload

- **WHEN** packaging detects an Electron import in the standalone payload
- **THEN** publication fails

#### Scenario: Architecture mismatch

- **WHEN** the bundled Node binary or `node-pty` addon does not match the archive's declared architecture
- **THEN** publication fails

#### Scenario: Rolling main prerelease

- **WHEN** a commit lands on `main`
- **THEN** the `main` prerelease is rebuilt with archives whose manifests record that commit

#### Scenario: Release evidence

- **WHEN** a native release job records probe evidence
- **THEN** the evidence binds the probed bytes to the checked-out commit and proves the worktree clean

### Requirement: Deterministic artifact manifest verification

Standalone packaging SHALL emit a deterministic `artifact-manifest.json` containing the package version, release channel (`tag` or `main`), built commit, target architecture, pinned Node engine, the exact `terminay-server` and `terminay-mcp` entrypoint paths, SHA-256 payload hashes, and provenance pointers. The verification script SHALL re-hash a candidate payload and fail on missing files, changed or additional executable bins, tampering, unsafe manifest paths, or Electron imports. This SHALL be a pre-release integrity check; signatures, notarization, and native release certification remain separate gates.

#### Scenario: Tampered payload

- **WHEN** a candidate payload's re-hashed contents do not match the manifest
- **THEN** verification fails

#### Scenario: Unexpected executable bin

- **WHEN** a candidate payload adds or changes an executable bin relative to the manifest
- **THEN** verification fails

#### Scenario: Channel and revision recorded

- **WHEN** an archive is built for a tag or for `main`
- **THEN** its manifest records the channel, the version, the commit, and the architecture

### Requirement: Release artifact build graph

Release artifact builds SHALL work from their narrow workspace entry points through the repository dependency graph, and a server-core task SHALL first materialize every public workspace package it imports, including the Extension API. Runtime staging SHALL accept the pinned npm major's exact single-result JSON shape, including npm 12's package-name map and singleton metadata arrays, and SHALL fail closed on missing, multiple, or malformed results.

#### Scenario: Malformed staging result

- **WHEN** runtime staging receives a missing, multiple, or malformed npm result
- **THEN** staging fails closed

#### Scenario: Server-core build

- **WHEN** a server-core artifact task runs
- **THEN** it first materializes every public workspace package it imports, including the Extension API

### Requirement: Terminal runtime CI and dependency normalization

CI SHALL exercise node-pty through the canonical server-core terminal authority on native x64 and arm64 runners. Desktop packaging SHALL prove its extracted `@terminay/server` dependency closure and SHALL contain no separate Electron PTY child artifact. A clean dependency install SHALL normalize the executable mode of node-pty's platform `spawn-helper`, bounded to that named helper inside the installed node-pty package, and the normalization SHALL be idempotent.

#### Scenario: Fresh dependency install

- **WHEN** a clean dependency install completes
- **THEN** the node-pty platform `spawn-helper` executable mode is normalized before development, tests, or artifact staging, and repeating the normalization changes nothing further

#### Scenario: Desktop packaging

- **WHEN** Desktop is packaged
- **THEN** it proves its extracted `@terminay/server` dependency closure and contains no separate Electron PTY child artifact

### Requirement: Build cache and task graph

Repository builds SHALL use one dependency-aware task graph in which a package build consumes the declared builds of its workspace dependencies instead of recursively rebuilding them. The development command SHALL run that full graph so workspace compiles and generated Desktop artifacts restore from cache, then stage packed built-ins and launch Electron against those files, without starting a watcher or hot-module server. Every built-in extension SHALL expose a cacheable compile task, and extension artifact staging SHALL materialize those tasks through the same graph before packing the verified release payload. Only declared reproducible build outputs SHALL be cacheable; linting, type checking, and tests SHALL execute for every CI run. Trusted CI and developer builds SHALL use the authenticated internal cache with artifact signature verification, and that cache SHALL hold disposable derived artifacts only.

#### Scenario: Running the development command

- **WHEN** the development command runs
- **THEN** workspace compiles and generated Desktop artifacts restore from cache, packed built-ins are staged, and Electron launches against those files with no watcher or hot-module server

#### Scenario: Cache miss

- **WHEN** the build cache misses
- **THEN** a complete correct build is produced, and no source, credentials, or runtime state are stored in the cache

#### Scenario: Lint and test tasks

- **WHEN** a CI run executes
- **THEN** linting, type checking, and tests run rather than restoring from cache

### Requirement: Stable server identity

A server SHALL have a stable random identity distinct from its mutable display name, network address, pairing room, or connection label. Reinstall, import, and data-directory cloning SHALL NOT accidentally advertise two live authorities with one identity, and identity rotation SHALL be explicit.

#### Scenario: Renaming a server

- **WHEN** a server's display name, address, or connection label changes
- **THEN** its stable identity is unchanged

#### Scenario: Cloned data directory

- **WHEN** a data directory is cloned or imported
- **THEN** two live authorities are not advertised under one identity without an explicit identity rotation

### Requirement: Server data root

Workspace state, settings, macros, registered device public keys, audit events, extension packages, receipts and data, and service metadata SHALL live under one documented server data root. Workspace and project files and configured recording directories SHALL remain at their user-selected filesystem locations.

#### Scenario: Locating canonical state

- **WHEN** an operator inspects a server installation
- **THEN** all canonical server-owned state is found under the documented data root

#### Scenario: User-selected locations

- **WHEN** a project root or recording directory is configured
- **THEN** its files remain at the user-selected filesystem location rather than moving into the data root

### Requirement: Settings repository and vault as server-owned services

Both runtime modes SHALL compose the revisioned settings repository and server vault as server-owned services. Runtime health and diagnostics MAY report settings revisions and vault lock and configuration metadata but SHALL never report secret values. Secret bytes SHALL be available only to a privileged server callback used by automation or provider adapters.

#### Scenario: Diagnostics including vault state

- **WHEN** runtime diagnostics report vault state
- **THEN** they include lock and configuration metadata only, never secret values

#### Scenario: Automation resolving a secret

- **WHEN** automation or a provider adapter needs a secret
- **THEN** the secret bytes are delivered only to the privileged server callback

### Requirement: Canonical state durability

Writes that define canonical state SHALL be transactional or atomically replaceable, schema-versioned, and recoverable after interruption. The storage implementation SHALL remain behind a repository boundary supporting atomic multi-object commits, revision lookup, bounded concurrent access, integrity checks, and recoverable backups.

#### Scenario: Interrupted write

- **WHEN** a canonical state write is interrupted
- **THEN** the state is recoverable and no partially applied write is presented as committed

#### Scenario: Multi-object mutation

- **WHEN** a mutation spans multiple canonical objects
- **THEN** it commits atomically

### Requirement: Versioned application protocol

Terminay SHALL use one versioned application protocol above every transport as the canonical client/server contract across local and remote connections. It SHALL carry a supported version range rather than a single version, and SHALL express features as versioned capability strings such as `workspace.v1`, `terminal.v1`, `files.v1`, `git.v1`, `agents.v1`, `settings.v1`, and `language.v1`. Every registered operation SHALL belong to exactly one declared capability. The handshake SHALL negotiate both: the client hello SHALL carry the client's supported protocol range and its required and optional capability sets, and the server hello SHALL answer with its protocol version, server version, stable server identity, client identity, authorization scope, and declared capability set. It SHALL include correlated commands and responses with runtime-validated payloads; revisioned workspace snapshots and ordered mutation events; resumable terminal output with per-session sequence positions and bounded snapshots; read-scoped `language.capabilities`, `language.completion`, `language.hover`, and `language.definition` queries; typed activity, agent, file-watch, settings, recording, connection, and `language.diagnostics` events; bounded binary transfer for files, previews, recordings, dictation audio, and server-bundled assets; and cancellation, deadlines, backpressure, and explicit resource limits.

#### Scenario: Opening a connection

- **WHEN** a client opens an application connection
- **THEN** the client hello carries its supported protocol range and required and optional capabilities, and the server hello answers with the protocol version, server version, stable server identity, client identity, authorization scope, and declared capability set

#### Scenario: Invalid command payload

- **WHEN** a command payload fails runtime validation
- **THEN** the command is rejected at the server boundary

#### Scenario: Resuming terminal output

- **WHEN** a client resubscribes to a terminal session with a sequence position
- **THEN** output resumes from that position with a bounded snapshot

#### Scenario: Every operation belongs to a capability

- **WHEN** an operation is registered on the server
- **THEN** it belongs to exactly one declared capability string

#### Scenario: Language operations and events

- **WHEN** a client uses language intelligence
- **THEN** it does so through the protocol's read-scoped `language.capabilities`, `language.completion`, `language.hover`, and `language.definition` queries and the `language.diagnostics` event, under the same validation, deadline, and resource limits as every other operation

### Requirement: Structured protocol errors and resync rules

The protocol SHALL define structured errors distinguishing validation, authorization, conflict, provider or capability unavailable, incompatible extension, connection or trust, outcome-unknown, and internal failures. Reconnect and resync rules SHALL never require the client to guess whether a mutation committed.

An outcome-unknown result SHALL be resolved by the client that issued the command, after it reconnects, from the resynchronised state. A mutation that names the identity of what it creates SHALL be resolved by whether that identity exists in the resynchronised snapshot. An outcome-unknown result SHALL NOT be presented to a person as the final result of their action while the connection can still be recovered; it SHALL be presented only when resolution itself fails, and then as a plain statement of what could not be confirmed, without protocol identifiers.

#### Scenario: Authorization failure

- **WHEN** a command is rejected because the device lacks scope
- **THEN** the client receives a structured authorization error distinct from validation and conflict errors

#### Scenario: Reconnect after an in-flight mutation

- **WHEN** a client reconnects after losing transport during a mutation
- **THEN** resync determines whether that mutation committed without client guesswork

#### Scenario: An interrupted mutation that committed

- **WHEN** a client loses transport during a mutation that names what it creates, reconnects, and the resynchronised snapshot contains that identity
- **THEN** the client treats the mutation as committed and does not send it again

#### Scenario: An interrupted mutation that did not commit

- **WHEN** a client loses transport during a mutation that names what it creates, reconnects, and the resynchronised snapshot does not contain that identity
- **THEN** the client treats the mutation as not committed and may send it again with the same identity

#### Scenario: Outcome-unknown is not shown as a final result

- **WHEN** a command ends outcome-unknown while the connection is recovering
- **THEN** the person sees the action as still in progress, and sees no command or session identifier

### Requirement: Protocol types and client interface boundary

Protocol types and runtime validators SHALL live in a dependency-light shared package. UI code SHALL consume a `TerminayClient` interface and SHALL NOT call Electron IPC, WebRTC, WebSocket, or server internals directly.

#### Scenario: UI performing an operation

- **WHEN** workspace UI code performs a server operation
- **THEN** it goes through the `TerminayClient` interface rather than Electron IPC, WebRTC, WebSocket, or server internals

### Requirement: Extension runtime hosting

The server SHALL include the pinned npm installer needed by the extension platform while standalone support continues to require no system Node, npm, compiler, or browser. Official pinned extension tarballs SHALL be release inputs. Installed packages SHALL live under the writable server data root and SHALL NOT mutate the signed or content-addressed UI and application bundle. Each enabled extension SHALL run in a supervised server child process with bounded private IPC, and extension failure SHALL be provider-scoped and SHALL NOT prevent core or server readiness. Custom extensions remain trusted server-account code; process separation SHALL NOT be described as hostile-code sandboxing.

#### Scenario: Installing an extension

- **WHEN** an extension package is installed
- **THEN** it is written under the writable server data root and the signed bundle is unchanged

#### Scenario: Extension crash

- **WHEN** an enabled extension's child process fails
- **THEN** the failure is provider-scoped and core and server readiness are unaffected

### Requirement: Host supplies transport and presentation bridge only

The host SHALL supply two independent boundaries: one opaque framed byte transport per connection, each connected to its own authenticated server, and a versioned capability-negotiated presentation bridge for optional native host actions. The host SHALL forward valid bounded frames without decoding feature operations, workspace DTOs, or application events, and SHALL keep each connection's frames on its own endpoint. Authentication material, reconnect grants, private keys, signaling credentials, and transport handles SHALL remain in the host's privileged connection runtime, and the workspace renderer SHALL receive only the scoped byte endpoints and sanitized connection identities needed to construct one `TerminayClient` per connection.

#### Scenario: Forwarding application traffic

- **WHEN** application frames pass through the host
- **THEN** the host forwards them without decoding feature operations, workspace DTOs, or application events

#### Scenario: Renderer construction

- **WHEN** the workspace renderer is launched
- **THEN** it receives only the scoped byte endpoints and sanitized connection identities, not credentials, keys, or raw transport handles

#### Scenario: Several connections in one window

- **WHEN** a window holds three connections
- **THEN** the host supplies three independent byte endpoints and no frame crosses between them

### Requirement: Presentation bridge capability declaration

The presentation bridge SHALL declare a bounded bridge version, host kind, and individual capabilities such as native secondary windows, native menus, approved file selection, clipboard write, notifications, updates, and guarded OS integration. Capability selection SHALL be injected by the trusted host after binding the exact window or source and server profile, and SHALL never be selected by a URL parameter, renderer setting, server response, or generic Electron IPC. An optional host capability SHALL be presented only when the host declares it, and the workspace SHALL supply its normal in-page action where that action is part of the browser product.

#### Scenario: Selecting capabilities

- **WHEN** the host constructs a presentation bridge
- **THEN** capabilities are injected after binding the exact window or source and server profile

#### Scenario: URL parameter claiming a capability

- **WHEN** a URL parameter, renderer setting, or server response claims a host capability
- **THEN** the claim does not grant that capability

#### Scenario: Capability absent

- **WHEN** an optional native capability is not declared by the host
- **THEN** the workspace supplies its normal in-page action instead

### Requirement: Independent host contract validation

The host SHALL independently validate pairing and reconnect and signaling bootstrap; the framed byte-transport ABI and resource limits; the signed content-addressed bundle manifest and asset transfer protocol; the host bridge version and required versus optional capabilities; and the declared required execution and runtime capabilities for the selected host. A missing required bridge, bundle format, transport or bootstrap version, or declared capability SHALL fail before the workspace is launched or connection state is committed.

#### Scenario: Missing required capability

- **WHEN** a required declared capability is unavailable in the selected host
- **THEN** launch fails before the workspace starts and before connection state is committed

#### Scenario: Direct-browser bootstrap failure

- **WHEN** direct-browser bootstrap fails a contract check
- **THEN** the failure renders as typed, visible, non-secret UI rather than a blank document or a top-level uncaught error

### Requirement: Browser gating by declared contracts, not user agent

For browser hosts, the manifest's protocol and schema revisions and declared required capabilities SHALL determine whether launch is valid. Browser brand, user-agent strings, and numeric browser or Chromium version ranges SHALL NOT gate bootstrap or bundle execution.

#### Scenario: Unrecognized browser

- **WHEN** a browser whose brand or version is unrecognized meets the declared required capabilities
- **THEN** bootstrap and bundle execution proceed

### Requirement: Client facades never manufacture server state

Feature-owned client facades inside the server bundle MAY reduce the shared query and command envelope to typed feature results. A host bridge SHALL NOT satisfy an application query or command facade and SHALL NOT manufacture server feature state.

#### Scenario: Host bridge asked for feature state

- **WHEN** application code requires a feature query result
- **THEN** it is satisfied by the server over the application protocol, never by the host bridge

### Requirement: Desktop byte endpoint binds server identity

The Desktop byte endpoint SHALL wrap each framed byte message in a stable versioned packet bound to the exact server identity of the connection it serves before it reaches that connection's `TerminayClient`. The privileged host SHALL fix that identity when constructing each endpoint. Inbound packets for another server or with an invalid bounded shape SHALL be rejected while feature-level frame contents remain opaque to the host. The renderer SHALL receive no raw native transport or credential authority, and SHALL reach a server only through that server's own byte endpoint.

#### Scenario: Packet for another server

- **WHEN** an inbound packet names a server identity other than its endpoint's fixed identity
- **THEN** it is rejected

#### Scenario: Malformed packet

- **WHEN** an inbound packet has an invalid bounded shape
- **THEN** it is rejected without the host inspecting feature-level frame contents

#### Scenario: One endpoint per attached server

- **WHEN** a window attaches a second server
- **THEN** a second endpoint is constructed with that server's fixed identity and neither endpoint accepts the other's packets

### Requirement: Transport neutrality and conformance

The application protocol SHALL be transport-neutral. Embedded Local connections SHALL use a private authenticated host transport, exposed remote connections SHALL use isolated WebRTC data channels, and test transports SHALL run in memory and pass the same conformance suite. A transport SHALL move framed bytes and report lifecycle and backpressure, and SHALL NOT implement workspace behaviour. Local and WebRTC connections SHALL produce the same authorization, commands, events, errors, and reconnect semantics.

#### Scenario: Local versus remote behaviour

- **WHEN** the same command is issued over a Local transport and over a WebRTC transport
- **THEN** authorization, results, events, errors, and reconnect semantics are identical

#### Scenario: Conformance suite

- **WHEN** the transport conformance suite runs
- **THEN** the in-memory, Local, and WebRTC transports exercise one application protocol

### Requirement: Ordered outbound pump and fail-closed admission

Within each ordered traffic lane, one connection-owned outbound pump SHALL serialize accepted frames, observe transport backpressure, and preserve application order across command results, subscription replay, and live events. Feature listeners SHALL NOT launch an unobserved transport send. Once the underlying transport stops accepting frames, the connection SHALL atomically stop admission, reject or cancel queued sends with one typed reason, clean up subscriptions, and close. A send rejection SHALL be a connection failure and SHALL NOT become an unhandled process rejection or leave a logically open connection on a closed socket.

#### Scenario: Backpressure

- **WHEN** the transport applies backpressure within a lane
- **THEN** the outbound pump observes it and preserves application order across command results, subscription replay, and live events

#### Scenario: Transport stops accepting frames

- **WHEN** the underlying transport stops accepting frames
- **THEN** admission stops atomically, queued sends are rejected or cancelled with one typed reason, subscriptions are cleaned up, and the connection closes

### Requirement: Transport adapter lifecycle fidelity

Transport adapters SHALL keep their reported lifecycle synchronized with the underlying channel or socket. A closing, closed, or failed underlying stream SHALL NOT be reported as writable, and concurrent close and send activity SHALL have one deterministic outcome. Reconnect SHALL establish a new connection and resume only from confirmed workspace revisions and terminal positions, and SHALL NOT reuse a half-closed transport.

A close made by either end of a transport SHALL be observed by the other end as a lifecycle change, not discovered through a liveness probe. When the embedded server closes a Desktop byte endpoint for any reason, the window's transport for that endpoint SHALL leave the open state promptly and the window SHALL begin recovery, without waiting for a heartbeat deadline.

#### Scenario: Closed underlying stream

- **WHEN** the underlying channel is closing, closed, or failed
- **THEN** the adapter does not report the transport as writable

#### Scenario: Reconnect

- **WHEN** a client reconnects
- **THEN** a new connection is established and resumption uses only confirmed workspace revisions and terminal positions

#### Scenario: The embedded server closes a window's connection

- **WHEN** the embedded server closes the connection behind a Desktop window's byte endpoint
- **THEN** that window's transport leaves the open state and recovery starts before any heartbeat deadline elapses

#### Scenario: A request sent after the far end closed

- **WHEN** a window sends a request on a Desktop byte endpoint the server has already closed
- **THEN** the request fails as a lost connection rather than waiting for a heartbeat to retire the transport

### Requirement: Separated terminal presentation lanes

Raw terminal presentation bytes SHALL use independently bounded attachment lanes rather than the generic reliable application-event FIFO. The connection writer SHALL reserve bounded capacity for control and workspace traffic and schedule terminal lanes fairly. Terminal-lane congestion SHALL perform attachment-scoped resynchronization and SHALL NOT be treated as a transport failure or close the shared connection. Remote channels MAY remain separated by traffic class covering connection and control, application commands and events, terminal streams, and assets and bounded binary content, so large asset or file transfers cannot block terminal control.

#### Scenario: Terminal lane congestion

- **WHEN** a terminal attachment lane becomes congested
- **THEN** that attachment resynchronizes and the shared connection stays open

#### Scenario: Large asset transfer

- **WHEN** a large asset or file transfer is in progress
- **THEN** terminal control traffic continues to be scheduled

### Requirement: Relay carries signaling only, with transcript authentication

The hosted relay SHALL carry signaling only. TURN MAY relay encrypted WebRTC packets, but Terminay-hosted application infrastructure SHALL NOT terminate or inspect the application protocol. The host SHALL sign a canonical transport transcript binding the exact offer and DTLS fingerprints to the server identity, session origin, scope, fresh client nonce, generation, and expiry. First pairing SHALL authenticate that transcript with fragment-derived key material and pin the host public key; reconnect SHALL verify it with the pinned key. Remote clients SHALL complete this check before accepting the bundle, releasing device credentials, or opening the application stream.

#### Scenario: First pairing

- **WHEN** a remote client pairs for the first time
- **THEN** it authenticates the signed transport transcript with fragment-derived key material and pins the host public key before accepting the bundle, releasing device credentials, or opening the application stream

#### Scenario: Signaling interference

- **WHEN** signaling denies or disrupts a connection
- **THEN** it cannot substitute a WebRTC endpoint or become an application-data intermediary

### Requirement: Server UI bundle distribution

The server distribution SHALL contain a complete production build of the responsive workspace UI, and for authenticated WebRTC installation SHALL expose one reusable `tar.gz` archive binding that bundle to the server and protocol versions. Direct HTTPS SHALL continue to serve ordinary static browser resources. The WebRTC archive SHALL contain schema-versioned root metadata giving each bundle a deterministic id and relative entry path, and SHALL NOT expose a per-file inventory or require per-file content hashes.

#### Scenario: Installing over WebRTC

- **WHEN** a remote client installs the bundle over WebRTC
- **THEN** it receives the archive whose root metadata gives the bundle a deterministic id and relative entry path

#### Scenario: Direct HTTPS access

- **WHEN** a browser loads the server's session origin over HTTPS
- **THEN** ordinary static browser resources are served

### Requirement: Bundle manifest declarations govern launch

The WebRTC archive metadata SHALL declare its supported application-protocol version range, the server capabilities its client requires and those it treats as optional, its bundle format, its supported host-bridge range, and its required and optional host capabilities. The host SHALL validate the bundle format, host-bridge range, and host capabilities, and SHALL NOT use browser brand, user agent, or numeric browser or Chromium runtime-version ranges. The declared protocol range and server capabilities SHALL be evaluated by the bundle's client during the hello for each connection rather than by the host. Optional native capabilities SHALL NOT become requirements merely because the bundle runs inside Desktop.

#### Scenario: Bundle running in Desktop

- **WHEN** a bundle declaring optional native capabilities runs inside Desktop
- **THEN** those optional capabilities remain optional

#### Scenario: Host-bridge range mismatch

- **WHEN** the host bridge version falls outside the archive's supported range
- **THEN** launch fails before the workspace starts

#### Scenario: Declared server contract is negotiated, not gated by the host

- **WHEN** the manifest declares a protocol range and required server capabilities
- **THEN** the bundle's client evaluates them per connection during the hello and the host does not

### Requirement: Bundle snapshot integrity and transfer

The privileged server SHALL prepare the WebRTC archive as a bounded immutable snapshot and transfer it as acknowledged binary DataChannel chunks that stay within the negotiated SCTP maximum message size. Transfer failures SHALL send a typed JSON `asset:bundle-error` and SHALL NOT take down the host process. Archive creation SHALL reject traversal, links, duplicate normalized paths, malformed metadata, and oversized bundles. The immutable snapshot SHALL prevent source-file replacement from changing UI code during or after transfer. The hosted bootstrap SHALL refuse incomplete, oversized, path-unsafe, or hash-invalid bundles, and WebRTC clients SHALL obtain and hash-verify the bundle through the origin-isolated asset-install flow.

#### Scenario: Transfer failure

- **WHEN** a bundle transfer fails
- **THEN** a typed JSON `asset:bundle-error` is sent and the host process stays alive

#### Scenario: Unsafe archive content

- **WHEN** archive creation encounters traversal, links, duplicate normalized paths, malformed metadata, or an oversized bundle
- **THEN** creation is rejected

#### Scenario: Hash-invalid bundle

- **WHEN** the hosted bootstrap receives an incomplete, oversized, path-unsafe, or hash-invalid bundle
- **THEN** it refuses the bundle

#### Scenario: Source files change mid-transfer

- **WHEN** server source files are replaced during or after a bundle transfer
- **THEN** the transferred UI code is unchanged because the snapshot is immutable

### Requirement: Restrictive response policy on the local UI origin

The authenticated local UI origin SHALL apply a restrictive response policy to bundle, handshake, and event responses: same-origin scripts and connections with WSS for remote transport, no objects or framing, no referrer, and no camera, microphone, geolocation, payment, USB, serial, or Bluetooth permissions.

#### Scenario: Serving the bundle

- **WHEN** the local UI origin serves bundle, handshake, or event responses
- **THEN** the response policy restricts scripts and connections to same origin, forbids objects and framing, sends no referrer, and grants no camera, microphone, geolocation, payment, USB, serial, or Bluetooth permission

### Requirement: Application traffic uses the framed connection protocol

Local and remote workspace application traffic SHALL use the canonical framed `ServerConnection` protocol. Local Desktop SHALL provide a private MessagePort byte transport, and remote Desktop and browser hosts SHALL provide an authenticated WebRTC byte transport. HTTP SHALL remain limited to bootstrap, health, pairing, and static asset delivery where required, and application queries, commands, and events SHALL use `ServerConnection`.

#### Scenario: Issuing an application command

- **WHEN** the workspace issues an application query, command, or event
- **THEN** it travels over `ServerConnection` rather than HTTP

### Requirement: Authentication and pairing authority

Local embedded bootstrap credentials SHALL be random, short-lived, scoped to the supervised server, and never placed in normal logs or persistent URLs. Remote first pairing SHALL require the one-time URL secret plus explicit host approval of the device-bound match code, or proof of a live server invite as the `account-sync` capability defines, and the public server or session identifier SHALL NOT be sufficient authority. Reconnect SHALL prove possession of the registered origin-bound device key before receiving a fresh connection ticket, and the ticket SHALL be valid only on the peer that received it.

#### Scenario: Pairing with only a public identifier

- **WHEN** a client presents only the public server or session identifier
- **THEN** pairing is refused

#### Scenario: Reconnecting

- **WHEN** a registered device reconnects
- **THEN** it proves possession of its origin-bound device key before receiving a fresh connection ticket

### Requirement: Command authorization scope

Every command SHALL be authorized against the authenticated device, server, project, panel, terminal, or administrative scope. User-supplied titles and paths SHALL never define authorization. An unauthorized, stale, cross-server, cross-project, or replayed command SHALL be rejected at the server boundary.

#### Scenario: Cross-project command

- **WHEN** a device issues a command targeting a project outside its authorized scope
- **THEN** the server rejects it at the boundary

#### Scenario: Replayed command

- **WHEN** a stale or replayed command arrives
- **THEN** it is rejected

### Requirement: Pairing roles and device revocation

Full-control pairing SHALL be presented as equivalent to interactive shell access to the server machine. Device revocation SHALL close live connections, invalidate reconnect material, and SHALL NOT be undoable merely from browser-local metadata.

#### Scenario: Presenting a pairing request

- **WHEN** a user is asked to approve full-control pairing
- **THEN** it is presented as equivalent to interactive shell access to the server machine

#### Scenario: Revoking a device

- **WHEN** a device is revoked
- **THEN** its live connections close, its reconnect material is invalidated, and browser-local metadata cannot restore access

### Requirement: Device connections on the server's own listener

A connection a device opens on the server's own listener SHALL be a live connection of that device. It SHALL appear in the connections list under the device while it is open, device revocation SHALL close it, and closing any of the device's connections from the list SHALL close all of them while the device stays trusted. A connection for a device that is not trusted at the moment it is admitted SHALL be closed without serving any request.

#### Scenario: Revoking a connected device

- **WHEN** a device with open connections on the server's own listener is revoked
- **THEN** each of those connections closes, none answers a further request, and a ticket issued to the device before revocation opens no connection
- **AND** connections of other devices and of the administrator stay open

#### Scenario: Resetting the server identity

- **WHEN** the server identity is reset while a device has a connection open on the server's own listener
- **THEN** that connection closes once the reset has been answered

#### Scenario: Revocation during admission

- **WHEN** a device is revoked after its ticket is accepted and before its connection is admitted
- **THEN** the connection is closed, serves no request, and is not listed

#### Scenario: Listing a connected device

- **WHEN** a device has a connection open on the server's own listener
- **THEN** the connections list shows it with the device's identity and name until it ends
- **AND** stopping exposure leaves it listed while it stays open

#### Scenario: Closing a listed connection

- **WHEN** the administrator closes one of a device's connections from the connections list
- **THEN** every connection the device has open closes, over any route, and the device can sign in again

### Requirement: Server-owned session lifetime

PTYs and server-side agents SHALL be owned by the server, not by a renderer, browser tab, Electron window, or individual transport connection, and SHALL continue running through client disconnect, reload, window close, and temporary network loss. A client SHALL be able to resubscribe using session identity and output position without duplicating the PTY or replaying already acknowledged output. An explicit terminal-close command SHALL end the PTY for all clients. When a session holder retains a running PTY through a server-process restart, the server SHALL adopt that same process and its recoverable presentation. Durable workspace state SHALL record interruption for processes that were not retained and SHALL NOT present an ended process as live.

#### Scenario: All clients disconnect

- **WHEN** every client closes
- **THEN** active PTYs keep running and the server stays alive

#### Scenario: Resubscribing

- **WHEN** a client resubscribes with a session identity and output position
- **THEN** the PTY is not duplicated and already acknowledged output is not replayed

#### Scenario: Explicit close

- **WHEN** a client issues an explicit terminal-close command
- **THEN** the PTY ends for all clients

#### Scenario: Server restart

- **WHEN** the server process restarts
- **THEN** sessions retained by a holder are adopted with the same process identity
- **AND** durable workspace state records interruption for processes that were not retained and does not present an ended process as live

### Requirement: Window-independent PTY adapter

The privileged server host SHALL load its concrete PTY implementation through a window-independent adapter. The adapter SHALL accept only shell, cwd, env, and dimensions and SHALL expose output and exit callbacks to the server terminal authority. Client or window ids SHALL NOT be part of PTY creation.

#### Scenario: Creating a PTY

- **WHEN** the terminal authority creates a PTY
- **THEN** the adapter receives only shell, cwd, env, and dimensions, and no client or window id

### Requirement: Untrusted client input and path validation

The server SHALL treat all client messages as untrusted, including messages from its own bundled UI. Filesystem and Git operations SHALL validate canonical paths against the intended server and project scope.

#### Scenario: Message from the bundled UI

- **WHEN** a message arrives from the server's own bundled UI
- **THEN** it is validated as untrusted input

#### Scenario: Path outside project scope

- **WHEN** a filesystem or Git operation names a canonical path outside the intended server and project scope
- **THEN** the operation is rejected

### Requirement: Data confinement and redaction

Terminal output, filenames, project roots, agent state, recordings, settings, and secrets SHALL never pass through the hosted signaling application. Remote UI code loaded inside Electron SHALL have no Node integration or ambient preload authority. Secrets SHALL be rendered or applied on the server where possible, and a remote client SHALL NOT be given plaintext merely to type it back into a PTY. Logs and diagnostics SHALL redact pairing, reconnect, device, secret, and terminal content.

#### Scenario: Local operation

- **WHEN** a Local connection is used
- **THEN** no application data passes through the hosted relay

#### Scenario: Remote UI in Electron

- **WHEN** remote UI code runs inside an Electron window
- **THEN** it has no Node integration and no ambient preload authority

#### Scenario: Writing a diagnostic

- **WHEN** a log or diagnostic record is written
- **THEN** pairing, reconnect, device, secret, and terminal content are redacted

### Requirement: Local credential transmission restrictions

Local UI credentials SHALL be accepted only through an authorization header. Query parameters named `token`, `access_token`, `bootstrap_credential`, or `credential` SHALL be rejected, and local responses SHALL set `Referrer-Policy: no-referrer` so endpoint URLs cannot propagate credentials through browser history or referrers.

#### Scenario: Credential in a query parameter

- **WHEN** a request supplies a credential through a `token`, `access_token`, `bootstrap_credential`, or `credential` query parameter
- **THEN** the request is rejected

#### Scenario: Local response headers

- **WHEN** the local origin returns a response
- **THEN** it sets `Referrer-Policy: no-referrer`

### Requirement: Stale-state handling on transport loss

A client that loses transport SHALL show the last confirmed revision as stale, disable unsafe mutations, and reconnect and resynchronize without creating a replacement server or terminal. Loss of an outbound event stream SHALL be treated as loss of the connection even if inbound bytes were recently accepted, so a client never remains apparently connected with silently frozen workspace or terminal subscriptions.

#### Scenario: Transport loss in the client

- **WHEN** a client loses its transport
- **THEN** it marks the last confirmed revision stale, disables unsafe mutations, and reconnects without creating a replacement server or terminal

#### Scenario: Outbound stream dies

- **WHEN** the outbound event stream is lost while inbound bytes were recently accepted
- **THEN** the connection is treated as lost rather than left apparently connected

### Requirement: Ordered event replay and resync

The ordered event journal SHALL replay only the events after a client's starting revision when that revision is within its retained window, and SHALL answer with a resync when the revision has fallen out of the window or is ahead of the journal's current revision. A resync for an ahead revision SHALL report the journal's current revision and cursor, and the subscription SHALL keep delivering later live events.

#### Scenario: Replay within the retained window

- **WHEN** a client subscribes from a revision within the journal's retained window
- **THEN** the server replays only the events after that revision and reports no resync

#### Scenario: A caught-up client

- **WHEN** a client subscribes from a revision equal to the journal's current revision
- **THEN** the server replays no events and reports no resync

#### Scenario: A revision behind the retained window

- **WHEN** a client subscribes from a revision older than the journal's retained window
- **THEN** the server reports a resync so the client refreshes from feature snapshots

#### Scenario: A revision ahead of the journal

- **WHEN** a client subscribes from a revision higher than the journal's current revision
- **THEN** the server reports a resync at the journal's current revision instead of an empty event list

#### Scenario: A snapshot provider is present

- **WHEN** the journal has a feature snapshot provider and a client's revision is ahead of the journal's current revision
- **THEN** the resync carries the snapshot's revision and cursor, even though they are below the client's stale revision

#### Scenario: Live events after an ahead resync

- **WHEN** the journal appends an event after resynchronizing a client whose revision was ahead
- **THEN** the client receives that event on the same subscription

### Requirement: Connection-scoped failure containment

A transport that disconnects while the server is publishing an event SHALL be closed and unsubscribed as one failed client connection. Its rejected send SHALL be contained by the connection lifecycle, SHALL NOT become an unhandled host rejection, and SHALL NOT terminate the server process, Desktop, another client, or the underlying PTY. A connection that breaks during a WebSocket upgrade on the server's listener, including while its credential is being checked, SHALL likewise end only that connection. Transport send failure SHALL close only the affected connection and produce bounded metadata-only diagnostics. Failure in files, Git, AI, recording, or one PTY SHALL NOT take down the connection runtime or unrelated sessions.

#### Scenario: Client disconnects mid-publish

- **WHEN** a client's transport disconnects while the server publishes an event
- **THEN** only that connection is closed and unsubscribed, and the server process, Desktop, other clients, and the PTY are unaffected

#### Scenario: Feature failure

- **WHEN** a files, Git, AI, recording, or single PTY operation fails
- **THEN** the connection runtime and unrelated sessions continue

#### Scenario: Client resets during a WebSocket upgrade

- **WHEN** a client starts a WebSocket upgrade and resets the TCP connection before the credential check finishes
- **THEN** however the check then settles, no protocol connection is opened for it, and the server keeps serving requests

### Requirement: Contract and bootstrap failure reporting

An invalid protocol or capability contract SHALL be reported per connection with a clear error before that connection's application traffic begins, and the message SHALL name whether that server or the client's bundle must be upgraded. Bootstrap failure SHALL identify the failing session-origin contract without exposing endpoint credentials, pairing fragments, or renderer state.

#### Scenario: Invalid capability contract

- **WHEN** a capability contract fails validation for a connection
- **THEN** a clear error naming the side that must be upgraded is reported for that connection before its application traffic begins

#### Scenario: Bootstrap failure message

- **WHEN** bootstrap fails
- **THEN** the message identifies the failing session-origin contract and exposes no endpoint credentials, pairing fragments, or renderer state

### Requirement: Corrupt state preservation

Corrupt canonical state SHALL be preserved for diagnosis and recovered from the last valid committed state where possible, and SHALL never be silently replaced with defaults.

#### Scenario: Corrupt canonical state on load

- **WHEN** canonical state is found corrupt
- **THEN** it is preserved for diagnosis and recovery uses the last valid committed state rather than silently reverting to defaults

### Requirement: Standalone settings, macros and paired devices survive power loss

A standalone server SHALL flush each save of its settings, macros and paired devices to stable storage before replacing the file. Settings and macros SHALL be canonical state that keeps its last good copy as `<file>.previous` and recovers from it. The paired-device list SHALL be a revocation store that keeps no older copy and fails closed. Empty, zero-filled, unparseable and invalid content SHALL count as corrupt, and the operator SHALL be told of each recovery.

#### Scenario: A save keeps the last good copy

- **WHEN** the standalone server saves its settings or macros over an existing good file
- **THEN** the earlier content is kept as `<file>.previous` and no temporary file is left behind

#### Scenario: A paired-device save keeps no older list

- **WHEN** the standalone server saves its paired-device list over an existing one
- **THEN** no `remote-devices.v1.json.previous` exists and no temporary file is left behind

#### Scenario: Settings come back empty after power loss

- **WHEN** the server starts and `settings.v1.json` is empty or zero-filled and `settings.v1.json.previous` is good
- **THEN** the empty file is kept as `settings.v1.json.corrupt-<timestamp>`, the previous copy is put back in place, the server starts with those settings, and its stderr says the `server-settings` state was restored

#### Scenario: Macros come back corrupt

- **WHEN** the server loads its macros and `macros.v1.json` is corrupt and `macros.v1.json.previous` is good
- **THEN** the corrupt file is kept aside and the macros of the previous copy are loaded

#### Scenario: Invalid content is corrupt

- **WHEN** `settings.v1.json` holds well-formed JSON that is not an object, or `macros.v1.json` holds JSON that is neither an object nor a list or that the macro repository would refuse
- **THEN** it is treated as corrupt, exactly as an empty file is

#### Scenario: No good earlier copy

- **WHEN** the server starts and `settings.v1.json` or `macros.v1.json` is corrupt and its `.previous` is missing or corrupt too
- **THEN** the server exits with status 1, its message names the store (`server-settings` or `macros`) and not the path, it prints no stack trace, and neither file is changed

#### Scenario: Paired devices come back corrupt

- **WHEN** the server starts and `remote-devices.v1.json` is empty or zero-filled
- **THEN** the file is kept as `remote-devices.v1.json.corrupt-<timestamp>`, the server starts with no paired devices, no older list is loaded, push to the devices it no longer trusts stops, and stderr says the paired devices were reset, whichever command read the list

#### Scenario: A device list the registry would refuse

- **WHEN** `remote-devices.v1.json` is a list whose records the device registry rejects, such as an entry with no device id
- **THEN** it is kept aside and reads as no paired devices, and startup does not fail

#### Scenario: A failed read is not corruption

- **WHEN** reading `remote-devices.v1.json` fails for a reason other than its absence
- **THEN** the load fails and the file is neither moved aside nor replaced

### Requirement: Operational documentation boundary

The supported operator paths, the `terminay daemon` command-line installer as the primary install, upgrade, and pairing path, the manual service-manager procedure as its fallback, pairing and revocation boundaries, backup and restore procedure, and incident-redaction rules SHALL be documented in the standalone server operations runbook.

#### Scenario: Operator needs a procedure

- **WHEN** an operator needs install, upgrade, backup, restore, service-manager, or incident-redaction guidance
- **THEN** the standalone server operations runbook provides it, leading with the command-line installer

### Requirement: Non-goals

Terminay SHALL NOT provide cloud storage or proxying of workspace and application data, an independent latest workspace application at `app.terminay.com`, a requirement that Local connections use WebRTC, peer-to-peer collaborative text editing, or a promise that PTYs survive a server-process or machine restart.

#### Scenario: Local connection transport choice

- **WHEN** a Local connection is established
- **THEN** WebRTC is not required

#### Scenario: Workspace data storage

- **WHEN** workspace or application data is persisted
- **THEN** it is stored by the server that owns it and not in cloud storage or proxied through hosted infrastructure

### Requirement: Data-root-scoped server authority identity

Every implicit embedded or standalone server SHALL derive a durable identity scoped to its own data root, so two `terminay-server` processes with separate data roots and endpoints never default to one shared identity. That resolved identity SHALL thread the server's terminal, workspace, recording, local UI, profile, cache, and exposure composition, and SHALL remain stable across restarts. An explicit `--server-id` SHALL remain an intentional operator choice and SHALL be rejected when its endpoint or data-root ownership is inconsistent. An identity record belonging to another data root SHALL fail closed rather than being adopted.

#### Scenario: Two implicit servers

- **WHEN** two servers start with separate data roots and endpoints and no explicit identity
- **THEN** each receives a distinct durable identity, profile, partition, and store

#### Scenario: Restart

- **WHEN** a server restarts against the same data root
- **THEN** it resolves the same durable identity

#### Scenario: Inconsistent explicit identity

- **WHEN** an explicit `--server-id` is inconsistent with the endpoint or data-root ownership
- **THEN** startup is rejected

#### Scenario: Foreign identity record

- **WHEN** an identity record belonging to another data root is found
- **THEN** it fails closed and is not adopted

### Requirement: Bounded extension protocol operations

Fixed `extensions.*` operations SHALL expose bounded management, status, and declarative-form DTOs. Extensions SHALL NOT register arbitrary public application operations. Every project operation SHALL derive its project identity from canonical server state before dispatch.

#### Scenario: Extension attempting to expose an operation

- **WHEN** an extension attempts to register a public application operation
- **THEN** the request is refused and only the fixed bounded operations are exposed

#### Scenario: Dispatching a project operation

- **WHEN** a project operation is dispatched
- **THEN** its project identity is derived from canonical server state rather than from client-supplied values

### Requirement: Runtime roles and execution ownership

Terminay SHALL have four distinct runtime roles: Terminay Server owning workspace, trust, extension, and privileged-service authority; Terminay Desktop owning native windows, local-server supervision, OS integration, connection credentials, verified bundle installation, and opaque transport delivery; the PWA connection manager owning browser-local stable-origin bookmarks and navigation; and the hosted session and signaling service owning origin-isolated session bootstrap, WebRTC signaling, and operational relay state. The hosted service SHALL never become a terminal, filesystem, or application-data proxy.

#### Scenario: Executing a project

- **WHEN** a project is executed
- **THEN** it runs on the host of the Terminay Server that owns it

#### Scenario: Hosted service handling traffic

- **WHEN** a remote client connects through hosted signaling
- **THEN** no terminal, filesystem, or application data becomes hosted application data

### Requirement: Bundle acquisition per host

Desktop SHALL obtain the workspace bundle from its pinned embedded-server artifact, launch it through the declared verification and host-context contract, and run it for every connection the window holds, without requiring a network listener and without downloading a bundle from any server. A browser session SHALL obtain the bundle from its primary connection's stable session origin through that origin's verified asset flow; an attached server SHALL deliver no bundle. `app.terminay.com` SHALL be the connection manager only: it stores stable-origin bookmarks, frames them, opens transports for attached servers, and SHALL NOT execute a server's workspace bundle as manager-origin script. A server UI SHALL remain usable when opened directly at its session origin.

#### Scenario: Desktop attaches a remote server

- **WHEN** Desktop attaches a remote server connection
- **THEN** it runs the bundle from its pinned embedded-server artifact and downloads no bundle for that server

#### Scenario: Manager framing a server

- **WHEN** `app.terminay.com` opens a bookmarked server
- **THEN** it frames the stable session origin and does not execute the server's bundle as manager-origin script

#### Scenario: Browser attaches a second server

- **WHEN** a framed browser session attaches a second server
- **THEN** the primary origin's bundle keeps serving the window and the attached server delivers no bundle

#### Scenario: Desktop launch

- **WHEN** Desktop launches a window
- **THEN** the bundle comes from the pinned embedded-server artifact and is verified through the declared contract, with no network listener opened

### Requirement: Query cancellation reaches the server

An aborted query SHALL emit a cancel envelope on the application protocol, exactly as an aborted command does. On receiving it the server SHALL abort the signal passed to that query's handler so the handler stops its work. A cancelled query SHALL return no result to the client. A protocol conformance test SHALL abort a query and assert that the server observed the cancellation.

#### Scenario: Client aborts a query

- **WHEN** a client aborts an in-flight query
- **THEN** a cancel envelope is sent for that correlation and the server aborts the handler's signal

#### Scenario: Result of a cancelled query

- **WHEN** a query is cancelled
- **THEN** no result is delivered to the client for it

#### Scenario: Conformance coverage

- **WHEN** the protocol conformance suite runs
- **THEN** it aborts a query and asserts the server observed the cancel envelope

### Requirement: Direct pairing URLs explain their Desktop destination

The direct HTTPS listener SHALL serve a small safe HTML page at `/v1/` for browser navigation. The page SHALL explain that a direct pairing link is intended to be opened or pasted into Terminay Desktop and SHALL NOT claim that pairing can be completed in a browser. The signaling WebSocket endpoint and authenticated protocol routes SHALL retain their existing behavior.

#### Scenario: Direct link opens in a browser

- **WHEN** a browser opens a direct pairing URL at `/v1/`
- **THEN** the server returns a readable page directing the user to Terminay Desktop rather than a generic not-found response

#### Scenario: Direct link remains usable by Desktop

- **WHEN** Desktop parses the same `/v1/` direct pairing URL
- **THEN** it connects to the listener's `/signal` WebSocket endpoint and the page route does not change the pairing protocol

### Requirement: Connection-scoped concurrent command idempotency

Within a live connection's bounded retention window, each command SHALL execute at most once. Retries SHALL return the retained outcome under the requesting correlation ID without repeating delivery side effects. Reuse with different operation, payload, expected revision, or body SHALL be rejected. Workflow template, automation definition, macro, server settings, and shell profile mutations SHALL be evaluated independently on each connection.

Generated command IDs SHALL be unique and valid.

#### Scenario: Concurrent duplicate command

- **WHEN** requests sharing one command identity arrive before its handler completes
- **THEN** the handler executes once and each response names its requesting correlation identity

#### Scenario: Completed duplicate command

- **WHEN** a retained completed command is requested under another correlation identity
- **THEN** its retained outcome is returned under that correlation identity without executing the handler again

#### Scenario: Same-connection reuse changes the command contents

- **WHEN** a connection reuses a retained command ID with different contents
- **THEN** the request is rejected without changing committed state

#### Scenario: Independent connections reuse a command ID

- **WHEN** separate live connections, including connections of the same device, use the same command ID for separate workflow template, automation definition, macro, server settings, or shell profile mutations
- **THEN** each mutation is evaluated against the current state and revision and receives its own outcome

#### Scenario: A separate connection submits a stale save with a reused command ID

- **WHEN** one connection commits a workflow template save and a new connection of that client uses that command ID to save from the prior revision
- **THEN** the second connection receives a revision conflict naming the current revision and the committed state is preserved

#### Scenario: Successive saves with a near-limit client ID

- **WHEN** a client connects with a 127- or 128-character ID and submits two distinct saves in order without supplying command IDs, each at the current revision
- **THEN** the client sends distinct valid command IDs, both saves succeed, and a query returns both saved items

#### Scenario: Caller supplies command identity

- **WHEN** a caller supplies a command ID
- **THEN** the client sends that ID verbatim

### Requirement: Bounded feature admission preserves connection control

A connection SHALL bound admitted feature handlers while continuing to consume heartbeat, cancellation, and transport termination. Excess feature frames SHALL enter a FIFO bounded by bytes and frames with their original deadlines preserved. A FIFO safety-ceiling breach SHALL close the connection explicitly. Queued requests SHALL remain cancellable before execution. Feature saturation SHALL NOT alone make a live connection appear disconnected.

#### Scenario: Heartbeat under saturation

- **WHEN** every feature-handler slot is occupied and a heartbeat arrives
- **THEN** the connection answers it without waiting for a feature handler to complete

#### Scenario: Cancellation under saturation

- **WHEN** every feature-handler slot is occupied and a cancellation arrives
- **THEN** its admitted request is cancelled without waiting for another handler to finish

#### Scenario: Excess feature work

- **WHEN** a feature request arrives while handler capacity is exhausted and FIFO capacity remains
- **THEN** it waits in bounded FIFO order while heartbeat and cancellation remain serviceable

#### Scenario: Pending FIFO safety ceiling

- **WHEN** queued feature frames exhaust the FIFO byte or frame limit
- **THEN** the connection closes with a resource diagnostic rather than retaining unbounded work

### Requirement: Client feature bursts remain bounded before transmission

A client SHALL bound outstanding feature requests and captured bytes below the connection's safety capacity. Further requests SHALL wait in bounded FIFO order without blocking heartbeat or cancellation. Local queue time SHALL count against request deadlines. Cancelled or disconnected queued commands SHALL be reported as unsent and SHALL NOT cross a replacement transport generation.

#### Scenario: Desktop opens many panels

- **WHEN** a normal client submits more feature requests than the server's pending FIFO holds
- **THEN** excess work waits within the client's bounded admission queue without disconnecting the live connection

#### Scenario: A locally queued command is cancelled or disconnected

- **WHEN** a command ends before its frame is transmitted
- **THEN** the frame is discarded and the outcome is a definitive pre-send refusal, not an unknown delivery outcome

#### Scenario: Connection ends before local admission

- **WHEN** a locally queued request loses its connection before transmission
- **THEN** it reports a distinguishable unsent connection-loss error, project creation can recover, and subscription cleanup treats it as expected teardown without converting it to an unknown command outcome

#### Scenario: Cancellation reason normalization

- **WHEN** a request is aborted with a non-Error reason before transmission or while waiting for local admission
- **THEN** it rejects with an AbortError consistently and transmits no frame

### Requirement: Holder retention configuration is valid before resource creation

A holder SHALL reject a retention byte bound that is not a positive safe integer before creating resources or spawning a PTY.

#### Scenario: Non-positive retention capacity

- **WHEN** holder startup receives zero or a negative retention byte bound
- **THEN** startup fails before a PTY or holder resource is created

### Requirement: Bounded authenticated holder presentation transfer

Holder presentation recovery SHALL remain internal to the authenticated holder/server connection. Restoration bytes SHALL travel in bounded binary payloads with validated session identity, geometry, format, lengths, and byte positions. A recovery snapshot SHALL be installed before later output is parsed or clients hydrate.

#### Scenario: Unauthenticated peer requests presentation

- **WHEN** a peer has not completed the holder authentication handshake
- **THEN** the holder sends it no terminal presentation or output

#### Scenario: Transfer is malformed or crosses sessions

- **WHEN** a presentation transfer exceeds its bounds, has invalid positions, or names another session
- **THEN** the server refuses that transfer without applying it to any terminal

#### Scenario: Queries appear in held output

- **WHEN** terminal output requests cursor, palette, mouse-mode, or other protocol replies
- **THEN** the holder observes presentation without forwarding emulator replies to the PTY

### Requirement: Holder presentation is bounded and observational

The holder SHALL bound presentation memory and parsing work, SHALL NOT forward terminal-emulator replies to its PTYs, and SHALL NOT persist running terminal output to disk. Exhausting presentation resources SHALL NOT end the PTY or disrupt its existing live output stream.

#### Scenario: Untrusted output exhausts presentation bounds

- **WHEN** terminal output exceeds the holder presentation limits
- **THEN** presentation recovery reports a bounded failure while the same process and existing live output continue
- **AND** the holder creates no running-output disk journal

### Requirement: A data root is held by one running standalone server

A standalone server SHALL hold its data root exclusively from before it reads or writes any durable state in it until its process ends. The hold SHALL belong to the server process and SHALL be enforced by the operating system, so that it ends when the process ends by any means, including a kill, and continues while the process is paused or suspended. A second standalone server started on a held data root SHALL NOT start. Whether a data root is held SHALL NOT be decided from the presence, contents, or age of a file, from a recorded process id, or from a deadline. A server that cannot establish whether the data root is held SHALL NOT start.

#### Scenario: A second server on a held data root

- **WHEN** a standalone server starts on a data root that a running server holds
- **THEN** it does not start, and the running server is unaffected

#### Scenario: Start after a kill

- **WHEN** a standalone server is killed and another is then started on the same data root
- **THEN** the second server starts with no operator action

#### Scenario: Start after a graceful stop

- **WHEN** a standalone server is stopped gracefully and another is then started on the same data root
- **THEN** the second server starts

#### Scenario: A paused server keeps its data root

- **WHEN** a standalone server starts on a data root whose holder is paused
- **THEN** it does not start, however long the holder has been paused

#### Scenario: Two containers on one volume

- **WHEN** two containers of the official image are started on the same data volume
- **THEN** exactly one of them runs a server

#### Scenario: A data root that cannot be locked

- **WHEN** a standalone server starts on a data root whose filesystem cannot provide the lock
- **THEN** it does not start, and reports that the data root could not be locked

### Requirement: A held data root is explained to the operator

A standalone server that cannot take its data root because another server holds it SHALL exit with a non-zero status and SHALL leave the data root as it found it. It SHALL write to standard error a message that states that another server is using the data root, names the data root and the lock file, gives the time the holder recorded when one is recorded, explains that the lock is held by a running server and ends when that server does, and gives the command that finds that server and the instruction to use it or stop it. The message SHALL NOT tell the operator to remove a file. In the official container image the commands SHALL be expressed for containers and volumes, SHALL say that a paused container holds the lock, and SHALL NOT refer to a process id. The message SHALL NOT include a stack trace.

#### Scenario: A container starts on a volume another container holds

- **WHEN** the official image starts on a data volume that a running container holds
- **THEN** the container exits non-zero and its log states that another server is using the data root, names the lock file, and gives the command that lists the containers using the volume

#### Scenario: A host server starts on a held data root

- **WHEN** a standalone server outside a container starts on a data root that a running server holds
- **THEN** it exits non-zero and names the process id the holder recorded and the command that checks it

#### Scenario: The data root is left as found

- **WHEN** a server refuses a held data root
- **THEN** the holder's lock and its record are unchanged

### Requirement: Windows Desktop starts terminals on Windows before publication

The tag release and the `main` prerelease SHALL build the Windows installer on a Windows x64 runner. Before the installer or its update payload is checksummed, attached, or named in update metadata, release packaging SHALL install that exact installer silently for the current user. It SHALL start the installed application with an isolated data directory and wait until the embedded server and its session holder report ready. It SHALL then run Windows PowerShell and Command Prompt in PTYs through the packaged `node-pty`, write input to each, resize each, observe output, and observe a clean exit. It SHALL also restart the server and observe that a held terminal is still running. Publication SHALL fail if any step does not succeed, and the probe SHALL record the installer's SHA-256 with its result.

#### Scenario: Probe passes

- **WHEN** a candidate installer passes every probe step
- **THEN** it and its update metadata are published, and the probe record names the installer's SHA-256

#### Scenario: Holder never becomes ready

- **WHEN** the installed application's session holder exits before it reports ready
- **THEN** the probe fails with the holder's reported reason and nothing for Windows is published for that run

#### Scenario: A shell cannot start

- **WHEN** PowerShell or Command Prompt does not start or does not echo input in the packaged PTY
- **THEN** publication fails and names the shell

### Requirement: Windows native files match the artifact architecture

Before publication, release packaging SHALL read the header of every PE file (`.exe`, `.dll`, and `.node`) in the Windows payload, including those inside `app.asar.unpacked`. It SHALL fail if any file is not a PE32+ image for x64, unless it is on a declared allow-list of files that load only into another process of a matching architecture.

#### Scenario: An arm64 addon in the x64 payload

- **WHEN** the Windows x64 payload contains a `pty.node` built for arm64
- **THEN** the check fails, naming the file and its machine type, and nothing is published

#### Scenario: Payload of x64 files

- **WHEN** every PE file in the payload is PE32+ x64
- **THEN** the check passes

### Requirement: Linux artifacts are built at the glibc floor

Every published Linux artifact SHALL be compiled, packaged, and staged inside one floor build image. That covers the Desktop AppImage on the tag and `main` channels and every standalone server archive. The image is pinned by digest, provides glibc 2.31 and the pinned Node runtime, and is declared in one place together with the floor. The runner a job lands on SHALL NOT decide the glibc an artifact needs.

#### Scenario: The runner image moves

- **WHEN** the runner image a Linux lane runs on gains a newer glibc
- **THEN** the artifact's native code is still compiled against glibc 2.31

### Requirement: Linux artifacts are checked against the glibc floor before publication

Before an artifact is checksummed, signed, or uploaded, release packaging SHALL read the symbol-version requirements of every ELF file in it for the artifact's architecture. It SHALL fail if any file requires a `GLIBC_` version above 2.31, a `GLIBCXX_` version above 3.4.28, or a `CXXABI_` version above 1.3.12. Files for other architectures SHALL NOT fail the check.

#### Scenario: A native addon built against a newer glibc

- **WHEN** a Linux artifact contains an x64 `pty.node` that requires `GLIBC_2.42`
- **THEN** the floor check fails, naming the file and the version, and the artifact is not published

#### Scenario: A bundled library for another architecture

- **WHEN** an x64 artifact contains an armhf library that requires `GLIBC_2.34`
- **THEN** the floor check skips it and does not fail

### Requirement: Linux artifacts start terminals on a clean floor host before merge and publication

Release packaging SHALL extract each Linux artifact in a clean glibc 2.31 environment with no compiler, npm, or system Node. Using the artifact's own runtime, it SHALL start the packaged session holder until it reports ready and run a shell in a PTY through the packaged `node-pty`. Publication SHALL fail if either does not succeed. Pull-request CI SHALL build the x64 AppImage and the x64 server archive in the floor build image, and SHALL run the floor check and this probe on both.

#### Scenario: Holder cannot start on the floor host

- **WHEN** the session holder from a candidate AppImage or server archive exits before it is ready in the clean glibc 2.31 environment
- **THEN** the probe fails with the holder's reported reason and the artifact is not published

#### Scenario: Pull request raises the floor

- **WHEN** a pull request adds a native dependency whose x64 build requires a glibc above 2.31
- **THEN** pull-request CI fails before the change can merge

### Requirement: Prerelease jobs retain the version plan through retries

Every job in a rolling prerelease attempt SHALL use the release base selected by its version planner. Retrying a build job SHALL preserve its planned version and release notes even when new stable release tags exist. A build SHALL fail if its computed version differs from its planned version.

#### Scenario: Stable release is tagged before a retry

- **WHEN** a desktop job is retried after a stable tag is added and the version planner is reused
- **THEN** the retried job uses the planner's original release base and produces the original planned version and notes

#### Scenario: No stable release exists when planning

- **WHEN** a prerelease is planned without a stable release tag and a tag is added before a build retries
- **THEN** the retry continues using the planner's no-tag base

### Requirement: Windows update-test packaging preserves build diagnostics

Preparing the Windows update-test installer SHALL report failed build stages and their exit status to the job log. It SHALL produce a valid next-version installer and update metadata before reporting success. These test artifacts SHALL remain unpublished.

#### Scenario: Packaging fails

- **WHEN** a packaging command fails while preparing the update-test installer
- **THEN** the job fails and preserves the command's diagnostics and exit status in the job log

#### Scenario: Packaging succeeds

- **WHEN** preparation succeeds
- **THEN** the test feed contains the next version's installer and metadata and the script returns only that version on standard output

### Requirement: WebSocket pings cannot exhaust server memory

Every WebSocket the server accepts or opens SHALL bound the automatic pong replies it holds that are not yet written to the connection, at no more than 60 per connection. A peer whose pings would take that count past the bound SHALL be disconnected, and the server SHALL NOT queue further replies for it. The bound SHALL apply before authentication, including on the direct signaling endpoint. Disconnecting that peer SHALL NOT affect the server process, other connections, or any PTY.

#### Scenario: A peer floods pings and never reads the pongs

- **WHEN** a peer connected to the direct signaling endpoint stops reading and keeps sending pings
- **THEN** the server disconnects that peer instead of queuing a pong for every ping

#### Scenario: A peer that reads its replies stays connected

- **WHEN** a peer sends pings in batches no larger than the bound and reads each pong as it arrives
- **THEN** the server keeps the connection open and answers every ping

### Requirement: Ended terminals do not count toward the session limit

Only running terminals SHALL count toward the server's terminal session limit. An ended terminal SHALL NOT stop a new terminal from opening.

#### Scenario: Opening a terminal after many have ended
- **WHEN** more terminals than the session limit have opened and ended on a running server
- **THEN** a new terminal opens

#### Scenario: The limit counts running terminals
- **WHEN** the session limit is reached and one of the running terminals ends
- **THEN** a new terminal opens
- **AND** the ended terminal's panel still shows its output and exit

### Requirement: A terminal is let go when its panel closes

The server SHALL keep an ended terminal's retained output and exit while its panel is open, except under the ended-terminal bound. When a terminal's panel or project closes, the server SHALL let the terminal go: at once if it has ended, or once it ends if it is running and has no panel by then. Once a terminal is let go, the server and its Desktop host SHALL hold nothing more for it, and it SHALL no longer be readable, writable, or subscribable.

#### Scenario: Closing the panel of an ended terminal
- **WHEN** a terminal has ended and its panel is closed
- **THEN** the server no longer holds the terminal, its retained output, or its activity state
- **AND** Desktop no longer holds recent output for it

#### Scenario: Closing the panel of a running terminal
- **WHEN** a terminal's panel is closed while it is running, and it then ends without a panel
- **THEN** the server lets the terminal go once its exit has been delivered

#### Scenario: A running terminal that gets a panel again
- **WHEN** a terminal's panel is closed while it is running, and it is given a panel again before it ends
- **THEN** the terminal is kept after it ends, with its output and exit

#### Scenario: Closing a project
- **WHEN** a project with ended terminals is closed
- **THEN** the server lets those terminals go

#### Scenario: Moving a panel to another project
- **WHEN** a terminal panel is moved to another project
- **THEN** the terminal is kept

### Requirement: Ended terminals are bounded

The server SHALL keep at most as many ended terminals as its session limit. When another terminal ends beyond that, the server SHALL let go of the terminal that ended longest ago.

#### Scenario: More ended terminals than the limit
- **WHEN** more terminals than the session limit have ended with their panels still open
- **THEN** the server keeps only as many ended terminals as the limit, letting go of those that ended first

### Requirement: A failed read is not corrupt state

A state file SHALL be judged corrupt only from content that was read in full: blank, unparseable, or failing validation. When reading a state file or its previous committed copy fails with a filesystem error other than the file not existing, the load SHALL fail with a read error that carries the original system error as its cause. No file SHALL be moved aside, no previous copy SHALL be loaded in its place, no store SHALL be emptied or reset, and no recovery notice SHALL be given. Nothing SHALL write that store during the same run as though it were empty, and the user SHALL NOT be offered to start it fresh.

#### Scenario: Too many open files while reading paired devices

- **WHEN** reading the paired remote device list fails because the process has too many open files
- **THEN** the load fails with that error, the list is not moved aside, no device loses its pairing, and no reset notice is shown

#### Scenario: Read error on canonical settings with a valid previous copy

- **WHEN** reading the server settings fails with an input/output error and a valid previous copy exists
- **THEN** the load fails with that error, the current settings file stays in place, and the previous copy is not loaded or restored

#### Scenario: Read error on the previous copy

- **WHEN** a canonical file is missing or corrupt and reading its previous copy fails with a permission error
- **THEN** the load fails with that error and neither file is moved aside, even if the user chose to start that state fresh

#### Scenario: Read error on a rebuildable record

- **WHEN** reading a session-holder record fails with an input/output error
- **THEN** the record is not moved aside, no rebuild is reported, and the holder it names is not treated as gone

#### Scenario: A write after a failed load

- **WHEN** reading the push enrolments, a provider vault scope, MCP capability digests, forge settings, worktree prompt preferences, or the recording-roots index fails with a read error
- **THEN** nothing saves that file over its unread content during the same run

#### Scenario: Desktop startup read error

- **WHEN** Desktop cannot read one of its startup settings files because of a read error
- **THEN** the startup recovery offers Retry, does not offer Start fresh, and gives no started-fresh notice

#### Scenario: Retry after the condition clears

- **WHEN** a load failed with a read error and the condition has since cleared
- **THEN** loading again reads the unchanged file and returns its content

### Requirement: A session holder launch does not depend on watching the holder directory

A session holder launch SHALL settle on what the holder does: ready once its record is in place, failed when its process exits or cannot be started first, or abandoned when the caller or server leaves. Being unable to watch the holder directory, whether the watch cannot be opened or fails after opening, SHALL NOT fail the launch, add a time limit to it, or keep it from settling once the record is in place.

#### Scenario: File watches are exhausted when a terminal starts

- **WHEN** the server launches a session holder and opening a watch on the holder directory fails with EMFILE or ENOSPC
- **THEN** the launch succeeds once the holder's record is in place
- **AND** the terminal starts

#### Scenario: The watch fails after it opened

- **WHEN** the watch on the holder directory reports an error while a holder is starting
- **THEN** the launch is not failed and succeeds once the holder's record is in place

#### Scenario: A holder exits while the directory cannot be watched

- **WHEN** the holder directory cannot be watched and the launched holder exits before it is ready
- **THEN** the launch fails with the holder's exit status, as it does when the directory is watched

#### Scenario: A launch is abandoned while the directory cannot be watched

- **WHEN** the holder directory cannot be watched and the caller abandons the launch before the holder is ready
- **THEN** the launch fails with the caller's reason and the holder it started is ended

### Requirement: A failing client listener stays local to that listener

`TerminayClient` SHALL isolate each call to an event, resync or
connection-state listener. A listener that throws SHALL NOT disconnect the
client, reject pending requests, drop subscriptions, interrupt the operation
that notified it, or stop other listeners being notified. The client SHALL
report what was thrown to its `onListenerError` hook, else `console.error`.
Transport and frame-decoding failures SHALL still disconnect the client.

#### Scenario: An event listener throws

- **WHEN** a subscription's event listener throws while a request is pending
- **THEN** the client stays connected, the request still completes, the
  subscription's other listeners and other subscriptions keep receiving events,
  and the error is reported with the subscription's id

#### Scenario: A resync listener throws

- **WHEN** a resync listener throws
- **THEN** the client stays connected, later events are still delivered, and
  the error is reported

#### Scenario: A connection-state listener throws

- **WHEN** a connection-state listener throws while the client connects, closes
  or becomes stale
- **THEN** that operation completes as it would without the listener, and the
  error is reported

#### Scenario: A late listener throws during replay

- **WHEN** a listener attached after events were buffered throws on the first
  replayed event
- **THEN** it still receives the rest of the replay and the client stays
  connected

#### Scenario: The error hook throws

- **WHEN** the `onListenerError` hook itself throws
- **THEN** the client stays connected and the error goes to `console.error`

#### Scenario: The transport fails or a frame cannot be decoded

- **WHEN** the transport's incoming stream fails or delivers a malformed frame
- **THEN** the client disconnects, rejects pending requests and becomes stale

### Requirement: Large JSON query results travel in the frame body

A client SHALL be able to opt in to body-carried query results by listing
`query.result-body` among the capabilities in its hello. The server SHALL
honour that opt-in for the connection. For such a client, when a successful
JSON query result would make the `query_result` header exceed the connection's
header limit, the server SHALL send the result as canonical UTF-8 JSON in the
frame body, with `resultInBody: true` and `bodyLength` in the header and no
`result`. The server SHALL NOT send `resultInBody` to a client that did not opt
in.

#### Scenario: A result larger than the header limit

- **WHEN** a client that lists `query.result-body` makes a query whose JSON
  result encodes to 200 KB
- **THEN** the result arrives in the frame body with `resultInBody: true`, and
  the client's query returns the same JSON value it would have returned from
  the header

#### Scenario: A result that fits the header

- **WHEN** a client that lists `query.result-body` makes a query whose JSON
  result fits the header limit
- **THEN** the result is carried in the header and the frame has no body

#### Scenario: A client that does not opt in

- **WHEN** a client that does not list `query.result-body` makes a query whose
  JSON result is too large for the header
- **THEN** it receives a `query_result` with a structured `resource` error, no
  envelope field it does not know, and its connection stays open

### Requirement: Body-carried query results are bounded by the frame limits

A body-carried query result SHALL fit both the connection's body limit and its
total frame limit. A result that fits neither, or fits the body limit but not
the frame limit, SHALL fail with a `query_result` carrying a structured
`resource` error, and the connection SHALL stay open.

#### Scenario: A result larger than the body limit

- **WHEN** a query's JSON result is larger than the body limit
- **THEN** the client receives a structured `resource` error and can make
  further queries on the same connection

#### Scenario: A result that fits the body but not the frame

- **WHEN** a query's JSON result fits the body limit but its frame, with the
  header, exceeds the frame limit
- **THEN** the client receives a structured `resource` error

### Requirement: Body-carried query results are validated on both ends

A `query_result` that carries `resultInBody` SHALL be valid only when
`resultInBody` is `true`, `ok` is `true`, `bodyLength` is present and equals
the body's length, and `result` is absent. Any other combination SHALL be
rejected as malformed. A JSON query result that has a body but no
`resultInBody` SHALL be rejected. The client SHALL decode the body as fatal
UTF-8, parse it as JSON, and check it as a JSON value before returning it, and
SHALL fail the query with an invalid-response error otherwise.

#### Scenario: Marker with the wrong shape

- **WHEN** a `query_result` carries `resultInBody: false`, or `resultInBody`
  with `ok: false`, without `bodyLength`, or together with `result`
- **THEN** envelope validation rejects it

#### Scenario: A body without the marker

- **WHEN** a JSON query's `query_result` has a body and no `resultInBody`
- **THEN** the client fails the query with an invalid-response error

#### Scenario: A malformed body

- **WHEN** a client receives a `resultInBody` result whose body is not valid
  UTF-8 or not valid JSON
- **THEN** the query fails with an invalid-response error and no value is
  returned

### Requirement: Ordered client WebSocket transport sends

The client WebSocket byte transport SHALL write accepted frames in the order
their `send` calls were made. While an earlier send is waiting for transport
backpressure, a later send SHALL NOT write its frame before it. A send's abort
signal SHALL reject that send without failing the transport and without
changing the order of the sends around it.

#### Scenario: A small frame does not overtake a large frame

- **WHEN** a large frame is waiting for backpressure and a later small frame is sent
- **THEN** the small frame is written only after the large frame has been written

#### Scenario: An aborted queued send leaves the order intact

- **WHEN** a send queued between two unordered sends is aborted before it writes
- **THEN** it rejects without writing, the transport stays open, and the later send still writes after the earlier one

#### Scenario: Aborting a send does not fail the transport

- **WHEN** a send is aborted while it waits for backpressure or after its frame has been handed to the socket
- **THEN** that send rejects and the transport stays open

### Requirement: Bounded inbound queue on the server WebSocket transport

The server WebSocket byte transport SHALL bound the inbound frames it buffers
for a consumer that is not reading. A frame that would take the queued byte
count above the transport's queue limit SHALL fail the transport closed with a
`resource` reason and retain no queued frames; a frame arriving after that
failure SHALL be discarded. A frame handed directly to a consumer that is
already waiting SHALL NOT count against the limit.

#### Scenario: A client floods the server WebSocket transport

- **WHEN** an authenticated client sends binary frames faster than the server consumes them until the queued bytes would exceed the transport's queue limit
- **THEN** the transport fails the connection with a `resource` close reason and retains no queued frames

#### Scenario: A frame that exactly fills the queue is retained

- **WHEN** queued frames plus an arriving frame bring the queued byte count exactly to the transport's queue limit
- **THEN** the frame is retained and the transport stays open

#### Scenario: A consumer that reads frees queue budget

- **WHEN** a consumer reads queued frames and a later frame arrives within the freed budget
- **THEN** the later frame is accepted and the transport stays open

#### Scenario: A waiting consumer keeps the queue empty

- **WHEN** the connection consumer is waiting for the next frame and a frame arrives
- **THEN** the frame is handed to the consumer and the queued byte count stays within the limit

#### Scenario: A frame arriving after the transport failed

- **WHEN** a frame arrives after the transport has failed for exceeding the queue limit
- **THEN** the frame is discarded and no queued bytes are retained

### Requirement: A damaged holder runtime in use does not stop terminals starting

On Windows, when the copied holder runtime fails its check before a session holder starts but cannot be moved aside because a holder still runs from it, the runtime SHALL be copied again under a name of its own beside it, and the new holder SHALL start from that copy. A copy SHALL be left untouched while anything runs from it. While it stays in use, later holders SHALL reuse a verified copy beside it. Once it is free, it SHALL be moved aside and replaced under its usual name.

#### Scenario: Damaged copy still in use

- **WHEN** a session holder is about to start, the copied runtime fails its check, and a holder is still running from it
- **THEN** preparing the runtime does not fail, the runtime is copied again under another name, the new holder starts from that copy, and the running holder keeps its terminals

#### Scenario: Next holder while the damaged copy is still in use

- **WHEN** another session holder is about to start while the damaged copy is still in use and a verified copy beside it exists
- **THEN** that copy is reused and nothing is copied again

#### Scenario: A damaged copy beside it is not reused

- **WHEN** the only copy beside the damaged one is incomplete or fails its check
- **THEN** it is not used, a new verified copy is made, and the damaged one is removed once nothing runs from it

#### Scenario: The old holder has gone

- **WHEN** a session holder is about to start after every holder running from the damaged copy has exited
- **THEN** the damaged copy is moved aside and the runtime is copied again under its usual name, a copy beside it that a holder still runs from is kept, and copies nothing runs from are removed

### Requirement: Pruning holder runtime copies keeps the copies in use

On Windows, pruning the copied holder runtimes SHALL keep the copy the current preparation chose, every copy something still runs from, and any copy of the build being made or made beside the usual one in the last ten minutes, and SHALL remove the others. A copy that cannot be removed SHALL be kept, and SHALL NOT fail the start of a session holder.

#### Scenario: Pruning right after the fallback

- **WHEN** pruning runs after the runtime was copied beside a damaged copy in use, before any holder has started from the new copy
- **THEN** both the new copy and the damaged copy in use are kept

#### Scenario: A copy pruning cannot remove

- **WHEN** pruning finds a copy whose files cannot be removed because something still holds them
- **THEN** that copy is kept and the session holder still starts

#### Scenario: Another server's fresh copy is spared

- **WHEN** one server prunes while another server of the same build has just made a copy beside the usual one and has not yet started a holder from it
- **THEN** that copy is kept, and it is removed by a later prune once it is older than ten minutes and nothing runs from it

### Requirement: Preparing the holder runtime never deletes another server's fresh copy

On Windows, a new copy of the holder runtime SHALL be moved into place without removing anything at its destination. When another server of the build has just put a copy there, that copy SHALL be checked and used, and SHALL NOT be deleted.

#### Scenario: Two servers recover the same damaged copy

- **WHEN** two servers of one build find the same damaged copy, and one sets it aside and installs a new copy while the other is still copying
- **THEN** the other server uses the copy already installed, and leaves it untouched

### Requirement: File-sized text in a command travels in the frame body

A command that sends a file's contents, an editor draft or a language
document SHALL be able to carry that text in the frame body, with only
identity and revision metadata in the JSON header, so that the 64 KB header
limit never bounds it. The server SHALL bound such a body with the operation's
own limit as well as the connection's body and frame limits, and SHALL reject
a command that carries the same text in both the header and the body.

#### Scenario: A command whose text exceeds the header limit

- **WHEN** a client sends a 70 KB draft with `files.edit`
- **THEN** the frame's header stays under the header limit and the draft
  travels in the body

#### Scenario: The same text in header and body

- **WHEN** a command carries the text in both its payload and its body
- **THEN** the server rejects it with a `validation` error and the connection
  stays open

### Requirement: Refused client hellos are answered and closed

The server SHALL answer every client hello that passes frame validation, and SHALL close the connection after refusing one. An authenticated hello whose protocol range does not overlap the server's SHALL receive `incompatible_version`; one whose range is inverted SHALL receive a `validation` error. Authentication SHALL be decided first. A refused connection SHALL open no session, dispatch nothing, and be reported closed once.

#### Scenario: Client protocol range does not overlap the server's

- **WHEN** an authenticated client sends a hello whose protocol range is entirely older or entirely newer than the server's
- **THEN** the server replies with `incompatible_version` stating its supported range, the requested range and an `incompatible` error, sends nothing further, and closes the connection

#### Scenario: Client protocol range is inverted

- **WHEN** an authenticated client sends a hello whose protocol minimum is above its maximum
- **THEN** the server replies with a `validation` error, sends nothing further, and closes the connection

#### Scenario: Unauthenticated client with an incompatible range

- **WHEN** a client that fails authentication sends a hello whose protocol range does not overlap the server's
- **THEN** the server replies only with `unauthorized`, never `incompatible_version`, and closes the connection

#### Scenario: Nothing runs behind a refused hello

- **WHEN** a client pipelines a query behind a hello the server refuses
- **THEN** no connection-opened observer is told about it, no operation is dispatched, the connection is reported closed once, and its slot in the server's connection limit is released

#### Scenario: Peer leaves before the refusal is written

- **WHEN** the transport fails while the server is writing the refusal
- **THEN** the connection still closes and ends without an error

### Requirement: Server performance snapshot

Every Terminay Server SHALL advertise the `server-performance.v1` capability and answer its `server-performance.snapshot` query for any authenticated connection with read scope. The server SHALL measure only when asked, measuring its own process over one window of at most one second and reading the process table before and after it under a bounded deadline, SHALL share one measurement between concurrent requests, and SHALL NOT sample on a timer between requests. CPU percent SHALL be a percent of one CPU over that window.

#### Scenario: Snapshot contents

- **WHEN** a read-scoped client queries `server-performance.snapshot`
- **THEN** it receives the measurement time, the server process's CPU percent, resident memory, used heap, and event-loop delay, and whether per-terminal disk counters are available
- **AND** one entry per terminal session with its session and project identity and either its shell process tree's CPU percent, resident memory, disk read and write rates, and process count, or an unavailable outcome naming why

#### Scenario: Nothing identifying

- **WHEN** the snapshot is answered
- **THEN** no entry carries a terminal title, command line, argument, working directory, environment value, PTY byte, file path, or another host process

#### Scenario: Measured over the window

- **WHEN** a terminal is busy and the snapshot is the first one the server has answered
- **THEN** its CPU percent reflects its use during the measurement window rather than zero

#### Scenario: Unreadable or ended terminal

- **WHEN** a session's process tree cannot be read, or the session is not running
- **THEN** that session reports an unavailable outcome naming why rather than a zero or stale value

#### Scenario: Measured only when asked

- **WHEN** no client queries the snapshot
- **THEN** the server takes no performance measurements

#### Scenario: Concurrent requests

- **WHEN** two clients query the snapshot while a measurement is in progress
- **THEN** both receive the result of that one measurement

#### Scenario: Bounded session list

- **WHEN** the server has more terminal sessions than the snapshot's bound
- **THEN** the snapshot lists sessions up to the bound and states how many it left out

#### Scenario: Automation space withheld

- **WHEN** a connection that did not negotiate automations queries the snapshot
- **THEN** sessions in the automation space are not listed, take no place in the bound, and are not counted as left out

#### Scenario: Credential bound to a project or session

- **WHEN** a connection whose credential is bound to one project or one terminal session queries the snapshot
- **THEN** it lists only that project's sessions or that one session, as the terminal listing would

### Requirement: Server storage failures are named to the client

When a client protocol command fails because the server's storage refused a
filesystem operation, the server SHALL return a structured error that names the condition, and SHALL NOT
return a generic command failure. The error SHALL carry a stable
`details.reason`:

| Condition | Code | `details.reason` | Message | Retryable |
| --- | --- | --- | --- | --- |
| No space left | `unavailable` | `storage_full` | The server's disk is full | yes |
| Disk quota exceeded | `resource` | `storage_quota_exceeded` | The server's disk quota is exceeded | yes |
| Read-only filesystem | `unavailable` | `storage_read_only` | The server's storage is read-only | no |
| Permission refused inside the server data root | `unavailable` | `storage_permission` | The server does not have permission to access its data folder | no |
| Permission refused elsewhere | `unavailable` | `storage_permission` | The server does not have permission to access that file or folder | no |

The condition SHALL be recognised when a server service wraps the underlying
system error in its own failure, including a command that reports failure inside
its result. Only a refused filesystem operation SHALL be reported this way: an
exhausted file-watch limit, a refused process signal and a refused program launch
SHALL NOT. The error SHALL NOT carry a filesystem path or the platform's error
text; the server SHALL log the underlying error for its operator. A storage
failure SHALL remain distinct from an authorization failure.

A refusal that an operation defines for itself, such as a project start whose
chosen folder cannot be read or a vault operation's sanitized failure, SHALL
stay as that operation defines it. Queries
and the output of programs the server runs, such as Git, are not classified.

#### Scenario: Full disk while saving the workspace

- **WHEN** a command that commits workspace state fails because the disk is full
- **THEN** the client receives `unavailable` with the message "The server's disk is full", reason `storage_full` and retryable set

#### Scenario: Disk quota exceeded

- **WHEN** a command's write is refused because the disk quota is exceeded
- **THEN** the client receives `resource` with reason `storage_quota_exceeded` and retryable set

#### Scenario: Read-only storage

- **WHEN** a command's write is refused because the filesystem is read-only
- **THEN** the client receives reason `storage_read_only` with retryable unset

#### Scenario: Permission refused in the data root

- **WHEN** a command's write to a path inside the server data root is refused for lack of permission
- **THEN** the message names the server's data folder and carries no path

#### Scenario: Permission refused outside the data root

- **WHEN** a command's file operation outside the server data root is refused for lack of permission
- **THEN** the message names the file or folder generically and does not mention the data folder

#### Scenario: Wrapped failure in a file save

- **WHEN** a file save fails because the disk is full
- **THEN** the command fails with reason `storage_full` and the retained draft is unchanged

#### Scenario: Device without scope

- **WHEN** a device without write scope sends a command while the disk is full
- **THEN** it receives the authorization error, not a storage failure

#### Scenario: Deliberate project start refusal

- **WHEN** a project start names a folder the server account cannot read
- **THEN** the command keeps the project start refusal and its reason

#### Scenario: Nothing is committed

- **WHEN** a workspace command fails with a server storage failure
- **THEN** the workspace revision is unchanged and no workspace change is published

#### Scenario: Watch limit is not a full disk

- **WHEN** a command fails because the system's file-watch limit is exhausted
- **THEN** the client is not told the disk is full

### Requirement: Clients present server storage failures as sent

A client SHALL present a server storage failure with the server's message. It
SHALL NOT replace that message with connection-loss, reconnect, access-denied or
unsupported-operation wording, and SHALL NOT hide the failure while treating it
as a transport failure.

#### Scenario: Creating a project on a full disk

- **WHEN** a person creates a project and the server answers that its disk is full
- **THEN** the person sees "The server's disk is full"

#### Scenario: Feature failure on a full disk

- **WHEN** a project feature's operation fails with a server storage failure
- **THEN** its failure notice states the server's message and does not ask the person to reconnect

#### Scenario: Project root update on a full disk

- **WHEN** a project root update fails with a server storage failure
- **THEN** the person is not told the server lacks support for root updates

### Requirement: Closing a WebSocket transport always closes its socket

Closing or failing a WebSocket byte transport SHALL start closing the underlying socket with a code and reason the WebSocket API in use accepts, so the far end observes the close. A client transport SHALL close with 4002 for a protocol error, 4008 for a refused credential, 4013 for an unavailable stream, and 1000 for any other reason. The close reason SHALL be at most 123 UTF-8 bytes. A transport SHALL NOT report itself closed or failed without having started closing its socket.

#### Scenario: The client closes after a protocol error

- **WHEN** a browser client's transport receives a frame it cannot accept and closes as a protocol error
- **THEN** the server receives a close with code 4002

#### Scenario: A send fails in a browser client

- **WHEN** a send on a browser client's transport fails and the transport fails as unavailable
- **THEN** the server receives a close with code 4013

#### Scenario: The client closes for a refused credential

- **WHEN** a browser client's transport closes because its credential was refused
- **THEN** the server receives a close with code 4008

#### Scenario: The client closes normally

- **WHEN** a browser client's transport closes for a normal reason
- **THEN** the server receives a close with code 1000

#### Scenario: The close reason is long

- **WHEN** a client or server transport closes with a reason longer than 123 UTF-8 bytes
- **THEN** the far end receives the close with that reason cut to at most 123 bytes without splitting a character

### Requirement: A terminal still starting holds its place

A terminal SHALL count toward the server's terminal session limit and SHALL hold its session id from the moment it is requested until it has opened or failed to open. Terminals requested at the same time SHALL NOT together exceed the session limit or share a session id. A terminal that fails to open SHALL give its place back.

#### Scenario: Terminals opened together at the session limit
- **WHEN** two terminals are requested together and only one more fits within the session limit
- **THEN** one terminal opens
- **AND** the other fails with `session_limit` without starting a process

#### Scenario: Terminals opened together with the same id
- **WHEN** two terminals with the same session id are requested together
- **THEN** one terminal opens
- **AND** the other fails with `session_exists` without starting a process

#### Scenario: A terminal that fails to open
- **WHEN** one place is left under the session limit and a terminal's process fails to start
- **THEN** a new terminal with the same session id opens

### Requirement: Shutdown ends a terminal that is still starting

Once the server's terminal service begins shutting down, a terminal whose process is still starting SHALL be ended: its process SHALL be killed as soon as it starts, and opening the terminal SHALL fail with `service_shutdown`. This SHALL hold for a shutdown that ends terminals and for one that lets running terminals go for the next server. A shutdown that ends terminals SHALL also wait, for at most one second and alongside ending the running terminals, for processes still starting.

#### Scenario: Quitting while a terminal is starting
- **WHEN** a terminal's process is still starting when the server ends its terminals, and it starts within the wait
- **THEN** the process is killed before shutdown completes
- **AND** opening the terminal fails with `service_shutdown`

#### Scenario: A process that starts after shutdown's wait
- **WHEN** a terminal's process starts only after shutdown's wait has ended
- **THEN** the process is killed as soon as it starts
- **AND** opening the terminal fails with `service_shutdown`

#### Scenario: Restarting the server while a terminal is starting
- **WHEN** a terminal's process is still starting when the server lets its running terminals go for the next server
- **THEN** shutdown does not wait for it
- **AND** the process is killed as soon as it starts, so no terminal that failed to open is recovered by the next server
- **AND** opening the terminal fails with `service_shutdown`

#### Scenario: Ending terminals and then letting them go
- **WHEN** the server ends its terminals and then lets them go for the next server while a terminal's process is still starting
- **THEN** the process is killed as soon as it starts

### Requirement: A document keeps its Desktop byte endpoint

Desktop SHALL hand a Local document one byte endpoint per load, as soon as the document can receive it, and SHALL keep it when the load finishes. If none was handed over by then, Desktop SHALL hand one over. Desktop SHALL replace the endpoint only when the document reloads or asks for a replacement. A client whose Local endpoint is replaced while it is in use SHALL be told that the endpoint ended, and SHALL have none of its unsent frames delivered on the new one.

#### Scenario: Load finishes after the client has spoken

- **WHEN** a document sends its client hello before its load finishes
- **THEN** the hello reaches the server on the endpoint it was sent on
- **AND** the server accepts one connection for that load

#### Scenario: Endpoint was not handed over early

- **WHEN** a document's load finishes and no endpoint has been handed over
- **THEN** Desktop hands one over

#### Scenario: Reload while the outgoing page recovers

- **WHEN** a document reloads and the outgoing page asks for a replacement before the new page can receive one
- **THEN** the new page is handed its own endpoint and does not wait for its deadline

#### Scenario: Reload or replacement

- **WHEN** a document reloads, or asks for a replacement
- **THEN** Desktop hands over one fresh endpoint and retires the previous one

#### Scenario: In-page navigation

- **WHEN** a document navigates within itself without loading again
- **THEN** its endpoint stays in use

#### Scenario: Endpoint replaced under a live client

- **WHEN** another Local endpoint reaches a document whose client is using the first
- **THEN** that client is told its endpoint ended and recovers without waiting for its deadline

#### Scenario: Abandoned attempt still waiting to send

- **WHEN** an attempt is abandoned while its hello waits for an endpoint, and a replacement is asked for
- **THEN** the abandoned hello is never sent on the replacement

### Requirement: The health probe contains a request it cannot read

The server's unauthenticated health probe listener SHALL answer a `GET` or `HEAD` request whose target cannot be parsed as a URL with `400` and a fixed body that does not repeat the target, under the same security headers as its other responses. It SHALL answer any other method that reaches its request handler with `405` whatever the target. It SHALL keep serving after either.

#### Scenario: Unreadable request path

- **WHEN** a client sends `GET // HTTP/1.1` or `HEAD // HTTP/1.1` to the health port
- **THEN** the listener answers `400` with its security headers, and no body for `HEAD`
- **AND** a following `GET /readyz` is answered

#### Scenario: Refused method with an unreadable path

- **WHEN** a client sends `POST // HTTP/1.1` to the health port
- **THEN** the listener answers `405`

### Requirement: A held terminal's process is ended on Windows

On Windows a session holder SHALL end a terminal's process by closing its console once, without a signal. A terminal that has printed nothing yet SHALL have its console closed when its first output arrives, or with the holder's exit. A closed console SHALL get no more input or resizes. This covers closing or signalling the terminal, and closing the holder. Ending a terminal that has printed nothing yet SHALL NOT raise an error that nothing catches.

#### Scenario: A kept terminal running a job is closed

- **WHEN** a user closes a held terminal on Windows while another terminal is open
- **THEN** its shell ends
- **AND** its console is closed once
- **AND** the other terminal keeps running

#### Scenario: A terminal is closed before its first output

- **WHEN** a held terminal on Windows is closed before it prints and its first output then arrives
- **THEN** its shell ends
- **AND** the holder and its other terminals keep running

#### Scenario: A signal is sent to a held terminal

- **WHEN** a signal is sent to a held terminal on Windows
- **THEN** its console is closed and its shell ends
- **AND** closing the terminal afterwards does not close the console again

#### Scenario: Input or a resize follows a signal

- **WHEN** input or a resize arrives for a held terminal on Windows whose console has been closed
- **THEN** it is not passed to the console

#### Scenario: The holder closes

- **WHEN** a session holder on Windows closes with live terminals
- **THEN** each terminal's shell ends
- **AND** each console is closed once

### Requirement: Large JSON command results travel in the frame body

For a client advertising `command.result-body`, a successful JSON command result above the header limit SHALL travel as canonical UTF-8 JSON in the frame body. The server SHALL set `resultInBody: true` and a matching `bodyLength` and omit the inline `result`. The body and frame limits SHALL apply. Both ends SHALL validate this framing.

#### Scenario: A committed result exceeds the header limit

- **WHEN** an opted-in client receives an oversized JSON command result within the body and frame limits
- **THEN** the client returns the same result and revision as it would from a header result

#### Scenario: A client does not opt in

- **WHEN** a client without the capability requests a command whose result exceeds the header limit
- **THEN** it receives a structured resource error and the connection stays open

#### Scenario: Invalid command result body metadata

- **WHEN** a command result carries an undeclared body, an incorrect body length, or a body marker alongside an inline result or an error
- **THEN** it is rejected as malformed

#### Scenario: A command result fits the header

- **WHEN** a successful command result fits the header
- **THEN** the result travels inline with no body

#### Scenario: The command result exceeds the frame budgets

- **WHEN** a result cannot fit within both the body and total frame limits
- **THEN** the server returns a structured resource error and keeps the connection open

#### Scenario: Invalid body data

- **WHEN** a declared result body is not canonical UTF-8 JSON
- **THEN** the client rejects the result as invalid

### Requirement: Oversized subscription events signal resynchronization

If a visible non-terminal event would exceed the frame limits, the server SHALL deliver an `event_resync` marker for that subscription and event watermark to a client that advertises `events.resync`. This SHALL apply to live and replayed events. The marker SHALL carry no snapshot and later events SHALL remain deliverable.

#### Scenario: An event exceeds the connection's frame limits

- **WHEN** an authorized live or replayed subscription event exceeds a frame limit
- **THEN** the subscriber receives a snapshot-free resync marker with that event's revision and cursor and can receive the next event

### Requirement: Stable release publication waits for verified assets

A stable GitHub release SHALL stay a draft while the workflow attaches and verifies the exact Desktop and standalone server asset set. The workflow SHALL attach the three stable update metadata files after the release notes and verify their attached bytes and the embedded CLI signing key before publishing the release as latest. npm publication of the matching CLI SHALL wait until the GitHub release and both standalone archives are public.

#### Scenario: Build or verification is in progress or fails

- **WHEN** a stable release has missing, invalid, or unverified assets
- **THEN** the release remains a draft and consumers continue to resolve the previous latest release

#### Scenario: Verification succeeds

- **WHEN** the notes, signed standalone archives, Desktop payloads, attached metadata, and embedded CLI signing key pass the release checks
- **THEN** the workflow publishes that stable release as latest with all downloads available
- **AND** the matching npm CLI can publish

#### Scenario: Retry an unfinished release on the same commit

- **WHEN** the workflow runs again on the source commit of the newest stable tag and its release is missing or still a draft
- **THEN** the workflow uses that same tag and source commit and can finish a partial upload

#### Scenario: Retry a published or superseded stable release

- **WHEN** the workflow runs again on the source commit of a published stable release or a stable tag superseded by a newer stable tag
- **THEN** it does not republish that version or change its assets
