# connections-and-client-hosts Specification

## Purpose

Terminay Desktop and browser clients share one server identity, device enrollment, and connection model, so that a user can add, remember, open, switch, inspect, expose, and forget Terminay Server connections from either host while each host shell stays a thin, capability-gated presenter of the selected server's bundled workspace.

## Requirements

### Requirement: Connection vocabulary

A **server connection** SHALL be an authenticated relationship with one stable Terminay Server identity. A **connection profile** SHALL be host-local metadata such as label, session origin, server identity or fingerprint, last-opened time, and status. A **connection window** SHALL be an Electron window or browser view bound to one **primary connection**, whose workspace UI bundle it runs, and zero or more **attached connections**, each optionally bound to one logical workspace view on its server. A window's **composition** SHALL be its attached set, the workspace view chosen per attached server, and its tab order, and SHALL be client-owned device-local presentation state. A **host shell** SHALL own connection bootstrap, protected credentials, verified bundle installation, and native or browser presentation, and SHALL NOT implement workspace features or interpret the application protocol. A **host capability** SHALL be one optional, versioned presentation or OS action supplied by a trusted shell to a bound server-bundled renderer.

#### Scenario: Host shell stays out of the application protocol

- **WHEN** a host shell carries application traffic for a bound renderer
- **THEN** it provides bootstrap, credentials, bundle installation, and presentation only
- **AND** it does not implement workspace features or interpret the application protocol

#### Scenario: Capabilities are negotiated, not assumed

- **WHEN** a server-bundled renderer needs a native action
- **THEN** it uses an individually negotiated, versioned host capability

#### Scenario: One primary and many attached connections

- **WHEN** a window holds three server connections
- **THEN** one of them is the primary whose bundle the window runs and the other two are attached connections

### Requirement: Header server control presentation

The header SHALL display a connections control naming the active tab's server label rather than the transport, followed by a chevron that opens the connection menu. The control SHALL NOT carry an exposure icon or a connection-count pill; exposure state and active connections are shown by the workspace status bar and started or stopped from the connection menu. The control's accessible name and tooltip SHALL name the server, say **exposed** while its remote access runs and, for the Desktop Local server only, **not exposed** while it does not, as the workspace status bar does, and state how many remote connections are active and, while the control shows a warning badge, that warning's title. They SHALL NOT call a server that is not exposed **Offline**. The header SHALL report that server's profile label and status, including Local failure or offline state, and SHALL never show a transport name or the opaque session-id hostname. Browser sessions SHALL use the saved connection title, falling back to the pairing `hostName`.

#### Scenario: Exposure icon reflects state

- **WHEN** the active tab's server is exposed
- **THEN** the header control shows the server label and chevron with no exposure icon, and the workspace status bar dot reflects the exposure state

#### Scenario: Connection pill hidden at zero

- **WHEN** the active tab's server has any number of active remote connections, including zero
- **THEN** the header control shows no count pill, and the workspace status bar carries the connection count

#### Scenario: Accessible name carries the state

- **WHEN** the active tab's server is the connected Local server and it is not exposed
- **THEN** the header control's accessible name names Local and states that it is not exposed, and does not say Offline

#### Scenario: Accessible name names the warning

- **WHEN** the header control shows a warning badge
- **THEN** its accessible name includes the title of the warning the connection menu shows

#### Scenario: Accessible name for another server

- **WHEN** the active tab's server is not the Desktop Local server and its remote access is stopped
- **THEN** the header control's accessible name names the server and calls it neither exposed nor not exposed

#### Scenario: Label never shows the session hostname

- **WHEN** a browser session is connected to a remote server
- **THEN** the header shows the saved connection title, or the pairing `hostName`, and never the opaque session-id hostname

### Requirement: Connection menu contents

The connection menu SHALL list every attached connection with its label and status — connected, offline, reconnecting, unauthenticated, degraded, or incompatible — and SHALL offer **Attach** for a remembered connection that is not attached and **Detach** for one that is. On Desktop it SHALL list every remembered connection as a single line with **Local** first, where **Local** is always the attached primary. On a framed `app.terminay.com` session it SHALL list the framed primary and its attached connections, and SHALL NOT be a switcher for the manager's other saved profiles, because the manager owns the saved-profile list outside the iframe. The menu SHALL contain a manage control on the Connections heading that opens the same **Remote control** surface as File → Remote control; **Expose this server…** for a chosen attached server when the current device is allowed to manage that server's exposure; **Create pairing link** while that server is exposed; live **Active connections** per attached server for every connected browser or Desktop peer, with empty copy using the same inset as other menu rows; retry and forget or revoke actions with distinct language inside Remote control; and **Switch connections** only when the browser session can return to the `app.terminay.com` manager.

#### Scenario: Desktop menu lists remembered profiles

- **WHEN** a Desktop user opens the connection menu
- **THEN** every remembered connection is listed with **Local** first, each showing its attach state and status, and **Switch connections** is absent

#### Scenario: Framed menu shows only the current connection

- **WHEN** a framed `app.terminay.com` workspace opens its connection menu
- **THEN** it shows the framed primary with its attached connections and **Switch connections**, and not the manager's other saved profiles

#### Scenario: Exposure actions are capability-gated

- **WHEN** the current device is not allowed to manage exposure on the chosen attached server
- **THEN** **Expose this server…** is not offered for that server

#### Scenario: Attaching and detaching a server

- **WHEN** the user chooses **Attach** on a remembered connection and later **Detach** on it
- **THEN** that server's tabs join the window's composition and later leave it, and nothing on that server is stopped

### Requirement: Connection diagnostics in the menu

The connection menu SHALL provide diagnostics that distinguish server offline, relay unavailable, WebRTC route failure, missing device identity, revoked device, invalid contract, and failed switch actions. A failed switch action SHALL keep the selector visible and show the host-provided failure reason rather than logging only to the native terminal. The primary exposure control SHALL represent server-owned WebRTC availability; an unavailable route SHALL remain visible for diagnosis, link to its configuration or build requirement, and have its start action disabled. The header control SHALL show a warning badge only while remote access is stopped and has a configuration issue or an error, and the menu SHALL then show the same mark beside a titled warning, **Remote access unavailable**, followed by the reason in words. An error reported while remote access runs SHALL be shown in the menu without a badge. A connection that lacks features SHALL name them in plain words, and SHALL NOT show an internal capability id.

#### Scenario: Failed switch is visible in the UI

- **WHEN** switching to another connection fails
- **THEN** the selector stays visible and shows the host-provided failure reason

#### Scenario: Unavailable route stays diagnosable

- **WHEN** the WebRTC route is unavailable
- **THEN** the control remains visible with a disabled start action and a link to its configuration or build requirement

#### Scenario: Warning badge is explained

- **WHEN** remote access reports that it cannot run in this build and the user opens the connection menu
- **THEN** the menu shows the warning mark with the title **Remote access unavailable** and the reason, and the reason is not printed a second time

#### Scenario: Configuration issue is explained

- **WHEN** remote access reports a configuration issue and the user opens the connection menu
- **THEN** the menu shows the warning titled **Remote access unavailable** with that issue as its reason

#### Scenario: No warning while healthy

- **WHEN** remote access has neither a configuration issue nor an error
- **THEN** the header control shows no warning badge and the menu shows no warning

#### Scenario: Error while exposed

- **WHEN** remote access is running and reports an error
- **THEN** the header control shows no warning badge and the menu shows the error in words

#### Scenario: Missing features in plain words

- **WHEN** the connected server lacks the server desktop feature
- **THEN** the menu says **Server desktop is unavailable** and shows no capability id such as `server-desktop.v1`

#### Scenario: Several missing features

- **WHEN** the connected server lacks three named features, or features the client has no name for
- **THEN** the menu names the first and counts the rest, such as **Server desktop and 2 other features are unavailable**, and an unnamed feature is counted, never shown by its id

### Requirement: Accessible connection menu semantics

The shared browser-safe UI package SHALL project the connection model into an accessible `menuitemradio` list with stable ordering, position and set-size metadata, and keyboard and touch focus behaviour including arrow wrapping, Home and End, Escape, and explicit activation. Host capabilities SHALL gate administrative actions such as exposure, and the menu SHALL never invoke a native operation directly.

#### Scenario: Keyboard navigation is complete

- **WHEN** a keyboard user focuses the connection menu
- **THEN** arrow wrapping, Home, End, Escape, and explicit activation all work over a `menuitemradio` list with position and set-size metadata

#### Scenario: Menu does not call native operations

- **WHEN** an administrative menu action is activated
- **THEN** it goes through a gated host capability rather than a direct native operation

### Requirement: Shared route registry

The shared UI package SHALL expose a route registry for workspace, connections, settings including Extensions, recordings, macros, file, and Git surfaces. Browser hosts SHALL keep every route in-page. Desktop MAY present eligible secondary routes in native auxiliary windows only when its `nativeWindows` capability is declared.

#### Scenario: Browser keeps routes in-page

- **WHEN** a browser host opens a secondary route
- **THEN** it is presented in-page

#### Scenario: Native windows require the capability

- **WHEN** the `nativeWindows` capability is not declared
- **THEN** Desktop does not present secondary routes in native auxiliary windows

### Requirement: File menu grouping

File SHALL group workspace creation separately from management surfaces: **Create a new terminal tab** and **Create a new project** first, then **Remote control**, **Extensions**, **Macros**, **Recordings**, and **Settings**.

#### Scenario: Creation actions precede management surfaces

- **WHEN** the user opens the File menu
- **THEN** terminal and project creation appear first, followed by the management surfaces

### Requirement: Remote Control management surface

**Remote control** SHALL open the shared connections route as a first-class management window in the same presentation family as Settings, Macros, and Recordings, using that family's sidebar-and-content chrome. Title, subtitle, and **Add connection…** SHALL live in the left sidebar with **Exposure** first, then the saved-server list. Title, action, group labels, rows, and empty sidebar copy SHALL share one inset, matching Settings. The main pane SHALL show only the selected sidebar item: Exposure SHALL use the Settings remote-access cards for status header, WebRTC summary, pending approvals, trusted browsers, and live connections, while saved-server details and pairing SHALL appear there when those items are selected. Desktop SHALL open or focus a native auxiliary window; the browser host SHALL present the same route in-page. The window SHALL NOT be an Edit Tab sheet. Remote control SHALL be the single management surface for pairing, approvals, trusted devices, live connections, and server identity reset, while Settings keeps signaling configuration.

#### Scenario: Both entry points open the same surface

- **WHEN** the user chooses File → Remote control or the header connection-menu manage control
- **THEN** the same Remote control management window opens with the Settings-family sidebar-and-content chrome

#### Scenario: Empty saved-server list lands on Exposure

- **WHEN** there are no saved servers
- **THEN** the window lands on Exposure with a quiet sidebar note, and empty-server copy is hidden while Exposure is selected or the pairing form is open

#### Scenario: Settings retains policy configuration

- **WHEN** the user needs signaling configuration
- **THEN** it remains in Settings rather than Remote control

### Requirement: Pair Device dialog

**Create pairing link** from the connection menu and from Remote control SHALL open the same Pair device dialog. Remote control's Exposure header SHALL show that action next to **Stop exposure** while the server is exposed. The dialog SHALL show the one-time pairing link and a copy control, and SHALL NOT show the session-origin hostname. When a device requests enrollment, the dialog SHALL replace the QR with that device's name and match code and **Approve** and **Deny**, and SHALL restore a fresh QR after the decision. The pairing URL field SHALL stack at full width above continue and cancel actions.

#### Scenario: Dialog hides the session hostname

- **WHEN** the Pair device dialog is open
- **THEN** it shows the one-time pairing link and copy control and not the session-origin hostname

#### Scenario: Same dialog from both entry points

- **WHEN** **Create pairing link** is chosen from the connection menu or from Remote control
- **THEN** the same Pair device dialog opens

#### Scenario: Request appears in place of the QR

- **WHEN** a device submits an enrollment request while the dialog shows the QR
- **THEN** the QR is replaced by the device name, match code, and Approve and Deny controls

### Requirement: Connection status is separate from activity

The existing activity and notification indicator SHALL remain separate from connection status. Connection status SHALL NOT be conflated with terminal or agent attention.

#### Scenario: Indicators stay distinct

- **WHEN** a terminal requires attention while the connection is healthy
- **THEN** the activity indicator changes and the connection status does not

### Requirement: Desktop startup and Local binding

Desktop startup SHALL supervise the embedded server and open or focus a window bound to its **Local** profile. The initial native window SHALL be explicitly bound to immutable Local. Local SHALL use the private authenticated Desktop host transport and SHALL NOT require a network listener, internet access, hosted signaling, or WebRTC; remote profiles SHALL require their own selected transport. The embedded server SHALL create one immutable `Local` profile from its stable identity before the first workspace client is opened.

#### Scenario: Desktop opens to Local

- **WHEN** Desktop starts
- **THEN** it supervises the embedded server and opens or focuses a window bound to the immutable **Local** profile

#### Scenario: Local needs no network

- **WHEN** the machine has no internet access
- **THEN** the Local connection still works over the private Desktop host transport

### Requirement: Desktop user-data identity

A Desktop user-data root SHALL have one embedded Local server identity and MAY remember any number of remote profiles. On first use Desktop SHALL create an opaque random identity in that root and retain it across restart, and SHALL never derive authority from the application name, project name, path, window, or process. Two Desktop profiles, development or packaged installations, or test roots SHALL therefore remain separate even when their restored project and terminal ids are identical.

#### Scenario: Identity survives restart

- **WHEN** Desktop restarts
- **THEN** it reuses the opaque random identity stored in its user-data root

#### Scenario: Identical ids do not merge roots

- **WHEN** two Desktop roots hold identical restored project and terminal ids
- **THEN** they remain separate installations

### Requirement: Native window server binding

A native window SHALL be bound to exactly one primary connection and to a set of attached connections, and its title and security scope SHALL make those connections clear. Multiple windows MAY hold the same server and different logical workspace views, and other windows MAY simultaneously hold other attached sets. Selecting a remembered profile from the connection menu SHALL attach it to the current window, focus an existing window for that connection or view when appropriate, or open a new sandboxed window; a window SHALL NEVER silently rebind its primary, and rebinding SHALL be an explicit action rather than a side effect of menu selection or of a connection failure. Native window identity and server logical-view identity SHALL remain separate bindings, so focus or close does not mutate a logical view without a typed server command.

#### Scenario: Four windows across four servers

- **WHEN** four Electron windows hold different primary and attached connections
- **THEN** no server, project, or credential state crosses between them

#### Scenario: Menu selection does not rebind silently

- **WHEN** the user selects another profile from the connection menu
- **THEN** it is attached, or an existing window is focused or a new sandboxed window opens, and the window's primary is unchanged

### Requirement: Native window reload preserves binding

