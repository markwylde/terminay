## MODIFIED Requirements

### Requirement: Remote access indicator

The right side of the status bar SHALL show the remote access state of the active tab's server, always in words with a status dot that repeats them. When the server is the Desktop Local server and it is not exposed, the dot SHALL be an outlined neutral dot and the label SHALL read **Not exposed**; this normal state SHALL NOT use red. When the server is exposed, or is not the Desktop Local server, and there are no active remote connections, the dot SHALL be grey and the label SHALL read **No devices**. When at least one remote connection is active the dot SHALL be blue, the indicator SHALL show one device icon per connection, up to a small fixed maximum, and a count label such as `2 devices`. A server that is not the Desktop Local server SHALL never show the not-exposed state. It SHALL NOT repeat the server name, which the header connections control already shows. Activating the indicator SHALL open the connection menu, and it SHALL carry an accessible name and tooltip that state the exposure state and the connection count.

#### Scenario: Local server not exposed

- **WHEN** the active tab's server is the Desktop Local server and it is not exposed
- **THEN** the dot is an outlined neutral dot, not red, no device icons are shown, and the label reads **Not exposed**

#### Scenario: Exposed with no connections

- **WHEN** the active tab's server is exposed and has no active remote connections
- **THEN** the dot is grey, no device icons are shown, and the label reads **No devices**

#### Scenario: Another server with no connections

- **WHEN** the active tab's server is not the Desktop Local server and has no active remote connections
- **THEN** the dot is grey and the label reads **No devices**

#### Scenario: Devices connected

- **WHEN** two remote devices are connected to the active tab's server
- **THEN** the dot is blue and the indicator shows two device icons and `2 devices`

#### Scenario: Indicator opens the connection menu

- **WHEN** the user activates the remote access indicator
- **THEN** the connection menu opens
