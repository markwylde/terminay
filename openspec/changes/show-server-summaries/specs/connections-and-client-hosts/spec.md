## MODIFIED Requirements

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

### Requirement: Manager is not part of the credential path

The manager SHALL NOT participate in approval or match-code display and SHALL never receive a session's connection ticket, terminal data, or workspace data. The only ticket the manager SHALL receive is one issued to its own summary connection, which it SHALL spend there and never store. For a signed-in user the manager SHALL decrypt server invites and hand each one to its own session origin, SHALL accept from a paired session frame a fresh invite to that frame's own server, and SHALL take no other part in enrolment. A missing or revoked device identity SHALL request a newly generated pairing URL, unless no identity is vaulted and a live invite for that server is synced to the signed-in user. The saved manager profile SHALL remain until the user chooses **Forget**.

#### Scenario: Manager never sees the PIN or ticket

- **WHEN** enrollment or reconnect runs in a framed session
- **THEN** the manager receives no match code, approval decision, connection ticket, terminal data, or workspace data

#### Scenario: Revoked identity requests re-pairing

- **WHEN** the device identity is missing or revoked
- **THEN** a newly generated pairing URL is requested and the saved profile is retained

### Requirement: Bundle content stays out of the manager origin

The stable session origin of a browser session's primary connection SHALL install that server's bounded workspace bundle after authentication. Bundle bytes, feature frames, pairing fragments, PINs, and a session's connection tickets SHALL never enter the manager origin. Framed-session device credentials SHALL enter only the origin-keyed vault. `app.terminay.com` SHALL be the stable connection manager, and the primary connection's verified bundle SHALL render the workspace at its stable session origin. An attached server SHALL contribute no bundle bytes to any origin.

#### Scenario: Manager origin holds no bundle bytes

- **WHEN** a framed session installs a server bundle
- **THEN** the bytes are handled at the session origin and never enter the manager origin

#### Scenario: Attached server ships no bundle

- **WHEN** a server is attached to a framed session
- **THEN** it supplies a transport only and no bundle bytes are transferred for it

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
