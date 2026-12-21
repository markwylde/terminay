# local-desktop-diagnostics Specification

## Purpose

Terminay Desktop continuously records a bounded, local diagnostic history so a packaged application can be investigated without launching it from a terminal or leaving developer tools open, while excluding terminal content, credentials, project content, and other user data that is not needed to identify a failing component and lifecycle transition.

## Requirements

### Requirement: Bounded local diagnostic history

Terminay Desktop SHALL continuously record a bounded, local diagnostic history that distinguishes application startup and shutdown, main-process failures, renderer white screens and crashes, renderer hangs, Electron child-process failures, and embedded Local server failures. The default history SHALL cover the preceding 24 hours and SHALL never be uploaded automatically.

#### Scenario: Packaged launch without a terminal

- **WHEN** a packaged Desktop build is launched with no visible terminal
- **THEN** a readable versioned application log is created in the platform Diagnostics folder
- **AND** a clean exit is marked when the application shuts down normally

#### Scenario: History retained for the default window

- **WHEN** diagnostics are inspected after a failure
- **THEN** the recorded history covers the preceding 24 hours
- **AND** no artifact has been uploaded or transmitted automatically

### Requirement: Diagnostic ownership stays in Desktop main

Terminay Desktop main SHALL own diagnostic collection, storage, retention, and reveal/clear actions. Filesystem writes and Electron process inspection SHALL NOT move into a renderer or the server-bundled workspace UI. Each Desktop renderer SHALL be treated as an untrusted diagnostic source: main observes bounded Electron lifecycle and console events for a known `WebContents`, and a renderer SHALL NOT receive a general-purpose logging IPC method, file path, file handle, or permission to read existing diagnostics. A renderer SHALL report diagnostics to main only through closed values that main validates, from the top-level document bound to that window: whether a connected server has diagnostics on, and which connection milestone its window reached. Main SHALL refuse any other value and SHALL record nothing else the renderer supplies.

#### Scenario: Renderer requests diagnostic authority

- **WHEN** renderer code attempts to write, name, or read a diagnostic artifact
- **THEN** no such capability exists and the write is refused
- **AND** the only renderer-derived evidence is what main observes from bounded Electron lifecycle and console events for a known `WebContents`, and the closed values it validates

#### Scenario: Bootstrap and recovery evidence

- **WHEN** canonical renderer bootstrap or terminal-recovery observations report release evidence
- **THEN** they use one bounded, observation-only renderer callback with no privileged preload or IPC diagnostics channel
- **AND** absence or failure of that callback does not alter startup, workspace reconciliation, or recovery

#### Scenario: Renderer reports something other than a milestone

- **WHEN** a renderer reports a value outside the closed milestone set, or a document other than the window's bound top-level document reports one
- **THEN** nothing is recorded and Desktop keeps running

### Requirement: Embedded and remote server diagnostic boundaries

Desktop SHALL record bounded lifecycle failures from its in-process embedded Local Terminay Server composition, routing that application logging through the bounded main-process output route rather than a fictitious child stdout/stderr boundary. Diagnostics SHALL NOT capture PTY streams or shell-process output. Diagnostics for a standalone or remote Terminay Server SHALL remain owned by that server host.

#### Scenario: Embedded server failure

- **WHEN** the embedded Local server fails during startup, runtime, or shutdown
- **THEN** its bounded semantic lifecycle and application error metadata are recorded
- **AND** no PTY output or shell-process output is recorded

#### Scenario: Connecting to a remote server

- **WHEN** Desktop connects to a standalone or remote Terminay Server
- **THEN** that server's service logs are not copied into Desktop diagnostics

### Requirement: Diagnostics folder and artifact set

Desktop SHALL use Electron's platform application log directory, referred to in product behaviour and UI as the **Diagnostics folder** rather than one literal path on every platform. The folder SHALL contain timestamped line-oriented application log segments for the current and recent launches, local native crash dumps collected by Electron Crashpad, optional Chromium performance traces written only while performance logging is enabled, and a small launch marker used to distinguish a clean exit from an interrupted session.

#### Scenario: Locating diagnostics on macOS

- **WHEN** a user opens the Diagnostics folder on macOS
- **THEN** the default location is `~/Library/Logs/Terminay`
- **AND** Linux and Windows use Electron's platform-appropriate application log directory

#### Scenario: Interrupted session

- **WHEN** a launch ends without a clean exit
- **THEN** the launch marker distinguishes that interrupted session from a clean exit

### Requirement: Application log record format

Application logs SHALL use UTF-8 JSON Lines. Every complete line SHALL be independently readable and parseable and SHALL contain a schema version, UTC timestamp, severity, component, stable event name, launch id, and bounded event fields. A formatted message and stack MAY be included when safe. Multiline and control characters SHALL be escaped.

#### Scenario: Renderer attempts to forge entries

- **WHEN** renderer output contains newlines or control characters
- **THEN** those characters are escaped before persistence
- **AND** the output cannot forge additional log entries

#### Scenario: Reading one line in isolation

- **WHEN** a single log line is read on its own
- **THEN** it parses independently and carries schema version, UTC timestamp, severity, component, stable event name, launch id, and bounded event fields

### Requirement: Launch identification and environment record

Launch ids SHALL be random correlation values that grant no authority. A new launch SHALL record the Terminay, Electron, Chromium, Node, operating-system, and architecture versions plus whether the previous launch ended cleanly. It SHALL NOT record usernames, device names, environment variables, command-line secrets, project roots, or connection credentials.

#### Scenario: New launch record

- **WHEN** Desktop starts a new launch
- **THEN** the launch records Terminay, Electron, Chromium, Node, operating-system, and architecture versions and whether the previous launch ended cleanly
- **AND** it records no username, device name, environment variable, command-line secret, project root, or connection credential

### Requirement: Native crash dump collection

Crash reporting SHALL start before any renderer is created, SHALL store dumps locally, and SHALL have upload disabled. Native crash dumps are diagnostic binaries and SHALL NOT be presented as a substitute for the readable application log or as directly human-readable.

#### Scenario: Native crash

- **WHEN** a native crash occurs
- **THEN** Crashpad writes a local dump with upload disabled
- **AND** the readable application log remains the primary evidence

### Requirement: Always-on lifecycle and failure coverage

The normal diagnostic level SHALL record Desktop main startup milestones, readiness, window creation/destruction, and clean shutdown; main-process warnings, uncaught exceptions, unhandled rejections, stdout, and stderr originating from Terminay application code; renderer information, warnings, errors, uncaught errors, unhandled rejections, preload failures, failed loads, and failed navigations; unexpected renderer exit with Electron's reason and exit code including crash, out-of-memory, killed, launch-failed, integrity-failure, and memory eviction outcomes; unexpected GPU, network-service, audio-service, and other Electron child-process exits with their bounded type, service name, reason, and exit code; renderer `unresponsive` and later `responsive` transitions; bounded process memory and CPU metrics when a process becomes unresponsive or unexpectedly exits; and diagnostic-writer, cleanup, crash-dump, and retention failures.

