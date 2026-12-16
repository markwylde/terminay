## MODIFIED Requirements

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

### Requirement: Pending approval surface

While a device awaits approval, the exposure surface in Remote control, the Pair device dialog, and the standalone CLI SHALL show the requested device name and the five-character match code with **Approve** and **Deny**. Desktop SHALL also raise a native notification naming the device so the administrator notices a request made while the dialog is closed. Approve and Deny SHALL act only on the exact pending request they were rendered for; a request that expired or was replaced SHALL show as such rather than approving a different one.

#### Scenario: Approval from the notification

- **WHEN** the administrator activates the pending-approval notification
- **THEN** Remote control opens on the pending request with its match code and controls

#### Scenario: Stale approval is inert

- **WHEN** the administrator approves a request that has already expired
- **THEN** nothing is enrolled and the surface reports the request expired