Reloading a native window SHALL preserve its exact primary binding and its attached set. A reload is a load of the window's main frame; a frame loading inside the window's document, such as an app window's view, SHALL NOT be treated as a reload and SHALL leave every channel the document holds open. Desktop SHALL discard every document-scoped byte channel, reconnect each remembered profile in the composition with its OS-protected credential, and transfer a fresh channel per connection to the new document. A reload SHALL never change which connection is primary merely because a renderer transport was destroyed with the previous document.

#### Scenario: Remote window reload stays remote

- **WHEN** a window with attached remote connections is reloaded
- **THEN** each remote profile reconnects with its OS-protected credential and a fresh channel per connection is transferred to the new document

#### Scenario: A frame loading inside a remote window keeps its channel

- **WHEN** an app window's view loads inside a window attached to a remote server
- **THEN** the window keeps its channel and its session stays connected
- **AND** switching away and back, reloading, or relaunching Desktop reconnects to a working session

### Requirement: Attached connections recover after loss

Desktop SHALL answer each accepted attach request with its own channel, delivered to the requesting document. Before opening it, Desktop SHALL stop and close any channel it already holds for that profile in the window, including one still opening, and SHALL use a new connection identity. When a window's main frame commits a new document or its render process is lost, Desktop SHALL close every attached connection the previous document held, and SHALL keep the window able to attach again.

#### Scenario: Retrying a lost attached connection opens a fresh channel

- **WHEN** an attached connection's channel drops and the window attaches that profile again
- **THEN** Desktop opens a new channel under a new connection identity, and a late loss report from the old channel does not mark the new one offline

#### Scenario: Replacing a channel closes the old one first and leaves siblings alone

- **WHEN** the window attaches a profile whose channel was already delivered
- **THEN** the old channel is closed before the new one opens, and other attached connections in the window are unaffected

#### Scenario: Reload releases the previous document's attached connections

- **WHEN** a window with attached connections is reloaded and the new document commits, or its render process is lost
- **THEN** every attached connection of the previous document is closed, an open still in progress for it delivers no channel, and the new document's attach opens a fresh channel once those are closed

#### Scenario: A load inside the document keeps attached connections

- **WHEN** a frame loads inside the window's document, the document navigates within itself, or a main-frame navigation is blocked before it commits
- **THEN** every attached connection stays open

#### Scenario: A newer attach supersedes one still opening

- **WHEN** the same profile is attached again while its channel is still opening
- **THEN** the earlier open is stopped and its request fails, its channel is closed before the new one opens, and the new request gets its own connection identity

### Requirement: Retry after a window-limit refusal tries again

When a server refuses a Desktop window's reconnect because the device already has as many windows connected as it allows, **Retry connection** in that window and a reload of that window's document SHALL each make one fresh connection attempt. Requests the workspace makes on its own SHALL NOT make one: they SHALL be answered with the refusal, including in a reloaded document that has not yet been given a connection.

#### Scenario: Retry after another window closes

- **WHEN** a window shows "Too many windows connected to this server", the user closes another window on that server, and presses Retry
- **THEN** Desktop makes one fresh attempt and the window reconnects

#### Scenario: Retry while the server is still full

- **WHEN** a window shows "Too many windows connected to this server" and the user presses Retry while the server still has no free window
- **THEN** Desktop makes one fresh attempt, the window shows the same refusal again, and Desktop makes no further attempt on its own

#### Scenario: The workspace's own recovery does not retry the refusal

- **WHEN** a window holds a too-many-windows refusal and time passes or the workspace asks to recover on its own
- **THEN** Desktop makes no further connection attempt and answers with the refusal

#### Scenario: Reload after another window closes

- **WHEN** a window holds a too-many-windows refusal, another window on that server closes, and the window is reloaded
- **THEN** Desktop makes one fresh attempt and the reloaded window reconnects

#### Scenario: Reload while the server is still full

- **WHEN** a window holds a too-many-windows refusal and is reloaded while the server still has no free window
- **THEN** Desktop makes one fresh attempt, the reloaded window shows "Too many windows connected to this server" without waiting out the connection deadline, and pressing Retry there after another window closes makes one fresh attempt and reconnects

### Requirement: Connection window loading state and startup phase line

A newly opened Desktop connection window SHALL remain in the normal loading state until its own local or remote server connection is ready. The loading state SHALL centre the Terminay mark in the window above a looping five-dot loading indicator, with five fixed, contrasting colours from the tab hue palette entering in sequence. Desktop packaging and browser metadata SHALL use the same square mark geometry: a pure-black background with even horizontal and vertical padding around the white glyph. The loading state SHALL draw the white glyph alone, with no background tile, at every stage from the native loading document through the server UI's initial document to the renderer, so no dark tile appears against the loading background. Beneath the indicator the loading state SHALL show a single short line: for local embedded-server startup it names the startup phase currently running, and for remote connections it carries that connection's short status message. The line SHALL be a bounded, product-authored string with no path, identifier, host, credential, or error detail, and it SHALL be visually subordinate to the mark and indicator. Native window controls SHALL never overlap the loading state.

#### Scenario: Remote loading shows a status message

- **WHEN** a remote connection window is loading
- **THEN** the mark, five-dot indicator, and a short status message are shown

#### Scenario: Local loading names the current phase

- **WHEN** the Local embedded server is starting
- **THEN** the mark and five-dot indicator are shown with a single short line naming the startup phase currently running
- **AND** that line carries no path, identifier, host, credential, or error detail

#### Scenario: Mark and indicator are unchanged by the line

- **WHEN** the phase line is shown, changes, or is absent
- **THEN** the mark geometry, the five dot colours, and their sequence are unaffected
- **AND** native window controls do not overlap the loading state

### Requirement: Startup paint sequence

At local Desktop startup, a self-contained native loading document SHALL paint the loading state immediately after Electron is ready, before workspace restoration, extension setup, or server initialization begins. The loading document SHALL finish painting and the native window SHALL be shown before that restoration starts. As startup phases advance, Desktop SHALL update the phase line in that document without granting it script execution or network access, and each update SHALL keep the dot animation in phase so the indicator never visibly restarts. Updating the phase line SHALL NOT delay the phase it names, and a failed update SHALL leave the previously painted loading state intact rather than blanking the window. The verified server UI SHALL replace the loading document once its session is ready, and its initial document SHALL paint the same loading state before the renderer bundle evaluates, keeping the dot animation in phase through that handoff so startup never presents an empty window or a visibly restarted loader. The originating window SHALL keep its existing server binding during that handoff.

#### Scenario: No empty window at startup

- **WHEN** Desktop starts and hands off from the native loading document to the server UI
- **THEN** the dot animation stays in phase and no empty window or restarted loader is shown

#### Scenario: Window is shown before restoration

- **WHEN** Electron becomes ready
- **THEN** the loading document paints and the window is shown before workspace restoration begins

#### Scenario: Phase line advances in place

- **WHEN** a startup phase ends and the next begins
- **THEN** the phase line names the new phase and the dot animation stays in phase
- **AND** the loading document still has no script execution or network access

#### Scenario: Phase update fails

- **WHEN** updating the phase line fails
- **THEN** the previously painted loading state remains visible
- **AND** the startup phase it would have named is not delayed

### Requirement: Startup failure recovery

If workspace persistence cannot be read, validated, or first-run committed, Desktop SHALL stop any in-flight loading navigation and replace the loader with a host-owned recovery document rather than leaving Chromium pending or the window unpainted. If the renderer cannot bootstrap, it SHALL replace the loading state with a visible reload action.

The initial workspace SHALL explain entry loads pending after ten seconds and offer keyboard-accessible reload if entry loading fails.

#### Scenario: Unreadable persistence shows recovery

- **WHEN** workspace persistence cannot be read or validated
- **THEN** in-flight loading navigation stops and a host-owned recovery document is shown

#### Scenario: Failed bootstrap offers reload

- **WHEN** the renderer cannot bootstrap
- **THEN** the loading state is replaced with a visible reload action

#### Scenario: The workspace entry fails to load under the bundle policy

- **WHEN** the workspace entry module fails to load with the bundle's script policy active
- **THEN** the initial document replaces the dots with an announced explanation and a keyboard-accessible **Reload** button with visible focus
- **AND** the recovery view is no longer busy and fits the viewport

#### Scenario: Browser entry succeeds on reload

- **WHEN** the issue preventing the entry module from loading clears and the user activates **Reload**
- **THEN** the current workspace document reloads within its existing window or frame and opens the workspace

#### Scenario: Slow browser entry finishes loading

- **WHEN** the entry module request is still pending at ten seconds
- **THEN** the page keeps the loading indicator and explains that it is waiting for the workspace to load
- **AND** the progress message clears when the entry module loads and the workspace opens

#### Scenario: A delayed entry request fails

- **WHEN** the entry module fails after the progress message appears
- **THEN** the document clears that message and shows the same recovery view

#### Scenario: Reload encounters a persistent failure

- **WHEN** the user reloads while the entry module remains unavailable
- **THEN** the workspace displays the recovery view again

### Requirement: Local server lifecycle is a host action

Local server startup, shutdown, crash recovery, and update SHALL be host actions. Remote server shutdown or update SHALL never be implied by closing its window. A Local crash, restart, or stopped state SHALL detach the active client and mark the profile unavailable until an explicit recovery connects again; the host SHALL never present a stale connected workspace. A failed identity check SHALL mark that profile as an explicit identity-mismatch failure and SHALL never switch to Local or another remembered profile implicitly.

#### Scenario: Closing a remote window does not stop that server

- **WHEN** the user closes a window bound to a remote profile
- **THEN** the remote server is not shut down or updated

#### Scenario: Local crash marks the profile unavailable

- **WHEN** the Local server crashes or is stopped
- **THEN** the active client detaches and the profile is marked unavailable until explicit recovery

#### Scenario: Identity mismatch never falls back

- **WHEN** a profile's identity check fails
- **THEN** it is marked an identity-mismatch failure and no implicit switch to Local or another profile occurs

### Requirement: Desktop connection persistence

Desktop SHALL store non-secret profiles locally and credentials through OS-backed secure storage where available. A Desktop connection created from a pairing URL SHALL enrol a protected device key and save only the stable session origin as switchable profile metadata; one-time URLs SHALL never be stored or reused. A profile record SHALL contain only its stable server identity, exact session origin, display metadata, timestamps, and a diagnostic status; pairing fragments, device keys, terminal data, and filesystem paths SHALL NOT be profile fields. Desktop SHALL also persist each window's composition — its attached connection set, the workspace view chosen per attached server, and its tab order — as device-local presentation state alongside window geometry, and SHALL NOT send it to any server.

#### Scenario: Pairing URL is not persisted

- **WHEN** Desktop creates a connection from a pairing URL
- **THEN** only the stable session origin and sanitized metadata are saved, and the one-time URL is not stored

#### Scenario: Credentials use OS-backed storage

- **WHEN** Desktop enrols a device key
- **THEN** it is held through OS-backed secure storage where available and not in the profile record

#### Scenario: Composition is restored on the device

- **WHEN** Desktop restarts a window that had two attached servers in a chosen tab order
- **THEN** the attached set, per-server workspace view, and tab order are restored from device-local presentation state

### Requirement: Desktop keeps application traffic opaque

Desktop SHALL keep application traffic opaque after bootstrap. Its local and remote adapters SHALL provide bounded byte transports to the server-bundled client and SHALL NOT decode, translate, persist, or synthesize feature commands, results, workspace snapshots, or events.

#### Scenario: Adapters do not decode frames

- **WHEN** application frames pass through a Desktop adapter
- **THEN** they are carried as bounded bytes and are neither decoded, translated, persisted, nor synthesized

### Requirement: Distinct connection management actions

Rename SHALL change only remote display metadata. Archive SHALL hide a remote profile without deleting its saved origin. Forget SHALL remove host-local metadata and credentials only after confirmation. Revoke SHALL change server authorization and close affected connections, only after separate confirmation. Forget and revoke SHALL require confirmation explaining their different scopes, and forgetting a profile SHALL NOT claim to revoke server access. Each confirmation SHALL name the server it acts on. None of these actions SHALL rename, archive, forget, or revoke the immutable Local profile.

#### Scenario: Local profile is immutable

- **WHEN** the user attempts to rename, archive, forget, or revoke Local
- **THEN** the action is not available

#### Scenario: Forget and revoke have distinct copy

- **WHEN** the user chooses forget or revoke
- **THEN** confirmation copy explains that forget removes host-local metadata and revoke closes server-side access

#### Scenario: Confirmation names the server

- **WHEN** the user chooses forget for a saved server named popos
- **THEN** the confirmation asks "Forget popos?"

### Requirement: Unrelated profile changes do not disturb the current window

Forgetting or revoking a remote profile that is not bound to the current window SHALL NOT replace, reconnect, or resynchronize that window's Local client. Its projects, terminal attachments, and in-flight protocol operations SHALL continue without interruption.

#### Scenario: Local workspace survives an unrelated forget

- **WHEN** an unrelated remote profile is forgotten or revoked
- **THEN** the active Local workspace stays connected and its terminals remain usable without a retry

### Requirement: Versioned source-bound host bridge

Native actions SHALL be exposed through a versioned, source-bound host bridge. The host SHALL inject a frozen context containing the bridge version, host kind, the exact bound primary server and profile identity, the attached profile identities, and individually negotiated capabilities. A renderer SHALL NOT enable Desktop behaviour with a URL or query parameter, server payload, local setting, or claimed mode. Each request SHALL be checked against its bound window and the connection it names, SHALL reject unknown payload fields and any profile outside the window's composition, and SHALL require a user gesture for actions that can read or change native state.

#### Scenario: No renderer-selected privilege switch

- **WHEN** a renderer supplies a query parameter, server payload, local setting, or claimed mode requesting Desktop privileges
- **THEN** no Desktop behaviour is enabled

#### Scenario: Unknown fields are rejected

- **WHEN** a bridge request carries unknown payload fields
- **THEN** the request is rejected

#### Scenario: Native state changes need a gesture

- **WHEN** a bridge action can read or change native state
- **THEN** it requires a user gesture

#### Scenario: Request naming an unattached profile

- **WHEN** a bridge request names a profile outside the window's composition
- **THEN** the request is rejected

### Requirement: Bounded host bridge surface

