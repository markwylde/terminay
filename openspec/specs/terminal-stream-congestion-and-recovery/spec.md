# terminal-stream-congestion-and-recovery Specification

## Purpose

Terminay absorbs finite and sustained high-volume PTY output so that a slow terminal presentation converges to a current valid screen without turning into an application-wide failure, and so that genuine transport failures recover through an explicit, observable state machine.

## Requirements

### Requirement: Uniform congestion semantics across hosts

The congestion and recovery contract SHALL apply equally to embedded Local, browser, and remote clients. Transport latency SHALL change when congestion occurs but SHALL NOT change terminal or recovery semantics.

#### Scenario: Remote client under congestion

- **WHEN** a remote client congests a terminal presentation lane
- **THEN** it follows the same terminal and recovery semantics as an embedded Local client

### Requirement: Presentation-stream traffic ownership

Raw terminal output SHALL be presentation-stream traffic rather than reliable global workspace-event traffic, delivered through a bounded lane owned by the exact `{serverId, projectId, sessionId, clientId, attachmentId}` identity. Each attachment SHALL have independent byte and frame limits, acknowledgement state, and congestion state, and one attachment SHALL NOT consume another attachment's budget.

#### Scenario: Two attachments on one connection

- **WHEN** one attachment exhausts its presentation budget
- **THEN** another attachment's byte and frame limits, acknowledgement state, and congestion state are unaffected

### Requirement: Reserved control capacity

Connection control traffic — handshake, command and query results, cancellation, subscription lifecycle, resynchronization, and connection recovery — SHALL have reserved bounded delivery capacity and SHALL NOT be starved or displaced by terminal presentation bytes. Subscription events, including workspace and feature projections, SHALL be reconstructible state traffic rather than reliable RPC control. The transport SHALL have one ordered writer whose scheduler fairly selects independently bounded traffic classes rather than admitting all frames into one undifferentiated FIFO.

#### Scenario: Noisy terminal during a workspace command

- **WHEN** a terminal floods its presentation lane while a workspace command is issued
- **THEN** the command result is delivered from reserved control capacity

#### Scenario: Scheduler fairness

- **WHEN** multiple traffic classes have pending frames
- **THEN** the single ordered writer fairly selects among independently bounded classes

### Requirement: Independent PTY observers

The terminal service, recording service, activity projection, and checkpoint authority MAY observe the same PTY bytes but SHALL NOT share a renderer presentation queue. Recording policy SHALL determine whether the complete raw stream is retained; terminal presentation SHALL remain bounded by configured screen and scrollback limits.

#### Scenario: Recording during congestion

- **WHEN** a presentation lane congests while recording is active
- **THEN** recording retention follows recording policy and is not bound to the renderer presentation queue

### Requirement: Server continues consuming PTY output

The server SHALL continue consuming PTY output into its bounded replay and canonical checkpoint state when a renderer cannot keep up. It SHALL NOT indefinitely buffer the lifetime transcript, pause unrelated terminal sessions, or block the PTY merely to preserve obsolete intermediate repaints for one display.

Retaining an output event SHALL cost work proportional to the bytes of that event. It SHALL NOT cost work proportional to the bytes already retained or to the number of chunks already retained, in the terminal service's replay or in any host-side copy of recent output. A retained copy of recent output SHALL be assembled into one contiguous value only when it is read. Keeping a retention bound SHALL NOT change which bytes are retained: a bounded copy of recent output holds exactly the most recent bytes up to its bound, in order.

#### Scenario: Renderer falls behind

- **WHEN** one renderer cannot keep up with PTY output
- **THEN** the server keeps consuming output into bounded replay and checkpoint state without blocking the PTY or pausing other sessions

#### Scenario: Output arrives in many small chunks

- **WHEN** a terminal whose replay is full receives a small output event, once with the replay held as a few hundred chunks and once with the same bytes held as tens of thousands of chunks
- **THEN** retaining the event costs the same order of work in both cases

#### Scenario: Output arrives after a megabyte is retained

- **WHEN** a terminal receives a small output event, once with a few kilobytes of recent output retained and once with the full retention bound retained
- **THEN** observing the event costs the same order of work in both cases

#### Scenario: Recent output is read

- **WHEN** recent output is read after many small events have displaced older output
- **THEN** the value read is exactly the most recent bytes up to the retention bound, in the order they were produced

### Requirement: Lane overflow handling

When an attachment's presentation lane reaches its limit, the server SHALL stop admitting further raw output to that lane, discard only that attachment's pending presentation frames, state the discarded byte range as one ordered `skip` marker carried in that lane's own stream bounded by what the transport actually accepted, suppress further output for that attachment until it is replaced, keep the PTY, connection, workspace subscriptions, and other attachments alive, and rehydrate that display from an authoritative parser-safe checkpoint before resuming live output.

#### Scenario: Lane reaches its limit

- **WHEN** an attachment's presentation lane reaches its limit
- **THEN** further raw output to that lane stops, only that attachment's pending frames are discarded, and one ordered `skip` marker states the discarded byte range

#### Scenario: Other work during overflow

- **WHEN** one attachment overflows
- **THEN** the PTY, the connection, workspace subscriptions, and other attachments stay alive

#### Scenario: Resuming after overflow

- **WHEN** the overflowing display is replaced
- **THEN** it rehydrates from an authoritative parser-safe checkpoint before live output resumes

### Requirement: In-band discontinuity

A discontinuity SHALL always be in band. A client's stream position SHALL advance only by delivered output or by a skip naming the range it replaces, so a client never reconciles an advisory computed against a position it has already passed. Exactly one component — the delivery lane that knows what reached the wire — MAY drop presentation bytes. Reconnects SHALL state the position the display actually rendered or request a fresh presentation; no component SHALL substitute a remembered cursor of its own.

#### Scenario: Client stream position advances

- **WHEN** a client's stream position changes
- **THEN** it advanced either by delivered output or by a skip naming the range it replaces

#### Scenario: Reconnecting a display

- **WHEN** a display reconnects
- **THEN** it states the position it actually rendered or requests a fresh presentation, and no component substitutes a remembered cursor

### Requirement: Single lane dedupe and ordering enforcement

