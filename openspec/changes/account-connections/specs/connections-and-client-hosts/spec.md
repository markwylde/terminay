## MODIFIED Requirements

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

### Requirement: Connections and client hosts non-goals

There SHALL be no browser-owned Local Terminay server, no required account, no connection list readable by a hosted service, no silent exposure of an embedded Local server, no arbitrary remote JavaScript with Electron or Node privileges, no requirement that browser UI use native popup windows, no independently versioned full workspace application at `app.terminay.com`, no renderer-selected `mode=electron` or equivalent privilege switch, and no Desktop feature client or persisted workspace mirror used to translate between server application versions.

#### Scenario: No cloud-synchronized connection list

- **WHEN** a user who is not signed in adds a connection on one device
- **THEN** it is stored host-locally and nothing about it leaves the device

#### Scenario: No translation layer between versions

- **WHEN** a host connects to a server whose protocol the bundle's client cannot satisfy
- **THEN** the connection is reported incompatible and the host holds no feature client or persisted workspace mirror to translate application versions

### Requirement: Manager is not part of the credential path

The manager SHALL NOT participate in approval or match-code display and SHALL never receive a session's connection ticket, terminal data, or workspace data. The only ticket the manager SHALL receive is one issued to its own summary connection, which it SHALL spend there and never store. For a signed-in user the manager SHALL decrypt server invites and hand each one to its own session origin, SHALL accept from a paired session frame a fresh invite to that frame's own server, and SHALL take no other part in enrolment. A missing or revoked device identity SHALL request a newly generated pairing URL, unless no identity is vaulted and a live invite for that server is synced to the signed-in user. The saved manager profile SHALL remain until the user chooses **Forget**.

#### Scenario: Manager never sees the PIN or ticket

- **WHEN** enrollment or reconnect runs in a framed session
- **THEN** the manager receives no match code, approval decision, connection ticket, terminal data, or workspace data

#### Scenario: Revoked identity requests re-pairing

- **WHEN** the device identity is missing or revoked
- **THEN** a newly generated pairing URL is requested and the saved profile is retained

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