The bridge surface SHALL be limited to semantic window and view focus, route presentation and close, menu commands, clipboard write, approved file selection, credential-free HTTP and HTTPS external links, host-issued saved-file tokens for revealing, opening and releasing a file the renderer just saved, update status, notifications, a versioned `connections` capability, a versioned `account` capability, naming one of a closed set of connection milestones, and explicitly declared OS integration. The `connections` capability SHALL list connection profiles with status, open a connection and return an opaque byte endpoint, close a connection, and let the renderer subscribe to connection status, and SHALL expose no credential, signaling state, or raw transport handle. The `account` capability SHALL report whether the user is signed in, a display name, and each server's sync state, and SHALL let the user sign in, cancel, sign out, confirm or decline a changed key, turn sync on or off for a server, and delete synced data. Desktop SHALL offer the `account` capability, synced servers and the account sync setting only to a window on its own verified Local bundle, and SHALL refuse them in its main process to any other. Those actions SHALL require a user gesture, and confirming a changed key SHALL be asked by the host itself. The bridge SHALL never expose `BrowserWindow`, arbitrary paths, raw transport handles, generic IPC, or server application commands. Server-bundled renderers SHALL receive a `TerminayClient` byte endpoint per connection and a capability provider rather than Electron APIs. Its bridge SHALL contain no terminal data, pairing secrets, device keys, arbitrary filesystem paths, or generic Electron IPC.

#### Scenario: Bridge exposes no Electron internals

- **WHEN** a server-bundled renderer inspects its injected context
- **THEN** it finds byte endpoints and a capability provider, and no `BrowserWindow`, raw transport handle, generic IPC, or arbitrary path

#### Scenario: Malicious bundle gains nothing

- **WHEN** a malicious or compromised server bundle exercises the host bridge
- **THEN** it cannot obtain Electron Node access or another session origin's credentials

#### Scenario: Opening a connection through the capability

- **WHEN** the renderer asks the `connections` capability to open a remembered profile
- **THEN** it receives an opaque byte endpoint and no credential, signaling state, or raw transport handle

#### Scenario: Naming a connection milestone

- **WHEN** a renderer names a connection milestone
- **THEN** the host accepts only a value from the closed set, returns nothing, and exposes no diagnostic data

#### Scenario: Account state carries no secret

- **WHEN** a renderer reads the `account` capability
- **THEN** it receives display state only, and no account key, token, subject, record, or invite

#### Scenario: Remote bundle has no account capability

- **WHEN** a window running a remote server's bundle reads its context, asks for an account action, or opens a synced server
- **THEN** it finds no `account` capability, receives no account change or synced entry, and the main process refuses the request, except that `accountPage` lets it ask for the Sync page to be opened in a Local window

#### Scenario: Compromised renderer accepts a changed key

- **WHEN** a renderer asks to accept a changed account key
- **THEN** the host asks the user in its own dialog before anything is encrypted under that key

### Requirement: Canonical auxiliary route presentation

A shared UI SHALL request a route with a presentation disposition; Desktop MAY open or focus a native window while a browser uses an in-page route or browser tab. Settings, recordings, and project or terminal editors SHALL request the canonical auxiliary route controller exclusively and SHALL never probe ambient native-window globals; the presenter SHALL choose an in-page or native disposition from the negotiated host context. Project and terminal tab editors SHALL use the canonical in-page auxiliary dialog, whose shared route body owns the single visible heading and Save or Cancel journey; opening a separate Electron child window SHALL NOT be part of this contract.

#### Scenario: Editors use the canonical controller

- **WHEN** a project or terminal tab editor opens
- **THEN** it requests the canonical auxiliary route controller and does not probe ambient native-window globals

#### Scenario: Disposition comes from host context

- **WHEN** a route is requested with a presentation disposition
- **THEN** the presenter selects in-page or native presentation from the negotiated host context

### Requirement: Web connection host scope

`app.terminay.com` SHALL have no Local server option and SHALL never claim browser filesystem or PTY authority. Its disconnected state SHALL be a connection picker: a saved-profile list with **Add server**, which leads to scanning a pairing QR or pasting a pairing URL, plus rename, open, and forget actions. Opening a profile SHALL frame it as the primary connection in the current PWA view, and an explicit action MAY open a first-party session tab. The manager SHALL also open attached connections on behalf of the framed primary, handing back one opaque byte endpoint per attached server, and an attached server SHALL deliver no bundle. The PWA SHALL contain connection-profile management, the framed session host, the origin-keyed credential vault, summary connections, and attached-transport ownership, SHALL NOT run the workspace, and SHALL show at most one framed session at a time. The manager SHALL answer every attach request it accepts, and when it cannot commit an attach after opening the transport it SHALL close that transport, release its connection record, and answer with an `attach-failed` error.

#### Scenario: Web host offers no Local option

- **WHEN** a browser user opens the connection manager
- **THEN** the same add, manage, and switch journey is available with no Local option

#### Scenario: One framed session at a time

- **WHEN** the user opens another saved profile
- **THEN** it replaces the currently framed session as the primary connection

#### Scenario: Manager opens an attached transport

- **WHEN** the framed primary asks to attach a saved server
- **THEN** the manager opens that server's transport with its vaulted credential and returns an opaque byte endpoint, and that server delivers no bundle

#### Scenario: Manager refuses an attach with an invalid server id

- **WHEN** the framed primary asks to attach a saved server and the manager opens a transport whose server id fails the framed identifier grammar
- **THEN** the manager closes that transport, releases its connection record, and answers the attach request with an `attach-failed` error

#### Scenario: A refused attach raises no unhandled rejection

- **WHEN** the manager cannot commit an attach after opening its transport
- **THEN** the framed workspace receives a typed error and no unhandled rejection is raised in the manager

### Requirement: Web host offline and reachability behaviour

The web host's installable application shell and saved profile list SHALL remain available offline; opening a profile SHALL require the selected session origin to be reachable. The exact session-origin shell SHALL own one replaceable transport generation for its mounted workspace, device authentication, WebRTC and signaling, bundle installation, and connection errors. Live connection, pairing, offline, and revocation states of an open session SHALL be presented by the session origin and SHALL NOT be inferred by the manager. In its list the manager SHALL show whether a server answered its own summary connection, and SHALL label what the server says about itself as reported by the server. The list SHALL be drawn and usable before any server answers, each server SHALL fill in independently, and one that is slow, silent or invalid SHALL affect only its own entry. The manager SHALL start at most 4 summary connections at a time and hold at most 16, those in view first; SHALL call a server offline after 8 seconds without an answer; SHALL wait longer between tries of one that keeps failing, up to 5 minutes; SHALL ask a connected server again every 10 seconds; and SHALL contact none while its page is hidden, while a session is framed, or, for one server, while that server's live status is off. It SHALL contact no server this device has not paired with.

#### Scenario: Offline manager does not claim connectivity

- **WHEN** the installed PWA is opened offline
- **THEN** the manager and saved profile list appear without claiming that an unreachable session origin is connected

#### Scenario: Session origin owns connection state

- **WHEN** a connection changes state
- **THEN** the session origin presents that state rather than the manager inferring it

#### Scenario: One server never answers

- **WHEN** the list shows five servers and one accepts a connection but never replies
- **THEN** the list is usable at once, the other four show their status, and that one becomes offline after 8 seconds

#### Scenario: Server that gives no summaries

- **WHEN** a server authenticates the device and does not know summaries
- **THEN** it is shown online with a note to update it, and the connection is closed

#### Scenario: Summary fails its checks

- **WHEN** a server answers with a summary that is not valid
- **THEN** it is shown online with its status unreadable, and none of the values are shown

#### Scenario: Live status turned off

- **WHEN** the user turns off live status for a server
- **THEN** the manager makes no connection to it until the user opens it or turns it on

#### Scenario: Opening a server

- **WHEN** the user opens a server while summaries are running
- **THEN** every summary connection closes and the session is framed without waiting for them

#### Scenario: Page hidden

- **WHEN** the manager page is hidden
- **THEN** every summary connection closes, and on return the last values are shown as old until fresh ones arrive

#### Scenario: Synced server not paired here

- **WHEN** the list shows a synced server this device has not paired with
- **THEN** no connection is made to it and no status is claimed for it

#### Scenario: Device removed from a server

- **WHEN** a server answers with a removal signed by its pinned host key
- **THEN** the entry says the device was removed and must be paired again, and an unsigned or wrongly signed removal is ignored

#### Scenario: Server is open in another tab

- **WHEN** another tab of the manager has a server's session framed
- **THEN** this tab makes no summary connection to it and says it is open in another tab

### Requirement: Web host storage split

The web host SHALL store bookmark metadata in `localStorage` or an equivalent browser store, and framed-session device credentials in manager-origin IndexedDB. It SHALL store the order of the list and each server's colour, icon and live status choice on the device, apart from the bookmarks. It SHALL hold a summary in memory only. For a signed-in user it SHALL also store there the account subject and display name, a refresh token, a key check value, the keys derived from the account key as non-extractable browser keys, and the id, label, and origin of each server in the account, and SHALL store no account key or invite. The non-extractable browser device key for a framed PWA session SHALL live in that manager vault, while a first-party session document SHALL store its key in IndexedDB and WebCrypto on the exact server session origin. The connection host SHALL NOT read terminal output, project names, paths, PINs, or workspace data other than a server's summary, and MAY clone a vaulted device key only into the session iframe whose origin matches the vault slot.

#### Scenario: Vault clone is origin-matched

- **WHEN** a session iframe requests its device key
- **THEN** the manager clones it only when the iframe origin matches the vault slot

#### Scenario: Host cannot read workspace content

- **WHEN** the connection host mediates a session
- **THEN** it reads no terminal output, project names, paths, PINs, or workspace data other than a server's summary

#### Scenario: Forgetting a server

- **WHEN** the user forgets a server
- **THEN** its place, colour, icon and live status choice are removed with its bookmark and credential

#### Scenario: Deleted on another device

- **WHEN** a synced deletion removes a server from this device
- **THEN** its place, colour, icon and live status choice are removed too

#### Scenario: Preferences cannot be read

- **WHEN** the stored list preferences are malformed
- **THEN** every bookmark is still listed, with default order and looks

#### Scenario: Reload

- **WHEN** the manager page is reloaded
- **THEN** no summary from before the reload is shown

### Requirement: PWA profile store record

The PWA SHALL use a Local-disabled `ConnectionProfileStore` and a versioned `terminay.web.connection-profiles.v1` metadata record. It SHALL restore malformed records defensively and SHALL require explicit confirmation for forget. Opening a profile SHALL frame that exact HTTPS origin in the current PWA view; an explicit new-tab action SHALL be host-controlled and open a first-party session document. Pairing fragments SHALL be handed to the stable session origin without being persisted or copied into the saved profile. A profile SHALL retain only a label, canonical origin, and local created and last-opened timestamps; the default label SHALL come from the pairing URL's non-secret `hostName`, the session id in the origin SHALL remain the stable identifier, and the user MAY rename that local label. Pairing URL paths and fragments SHALL be discarded when the manager derives that profile. Queries, origin userinfo, pairing material, and other credentials SHALL never become bookmark state. Framed-session device credentials SHALL be vault state rather than profile metadata. The PWA manager SHALL persist its bookmark list only at the exact manager origin.

#### Scenario: Malformed record is restored defensively

- **WHEN** the stored `terminay.web.connection-profiles.v1` record is malformed
- **THEN** the manager restores defensively rather than failing open with unsanitized data

#### Scenario: Profile keeps only sanitized fields

- **WHEN** the manager derives a profile from a pairing URL
- **THEN** it retains only label, canonical origin, and created and last-opened timestamps

#### Scenario: Fragment never enters bookmark state

- **WHEN** a pairing fragment is handed to the stable session origin
- **THEN** it is not persisted, copied into the profile, or written to manager storage

### Requirement: Bundle content stays out of the manager origin

The stable session origin of a browser session's primary connection SHALL install that server's bounded workspace bundle after authentication. Bundle bytes, feature frames, pairing fragments, PINs, and a session's connection tickets SHALL never enter the manager origin. Framed-session device credentials SHALL enter only the origin-keyed vault. `app.terminay.com` SHALL be the stable connection manager, and the primary connection's verified bundle SHALL render the workspace at its stable session origin. An attached server SHALL contribute no bundle bytes to any origin.

#### Scenario: Manager origin holds no bundle bytes

- **WHEN** a framed session installs a server bundle
- **THEN** the bytes are handled at the session origin and never enter the manager origin

#### Scenario: Attached server ships no bundle

- **WHEN** a server is attached to a framed session
- **THEN** it supplies a transport only and no bundle bytes are transferred for it

### Requirement: One responsive workspace implementation

The product SHALL have one full responsive workspace UI implementation: each server bundles it; Desktop loads it from its pinned embedded-server artifact and runs it for every connection; a browser session loads it through its primary connection's session origin and the existing verified asset flow; and it works standalone when the session URL is opened directly. Stable session origins SHALL run the server's exact bundled responsive UI.

#### Scenario: Direct session URL renders the workspace

- **WHEN** a session URL is opened directly
- **THEN** the server's bundled responsive UI runs standalone

#### Scenario: Every host loads the same implementation

- **WHEN** Desktop and a browser session each open a workspace
- **THEN** each runs one bundled workspace UI for all of that window's connections

### Requirement: Mobile viewport and keyboard behaviour

On mobile browsers, the workspace SHALL follow the visual viewport and resize the active terminal and surrounding content when the software keyboard appears. The focused terminal SHALL remain visible and interactive without trapping the page, and its previous geometry SHALL return when the keyboard is dismissed. Browser-chrome expansion and collapse SHALL relayout the complete terminal panel in both dimensions, and taking over an existing terminal SHALL NOT retain a stale compact viewport height after more vertical space becomes available.

#### Scenario: Keyboard appearance resizes the terminal

- **WHEN** the software keyboard appears on a mobile browser
- **THEN** the active terminal and surrounding content resize, the focused terminal stays visible and interactive, and the page is not trapped

#### Scenario: Takeover uses current viewport height

- **WHEN** an existing terminal is taken over after more vertical space becomes available
- **THEN** it relayouts to the current height rather than retaining a stale compact height

### Requirement: Remote code containment in Electron

Server-provided code inside Electron SHALL run with sandboxing, context isolation, Node integration disabled, and no ambient privileged preload. A minimal host bridge SHALL validate every native action. The Desktop shell SHALL resolve the bundle manifest and assets only on the window's primary connection's exact session origin. Same-origin bundle navigation SHALL be allowed; arbitrary origins, URL credentials or query state, new windows, downloads, permission prompts, and custom protocol handlers SHALL be denied by default. A privileged host MAY explicitly allow one guarded request through the native policy boundary. An attached connection SHALL deliver bytes over its endpoint only and SHALL NOT contribute script, asset, or navigation to the window.

#### Scenario: Off-origin navigation is denied

- **WHEN** a bundle attempts to navigate to an arbitrary origin
- **THEN** the navigation is denied

#### Scenario: Downloads and permission prompts are denied by default

- **WHEN** a bundle triggers a download, new window, permission prompt, or custom protocol handler
- **THEN** it is denied unless a privileged host explicitly allows that one guarded request

#### Scenario: Attached server contributes no code