The delivery lane SHALL be the sole place where duplicate terminal frames are dropped. A frame whose end position is at or before the lane head SHALL be dropped as a duplicate. A frame whose start position is beyond the lane head SHALL be treated as a server-side ordering violation and SHALL congest the lane with a skip rather than being dropped silently. No connection-level map of delivered terminal positions SHALL exist alongside the lane.

#### Scenario: Duplicate frame admitted

- **WHEN** a terminal frame ends at or before the lane head
- **THEN** the lane drops it as a duplicate and no other component deduplicates terminal positions

#### Scenario: Frame beyond the lane head

- **WHEN** a terminal frame starts beyond the lane head
- **THEN** the lane congests and states the intervening range as a skip rather than dropping the frame silently

### Requirement: Skip ordering is monotonic while output is contiguous

Strict contiguity SHALL be enforced on delivered output, where corruption is observable. A skip SHALL be required only to be monotonic with the client's position, because an attachment-closed skip travels the state lane and MAY overtake terminal-lane output. A skip that names a range the client has already passed SHALL advance nothing and SHALL NOT be reported as a fault.

#### Scenario: Attachment-closed skip overtakes output

- **WHEN** an attachment-closed skip reaches the client ahead of terminal-lane output it describes
- **THEN** the client advances monotonically and reports no fault

#### Scenario: Output arrives out of order

- **WHEN** delivered output does not continue from the client's position
- **THEN** the attachment closes with an observable stream-failure event rather than continuing

### Requirement: Skip exactness at the transmitted boundary

A skip's `fromPosition` SHALL be the end of the last terminal byte actually transmitted for that attachment, including the case where an in-flight delivery is retained across the discard, and its `toPosition` SHALL be the lane head. Its reason SHALL distinguish congestion, attachment closure, and a gap established while attaching.

#### Scenario: Discard with a retained in-flight delivery

- **WHEN** a lane discards its backlog while one delivery is still in flight
- **THEN** the emitted skip starts at the retained delivery's end position, not at the lane head at discard time

#### Scenario: Reason distinguishes the cause

- **WHEN** a skip is delivered
- **THEN** its reason states whether it arose from congestion, attachment closure, or a gap established during attach

### Requirement: Bounded checkpoint catch-up

Feeding the checkpoint authority SHALL be bounded work that trails the live head under sustained output. A fresh presentation SHALL wait for it to catch up before pinning a checkpoint, within a deadline that a terminal which never falls silent cannot exceed. If it still trails by more than a presentation lane can carry, the stream SHALL begin at the live head and the intervening range SHALL be stated as a skip.

#### Scenario: Checkpoint catches up

- **WHEN** a fresh presentation is requested while output continues
- **THEN** it waits within a bounded deadline for the checkpoint authority and pins a current checkpoint

#### Scenario: Checkpoint trails too far

- **WHEN** the checkpoint authority still trails by more than a presentation lane can carry
- **THEN** the stream begins at the live head and the intervening range is stated as a skip

### Requirement: Attach-time gaps do not re-arm hydration

A gap established during attach SHALL NOT immediately re-arm hydration. After the attachment has rendered, an unresolved hydration gap SHALL receive a bounded fresh-checkpoint refresh once live output becomes quiet. Continued output SHALL defer that refresh. Refreshes SHALL use the existing recovery controller and scoped attachment handoff, preserve input safety, and never advance a rendered cursor across skipped bytes. Repeated incomplete refreshes SHALL end in a visible retryable error rather than silent stale presentation.

#### Scenario: Hydration gap followed by silence

- **WHEN** hydration restores an older checkpoint, skips its catch-up range, and output then stops
- **THEN** a bounded quiet-period refresh restores a current checkpoint even without further PTY output

#### Scenario: Sustained output during hydration catch-up

- **WHEN** output keeps arriving after a hydration skip
- **THEN** each output defers convergence refresh and no immediate hydration loop starts

#### Scenario: Convergence exhausts its retry budget

- **WHEN** bounded quiet-period refreshes repeatedly return incomplete presentation
- **THEN** the panel shows a retryable recovery error instead of appearing healthy indefinitely

#### Scenario: Gap during attach

- **WHEN** a gap is established while a display is attaching
- **THEN** hydration does not immediately re-arm and the display paints, retaining bounded quiet-period convergence for an unresolved hydration skip

#### Scenario: Live display falls behind

- **WHEN** a live streaming display falls behind
- **THEN** it re-hydrates

#### Scenario: Rebind during convergence

- **WHEN** a display with unresolved hydration debt resumes on a replacement connection
- **THEN** debt survives the rebind and a bounded quiet refresh remains scheduled after the replacement hydrates

#### Scenario: Terminal exits during convergence

- **WHEN** a PTY exits before its pending quiet refresh
- **THEN** automatic convergence is cancelled and the terminal's ended presentation is retained

#### Scenario: Explicit retry after convergence exhaustion

- **WHEN** the user retries after convergence exhausts
- **THEN** the panel requests a fresh checkpoint with a renewed bounded refresh budget instead of resuming a stale presentation

### Requirement: A display can always recover

Whether a re-attach is already pending for a gap SHALL be state a recovery controller owns, and every path out of recovery SHALL either start that re-attach or return the display to streaming where the next skip is honoured. Declining an attempt because a newer attachment has taken the display over SHALL end that attempt and never the display's ability to recover; the same SHALL apply to an attach that fails or throws. No sequence of skips, attach completions, and retry timers SHALL leave a display that ignores skips with no re-attach pending.

A lost reply SHALL NOT hold a display unrecoverable. A terminal acknowledgement SHALL end within a bounded time, measured only while the client was running, and a lost acknowledgement reply SHALL become a visible, retryable terminal error. A re-attach SHALL wait only a bounded time for the replaced attachment's acknowledgement flush and detach, answered or not, and SHALL NOT overlap an earlier attach of the same terminal that is still in flight. A window reload SHALL NOT be the only way back to a terminal whose session is still running.

#### Scenario: Newer attachment takes over

- **WHEN** a recovery attempt is declined because a newer attachment took the display over
- **THEN** only that attempt ends and the display can still recover

