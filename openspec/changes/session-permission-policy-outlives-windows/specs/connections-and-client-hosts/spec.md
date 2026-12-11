## ADDED Requirements

### Requirement: A session's permission policy outlives its windows

Each Electron session hosting a Terminay window SHALL hold one permission policy, installed before any window on it loads server-provided code. The policy SHALL decide each permission check and request by the requesting window: it SHALL allow only a trusted application window's audio-only capture, for dictation, and deny everything else. Opening, binding, or closing a window SHALL NOT remove or replace its session's policy.

#### Scenario: Closing a window leaves the shared session denying permissions

- **WHEN** Settings and the main workspace window share a session, and Settings is closed
- **THEN** the main window's camera, microphone, geolocation, notification, and clipboard-read checks and requests are still denied

#### Scenario: Dictation keeps its audio allowance while a window is bound

- **WHEN** the main window is bound to its server UI and dictation requests audio-only capture from it
- **THEN** the request is allowed, and the same request from another window on that session is denied

#### Scenario: A window on an unsecured session is denied after it closes

- **WHEN** a server UI window is bound on a session no other window has secured, and that window is later closed
- **THEN** its session denies every permission check and request, both while the window is open and after it closes