- **WHEN** a server is attached to a window
- **THEN** it delivers application bytes over its endpoint and contributes no script, asset, or navigation

### Requirement: Bundle manifest compatibility

The bundle manifest SHALL declare compatible bootstrap, bundle-format, and host-bridge revisions plus required and optional host capabilities. The host SHALL check those bundle-to-host boundaries only. Missing optional capabilities SHALL use browser-equivalent in-page behaviour or a clear unavailable action. Missing required host compatibility SHALL block launch before committing connection state and SHALL identify whether the host or the bundle must be upgraded. A Desktop shell SHALL run a bundle only when its declared bootstrap, bundle format, byte transport, execution runtime, and required bridge contracts validate successfully.

#### Scenario: Incompatible bundle blocks launch

- **WHEN** required host compatibility is missing
- **THEN** launch is blocked before connection state is committed and the message identifies whether the host or the bundle must be upgraded

#### Scenario: Missing optional capability degrades gracefully

- **WHEN** an optional host capability is absent
- **THEN** the route uses browser-equivalent in-page behaviour or shows a clear unavailable action

### Requirement: Renderer context contents

The resulting renderer context SHALL contain only non-secret identity, negotiated versions and capabilities, and one opaque byte-endpoint handle per open connection with the sanitized identity of the server it reaches. Bootstrap credentials, signaling state, transport objects, protected keys, and raw cache paths SHALL remain in Desktop main.

#### Scenario: Renderer holds no secrets

- **WHEN** a renderer inspects its context
- **THEN** it finds non-secret identity, negotiated versions and capabilities, and opaque byte-endpoint handles only

#### Scenario: One endpoint per connection

- **WHEN** a window holds a primary and two attached connections
- **THEN** the renderer context carries three opaque byte-endpoint handles, each with its own sanitized server identity

### Requirement: Pending approval surface

While a device awaits approval, the exposure surface in Remote control, the Pair device dialog, and the standalone CLI SHALL show the requested device name and the five-character match code with **Approve** and **Deny**. Desktop SHALL also raise a native notification naming the device so the administrator notices a request made while the dialog is closed. Approve and Deny SHALL act only on the exact pending request they were rendered for; a request that expired or was replaced SHALL show as such rather than approving a different one.

#### Scenario: Approval from the notification

- **WHEN** the administrator activates the pending-approval notification
- **THEN** Remote control opens on the pending request with its match code and controls

#### Scenario: Stale approval is inert

- **WHEN** the administrator approves a request that has already expired
- **THEN** nothing is enrolled and the surface reports the request expired

### Requirement: Browser connection journeys

Terminay SHALL support two browser entry journeys that begin with a pairing link — opening the hosted link and the `app.terminay.com` PWA add flow — and one for a signed-in user, opening a synced server from the manager list. All SHALL use the same session-origin pairing, credential, server-bundle, and reconnect contracts. Opening the advertised hosted URL SHALL land on the manager, which consumes the fragment in memory, strips query and hash from the visible URL, and asks **Save and connect** with an optional title prefilled from `hostName` or the session id; Cancel SHALL discard the material and Confirm SHALL write the bookmark and frame `https://<session-id>.terminay.com/v1/#<secret>` without storing the fragment. The framed session origin SHALL establish WebRTC, verify and launch that server's bundle as the window's one workspace bundle, create the device key, submit enrollment, display the match code while awaiting host approval, and complete enrollment, storing that key in the manager vault for `event.origin` when framed. First pairing with any server SHALL happen at that server's own session origin, whether it later serves as a primary or an attached connection. A later visit to the saved profile or the stable session origin SHALL reconnect without reuse of the pairing URL. A first-party visit to a session-origin `/v1/` pairing URL SHALL enrol at the session origin with session-origin IndexedDB.

#### Scenario: Both journeys share one prompt

- **WHEN** the user opens a hosted pairing link in a browser or scans or pastes it inside the PWA
- **THEN** the same **Save and connect** prompt appears and enrollment is framed at the session origin

#### Scenario: Returning to the manager restores the profile

- **WHEN** the user returns to the manager after a framed session
- **THEN** the iframe unloads and the saved profile is restored from local browser storage

#### Scenario: Saved connection reconnects from the vault

- **WHEN** the user opens the saved connection later
- **THEN** its stable session origin is framed, receives its device credential from the manager vault, and reconnects without a pairing URL

#### Scenario: Pairing a server that will be attached

- **WHEN** the user pairs a new server intending to attach it to an existing framed session
- **THEN** first pairing runs at that server's own session origin before it can be attached

#### Scenario: Opening a synced server for the first time

- **WHEN** a signed-in user opens a synced server that this browser has never paired with
- **THEN** its session origin is framed, enrols this browser with the synced invite, stores its credential in the manager vault, and connects without a pairing URL or match code

### Requirement: Browser workspace reconnect feedback

The browser workspace SHALL keep the connection heading, progress and busy state aligned. Retry and failure changes SHALL be announced politely. The panel SHALL describe the next action and keep the latest error in a selectable **Technical details** disclosure outside the announcement.

#### Scenario: Initial connection

- **WHEN** the browser first attempts to open the workspace and has no previous error
- **THEN** the panel shows “Connecting to Terminay…” and decorative loading dots, and reports busy

#### Scenario: Automatic retry after a failed attempt

- **WHEN** a browser workspace connection attempt fails and another is scheduled or in progress
- **THEN** the panel shows “Trying to reconnect” and decorative loading dots, reports busy, and offers **Retry now**
- **AND** the separate polite announcement is available during retry and the previous error is available in an initially collapsed **Technical details** disclosure

#### Scenario: Manual retry and diagnostics

- **WHEN** the user selects **Retry now** while an automatic retry is scheduled or after automatic recovery stops
- **THEN** an attempt starts immediately, the panel presents the retry state, and the polite announcement says the retry is running
- **AND** while the connection panel is present, retry transitions preserve focus on its controls and whether **Technical details** is open

#### Scenario: Recovery succeeds

- **WHEN** the browser workspace reconnects successfully
- **THEN** the workspace replaces the connection panel and its previous error

#### Scenario: Automatic recovery stops

- **WHEN** the browser workspace can no longer retry automatically
- **THEN** the panel reports “Connection unavailable”, provides plain-language recovery guidance, and reports idle without loading dots
- **AND** the user can inspect the error and select **Retry now**

#### Scenario: Connection requires an update

- **WHEN** the browser workspace finds an incompatible server
- **THEN** the idle panel identifies what needs updating and tells the user to update it before reconnecting

#### Scenario: Technical details and layout

- **WHEN** the connection panel is shown at any viewport width
- **THEN** text can wrap throughout the available pane, and recovery and disclosure controls are reachable
- **AND** the raw error appears only when **Technical details** is expanded

### Requirement: Manager is not part of the credential path

The manager SHALL NOT participate in approval or match-code display and SHALL never receive a session's connection ticket, terminal data, or workspace data. The only ticket the manager SHALL receive is one issued to its own summary connection, which it SHALL spend there and never store. For a signed-in user the manager SHALL decrypt server invites and hand each one to its own session origin, SHALL accept from a paired session frame a fresh invite to that frame's own server, and SHALL take no other part in enrolment. A missing or revoked device identity SHALL request a newly generated pairing URL, unless no identity is vaulted and a live invite for that server is synced to the signed-in user. The saved manager profile SHALL remain until the user chooses **Forget**.

#### Scenario: Manager never sees the PIN or ticket

- **WHEN** enrollment or reconnect runs in a framed session
- **THEN** the manager receives no match code, approval decision, connection ticket, terminal data, or workspace data

#### Scenario: Revoked identity requests re-pairing

- **WHEN** the device identity is missing or revoked
- **THEN** a newly generated pairing URL is requested and the saved profile is retained

### Requirement: Browser enrollment prompt behaviour

Browser connection and device-enrollment prompts SHALL use the same centered, responsive modal surface and form controls as the rest of the disconnected browser host. Enrollment SHALL require a non-empty device name before enabling its primary action, SHALL then show the five-character match code with the instruction to confirm it on the exposing computer, and SHALL remain fully inset from the viewport at narrow sizes. Starting a fresh pairing flow SHALL NOT show a missing-saved-credential warning; enrollment errors SHALL appear only after an enrollment attempt fails or is denied.

#### Scenario: Primary action gated on valid input

- **WHEN** the device name is empty
- **THEN** the primary enrollment action stays disabled

#### Scenario: Match code shown while awaiting approval

- **WHEN** the enrollment request has been sent
- **THEN** the prompt shows the match code and waits for the host decision

#### Scenario: Fresh pairing shows no credential warning

- **WHEN** the user starts a fresh pairing flow
- **THEN** no missing-saved-credential warning is shown and errors appear only after a failed or denied enrollment attempt

### Requirement: Desktop add-connection parity

Desktop **Add connection** SHALL accept the same pairing URL, including hosted `app.terminay.com` links and direct standalone links whose origin is a server's own HTTPS signaling listener, including loopback origins, even when that URL would otherwise open a browser. It SHALL never pair against the manager origin. Browser and Desktop flows SHALL produce the same server-side device and audit semantics and SHALL use the same transport-authenticated data-channel enrollment. The Desktop connection host SHALL consume the pairing fragment in memory; hosted and direct links MAY carry non-secret `s`, `hostName`, and `pairingExpiresAt` query fields while pairing secrets stay in the fragment. Desktop SHALL show the match code while awaiting host approval. After enrollment succeeds and the device identity is stored, Desktop SHALL immediately persist the sanitized profile containing only the exact session or direct origin and sanitized profile metadata with a default label from `hostName`, even if the first reconnect or workspace load fails. The fragment and complete pairing URL SHALL never be returned by the host profile API or serialized into the connection menu store. Enrollment SHALL run against the reconstructed session origin or the direct origin over the transport-authenticated WebRTC channels; Desktop SHALL NOT send pairing material to a direct origin over HTTPS.

#### Scenario: Desktop enrols against the session origin

- **WHEN** Desktop accepts a hosted pairing URL
- **THEN** enrollment runs against the reconstructed session origin and never against `app.terminay.com`

#### Scenario: Desktop enrols against a direct loopback origin

- **WHEN** Desktop accepts an HTTPS direct pairing URL at `localhost`, `127.0.0.1`, or `::1` with the `/v1/` path
- **THEN** it opens signaling at that literal origin's `/signal`, verifies the signed transport transcript, and completes enrollment on the data channels
- **AND** reconnect classifies the saved origin as direct
- **AND** no pairing token, device key, or ticket is sent over HTTPS

#### Scenario: Desktop enrols against a direct origin

- **WHEN** Desktop accepts a direct standalone pairing URL
- **THEN** it opens signaling at that origin's `/signal`, verifies the signed transport transcript, and completes enrollment on the data channels
- **AND** no pairing token, device key, or ticket is sent over HTTPS

#### Scenario: Fragment is not exposed by the profile API

- **WHEN** the host profile API returns a profile
- **THEN** it contains neither the pairing fragment nor the complete pairing URL

#### Scenario: Profile survives first-load failure

- **WHEN** pairing enrollment succeeds but reconnect or workspace loading fails
- **THEN** the saved server profile and device identity remain available for retry

#### Scenario: Same server-side semantics from either host

- **WHEN** a device is enrolled from a browser or from Desktop
- **THEN** the server-side device and audit semantics are the same

### Requirement: Desktop enrollment is a closed host action

On Desktop, device enrollment SHALL be a closed host action: Electron SHALL perform device enrollment, store the device private key in its credential compartment, verify the selected server bundle, and replace the current document's byte lane only after the authenticated remote transport is ready. The renderer SHALL receive no pairing fragment and no private key.

#### Scenario: Byte lane swaps only when ready

- **WHEN** Desktop enrols a new remote connection
- **THEN** the current document's byte lane is replaced only after the authenticated remote transport is ready

#### Scenario: Renderer never sees the private key

- **WHEN** enrollment completes
- **THEN** the device private key stays in the Electron credential compartment

### Requirement: Exposing a server from a client host

Embedded Local servers SHALL accept only the private Desktop transport and SHALL NOT be advertised by default. **Expose this server…** SHALL be available only with server administrative capability. The flow SHALL start WebRTC availability and show a short-lived pairing URL and QR, expiry, relay state, pending approvals, paired devices, live connections, and approve, deny, revoke, reset-identity, and stop controls. **Expose this server** SHALL NOT change which server the current window renders. The current Local MessagePort SHALL remain connected throughout exposure and SHALL never be presented as a selectable exposure route. Standalone server CLI and UI SHALL use the same exposure and trust model.

#### Scenario: No silent exposure

- **WHEN** an embedded Local server runs without an explicit exposure action
- **THEN** it accepts only the private Desktop transport and is not advertised

#### Scenario: Exposure does not switch the rendered server

- **WHEN** the user exposes the current server
- **THEN** the window continues rendering the same server

#### Scenario: Local transport is not an exposure route

- **WHEN** the exposure surface lists routes
- **THEN** the Local MessagePort is not offered as a selectable route and remains connected

### Requirement: Pairing link presentation during exposure

The visible server or session origin SHALL be non-secret metadata. **Copy pairing link** and the QR SHALL contain the complete short-lived fragment credential and expiry, and the UI SHALL NOT present the bare origin as a usable connection URL. Generating a fresh pairing room SHALL NOT disconnect existing clients.

#### Scenario: Bare origin is not offered as a connection URL

- **WHEN** the exposure surface shows the session origin
- **THEN** it is presented as non-secret metadata and not as a usable connection URL

#### Scenario: Fresh pairing room keeps clients connected

- **WHEN** the administrator generates a fresh pairing room
- **THEN** existing clients stay connected

### Requirement: Revoking a trusted browser

**Revoke** on a trusted browser SHALL immediately remove that device from the trusted-browser list and count. Revoked devices SHALL stay stored for reconnect rejection and SHALL NOT be shown as trusted. Stopping WebRTC exposure SHALL prevent new WebRTC reconnect and pairing and SHALL NOT stop the Local server or its private local workspace.

#### Scenario: Revoked device disappears from the trusted list

- **WHEN** a trusted browser is revoked
- **THEN** it is removed from the trusted-browser list and count immediately

#### Scenario: Revoked device is rejected on reconnect

- **WHEN** a revoked device attempts to reconnect
- **THEN** the stored revocation rejects it

#### Scenario: Stopping exposure keeps Local running

- **WHEN** WebRTC exposure is stopped
- **THEN** new pairing and reconnect are prevented while the Local server and its private workspace continue

### Requirement: Parity of Desktop and web workspace surfaces