#### Scenario: Attach fails or throws

- **WHEN** an attach attempt fails or throws
- **THEN** the display retains a pending re-attach or returns to streaming where the next skip is honoured

#### Scenario: Interleaved skips and retries

- **WHEN** skips, attach completions, and retry timers interleave arbitrarily
- **THEN** no display is left ignoring skips with no re-attach pending

#### Scenario: An acknowledgement reply is lost

- **WHEN** the client acknowledges rendered output and no reply to that acknowledgement arrives
- **THEN** the acknowledgement fails within its deadline and the terminal shows a retryable error instead of freezing silently

#### Scenario: Retry after a lost acknowledgement reply

- **WHEN** a terminal's acknowledgement reply was lost and the panel recovers or the user presses Retry on the same client
- **THEN** the replacement attachment is requested and completes, and the terminal streams new output again without a window reload

#### Scenario: A detach or unsubscribe reply is lost

- **WHEN** the reply to the replaced attachment's detach or event unsubscribe never arrives
- **THEN** the replacement attachment is still requested after a bounded wait, and the late cleanup never removes or disables the replacement

#### Scenario: A slow attach is still in flight

- **WHEN** an earlier attach of the same terminal is slow but still in flight and another re-attach starts
- **THEN** the re-attach waits for it rather than overlapping it

#### Scenario: The client was suspended while a reply was outstanding

- **WHEN** the client resumes from a suspension after an acknowledgement's deadline passed
- **THEN** that acknowledgement is given one fresh deadline rather than failing the terminal

#### Scenario: A fresh client is unaffected

- **WHEN** a new client attaches the same terminal session while an earlier client's acknowledgement reply is still outstanding
- **THEN** the new client attaches without waiting on the earlier client

### Requirement: Silent latch prohibition

A display SHALL NOT be latched out of recovery. Such a failure is silent because the display keeps its connection, keeps accepting keystrokes, keeps its painted screen, and reports no error while never painting again.

#### Scenario: Display stops painting

- **WHEN** a display stops receiving new output while its connection stays open and healthy
- **THEN** the condition is observable and recovery proceeds rather than the display latching silently

### Requirement: Contiguous checkpoint-to-live transition

The checkpoint-to-live transition SHALL be contiguous and ordered. Output and resize events arriving during rehydration SHALL be bounded, and any second overflow SHALL repeat the same attachment-scoped recovery rather than widening memory limits or closing the application connection.

#### Scenario: Resize during rehydration

- **WHEN** output and resize events arrive during rehydration
- **THEN** they are bounded and the transition to live output remains contiguous and ordered

#### Scenario: Second overflow

- **WHEN** a lane overflows again during or after recovery
- **THEN** the same attachment-scoped recovery repeats without widening memory limits or closing the application connection

### Requirement: Input and lease handling during recovery

Terminal input SHALL be disabled only while the controlling display lacks a valid current presentation and SHALL be restored after hydration without creating another PTY or silently changing presentation ownership. Congestion resync SHALL NOT detach the recovering attachment before its replacement attach. Same-client attachment replacement SHALL transfer an existing lease to the new attachment without leaving it unowned, so another client's renewal cannot steal control during recovery. A Take back control request made while recovery is in flight SHALL be applied to the replacement attachment rather than targeting a detached one or being discarded.

#### Scenario: Input restored after hydration

- **WHEN** a display completes hydration
- **THEN** terminal input is restored without creating another PTY or changing presentation ownership

#### Scenario: Lease during replacement

- **WHEN** a same-client attachment is replaced during recovery
- **THEN** the existing lease transfers to the new attachment and is never unowned

#### Scenario: Take back control during recovery

- **WHEN** a Take back control request is made while recovery is in flight
- **THEN** it is applied to the replacement attachment

### Requirement: Recovery never waits for PTY silence

Recovery SHALL NOT wait indefinitely for complete PTY silence. A continuously updating prompt, progress display, or agent SHALL remain recoverable: the client SHALL request current bounded checkpoints on a bounded retry schedule, replace an obsolete recovery attempt when it falls behind again, and expose the most recent completed presentation while it catches up. Each attempt SHALL have a bounded deadline. A failed attempt SHALL either advance to another checkpoint or become a visible retryable error; the terminal SHALL NOT remain on an unqualified loading surface with no deadline or diagnostic transition.

A presentation-unavailable outcome on a fresh presentation SHALL be a visible retryable error whose retry requests a fresh presentation again. No recovery outcome SHALL leave a terminal on an error surface with no retry action.

#### Scenario: Continuously producing terminal recovers

- **WHEN** a terminal never becomes idle during recovery
- **THEN** bounded checkpoint attempts continue until one commits and the most recent completed presentation is exposed meanwhile

#### Scenario: Attempt exceeds its deadline

- **WHEN** a recovery attempt exceeds its bounded deadline
- **THEN** it advances to another checkpoint or becomes a visible retryable error

#### Scenario: Fresh presentation is unavailable

- **WHEN** a fresh presentation cannot be prepared for a terminal
- **THEN** the terminal shows a retryable error and its retry action requests a fresh presentation again

### Requirement: Invalid congestion strategies

Congestion SHALL NOT be reported as a transport failure. Increasing a global queue, silently dropping raw frames, replaying from an arbitrary byte suffix, and closing the shared application connection SHALL NOT be valid recovery strategies.

#### Scenario: Lane congests

- **WHEN** a presentation lane congests
- **THEN** the shared application connection stays open, no global queue grows, no raw frames are silently dropped, and no arbitrary byte suffix is replayed

### Requirement: Activity revisions are current state

Terminal activity SHALL be current state rather than one durable event per PTY callback. Raw output SHALL refresh the server-owned inactivity deadline, but repeated output leaving status, attention, acknowledgement, authority, and source unchanged SHALL NOT advance the public activity revision or `updatedAt`. Semantic transitions SHALL remain ordered and replayable.

#### Scenario: Thousands of PTY callbacks

- **WHEN** thousands of PTY callbacks produce no change to status, attention, acknowledgement, authority, or source
- **THEN** the public activity revision and `updatedAt` do not advance

#### Scenario: Semantic transition occurs