#### Scenario: Distinct renderer failure events

- **WHEN** a renderer load failure, preload failure, crash, out-of-memory termination, or GPU child failure occurs
- **THEN** each produces a distinct stable event
- **AND** the event carries the Electron reason and exit code where available

#### Scenario: Clean lifecycle

- **WHEN** Desktop starts, creates and destroys windows, and shuts down cleanly
- **THEN** startup milestones, readiness, window creation/destruction, and clean shutdown are recorded

### Requirement: Always-on coverage of user-visible operation failures

The normal diagnostic level SHALL record user-visible Git operation failures that are caught and rendered as ordinary UI state, using a stable operation label and sanitized bounded error text, and user-visible embedded Local filesystem-operation failures using only the stable operation name and bounded failure category. These events SHALL NOT record a project id, root, requested path, directory entry, file content, repository or worktree path, ref, command argument, or raw Git output.

#### Scenario: Failed Explorer query

- **WHEN** a Local Explorer filesystem query fails and is rendered as ordinary UI state
- **THEN** the diagnostic records only the stable operation name and bounded failure category
- **AND** no project root or file path is recorded
- **AND** a later successful query does not leave a stale Explorer failure banner

#### Scenario: Failed Git operation

- **WHEN** a Git operation fails and is rendered as ordinary UI state
- **THEN** the diagnostic records a stable operation label and sanitized bounded error text
- **AND** it excludes repository and worktree paths, refs, command arguments, and raw Git output

### Requirement: Always-on coverage of protocol, pairing, and WebRTC lifecycle

The normal diagnostic level SHALL record embedded Local server protocol-stream failures, including a client disconnect racing an event delivery, as a stable bounded error without protocol frames, terminal content, credentials, or remote addresses. It SHALL record hosted remote pairing signaling lifecycle — advertisement, host-registered, pairing or device-host socket close, automatic QR rotation, client-join, and registration failure — using only origin class (`manager`, `session`, `loopback`, `other`), close-code, close-reason class, and remaining TTL, and SHALL NOT record pairing URLs, fragments, PINs, room ids, session ids, or hostnames. After a client has joined, it SHALL record hosted remote WebRTC liveness: peer and ICE state changes, ICE disconnect grace start/clear/expiry, data-channel open/close, and application-lane counters (inbound/outbound frame and byte counts, last-activity age, buffered amount, inbound kind class, send failure class), emitted as state changes plus a bounded stall warning when inbound frames continue while outbound frames stop, and a periodic summary while a peer is live. It SHALL record each replacement of a remote window's document channel with its reason class (`document-reload`, `transport-ended`, `transport-failed`, or `reconnect-retry`) and the window's numeric id, as information for a document reload and as a warning otherwise. It SHALL NOT record PTY bytes, keystrokes, protocol payloads, SDP, ICE candidate addresses, or channel labels beyond the fixed set `control`, `application`, `terminal`, `assets`, `asset`, and `api`.

#### Scenario: Client disconnects during event delivery

- **WHEN** a Local protocol client disconnects while an event is being delivered
- **THEN** one bounded connection-failure diagnostic is produced
- **AND** Desktop and its Electron windows remain running

#### Scenario: Remote session accepts input but stops streaming

- **WHEN** a hosted remote session accepts keystrokes but stops streaming PTY output
- **THEN** peer, ICE, and channel state plus application-lane counters showing inbound continuing while outbound stalls are recorded
- **AND** no terminal content is persisted

#### Scenario: Pairing lifecycle

- **WHEN** pairing advertises, registers a host, rotates a QR code, accepts a client join, or fails registration
- **THEN** only origin class, close-code, close-reason class, and remaining TTL are recorded
- **AND** no pairing URL, fragment, PIN, room id, session id, or hostname is recorded

#### Scenario: A remote window's channel is replaced

- **WHEN** Desktop replaces a remote window's document channel
- **THEN** one diagnostic names the reason class and the window id
- **AND** it records no server address, credential, or protocol payload

### Requirement: Always-on coverage of terminal congestion and recovery

The normal diagnostic level SHALL record embedded Local terminal presentation congestion plus renderer recovery starts, retries, checkpoint commits, timeouts, and terminal failures, using only bounded attempt counts, durations, byte positions, queue measurements, and process-local correlation metadata.

#### Scenario: Congestion episode

- **WHEN** a Local terminal congestion episode occurs
- **THEN** the server queue boundary and the renderer's bounded recovery lifecycle are recorded through completion or a visible retryable failure
- **AND** no PTY bytes, session ids, project ids, or terminal titles are persisted

### Requirement: Extension host lifecycle is recorded

The recorded diagnostic history SHALL distinguish every extension host lifecycle transition: child spawn, successful activation, child exit with its exit code or terminating signal, failure, scheduled restart backoff, restart attempt, quarantine, and quarantine clearing. It SHALL also record an error event raised by an extension child process, and the first write to a child that the operating system refused, each with its system error code where one exists. Each record SHALL carry the extension id and, where the transition has one, the consecutive-failure count and the scheduled restart time. A child exit record SHALL carry how many writes to that child were refused and how many calls and lifecycle publications were still outstanding. An extension that stops running SHALL always leave a record, whether it exited on its own, was terminated, or was stopped deliberately.

#### Scenario: Extension child dies unexpectedly

- **WHEN** an extension child process exits without being asked to stop
- **THEN** a record names the extension id, the exit code or signal, and the consecutive-failure count

#### Scenario: Writes to a dead child are refused

- **WHEN** the operating system refuses writes to an extension child that has died
- **THEN** one record names the extension id and the system error code, and the child's exit record carries the number of refused writes

#### Scenario: Extension reaches the quarantine threshold

- **WHEN** repeated failures within the crash window quarantine an extension
- **THEN** a record names the extension id and the failure count that caused quarantine

#### Scenario: Reading the history after agents stop appearing

- **WHEN** the diagnostic history is inspected after an agent provider stopped binding terminals
- **THEN** the history shows when that extension's host last started, why it stopped, and whether it was restarted or quarantined

### Requirement: Extension failures record the error verbatim

An extension is a trusted Node program and the diagnostic history is local and never uploaded automatically, so an extension failure record SHALL carry the reported error's name, message, and stack exactly as the extension reported them, without truncation, redaction, or path rewriting. This SHALL NOT extend to terminal output, provider journal records, prompts, tool inputs or results, or credentials, which remain excluded from diagnostics.

#### Scenario: Uncaught exception inside an extension

- **WHEN** an extension child fails with an uncaught exception or unhandled rejection
- **THEN** the record carries the error name, message, and full stack as reported

#### Scenario: Failure inside a provider that reads a journal

