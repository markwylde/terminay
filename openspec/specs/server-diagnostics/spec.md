# server-diagnostics Specification

## Purpose

Define the one switch that turns a server's diagnostics on, what the server and its browser clients record while it is on, and the limits on what a record may hold.

## Requirements

### Requirement: One diagnostics switch per server

Every Terminay Server, the embedded Local server included, SHALL hold one `diagnostics.enabled` server setting that is off by default and SHALL advertise the `server-diagnostics.v1` capability. Any client that may change the server's settings SHALL be able to change it, and a change SHALL take effect without a restart. MCP callers SHALL NOT read or change it.

#### Scenario: Default

- **WHEN** a server starts with no stored setting
- **THEN** diagnostics are off, no diagnostics file is written and no measurement is taken

#### Scenario: Turned on from another device

- **WHEN** a phone connected to the server turns diagnostics on
- **THEN** the server starts recording and every connected client learns of the change

#### Scenario: Turned off

- **WHEN** diagnostics are turned off
- **THEN** the server records nothing further and clients stop collecting

### Requirement: Server diagnostics log

While diagnostics are on, the server SHALL write JSON Lines records to a diagnostics folder it owns: `diagnostics` in a standalone server's data folder, or Desktop's own application log for Local, under that log's rotation, retention and Clear. It SHALL record its own process CPU, memory and event-loop delay and its terminal count when diagnostics start and when a client connects or leaves, at most once a minute and never on a timer. The log SHALL be bounded in size, SHALL be readable only by the server's user where the platform supports it, SHALL remove records older than 24 hours as it writes, whenever the switch changes and whenever the server starts, and SHALL never be uploaded. A failed write SHALL NOT affect the server.

#### Scenario: A client connects

- **WHEN** diagnostics are on and a client connects after a minute without a measurement
- **THEN** one performance record is written with no title, command, path, address or client identity

#### Scenario: Size bound

- **WHEN** the log reaches its size bound
- **THEN** the oldest records are removed and the bound holds

#### Scenario: The folder cannot be written

- **WHEN** a record cannot be written
- **THEN** terminals and connections carry on unaffected

### Requirement: Clients report layout only while diagnostics are on

A workspace in a browser host SHALL, while its session server's diagnostics are on, report its layout to that server when diagnostics turn on or the page loads, when its viewport, orientation, visibility, text focus or connection changes, and when the user taps. A report SHALL hold only bounded numbers, booleans and fixed names: viewport size, offset and scale, scroll position, safe-area inset, whether text is being edited, a tap's position and whether it landed on a control, and the same geometry from a framing manager. A tap on a text field, an on-screen key or a server desktop SHALL NOT be reported. While diagnostics are off the workspace SHALL install no layout or tap listener and send nothing.

#### Scenario: Viewport moves

- **WHEN** diagnostics are on and the visual viewport is resized or scrolled
- **THEN** one report for that frame carries the new geometry

#### Scenario: Turned on while the page is already wrong

- **WHEN** diagnostics are turned on from another device and nothing on the phone moves
- **THEN** the phone sends one report of its layout as it stands

#### Scenario: Typing

- **WHEN** the user taps a text field or an on-screen key
- **THEN** no tap is reported

#### Scenario: Diagnostics are off

- **WHEN** the session server's diagnostics are off
- **THEN** no layout listener is installed and no report is sent

### Requirement: The server bounds what clients report

The server SHALL accept a layout report only while its diagnostics are on, SHALL validate it against the closed shape, dropping unknown fields and refusing malformed ones, and SHALL bound the reports it records per connection per minute, recording how many it dropped. It SHALL identify the reporting client only by a label that does not outlive the connection.

#### Scenario: Report while off

- **WHEN** a client sends a report while diagnostics are off
- **THEN** nothing is recorded

#### Scenario: Free text in a report

- **WHEN** a report carries an unknown field holding text
- **THEN** the text is not recorded

#### Scenario: Flood

- **WHEN** one connection exceeds its reports for a minute
- **THEN** the excess is not recorded and one record states how many were dropped