- **WHEN** a semantic activity transition occurs
- **THEN** it is published as an ordered, replayable change

### Requirement: Session-owned host observation under load

PTY-derived host observation SHALL be session-owned bounded work. A terminal's continued output MAY supersede that terminal's pending foreground-process sample but SHALL NOT create an unbounded observation backlog or require output silence before a current sample completes. Slow process observation SHALL be contained to its exact session and become an explicit limited state; it SHALL NOT starve application control, workspace operations, or a close request for a different terminal.

#### Scenario: Slow observation on a noisy terminal

- **WHEN** foreground observation is slow for a continuously outputting terminal
- **THEN** it becomes an explicit limited state for that session and does not delay a close request for another terminal

### Requirement: Bounded projection delivery for subscriptions

Every non-terminal subscription event SHALL use a separately bounded projection delivery class. Full snapshots SHALL use stable semantic keys so a pending value for the same subscription and entity supersedes its obsolete predecessor. Ordered deltas SHALL retain their revision identity until the bound is reached. If a subscription exceeds its bound, its backlog SHALL become one scoped resynchronization request and the client SHALL reload the authoritative feature snapshot. RPC results and application control SHALL retain reserved capacity. No volume or timing of reconstructible state, including agent snapshots derived from terminal journal ingestion, SHALL close the application connection.

#### Scenario: Superseded snapshot

- **WHEN** a newer full snapshot is pending for the same subscription and entity
- **THEN** it supersedes its obsolete predecessor under the stable semantic key

#### Scenario: Subscription exceeds its bound

- **WHEN** a subscription's backlog exceeds its bound
- **THEN** the backlog becomes one scoped resynchronization request and the client reloads the authoritative feature snapshot

#### Scenario: Journal replay flood

- **WHEN** a replayed journal produces thousands of agent-status snapshots
- **THEN** they coalesce or resynchronize within their subscription lane and the application connection stays open

### Requirement: Connection failure state machine

A real transport failure SHALL use the explicit client state machine `connected → reconnecting → authenticating → resubscribing → hydrating → connected`.

#### Scenario: Transport fails

- **WHEN** a genuine transport failure occurs
- **THEN** the client traverses reconnecting, authenticating, resubscribing, and hydrating before returning to connected

### Requirement: Protocol liveness is transport-generation liveness

Application-protocol liveness SHALL be part of transport generation liveness. If the server protocol reader ends or fails, the mounted client SHALL be treated as unusable even when its WebRTC peer and required data channels remain open. ICE `failed` or `closed`, or inbound application frames that cannot be decoded as bytes, SHALL be the same class of failure. ICE `disconnected` while `connectionState` remains `connected` SHALL NOT be that class, because Safari and Firefox report it during consent checks while channels still deliver. A true transport failure SHALL retire the whole client and peer generation; it SHALL NOT be treated as a terminal-panel error and SHALL NOT be repaired by renewing an attachment on the retired client.

#### Scenario: Protocol reader ends with an open peer

- **WHEN** the server protocol reader ends while the WebRTC peer and required data channels remain open
- **THEN** the whole client and peer generation is retired and replaced

#### Scenario: Undecodable application frame

- **WHEN** an inbound application frame cannot be decoded as bytes
- **THEN** the generation fails rather than the frame being ignored

#### Scenario: ICE disconnected during a consent check

- **WHEN** ICE reports `disconnected` while `connectionState` remains `connected`
- **THEN** the generation is not replaced

### Requirement: Liveness detection by heartbeat

A checkpoint or attach snapshot without later live PTY or workspace events SHALL NOT count as a successful connection. Congestion recovery SHALL still apply when frames arrive and overwhelm a presentation lane. A transport that has gone silent while reporting open SHALL be detected by a connection heartbeat — a periodic application-protocol ping with a bounded response deadline — and SHALL NOT be inferred from PTY quietness or traffic patterns. A missed heartbeat SHALL be a transport-generation failure; an idle but responsive connection SHALL be healthy.

The server SHALL close a connection whose client promised a heartbeat and then sent nothing for the server's inbound-silence deadline. A client that made no such promise SHALL NOT be closed for silence.

A liveness deadline SHALL count only time during which the side measuring it was running. A deadline found to have elapsed across a suspension of the measuring side — the machine asleep, the process stopped, or the document frozen — SHALL NOT be treated as a missed heartbeat or as client silence. The server SHALL instead give the client one fresh inbound-silence deadline, and the client SHALL instead prove liveness immediately with a new probe. A peer that still does not answer within that fresh deadline SHALL be retired as usual. Detecting the suspension SHALL NOT add a timer; it is read from the deadline that fired.

#### Scenario: Silent transport reporting open

- **WHEN** a transport stops delivering while reporting open
- **THEN** the missed heartbeat response deadline retires the transport generation

#### Scenario: Idle responsive connection

- **WHEN** a connection is idle but answers heartbeats
- **THEN** it is healthy and is not replaced

#### Scenario: Client that promised a heartbeat goes silent

- **WHEN** a client that advertised the heartbeat sends nothing for the inbound-silence deadline while the server is running
- **THEN** the server closes that connection, and a client that never advertised the heartbeat stays connected

#### Scenario: The server's machine sleeps past the silence deadline

- **WHEN** the server is suspended for longer than the inbound-silence deadline and resumes
- **THEN** the connection is not closed on resume, the client is given one fresh deadline, and a client that answers within it stays connected

#### Scenario: A client that stays silent after the server resumes

- **WHEN** the server resumes from a suspension and the client sends nothing for the fresh deadline
- **THEN** the server closes the connection

#### Scenario: The client's document is frozen past its probe deadline

- **WHEN** a client is suspended while a probe is outstanding and resumes after that probe's deadline
- **THEN** the probe is not counted as missed, a new probe is sent immediately, and an answering connection is not replaced

#### Scenario: A dead transport after the client resumes

- **WHEN** a client resumes from a suspension and its immediate probe and the probes that follow go unanswered up to the miss limit
- **THEN** the transport generation is retired

### Requirement: Connection-scoped attachment lifetime

