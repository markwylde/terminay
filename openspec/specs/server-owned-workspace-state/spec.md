# server-owned-workspace-state Specification

## Purpose

Terminay Server owns the canonical workspace model and every privileged service
that acts on its own host, so that Desktop and browser clients only render that
model, submit validated commands, and keep device-local presentation and
connection state.

## Requirements

### Requirement: Canonical model ownership and client role

Terminay Server SHALL own the canonical workspace model and every privileged
service acting on its own host. Desktop and browser clients SHALL render that
model, submit validated commands, and keep only device-local presentation and
connection state. A client MAY observe several servers at once; each server SHALL
be canonical for its own model alone, and no server SHALL hold, route, or
reconcile another server's workspace. The model SHALL preserve the current
project, panel, and immutable terminal-session boundaries while allowing multiple
clients to observe one server, and process lifetime MUST NOT be tied to any
renderer.

#### Scenario: Multiple clients observe one server

- **WHEN** two clients connect to the same server
- **THEN** both observe the same canonical project, panel, and terminal-session
  identities

#### Scenario: Renderer lifetime is independent

- **WHEN** every renderer disconnects
- **THEN** the server's workspace state and terminal processes continue

#### Scenario: One client observes several servers

- **WHEN** a client holds connections to several servers
- **THEN** each server publishes and validates only its own workspace model, and
  no server is asked for another server's projects, panels, or sessions

### Requirement: File and folder panel scope

File and folder panels SHALL reference canonical paths within their owning
project scope. Their view mode and navigation state SHALL be durable workspace
state.

#### Scenario: Folder panel view mode persists

- **WHEN** a folder panel's view mode or navigation state changes and the client
  reconnects
- **THEN** the server restores that view mode and navigation state

### Requirement: Workspace views are not window ids

Workspace views MUST NOT use an Electron `BrowserWindow` id as product identity.
Electron MAY map a view to a native window and web clients MAY render the same
view through a view switcher. A window SHALL attach one workspace view on each
attached server, and each of those views SHALL stay owned by its own server.
Closing a client window and deleting a logical workspace view SHALL be separate
actions.

#### Scenario: Closing a native window

- **WHEN** the user closes the native window presenting a workspace view
- **THEN** the logical workspace view is not deleted

#### Scenario: One attached view per server

- **WHEN** a window attaches two servers
- **THEN** it holds one workspace view on each, and neither server is aware of the
  other's view

### Requirement: Server-persisted state inventory

The server SHALL persist and publish ordered workspace views and their project
membership; projects, roots, start state, names, colours, icons, default
shell-profile references, and sidebar layout configuration; the server's recent
project folders; each project’s ordered folders, their names, kinds, worktree links,
and pending capture offers; logical panel layout, splits, order, notes, and
appearance for each folder;
terminal identity, lifecycle, metadata, bounded output position, activity, and
recording state; file and folder navigation and modes where they are part of the
shared workspace; settings affecting shells, project services, terminal
behaviour, recording, remote exposure, agents, AI providers, macros, and server
automation; macros, workflow templates, and server-held secrets; authoritative agent and activity
state and acknowledgement; the app window records and workflows of terminal
sessions that are running; paired devices, public device keys, exposure state,
and audit records; and schema and revision metadata needed for safe migration
and resync.

#### Scenario: Fresh client rebuilds the workspace

- **WHEN** a project with terminal, file, and folder panels is reopened from a
  fresh client
- **THEN** it reconnects using only server state

#### Scenario: App windows of a running terminal are kept

- **WHEN** the server restarts while a terminal session that owns app windows
  keeps running
- **THEN** the server publishes that session's windows again from what it
  persisted

#### Scenario: Agent and activity state is authoritative on the server

- **WHEN** a client queries agent or activity state
- **THEN** the server's authoritative state and acknowledgement are returned

#### Scenario: A project awaiting a start choice survives a fresh client

- **WHEN** a project awaits a start choice and a fresh client connects
- **THEN** that client shows the project's start chooser and the server's recent project folders

#### Scenario: A running terminal's workflow is kept

- **WHEN** the server restarts while a terminal session that has a workflow keeps running
- **THEN** the server publishes that session's workflow again from what it persisted

### Requirement: Excluded from the persistence contract

The persistence contract MUST NOT include unbounded terminal scrollback, live
PTY serialization, transient search text, open modal state, hover state,
in-progress drag geometry, which project tab, folder, or terminal panel is active in a
connected presentation, or any value taken from terminal output, including a
title a program sets.

#### Scenario: Active tab is not durable server state

- **WHEN** a client changes its active project tab or active terminal
- **THEN** no durable workspace state records that choice

#### Scenario: Program-set title is not durable server state

- **WHEN** a program sets its terminal's title
- **THEN** no durable workspace state records that title

### Requirement: Client-owned device-local state

Desktop and browser hosts SHALL keep only state inherently local to that device:
remembered server labels and non-secret connection metadata; encrypted device
keys and reconnect credentials; native window geometry and the mapping from
local windows to server and view ids; the window's composition, being its primary
connection, its set of attached connections, the workspace view attached on each
of them, and the order of the project tabs drawn from them; which project tab,
which folder, and which terminal or panel is active in each connected
presentation; the Home tabs open on the device and their arrangement; sidebar
visibility and Folders tree visibility for each server and project pair; the
Folders tree, sidebar, and Home sidebar widths, and the width of Home's
Pull Requests and Issues detail preview; transient dialogs, menus, selection, drag previews, and optimistic UI
state; hardware and host capabilities such as microphone permission; and
explicitly device-specific accessibility or input overrides. The composition and
the Home tab arrangement MUST NOT be sent to any server. Client-local state
MUST NOT be required to recover project membership, folder membership, panel
identity, or a live terminal after reconnect.

#### Scenario: Active selections differ per client

- **WHEN** two clients of the same server show different active projects,
  folders, and terminals
- **THEN** both still share the same ordered project, folder, and panel lists

#### Scenario: Recovery without client state

- **WHEN** a client reconnects with no local workspace state
- **THEN** project membership, folder membership, panel identity, and live
  terminals are recovered from the server

#### Scenario: Composition is device-local

- **WHEN** a window attaches a server, reorders its tabs, and another device
  connects to the same servers
- **THEN** the composition is stored only on the first device, no server records
  it, and the second device keeps its own composition

#### Scenario: Home tabs are device-local

- **WHEN** a device opens, arranges, and closes Home tabs
- **THEN** no server records the change and no other device's Home tabs change

#### Scenario: Detail preview width is device-local

- **WHEN** a user resizes the Home Pull Requests detail preview on one device
- **THEN** no server records the width and another device's preview keeps its
  own width

### Requirement: Desktop persistence allowlist

