# recording Specification

## Purpose

Define optional per-terminal session recording and the replay timeline: server-owned capture at the routed terminal-stream boundary, asciicast persistence, input-privacy consent, storage and retention rules, and read-only replay.

## Requirements

### Requirement: Optional per-terminal recording

Terminay SHALL support optional per-terminal session recording and a timeline for replaying saved sessions. Recording SHALL be off by default and SHALL be enableable for new terminals or started and stopped for one terminal.

#### Scenario: Default state
- **WHEN** Terminay is used without changing recording settings
- **THEN** no terminal is recorded

#### Scenario: Recording a single terminal
- **WHEN** a user starts recording for one terminal
- **THEN** only that terminal's session is captured

### Requirement: Server-owned capture independent of clients

Recordings SHALL live on the selected Terminay Server. Capture SHALL continue independently of client focus, renderer lifetime, or network connection and SHALL NEVER pass through the hosted signaling service.

#### Scenario: Client disconnects during capture
- **WHEN** a client loses focus, reloads, or disconnects while a recording is active
- **THEN** capture continues on the server

#### Scenario: Hosted service is not in the path
- **WHEN** a session is recorded
- **THEN** no recording data passes through the hosted signaling service

### Requirement: Replaceable recording observers

Recording observers SHALL be replaceable subscriptions: disconnecting, reloading, or moving a view SHALL remove only that observer. Multiple observers SHALL receive the same server lifecycle snapshots, while each PTY boundary event SHALL be appended exactly once.

#### Scenario: Multiple observers
- **WHEN** several clients observe the same recording
- **THEN** each receives the same lifecycle snapshots while each PTY boundary event is appended to the recording exactly once

#### Scenario: One observer leaves
- **WHEN** one observing view disconnects, reloads, or moves
- **THEN** only that observer is removed and the recording continues

### Requirement: Capture at the routed terminal-stream boundary

Capture SHALL occur at the Terminay Server's routed terminal-stream boundary so a remote environment can be recorded without writing on the target. Environment identity SHALL be retained as non-secret provenance; cwd and root MAY be remote path text, while reveal and delete SHALL always act on the server recording store.

#### Scenario: Recording a remote environment
- **WHEN** a terminal on a remote environment is recorded
- **THEN** capture happens at the server's routed stream boundary and nothing is written on the target

#### Scenario: Reveal or delete on a remote recording
- **WHEN** a user reveals or deletes a recording whose cwd is remote path text
- **THEN** the operation acts on the server recording store

### Requirement: Terminay Server recording ownership

Terminay Server SHALL own recording policy and storage configuration, capture of PTY output, authorized input, resize, and lifecycle events, asciicast and metadata persistence, recording state, listing, replay reads, and deletion, and path validation, retention, and recovery. Clients SHALL display recording state, request explicit actions, and render replay data through bounded application-protocol transfers, and SHALL NOT require direct filesystem access to use recordings.

#### Scenario: Client without filesystem access
- **WHEN** a client with no direct filesystem access uses recordings
- **THEN** it can display state, request actions, and render replay data through bounded protocol transfers

### Requirement: Canonical recordings client facade

The shared client facade SHALL use the canonical `recordings.*` operations for every host, SHALL validate bounded list, replay, and state DTOs, SHALL cache list queries until an explicit recording mutation including an uncertain reconnect outcome, and SHALL remove project roots and cast paths before data reaches shared UI code. The timeline SHALL use that facade for list, bounded replay, reveal, and deletion on every host. Desktop SHALL supply only the negotiated native reveal presentation and SHALL NOT implement or translate recording operations.

#### Scenario: Cached list invalidation
- **WHEN** a recording mutation occurs or a reconnect outcome is uncertain
- **THEN** the cached list query is invalidated

#### Scenario: Data reaching shared UI
- **WHEN** recording data is handed to shared UI code
- **THEN** project roots and cast paths have been removed

#### Scenario: Desktop reveal
- **WHEN** a user reveals a recording on Desktop
- **THEN** Desktop supplies only the negotiated native presentation while the operation itself runs through the canonical facade

### Requirement: Recording defaults and controls

Recording SHALL be disabled by default. **Record new terminals** SHALL enable automatic capture for terminals created after the setting changes, and existing terminals SHALL NOT begin recording merely because the global default changes. A terminal tab menu SHALL provide **Start recording** or **Stop recording** for that exact session. Starting an already active recording and stopping an inactive recording SHALL be idempotent.

#### Scenario: Enabling record-new-terminals
- **WHEN** a user enables Record new terminals
- **THEN** terminals created afterwards are captured automatically and already-open terminals are unchanged

#### Scenario: Redundant start or stop
- **WHEN** a user starts an already recording session or stops an inactive one
- **THEN** the action is idempotent and no error state results

### Requirement: Shared terminal tab recording state

The server SHALL publish the recording lifecycle for each terminal tab's exact session to every authorized view that presents the tab. The tab SHALL show active capture and offer **Stop recording** while the server records the session. When capture completes, the tab SHALL remove the indicator and offer **Start recording**. While a running terminal shows a recording failure, **Start recording** SHALL be available.