Attachment lifetime SHALL be scoped to the exact connection that created the attachment. Closing one connection SHALL release only that connection's attachments, leases, and checkpoints. Another connection authenticated by the same device, including the replacement created by a reconnect, SHALL be unaffected by the old connection's teardown whenever it happens.

#### Scenario: Superseded connection fails later

- **WHEN** a reconnect from the same device replaces a prior connection and the superseded connection later fails
- **THEN** only its own attachments, leases, and checkpoints are released and the replacement connection's live stream is unaffected

### Requirement: Explicit attachment closure and suppression exit

When the server detaches an attachment for any reason other than the client's own detach request, it SHALL deliver an explicit attachment-closed skip; a stream SHALL NOT end silently while its connection remains open. Congestion suppression SHALL end when the replacement attachment attaches and only then. Suppression SHALL NOT be ended by an acknowledgement, because no output is published while suppression holds.

#### Scenario: Server-initiated detach

- **WHEN** the server detaches an attachment for a reason other than the client's detach request
- **THEN** it delivers an explicit attachment-closed skip

#### Scenario: Acknowledgement during suppression

- **WHEN** an acknowledgement arrives while congestion suppression holds
- **THEN** suppression is not lifted and only the replacement attachment attaching ends it

### Requirement: Positioning faults are never discarded

No terminal-stream component SHALL discard a positioning fault silently. A gap that reaches a client SHALL be reported and recovered from rather than swallowed into a value nothing reads again, so a stream that has stopped is observable rather than indistinguishable from an idle terminal.

#### Scenario: Injected ordering fault

- **WHEN** a server-side ordering fault is injected
- **THEN** the client surfaces an explicit recoverable failure rather than silently stopping updates

### Requirement: Renderer behaviour while the client is unusable

The renderer SHALL visibly mark mounted terminal panels and connection chrome as reconnecting and SHALL reject unsafe mutations promptly while the old client is unusable. Desktop SHALL supply a fresh server-scoped MessagePort; the browser session host SHALL replace its complete WebRTC transport generation and supply a fresh opaque endpoint. The client SHALL NOT reuse a half-closed connection and SHALL NOT obtain raw transport channels.

The reconnecting presentation SHALL be the only visible statement of the outage for that connection. While the connection that owns a project is reconnecting, a feature operation that fails because the transport is gone (a disconnected, unavailable, or deadline failure) SHALL NOT be reported in that project's error banner, and a transport-caused notice already visible SHALL be retired when the connection reports reconnecting. While the connection that owns a terminal is reconnecting, that terminal SHALL NOT show its own connection error or retry action; the rebind onto the recovered connection clears it. A failure the server answered with, such as a denied, not-found, or generic feature failure, SHALL stay visible whatever the connection's phase. Suppression SHALL key on the phase of the connection that owns the surface, so one server's reconnect never hides another server's failures.

#### Scenario: Client becomes unusable

- **WHEN** the mounted client becomes unusable
- **THEN** terminal panels and connection chrome are visibly marked reconnecting and unsafe mutations are rejected promptly

#### Scenario: Fresh endpoint supplied

- **WHEN** a transport generation is replaced
- **THEN** Desktop supplies a fresh server-scoped MessagePort and the browser session host supplies a fresh opaque endpoint, and no half-closed connection or raw transport channel is reused

#### Scenario: Feature refresh fails on the dying transport

- **WHEN** a Git or Explorer refresh fails with a disconnected, unavailable, or deadline error while the owning connection is reconnecting
- **THEN** the project's error banner shows nothing for it and the reconnecting presentation remains the only statement of the outage

#### Scenario: Outage notice raised before the phase flips

- **WHEN** a transport-caused feature notice is already visible and the owning connection then reports reconnecting
- **THEN** that notice is retired, and a notice the server answered with is left in place

#### Scenario: Terminal renewal fails on the dying transport

- **WHEN** a terminal's attachment or presentation renewal fails while the owning connection is reconnecting
- **THEN** the terminal shows no connection error or retry action, and the rebind onto the recovered connection leaves it hydrated with no error

#### Scenario: Another server's reconnect

- **WHEN** one server in the window is reconnecting and a project on another server reports a feature failure
- **THEN** that project's failure is shown as usual

### Requirement: Post-reconnect restoration

After reconnecting, the client SHALL reload the authoritative workspace snapshot, resubscribe feature projections from confirmed revisions, and reattach each mounted terminal from its confirmed position or a fresh checkpoint. Recovery SHALL use bounded retry with backoff and SHALL remain active until it succeeds, the user selects another connection, or the window closes. A failed recovery SHALL be visible and actionable and the application SHALL NOT remain silently mounted with disposed terminal clients.

A terminal whose resume from its rendered position is refused because that position is no longer within the server's retained replay window SHALL treat the refusal as a recoverable discontinuity: it SHALL request a fresh presentation through the same bounded, deadlined recovery used for a congestion skip, SHALL keep its last completed display visible meanwhile, and SHALL end hydrated at the live head. The refusal SHALL NOT be presented as a terminal error while a fresh presentation has not yet been attempted.

The server SHALL also refuse a resume, in the same way, when the output since the rendered position is larger than the bounded initial replay a fresh presentation may carry. An attach reply SHALL never be larger than the protocol can send, so a display that fell behind SHALL NOT receive a protocol-limit error, and a Retry from the same position SHALL NOT fail the same way again.

#### Scenario: Reconnection completes

- **WHEN** a client reconnects
- **THEN** it reloads the authoritative workspace snapshot, resubscribes projections from confirmed revisions, and reattaches each mounted terminal from its confirmed position or a fresh checkpoint

#### Scenario: Recovery keeps failing

- **WHEN** recovery repeatedly fails
- **THEN** it retries with bounded backoff and remains visible and actionable until it succeeds, another connection is selected, or the window closes

#### Scenario: Rendered position has left the replay window

- **WHEN** a terminal reattaches after a transport loss during which the shell printed more than the server retains, so its rendered position is behind the replay window
- **THEN** the server refuses the resume, the terminal requests a fresh presentation through bounded recovery, the same terminal session comes back hydrated with one panel, and new output streams afterwards

#### Scenario: Missed output is larger than an attach reply carries