Desktop persistence SHALL be allowlisted to non-secret connection profiles,
OS-protected device credentials, native window geometry, each window's
composition, application update state, operating-system permission decisions, and
explicitly device-specific preferences. It MUST NOT persist workspace snapshots,
application-protocol DTOs, project roots, panel state, terminal state, server
settings, or server capability projections as a second authority. A cached
projection used while connected SHALL be disposable and SHALL always be
resynchronized from the server that owns it.

#### Scenario: No second authority on disk

- **WHEN** Desktop shuts down and restarts
- **THEN** no workspace snapshot, protocol DTO, project root, panel, terminal,
  server setting, or capability projection is read back as authority

#### Scenario: Cached projection is resynchronized

- **WHEN** Desktop reconnects to a server
- **THEN** any cached projection is discarded in favour of the server's state

#### Scenario: Composition survives restart

- **WHEN** Desktop restarts a window that had attached servers and a chosen tab
  order
- **THEN** the primary connection, the attached set, the attached view on each,
  and the tab order are restored from local persistence, while every project,
  panel, and terminal is resynchronized from its owning server

### Requirement: Browser connection-host persistence

Browser connection-host persistence SHALL follow the same ownership rule. Manager
storage SHALL contain only sanitized profiles, how the list shows each of them,
and each session's composition.
Origin-bound credentials, verified bundle caches, and ephemeral renderer state
SHALL remain partitioned by the exact server session origin.

#### Scenario: Manager storage contents

- **WHEN** the browser manager stores a remembered server
- **THEN** only a sanitized profile and its place, colour, icon and live status
  choice are stored, and credentials and bundle caches
  stay partitioned by that server's session origin

#### Scenario: Composition is not a workspace snapshot

- **WHEN** the browser manager stores a session's composition
- **THEN** it stores only the primary and attached connection identities, the
  attached view on each, and the tab order, and no workspace snapshot, project
  root, panel, or terminal state

### Requirement: Snapshot, revision, and named commands

The server SHALL publish a complete initial snapshot with a monotonically
increasing workspace revision. Durable mutations SHALL be named commands such as
create, move, rename, and close rather than replacement uploads of an opaque
Dockview JSON document. A command SHALL declare the object ids and expected
revision it depends on. The server SHALL validate authorization and invariants,
commit once, assign the next revision, and publish one ordered result event.
That event SHALL carry the commit's change record, so that a client holding the
preceding revision advances without requesting anything.

#### Scenario: Committed command yields one ordered result

- **WHEN** a client commits a workspace command
- **THEN** the server validates it, commits once, assigns the next revision, and
  publishes one ordered result event to every connected client

#### Scenario: Layout is not uploaded wholesale

- **WHEN** a client changes panel layout
- **THEN** it submits named commands rather than an opaque layout document

#### Scenario: Result event is enough to advance

- **WHEN** a client holding revision N receives the result event of the commit
  that produced revision N+1
- **THEN** it presents revision N+1 without sending a workspace query

### Requirement: Idempotency, rebase, and conflicts

A duplicated command id SHALL return its recorded outcome rather than applying
twice. A stale non-conflicting command MAY be rebased only where semantics are
explicit; otherwise the server SHALL return a conflict with the current
revision. Clients that miss events SHALL request a delta from a known revision
or a fresh snapshot.

#### Scenario: Duplicate command id

- **WHEN** a client resends a command with an already-processed command id
- **THEN** the recorded outcome is returned and the mutation is not applied again

#### Scenario: Stale conflicting command

- **WHEN** a command's expected revision is stale and its semantics do not permit
  rebase
- **THEN** the server returns a conflict carrying the current revision

#### Scenario: Two clients recover from a conflict

- **WHEN** two connected clients both submit commands and one conflicts
- **THEN** each receives one ordered result per committed command and the
  conflicting client recovers cleanly

### Requirement: Workspace delta envelope

A workspace delta SHALL have one versioned wire shape containing the ordered
change records since the requested revision, each scoped to what the requesting
connection may see, and the revision they lead to. When the server no longer
holds the records since the requested revision, it SHALL answer with a complete
project-scoped snapshot instead. Clients SHALL validate the envelope and every
record in it, advance atomically to the resulting revision, and MUST NOT parse
the envelope itself as a complete workspace snapshot.

#### Scenario: Delta applied atomically

- **WHEN** a client receives a valid delta
- **THEN** it advances atomically to the revision the delta leads to

#### Scenario: Malformed delta

- **WHEN** a malformed, stale, or incompatible delta arrives
- **THEN** the client projection is not partially mutated

#### Scenario: Delta carries only what changed

- **WHEN** a client requests a delta across a revision in which one panel was
  renamed
- **THEN** the delta carries that panel and no other project, folder, panel,
  view, or session

#### Scenario: History no longer reaches the requested revision

- **WHEN** a client requests a delta from a revision older than the server's
  retained change records
- **THEN** it receives a complete project-scoped snapshot

### Requirement: Validation failure and bounded recovery

Snapshot and delta validation failures SHALL leave the last confirmed projection
marked stale and SHALL trigger a bounded full-snapshot recovery. They SHALL be
surfaced as connection or reconciliation failures rather than discarded while the
UI continues to present stale state as current.

#### Scenario: Snapshot fails validation

- **WHEN** a snapshot or delta fails validation
- **THEN** the client marks its projection stale, reports the reconciliation
  failure, and recovers from a complete authorized snapshot

### Requirement: Optimistic UI limits

Optimistic UI SHALL be allowed only when rollback is deterministic. Destructive
filesystem, Git, secret, recording, and terminal-lifecycle actions SHALL wait for
server confirmation.

#### Scenario: Destructive action awaits confirmation

- **WHEN** a destructive filesystem, Git, secret, recording, or terminal
  lifecycle action is invoked
- **THEN** the UI waits for the server result before presenting it as complete

### Requirement: Presentation reconciliation follows the newest projection

A client SHALL reconcile its presentation only against the newest workspace
projection it has confirmed. A reconciliation pass that is deferred, retried, or
superseded SHALL read the current projection when it runs rather than replaying
the projection it was scheduled with, and a newer projection SHALL cancel every
pass still pending from an older one.

A reconciliation pass SHALL NOT remove a panel that the newest confirmed
projection still contains. Because canonical panel removal closes the terminal
session behind it, a pass that has fallen behind the confirmed projection can
neither remove a presented panel nor end a live terminal session.

#### Scenario: Retried reconciliation reads the current projection

- **WHEN** a reconciliation pass is retried after the client has confirmed a newer
  projection
- **THEN** it reconciles against the newer projection, and no panel that
  projection contains is removed

#### Scenario: Terminals created while another window presents a project

- **WHEN** the user creates terminals in one window while another window presents
  a project of the same workspace
- **THEN** every created terminal keeps its tab and its live session

#### Scenario: Sessions this window does not present

- **WHEN** the workspace projection holds terminal sessions that this window does
  not present
- **THEN** they leave the panels this window does present untouched

### Requirement: Command-first terminal panel close