Desktop and web SHALL render the same projects, panels, files, terminals, settings, recordings, agents, and connection state. Wide layouts SHALL resemble the Electron workspace. Narrow layouts SHALL replace wide tab strips and sidebars with accessible selectors, drawers, stacked surfaces, and touch controls while retaining the same server object ids; the selector that replaces the project tab strip and the panel tab strip SHALL be the unified switcher, reached from the workspace chrome row. A narrow-layout navigation drawer SHALL occupy the full height available to the workspace rather than a fixed fraction of the viewport, and SHALL overlay the workspace content rather than reducing the height allotted to it. Native-only window operations SHALL be capability-gated, and web clients SHALL manage server-owned logical workspace views through in-page navigation rather than requiring popup windows.

#### Scenario: Narrow layout keeps server object ids

- **WHEN** the workspace renders at a narrow width
- **THEN** selectors, drawers, and stacked surfaces are used while server object ids stay the same

#### Scenario: Narrow navigation drawer fills the viewport

- **WHEN** workspace navigation is opened at a narrow width
- **THEN** the drawer occupies the full height available to the workspace
- **AND** the workspace content is overlaid rather than compressed

#### Scenario: Narrow layout replaces both tab strips with one selector

- **WHEN** the workspace renders at 640px or narrower
- **THEN** the project tab strip and the panel tab strip are replaced by the unified switcher reached from the workspace chrome row

#### Scenario: Web needs no popup windows

- **WHEN** a web client manages server-owned logical workspace views
- **THEN** it uses in-page navigation rather than requiring popup windows

### Requirement: Development and packaged Desktop parity

Development and packaged Desktop SHALL launch the same server-bundled workspace; development SHALL change only whether those generated assets are restored from the Turbo cache or rebuilt, and SHALL NOT change renderer entry, preload, state hydration, authority, or host-capability behaviour. The launched server-UI inventory SHALL contain only the current build's assets, so leftover hashed files from a previous rebuild cannot be published or launched.

#### Scenario: Stale assets are not published

- **WHEN** a rebuild replaces the server-UI assets
- **THEN** the launched inventory contains only the current build's assets

#### Scenario: Development changes no authority

- **WHEN** Desktop runs from source
- **THEN** renderer entry, preload, state hydration, authority, and host-capability behaviour match the packaged build

### Requirement: Desktop user-data namespace isolation

Source-development Desktop SHALL use a dedicated `Terminay Development` user-data namespace by default and SHALL NOT read, mutate, or silently attach to an installed Terminay release's persistence or embedded server authority. Tests and migration tooling MAY select an explicit isolated namespace with `TERMINAY_USER_DATA_DIR`; packaged releases SHALL retain the normal `Terminay` namespace. Each selected namespace SHALL own its durable opaque Local identity, Local profile route, server-UI partition, workspace, and recording stores, and bundle cache. Historical embedded records using the former canonical Local id SHALL migrate only within their own namespace before normal server, project, and session validation, and a foreign server identity SHALL never be adopted or rewritten.

#### Scenario: Development does not touch the release namespace

- **WHEN** Desktop runs from source
- **THEN** it uses the `Terminay Development` namespace and does not read or mutate an installed release's persistence

#### Scenario: Foreign identity is never adopted

- **WHEN** an embedded record carries a server identity from another namespace
- **THEN** it is neither adopted nor rewritten

### Requirement: Shared management routes across hosts

Settings including Extensions, macros, recordings, remote control, and edit-tab surfaces SHALL use shared routes and components. Electron SHALL present Remote Control as a first-class native management window consistent with Settings, Macros, and Recordings, while edit-tab routes MAY use modal project-editor chrome. The web host SHALL present the same routes in-page with equivalent open, focus, save, cancel, and close semantics.

#### Scenario: Web presents the same routes in-page

- **WHEN** a web user opens Remote Control
- **THEN** the same route is presented in-page with equivalent open, focus, save, cancel, and close semantics

### Requirement: Shared tab editing command

Project-tab and terminal-tab editing SHALL be a shared command. Double-click and long-press SHALL open the same editor. On Desktop it MAY open the native modal edit window. In web it SHALL open the in-page edit-tab surface and return focus to the edited project or terminal after save or cancel without depending on popup windows.

#### Scenario: Double-click and long-press agree

- **WHEN** the user double-clicks or long-presses a project or terminal tab
- **THEN** the same editor opens

#### Scenario: Web returns focus after save or cancel

- **WHEN** a web user saves or cancels the edit-tab surface
- **THEN** focus returns to the edited project or terminal

### Requirement: Application menu per host

Browser hosts SHALL expose an in-page application menu for the shared workspace containing File, Edit, View, and Help menus with the same command vocabulary as the Desktop native menu wherever the browser has an equivalent capability. On a wide workspace that menu SHALL present as a menu bar band above the workspace. On a compact workspace at 640px and below it SHALL present as a single menu control inside the workspace chrome row, opening one menu whose File, Edit, View, and Help commands stay grouped and labelled by their menu, so the same commands remain reachable without a band of its own. Native-only entries such as OS window management, Desktop update installation, native file dialogs, and DevTools SHALL remain absent or disabled unless the host capability exists. Desktop hosts SHALL advertise native menus and therefore omit the in-page application menu entirely, at every width. macOS native title-bar insets SHALL keep traffic lights separate from project tabs and workspace controls.

#### Scenario: Desktop omits the in-page menu

- **WHEN** a Desktop host renders the workspace
- **THEN** the in-page application menu bar is absent

#### Scenario: Native-only entries are hidden in the browser

- **WHEN** a browser host renders the application menu
- **THEN** OS window management, Desktop update installation, native file dialogs, and DevTools entries are absent or disabled

#### Scenario: Compact browser workspace collapses the band

- **WHEN** a browser host renders the workspace at 640px or narrower
- **THEN** no application menu band is rendered and a single menu control sits in the workspace chrome row

#### Scenario: Compact menu keeps every command

- **WHEN** the compact application menu control is opened
- **THEN** it presents the File, Edit, View, and Help commands grouped and labelled by their menu, with the same capability gating as the wide menu bar

### Requirement: Disconnect semantics

**Disconnect** SHALL close a connection's client transport and SHALL NOT stop the server or terminate its PTYs. **Detach** SHALL remove a server from the window's composition, dropping its tabs from the strip and closing its transport, and SHALL close nothing on the server itself. On `app.terminay.com`, **File → Disconnect** and **Switch connections** SHALL close the primary connection and return to the manager connection list, using `shell.back` when framed. Desktop SHALL have no Disconnect item; its native File menu SHALL remain Local and remote window management. Closing or reloading the host SHALL preserve server-side sessions.

#### Scenario: Disconnect leaves PTYs running

- **WHEN** a browser user disconnects
- **THEN** the client transport closes while the server and its PTYs continue

#### Scenario: Desktop File menu has no Disconnect

- **WHEN** a Desktop user opens File
- **THEN** there is no Disconnect item

#### Scenario: Detach removes tabs without touching the server

- **WHEN** the user detaches an attached server
- **THEN** its tabs leave the composition and its terminals, projects, and PTYs on that server are untouched

### Requirement: Allowed and forbidden host-local profile data

Allowed host-local profile data SHALL be the stable server id or fingerprint, the exact non-secret session origin, the user label and explicitly shared server display name, created, last-opened, and last-connected timestamps, local window and view mapping, window composition consisting of the attached connection set, the workspace view chosen per attached server, and tab order, non-secret UI preferences, and known, offline, expired, revoked, archived, or unreachable state. Pairing URL fragments and full unconsumed pairing URLs, PINs, terminal tickets, server secrets, terminal output, command history, project roots, filenames, and recordings SHALL be forbidden in connection-manager `localStorage`, URLs, logs, and bookmark records. Account keys, refresh tokens, and server invite keys SHALL never enter bookmark storage, `localStorage`, URLs a server receives, or logs. Device private keys SHALL never enter bookmark storage, `localStorage`, URLs, or logs; in the framed PWA they SHALL live only in the origin-keyed manager IndexedDB vault and in closed `postMessage` clones to the matching session iframe.

#### Scenario: Bookmark record excludes secrets

- **WHEN** a connection profile is written
- **THEN** it contains no pairing fragment, PIN, ticket, server secret, terminal output, command history, project root, filename, or recording

#### Scenario: Device key stays out of localStorage

- **WHEN** a framed PWA session holds a device key
- **THEN** it lives only in the origin-keyed manager IndexedDB vault and in closed clones to the matching iframe

#### Scenario: Composition holds identities and order only

- **WHEN** a window's composition is written host-locally
- **THEN** it holds server ids, view ids, and tab order, and no project root, filename, or workspace content

#### Scenario: Account secrets stay out of profiles

- **WHEN** a synced server becomes a saved connection
- **THEN** its profile holds the same fields as any other connection and no invite, account key, or token

### Requirement: Desktop persistence allowlist

Desktop persistence SHALL be a closed allowlist of sanitized profiles, protected credential references, one operating-system-encrypted account record, native geometry, exact primary and attached profile and view bindings, window composition and tab order, update state, OS permission decisions, and explicit device preferences. Workspace snapshots, application DTOs, project roots, panel and terminal state, server settings, and feature capability projections SHALL be forbidden in the host store. Unclassified fields SHALL fail closed.

#### Scenario: Unclassified field is rejected

- **WHEN** a field outside the allowlist is written to the Desktop host store
- **THEN** the write fails closed

#### Scenario: Workspace state stays server-owned

- **WHEN** Desktop persists host state
- **THEN** no workspace snapshot, application DTO, project root, panel or terminal state, server setting, or capability projection is stored

### Requirement: Connection failure behaviour

A failed connection SHALL remain part of the window's composition and SHALL keep its tabs in the strip, greyed and inert. Offline, reconnecting, unauthenticated, and incompatible states SHALL each be shown per connection, SHALL preserve the profile and device identity, and SHALL offer Retry through that server's session origin reconnect operation. Connection errors SHALL remain visible and that connection's terminal input SHALL remain disabled until its new client, subscriptions, workspace, and mounted terminal attachments have hydrated successfully; other connections in the same window SHALL be unaffected. Missing or revoked device identity SHALL request a fresh pairing URL for that server. If the host shell cannot safely load the workspace bundle, it SHALL show a typed diagnostic and leave the window unopened.

#### Scenario: Failure does not rebind the window

- **WHEN** a connection fails
- **THEN** it stays in the window's composition with its tabs greyed and inert, and the window's primary binding is unchanged

#### Scenario: Input stays disabled until hydration completes

- **WHEN** a replacement client for one connection is hydrating
- **THEN** that connection's errors stay visible and its terminal input stays disabled while other connections keep working

#### Scenario: Unsafe bundle leaves the connection unopened

- **WHEN** the host shell cannot safely load the workspace bundle
- **THEN** it shows a typed diagnostic and does not open the window

### Requirement: Framed session liveness

A framed `app.terminay.com` session that has painted workspace chrome SHALL NOT be treated as connected unless live application events still arrive; later PTY, new projects, and new terminals are those events. Resume from background SHALL use the session origin's reconnect operation rather than a second unmanaged signaling join, and SHALL prove liveness when the document becomes visible rather than waiting for the next scheduled liveness probe. While recovery runs, connection chrome SHALL show reconnecting and input SHALL stay disabled. Browser recovery SHALL restore ordered terminal input without duplicate PTYs or workspace mutations.

The session origin's reconnect operation SHALL only ever yield a transport that is open. A generation whose application transport is closed or failed SHALL NOT satisfy a reconnect request, whichever side observed the loss first: the reconnect operation SHALL replace that generation and yield the replacement's transport. A client that asks to reconnect because it observed its own transport die SHALL NOT be given that same transport back.

Browser recovery SHALL continue until it reconnects or the session is left. A recovery attempt that fails or times out SHALL schedule a further attempt with bounded backoff, and SHALL keep the reconnecting state visible while it does. A failed attempt SHALL NOT leave the session idle awaiting a manual action; an explicit retry action SHALL remain available and SHALL start the next attempt immediately.

Recovery SHALL be presented as one steady reconnecting surface. Whether a session is recovering SHALL be decided by whether it has ever been connected, not by whether a connection currently exists, so no attempt after the first is presented as a cold connect. The most recent attempt's error SHALL stay visible until an attempt succeeds, and a single attempt SHALL NOT change the presented phase on its own.

#### Scenario: Painted chrome is not proof of connection

- **WHEN** workspace chrome is painted but no live application events arrive
- **THEN** the session is not treated as connected

#### Scenario: Returning to a framed session resolves visibly

- **WHEN** the user returns to a framed PWA session
- **THEN** it reconnects or fails visibly and does not remain on the session loading mark with no in-flight generation

#### Scenario: Recovery does not duplicate state

- **WHEN** browser recovery completes
- **THEN** ordered terminal input is restored with no duplicate PTYs or workspace mutations

#### Scenario: Reconnect never yields a dead transport

- **WHEN** a client asks the session origin to reconnect while the current generation's application transport is already closed or failed
- **THEN** that generation is replaced and the client receives the replacement generation's open transport

#### Scenario: A failed recovery attempt keeps trying

- **WHEN** a recovery attempt fails or times out
- **THEN** a further attempt is scheduled with bounded backoff, the reconnecting state stays visible, and the session does not wait for a manual action to try again

#### Scenario: Recovery survives a relay that is briefly unreachable

- **WHEN** the signaling relay does not answer for the duration of several recovery attempts and then answers again
- **THEN** a later attempt establishes a new generation and the workspace reconnects with its document and installed bundle intact

#### Scenario: A frozen document reconnects when it is shown again

- **WHEN** a backgrounded session is frozen, its transport dies while it sleeps, and the document is shown again
- **THEN** liveness is proven immediately, recovery runs against the session origin's reconnect operation, and the workspace reconnects without reloading the document or reinstalling the bundle

#### Scenario: Repeated failures keep one reconnecting surface

- **WHEN** several recovery attempts fail in a row after the session has been connected once
- **THEN** every attempt is presented as reconnecting, none as a cold connect, and the most recent error stays visible until an attempt succeeds

### Requirement: Connections and client hosts non-goals

There SHALL be no browser-owned Local Terminay server, no required account, no connection list readable by a hosted service, no silent exposure of an embedded Local server, no arbitrary remote JavaScript with Electron or Node privileges, no requirement that browser UI use native popup windows, no independently versioned full workspace application at `app.terminay.com`, no renderer-selected `mode=electron` or equivalent privilege switch, and no Desktop feature client or persisted workspace mirror used to translate between server application versions.

#### Scenario: No cloud-synchronized connection list

- **WHEN** a user who is not signed in adds a connection on one device
- **THEN** it is stored host-locally and nothing about it leaves the device

#### Scenario: No translation layer between versions

- **WHEN** a host connects to a server whose protocol the bundle's client cannot satisfy
- **THEN** the connection is reported incompatible and the host holds no feature client or persisted workspace mirror to translate application versions

### Requirement: One workspace bundle per window

