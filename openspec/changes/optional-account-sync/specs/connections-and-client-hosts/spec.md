## MODIFIED Requirements

### Requirement: Connections and client hosts non-goals

There SHALL be no browser-owned Local Terminay server, no required account, no connection list readable by a hosted service, no silent exposure of an embedded Local server, no arbitrary remote JavaScript with Electron or Node privileges, no requirement that browser UI use native popup windows, no independently versioned full workspace application at `app.terminay.com`, no renderer-selected `mode=electron` or equivalent privilege switch, and no Desktop feature client or persisted workspace mirror used to translate between server application versions.

#### Scenario: No cloud-synchronized connection list

- **WHEN** a user adds a connection on one device and has not chosen to sync that server
- **THEN** it is stored host-locally and nothing about it leaves the device

#### Scenario: No translation layer between versions

- **WHEN** a host connects to a server whose protocol the bundle's client cannot satisfy
- **THEN** the connection is reported incompatible and the host holds no feature client or persisted workspace mirror to translate application versions

### Requirement: Manager is not part of the credential path

The manager SHALL NOT participate in approval or match-code display and SHALL never receive the connection ticket, terminal data, or workspace data. For a signed-in user the manager SHALL decrypt server invites and hand each one to its own session origin, and SHALL take no other part in enrolment. A missing or revoked device identity SHALL request a newly generated pairing URL, unless no identity is vaulted and a live invite for that server is synced to the signed-in user. The saved manager profile SHALL remain until the user chooses **Forget**.

#### Scenario: Manager never sees the PIN or ticket

- **WHEN** enrollment or reconnect runs in a framed session
- **THEN** the manager receives no match code, approval decision, connection ticket, terminal data, or workspace data

#### Scenario: Revoked identity requests re-pairing

- **WHEN** the device identity is missing or revoked
- **THEN** a newly generated pairing URL is requested and the saved profile is retained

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

### Requirement: Web host storage split

The web host SHALL store bookmark metadata in `localStorage` or an equivalent browser store, and framed-session device credentials in manager-origin IndexedDB. For a signed-in user it SHALL also store there the account subject and display name, a refresh token, a key check value, and the label and origin of each synced server, and SHALL store no account key or invite. The non-extractable browser device key for a framed PWA session SHALL live in that manager vault, while a first-party session document SHALL store its key in IndexedDB and WebCrypto on the exact server session origin. The connection host SHALL NOT read terminal output, project names, paths, PINs, or workspace data, and MAY clone a vaulted device key only into the session iframe whose origin matches the vault slot.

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
- **THEN** it finds no `account` capability, receives no account change or synced entry, and the main process refuses the request

#### Scenario: Compromised renderer accepts a changed key

- **WHEN** a renderer asks to accept a changed account key
- **THEN** the host asks the user in its own dialog before anything is encrypted under that key