#### Scenario: Joining or reloading during capture
- **WHEN** a view connects or reloads during capture
- **THEN** the recorded terminal tab shows the recording indicator and offers **Stop recording**
- **AND** other sessions keep their own recording state

#### Scenario: Starting from another view
- **WHEN** a user starts a recording in one view
- **THEN** all open views of the terminal tab show active capture without reloading

#### Scenario: Stopping from another view
- **WHEN** a user stops capture from a second view of the terminal tab
- **THEN** the server ends the capture and every view of the tab shows the stopped state

#### Scenario: A recorded terminal first appears
- **WHEN** capture starts before a new terminal gets its tab
- **THEN** the tab shows active capture as soon as it appears

#### Scenario: Capture fails
- **WHEN** the recorder reports a capture failure
- **THEN** each view of the terminal tab shows a recording failure and removes the active capture indication
- **AND** each view of the running terminal offers an enabled **Start recording** action

#### Scenario: An explicit retry starts capture
- **WHEN** a user successfully retries recording in one view of a failed terminal
- **THEN** each open view of that terminal removes the failure indicator and shows active capture

### Requirement: Accessible recording indicator

The recording indicator SHALL be visible without relying only on colour and SHALL have an accessible label.

#### Scenario: Indicator presentation
- **WHEN** a terminal is recording
- **THEN** the indicator is distinguishable without colour alone and exposes an accessible label

### Requirement: Recordings timeline entry point

The Recordings command SHALL open the recordings timeline in a Desktop auxiliary window or an in-page web route.

#### Scenario: Opening recordings
- **WHEN** a user invokes the Recordings command
- **THEN** the timeline opens in a Desktop auxiliary window or an in-page web route

### Requirement: Recording file format

Each session SHALL consist of one asciicast v3 `.cast` file containing the terminal event stream and one adjacent metadata JSON file containing Terminay-specific index data. The cast header SHALL include version, initial terminal dimensions, start timestamp, and optional environment metadata limited to safe display values such as `TERM` and `SHELL`. Events SHALL record time relative to the start and SHALL use `o` for PTY output, `i` for input when input recording is enabled, `r` for terminal resize, and `m` for bounded Terminay markers needed by replay.

#### Scenario: Files written for a session
- **WHEN** a session is recorded
- **THEN** an asciicast v3 `.cast` file and an adjacent metadata JSON file exist

#### Scenario: Header contents
- **WHEN** the cast header is written
- **THEN** it carries version, initial dimensions, start timestamp, and only safe environment display values such as `TERM` and `SHELL`

### Requirement: Writer integrity

The writer SHALL emit complete newline-delimited JSON records, SHALL serialize concurrent writes, and SHALL NEVER leave a partially interleaved event. Timestamps SHALL be monotonic within one recording. Each serialized event, including its terminating newline, SHALL fit within the server's maximum replay chunk size. Splitting event data across records SHALL preserve every character in order. The records for one event SHALL be consecutive and share its timestamp.

#### Scenario: Concurrent events
- **WHEN** output, input, and resize events arrive concurrently
- **THEN** writes are serialized into complete newline-delimited records with monotonic timestamps and no interleaving

#### Scenario: PTY output expands during JSON encoding
- **WHEN** a terminal emits a 48 KiB block of zero bytes followed by `done` before recording stops
- **THEN** replay at the maximum chunk size reaches the end of the cast and concatenated output matches the original bytes through `done`

### Requirement: A recorded event is written without a disk flush

Recording an event SHALL append it to the already open cast without flushing it, reopening it, or rewriting the metadata sidecar. An active recording's cast flush and sidecar rewrite SHALL run behind the shared ramp, except that the first captured input SHALL be written at once. Finalizing SHALL flush the cast, write the final sidecar and stop the ramp. Reads of an active recording SHALL report its live metadata, and restart recovery SHALL take its counts from the cast.

#### Scenario: A burst of output while recording
- **WHEN** a recorded terminal produces many output chunks in quick succession
- **THEN** the cast is not reopened, and the burst causes at most one cast flush and one sidecar rewrite
- **AND** every chunk is in the cast in order, as one complete event when it fits and as consecutive complete events when it requires splitting

#### Scenario: Input, resize and marker events
- **WHEN** input, resize and marker events are recorded in quick succession after the first captured input
- **THEN** the burst causes at most one cast flush and one sidecar rewrite

#### Scenario: The first captured input
- **WHEN** a recording captures its first input while the ramp is holding sidecar writes
- **THEN** the sidecar records that input was captured at once

#### Scenario: The sidecar catches up while recording
- **WHEN** a burst of events ends and the recording keeps running
- **THEN** the sidecar records the burst's final counts at the end of the ramp interval

#### Scenario: Live counts while the sidecar trails
- **WHEN** the recordings list or one recording is read during a burst
- **THEN** it reports the recording's live event count and state

#### Scenario: The recording ends after a burst
- **WHEN** a recording is stopped after a burst of output
- **THEN** the cast is flushed to stable storage, it holds every event, and the sidecar records the final event count, cast size and state
- **AND** nothing rewrites the sidecar after that

#### Scenario: A cast write fails
- **WHEN** appending an event to the cast fails
- **THEN** the cast's writer is closed, the recording is marked failed, and later events for that terminal write nothing

