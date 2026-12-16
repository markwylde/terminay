## MODIFIED Requirements

### Requirement: Auxiliary windows reserve the macOS traffic-light band only while it is shown

On macOS, a native auxiliary window, including Settings and the Performance Log, SHALL keep its header below the traffic lights while they are shown, and that header SHALL move the window when dragged. While the window is full screen, when macOS hides the traffic lights, it SHALL NOT reserve that band, and SHALL reserve it again when the window leaves full screen. On Linux and Windows, where a native auxiliary window has an ordinary frame, it SHALL NOT reserve the band.

#### Scenario: Settings in full screen

- **WHEN** Settings is full screen on macOS
- **THEN** its sidebar and content headers start at the top of the window with no empty band above them

#### Scenario: Settings leaves full screen

- **WHEN** Settings leaves full screen on macOS
- **THEN** its headers sit below the traffic lights again

#### Scenario: Performance Log on macOS

- **WHEN** the Performance Log window is open on macOS and not full screen
- **THEN** its title starts below the traffic lights
- **AND** dragging its header moves the window

#### Scenario: Framed window on Linux or Windows

- **WHEN** the Performance Log window is open on Linux or Windows
- **THEN** its header starts at the top of the window with no empty band above it
