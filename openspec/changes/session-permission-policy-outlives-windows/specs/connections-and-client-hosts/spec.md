## ADDED Requirements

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