#### Scenario: The cast cannot be flushed or was removed
- **WHEN** the cast fails to flush, or the file at its path is no longer the one being written
- **THEN** the recording ends failed, not completed

#### Scenario: Restart after a crash
- **WHEN** the server restarts and finds a recording still marked recording whose sidecar trails its cast
- **THEN** the recording is marked interrupted with the cast's event count, size, final dimensions and whether input was captured

### Requirement: Input recording consent

Input recording SHALL be a separate setting and SHALL default to disabled. The server's input recording setting SHALL decide, at each input event, whether that input is recorded, and a recording SHALL NOT capture more input than that setting allows; a recording that declines input capture SHALL capture none. When disabled, typed input SHALL NOT be written as `i` events. The UI SHALL explain that enabled input recording can capture passwords, tokens, and other secrets, and Terminay SHALL NOT claim to detect secret prompts reliably. Paste, macros, dictation insertion, MCP writes, and remote writes SHALL follow the same input-recording policy as keyboard input. Changing input capture SHALL affect later events and SHALL NOT rewrite an existing recording.

#### Scenario: Input capture disabled
- **WHEN** input recording is disabled
- **THEN** no `i` events are written for keyboard, paste, macro, dictation, MCP, or remote writes

#### Scenario: Input capture enabled
- **WHEN** input recording is enabled and the server accepts input into a recorded terminal
- **THEN** that input is written as an `i` event in the terminal's recording

#### Scenario: Recording declines input capture
- **WHEN** input recording is enabled on the server and a recording is started with input capture declined
- **THEN** no `i` events are written for that recording

#### Scenario: Recording asks for input the server does not allow
- **WHEN** input recording is disabled on the server and a recording is started asking to capture input
- **THEN** no `i` events are written for that recording

#### Scenario: Enabling input capture
- **WHEN** a user enables input recording
- **THEN** the UI explains that passwords, tokens, and other secrets can be captured and that reliable secret detection is not claimed

#### Scenario: Disabling mid-recording
- **WHEN** input capture is disabled during an active recording
- **THEN** later events omit input and already-written events are not rewritten

### Requirement: Recording storage layout

The default recording root SHALL be `~/Documents/TerminaySessions`. Sessions SHALL be grouped under date directories and SHALL use opaque ids in filenames. User-facing titles SHALL be metadata and SHALL NOT be path components.

#### Scenario: Naming a recording file
- **WHEN** a recording is stored
- **THEN** it lives under a date directory with an opaque id filename and its title appears only in metadata

### Requirement: Storage safety and recovery

The server SHALL expand and canonicalize the configured root, SHALL create missing directories with user-only permissions where supported, SHALL prevent traversal outside the configured root for list, replay, delete, and reveal operations, SHALL write metadata atomically, SHALL keep incomplete recordings discoverable and label their state accurately, SHALL preserve configured historical roots in the library index while a volume, network mount, or removable device is temporarily unavailable, SHALL recover a cast created before its metadata sidecar as the same opaque recording id with an `interrupted` state, and SHALL NEVER overwrite a different recording after a title or project rename.

#### Scenario: Traversal attempt
- **WHEN** a list, replay, delete, or reveal request would resolve outside the configured recording root
- **THEN** it is rejected

#### Scenario: Unavailable volume
- **WHEN** a configured historical root is on a temporarily unavailable volume or mount
- **THEN** its entries remain in the library index

#### Scenario: Cast without metadata
- **WHEN** a cast file exists without its metadata sidecar
- **THEN** it is recovered as the same opaque recording id with an `interrupted` state

#### Scenario: Title or project rename
- **WHEN** a recording's title or project is renamed
- **THEN** no different recording is overwritten

### Requirement: Recording folder access

Terminay Server SHALL preserve the permissions of existing directories when registering recording roots or writing recordings. Where filesystem permissions are supported, it SHALL create missing recording directories and new cast and metadata files with user-only access. Before opening a new cast it SHALL check that the date directory resolves inside the canonical recording root.

#### Scenario: Opening an existing root
- **WHEN** the server starts with, lists, imports, or starts a recording in an existing recording root
- **THEN** the directory retains its permissions, including when the configured root resolves through a symlink

#### Scenario: Writing in an existing date directory
- **WHEN** the server creates a cast or writes its metadata in an existing date directory
- **THEN** that directory retains its permissions

#### Scenario: Missing recording directory
- **WHEN** the server starts a recording that requires new directories beneath an existing shared folder
- **THEN** each new directory and each new recording file has user-only access where supported, and the existing folder retains its permissions

#### Scenario: Date directory resolves outside the root
- **WHEN** the date directory for a new recording resolves outside the canonical recording root
- **THEN** the recording fails before the cast is opened

### Requirement: Changing the recording root

Changing the recording root SHALL affect new recordings only. Existing entries SHALL remain visible through their recorded roots until removed from the configured library or deleted explicitly.

#### Scenario: New root configured
- **WHEN** a user changes the recording root
- **THEN** new recordings use it while existing entries remain visible through their recorded roots

### Requirement: Recording metadata contents