Closing a canonical terminal panel SHALL be command-first: the renderer SHALL
wait for the server close result and a reconciled snapshot before completing the
UI action. Dockview removal SHALL be a projection of that confirmed state and
MUST NOT launch a second close command from a stale revision. Busy PTY teardown
and snapshot convergence SHALL share a bounded 10-second lifecycle budget.

#### Scenario: Closing a busy terminal panel

- **WHEN** the user closes a terminal panel whose PTY is busy
- **THEN** the renderer waits for the server close result and reconciled snapshot
  within the shared 10-second budget before removing the panel

#### Scenario: No duplicate close command

- **WHEN** the projection removes a closed terminal panel
- **THEN** no second close command is issued from a stale revision

### Requirement: Consistency scope

The workspace consistency contract SHALL be multi-client consistency within one
server, not collaborative document editing and not consistency across servers.
Each server SHALL order its own revisions independently, and a client MUST NOT
sequence, compare, or reconcile one server's revisions against another's. File
editing SHALL continue to use the file-viewer conflict contract.

#### Scenario: Concurrent file edits

- **WHEN** two clients edit the same file
- **THEN** the file-viewer conflict contract governs the outcome rather than the
  workspace command protocol

#### Scenario: Revisions are per server

- **WHEN** a client holds projections of two attached servers
- **THEN** it tracks a separate revision per server and never compares or orders
  them against each other

### Requirement: Logical layout without host handles

The canonical layout SHALL describe panel relationships, split direction and
weight, order, and active identities without embedding screen pixels or Electron
window handles. A client MAY keep temporary local split measurements while
dragging, then SHALL commit normalized weights.

#### Scenario: Dragging a splitter

- **WHEN** the user drags a splitter
- **THEN** the client tracks local measurements during the drag and commits
  normalized weights

### Requirement: Responsive rendering of one model

Wide desktop clients SHALL render the full Dockview workspace. Narrow clients
SHALL adapt the same project and panel model into selectors, stacked or tabbed
surfaces, drawers, and touch controls without creating a second workspace model.

#### Scenario: Narrow client

- **WHEN** a client is too narrow for the full workspace
- **THEN** it presents the same project and panel model through selectors,
  stacked surfaces, drawers, and touch controls

### Requirement: Popout and view adoption

Native popout and adoption SHALL become movement between server-owned workspace
views. Popping out an active terminal SHALL move its owning project into a new
logical view and present that view as a native window. A renderer MUST NOT create
an independent terminal-only browser window or transfer PTY ownership between
renderers. Web clients SHALL be able to manage logical views without requiring
browser popup windows.

#### Scenario: Popping out a terminal

- **WHEN** the user pops out an active terminal
- **THEN** its owning project moves into a new logical workspace view presented
  as a native window, and PTY ownership does not transfer between renderers

#### Scenario: Moving a project between views

- **WHEN** a project moves between logical views
- **THEN** panel and session ids and service scope are preserved

### Requirement: Native project-host window binding

A native project-host window SHALL bind to one primary connection and to one
exact server-owned workspace view on that connection and on each attached
connection. It SHALL derive its project tabs only from the ordered project ids of
those bound views. The host MAY reattach terminal presentation streams between
renderers but MUST NOT synthesize a replacement project id or treat a cross-view
move as a project close.

#### Scenario: Cross-view move

- **WHEN** a project is moved out of a view presented by a native window
- **THEN** the host treats it as a move, not a project close, and synthesizes no
  replacement project id

#### Scenario: Tabs come only from bound views

- **WHEN** a window is bound to a primary connection and one attached connection
- **THEN** its project tabs are exactly the projects of the bound view on each of
  those two servers

### Requirement: Privileged services owned by the server

PTY creation, input, resize, working-directory inspection, output replay, and
termination; terminal signal parsing and fallback activity reduction; filesystem
listing, search, read, write, watch, and file-conflict detection; Git status,
diff, worktree lifecycle, Quick Push, and provider CLI execution; recording
capture, persistence, listing, replay reads, and deletion; process-bound
agent-journal discovery, versioned provider normalization, status, and lifecycle;
MCP and control socket, per-session capability tokens, and project-scoped tools;
settings, macros, AI metadata generation, and secret-backed automation; and
remote pairing, WebRTC availability, device authentication, revocation, and audit
SHALL be authorized and lifecycle-owned by Terminay Server and reached only
through the application protocol. They SHALL execute against the server's own
host.

#### Scenario: Feature parity locally and remotely

- **WHEN** files, Git, recordings, agents, MCP, macros, or settings are used
- **THEN** they work through the same server boundary for local and remote
  clients

#### Scenario: Adapter resolution

- **WHEN** a privileged operation runs for a project
- **THEN** it executes against the host of the server that owns that project

### Requirement: Client-host native-only operations

Client hosts SHALL retain native-only operations: BrowserWindow lifecycle,
application updates, operating-system clipboard and dialogs, external-link
confirmation, and local credential storage.

#### Scenario: Host performs a native operation

- **WHEN** the user triggers an application update or an OS dialog
- **THEN** the client host performs it without becoming an authority over
  workspace state

### Requirement: Window mapping is presentation metadata

The host MAY map a local native window or browser tab to a server-owned logical
view, but that mapping SHALL be presentation metadata only. Opening, focusing,
or closing a native window MUST NOT create, mutate, transfer, or delete server
workspace state unless the user separately invokes the corresponding typed
workspace command.

#### Scenario: Closing or reloading the owning window

- **WHEN** the owning Electron window is closed or reloaded
- **THEN** its PTYs are not killed and no workspace state is mutated

### Requirement: Dictation split of responsibility

Dictation SHALL split responsibility: the client captures microphone audio after
local permission, while server policy, provider credentials, transcription, and
insertion into the intended terminal remain server-authorized operations.

#### Scenario: Dictating into a terminal

- **WHEN** the user dictates after granting local microphone permission
- **THEN** the client captures audio and the server applies policy, resolves
  provider credentials, transcribes, and inserts into the intended terminal

### Requirement: Identity-based authority for requests

Every panel and terminal SHALL belong to an exact server, project, and view
identity. Every request SHALL name the connection whose server owns the object it
addresses, and SHALL be sent only over that connection. Requests SHALL carry ids;
titles, labels, and client-selected roots MUST NOT be authority. Project-scoped
requests SHALL be resolved from the canonical project; a supplied hostname, IP, or
URL MUST NOT be authority. A client MUST NOT send an id issued by one server to
another server, and a connected device MUST NOT refer to a session or object from
another server using a copied id.

#### Scenario: Client supplies a hostname

- **WHEN** a client includes a hostname, IP, or URL in a project-scoped request
- **THEN** the operation is resolved from the canonical project and the supplied
  value is ignored as authority

#### Scenario: Copied id from another server

- **WHEN** a device sends an object or session id belonging to another server
- **THEN** the request is rejected

#### Scenario: Title change cannot widen scope