A window SHALL run exactly one workspace UI bundle, and that bundle SHALL be the sole workspace renderer for connections, Git, agents, folders, and terminals across every connection the window holds. Desktop development, packaged Desktop, and auxiliary routes SHALL execute the same bundled route bodies against the authenticated client of the connection the route belongs to. Desktop SHALL use the same production server-UI window composition for every startup, with no second workspace-window owner. A window SHALL NOT load a second workspace bundle in order to reach an attached server.

#### Scenario: Auxiliary routes use the window's bundle

- **WHEN** Desktop opens an auxiliary route for an attached server
- **THEN** the window's single bundle executes that route body against that connection's authenticated client

#### Scenario: Development and packaged builds render identically

- **WHEN** Desktop runs in development or packaged form
- **THEN** the same bundled workspace renders

#### Scenario: Attaching a server loads no second bundle

- **WHEN** a second server is attached to a window
- **THEN** the window keeps running its one bundle and opens a connection to that server

### Requirement: Desktop runs its packaged bundle for every connection

Desktop SHALL launch the workspace bundle read from its pinned embedded-server artifact, and SHALL run that bundle for the primary Local connection and for every attached remote connection. A remote connection profile SHALL supply a transport, and SHALL NOT supply workspace bundle bytes. Desktop SHALL NOT open a public listener or an asset download in order to obtain a bundle.

#### Scenario: Attached remote connection runs the packaged bundle

- **WHEN** a Desktop window attaches a remote profile
- **THEN** the window keeps running the bundle from its pinned embedded-server artifact and the remote profile supplies only a transport

#### Scenario: Same bundle across a window's connections

- **WHEN** a Desktop window holds a Local primary connection and two attached remote connections
- **THEN** all three are served by one bundle id, differing only in transport and connection identity

### Requirement: Server compatibility is negotiated by the bundle's client

The bundle manifest SHALL declare the application-protocol version range and the server capabilities the bundle's client requires, and MAY declare optional server capabilities. The client SHALL carry both in its hello, the server SHALL answer with its protocol version and capability set, and the client SHALL classify each connection as **compatible**, **degraded** when an optional capability is absent, or **incompatible** when the protocol range or a required capability is unsatisfied. An incompatible connection SHALL stay attached with its tabs rendered greyed and inert, SHALL state the server's version and which side must be upgraded, and SHALL receive no application operation. A degraded connection SHALL keep working with the affected surface presented as unavailable. The host SHALL NOT evaluate this negotiation.

#### Scenario: Incompatible server stays attached and inert

- **WHEN** an attached server answers the hello outside the bundle's declared protocol range
- **THEN** its tabs render greyed with the server's version and the side that must be upgraded, and no operation is sent to it

#### Scenario: Optional capability absent

- **WHEN** an attached server declares every required capability but omits an optional one
- **THEN** the connection is degraded, remains usable, and the affected surface shows as unavailable

#### Scenario: Host stays out of the negotiation

- **WHEN** a connection is classified
- **THEN** the classification is computed by the bundle's client and the host evaluates only bundle-to-host boundaries

### Requirement: Desktop bundle commitment from the packaged artifact

Desktop SHALL commit a native window only after the bundle inventory read from its pinned embedded-server artifact has been verified, its host compatibility requirements accepted, and the window's primary binding reserved. The artifact SHALL be read directly, without a public listener and without a network fetch. An incomplete or invalid inventory SHALL leave the window uncommitted with a typed diagnostic.

#### Scenario: Verification precedes window commitment

- **WHEN** Desktop prepares a window
- **THEN** it commits the window only after verifying the packaged bundle inventory and accepting its host compatibility requirements

#### Scenario: Invalid inventory leaves the window uncommitted

- **WHEN** the packaged bundle inventory is incomplete or invalid
- **THEN** the window stays uncommitted and a typed diagnostic is shown

### Requirement: Connections route contract for a window's connections

The production shared Connections route SHALL accept the host-local `ConnectionProfileStore` and narrow callbacks for attaching, detaching, server revocation, exposure, pairing, and rename. It SHALL keep forget explicitly separate from revoke with different confirmation copy and SHALL never write a pairing URL into profile metadata. Unsupported actions SHALL stay absent or disabled. The production Desktop server-UI bridge SHALL supply a sanitized profile snapshot and source-bound actions, SHALL reject profiles outside the window's host context, SHALL allow exposure only for a connection attached to that window, and SHALL consume pairing credentials without retaining them. Final persisted profile and window-registry callbacks SHALL use the exact `openProfileWindow` selection, flush host-local writes before returning, and separate detach and forget from server revocation. The connected shared workspace SHALL enable the Connections route for every authenticated attached server.

#### Scenario: Foreign profile is rejected

- **WHEN** the bridge receives a profile outside the window's host context
- **THEN** it rejects that profile

#### Scenario: Exposure limited to attached connections

- **WHEN** exposure is requested for a connection that is not attached to the window
- **THEN** it is not allowed

#### Scenario: Exposure of an attached server

- **WHEN** exposure is requested for a server attached to the window
- **THEN** that server exposes itself and no other attached server's exposure changes

#### Scenario: Host-local writes flush before return

- **WHEN** a profile or window-registry callback completes
- **THEN** host-local writes are flushed before it returns

### Requirement: Desktop pairing presents actionable progress and failures

The Desktop pairing surface SHALL distinguish submitting, waiting for host approval, connecting, connected, and failed states, and SHALL show each only while it is true. It SHALL disable repeated submission while one attempt is active and SHALL let the user cancel that attempt, which ends it in the privileged host rather than merely hiding it. It SHALL stop presenting approval as pending after approval, SHALL NOT report the connection as established before the remote workspace has mounted, and SHALL tell the user a server is saved only once its profile has been persisted. It SHALL present concise actionable errors without Electron IPC wrapper text or error class names.

#### Scenario: Pairing is busy

- **WHEN** a Desktop pairing attempt is active
- **THEN** the pairing action is disabled and another attempt cannot start

#### Scenario: Approval has been granted

- **WHEN** the exposing host approves the displayed match code
- **THEN** Desktop changes the status from waiting for approval to connecting

#### Scenario: Connection drops during initial load

- **WHEN** the WebRTC peer or a required transport lane fails after enrollment succeeded and the profile was saved
- **THEN** Desktop shows that the connection was lost and that the saved server can be retried from the connections list

#### Scenario: Connection drops before enrollment

- **WHEN** the pairing peer is lost before the host has approved the request
- **THEN** the attempt fails with a connection error and Desktop does not claim that a server was saved

#### Scenario: User cancels a pending attempt

- **WHEN** the user cancels while Desktop is waiting for approval
- **THEN** the attempt ends at once, the pairing action becomes available again, and no error is shown for the cancellation

#### Scenario: User cancels while Desktop prepares the first connection

- **WHEN** the user cancels after enrollment while Desktop is preparing the connection and before the workspace switch starts
- **THEN** the privileged host cancels the connection attempt and closes any transport opened for it
- **AND** the current workspace and its auxiliary windows stay open and the enrolled profile remains available for a later connection
- **AND** the pairing action becomes available again and Desktop presents neither connection success nor a cancellation error

#### Scenario: Network path degrades and recovers

- **WHEN** the WebRTC path is reported degraded and then recovers during an attempt
- **THEN** Desktop shows the degraded notice only while it lasts and then returns to the state the attempt was in

#### Scenario: Connecting is shown until the workspace mounts

- **WHEN** approval has been granted and the reconnect peer's ICE first connects
- **THEN** Desktop keeps showing that it is connecting until the remote workspace has mounted

#### Scenario: IPC action rejects

- **WHEN** an IPC action returns an Electron-wrapped error
- **THEN** the UI displays the underlying actionable message without the `Error invoking remote method` wrapper or a leading error class name

#### Scenario: Delayed event belongs to an older attempt

- **WHEN** Desktop receives an approval or connection-progress event for a pairing attempt other than the active attempt
- **THEN** the event does not change the active attempt's displayed state

#### Scenario: Connection loss arrives after the pairing panel closes

- **WHEN** a pairing transport is lost while its panel is closed
- **THEN** Desktop keeps the recovery message visible and lets the user retry the saved server connection

### Requirement: Focusing a control never scales the workspace

Focusing a text field, or any other control, SHALL NOT scale the workspace,
reflow its layout, or scroll its chrome out of view. Where a touch platform
scales the page on focus below a minimum control type size, the control SHALL
declare at least that size and SHALL be scaled back so the type it renders is
the workspace's own. The rendered type scale SHALL be identical whether or not
the platform imposes such a minimum, and SHALL NOT be enlarged to satisfy it. A
viewport declaration SHALL NOT be relied on to suppress that scaling, and the
workspace SHALL NOT forbid user scaling to obtain it.

#### Scenario: Focusing a filter leaves the layout alone

- **WHEN** a user focuses the switcher's filter on a touch host that scales the
  page for small controls
- **THEN** the page scale is unchanged, the chrome row stays where it was, and
  the field renders at the same type size as the rest of the sheet

#### Scenario: The reader sees no larger type

- **WHEN** the filter is compared with the labels and rows around it
- **THEN** its rendered type is the same size as theirs

#### Scenario: Pinch zoom is left alone

- **WHEN** the workspace document declares its viewport
- **THEN** it does not forbid user scaling

### Requirement: Compact switcher overlays rather than compresses

The unified switcher SHALL be a drawer that slides in from the leading edge below the device's top safe area, SHALL overlay the workspace rather than reduce the height or width given to the terminal, and SHALL leave a strip of the workspace visible at the trailing edge. It SHALL be dismissible by pressing that strip, by the platform's dismiss key, or by choosing anything that changes what is on screen, and SHALL return focus to the control that opened it. While it is open the workspace beneath SHALL keep its layout so dismissing it requires no terminal relayout. Selecting rail items, toggling edit mode, opening menus, and opening the launcher dropup SHALL NOT replay the drawer's entrance. Where the device asks for reduced motion, the drawer SHALL appear and disappear without sliding.

#### Scenario: Opening the switcher does not resize the terminal

- **WHEN** the switcher opens over a compact workspace
- **THEN** the terminal beneath keeps its geometry and the drawer overlays it

#### Scenario: Dismissing returns focus

- **WHEN** the switcher is dismissed by pressing the visible strip of the workspace or by the dismiss key
- **THEN** focus returns to the control that opened it

#### Scenario: Switching rail items does not replay the entrance

- **WHEN** the drawer is open and a user selects another project in the rail
- **THEN** the panel changes and the drawer stays where it is without sliding in again

### Requirement: Saved server status in Remote Access settings

Settings › Remote Access SHALL show, for each saved server, whether this window holds a connection to it. An attached server SHALL show its connection state. A server that is not attached SHALL say it is saved and not attached, without claiming whether the server is up.

#### Scenario: Attached and unattached servers are told apart

- **WHEN** Remote Access lists one saved server this window is connected to and one it is not attached to
- **THEN** the first shows "Connected · attached" and the second shows "Saved · not attached"

### Requirement: Saved server danger zone in Remote Access settings

A saved server's detail SHALL show a **Connection** block with its status and non-destructive actions, then a visually distinct **Danger zone** block holding **Forget** and, where offered, **Revoke access**, each describing its scope. Choosing either SHALL replace its row with an inline confirmation inside the danger zone, offering **Cancel** first and focused, then a destructive confirm button.

#### Scenario: Forget is confirmed in the danger zone

- **WHEN** the user chooses Forget on a saved server's detail
- **THEN** a confirmation naming the server appears inside the Danger zone, below and clear of the Connection block, with Cancel focused

### Requirement: Host-mediated file saves

Desktop SHALL let a server-bundled renderer save bytes to the local filesystem only through a host save under the `osIntegration` capability, never through a browser-initiated download. The renderer SHALL supply a suggested file name, never a path; the user SHALL choose the destination in a native save dialog that confirms replacing an existing file; and the renderer SHALL receive an opaque token or a cancellation, never the destination. Bytes SHALL arrive in chunks of at most 1 MiB, one write at a time per save, into a temporary file beside the destination that is moved into place only when the renderer finishes the save. Every host save error returned to the renderer SHALL be generic and SHALL contain no path. When the renderer finishes a save and asks to keep it, the host SHALL answer with a saved-file token as Saved-file tokens states, and otherwise SHALL issue none.

#### Scenario: Saved whole

- **WHEN** a renderer opens a host save, the user picks a destination, and the renderer writes its chunks and finishes
- **THEN** the destination holds exactly those bytes, and the renderer is told only that the save completed and, when it asked to keep the save, an opaque saved-file token

#### Scenario: Cancelled dialog

- **WHEN** the user cancels the save dialog
- **THEN** the renderer is told the save was cancelled and nothing is written

#### Scenario: Replacing a file

- **WHEN** the user confirms replacing an existing file and the save completes
- **THEN** the file holds the new bytes

#### Scenario: Oversized chunk

- **WHEN** a renderer sends a chunk whose decoded size is larger than 1 MiB
- **THEN** the host refuses the action before writing anything

#### Scenario: Write fails

- **WHEN** a write or the final move fails
- **THEN** the renderer receives an error that names no path, the save ends, no temporary file is left, and an existing destination keeps its original contents

### Requirement: Host save lifetime and limits

A host save SHALL belong to the document that opened it. A token from another window or an earlier document SHALL be refused. Every open save, and any save whose dialog is still showing, SHALL end without writing when its document reloads, switches server, or closes, when its window closes, when the renderer abandons it, or after 5 minutes without a write. An ended save SHALL leave no temporary file and SHALL refuse every later action. A document SHALL have at most 4 open saves.

#### Scenario: Abandoned save

- **WHEN** a renderer abandons a host save, or its document reloads, before finishing
- **THEN** no file is left at the destination or beside it, and the token is refused afterwards

#### Scenario: Window closes during the dialog

- **WHEN** the window closes while the save dialog is still showing and the user then picks a destination
- **THEN** nothing is written

#### Scenario: Token from another window

- **WHEN** a renderer writes to or finishes a save token that another window opened
- **THEN** the host refuses the action and the other window's save is unaffected

#### Scenario: Too many saves

- **WHEN** a document already has 4 open saves and opens another
- **THEN** the host refuses it without showing a dialog

### Requirement: Server upgrade card header

The server upgrade card SHALL show its title on a single line, cut with an
ellipsis when too wide, offering its full text as a tooltip and keeping it as the
card's accessible name. Known versions (`<from> → <to>`) SHALL sit on their own
line beneath the title as secondary text, never cut: a long version SHALL wrap
within the card.

#### Scenario: Short server name

- **WHEN** the card follows an upgrade of a server with a short name from `5.1.1` to `5.2.0`
- **THEN** the title "Upgrading <name>" is shown in full on one line and `5.1.1 → 5.2.0` is shown on the line beneath it

#### Scenario: Long server name