Metadata SHALL contain a stable recording id and terminal session id, server id and project id, project name and root snapshot, terminal title, note, colour, and emoji snapshot where available, cwd snapshot, start and end timestamps, duration, initial and final dimensions, process exit code or signal when available, a `recording`, `completed`, `interrupted`, or `failed` state, whether input events are present, format and version information, and the relative cast path plus bounded size information. Metadata SHALL update when user-facing terminal information changes during capture. An absent optional field SHALL remain absent rather than being guessed.

#### Scenario: Terminal renamed during capture
- **WHEN** a recording terminal's title, note, colour, or emoji changes
- **THEN** the metadata updates to match

#### Scenario: Unavailable optional value
- **WHEN** an optional metadata value such as an exit code is unavailable
- **THEN** the field is absent rather than guessed

### Requirement: Capture lifecycle boundaries

Automatic capture SHALL start at the privileged PTY creation boundary before the shell can produce its first output event. The first known dimensions SHALL be written to the header and a later fit SHALL emit an `r` event. Output SHALL be recorded once at the server PTY boundary before fan-out to clients. Authorized writes SHALL be recorded once at the server input boundary when input capture is enabled, before they are written to the PTY. Terminal exit SHALL finalize the recording exactly once.

#### Scenario: First shell output
- **WHEN** a terminal with automatic capture enabled starts
- **THEN** capture is already active before the shell's first output event

#### Scenario: First shell output from a workspace terminal
- **WHEN** a client creates a workspace terminal and **Record new terminals** is enabled on the owning server
- **THEN** its recording retains the first shell output exactly once, including output emitted before the client receives the creation reply

#### Scenario: A short-lived workspace terminal
- **WHEN** a workspace terminal with automatic capture enabled prints output and exits before the creation reply
- **THEN** the cast contains the output and is finalized with the terminal's exit result

#### Scenario: A delayed start reaches an ended workspace terminal
- **WHEN** a recording start request reaches a workspace terminal after it has exited
- **THEN** the server leaves any completed recording intact and creates no recording for the ended terminal

#### Scenario: Recording cannot start for a workspace terminal
- **WHEN** the automatic recorder cannot start for a workspace terminal
- **THEN** the terminal still starts

#### Scenario: A workspace terminal cannot spawn
- **WHEN** a workspace terminal's PTY fails to spawn after automatic recording starts
- **THEN** the recording is finalized as failed

#### Scenario: Workspace recording state is reconciled
- **WHEN** recording starts, stops, or fails for a workspace terminal
- **THEN** its canonical workspace panel shows the recording state reported by the owning server

#### Scenario: Terminal resized after start
- **WHEN** the terminal fits to a new size after the header is written
- **THEN** an `r` event records the new dimensions

#### Scenario: Output fan-out
- **WHEN** output reaches multiple clients
- **THEN** it is recorded once at the server PTY boundary

#### Scenario: Accepted input
- **WHEN** a client writes input over the terminal protocol to a recorded server terminal with input capture enabled
- **THEN** the server writes it to the PTY and records it once as an `i` event

#### Scenario: Input ahead of the output it provokes
- **WHEN** an input makes the program print a password prompt before the write completes
- **THEN** the input's `i` event precedes the prompt's `o` event, and the password typed next is filtered as sensitive input

#### Scenario: Terminal query reply
- **WHEN** the server writes its own reply to a program's terminal query into the PTY
- **THEN** no `i` event is recorded for it

### Requirement: Finalization and interruption

Explicit terminal close, server shutdown, host quit, recording stop, and fatal writer error SHALL all finalize with an accurate state. A fatal writer error SHALL close and remove the active writer while retaining its visible failed state. Client disconnect, reload, window close, or view movement SHALL NOT finalize an active recording. A server restart SHALL mark an unfinalized recording interrupted and SHALL preserve its valid events. A graceful host quit SHALL finalize every recording that is still being written as interrupted and SHALL flush its buffered events to the cast before the host exits. A terminal the quit ends, or one that cannot be reattached, SHALL finalize its recording as interrupted; a terminal that exits on its own SHALL keep its completed state. A failure to finalize one recording SHALL be reported and SHALL NOT prevent the remaining recordings or the rest of shutdown from being finalized.

#### Scenario: Server shutdown
- **WHEN** the server shuts down with active recordings
- **THEN** each finalizes with an accurate state rather than corrupting the cast

#### Scenario: Graceful host quit with an active recording
- **WHEN** the host quits gracefully while a recording is still being written
- **THEN** the recording is finalized as interrupted and its last buffered events are flushed to the cast

#### Scenario: Quit and End Terminals
- **WHEN** the host quits, ending its terminals, and the quit kills a terminal's shell
- **THEN** that terminal's recording is finalized as interrupted

#### Scenario: Terminal exits on its own
- **WHEN** a terminal exits on its own while recording
- **THEN** its recording is finalized as completed rather than interrupted

#### Scenario: One recording fails to finalize
- **WHEN** finalizing one recording fails during shutdown
- **THEN** the failure is reported and the remaining recordings and shutdown steps are still finalized

#### Scenario: Server restart with an unfinalized recording
- **WHEN** the server restarts after an unclean stop
- **THEN** the unfinalized recording is marked interrupted and its valid events are preserved

#### Scenario: Client-side lifecycle events
- **WHEN** a client disconnects, reloads, closes a window, or moves a view
- **THEN** the active recording is not finalized