- **WHEN** a terminal resumes from its rendered position and the shell has since printed more than the bounded initial replay, though still within the replay window
- **THEN** the server refuses the resume with a presentation-unavailable result rather than a protocol-limit error, the terminal recovers onto a fresh presentation from the live head, and every later resume or Retry from that position is refused the same way rather than failing

#### Scenario: Missed output fits an attach reply

- **WHEN** a terminal resumes from its rendered position and the output since then is within the bounded initial replay
- **THEN** the server replays exactly that missed output in the reply

### Requirement: Single recovery controller and input safety

Automatic recovery and a terminal-panel retry SHALL invoke the same stable, connection-scoped recovery controller. Retry SHALL NOT call a callback captured from a retired renderer generation and SHALL NOT call attach or resume on the failed client. Once a terminal write has an uncertain outcome, including a write sent through an attachment that has since been replaced, later queued input SHALL be discarded and the panel SHALL accept no more input until a replacement client has hydrated and reattached the terminal. Recovery UI SHALL clear only after a post-recovery command can traverse the replacement endpoint.

#### Scenario: Manual retry

- **WHEN** a user presses a terminal-panel retry
- **THEN** it invokes the same connection-scoped recovery controller as automatic recovery and never calls attach or resume on the failed client

#### Scenario: Uncertain terminal write

- **WHEN** a terminal write has an uncertain outcome
- **THEN** later queued input is discarded and the panel accepts no input until a replacement client has hydrated and reattached the terminal

#### Scenario: Recovery UI clears

- **WHEN** recovery completes
- **THEN** the recovery UI clears only after a post-recovery command traverses the replacement endpoint

#### Scenario: Uncertain write during attachment replacement

- **WHEN** an in-flight write reports an unknown delivery outcome after its attachment has been replaced
- **THEN** neither that write nor its queued successors are sent to the replacement, an input interruption notice is visible, and input resumes only once the current replacement is hydrated and controls the presentation

#### Scenario: Successful or definitively refused handoff

- **WHEN** the replaced attachment confirms a write or definitively refuses it before PTY delivery
- **THEN** pending input remains ordered through hydration and only a definitively refused write is sent once by the replacement

### Requirement: Resource and security boundaries

Presentation-lane bytes, frames, age, and skip frequency SHALL have named hard limits and metadata-only diagnostics. Control capacity SHALL be bounded and reserved so hostile terminal output cannot allocate it. Scheduling SHALL be fair across terminal attachments and SHALL NOT be influenced by terminal content, title, project name, or escape sequences. Checkpoints and recovery notifications SHALL retain the existing exact attachment, client, project, session, authorization, expiry, and one-use boundaries. A genuinely failed or malicious transport MAY still close its own connection at the final connection safety ceiling, and feature-lane congestion SHALL be contained before reaching that ceiling.

#### Scenario: Hostile terminal output

- **WHEN** terminal output attempts to influence scheduling or allocate control capacity
- **THEN** scheduling stays fair across attachments and reserved control capacity is unaffected

#### Scenario: Checkpoint authorization

- **WHEN** a checkpoint or recovery notification is issued
- **THEN** it retains its exact attachment, client, project, session, authorization, expiry, and one-use boundaries

### Requirement: Content-free diagnostics

Diagnostics SHALL record lane identity using opaque ids plus byte and frame counts, positions, state transitions, and close or reconnect outcomes. They SHALL never record terminal bytes, commands, paths, credentials, or secrets.

#### Scenario: Congestion diagnostic emitted

- **WHEN** a queue or recovery diagnostic is emitted
- **THEN** it identifies the affected opaque lane and the precise resource transition and contains no terminal content

### Requirement: Burst and sustained-output outcomes

A large local PTY burst SHALL eventually present its completion marker, accept subsequent input, and permit a new terminal to be created without a connection restart. Sustained output SHALL keep process and renderer memory within configured bounds. A stalled terminal display SHALL resynchronize without interrupting another interactive terminal or workspace command on the same connection. Multiple noisy terminals SHALL receive fair progress and none SHALL starve control traffic or another attachment indefinitely.

#### Scenario: 200 MiB burst

- **WHEN** a 200 MiB local PTY burst is produced
- **THEN** the completion marker eventually presents, input is accepted, and a new terminal can be created without a connection restart

#### Scenario: Stalled display beside an interactive terminal

- **WHEN** one terminal display stalls and resynchronizes
- **THEN** another interactive terminal and workspace commands on the same connection are uninterrupted

#### Scenario: Several noisy terminals

- **WHEN** several terminals produce sustained output
- **THEN** each receives fair progress and none starves control traffic or another attachment

### Requirement: Close is not delayed by unrelated terminals

A continuously outputting or slow-to-observe terminal SHALL NOT delay closing an unrelated idle terminal. The target close SHALL either observe its own foreground state within a bounded deadline or continue with that session's latest committed busy or idle evidence; missing observation SHALL NOT prompt and SHALL NOT wait on another terminal.

#### Scenario: Closing an idle terminal beside a noisy one

- **WHEN** a user closes an idle terminal while another terminal outputs continuously
- **THEN** the close observes its own foreground state within a bounded deadline or proceeds on that session's latest committed evidence without prompting or waiting

### Requirement: Parser-boundary recovery equivalence

Congestion across UTF-8, CSI, OSC, DCS, alternate-screen, resize, and synchronized-output boundaries SHALL restore a presentation equivalent to the canonical checkpoint and later live stream. Fresh attachment and recovery SHALL preserve the program's active mouse tracking protocol and mouse report encoding, including disabled tracking, so the program receives mouse input with the same semantics as before restoration. Restoring over an existing display SHALL replace obsolete mouse state with the checkpoint state before applying the ordered tail.

#### Scenario: Congestion mid-sequence

- **WHEN** congestion occurs across a UTF-8, CSI, OSC, DCS, alternate-screen, resize, or synchronized-output boundary
- **THEN** the restored presentation is equivalent to the canonical checkpoint plus the later live stream

#### Scenario: Restore a mouse tracking program

- **WHEN** a fresh attachment or recovery restores a checkpoint for a program using mouse tracking with SGR encoding
- **THEN** clicks, releases, and wheel input reach the program using SGR encoding without requiring the program to enable its mouse modes again
- **AND** ordinary keyboard input remains usable