- **WHEN** a remote client changes titles, paths, or local state
- **THEN** it obtains no plaintext secrets and no wider project or session scope

#### Scenario: Request is routed by its object's server

- **WHEN** the user acts on a project, panel, or terminal while several servers
  are attached
- **THEN** the request is issued over the connection to the server that owns that
  object, and no other attached server receives it

### Requirement: Settings classification and revisioned broadcast

Settings SHALL be classified as server, connection-host, or temporary client
state rather than stored in one undifferentiated Electron JSON file. Server
settings SHALL be normalized and migrated by the server and broadcast with
revisions.

#### Scenario: Server setting changes

- **WHEN** a server setting is changed
- **THEN** the server normalizes it and broadcasts it with a revision to every
  authorized client

### Requirement: Server secret vault

Server secrets SHALL use a pluggable vault. Embedded mode SHALL use an
OS-backed protector for its server vault wrapping key without exposing plaintext
to a renderer or workspace bundle. Electron safe storage SHALL protect
embedded-vault wrapping keys only when the platform reports an OS-backed
encryption backend; Linux `basic_text` storage SHALL be unavailable for this
purpose.

#### Scenario: Platform reports no OS-backed backend

- **WHEN** the platform reports only Linux `basic_text` storage
- **THEN** Electron safe storage is not used to protect the embedded vault
  wrapping key

#### Scenario: Renderer requests vault plaintext

- **WHEN** a renderer or workspace bundle requests a vault wrapping key
- **THEN** no plaintext is exposed to it

### Requirement: Headless vault envelope and unlock

A headless vault SHALL wrap its data-encryption key in a versioned, bounded
passphrase envelope using the specified scrypt parameters. Unlock input SHALL
come only from an echo-disabled controlling terminal or a one-shot inherited
file descriptor. Command-line arguments, environment variables, ordinary stdin,
and a plaintext key stored beside the ciphertext MUST NOT be unlock mechanisms.

#### Scenario: Unlock attempted through an environment variable

- **WHEN** a passphrase is supplied through a command-line argument, environment
  variable, or ordinary stdin
- **THEN** it is not accepted as an unlock mechanism

#### Scenario: Interactive unlock

- **WHEN** the operator unlocks through an echo-disabled controlling terminal or
  a one-shot inherited file descriptor
- **THEN** the vault unlocks

### Requirement: Headless vault persistence and hygiene

The selected server-core headless adapter SHALL persist the vault envelope
through an injected server storage boundary, whose file implementation uses
mode-0600 replace-by-rename writes. It SHALL authenticate the envelope's
metadata, zeroize passphrase, derived-key, and scoped plaintext buffers, and
SHALL start locked after restart. Its protocol-facing status and references SHALL
contain metadata only. Electron safe storage SHALL remain a separate embedded
protector boundary. The canonical state repository SHALL reject a complete but
stale vault envelope using its expected revision.

#### Scenario: Restart

- **WHEN** a headless server restarts
- **THEN** its vault starts locked and its protocol-facing status exposes
  metadata only

#### Scenario: Stale envelope write

- **WHEN** a complete but stale vault envelope is submitted
- **THEN** the canonical state repository rejects it on its expected revision

### Requirement: Development data root isolation

Source-development Desktop SHALL use a dedicated `Terminay Development`
user-data root, including when a source build is temporarily packaged by
Electron Builder for local development or smoke testing. A development build
MUST NOT migrate or otherwise mutate an installed Desktop release's profile.

#### Scenario: Packaged source build

- **WHEN** a source build is packaged for local development or smoke testing and
  run
- **THEN** it uses the `Terminay Development` user-data root and leaves an
  installed release's profile untouched

### Requirement: Disconnect and restart lifecycle

Client disconnect MUST NOT delete projects, close panels, or kill PTYs. The
lifecycle of each connection SHALL be independent: a connection that drops,
reconnects, or fails authorization SHALL leave every other connection of the same
window connected and operable. Terminal exit SHALL update all referencing panels
and connected clients once. A successful-exit close decision SHALL use the
terminal surface's already-observed setting at the exit boundary and MUST NOT wait
for another settings request after the session has ended. Server restart SHALL
reload durable workspace state and SHALL mark formerly live PTYs interrupted
unless the process can be safely reattached.

#### Scenario: Client disconnects

- **WHEN** a client disconnects
- **THEN** its projects, panels, and PTYs are unaffected

#### Scenario: Terminal exits successfully

- **WHEN** a terminal exits successfully
- **THEN** all referencing panels and connected clients update once, using the
  already-observed close setting at the exit boundary

#### Scenario: Server restart with unreattachable PTYs

- **WHEN** the server restarts and a formerly live PTY cannot be safely
  reattached
- **THEN** durable workspace state reloads and that session is marked interrupted

#### Scenario: One connection of several drops

- **WHEN** one attached connection of a window drops or restarts
- **THEN** the window's other connections stay connected and operable, and their
  projects, panels, and terminals are untouched

### Requirement: Recoverable path errors and migration safety

A missing project root or recording path SHALL remain represented with a
recoverable error, and the server MUST NOT silently retarget it to another path.
A deleted persisted Local project root MUST NOT turn Desktop startup into a
persistence failure: the project remains available for its explicit repair flow,
while its file and Git bindings and replacement terminal are withheld until its
root is valid again. State migrations SHALL create a recoverable backup or
equivalent rollback point and SHALL be idempotent.

#### Scenario: Deleted Local project root at startup

- **WHEN** Desktop starts with a persisted Local project whose root was deleted
- **THEN** startup succeeds, the project is represented with a recoverable error
  awaiting repair, and its file/Git bindings and replacement terminal are
  withheld

#### Scenario: Repeated migration

- **WHEN** a state migration is retried
- **THEN** it produces the same result and a recoverable backup or rollback point
  exists

### Requirement: First-run initialization

A new server data root SHALL be initialized through the canonical repository,
not by a renderer or host adapter. Initialization SHALL atomically commit one
workspace view, one project rooted at the server-authorized home, one terminal
panel, and its terminal session before reporting the workspace ready.
Initialization SHALL be idempotent: a client reload, additional native window, or
reconnect MUST NOT create another default project or terminal.

The server SHALL seed that first terminal on the same startup path that restores
a non-empty repository, so a host cannot make first-run and restart behave
differently by seeding on only one of them.

#### Scenario: New data root

- **WHEN** a new server data root is initialized
- **THEN** exactly one workspace view, project, terminal panel, and terminal
  session are committed before any client renders the workspace as ready

#### Scenario: Reload after initialization

- **WHEN** a client reloads, opens another native window, or reconnects
- **THEN** no additional default project or terminal is created

### Requirement: Restoring a non-empty repository