- **WHEN** the card follows an upgrade of a server whose name is wider than the card
- **THEN** the title stays on one line ending in an ellipsis, its tooltip and the card's accessible name give the full title, and the versions are shown in full on the line beneath it

#### Scenario: Long server name after the outcome

- **WHEN** the upgrade of a server whose name is wider than the card ends in success or failure
- **THEN** "<name> is upgraded" or "<name> was not upgraded" stays on one line ending in an ellipsis, with the full title as its tooltip and accessible name

#### Scenario: Renamed connection

- **WHEN** the person renames an attached connection and then upgrades its server
- **THEN** the confirmation, the card and the outcome name the server by its new name, as the connection menu does

#### Scenario: Long version strings

- **WHEN** the card follows an upgrade whose versions are longer than the card is wide, such as an unbroken build identifier, on a phone-width window
- **THEN** both versions are shown in full beneath the title, wrapping onto further lines, and no text extends past the card's edge

#### Scenario: Versions unknown

- **WHEN** the card follows an upgrade whose source or target version is not known
- **THEN** the title is shown and no version line is drawn beneath it

### Requirement: Server upgrade card follows the appearance

The server upgrade card and its backdrop SHALL follow the light or dark
appearance in force. In both, the card's title, secondary text, every step
state (waiting, running, done, failed), a failure's detail and the Close
button SHALL be legible against the card's surface, and the Close button SHALL
show a visible focus indicator when focused from the keyboard.

#### Scenario: Light and dark appearance

- **WHEN** the card is shown with a light appearance and again with a dark appearance
- **THEN** the card's surface differs between the two, and in each the title, secondary text and the icon and text of each step state contrast with the surface

#### Scenario: Ended card in either appearance

- **WHEN** a failed upgrade's card is shown in either appearance and its Close button is focused from the keyboard
- **THEN** the failed step and its detail are legible against the surface and the button shows a focus indicator

### Requirement: Server upgrade confirmation title

The server-upgrade confirmation's window title — "Upgrade <name>" or, for
Install latest, "Install latest on <name>" — SHALL stay on one line and, when cut
with an ellipsis, offer its full text as a tooltip. Its body SHALL wrap a long
name or version inside the window.

#### Scenario: Long name in the confirmation

- **WHEN** the person asks to upgrade a server whose name is wider than the confirmation's title bar
- **THEN** the title "Upgrade <name>" stays on one line ending in an ellipsis, its tooltip gives the full title, and the name and versions in its body wrap inside the window

#### Scenario: Long name in the Install latest confirmation

- **WHEN** the person asks to install the latest build on a server whose name is wider than the confirmation's title bar
- **THEN** the title "Install latest on <name>" stays on one line ending in an ellipsis, and its tooltip gives the full title

### Requirement: Desktop clipboard sharing session

Desktop SHALL offer an explicitly declared, text-only clipboard sharing capability to its bound top-level server UI document. Starting a session SHALL require a user-selected control desktop. The host SHALL maintain at most one owning session across its windows, bind that session to the exact document lifecycle, and expose no general clipboard object, raw IPC, file paths, or image data. Closing, reloading, navigating, or destroying that document SHALL retire its session. Any pending result SHALL be fenced by the session generation. Clipboard text SHALL be bounded to 1 MiB, remain transient, and never enter persisted state or diagnostic logs. Browser hosts SHALL NOT receive this privileged capability.

#### Scenario: Owner document starts sharing

- **WHEN** the bound Desktop document starts clipboard sharing for its selected control desktop
- **THEN** it receives current eligible text and subsequent changes through a narrow session-scoped route

#### Scenario: Document is replaced

- **WHEN** the owning document reloads, navigates, or is destroyed
- **THEN** the host stops observing for it and rejects updates and asynchronous results from its prior session

#### Scenario: Another frame requests sharing

- **WHEN** a subframe, foreign origin, or unbound renderer requests a sharing session or an update
- **THEN** the host rejects the request without revealing clipboard text

#### Scenario: Host arbitration

- **WHEN** another bound window claims clipboard sharing through selection of its control desktop
- **THEN** the prior window stops receiving or applying updates and only the new owning document can share

### Requirement: Upgrade modal survives connection loss

While the current server's upgrade modal is visible, it SHALL remain mounted and above the connection-state presentation, including when a reconnect attempt times out and the workspace context is unavailable. Any disconnected screen SHALL remain behind the modal backdrop. Connection recovery SHALL continue normally. An upgrade outcome initiated here SHALL remain visible until closed, and closing it while disconnected SHALL expose the ordinary connection recovery controls.

#### Scenario: Restart exceeds the connection timeout

- **WHEN** the current server disconnects during an upgrade and a reconnect attempt times out
- **THEN** the upgrade card remains visible in the same position above any disconnected screen and recovery continues

#### Scenario: Outcome remains visible through another disconnect

- **WHEN** an upgrade initiated here has ended and the connection drops before its outcome card is closed
- **THEN** the outcome card remains above the disconnected screen until closed

#### Scenario: Normal recovery controls remain available

- **WHEN** no upgrade modal is visible and the server is disconnected
- **THEN** the ordinary disconnected screen and its recovery controls are visible

### Requirement: Check for updates on each attached server

The connection menu, in the wide header and the compact switcher, SHALL show a row for every attached server whose status names a channel, whether or not an upgrade is on offer. The row SHALL say the version the server runs and SHALL offer **Check for updates** unless an upgrade is in progress. The action SHALL be disabled while the connection is down or a check it started is running. When the check ends, the row SHALL say "Up to date · <version>", "Update available · <version>" with **Upgrade server…**, or why it could not check: the channel could not be read, the server is not connected, or the server predates the request. A server's Updates page in Settings SHALL offer the same action under its release track, with the same result line. Local SHALL NOT be offered the action; it is updated with Terminay Desktop.

#### Scenario: Nothing on offer yet

- **WHEN** a remote server on Canary reports no upgrade and the person opens the connection menu
- **THEN** its row says the version it runs and offers **Check for updates**

#### Scenario: The check finds a newer build

- **WHEN** the person chooses **Check for updates** and the server finds a newer build
- **THEN** the row says "Update available · <version>" and offers **Upgrade server…**, and the header shows the upgrade warning

#### Scenario: From Settings

- **WHEN** the person chooses **Check for updates** on a server's Updates page
- **THEN** the button reads "Checking…" until the server replies, and the page then shows the latest release and what the check found

#### Scenario: A server that predates the request

- **WHEN** the server rejects `server.upgrade.check` as an unknown operation
- **THEN** the row says the server is too old to check on request and checks by itself every hour

### Requirement: Save name always answers
While a connection is being renamed, Save name SHALL be enabled. Pressing it with no name SHALL rename nothing, say on the field that a name is needed, and move focus to the field.

#### Scenario: Saving an empty name
- **WHEN** a user clears the connection name and presses Save name
- **THEN** the connection keeps its name, the field says "Give the connection a name." and focus is in the field

### Requirement: A session's permission policy outlives its windows

Each Electron session running server-provided code SHALL hold one permission policy, installed before that code loads and never removed or replaced. It SHALL decide each check and request by the requesting window and frame, allowing at most audio-only capture by a trusted application window's main frame, for dictation, and denying everything else. Opening, binding, rebinding, or closing a window SHALL NOT change its session's policy.

#### Scenario: Closing a window leaves the shared session denying permissions

- **WHEN** Settings and the main workspace window share a session, and Settings is closed
- **THEN** every camera, video, geolocation, notification, and clipboard-read check and request from the main window is still denied, and only its main frame's audio-only capture is allowed

#### Scenario: Dictation keeps its audio allowance while a window is bound

- **WHEN** the main window is bound to its server UI and its main frame requests audio-only capture for dictation
- **THEN** the request is allowed, and the same request from another window on that session is denied

#### Scenario: Only audio-only capture is allowed

- **WHEN** the main frame of a trusted application window requests video, or audio and video together
- **THEN** the check and the request are denied

#### Scenario: A subframe cannot use the window's audio allowance

- **WHEN** a subframe inside a trusted application window, such as an app view, requests audio-only capture
- **THEN** the check and the request are denied

#### Scenario: Switching a window's server keeps the policy

- **WHEN** a bound window is bound again for another server, releasing its previous binding
- **THEN** its session's policy is unchanged, and the window's main-frame audio capture is still allowed while everything else is denied

#### Scenario: A window on an unsecured session is denied after it closes

- **WHEN** a server UI window is bound on a session no other window has secured, and that window is later closed
- **THEN** its session denies every permission check and request, both while the window is open and after it closes

### Requirement: Saved-file tokens

A saved-file token SHALL be opaque and random, SHALL name one destination the host chose for one committed save, and SHALL belong to the server UI document that saved it. The host SHALL hold at most 20 per document, dropping the oldest, and SHALL release them on an explicit release, when the document reloads, switches server, crashes or closes, and when the application quits. They SHALL never be persisted.

#### Scenario: The renderer never sees the path

- **WHEN** a save the renderer asked to keep commits
- **THEN** the renderer receives only an opaque token, and later reveal and open requests carry only that token

#### Scenario: A save not kept issues no token

- **WHEN** a save commits without the renderer asking to keep it
- **THEN** no token is issued and no kept token is dropped

#### Scenario: Another document's token

- **WHEN** a document names a token issued to another document
- **THEN** the host refuses it

#### Scenario: A token past the bound

- **WHEN** a document keeps a 21st save
- **THEN** the oldest token is released and a request naming it is refused

### Requirement: Saved-file reveal and open

Desktop SHALL offer three closed actions under `osIntegration` that each take only a saved-file token: reveal, open and release. Reveal SHALL show the file, selected, in the operating system's file manager. Open SHALL open the file with the operating system's default application for it, and SHALL do so only when the saved file's own name ends in `.html`, `.htm`, `.xhtml`, `.pdf`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.md` or `.markdown`, case ignored. Before acting, the host SHALL require that the destination is still a regular file. An unknown token, a missing file, a refused type, or a failed launch SHALL each give a generic refusal that names no path.

#### Scenario: Reveal a saved file

- **WHEN** a renderer asks to reveal a token for a file it saved to Downloads
- **THEN** the file manager shows Downloads with that file selected

#### Scenario: Open refuses an unsafe type

- **WHEN** the user renamed a saved `page.html` to `page.command` in the save dialog and the renderer asks to open its token
- **THEN** the host refuses and launches nothing

#### Scenario: The saved file was moved

- **WHEN** the saved file has been moved away and the renderer asks to reveal or open its token
- **THEN** the host refuses with a generic answer and nothing is revealed or launched

### Requirement: Session-origin bundle cache is best-effort and pruned

A direct browser session SHALL launch a verified workspace bundle whether or not the browser stores it. Storing the bundle in the session origin's Cache Storage SHALL NOT delay or fail the launch, and SHALL report its outcome as a result that never rejects. The session origin SHALL keep at most its active bundle and the bundle being stored, and SHALL NOT delete another origin's bundle or a cache it does not own. Archive verification SHALL gate the launch.

#### Scenario: Storage quota does not block the launch

- **WHEN** Cache Storage rejects the bundle write with a quota error
- **THEN** the verified bundle launches, the write reports failure, no partial cache remains, and the previously active bundle is still active

#### Scenario: Older bundles of the session origin are pruned

- **WHEN** a session origin stores a newer bundle after earlier ones
- **THEN** only the newest bundle's cache remains for that origin, and the bundle caches of other origins, including one whose origin extends this origin's name, are kept

#### Scenario: A full origin frees space before writing

- **WHEN** stale bundle caches fill the origin's quota and a new bundle is stored
- **THEN** the stale caches are deleted before the write, the active bundle is kept until the new one is published, and the new bundle is stored

#### Scenario: The active bundle is not rewritten

- **WHEN** a session launches the bundle that is already active
- **THEN** nothing is written and the active bundle stays complete

#### Scenario: Missing Cache Storage does not block the launch

- **WHEN** the browser offers no Cache Storage
- **THEN** the verified bundle launches

#### Scenario: An unverified archive fails the launch

- **WHEN** the session receives an archive that fails verification
- **THEN** the launch fails and nothing is stored

### Requirement: Install the latest release on a server's channel

A remote server's Updates page SHALL show an **Install latest on <channel>**
action, naming that server's installed channel and the latest release its status
names. The action SHALL be shown whenever the status names a latest release. It
SHALL be disabled, with the reason, when that release is the running one, when
an upgrade is in progress, or when the status says the server cannot install it.
For a server that cannot install it, the page SHALL show the reason and any
command the status gives, with a copy action. The page SHALL never show the
action for **Local**, whose Updates page sends the user to the Desktop Updates
page.

Choosing the action SHALL open the server upgrade confirmation. The
confirmation names the server, its running version, and the target version, and
states that the connection drops briefly and terminals keep running. When the
target is older, the confirmation SHALL say so and SHALL warn that state written
by the running release might not carry over. Nothing SHALL be sent until the
user confirms. Confirming SHALL send the upgrade request with `allowOlder` only
when the target is older, and in-progress and outcome reporting SHALL be those
of any server upgrade.

#### Scenario: Server ahead of its channel

- **WHEN** a remote server on `main` is ahead of the newest `main` build and the
  user chooses Install latest on main and confirms
- **THEN** the confirmation warned that the target is older, and the request
  sent carries the in-place mode and `allowOlder` and no version

#### Scenario: Newer release on the channel

- **WHEN** a remote server's status names a newer latest release
- **THEN** Install latest names it, its confirmation shows no downgrade warning,
  and the request sent carries no `allowOlder`

#### Scenario: Already the latest

- **WHEN** the server runs its channel's latest release
- **THEN** the action is disabled and says the server is already on the latest
  release of its channel

#### Scenario: Server cannot install the older release

- **WHEN** the status reports that the older release cannot be installed in place
- **THEN** the action is disabled, and the page shows the reason and the host
  command with a copy action

#### Scenario: Local server

- **WHEN** the user opens the Updates page of **Local**
- **THEN** no Install latest action is shown on it

### Requirement: Confirming and following a server upgrade

Choosing **Upgrade server…** SHALL open a confirmation in the host's in-page window frame. The confirmation names the server, its running version, and the available version, and says the connection drops briefly while terminals keep running. When the server offers the recreate mode, the confirmation SHALL offer both modes with in-place preselected, and SHALL say beside recreate that it ends every terminal on that server. Nothing SHALL be sent until the user confirms. While the request is outstanding the confirmation SHALL show that it is starting. A refusal SHALL stay in the confirmation with its reason, and no progress SHALL be shown for it.

