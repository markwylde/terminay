## MODIFIED Requirements

### Requirement: Framed session presentation and permissions

The PWA SHALL show at most one framed session; opening another connection SHALL replace that iframe. Clipboard and microphone messages SHALL require a user gesture in the manager or in the iframe surface that requested them. The iframe `allow` list MAY include clipboard and microphone and SHALL NOT include camera; camera SHALL stay on the manager for QR scan. The manager SHALL pin the titlebar and session iframe to the visual viewport while text is being edited in the session, including when the iOS keyboard is visible, and to fill its own page from the top otherwise, without using the browser's visual viewport figures. A newly loaded session SHALL count as not editing until the user touches a text field in it. The manager SHALL send its own layout geometry to the session only while the session asks for it. The session iframe SHALL be presented with the iframe below the titlebar and the workspace inside it not adding `env(safe-area-inset-top)` again. Session and workspace script SHALL NOT assign `window.top` or use `target="_top"`; `target="_blank"` MAY open a first-party tab.

#### Scenario: One framed session at a time

- **WHEN** the user opens another connection while a session is framed
- **THEN** the existing iframe is replaced

#### Scenario: Camera stays on the manager

- **WHEN** a framed session requests camera access
- **THEN** it is not granted through the iframe `allow` list, and QR scanning happens on the manager

#### Scenario: Viewport pinning with the iOS keyboard

- **WHEN** the iOS software keyboard is visible over a framed session
- **THEN** the titlebar and session iframe stay pinned to the visual viewport

#### Scenario: A stale viewport offset

- **WHEN** no text is being edited and the browser still reports a visual viewport offset
- **THEN** the session iframe starts at the top of the page

#### Scenario: Manager geometry is requested

- **WHEN** the framed session has not asked for layout geometry, or has withdrawn its request
- **THEN** the manager sends none

### Requirement: Closed framed-host message schema

The framed host SHALL use one closed, origin-checked `postMessage` schema for device credentials, server invites, clipboard, microphone, notifications, shell control, layout geometry, and connection control. Layout geometry SHALL be bounded numbers and booleans only. Connection control SHALL be limited to listing saved connection profiles with status, opening a connection and transferring an opaque byte endpoint, closing a connection, and status notifications for open connections. It SHALL NOT proxy WebRTC, workspace frames, or generic storage. The manager SHALL key vault entries only by `event.origin` and SHALL clone a credential only into the iframe that matches that origin, and SHALL never hand a credential for one origin to the code of another. Structured clone SHALL keep the key non-extractable. The manager SHALL deliver a server invite only to the iframe whose `event.origin` is the session origin inside that invite's record, only when that iframe asks for a credential and none is vaulted, and SHALL accept back only a successor's id, private key, and expiry, for an invite it handed to that same iframe and has not yet had answered. It SHALL keep every other field of the record as it was. The account key SHALL never cross the schema. The manager SHALL never sign for a session frame. The session SHALL speak to `parent` only when `parent.origin` is `https://app.terminay.com` and SHALL ignore any other embedder.

#### Scenario: Vault entry is origin-keyed

- **WHEN** a session iframe requests a device credential
- **THEN** the manager resolves the vault slot only from `event.origin` and clones only into the matching iframe
- **AND** an iframe cannot name another origin's slot

#### Scenario: Session ignores foreign embedders

- **WHEN** a session document is embedded by an origin other than `https://app.terminay.com`
- **THEN** it posts nothing to `parent` and ignores that embedder

#### Scenario: Manager never signs

- **WHEN** a session's challenge must be signed
- **THEN** the session iframe signs it and the manager does not

#### Scenario: Open returns bytes, not credentials

- **WHEN** the framed session sends an open-connection message for a saved server
- **THEN** the manager transfers an opaque byte endpoint and sends status updates, and no credential, ticket, or WebRTC state crosses the schema

#### Scenario: Invite reaches only its own origin

- **WHEN** a session iframe asks for a credential, holds none, and a synced record exists for a different origin
- **THEN** the manager answers that no credential exists and delivers no invite

#### Scenario: Session frame tries to rewrite a record

- **WHEN** a session iframe returns a successor that names a server, origin, or host key, or returns one it was not handed an invite for
- **THEN** the manager drops the message and no record changes