A non-empty repository SHALL restore its projects and non-terminal panels. A
terminal panel whose session was not retained by its holder describes a process
that ended with the server process that created it, so a restart MUST NOT
restore those terminal tabs: the server SHALL remove their stale panels and
sessions and SHALL create one fresh terminal in each restored project with a
valid root and no running terminal before the workspace is shown. A session
retained by its holder SHALL be adopted with its panel instead. Previous tab
counts MUST NOT be restored. A project whose persisted root is missing on the server SHALL instead
stay represented with its recoverable error until repaired.

Before the workspace is shown, the server SHALL bind every restored project with a
valid root to that root in the current server process, exactly as creating the
project would. A restored project's file, Explorer, content, Documentation, and Git
operations SHALL therefore be authorized after a restart just as they were before
it. A restored project whose root cannot be resolved SHALL NOT prevent the
server from starting and SHALL hold no file or Git authority, including any the
server bound for it earlier in the same start, until its root is repaired. A
restored project awaiting its start choice has no root and SHALL be left
unbound.

This restore SHALL be performed by the server for every host. A connection host
SHALL NOT decide what a restored workspace contains, so Desktop and a browser
reaching a standalone server SHALL observe the same restored workspace for the
same repository.

#### Scenario: Server restart

- **WHEN** a server restarts with restored projects
- **THEN** stale terminal panels and sessions are removed and one fresh terminal
  is created in each restored project with a valid root before the workspace is
  shown

#### Scenario: Retained sessions survive a restart

- **WHEN** a server restarts and a project's session was retained by its holder
- **THEN** that session is adopted with its panel, and the project receives no
  additional replacement terminal

#### Scenario: Local Desktop restart

- **WHEN** Desktop restarts with restored Local projects
- **THEN** stale terminal panels and sessions are removed and one fresh terminal
  is created in each restored project with a valid root before the workspace is
  shown

#### Scenario: A restored project's files are reachable after a restart

- **WHEN** a standalone server or Desktop restarts with a restored project whose
  root is valid, and a client lists that project's folder in Explorer
- **THEN** the listing succeeds, and the server does not refuse it as outside the
  authorized project
- **AND** reading a file in that project and querying its Git status also succeed

#### Scenario: The host does not change the outcome

- **WHEN** the same repository is restored under an embedded Desktop server and
  under a standalone server reached from a browser
- **THEN** both restore the same projects, remove the same stale terminal panels,
  seed replacement terminals the same way, and authorize the same restored
  projects' file and Git operations

#### Scenario: Restored project with a missing root

- **WHEN** a restored project's persisted root is missing on the server
- **THEN** the server still starts, and the project stays represented with its
  recoverable error and receives no replacement terminal until repaired
- **AND** file operations for that project are refused until its root is
  repaired, while its sibling projects stay reachable

#### Scenario: Repairing a restored project's missing root

- **WHEN** a restored project's root was missing at start and its root is then
  updated to an existing directory
- **THEN** that project's file operations succeed

#### Scenario: A restored project awaiting its start choice

- **WHEN** a server restarts with a restored project awaiting its start choice
- **THEN** the server starts and the project still awaits its start choice

### Requirement: Authoritative recovery from bad snapshots

A renderer MUST NOT repair an empty or malformed server snapshot by inventing
project, panel, or session identity. Repository initialization or recovery SHALL
either succeed authoritatively or the client SHALL present a bounded failure. An
unreadable snapshot, an invalid snapshot, and a failed first-run commit SHALL all
use that same host-owned recovery surface.

#### Scenario: Malformed snapshot

- **WHEN** the server snapshot is empty, unreadable, invalid, or first-run commit
  fails
- **THEN** the client presents the same bounded host-owned recovery surface and
  invents no project, panel, or session identity

### Requirement: Workspace state non-goals

There SHALL be no cloud synchronization of workspace state, no workspace that
spans several servers, no server-to-server routing of workspace, terminal, or
filesystem operations, no cross-server project or terminal identity, no
transparent simultaneous editing of one file by several users, no durable
persistence of every ephemeral UI interaction, no dependence on Electron window
ids, browser tab ids, tab titles, or current focus for authorization, and no
Electron-owned mirror of server workspace state or feature-specific compatibility
database.

#### Scenario: Authorization never depends on focus

- **WHEN** an authorization decision is made
- **THEN** it does not depend on an Electron window id, browser tab id, tab
  title, or current focus

#### Scenario: No Electron mirror

- **WHEN** Desktop runs
- **THEN** it maintains no Electron-owned mirror of server workspace state or
  feature-specific compatibility database

#### Scenario: Servers do not talk to each other

- **WHEN** a window presents projects from several servers
- **THEN** no server holds a workspace referencing another server's projects and
  no server forwards an operation to another server

### Requirement: Cross-client convergence for panel changes

When either client of one server creates, closes, or moves a panel, the other
client of that server SHALL reach the same workspace revision and panel and
session identities without polling, reload, or an independently manufactured
renderer panel. Convergence SHALL be scoped to the server that owns the panel and
SHALL NOT change any other server's revision or projection.

#### Scenario: One client moves a panel

- **WHEN** one client creates, closes, or moves a panel
- **THEN** the other client converges to the same revision and panel and session
  identities without polling or reload

#### Scenario: Convergence does not cross servers

- **WHEN** a panel changes on one attached server
- **THEN** only that server's revision and projection advance, and every other
  attached server's projection is unchanged

### Requirement: A terminal panel move and its session re-home commit together

When a `panel.move` of a terminal panel commits, the server SHALL bind the terminal's identity under the target project before it publishes the new workspace revision, so no client observes a revision in which the panel's project and the terminal's project differ. The published change SHALL name the moved session along with the panel and both projects. A `panel.move` that cannot be committed SHALL leave the panel, the session record, and the terminal's identity unchanged. The same rule SHALL hold whether the command arrives from a client or from the host.

#### Scenario: Revision published after a terminal move

- **WHEN** a client receives the workspace revision that moved a terminal panel
- **THEN** the terminal already accepts an attach under the target project and rejects one under the source project

#### Scenario: Move that cannot be committed

- **WHEN** a `panel.move` is rejected by validation, policy, or a revision conflict
- **THEN** the panel, its session record, and the terminal's identity are all unchanged

#### Scenario: Host-issued move

- **WHEN** the host applies a `panel.move` for a terminal panel
- **THEN** the terminal is re-homed exactly as for a client-issued move

### Requirement: A client relocates a terminal whose canonical project changed

A client that presents a terminal panel in a project other than the one the newest confirmed projection places it in SHALL relocate that presentation to the canonical project, and SHALL NOT present the terminal in both. Relocation SHALL NOT close the canonical panel or end its session, and SHALL keep the panel's device-local presentation state. A terminal relocated because another client moved it SHALL NOT take focus or change the active project.

#### Scenario: Another client moves a terminal

- **WHEN** another client of the same server moves a terminal to a different project
- **THEN** this client presents the terminal in that project only, without a reload, and its active project and focused terminal are unchanged

#### Scenario: Relocation keeps the session