### Requirement: Recording failure does not affect the PTY

Recording failure SHALL NOT interrupt the PTY. The server SHALL publish a visible error and SHALL stop claiming the session is being captured. The latest failure SHALL remain visible until another attempt publishes its result. After a failure, the running terminal SHALL begin capturing again only on an explicit **Start recording** that succeeds. That start SHALL open a new recording with a new recording ID.

#### Scenario: Writer fails mid-session
- **WHEN** the recording writer fails
- **THEN** the PTY continues, a visible error is published, and the session is no longer reported as being captured

#### Scenario: Storage recovers after a failed start
- **WHEN** storage becomes writable after recording creation fails for a running terminal
- **THEN** the failure remains visible and terminal output is not recorded

#### Scenario: Starting again after storage recovery
- **WHEN** the user chooses **Start recording** on the running terminal after storage becomes writable
- **THEN** the server creates a recording with a different ID and captures subsequent output

#### Scenario: An explicit retry fails
- **WHEN** the user chooses **Start recording** on the running terminal while storage is still blocked
- **THEN** the latest attempt's failure is visible and capture remains stopped

### Requirement: Timeline listing and actions

The timeline SHALL list recordings newest first and SHALL support search by title, project, cwd, and date; date and project grouping; recording-state and input-present filters; duration, exit status, and file-size display; replay; reveal on the server host where the client has that capability; and deletion of the cast and metadata files, which offers Undo or asks first.

#### Scenario: Searching recordings
- **WHEN** a user searches or filters the timeline
- **THEN** results match by title, project, cwd, date, recording state, and input presence, ordered newest first

#### Scenario: Reveal capability absent
- **WHEN** a client lacks the reveal capability for the server host
- **THEN** reveal is not offered

#### Scenario: Deleting a recording
- **WHEN** a user deletes a recording and does not undo it
- **THEN** its cast and metadata files are deleted

### Requirement: Timeline resilience to bad data

Missing or malformed metadata SHALL NOT crash the timeline. A valid cast SHALL be shown with reduced metadata, and missing cast data SHALL be shown as unavailable.

#### Scenario: Malformed metadata
- **WHEN** a recording's metadata is missing or malformed
- **THEN** the timeline still renders, showing the valid cast with reduced metadata

#### Scenario: Missing cast
- **WHEN** the cast file is absent
- **THEN** the entry is shown as unavailable

### Requirement: Recording surfaces require the canonical client

The timeline and terminal recording controls SHALL require the canonical `RecordingsClient` of the connection whose server owns the terminal or recording they act on. They SHALL NEVER consult a Desktop recording-service global, translate legacy host method names, or subscribe to a host-local recording state stream. A missing recordings capability on that connection SHALL be a typed unavailable state, and canonical workspace reconciliation SHALL own recording state.

#### Scenario: Server lacks recording capability
- **WHEN** the selected server does not provide the recordings capability
- **THEN** a typed unavailable state is shown rather than falling back to a host-local recording service

#### Scenario: Controls follow the terminal's server
- **WHEN** the user starts or stops recording on a terminal of an attached server
- **THEN** the command is issued through that server's `RecordingsClient` and no other attached connection receives it

### Requirement: Recording deletion

Deleting a recording SHALL be explicit and SHALL NOT escape the configured recording roots. It SHALL NOT close or alter a live terminal. Deleting an actively written recording SHALL require stopping it first or confirming a combined stop-and-delete action.

#### Scenario: Deleting an active recording
- **WHEN** a user deletes a recording that is still being written
- **THEN** the recording must be stopped first or a combined stop-and-delete action must be confirmed

#### Scenario: Deletion and the live terminal
- **WHEN** a recording for a live terminal is deleted
- **THEN** the terminal is neither closed nor altered

### Requirement: Read-only replay

Replay SHALL be read-only and SHALL use xterm-compatible rendering. It SHALL support play, pause, restart, seek, and playback speed; recorded resize events; a visible timestamp and total duration; safe handling of truncated final lines; and bounded incremental loading for large recordings.

#### Scenario: Replaying a session
- **WHEN** a user replays a recording
- **THEN** play, pause, restart, seek, and speed controls work, recorded resizes apply, and timestamp and duration are visible

#### Scenario: Large or truncated recording
- **WHEN** a recording is large or its final line is truncated
- **THEN** loading is bounded and incremental and the truncated line is handled safely

### Requirement: Replay executes nothing

Replay SHALL NEVER execute recorded input, links, commands, or escape-sequence side effects outside terminal rendering. External links SHALL remain guarded by the normal terminal policy.

#### Scenario: Recorded escape sequences
- **WHEN** a replayed recording contains input, links, commands, or escape sequences with side effects
- **THEN** nothing is executed beyond terminal rendering and external links follow the normal terminal policy

### Requirement: Recording security and privacy

Recording SHALL remain opt-in and input capture SHALL require separate consent. Cast and metadata paths SHALL be server-authorized by opaque recording id. Remote clients SHALL receive only recordings within their authorized server scope. Recording data SHALL NOT be uploaded to Terminay-hosted infrastructure. Logs SHALL exclude terminal content and recorded input. Recording lifecycle notifications SHALL be metadata-only; configured roots, absolute cast paths, environment secrets, and recorded input SHALL NOT be copied into observer payloads or normal diagnostics. Secret values from settings or macros SHALL NOT be added to metadata. A recording SHALL be treated as sensitive terminal history in warnings, export, deletion, and support diagnostics.