Once the server accepts, or the reply is lost to the server's restart, a progress card SHALL replace the confirmation. The card is titled with the server's name and lists the steps in order: **Starting the upgrade**, **Installing** the target version, **Restarting** the server (**Recreating the container** in the recreate mode), and **Running** the target version. Each step SHALL show waiting, running, done, or failed. Until the upgrade ends exactly one step SHALL be running; once it ends none SHALL be. The client SHALL NOT poll for the steps. The card SHALL be drawn centred over the whole window, SHALL be modal while shown, SHALL NOT move when the connection drops or returns, and SHALL be exposed to assistive technology as a status region. The card SHALL be held by the window rather than by one connection's workspace.

While the window's connection is down during a followed upgrade, the client SHALL show **Restarting** running. The card SHALL stand in place of the reconnecting overlay's stall or connection-lost text, and the connection's status SHALL read "Restarting for upgrade…" rather than "Reconnecting…". While an upgrade is in progress, the server's menu row SHALL name the running step on every attached client, and the upgrade action SHALL be unavailable on all of them. The card SHALL offer nothing to dismiss it before the upgrade ends. On the device that started the upgrade, the card SHALL keep its final state until the user closes it; on any other device it SHALL be removed when the upgrade ends. The client SHALL tell each ending once as an entry in the header Notifications list, kept until dismissed, and SHALL NOT open a popup over the workspace on a device whose card is not already showing.

#### Scenario: Confirmation names the versions

- **WHEN** the user chooses **Upgrade server…** on a server running `5.1.1` with `5.2.0` available
- **THEN** the confirmation names both versions and the brief disconnect, and no request has been sent

#### Scenario: Container with the socket

- **WHEN** the server offers both modes
- **THEN** the confirmation offers in-place, preselected, and recreate with a statement that recreate ends every terminal

#### Scenario: Cancel

- **WHEN** the user dismisses the confirmation
- **THEN** no request is sent and the server's status is unchanged

#### Scenario: Refused

- **WHEN** the user confirms and the server refuses because an upgrade is already running
- **THEN** the confirmation stays open with that reason and no progress card is shown

#### Scenario: Confirming shows the steps

- **WHEN** the user confirms and the server accepts
- **THEN** the confirmation is replaced by a progress card, centred and modal over the whole window, listing **Starting the upgrade** done, **Installing 5.2.0** running, and **Restarting** and **Running 5.2.0** waiting

#### Scenario: Recreate wording

- **WHEN** the user confirms the recreate mode
- **THEN** the card's third step reads **Recreating the container**

#### Scenario: The restart is a step, not an error

- **WHEN** the server restarts during a followed upgrade and the connection drops
- **THEN** the same card, in the same place, shows **Restarting** running, no stall or connection-lost text is shown, and the connection's status reads "Restarting for upgrade…"

#### Scenario: Card survives the reconnect

- **WHEN** the connection returns and the workspace is replaced on the new connection
- **THEN** the same progress card is still shown

#### Scenario: Reloaded mid-upgrade

- **WHEN** the device that started the upgrade reloads its document while the server is restarting
- **THEN** once the connection identifies the server, the progress card is shown again naming the same target version and mode

#### Scenario: Progress on another device

- **WHEN** one device starts an upgrade while a second is attached to the same server
- **THEN** the second device shows the same modal progress card from **Installing** onwards, offers no upgrade action, and removes the card when the upgrade ends, leaving the outcome in its Notifications list

#### Scenario: Success

- **WHEN** the connection returns and the status reports the completed move
- **THEN** the progress card shows every step done and names `5.2.0`, the warning icon is gone, and the Notifications list holds one entry saying the server is now on `5.2.0`

#### Scenario: Rolled back

- **WHEN** the connection returns and the status reports a rollback
- **THEN** the progress card marks **Running 5.2.0** failed with the reason and says `5.1.1` is running again, the Notifications list holds one matching entry, and the warning icon remains

#### Scenario: Back on the old version without an outcome

- **WHEN** the connection returns, the status reports no upgrade, and the server still runs `5.1.1`
- **THEN** the progress card marks **Running 5.2.0** failed, saying the server is still on `5.1.1`

#### Scenario: Back on the target with an outcome already seen

- **GIVEN** a device reopened during an upgrade it started, and the success outcome was already seen before the window closed
- **WHEN** the connection returns, reporting that outcome and running `5.2.0`
- **THEN** every step is done, and the card is not left waiting on **Running 5.2.0**

#### Scenario: Back but silent

- **WHEN** the connection returns and no upgrade status arrives before the reconnect deadline
- **THEN** the progress card marks **Running 5.2.0** failed, saying the server did not report how the upgrade ended

#### Scenario: Back as an incompatible server

- **WHEN** the connection returns and the server is one this client cannot speak to
- **THEN** the progress card marks **Running 5.2.0** failed with the explanation of which side needs updating

#### Scenario: Server does not come back

- **WHEN** no status arrives from the server within the reconnect deadline
- **THEN** the progress card marks **Restarting** failed, saying the server did not come back, the Notifications list holds one entry saying so, and the window keeps its ordinary offline presentation

#### Scenario: Nothing beneath the card is usable

- **WHEN** the card is shown while the upgrade runs
- **THEN** the workspace beneath it cannot be used and the card offers no way to dismiss it

#### Scenario: Closing the finished card

- **WHEN** the upgrade has ended and the user closes the card on the device that started it
- **THEN** the card is gone and the Notifications entry remains until dismissed

### Requirement: The progress card follows one attempt by id

Against a server advertising `server.upgrade.attempts`, a device SHALL follow an upgrade as that server's attempt, identified by its attempt id. The device that starts it SHALL choose a request id, remember it with the target and mode before sending, and send it with the start. It SHALL follow the attempt carrying that request id, whether or not the start reply arrives. Any other device SHALL follow a pending attempt it reads from the server. A device that reloads its document SHALL follow the same attempt.

#### Scenario: Reply lost to the restart

- **WHEN** the phone sends a start with request id `r1` and the connection drops before the reply arrives
- **THEN** on reconnect the phone follows the attempt carrying `r1`, at whatever stage or ending it has reached

#### Scenario: Reopened during the attempt

- **WHEN** the phone's app is closed and reopened while the attempt is at stage `finishing`
- **THEN** the card is shown for the same attempt with **Running** running

#### Scenario: Ended before the reply

- **WHEN** the attempt has already ended by the time the start reply is handled
- **THEN** the card shows that ending and is not reopened as pending

### Requirement: The card's steps come from the attempt

A followed attempt's steps SHALL come from its stage and the connection's phase:

- `requested`: **Starting the upgrade** running;
- `installing`: **Installing** running;
- connection down: **Restarting** running;
- `finishing`: **Running** running.

#### Scenario: Confirming shows the first step

- **WHEN** the user confirms and the server accepts at stage `requested`
- **THEN** the card lists **Starting the upgrade** running, and **Installing 5.2.0**, **Restarting**, and **Running 5.2.0** waiting

#### Scenario: Helper starts

- **WHEN** the attempt moves to `installing`
- **THEN** **Starting the upgrade** is done and **Installing 5.2.0** is running

### Requirement: A followed attempt ends on its own ending

A followed attempt SHALL end on the attempt's own ending, as the server reports it:

- succeeded: every step done;
- unchanged: every step done, saying the server was already on that release;
- rolled back: **Running** failed with the reason and the restored release;
- failed: the step the attempt was in failed, with the reason.

The connection-level endings SHALL also end it:

- the server stays offline through the reconnect deadline, or the connection layer stops trying: **Restarting** failed, saying the server did not come back. A later return SHALL NOT reopen the card;
- the server returns advertising attempts and no matching attempt has been received for the pending start request when the reconnect deadline expires: **Starting the upgrade** failed, saying the server did not report an upgrade attempt. The card can be closed. A later ending alone SHALL NOT reopen it. A pending attempt published after the deadline SHALL be followed as an observed attempt;
- the server returns as one this client cannot speak to: **Running** failed with the connection's explanation.

An ending of another attempt SHALL NOT end a followed attempt. The client SHALL NOT decide an ending from the version the server runs or from times. Each ending SHALL be told once in the Notifications list.

#### Scenario: Already current

- **WHEN** a phone confirms an upgrade and the server's helper finds nothing to install
- **THEN** the card ends with every step done, saying the server was already on that release, without waiting for any deadline

#### Scenario: Success

- **WHEN** the attempt ends as succeeded on `5.2.0`
- **THEN** every step is done, the warning icon is gone, and the Notifications list holds one entry saying the server is now on `5.2.0`

#### Scenario: Rolled back

- **WHEN** the attempt ends as rolled back
- **THEN** the card marks **Running 5.2.0** failed with the reason and says `5.1.1` is running again

#### Scenario: Helper never starts

- **WHEN** the attempt ends as failed because the upgrader did not start
- **THEN** **Starting the upgrade** is failed with the reason and the command to run

#### Scenario: Server does not come back

- **WHEN** the server stays offline through the reconnect deadline
- **THEN** **Restarting** is failed, saying the server did not come back, the Notifications list holds one entry, and the window keeps its ordinary offline presentation

#### Scenario: Server comes back without the requested attempt

- **WHEN** a connection drops while sending a start request, the server returns advertising attempts, and the client has received no matching attempt by the reconnect deadline
- **THEN** **Starting the upgrade** is failed, the Notifications list holds one entry explaining that the server did not report an upgrade attempt, and the card can be closed
- **AND** a later connection loss is not reported as part of that upgrade

#### Scenario: A late attempt is reported

- **WHEN** the server publishes an ending for the original request after the device has ended its wait and closed the failed card
- **THEN** the card stays closed and the ending adds no notice

#### Scenario: Back as an incompatible server

- **WHEN** the connection returns and the server is one this client cannot speak to
- **THEN** **Running 5.2.0** is failed with the explanation of which side needs updating

### Requirement: Following an upgrade on a server without attempts

Against a server that does not advertise `server.upgrade.attempts`, a device SHALL follow the upgrade from the start reply and the status's in-progress state. It SHALL end it on the first of these:

- the status reports success, or the server returns running the target version: every step done;
- the status reports a rollback: **Running** failed with the reason;
- the server returns running the version it ran before, without an outcome stamped after the start: **Running** failed, saying it is still on that version;
- the server returns and says nothing of its upgrade before the reconnect deadline: **Running** failed;
- the connection-level endings above.

Every state SHALL reach an ending within the reconnect deadline once the server has returned. When a followed attempt's server returns without advertising `server.upgrade.attempts`, these rules SHALL apply from then on.

#### Scenario: Server without attempts upgrades

- **WHEN** a device upgrades a server that does not advertise `server.upgrade.attempts` from `5.1.1` to `5.2.0`, and it returns running `5.2.0`
- **THEN** every step is done

#### Scenario: Upgraded into a server with attempts

- **WHEN** an upgrade begun on a server without `server.upgrade.attempts` installs a release that advertises it, and the server returns with no attempt and the upgrade's outcome in its status
- **THEN** the card ends by these rules with that outcome, and the next upgrade of that server is followed by its attempt

#### Scenario: Installed back to a server without attempts

- **WHEN** a followed install-latest attempt moves the server to a release that does not advertise `server.upgrade.attempts`, and it returns running that release
- **THEN** the card ends by these rules and does not wait for an attempt id

### Requirement: Desktop clipboard reads need a paste gesture

Desktop SHALL answer a server UI document's terminal clipboard read only within two seconds of a paste gesture the Electron main process observed in that document's focused window. A paste gesture SHALL be the platform's paste shortcut, Edit › Paste, or the first click after the person opens a context menu the page draws in that window. A context menu Desktop draws SHALL arm none. Each gesture SHALL permit one read; a refused read SHALL reveal nothing. Copied file parts SHALL need only the token that document's own permitted upload read received.

#### Scenario: Page script reads without a paste

- **WHEN** a server UI document asks for the clipboard while the person has made no paste gesture in its window
- **THEN** the host refuses the read and returns no clipboard text, file names or image data

#### Scenario: Paste shortcut

- **WHEN** the person presses the platform's paste shortcut in a focused terminal of a Desktop window: Cmd+V, Cmd+Shift+V or Ctrl+Shift+V on macOS; Ctrl+V, Ctrl+Shift+V, Meta+V or Shift+Insert elsewhere
- **THEN** the document's clipboard read for that paste succeeds and its contents are pasted

#### Scenario: A key that is not the platform's paste

- **WHEN** the person presses Ctrl+V on macOS, or any key that is not a paste shortcut, and the document then asks for the clipboard
- **THEN** the host refuses the read

#### Scenario: Context menu Paste

- **WHEN** the person right-clicks (or Control-clicks on macOS) a Desktop terminal and chooses Paste
- **THEN** the clipboard read for that paste succeeds and its contents are pasted

#### Scenario: A menu Desktop draws

- **WHEN** the person right-clicks a text field, uses or dismisses the native context menu, and then clicks in the page
- **THEN** the click permits no clipboard read

#### Scenario: One read per gesture

- **WHEN** a document has completed the read for one paste gesture and asks again without another gesture
- **THEN** the host refuses the second read

#### Scenario: Gesture has expired

- **WHEN** a document asks for the clipboard more than two seconds after the last paste gesture in its window
- **THEN** the host refuses the read

#### Scenario: Edit menu Paste

- **WHEN** the person chooses Edit › Paste while a Desktop terminal is focused
- **THEN** the clipboard read for that paste succeeds and its contents are pasted

#### Scenario: Copied file parts after a permitted read

- **WHEN** a permitted upload read listed copied files and the document reads their parts with its token
- **THEN** the parts are returned without a further gesture

#### Scenario: Copied file parts after the document is replaced

- **WHEN** a document reloads, navigates or is replaced, and presents a copied-files token its predecessor received
- **THEN** the host refuses the file part read

#### Scenario: Window is not focused

- **WHEN** a document asks for the clipboard while its window is not focused
- **THEN** the host refuses the read, even if a paste gesture was made before the window lost focus

#### Scenario: Another window's paste

- **WHEN** the person pastes in one Desktop window and a document in another window asks for the clipboard
- **THEN** the host refuses the other document's read

### Requirement: A failed connection attempt is retried on a fresh endpoint

Every connection attempt of a window SHALL end by a deadline. An attempt that fails, or gets no answer in time, SHALL show its error, and SHALL offer Retry unless the failure needs another action such as pairing again or updating. Unless only a person can resolve the failure, a further attempt SHALL be scheduled with bounded backoff. Each further attempt of a Desktop window SHALL ask for a fresh byte endpoint and SHALL NOT reuse the one whose attempt failed.

#### Scenario: Server never answers the first hello

- **WHEN** a Local window's first connection attempt gets no answer before its deadline
- **THEN** the window shows the error and Retry
- **AND** the next automatic attempt uses a fresh endpoint and connects

#### Scenario: Repeated failures

- **WHEN** several attempts of a Desktop window fail in a row
- **THEN** each further attempt asks for a fresh endpoint

#### Scenario: Failure only a person can resolve

- **WHEN** an attempt fails because the device must be paired again
- **THEN** no further attempt is scheduled and the window offers that action