- **WHEN** the failing extension was reading a provider journal
- **THEN** the record carries the error but no journal record, prompt, tool input, tool result, or terminal output

### Requirement: Agent observation lifecycle is recorded

The recorded diagnostic history SHALL distinguish agent observation outcomes for a terminal: provider match, admission success, admission failure, session binding, and observer release. Each record SHALL carry the provider id, the opaque terminal identity, and — for a failure — its coarse failure class together with the error the provider reported. Records SHALL NOT carry journal contents, prompts, tool inputs or results, filesystem paths belonging to the observed project, or credentials.

#### Scenario: Terminal never binds an agent

- **WHEN** a matched provider never binds a session for a terminal
- **THEN** the history distinguishes a provider that was never matched, an admission that failed, and an admission that succeeded without binding

#### Scenario: Admission fails inside the provider

- **WHEN** a provider's terminal admission fails with an error
- **THEN** the record carries the provider id, the opaque terminal identity, the failure class, and the reported error

### Requirement: Session holder lifecycle is recorded

The normal diagnostic level SHALL record the embedded Local server's session-holder lifecycle so that terminals ending without the user asking can be traced to the holder event that ended them. The history SHALL distinguish: a holder found at server start-up and attached, with whether it was started by the same build, whether it is drain-only, and how many live and ended sessions it holds; a holder record removed because its process was gone; a holder that could not be spoken to and was signalled to end; a live holder that would not accept this server and was left running, with the reason it gave; a holder launched, with how long the launch took; a holder launch that failed, with the reported error; a holder marked drain-only, with the cause; the unattached limit sent to holders; the server's connection to a holder closing, with whether this server closed it, whether the holder announced it was closing, and how many live sessions that holder held; and a holder closing.

A holder that exits before it is ready SHALL report the reason it could not start to the server that launched it, and the launch-failed record SHALL carry that reason together with the holder's exit status. When the reason is that the terminal native module could not be loaded, it SHALL be the operating system's loader error for the module file that is present, not only the name of the last location searched.

