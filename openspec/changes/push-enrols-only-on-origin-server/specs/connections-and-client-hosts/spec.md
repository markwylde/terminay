## ADDED Requirements

### Requirement: Push enrolment stays with the framed session's server

A framed session's push enrolment, its withdrawal, and the window's visibility SHALL go only to the window's primary connection, the server whose session origin the manager framed, and only when that server offers push. They SHALL NOT go to an attached server, and activating another server's tab SHALL neither enrol nor withdraw push on any connection.

#### Scenario: A tab of an attached server is active

- **WHEN** a PWA session on server A has server B attached, both offer push, and the user activates a tab of B
- **THEN** A's routing id, key and token are sent only to A, and B receives no push operation

#### Scenario: Visibility changes while an attached server's tab is active

- **WHEN** a tab of attached server B is active and the window is hidden and shown again
- **THEN** each visibility change is reported to A and not to B

#### Scenario: Notifications turned off while an attached server's tab is active

- **WHEN** a tab of attached server B is active and the user turns notifications off for A in the manager
- **THEN** the withdrawal is sent only to A, and B's own enrolment is untouched

#### Scenario: Switching tabs across servers and back

- **WHEN** the user activates a tab of B and then a tab of A again
- **THEN** no push operation is sent to either server because of the switch

#### Scenario: Only the attached server offers push

- **WHEN** a PWA session's primary server does not offer push and an attached server does
- **THEN** no push operation is sent to any server

### Requirement: The manager's count and banners stay with the framed session's server

A framed session SHALL report a notification count to the manager only while the window works in its primary server, and that count SHALL be the primary's. A banner target the manager hands the session SHALL be resolved among the primary server's terminals only: while another server's tab is active, the window SHALL return to the primary server and select the terminal there.

#### Scenario: Count while an attached server's tab is active

- **WHEN** a tab of attached server B is active and B's notification count changes
- **THEN** no count is reported to the manager, and A's count slot keeps A's last count

#### Scenario: Opening a banner while an attached server's tab is active

- **WHEN** a tab of attached server B is active and the user opens a banner from A
- **THEN** the window returns to A and selects that terminal of A, and no terminal of B is selected even if B has a terminal with the same project and session identifiers