- **WHEN** a client relocates a terminal's presentation to its canonical project
- **THEN** no `panel.close` is sent and the terminal session stays live

### Requirement: Server-derived default project names

The `project.create` workspace command SHALL accept an absent or blank name. When
the name is absent or blank the server SHALL derive the project's default name
from the authoritative project set it holds at the moment the command is applied.
Clients SHALL NOT be relied on to derive a unique default, since no client can
see the authoritative set.

#### Scenario: Command omits a name
- **WHEN** a client applies `project.create` without a name
- **THEN** the server assigns the default name and the created project carries it in the resulting snapshot

#### Scenario: Command supplies a name
- **WHEN** a client applies `project.create` with a non-blank name
- **THEN** the project is created with that name unchanged

### Requirement: Canonical workspace objects

A **server** SHALL be one workspace, trust, persistence, and extension authority
with one data root, and SHALL execute every project it owns on its own machine. A
**workspace view** SHALL be a server-owned logical grouping of projects
presentable as an Electron native window or an in-browser view or tab. A
**project** SHALL have a stable id, a server-validated root folder or an explicit no-root state,
name, colour, icon, optional default shell-profile id, sidebar layout, and an
ordered list of folders. A **folder** SHALL have a stable id, project ownership,
a name, a kind, an optional link to one worktree of the project's repository,
ordered panels, and logical layout. A **panel** SHALL have a stable id, type,
project and folder ownership, presentation metadata, and type-specific state.

#### Scenario: A project root is a path on the server

- **WHEN** a project is persisted
- **THEN** its root is stored as a folder on the server's filesystem and no
  credentials or connection configuration are stored in workspace state

#### Scenario: Project fields survive a reconnect

- **WHEN** a fresh client connects
- **THEN** it receives each project's id, root, name, colour, icon, default
  shell-profile reference, sidebar layout, and ordered folders, and each
  folder's id, name, kind, worktree link, ordered panels, and logical layout,
  from the server

#### Scenario: A folder link is a server fact

- **WHEN** a linked folder is persisted
- **THEN** its link identifies a worktree the server itself listed for the
  project's repository, and no client-supplied path is stored as a folder root

### Requirement: Terminal session identity is immutable and server-issued

A terminal session SHALL have an immutable server-issued id and a runtime
lifecycle independent of panel mounts. A terminal panel SHALL reference a
session; moving the panel MUST NOT recreate the session.

#### Scenario: Moving a terminal panel

- **WHEN** a terminal panel is moved
- **THEN** it continues to reference the same session id and no new session is
  created

### Requirement: Server-side path resolution

Filesystem paths SHALL be resolved and validated on the server against the
operation's allowed scope. Symlinks, worktrees, renames, deleted roots, and
platform case rules SHALL be handled at the final canonical-path boundary. MCP
capability tokens SHALL resolve directly to a server terminal and its project;
renderer focus MUST NOT widen scope.

#### Scenario: MCP token scope

- **WHEN** an MCP capability token is used
- **THEN** it resolves to its own server terminal and project regardless of
  renderer focus

#### Scenario: Path outside the allowed scope

- **WHEN** a request resolves to a path outside the operation's allowed scope
- **THEN** the command fails before any mutation

### Requirement: Typed sidebar feature query scope

A valid active project SHALL enable sidebar feature queries with its canonical
server and project identity. An unscoped query SHALL fail with a typed,
actionable state rather than a generic `query failed` projection.

#### Scenario: Unscoped sidebar query

- **WHEN** a sidebar feature query is issued without a valid active project scope
- **THEN** it fails with a typed actionable state, not a generic `query failed`

### Requirement: Reconnecting to a live server

A server that remains alive SHALL retain its live terminal sessions across a
client reconnect.

#### Scenario: Reconnect to a live server

- **WHEN** a client reconnects to a server that remained alive
- **THEN** its live terminal sessions are retained

### Requirement: Ids are namespaced by server

Every id a client holds SHALL be keyed by the pair of a server identity and that
server's id. A project, view, panel, terminal-session, recording, macro, or
setting id SHALL be a name in its own server's namespace, and identical id values
on two attached servers SHALL denote different objects. Routes, deep links, and
persisted client presentation state SHALL carry the server identity alongside the
id.

#### Scenario: Colliding ids on two attached servers

- **WHEN** a window attaches two servers whose workspaces hold a project with the
  same id value
- **THEN** the client presents them as two distinct projects, each addressed by
  its own server identity, and an operation on one is sent only to that server

#### Scenario: Deep link carries the server

- **WHEN** the client resolves a route or deep link to a project, panel, or
  terminal
- **THEN** the route names the owning server identity, and no id is resolved
  against a server that did not issue it

### Requirement: Closing a project releases its server-held resources

When `project.close` is applied, the server SHALL release every resource it
holds for that project: its terminal sessions, its Git binding and watches, its
file observations, its file sessions, its file, documentation, and content
catalogs, its MDX runtime, and its agent directory scope. The release SHALL run
whether or not the project had terminal sessions. A closed project's identifier
SHALL NOT be resolvable by later file, Git, documentation, or agent requests.

A project move between views or windows is not a close and SHALL NOT release
anything.

#### Scenario: Resources after close

- **WHEN** a project is closed
- **THEN** the server holds no binding, watcher, file session, catalog, or
  runtime keyed by that project
- **AND** a later file or Git request naming that project is rejected as
  unavailable

#### Scenario: Close with no terminals

- **WHEN** a project with no terminal sessions is closed
- **THEN** its server-held resources are released

#### Scenario: Move is not close

- **WHEN** a project is moved to another view or window
- **THEN** none of its server-held resources are released

### Requirement: Secret exposure limits

Secret values MUST NOT be included in workspace snapshots, audit events, logs, or
normal settings responses. Macro execution MUST NOT resolve a vault entry and
MUST NOT write a secret value to a PTY.

#### Scenario: Snapshot contents

- **WHEN** a workspace snapshot, audit event, log line, or settings response is
  produced
- **THEN** it contains no secret values

#### Scenario: Macro execution and secrets

- **WHEN** a macro runs
- **THEN** no vault entry is resolved for it and no secret value is written to
  the PTY

### Requirement: Folder changes are named workspace commands

Creating, renaming, reordering, and deleting a folder, moving a panel between
folders, and accepting or declining a capture offer SHALL each be a named
workspace command validated and committed by the server under the same revision,
idempotency, and conflict rules as every other workspace command. A command
SHALL be refused when it names a folder outside its project, would leave a panel
without a folder, would rename or delete General, or would delete a linked
folder whose worktree exists. A reorder SHALL be refused unless it names every
folder of the project exactly once, and SHALL be accepted for any such order,
whichever folder it places first. Folders the server creates or removes to
follow the repository's worktrees, and moves it makes to capture a terminal,
SHALL be committed through the same commands and published as ordinary revisions.

#### Scenario: Deleting General