A holder-closing record SHALL carry the reason the holder gave — that it held no live session, that its unattached limit expired, that the server ended every session, that it received a termination signal (with the signal's name), that no server attached after it started, or that it failed with an uncaught error (with the reported error) — together with the number of sessions live when it closed, whether a server was attached, the unattached limit in force, and the time since a server last attached and last detached. A holder that closes while holding live sessions for any reason other than the server ending every session SHALL be recorded at warning severity, as SHALL a connection to a holder that closes without this server closing it.

#### Scenario: A server starts with a holder from an earlier launch

- **WHEN** the embedded Local server starts and finds a live holder left by an earlier launch
- **THEN** a record shows the holder attached, whether the same build started it, and how many live sessions it holds
- **AND** if the server marks it drain-only, a record shows that and the cause

#### Scenario: A holder is already serving another server

- **WHEN** the embedded Local server starts and a live holder refuses it because another server is attached
- **THEN** a warning record shows the holder was unreachable and why
- **AND** no record shows that holder attached, drained, or signalled

#### Scenario: A holder's unattached limit expires

- **WHEN** a holder closes because no server was attached for the unattached limit
- **THEN** the history holds a warning record with the limit-expired reason, the number of sessions that were live, the limit in force, and the time since a server last detached

#### Scenario: A holder is signalled while a server is attached

- **WHEN** a holder with live sessions receives a termination signal while a server is attached
- **THEN** a warning record carries the signal reason and the signal's name
- **AND** the record of the connection closing shows the holder announced it

#### Scenario: The connection to a holder drops

- **WHEN** the server's connection to a holder closes and neither the server nor the holder asked for it
- **THEN** a warning record shows an unrequested, unannounced close and the number of live sessions that holder held

#### Scenario: Hung-up terminals are investigated

- **WHEN** the history is read after terminals ended without the user closing them
- **THEN** it distinguishes a holder whose limit expired, a holder that was signalled, a holder that failed, a holder the server ended deliberately, and sessions that ended on their own while their holder kept running

#### Scenario: The terminal native module cannot be loaded

- **WHEN** a launched holder exits before it is ready because its `pty.node` requires a glibc version the host does not have
- **THEN** a warning launch-failed record carries the holder's exit status and the loader's error naming the missing version

### Requirement: A holder close with no server attached is recorded by the next server

A holder that closes while no server is attached cannot reach the diagnostic history itself. The embedded Local server SHALL record such a close when it next starts on the same data root, at the same severity it would have had, carrying the time the holder closed and marked as reported late. Each close SHALL be recorded once. Closes awaiting a server SHALL be bounded in number, the oldest being discarded first, and SHALL NOT be gathered by a timer or by polling.

#### Scenario: A holder closes while the application is not running

- **WHEN** a holder's unattached limit expires after Desktop has quit, and Desktop is started again
- **THEN** the history of the new launch holds the close, marked as reported late, with the time the holder closed
- **AND** a later launch does not record that close again

#### Scenario: A holder closes unattached while the application is running

- **WHEN** a holder closes while Desktop is running but not attached to it
- **THEN** the history already shows the connection to that holder closing
- **AND** the close itself is recorded when a server next starts on that data root

### Requirement: Held session ends are recorded

The normal diagnostic level SHALL record each held terminal session ending as the embedded Local server observes it, with the session's exit code, the signal that ended it when there is one, whether this server asked for the session to end, and the holder it belonged to. A session that ended while no server was attached SHALL be recorded when a server adopts it, marked as having ended unattached.

#### Scenario: A user closes a terminal

- **WHEN** the server ends a session because its terminal was closed
- **THEN** a record shows the session ended and that the server requested it

#### Scenario: A session is hung up from outside the server

- **WHEN** a held session ends by signal and the server did not request it
- **THEN** a record carries the exit code, the signal, and that the end was not requested

### Requirement: Session holder records identify by diagnostic id and process facts only

Session-holder records SHALL identify a holder by an opaque process-local diagnostic id together with its process id and the time it started, and a session by an opaque process-local diagnostic id. A holder's build SHALL be recorded as the application version and build stamp it was started with. Records SHALL NOT carry a session id, a holder generation, the holder credential, the holder socket or record path, a working directory, a shell path or command, an environment value, a terminal title, or terminal output. A path that appears inside a reported launch or holder error is part of that error and is retained.

#### Scenario: Correlating one holder within a launch

- **WHEN** attach, drain, connection, session-end, and close records for the same holder are read within one launch
- **THEN** they carry the same diagnostic id

#### Scenario: Correlating a holder across launches

- **WHEN** a close reported late is matched to the launch that attached the holder
- **THEN** the holder's process id and start time are the same in both
- **AND** neither is a credential or grants any authority

#### Scenario: A session ends

- **WHEN** a session-end record is written
- **THEN** it carries no session id, working directory, command, title, or output

### Requirement: Session holder records stay bounded

Session-holder records SHALL be written on lifecycle transitions only: no record is produced for terminal output, input, resize, flow control, or foreground-process queries. Session ends caused by one holder closing SHALL be recorded as a count on that holder's close record rather than one record per session when the holder announced the close. Session-holder records SHALL use the bounded lifecycle channel and SHALL be subject to the per-event and per-source burst bounds of this specification.

#### Scenario: A busy terminal

- **WHEN** a held session produces sustained output
- **THEN** no session-holder record is written

#### Scenario: A holder closes with many sessions

- **WHEN** a holder announces that it is closing while holding many live sessions
- **THEN** one close record carries the session count
- **AND** no per-session record is produced for that close

### Requirement: Always-on collector remains low volume

Normal user actions and high-frequency UI state SHALL NOT produce one event per interaction. A caught successful-path error SHALL be recorded only when it becomes a user-visible operational failure. Debug-level tracing, raw Chromium verbose logging, Chromium network logs, protocol frame dumps, request/response bodies, and screenshots SHALL NOT be enabled by the always-on collector.

#### Scenario: Ordinary interaction

- **WHEN** a user performs ordinary navigation and UI interaction
- **THEN** no per-interaction diagnostic event is produced

#### Scenario: Caught error that is not user visible

- **WHEN** an error is caught and handled without becoming a user-visible operational failure
- **THEN** no diagnostic event is recorded for it

### Requirement: Startup phase timeline

Terminay Desktop main SHALL record an ordered timeline of named startup phases for every launch, covering at minimum Electron readiness, startup-window creation and first paint, workspace restoration, embedded-server composition, workspace initialization, vault unlock, native menu construction, and the handoff to the verified server UI. Each phase SHALL carry a stable identifier, a monotonic start offset from process start, and a duration, and each SHALL be closed when the phase ends or when startup fails. The timeline SHALL be held in memory for the life of the process, SHALL cost no more than one timestamp per phase boundary, and SHALL NOT be written to the Diagnostics folder. Recording SHALL be always on and SHALL NOT depend on the opt-in performance-logging preference.

#### Scenario: Successful launch

- **WHEN** Desktop finishes starting and presents the workspace
- **THEN** the timeline holds every phase from Electron readiness to the server-UI handoff with a stable identifier, start offset, and duration
- **AND** no timeline artifact has been written to the Diagnostics folder

#### Scenario: Startup fails part way

- **WHEN** startup fails before the server-UI handoff
- **THEN** the phase that was running is closed and marked as the phase in which startup failed
- **AND** the phases that completed before it retain their recorded durations

#### Scenario: Collector is not opt-in

- **WHEN** performance logging has never been enabled on the device
- **THEN** the startup phase timeline is still recorded

### Requirement: Lightweight always-on runtime metrics

Terminay Desktop main SHALL maintain a lightweight runtime metrics collector that is distinct from the opt-in performance-logging collector. It SHALL sample, at a bounded interval no more frequent than once per second, only the per-process type, service or name label, CPU percent, and working-set memory that Electron reports for its own processes, plus main-process event-loop delay and bounded heap and RSS totals. It SHALL NOT collect renderer call stacks, Chromium traces, CPU profiles, heap snapshots, or IPC channel strings. Samples SHALL be retained in a bounded in-memory ring covering the current process only, SHALL be discarded when Desktop exits, and SHALL NOT be written to the Diagnostics folder or to any other file. Sampling SHALL stop while no Performance Log window is open.

#### Scenario: Sample contents

- **WHEN** a lightweight sample is taken
- **THEN** it records only process type and label, CPU percent, working-set memory, event-loop delay, and bounded heap and RSS totals
- **AND** no call stack, Chromium trace, CPU profile, heap snapshot, or IPC channel string is collected

#### Scenario: Nothing reaches disk

- **WHEN** lightweight samples have been taken and Desktop exits
- **THEN** no lightweight sample or startup timeline was written to the Diagnostics folder
- **AND** the retained samples are gone

#### Scenario: Idle cost

- **WHEN** no Performance Log window is open
- **THEN** lightweight sampling is not running

### Requirement: Performance Log window

The Desktop Help menu SHALL provide **Performance log**, which opens or focuses a native auxiliary window in the same presentation family as Settings, Macros, and Recordings, bound to the profile of the window it was opened from. For the embedded Local profile the window SHALL present the startup phase timeline as a proportional breakdown whose phases can be expanded to their recorded sub-phases, the live process and event-loop samples, and a per-terminal table of CPU, memory, and disk that names sessions from the workspace state the window already holds. The window SHALL make the phase that dominated startup identifiable without reading a log file. Opening it SHALL NOT enable the opt-in performance-logging collector, and its content SHALL remain available while that collector is off.

#### Scenario: Opening from the Help menu

- **WHEN** the user chooses **Performance log**
- **THEN** a native auxiliary window opens, or the existing one is focused
- **AND** the opt-in performance-logging collector is not enabled

#### Scenario: Identifying a slow launch

- **WHEN** a launch was dominated by one startup phase
- **THEN** that phase is identifiable from the window's proportional breakdown without opening a log file

#### Scenario: Heavy collector disabled

- **WHEN** performance logging is off in Settings
- **THEN** the Performance log window still shows the startup timeline, live samples, and per-terminal usage

### Requirement: Performance Log snapshots stay a bounded main-owned projection

A Performance Log window bound to the embedded Local profile SHALL receive its content only as a bounded, structured snapshot computed in Desktop main and delivered over the established host action and event bridge. Desktop SHALL NOT give the window a Diagnostics file path, file handle, directory listing, log-reading capability, or general-purpose logging channel, and the window SHALL NOT read or write a diagnostic artifact. The snapshot SHALL contain only the startup timeline, lightweight samples, and per-terminal outcomes this specification permits, SHALL be size-bounded, and SHALL be refused for a window bound to a remote profile or presented by a browser host.

#### Scenario: Renderer capability boundary

- **WHEN** the Performance Log window requests its content
- **THEN** it receives a bounded structured snapshot and no file path, file handle, directory listing, or log-reading capability
- **AND** it cannot read or write a diagnostic artifact

#### Scenario: Remote profile or browser host

- **WHEN** a window bound to a remote profile, or a browser host, requests a Desktop performance snapshot
- **THEN** the request is refused
- **AND** Desktop's lightweight runtime sampling is not started for it

### Requirement: Opt-in performance logging control

Desktop SHALL provide a performance-logging collector that performs no periodic sampling, stack collection, or Chromium tracing unless the Local server, or a server connected in one of its windows, has diagnostics on. Desktop SHALL NOT offer a control or keep a preference of its own for it. A workspace window SHALL tell Desktop main only whether any server it is connected to has diagnostics on, and main SHALL drop that report when the window closes, navigates, or loses its renderer. When no server has diagnostics on, sampling and any in-progress trace SHALL stop immediately. The collector's output SHALL stay in this device's Diagnostics folder and SHALL NOT be sent to any server. The lightweight always-on metrics collector and the startup phase timeline SHALL be unaffected in either direction.

#### Scenario: First launch default

- **WHEN** Desktop is launched for the first time
- **THEN** performance logging is off and no periodic sampling, stack collection, or Chromium tracing occurs

#### Scenario: Enabling and disabling

- **WHEN** a window is connected to a server whose diagnostics are turned on
- **THEN** `diagnostics.performance.enabled` is written and periodic samples start

#### Scenario: The last such server goes

- **WHEN** the only window connected to a server with diagnostics on closes, and Local's diagnostics are off
- **THEN** `diagnostics.performance.disabled` is written and sampling stops without a relaunch

#### Scenario: Single control

- **WHEN** the user looks for a performance-logging control under This Mac
- **THEN** there is none, and each server's Diagnostics switch governs it

#### Scenario: Browser host

- **WHEN** the workspace is opened from a browser host
- **THEN** no Desktop collector state is reported or changed

#### Scenario: Several servers

- **WHEN** two connected servers have diagnostics on and one is turned off
- **THEN** sampling continues

### Requirement: Performance logging content

While enabled, Desktop main SHALL record a periodic sample of every Electron process Electron reports using only process type, optional service/name labels, CPU percent, idle wakeups, working-set memory, and process-local pids; main-process event-loop delay (min/mean/max and selected percentiles) plus bounded heap/RSS totals; bounded IPC counts since the previous sample grouped by stable channel class (`server-ui-host`, `file`, `secrets`, `terminal`, `test`, or `other`) without raw channel strings, payload bytes, or PTY content; a time-bounded JavaScript call stack from each live renderer main frame when a sample shows elevated CPU or event-loop delay, coalesced so one frame is not stacked on every sample; and occasional Chromium traces written as managed artifacts using Chromium argument filtering, excluding network logs and screenshots, time- and size-bounded, and retained under the same rotation rules as other closed diagnostic artifacts.

#### Scenario: Performance sample contents

- **WHEN** a performance sample is recorded
- **THEN** it records only process type, CPU, memory, event-loop delay, and stable IPC class counts
- **AND** renderer stacks and Chromium traces omit PTY bytes, paths, credentials, and screenshots

#### Scenario: Sustained elevated CPU

- **WHEN** samples repeatedly show elevated CPU or event-loop delay in one renderer frame
- **THEN** stack collection is coalesced so one frame is not stacked on every sample

### Requirement: Performance logging cannot degrade the product

Performance logging SHALL NOT delay startup, shutdown, or recovery. A tracing or stack-collection failure SHALL record a bounded outcome and leave terminals running. The always-on hang collector SHALL continue to record unresponsive renderer stacks independently of this setting. The sample interval and trace cadence SHALL stay bounded so the logger cannot itself become an unbounded CPU source. Intercepting or observing logging SHALL preserve development console output and SHALL NOT install an exception handler that turns a fatal main-process error into continued execution in a potentially corrupt state.

#### Scenario: Trace failure

- **WHEN** a Chromium trace or stack collection fails while performance logging is enabled
- **THEN** a bounded outcome is recorded
- **AND** terminals keep running and startup, shutdown, and recovery are not delayed

#### Scenario: Fatal main-process error

- **WHEN** a fatal main-process error occurs while logging interception is installed
- **THEN** execution does not continue in a potentially corrupt state
- **AND** development console output is preserved

### Requirement: White-screen evidence

A renderer that fails before or during bootstrap SHALL record the load URL class without its path, query, fragment, credentials, or remote host; the load phase; the Electron error code; a bounded safe description; and the associated `WebContents` diagnostic id. Preload failures and renderer exceptions SHALL include a bounded stack after source locations have been reduced to packaged application-relative module names. The shared application root SHALL have an error boundary that emits one bounded failure event and presents its normal recovery UI, with repeated rendering of the same failure deduplicated.

#### Scenario: Bootstrap load failure

- **WHEN** a renderer fails to load before or during bootstrap
- **THEN** the load URL class, load phase, Electron error code, bounded safe description, and `WebContents` diagnostic id are recorded
- **AND** the URL path, query, fragment, credentials, and remote host are not recorded

#### Scenario: Repeated application root failure

- **WHEN** the same application root failure renders repeatedly
- **THEN** one bounded failure event is emitted and the repeats are deduplicated
- **AND** the normal recovery UI is presented

### Requirement: No visual blank-page detection or screenshots

Desktop SHALL NOT claim to detect a visually blank page when Chromium remains responsive and no load, preload, console, or application error occurs. It SHALL NOT capture an automatic screenshot, because the window can contain terminals, files, secrets, or other private content.

#### Scenario: Responsive but blank window

- **WHEN** a window appears visually blank while Chromium is responsive and no load, preload, console, or application error occurred
- **THEN** no blank-page detection event is claimed
- **AND** no automatic screenshot is captured

### Requirement: Hang evidence

When Electron reports a renderer as unresponsive, Desktop SHALL immediately record the transition and bounded process metrics, and SHALL request the main frame's currently running JavaScript call stack where the pinned Electron version supports unresponsive-renderer stack collection. Collection SHALL be time-bounded and asynchronous so an unavailable or never-resolving stack records a bounded outcome and cannot delay the main process, shutdown, or recovery. A matching `responsive` event SHALL record the observed duration, and repeated unresponsive notifications for the same episode SHALL be coalesced.

#### Scenario: Blocked renderer

- **WHEN** a renderer is deliberately blocked and later recovers
- **THEN** one unresponsive episode is recorded with a time-bounded stack-collection outcome and process metrics
- **AND** its duration is recorded when it becomes responsive

#### Scenario: Stack never resolves

- **WHEN** unresponsive-renderer stack collection does not resolve within its bound
- **THEN** a bounded outcome is recorded
- **AND** the main process, shutdown, and recovery are not delayed

### Requirement: No self-diagnosis of a main-process deadlock

Terminay SHALL NOT claim that self-observation can identify a main-process deadlock after the main event loop stops. Automatic operating-system sampling and an out-of-process watchdog SHALL NOT be part of the always-on feature; the readable log SHALL show the last completed operation.

#### Scenario: Main process deadlocks

- **WHEN** the main process is deadlocked and its event loop has stopped
- **THEN** the readable log shows the last completed operation
- **AND** no automatic operating-system sampling or out-of-process watchdog runs

### Requirement: Event and burst bounds

One normalized event SHALL be at most 16 KiB, with oversized messages, stacks, arrays, and objects truncated with an explicit marker rather than rejected or written without a bound. Every main, renderer, child-process, and embedded-server text source SHALL be limited to 100 entries and 256 KiB of encoded text per rolling 10-second window, whichever is reached first. Suppressed bursts SHALL produce one summary with a count rather than consuming unbounded memory, IPC, main-process time, or disk. Low-volume lifecycle events SHALL use an independent bounded channel so a console flood cannot hide a later process-exit event.

#### Scenario: Console flood and oversized cyclic object

- **WHEN** a renderer floods the console and emits an oversized cyclic object
- **THEN** Desktop does not freeze, allocate unbounded memory, forge log lines, or exceed per-event and rotation bounds
- **AND** the suppressed burst produces one summary with a count

#### Scenario: Flood followed by a process exit

- **WHEN** a console flood is immediately followed by an unexpected process exit
- **THEN** the process-exit event is still recorded on its independent bounded lifecycle channel

### Requirement: Rotation and retention

Application logs SHALL rotate at one hour or 10 MiB, whichever happens first. Closed artifacts SHALL expire 24 hours after their creation, with cleanup running before normal startup, after a segment closes, after resume from system sleep, and periodically while Desktop remains open. A 100 MiB aggregate cap SHALL apply to closed application segments, crash artifacts, and performance traces even when they are younger than 24 hours, removing the oldest closed artifacts first. The active segment SHALL never be removed underneath its writer, and rotation SHALL occur before enforcing the aggregate cap when possible. Retention SHALL be based on artifact creation recorded by Terminay, not a renderer-supplied timestamp. No closed artifact SHALL be deliberately preserved as a special "last crash" exception after it expires.

#### Scenario: Aggregate cap exceeded

- **WHEN** closed segments, crash artifacts, and traces together exceed 100 MiB
- **THEN** the oldest closed artifacts are removed first
- **AND** the active segment is preserved

#### Scenario: Resume from sleep

- **WHEN** the device resumes from system suspension that delayed physical deletion
- **THEN** cleanup runs before further normal collection

#### Scenario: Renderer-supplied timestamp

- **WHEN** a renderer supplies a timestamp that differs from the recorded artifact creation time
- **THEN** retention uses the creation time recorded by Terminay

### Requirement: Safe cleanup

Cleanup SHALL operate only on recognized diagnostic artifacts beneath the canonical Diagnostics folder, SHALL never follow symbolic links, and SHALL treat an unfamiliar file as user-owned. A deletion, permission, disk-full, or serialization failure SHALL NOT crash Terminay or prevent a terminal from running; the collector SHALL fall back to a bounded stderr warning when possible and retry only at a bounded cadence.

#### Scenario: Symlink and unfamiliar file present

- **WHEN** cleanup runs and the Diagnostics folder contains a symbolic link and an unfamiliar file
- **THEN** cleanup removes expired managed segments and crash artifacts and enforces the aggregate bound
- **AND** it preserves the active segment and the unfamiliar file and does not traverse the symlink outside the folder

#### Scenario: Disk full during cleanup

- **WHEN** a deletion, permission, disk-full, or serialization failure occurs
- **THEN** Terminay does not crash and terminals keep running
- **AND** the collector falls back to a bounded stderr warning and retries only at a bounded cadence

### Requirement: Access and lifecycle controls

The Desktop Help menu SHALL provide **Performance log**, which opens or focuses the Performance log window. It SHALL be presented as unavailable when no local workspace window exists to host it, and the remaining Help items SHALL stay usable in that state. The same menu SHALL provide **Reveal diagnostics folder**, which opens the platform file manager at the canonical directory and remains available when no workspace or server connection is healthy. The same menu SHALL provide **Clear diagnostics…** with confirmation; clearing SHALL remove closed managed logs, crash artifacts, and performance traces, rotate the current application log, and record only that a clear occurred, without deleting an unrecognized file or requiring a renderer filesystem capability. Diagnostics SHALL be readable after a crash by opening the folder directly or by relaunching Terminay and using the Help menu, and SHALL NOT require a support account, network connection, or developer mode.

#### Scenario: No healthy renderer or server

- **WHEN** no workspace renderer or Local server connection is healthy
- **THEN** **Reveal diagnostics folder** and confirmed clearing still work
- **AND** **Performance log** is presented as unavailable rather than opening a window that cannot load

#### Scenario: Clearing diagnostics

- **WHEN** the user confirms **Clear diagnostics…**
- **THEN** closed managed logs, crash artifacts, and performance traces are removed and the current application log is rotated
- **AND** only the fact that a clear occurred is recorded, and unrecognized files are not deleted

#### Scenario: Access after a crash

- **WHEN** a user investigates after a crash
- **THEN** diagnostics are readable by opening the folder directly or relaunching Terminay and using the Help menu
- **AND** no support account, network connection, or developer mode is required

### Requirement: Diagnostic artifacts are sensitive local data

Diagnostic artifacts SHALL be treated as sensitive local data. Their directory and files SHALL use user-only permissions where the platform supports them. Terminay SHALL NOT upload, sync, attach, or expose them to another client or server without a separate user-authorized feature. Crash annotations SHALL follow the same exclusions as readable logs; a Crashpad minidump SHALL be treated as potentially containing terminal, file, or secret data, kept under the same local retention and permission controls, and never claimed to have redacted contents.

#### Scenario: Ordinary use and remote activity

- **WHEN** a remote connection, pairing, update check, or ordinary application use occurs
- **THEN** no diagnostic artifact is transmitted

#### Scenario: Minidump handling

- **WHEN** a Crashpad minidump is retained
- **THEN** it is kept under the same local retention and permission controls as other artifacts
- **AND** no claim is made that its contents have been redacted

### Requirement: Content exclusions

Normal and failure logging SHALL exclude PTY output, typed or pasted input, terminal scrollback, recordings, and terminal titles derived from commands; file contents, diffs, clipboard contents, dictation audio/transcripts, and screenshots; project roots, current working directories, user-selected filenames, home directory, usernames, hostnames, and environment-variable values as recorded fields of their own; pairing links, URL query strings/fragments, PINs, device private keys, cookies, authorization headers, API keys, vault values, and secret-bearing provider errors; and raw application-protocol, WebRTC, MCP, Git, or network payloads. A path that appears inside a recorded error message or stack is part of that error and SHALL be retained.

#### Scenario: Sensitive fixtures

- **WHEN** fixtures containing terminal text, URL credentials and fragments, authorization values, pairing material, API keys, and provider secrets are exercised
- **THEN** none of those values persist in logs or crash annotations

#### Scenario: Path inside a reported error

- **WHEN** an error message or stack names the file that produced it
- **THEN** that path is recorded as part of the error rather than removed

### Requirement: Untrusted text sanitization and correlation ids

Known errors SHALL be logged as stable event names and bounded error categories. Arbitrary renderer, child-process, and provider text SHALL be treated as untrusted: length-bounded, control-character escaped, and passed through the common secret sanitizer before persistence. The sanitizer SHALL reduce URLs and secret-shaped values, and SHALL retain filesystem paths: a stack whose file names have been removed cannot be read back to the code that threw, and the history it is written to is local, permission-restricted, and never uploaded automatically. A `file:` URL is a filesystem path and SHALL keep its path, with any query or fragment removed. Sanitization is defence in depth; callers remain responsible for emitting metadata rather than user content. Opaque process-local diagnostic ids MAY correlate a window, `WebContents`, connection, or terminal lifecycle within one launch; durable credentials and raw authority-bearing ids SHALL NOT be diagnostic correlation keys.

#### Scenario: Provider text containing a secret

- **WHEN** provider or child-process text containing a secret is emitted
- **THEN** it is length-bounded, control-character escaped, and sanitized before persistence

#### Scenario: A stack naming the code that threw

- **WHEN** an error stack containing absolute file paths is recorded
- **THEN** those paths are retained so the failing file and line remain readable
- **AND** the record is still one parseable line

#### Scenario: A stack from an ES module

- **WHEN** an error stack names its frames by `file:` URL
- **THEN** each URL's path, line, and column are retained
- **AND** any other URL in the same text is still reduced

#### Scenario: Correlating a lifecycle

- **WHEN** a window, `WebContents`, connection, or terminal lifecycle is correlated across events in one launch
- **THEN** an opaque process-local diagnostic id is used
- **AND** no durable credential or raw authority-bearing id is used as the correlation key

### Requirement: Diagnostics non-goals

Terminay SHALL NOT perform automatic telemetry, crash upload, hosted log aggregation, or support-bundle submission. It SHALL NOT record terminal sessions, or user interaction beyond the tap positions a server's diagnostics take from its browser clients. It SHALL NOT maintain an always-on Chromium network log, packet capture, protocol trace, screenshot, heap snapshot, CPU profile, or verbose Chromium log; argument-filtered Chromium traces and sampled CPU profiles are written only while performance logging runs. Collecting an error SHALL NOT cause an automatic restart or silent renderer reload. Standalone-server service-manager logging policy is outside this capability.

#### Scenario: Error is collected

- **WHEN** Desktop collects a renderer or main-process error
- **THEN** no automatic restart or silent renderer reload occurs as a consequence

#### Scenario: Collector defaults

- **WHEN** performance logging is disabled
- **THEN** no Chromium network log, packet capture, protocol trace, screenshot, heap snapshot, CPU profile, or verbose Chromium log is produced

### Requirement: Release gate evidence

The macOS release gate SHALL mount the exact signed DMG, launch its contained application with an isolated user-data directory, and wait for the real server workspace to become ready. A preload failure, renderer exception, failed navigation, or unresolved generated asset SHALL fail the release before publication. Generated server UI assets SHALL resolve from both their hosted HTTP origin and the packaged Desktop `file:` entry location, and the dedicated sandboxed preload SHALL be emitted as a self-contained Electron-executable artifact.

#### Scenario: Failing packaged build

- **WHEN** the packaged application produces a preload failure, renderer exception, failed navigation, or unresolved generated asset during the release gate
- **THEN** the release fails before publication

#### Scenario: Asset resolution evidence

- **WHEN** the release gate verifies generated server UI assets
- **THEN** they resolve from both the hosted HTTP origin and the packaged Desktop `file:` entry location
- **AND** a successful Vite compilation alone is not accepted as startup evidence

### Requirement: Test exception reporting

Main and renderer test exceptions SHALL appear once with useful application frames, while existing fatal and recovery behaviour remains unchanged.

#### Scenario: Deliberate test exception

- **WHEN** a main-process or renderer test exception is raised
- **THEN** it appears once with useful application frames
- **AND** the existing fatal and recovery behaviour is unchanged

### Requirement: Per-terminal resource sampling for local sessions

While a Performance Log window is open, Desktop main SHALL sample per-terminal resource usage for terminal sessions backed by the embedded Local server, reporting CPU percent, resident memory, and cumulative disk bytes read and written for each session's shell process tree, keyed by the server, project, and session identity the requesting window already holds. Sampling SHALL be bounded and SHALL fail closed: a session whose process tree cannot be read SHALL report an unavailable outcome rather than a substituted or stale value. Terminal titles, command lines, arguments, working directories, environment values, and PTY bytes SHALL NOT be collected or reported.

#### Scenario: Local terminal is sampled

- **WHEN** a terminal session backed by the embedded Local server is sampled
- **THEN** its CPU percent, resident memory, and cumulative disk bytes read and written are reported for its shell process tree
- **AND** no title, command line, argument, working directory, environment value, or PTY byte is reported

#### Scenario: Process tree cannot be read

- **WHEN** a local session's shell process tree cannot be read
- **THEN** that session reports an unavailable outcome
- **AND** no substituted or stale value is presented as a measurement

### Requirement: Git observation lifecycle is recorded

The normal diagnostic level SHALL record the embedded Local server's Git observation lifecycle so that a Git pane showing an out-of-date worktree can be traced to the step that failed. The history SHALL distinguish: a watch opened, a watch closed, and a watch failed, each with whether it observes a Git directory or a working tree and whether it is recursive; a watch failure's reported error code and message; observed changes summarised by entry class and by the scope they invalidated; a measurement completed, failed, or abandoned, with whether it claimed every worktree or named ones, how many worktrees it re-measured and how many it carried forward, its duration, whether its result was kept as the cached listing, and how many status-change events it published and suppressed; listings answered from cache; and a cache mismatch. For each re-measured worktree a measurement record SHALL carry its ahead count and line additions and deletions against the default branch.

#### Scenario: A watch fails

- **WHEN** a Git directory or working-tree watch fails
- **THEN** a record names the repository's diagnostic id, the watch kind, and the reported error code and message
- **AND** the history shows that the repository is no longer served from cache

#### Scenario: The default branch moves

- **WHEN** the default branch of an observed repository moves
- **THEN** the history shows a change of the default-branch class invalidating every worktree
- **AND** the following measurement record shows every worktree re-measured and none carried forward

#### Scenario: A stale row is investigated

- **WHEN** the history is read after a worktree row showed an out-of-date delta
- **THEN** it distinguishes a watch that had failed, a change that was never observed, a change attributed to other worktrees only, a measurement that carried the row forward, and a listing answered from cache

#### Scenario: Cached listing disagrees with a measurement

- **WHEN** a measurement made for an explicit refresh differs from the cached listing that the watches reported as current
- **THEN** a cache-mismatch record names the diagnostic id of each worktree that differed and which of its measured values differed

### Requirement: Git observation records identify by diagnostic id and class only

Git observation records SHALL identify a repository and a worktree by opaque process-local diagnostic ids, together with whether the worktree is the main or a linked worktree and its position in the repository's worktree listing. A changed entry SHALL be recorded only as one of a fixed set of classes: head, index, default-branch ref, other branch ref, remote ref, packed refs, configuration, worktree registry, linked-worktree state, lock, inert, working tree, unnamed, and other. Records SHALL NOT carry a project id, canonical repository or worktree id, project root, repository or worktree path, changed file name, ref or branch name, commit message, command argument, or Git output. A path that appears inside a watch failure's reported error message is part of that error and is retained.

#### Scenario: Branch ref changes

- **WHEN** a branch ref changes in an observed repository
- **THEN** the record carries the class default-branch ref or other branch ref
- **AND** it carries no branch name

#### Scenario: Working-tree file changes

- **WHEN** a file changes inside an observed working tree
- **THEN** the record counts a change of the working-tree class against the owning worktree's diagnostic id
- **AND** it carries no file name or path

#### Scenario: Correlating records for one worktree

- **WHEN** watch, change, and measurement records for the same worktree are read within one launch
- **THEN** they carry the same diagnostic id
- **AND** that id is not the worktree's canonical id and grants no authority

### Requirement: Git observation records stay bounded under sustained change

Observed changes SHALL NOT produce one record per filesystem event. Changes observed between two measurements SHALL be recorded as one summary carrying a count per entry class and per invalidated scope, and changes that invalidate nothing SHALL be folded into the next summary rather than recorded on their own. Listings answered from cache SHALL be recorded as a count on the next summary or measurement record. Git observation records SHALL use the bounded lifecycle channel and SHALL be subject to the per-event and per-source burst bounds of this specification.

#### Scenario: A burst of working-tree writes

- **WHEN** a checkout rewrites many files in an observed working tree
- **THEN** one summary records the count by class and scope
- **AND** no per-file record is produced

#### Scenario: Changes that invalidate nothing

- **WHEN** only lock or inert entries change
- **THEN** no measurement is recorded
- **AND** the count appears on the next summary

### Requirement: Git pane synchronisation is recorded

The normal diagnostic level SHALL record each Git pane synchronisation outcome for a Desktop renderer: what raised it (a status-change event, an event-stream resynchronisation, a project-root change, an explicit refresh, a directory change, or a completed worktree action), whether it named one worktree, and whether its result was applied with a changed projection, applied without change, discarded because a later synchronisation superseded it, or failed. Synchronisations applied without change SHALL be recorded as a count on the next recorded outcome. These records SHALL reach the history only as bounded renderer evidence that Desktop main already observes, SHALL carry the worktree count and duration, and SHALL NOT carry a project id, path, branch name, or worktree id.

#### Scenario: A synchronisation changes the pane

- **WHEN** a synchronisation is applied and changes what the Git pane shows
- **THEN** a record carries its trigger, whether it was scoped, the worktree count, and its duration

#### Scenario: A synchronisation is superseded

- **WHEN** a synchronisation's result arrives after a later one has started
- **THEN** a record shows it was discarded as superseded

#### Scenario: A synchronisation fails

- **WHEN** a synchronisation fails
- **THEN** a record shows the failure and its trigger
- **AND** the user-visible Git operation failure is still recorded as this specification requires

#### Scenario: Renderer authority is unchanged

- **WHEN** the renderer reports a synchronisation outcome
- **THEN** it uses no privileged diagnostics channel, file path, or file handle

### Requirement: Performance Log for a remote server

When the Performance Log window is bound to a remote profile, or presented by a browser host, it SHALL show its own server's performance snapshot, read through that server's protocol connection, and SHALL NOT show a startup timeline or Desktop process samples. It SHALL measure when the window opens and again only when the user chooses **Refresh**, SHALL say how long ago the shown values were measured, and SHALL NOT request a measurement on a timer.

#### Scenario: Remote window opens the Performance Log

- **WHEN** the user opens **Performance Log** from a window bound to a remote server that offers the snapshot
- **THEN** the window shows a **This server** section with the server process's CPU, memory, and event-loop delay, and a **Terminals** table with a row for each of its terminals
- **AND** it shows no startup timeline

#### Scenario: Refresh measures again

- **WHEN** the user chooses **Refresh**
- **THEN** the server is measured again and the shown values and their age are replaced

#### Scenario: Server clock differs

- **WHEN** the server's clock differs from the window's
- **THEN** the age shown is timed from when the window received the measurement, so a fresh measurement reads as just measured

#### Scenario: No timer

- **WHEN** a remote Performance Log stays open without the user choosing **Refresh**
- **THEN** no further snapshot is requested

#### Scenario: Server without the snapshot

- **WHEN** the window's server did not negotiate the snapshot capability
- **THEN** the window says the server does not report performance

#### Scenario: First measurement fails

- **WHEN** the first snapshot request fails
- **THEN** the window says the server could not be measured and offers **Refresh**, and shows no values

#### Scenario: Refresh fails

- **WHEN** a **Refresh** fails after an earlier measurement succeeded
- **THEN** the earlier values stay on screen and the window says they could not be measured again and how old they are

### Requirement: Local server connection milestones are recorded

For each connection the embedded Local server accepts from a window, Desktop SHALL record distinct stable events when it is accepted, when its client hello arrives, when the handshake is answered, and when it closes. Each SHALL carry only the window's numeric id, whether it is the window's own connection or an attached one, and the connection's sequence number. The accepted record SHALL also say whether it replaced a live connection. Recording SHALL NOT affect the connection.

#### Scenario: Window connects

- **WHEN** a Local window opens
- **THEN** its connection's accepted, hello and answered records are in the history in that order, and the accepted record says it replaced nothing

#### Scenario: Hello never arrives

- **WHEN** a window's hello never reaches the server
- **THEN** the history shows an accepted connection with no hello record

#### Scenario: Connection is replaced

- **WHEN** a window's connection is accepted while its previous one is live
- **THEN** the accepted record says it replaced a live connection, and the previous connection is recorded closed

#### Scenario: Connection closes while its hello is answered

- **WHEN** a connection closes before its handshake is answered
- **THEN** it is recorded closed and never recorded as answered

### Requirement: Window connection milestones are recorded

For each attempt a Desktop window makes on its own server connection, Desktop SHALL record distinct stable events when the transport opens, the handshake finishes, the workspace is ready, and the attempt fails. Each SHALL carry only the window's numeric id. They SHALL be rate limited apart from lifecycle events. An attached connection SHALL NOT produce them.

#### Scenario: Window becomes ready

- **WHEN** a window's workspace becomes ready
- **THEN** its transport, handshake and workspace-ready records are in the history in that order

#### Scenario: Attempt fails

- **WHEN** a window's connection attempt fails or times out
- **THEN** a failed-attempt record follows the last milestone the attempt reached, without the error's text

#### Scenario: Renderer floods milestones

- **WHEN** a renderer reports milestones without pause
- **THEN** the excess is suppressed and lifecycle events are still recorded

#### Scenario: Attached server fails

- **WHEN** a server attached beside the window's own fails to connect
- **THEN** no window connection milestone is recorded for it