#### Scenario: Cross-scope request
- **WHEN** a remote client requests a recording outside its authorized server scope
- **THEN** the request is rejected

#### Scenario: Lifecycle notification payload
- **WHEN** a recording lifecycle notification is published
- **THEN** it carries metadata only, without configured roots, absolute cast paths, environment secrets, or recorded input

#### Scenario: Stale or forged request
- **WHEN** a traversal attempt, cross-server id, stale delete request, or unauthorized replay request arrives
- **THEN** it is rejected

### Requirement: Recording non-goals

Terminay SHALL NOT provide cloud sync or automatic upload to asciinema.org, video export, a promise to redact secrets from output or enabled input capture, replay that restores a live process, or a database-backed timeline requirement.

#### Scenario: Upload expectation
- **WHEN** a user looks for cloud sync, upload, or video export of recordings
- **THEN** no such capability exists

#### Scenario: Replay expectation
- **WHEN** a user replays a recording
- **THEN** no live process is restored

### Requirement: Recordings surface selects a server

The Recordings surface SHALL carry a server selector listing every attached
connection, defaulting to the server that owns the active project tab. It SHALL
list, replay, and delete only recordings of the selected server, and SHALL NEVER
present two servers' recordings as one list. Selecting a connection that is
unavailable or incompatible SHALL show that connection's state instead of
recordings.

#### Scenario: Default selection

- **WHEN** the user opens Recordings while a project of an attached server is
  active
- **THEN** the selector starts on that server and lists that server's recordings

#### Scenario: Recordings are not merged

- **WHEN** two attached servers each hold recordings
- **THEN** the surface lists only the selected server's recordings

#### Scenario: Replay stays on its server

- **WHEN** the user replays or deletes a recording
- **THEN** the read or delete is issued only on the server that holds it

### Requirement: Recording output preserves UTF-8 stream boundaries

A recording SHALL decode terminal output as one ordered UTF-8 stream rather than as independently encoded PTY callbacks. Decoder state SHALL belong to the active recording, SHALL be released when it ends, and SHALL NOT combine bytes across recording lifetimes. Starting mid-character or ending with an incomplete sequence SHALL use explicit replacement-character behavior rather than borrowing bytes from another recording.

#### Scenario: Character crosses callbacks

- **WHEN** the bytes of a valid UTF-8 character arrive across multiple PTY callbacks during a recording
- **THEN** replay contains that character once without replacement characters

#### Scenario: Recording ends mid-character

- **WHEN** recording stops with an incomplete UTF-8 character pending
- **THEN** that recording finalizes its incomplete sequence and a later recording starts with independent decoder state

### Requirement: Recorded dimensions match the terminal

A recording's cast header SHALL carry the terminal's size at the moment recording starts. Every resize the terminal applies while recording, whichever client or path requested it, SHALL be recorded as an `r` event placed before the output the program draws for the new size.

#### Scenario: Recording a terminal that was never resized
- **WHEN** a terminal created at 132×41 starts recording
- **THEN** the cast header records 132 columns and 41 rows

#### Scenario: A client resizes the terminal while recording
- **WHEN** a client resizes a recording terminal to 150×50 through the terminal protocol
- **THEN** the cast holds an `r` event of `150x50` before the output that follows the resize

### Requirement: Replay chunks transfer at any recorded size

A replay read SHALL deliver any chunk the server reads within its replay chunk limit, however much escaping its content contains. A client that asks for replay content outside the protocol frame header SHALL receive it there, and a client or server that does not use that form SHALL still exchange content inline.

#### Scenario: Escape-heavy output
- **WHEN** a user replays a recording whose first 64 KiB is dense with colour codes, quotes, and backslashes
- **THEN** every chunk loads and the replay plays

### Requirement: Timeline shows the server's current recordings

The recordings timeline SHALL read the server rather than a cached result when it opens, when a user refreshes it, when it returns to the screen, and periodically while it is on screen. While it holds recordings it SHALL show when it last read the server. A recording deleted from the timeline or from its replay SHALL no longer be listed, including while its deletion can still be undone.

#### Scenario: Refreshing
- **WHEN** a recording finishes elsewhere and the user selects refresh
- **THEN** the timeline lists it and shows that it was updated just now

#### Scenario: Deleting from a replay
- **WHEN** a user deletes a recording from its replay tab and returns to the timeline
- **THEN** the recording is not listed

#### Scenario: Deleting from the timeline
- **WHEN** a user deletes a recording from its timeline row
- **THEN** the row disappears without leaving the timeline

### Requirement: Recordings screens are built from shared parts in cards
The Recordings section of Home and the Recordings window SHALL be built from the shared parts. While there are recordings, the search SHALL be the first row of the card above them, and in Home's section each day SHALL have its name above a card holding one row for each recording. While there are none, Home's section SHALL show the shared empty state in a card. The player's own drawing SHALL be unchanged.

#### Scenario: A day of recordings
- **WHEN** a user opens Recordings with three recordings made today
- **THEN** a card named Today holds three rows, each with its colour mark, title, time, length and size