- **WHEN** a client submits a command that deletes a project's General folder
- **THEN** the server refuses it and the workspace revision is unchanged

#### Scenario: Reordering General

- **WHEN** a client submits a reorder that names every folder of a project once and places General last
- **THEN** the server commits it as one revision and every connected client receives that order

#### Scenario: Reorder that is not the project's folders

- **WHEN** a client submits a reorder that omits a folder of the project, repeats one, or names a folder of another project
- **THEN** the server refuses it and the workspace revision is unchanged

#### Scenario: Server-made folder

- **WHEN** the server creates a linked folder for a newly observed worktree
- **THEN** every connected client receives it as an ordinary workspace revision

#### Scenario: Two devices move the same panel

- **WHEN** two devices submit conflicting folder moves for one panel
- **THEN** one commits, the other is resolved by the ordinary conflict rules, and
  both devices converge on the same folder

### Requirement: Change records

Each committed command SHALL produce one change record: the revision it starts
from, the revision it produces, the command type, and for each of the views,
projects, folders, panels, and terminal sessions collections the objects the
commit created or replaced, by id and in full, and the ids it removed. A record
SHALL name every object whose content differs between the two revisions and no
object whose content is the same. A record delivered to a connection SHALL
contain only objects that connection may read in a snapshot. Where a record
cannot be scoped exactly for a connection, the server SHALL tell that connection
to request a delta and SHALL NOT send it a wider record.

#### Scenario: Rename

- **WHEN** a panel is renamed
- **THEN** the change record carries that panel and nothing else

#### Scenario: Move between projects

- **WHEN** a terminal panel is moved to another project
- **THEN** the change record carries the panel, the folders and projects whose
  membership changed, and the session that was re-homed

#### Scenario: Close

- **WHEN** a panel is closed
- **THEN** the change record names the panel's id as removed

#### Scenario: Project-scoped connection

- **WHEN** a commit changes a panel of a project a project-scoped connection
  may not see
- **THEN** that connection's record carries no object of that project

#### Scenario: Object enters a connection's scope

- **WHEN** a commit moves a panel into the project a project-scoped connection
  may see, from one it may not
- **THEN** that connection either receives the panel in full or is told to
  request a delta

### Requirement: A client applies change records in order

A client SHALL apply a change record only when the record starts from the
revision the client holds. A record that starts from any other revision SHALL
leave the projection unchanged, and the client SHALL request a delta from the
revision it holds. A record for a revision the client has already reached SHALL
be ignored.

#### Scenario: Missed event

- **WHEN** a client holding revision N receives a record that starts from N+1
- **THEN** its projection stays at N and it requests a delta from N

#### Scenario: Duplicate event

- **WHEN** a client holding revision N+1 receives the record that produced N+1
  again
- **THEN** its projection is unchanged and it requests nothing

### Requirement: Unchanged objects keep their identity in a client projection

When a client projection advances, every view, project, folder, panel, and
terminal session whose content is the same in the new revision SHALL be
presented to the client's interface as the same object as before. This SHALL
hold whether the client advanced by a change record, a delta, or a complete
snapshot.

#### Scenario: One panel renamed

- **WHEN** one panel is renamed in a workspace of several projects
- **THEN** every other panel, and every project and folder that does not
  contain it, is the same object in the client projection as before

#### Scenario: Snapshot after reconnect

- **WHEN** a client reconnects and receives a complete snapshot in which one
  project changed
- **THEN** every unchanged project, folder, panel, and session is the same
  object in the client projection as before

### Requirement: Presentation work follows the change

A client SHALL do presentation work for a workspace change only for what the
change record names. A change to one terminal panel SHALL NOT re-render another
terminal's panel or tab, and SHALL NOT cause a project the change does not
concern to re-run its file, Git, documentation, or agent queries or to re-open
their subscriptions. A client SHALL NOT treat the workspace revision advancing
as a reason, on its own, to reload anything.

#### Scenario: Rename beside other terminals

- **WHEN** one terminal is renamed while others are open in the same and in
  other projects
- **THEN** no other terminal's panel or tab is rendered again, and no project
  that does not hold the renamed terminal renders its workspace again

#### Scenario: Change in another project

- **WHEN** a panel changes in one project while another project is on screen
- **THEN** the project on screen sends no file, Git, documentation, or agent
  query because of it

### Requirement: Terminal output does not commit workspace state

Nothing a program writes to its terminal SHALL commit a workspace command,
advance the workspace revision, or write the server's persisted workspace state.
A fact the server takes from terminal output SHALL be published as live state
for that terminal.

#### Scenario: Program animates its title

- **WHEN** a program rewrites its terminal's title once a second for a minute
- **THEN** the workspace revision is the same at the end as at the start and
  the persisted workspace state was not written

### Requirement: A commit copies the state once and is durable before it is published

Committing a workspace command SHALL copy the workspace state at most once.
Reading the committed state, and observing that a commit happened, SHALL NOT
copy it. A commit SHALL be durable in the server's persisted state before its
result event is published. State the server hands to a reader SHALL be
read-only.

#### Scenario: Commit with observers

- **WHEN** a command commits while the server's own observers of workspace
  changes are attached
- **THEN** the workspace state is copied once in total

#### Scenario: Reader cannot change committed state

- **WHEN** code that read the committed state attempts to change it
- **THEN** the committed state is unchanged

#### Scenario: Write fails

- **WHEN** persisting a commit fails
- **THEN** no result event is published and the workspace stays at its previous
  revision

### Requirement: Remembered command outcomes are bounded in size

Remembered command outcomes SHALL be bounded in number and total bytes.
They SHALL NOT each retain a workspace snapshot. The oldest outcome SHALL
be evicted first.

Both bounds SHALL apply independently to macro and settings repository
successes and revision conflicts, including their command IDs. A retry with
a retained outcome SHALL return the original reply without reapplying the
mutation. When replay is unavailable, the repository SHALL evaluate the
command against the current revision.

#### Scenario: Many commands on a large workspace

- **WHEN** more commands commit than the byte bound has room for
- **THEN** the oldest outcomes are dropped and the retained total stays within
  the bound

#### Scenario: Duplicate within the bound

- **WHEN** a client resends a command id whose outcome is still remembered
- **THEN** the recorded outcome is returned and the mutation is not applied
  again

#### Scenario: Repeated macro or settings edits

- **WHEN** direct edits exceed a repository's byte or entry budget
- **THEN** it evicts the oldest successes or conflicts first and returns the
  exact original outcome for a retained retry

#### Scenario: Direct command outcome exceeds the repository budget

- **WHEN** the outcome and ID of a direct command cannot fit in the repository's
  byte budget
- **THEN** the original caller receives the outcome, older retained outcomes
  remain available, and a later retry is evaluated against the current revision

### Requirement: Every running terminal has a place

