## ADDED Requirements

### Requirement: Checkpoint size is bounded without losing the terminal

An authoritative checkpoint SHALL fit its serialized size limit by keeping the current screen and giving up the oldest scrollback first. If the screen alone does not fit, the previous checkpoint SHALL remain until a later state fits. An oversized serialized state SHALL NOT make a terminal's presentation, or its session holder's, permanently unavailable, and SHALL NOT stop the canonical emulator consuming output or answering presentation reads.

#### Scenario: Large truecolor output

- **WHEN** a terminal prints truecolor output whose serialized state with all retained scrollback exceeds the checkpoint size limit
- **THEN** a fresh attach receives a checkpoint within the limit that shows the current screen, with the oldest scrollback omitted

#### Scenario: Presentation reads continue

- **WHEN** a terminal's serialized state has exceeded the checkpoint size limit
- **THEN** reading its presentation and its bracketed-paste mode still succeed, and later output is still consumed

#### Scenario: Trimmed checkpoint keeps screen state

- **WHEN** a checkpoint omits scrollback to fit while a program has the alternate screen and mouse tracking enabled
- **THEN** the checkpoint still restores the alternate screen and the program's mouse tracking mode and encoding

#### Scenario: Screen alone too large

- **WHEN** even the current screen without scrollback exceeds the checkpoint size limit
- **THEN** the authority keeps its previous checkpoint and tail without serializing again on every output event, and once a later state fits, fresh attaches receive a current checkpoint again

#### Scenario: Session holder after large output

- **WHEN** a held terminal prints output whose serialized state exceeds the checkpoint size limit and a server later attaches
- **THEN** the holder supplies a presentation recovery within the limit showing the current screen

#### Scenario: Clearing after an oversized state

- **WHEN** a terminal whose state exceeded the checkpoint size limit clears its screen and scrollback
- **THEN** a fresh attach receives a current checkpoint of the cleared screen
