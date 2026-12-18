## ADDED Requirements

### Requirement: A checkpoint replaces the display it restores into

A terminal display SHALL restore every presentation checkpoint it receives into a blank emulator, with no escape sequence pending and the cursor visible, at the checkpoint's grid. Its screen, scrollback, active buffer, modes, cursor visibility and mouse state SHALL then be those the checkpoint was serialized from, and nothing it showed before SHALL remain. Output resumed without a checkpoint SHALL continue from the display's existing state.

#### Scenario: Recovery after a refused resume

- **WHEN** a terminal printed more while hidden than its resume can carry, the server refuses the resume, and the display recovers onto a fresh presentation
- **THEN** the display shows exactly the checkpoint's screen, with no text from the screen it showed before, including on the line its cursor was on

#### Scenario: Fresh presentation after an earlier refusal

- **WHEN** a display whose last resume was refused is shown again, reconnected, or retried, and receives a checkpoint
- **THEN** the display shows exactly the checkpoint's screen

#### Scenario: Checkpoint at a different grid

- **WHEN** a display showing an older screen receives a checkpoint taken at a different grid
- **THEN** the checkpoint is restored at its own grid with no older content in any cell, before the display fits its viewport

#### Scenario: Old display on the alternate screen

- **WHEN** a display whose program had switched to the alternate screen receives a checkpoint of the normal screen
- **THEN** the display is on the normal screen and shows the checkpoint's content

#### Scenario: Old stream cut inside an escape sequence

- **WHEN** a display's last output ended inside a CSI, OSC or DCS sequence and it then receives a checkpoint
- **THEN** the whole checkpoint is restored, with no character of it consumed by the unfinished sequence

#### Scenario: Old program hid the cursor

- **WHEN** a display whose program hid the cursor receives a checkpoint taken with the cursor visible
- **THEN** the restored display shows the cursor

#### Scenario: Missed output resumes without a checkpoint

- **WHEN** a hidden terminal is shown again and the server sends only the output it missed
- **THEN** the display applies that output to the screen it already shows, without being cleared