#### Scenario: Replace obsolete mouse state

- **WHEN** an existing display with mouse tracking enabled restores a checkpoint with tracking disabled and an ordered tail that leaves it disabled
- **THEN** dragging selects text and wheel input scrolls available terminal history without sending mouse reports to the PTY

#### Scenario: Apply a mouse mode change in the tail

- **WHEN** a restored checkpoint enables mouse tracking and its ordered output tail disables tracking or changes the report encoding
- **THEN** subsequent mouse input follows the final ordered state rather than the checkpoint's earlier state

### Requirement: Transport failure recovery outcomes

Forced Local MessagePort, WebSocket, and WebRTC failures SHALL automatically reconnect, reload workspace state, and hydrate existing terminal panels without duplicating PTYs, output, input, or workspace mutations. A required WebRTC lane closing while the peer remains connected SHALL be a full transport-generation failure, and automatic recovery and manual Retry SHALL each replace all lanes and restore exact ordered input without reloading the page. A server application-protocol reader ending while the native peer and application lane remain open SHALL follow the same full-generation replacement path.

#### Scenario: Forced transport failure

- **WHEN** a Local MessagePort, WebSocket, or WebRTC transport is forcibly failed
- **THEN** the client reconnects, reloads workspace state, and hydrates terminal panels without duplicating PTYs, output, input, or workspace mutations

#### Scenario: Required lane closes with a connected peer

- **WHEN** a required WebRTC lane closes while the peer remains connected
- **THEN** automatic recovery and manual Retry each replace all lanes and restore exact ordered input without a page reload

#### Scenario: Reader ends with peer and lane open

- **WHEN** the server application-protocol reader ends while the native peer and application lane remain open
- **THEN** the client recovers through full-generation replacement rather than remaining mounted in a permanent not-connected state, and post-recovery input is delivered exactly once

### Requirement: ICE state handling outcomes

ICE `disconnected` while the peer stays `connected` SHALL NOT replace the generation. Peer `disconnected`, or ICE `disconnected` while the peer is also not `connected`, SHALL either resume delivery inside grace or replace once. The mounted workspace SHALL NOT stay on a painted checkpoint with no later PTY bytes: reader end, required-lane close, and heartbeat miss SHALL each replace the generation within their bound.

#### Scenario: Peer disconnected

- **WHEN** the peer reports `disconnected`, or ICE reports `disconnected` while the peer is also not `connected`
- **THEN** delivery resumes inside the grace period or the generation is replaced exactly once

#### Scenario: Painted checkpoint with no later bytes

- **WHEN** a mounted workspace holds a painted checkpoint and no later PTY bytes arrive
- **THEN** reader end, required-lane close, or heartbeat miss replaces the generation within its bound

### Requirement: Repeated congestion and skip outcomes

A lane that congests, skips, and congests again SHALL recover each time on the same connection; no suppression SHALL persist after the replacement attachment attaches, and an acknowledgement alone SHALL never lift it. A renderer that stops acknowledging under sustained output SHALL produce exactly one bounded congestion and one skip, then stream again as soon as its replacement attachment attaches, even while the producer never goes idle.

#### Scenario: Renderer stops acknowledging

- **WHEN** a renderer stops acknowledging under sustained output
- **THEN** exactly one bounded congestion and one skip occur, and streaming resumes as soon as the replacement attachment attaches

#### Scenario: Repeated congestion on one connection

- **WHEN** a lane congests, skips, and congests again
- **THEN** it recovers each time on the same connection with no persisting suppression

### Requirement: Fresh presentation and multi-device outcomes

A fresh presentation taken while a terminal is producing continuously SHALL pin a current checkpoint, hydrate without a gap, and attach exactly once. A terminal observed by several devices SHALL stream to all of them; holding the presentation lease SHALL govern who may write and never who receives output.

#### Scenario: Fresh presentation on a busy terminal

- **WHEN** a fresh presentation is taken while a terminal produces continuously
- **THEN** it pins a current checkpoint, hydrates without a gap, and attaches exactly once

#### Scenario: Terminal observed by several devices

- **WHEN** several devices observe one terminal
- **THEN** all of them receive output and only the presentation lease holder may write

### Requirement: Frame decoding conformance

Application-lane `Blob` frames SHALL be decoded in order or fail that generation. Chromium loopback happy-path evidence SHALL NOT be sufficient conformance evidence; coverage SHALL inject ICE disconnect and non-`ArrayBuffer` binary delivery.

#### Scenario: Non-ArrayBuffer binary delivery

- **WHEN** an application-lane frame is delivered as a `Blob`
- **THEN** it is decoded in order or that generation fails

### Requirement: Loading-surface convergence

Sustained output that never becomes completely idle SHALL NOT pin a terminal on **Loading terminal**. Bounded checkpoint attempts SHALL continue until one commits, and every start, retry, completion, timeout, and terminal failure SHALL be observable.

#### Scenario: Never-idle terminal loading

- **WHEN** a terminal produces sustained output and never becomes idle
- **THEN** bounded checkpoint attempts continue until one commits and each start, retry, completion, timeout, and terminal failure is observable

### Requirement: Congestion and recovery non-goals

A terminal display SHALL NOT be required to paint every obsolete intermediate frame after it falls behind; it SHALL be required to converge to the correct bounded screen and scrollback state. Terminal presentation SHALL NOT become an unbounded transcript store. Local transport SHALL NOT receive an unlimited-memory exemption. This capability SHALL NOT change recording retention, presentation ownership, or terminal-session authorization policy.

#### Scenario: Display falls behind

- **WHEN** a display falls behind the live stream
- **THEN** it converges to the correct bounded screen and scrollback state without painting every obsolete intermediate frame

#### Scenario: Local transport memory

- **WHEN** a Local transport carries sustained output
- **THEN** it is bounded like any other transport with no unlimited-memory exemption

### Requirement: Mouse reports share authorized ordered terminal input

For a controlling presentation, Terminay SHALL deliver terminal-generated text and binary mouse reports to the owning PTY in order with keyboard input, preserving each report's bytes and enforcing the existing input queue bounds and attachment handoff rules. A read-only presentation SHALL NOT write mouse reports to the PTY. Mouse tracking SHALL follow terminal output rather than the identity of the foreground program.