#### Scenario: No recordings
- **WHEN** a user opens Recordings in Home and there are none
- **THEN** the empty message and its action are in a card, with no search above them

### Requirement: A recording's row carries its state and its actions
A recording that did not simply finish SHALL show one of the shared status words with its state as detail. Replay and Delete SHALL be offered from a More menu on the row, and Delete SHALL ask through the shared confirmation.

#### Scenario: An interrupted recording
- **WHEN** a recording was cut short by the server stopping
- **THEN** its row reads Stopped, interrupted

#### Scenario: Deleting from the row
- **WHEN** a user chooses Delete from a recording's More menu
- **THEN** the workspace asks before deleting and names the recording

### Requirement: A failed refresh keeps the recordings on show
When reading the recordings fails after they were read before, the timeline SHALL keep showing the recordings it has. A notice SHALL say the recordings may be out of date, when they were last loaded and why, and SHALL offer Try again. The notice SHALL stay while reads keep failing and SHALL go when a read works.

#### Scenario: The timeline cannot be refreshed
- **WHEN** recordings are listed and a later read fails
- **THEN** they stay listed under "These recordings may be out of date", with the time they were last loaded and Try again

#### Scenario: The next read fails too
- **WHEN** the timeline reads itself again and fails again
- **THEN** the notice stays in place and the recordings stay listed

#### Scenario: A read works
- **WHEN** a read succeeds
- **THEN** the notice goes and the timeline shows what was read

### Requirement: Deleting a recording offers Undo
In the Recordings section of Home, on a wide window and on a phone alike, deleting a finished recording from its row or its replay SHALL ask nothing: it leaves the timeline and a toast there offers Undo for 10 seconds. The server SHALL be told only when the toast goes. Undo SHALL put the recording back. A refused deletion SHALL put it back and say why. Where no timeline can show the toast, deleting SHALL ask through the shared confirmation.

#### Scenario: Deleting from a replay
- **WHEN** a user deletes a recording from its replay tab
- **THEN** nothing is asked, the replay closes, the timeline comes forward without the recording and a toast there offers Undo

#### Scenario: Undo
- **WHEN** the user presses Undo
- **THEN** the recording is listed again, and a fresh read of the server still lists it

#### Scenario: The toast goes
- **WHEN** the toast is closed or its time runs out
- **THEN** the cast and metadata files are deleted and a fresh read no longer lists the recording

#### Scenario: Deleting on a phone
- **WHEN** a user chooses Delete from a row's More control on a phone's Recordings page
- **THEN** nothing is asked, the row leaves the page and a toast along its bottom edge offers Undo

#### Scenario: Undo on a phone
- **WHEN** the user presses Undo on that toast on a phone
- **THEN** the recording is listed again under its day

#### Scenario: No timeline to show the toast
- **WHEN** a user deletes a recording from the Recordings window
- **THEN** the workspace asks before deleting and names the recording

### Requirement: Recording roots touch only recording files

The server SHALL treat a `.json` file under a recording root as recording metadata, list it, or rewrite it only when it is a recording's metadata sidecar: a regular-file cast with the same base name sits beside it, or the file is a complete metadata sidecar carrying the metadata version, an opaque recording id, and a relative cast path ending in `.cast` that stays inside the root. Every other file under a recording root SHALL be left unchanged and SHALL NOT be listed as a recording.

#### Scenario: Unrelated JSON file under a recording root
- **WHEN** a recording root contains a `.json` file, even one with `recordingState` set to `recording`, that has no cast with the same base name beside it and is not a complete metadata sidecar
- **THEN** starting the recording service and listing recordings leave that file byte-for-byte unchanged and do not list it as a recording

#### Scenario: A directory named like a cast
- **WHEN** a `.json` file's same-named `.cast` sibling is a directory rather than a file
- **THEN** the `.json` file is not treated as a recording sidecar

#### Scenario: Sidecar beside its cast
- **WHEN** a recording root contains a `.json` sidecar with a cast of the same base name beside it
- **THEN** the recording is listed with that sidecar's metadata

#### Scenario: Complete sidecar whose cast is missing
- **WHEN** a recording root contains a complete metadata sidecar whose cast is absent
- **THEN** the recording is listed as unavailable, and a sidecar left in the `recording` state is reported as `interrupted`

### Requirement: Recording list pages through every recording

Listing recordings SHALL apply every filter, including the server whose recordings the client may see, before it takes a page, and SHALL report as its total the number of recordings that match. Pages SHALL be in one stable order, newest first, so reading them in turn reaches every match exactly once. A recording SHALL be found by its id wherever it sits in that order.

#### Scenario: Another server's recordings in the same library
- **WHEN** the recording root also holds recordings made by another server, newer than this server's
- **THEN** the list skips them before paging, so its first page holds this server's newest recordings and its total counts only them

#### Scenario: Finding one recording by id
- **WHEN** a client asks for a recording older than the newest 200 by its id
- **THEN** the list returns that recording alone, and asking for another server's recording by id returns none

#### Scenario: Searching the working folder
- **WHEN** a client searches for part of a recording's full working-folder path that is not in the folder's name
- **THEN** the recording does not match, so a search reveals nothing of the host's paths