Every running terminal session SHALL belong to a project and SHALL have a
panel in it. On restart, a shell the session holder still has that is running
and that the workspace does not name SHALL be recovered rather than ended: the
server SHALL give it a panel in a new project named "Recovered terminals" in
the first workspace view and SHALL adopt it there. A held shell that has
already ended, or that the workspace names for another server, SHALL be ended.
On a freshly initialised workspace, the one session about to be created SHALL
NOT be treated as recovered.

#### Scenario: A running shell the workspace lost

- **WHEN** the server restarts and the holder has a running shell the workspace does not name
- **THEN** that shell is running in a "Recovered terminals" project with its retained output, and every client shows its tab

#### Scenario: An ended shell the workspace lost

- **WHEN** the server restarts and the holder has an ended shell the workspace does not name
- **THEN** it is ended and no project is created for it

### Requirement: Server setting updates are applied in turn

The server SHALL apply server setting updates one at a time, in the order the
server accepts them. Each update SHALL start from the state the update before it
committed and SHALL commit its own revision, so no accepted update is lost. An
update that names an expected revision SHALL be checked against the committed
revision when it is applied. An update that fails SHALL NOT prevent the updates
after it from being applied.

#### Scenario: Two updates arrive together

- **WHEN** two server setting updates arrive while the first is still being
  committed
- **THEN** both changes are kept, the first commits revision N+1 and the second
  commits revision N+2

#### Scenario: Two clients race on the same revision

- **WHEN** two clients each send a server setting update that expects revision N
  at the same time
- **THEN** one update commits revision N+1 and the other receives a revision
  conflict naming revision N+1

#### Scenario: An update fails to commit

- **WHEN** a server setting update fails to commit while another update is
  waiting behind it
- **THEN** the waiting update is applied from the last committed state and
  commits the next revision

### Requirement: A retried server setting update is applied once

When a live connection retries the same server setting update with a retained
command ID, the server SHALL apply it once and return the original outcome.
This holds while the original update is still waiting to be applied.

#### Scenario: A command is retried while the original is waiting

- **WHEN** one live connection sends the same server setting update twice with the
  same command ID before the first has been applied
- **THEN** the update is committed once and both requests receive the same
  revision

### Requirement: Server settings are loaded once

The server SHALL read and migrate stored server settings once, however many
requests need them first. It SHALL keep migrated settings only after the
migrated state has been committed.

#### Scenario: Settings are first needed by several requests at once

- **WHEN** several requests need server settings before they have been loaded,
  and the stored settings need migrating
- **THEN** the settings are read, backed up and migrated once, and every request
  sees the same revision

#### Scenario: A migration commit fails

- **WHEN** committing migrated server settings fails
- **THEN** the request that loaded them fails, and the next request reads and
  migrates the stored settings again

### Requirement: Headless vault mutations apply in order

The headless adapter SHALL apply its mutations (unlock, put, replace, remove,
rewrap and rotate) one at a time, in the order they were requested, each
starting from the envelope, keys and entries left by the one before it. A
mutation that fails SHALL NOT prevent the mutations requested after it. The data
key held in memory SHALL always decrypt the envelope held in memory.

#### Scenario: Two secrets saved at the same time

- **WHEN** two services save different secrets while the first save's write is
  still in progress
- **THEN** both saves succeed, and both secrets are listed and readable, before
  and after the vault is reopened

#### Scenario: Save and replace of the same secret

- **WHEN** a secret is saved and then replaced before the save's write completes
- **THEN** the replace is applied after the save, and the secret reads as the
  replaced value

#### Scenario: Secret saved during a key rotation

- **WHEN** a secret is saved while a key rotation's write is still in progress
- **THEN** the save is applied after the rotation, and every secret, including
  the new one, stays readable without a restart

#### Scenario: Secret saved during a rewrap

- **WHEN** a secret is saved while a rewrap to a new unlock secret is in progress
- **THEN** after reopening, the new unlock secret opens the vault and every
  secret, including the new one, is readable

#### Scenario: Failed write does not block later saves

- **WHEN** one save's write fails while another save is waiting behind it
- **THEN** the first save reports the failure, and the second save succeeds and
  persists

### Requirement: Headless vault lock wins over a mutation in progress

Locking the headless vault SHALL take effect at once. A mutation SHALL NOT
unlock a vault that was locked while it ran, and SHALL NOT persist an envelope
built from a key that the lock discarded. An unlock or rewrap interrupted by a
lock SHALL fail as locked.

#### Scenario: Lock during a key rotation

- **WHEN** the vault is locked while a key rotation's write is still in progress
- **THEN** the vault stays locked after the rotation completes, and unlocking
  it with its unlock secret reads every secret

#### Scenario: Lock during a rewrap

- **WHEN** the vault is locked while a rewrap is deriving its new key
- **THEN** the rewrap fails as locked, nothing new is persisted, and the
  previous unlock secret still opens the vault and reads every secret

#### Scenario: Lock during an unlock

- **WHEN** the vault is locked while an unlock is in progress
- **THEN** the unlock fails as locked and the vault stays locked

#### Scenario: Lock with saves waiting

- **WHEN** the vault is locked while a save waits behind another mutation
- **THEN** the waiting save fails as locked and is not persisted

### Requirement: Every settings migration keeps its own backup

Before replacing stored server settings with a migrated version, the server
SHALL durably write the exact stored source to an owner-only backup beside the
settings file, named by the source's schema version and revision. A backup MUST
NOT be overwritten, and an existing one SHALL stand for a migration only when it
holds exactly that migration's source. Standalone servers and Desktop SHALL write
backups the same way.

#### Scenario: A later migration on an install that was migrated before

- **WHEN** the settings were migrated once, leaving a backup, and a later build
  migrates them again from a newer schema
- **THEN** the earlier backup is unchanged and a second backup holds the exact
  source of the later migration

#### Scenario: A migration is retried after it was interrupted

- **WHEN** the backup of a migration was written but its commit did not finish,
  and the migration runs again
- **THEN** the existing backup is kept as that migration's backup and no
  duplicate is written

#### Scenario: A different source with the same schema and revision

- **WHEN** a backup already exists for a schema version and revision, and a
  migration runs from a different source that carries the same schema version
  and revision
- **THEN** the existing backup is unchanged and the new source is written to its
  own backup file

#### Scenario: A source without a schema version or revision

- **WHEN** the stored source has no valid schema version or revision
- **THEN** its backup is named as having none, and a later source that does carry
  them gets a different backup

#### Scenario: The backup cannot be written or checked

- **WHEN** writing the backup fails, or an existing backup cannot be read
- **THEN** the migration fails and the stored settings are not replaced

#### Scenario: Backups are readable only by their owner

- **WHEN** a backup is written on macOS or Linux
- **THEN** its file mode is 0600

#### Scenario: The host does not change the backup

- **WHEN** the same stored source is migrated by a standalone server and by
  Desktop
- **THEN** each writes the same backup file name and content beside its own
  settings file