#### Scenario: Default binary mouse reports

- **WHEN** a controlling terminal emits default-encoding mouse reports containing coordinate bytes above ASCII, interleaved with keyboard input
- **THEN** the PTY receives the reports with those bytes intact and in the original input order

#### Scenario: Read-only mouse input

- **WHEN** a client without the interactive presentation lease clicks or scrolls a terminal running a mouse tracking program
- **THEN** no mouse report from that client reaches the PTY and presentation ownership is unchanged

#### Scenario: Mouse input during attachment replacement

- **WHEN** a controlling panel's attachment is replaced while mouse reports and keyboard input are queued
- **THEN** the input follows the same bounded ordering, ownership checks, and uncertain-delivery handling as keyboard input, without duplicate reports or writes through a retired attachment

#### Scenario: Return to a long-running terminal

- **WHEN** the user switches away from a terminal with long history and then returns, including when its display is restored from a checkpoint
- **THEN** its mouse tracking program receives clicks and wheel input and keyboard input remains usable

### Requirement: A lost connection is said in a strip over the last line
While a session reconnects on its own, the workspace SHALL say so in one strip along its bottom edge, over the terminals' last line. The strip SHALL say since when the connection was lost and that it is reconnecting, SHALL add the latest attempt's error, and SHALL offer Try now. Nothing SHALL be dimmed or resized, the output SHALL stay readable, and no press SHALL reach the workspace. The strip SHALL go by itself when the connection is back.

#### Scenario: The connection drops
- **WHEN** the connection of a window on the Local server drops at 12:04
- **THEN** a strip over the last line reads "Offline since 12:04. Reconnecting." and offers Try now, and the terminal keeps its size with its output readable

#### Scenario: The connection comes back
- **WHEN** the connection is back
- **THEN** the strip goes without anyone closing it and the terminal takes input again

#### Scenario: An attempt fails
- **WHEN** an attempt to reconnect fails
- **THEN** the strip stays and adds that attempt's error after "Reconnecting."

#### Scenario: A window on a remote server
- **WHEN** a Desktop window on a remote server loses its connection
- **THEN** it shows its recovery panel with Retry connection and the other servers, and no strip

### Requirement: Checkpoint size is bounded without losing the terminal

An authoritative checkpoint SHALL fit its serialized size limit by keeping the current screen and giving up the oldest scrollback first. If the screen alone does not fit, the previous checkpoint SHALL remain until a later state fits. An oversized serialized state SHALL NOT make a terminal's presentation, or its session holder's, permanently unavailable, and SHALL NOT stop the canonical emulator consuming output or answering presentation reads.

#### Scenario: Large truecolor output

- **WHEN** a terminal prints truecolor output whose serialized state with all retained scrollback exceeds the checkpoint size limit
- **THEN** a fresh attach receives a checkpoint within the limit that shows the current screen, with the oldest scrollback omitted

#### Scenario: Presentation reads continue

- **WHEN** a terminal's serialized state has exceeded the checkpoint size limit
- **THEN** reading its presentation and its bracketed-paste mode still succeed, and later output is still consumed

#### Scenario: Trimmed checkpoint keeps screen state

- **WHEN** a checkpoint omits scrollback to fit while a program has the alternate screen and mouse tracking enabled
- **THEN** the checkpoint still restores the alternate screen and the program's mouse tracking mode and encoding

#### Scenario: Screen alone too large

- **WHEN** even the current screen without scrollback exceeds the checkpoint size limit
- **THEN** the authority keeps its previous checkpoint and tail without serializing again on every output event, and once a later state fits, fresh attaches receive a current checkpoint again

#### Scenario: Session holder after large output

- **WHEN** a held terminal prints output whose serialized state exceeds the checkpoint size limit and a server later attaches
- **THEN** the holder supplies a presentation recovery within the limit showing the current screen

#### Scenario: Clearing after an oversized state

- **WHEN** a terminal whose state exceeded the checkpoint size limit clears its screen and scrollback
- **THEN** a fresh attach receives a current checkpoint of the cleared screen

### Requirement: A checkpoint replaces the display it restores into

A terminal display SHALL restore every presentation checkpoint it receives into a blank emulator, with no escape sequence pending and the cursor visible, at the checkpoint's grid. Its screen, scrollback, active buffer, modes, cursor visibility and mouse state SHALL then be those the checkpoint was serialized from, and nothing it showed before SHALL remain. Output resumed without a checkpoint SHALL continue from the display's existing state.

#### Scenario: Recovery after a refused resume

- **WHEN** a terminal printed more while hidden than its resume can carry, the server refuses the resume, and the display recovers onto a fresh presentation
- **THEN** the display shows exactly the checkpoint's screen, with no text from the screen it showed before, including on the line its cursor was on

#### Scenario: Fresh presentation after an earlier refusal

- **WHEN** a display whose last resume was refused is shown again, reconnected, or retried, and receives a checkpoint
- **THEN** the display shows exactly the checkpoint's screen

#### Scenario: Checkpoint at a different grid

- **WHEN** a display showing an older screen receives a checkpoint taken at a different grid
- **THEN** the checkpoint is restored at its own grid with no older content in any cell, before the display fits its viewport

#### Scenario: Old display on the alternate screen

- **WHEN** a display whose program had switched to the alternate screen receives a checkpoint of the normal screen
- **THEN** the display is on the normal screen and shows the checkpoint's content

#### Scenario: Old stream cut inside an escape sequence

- **WHEN** a display's last output ended inside a CSI, OSC or DCS sequence and it then receives a checkpoint
- **THEN** the whole checkpoint is restored, with no character of it consumed by the unfinished sequence

#### Scenario: Old program hid the cursor

- **WHEN** a display whose program hid the cursor receives a checkpoint taken with the cursor visible
- **THEN** the restored display shows the cursor

#### Scenario: Missed output resumes without a checkpoint

- **WHEN** a hidden terminal is shown again and the server sends only the output it missed
- **THEN** the display applies that output to the screen it already shows, without being cleared