#### Scenario: Paging in turn
- **WHEN** a client reads every page of 250 recordings, 200 at a time
- **THEN** it receives each recording once and every page reports a total of 250

### Requirement: Timeline pages through every recording

The timeline SHALL read one page of recordings at a time and SHALL offer Load more below its last recording while the server holds more than it shows. Searching SHALL ask the server, so a recording matches however far down the timeline it sits. Refreshing SHALL read again as many recordings as the timeline shows.

#### Scenario: More than one page of recordings
- **WHEN** a server holds 250 recordings and the timeline opens
- **THEN** it shows the newest 200, says there are 250, and offers Load more

#### Scenario: Loading more
- **WHEN** a user selects Load more
- **THEN** the next recordings are added below the ones on show, and Load more goes once every recording is shown

#### Scenario: Searching beyond the loaded page
- **WHEN** a user searches for a recording older than the newest 200
- **THEN** the timeline lists it

#### Scenario: Refreshing with more than one page shown
- **WHEN** a user has loaded 246 recordings and refreshes
- **THEN** all 246 stay listed

#### Scenario: Clearing a search
- **WHEN** a user clears a search that matched nothing
- **THEN** the timeline shows its newest page again, without first saying there are no recordings

#### Scenario: Replaying an old recording
- **WHEN** a user opens the replay of a recording older than the newest 200
- **THEN** the replay finds and plays it

#### Scenario: Deleting an old recording
- **WHEN** a user deletes a recording older than the newest 200 from its row
- **THEN** it leaves the timeline and the count is one lower, while its Undo is offered and after it

#### Scenario: Load more on a phone and in the Recordings window
- **WHEN** the timeline holds more than it shows on a phone or in the Recordings window
- **THEN** Load more is offered below the last recording there too, and any count shown is the server's total

### Requirement: Host-created terminals follow the server recording setting

A terminal the host opens for itself, through MCP or a native folder launch, SHALL be recorded exactly when the server's own **Record new terminals** setting is on when it is created. The server's recording service SHALL start that recording before the shell's first output, and the Recordings timeline SHALL list it under the terminal's project. A recording that cannot start SHALL NOT stop the terminal starting.

#### Scenario: Automation run terminal
- **WHEN** an automation opens its run terminal
- **THEN** the automation's own recording choice decides whether it is recorded, not Record new terminals

#### Scenario: Setting off on the server
- **WHEN** Record new terminals is off in the server's settings and an agent opens a terminal through MCP
- **THEN** the terminal is not recorded

#### Scenario: Setting on on the server
- **WHEN** Record new terminals is on in the server's settings and an agent opens a terminal through MCP, or a folder is launched natively
- **THEN** the new terminal is recorded from before its first output and its recording is listed in the Recordings timeline under that terminal's project

#### Scenario: Setting turned off later
- **WHEN** Record new terminals is turned off while a host-opened terminal is being recorded, and the host then opens another terminal
- **THEN** the running recording continues and the new terminal is not recorded

#### Scenario: Recording cannot start
- **WHEN** Record new terminals is on and the recording for a host-opened terminal cannot start
- **THEN** the terminal still starts

### Requirement: An empty timeline offers Settings

While the selected server holds no recordings, the Recordings section of Home SHALL say there are none and how one is made, and SHALL offer exactly one action, **Open Settings › Recording**, which opens Settings at Recording. It SHALL NOT show the search, a count, when it last read the server, or a refresh control. A selector with more than one server to offer SHALL stay.

#### Scenario: Nothing recorded

- **WHEN** a user opens Recordings and the server holds no recordings
- **THEN** the section says there are none, shows no search, count, updated time or refresh, and its one action opens Settings at Recording

#### Scenario: Nothing recorded on one of two servers

- **WHEN** two servers are attached and the selected one holds no recordings
- **THEN** the server selector is still offered, with no updated time or refresh

#### Scenario: Deleting the last recording

- **WHEN** a user deletes the only recording
- **THEN** the empty message is shown at once, and Undo is still offered

#### Scenario: A later read fails

- **WHEN** the server's last answer held no recordings and a later read fails
- **THEN** the section says the recordings may be out of date and offers Try again, and still shows the empty message and its action

#### Scenario: The first recording

- **WHEN** a recording is made while the empty timeline is on screen and the timeline next reads the server
- **THEN** the recording is listed, with the search, the count, the updated time and refresh

### Requirement: The timeline is empty only once the server says so

The Recordings section SHALL treat the timeline as empty only when the server's last answer held no recordings at all. Until its first answer it SHALL say recordings are loading and state no count. A search that matches nothing SHALL keep the search on screen, and the search SHALL keep its focus while it is cleared.

#### Scenario: Before the first answer

- **WHEN** a user opens Recordings and the server has not answered yet
- **THEN** the section says recordings are loading, and does not say there are none or show a count

#### Scenario: The first read fails

- **WHEN** the server's first answer is a failure
- **THEN** the section says recordings could not be read and offers Try again, and does not say there are none

#### Scenario: A search that matches nothing

- **WHEN** a server holds recordings and a user's search matches none of them
- **THEN** the section says no recordings match, the search stays, and clearing it keeps focus in the search field
