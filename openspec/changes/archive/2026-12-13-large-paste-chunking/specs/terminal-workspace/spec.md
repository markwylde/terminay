## MODIFIED Requirements

### Requirement: Chunked clipboard paste with visible progress

Clipboard text larger than one bounded chunk SHALL be sent in ordered, bounded chunks, whichever route the paste took: the paste shortcut, a Desktop paste, or a browser's native paste event, which the terminal claims for its own paste path. The terminal SHALL advance the paste one delivered chunk per render frame so its compact indicator reports the actual delivered-byte percentage, and SHALL NOT complete merely because the browser or transport has buffered the remainder. The indicator SHALL include a Stop control that prevents unsent clipboard chunks from reaching the PTY while leaving bytes already accepted by the transport untouched.

#### Scenario: Large paste

- **WHEN** pasted clipboard text is larger than one bounded chunk
- **THEN** it is sent in ordered bounded chunks, one delivered chunk per render frame
- **AND** the indicator reports the actual delivered-byte percentage and does not complete on transport buffering alone

#### Scenario: Paste larger than one encoded command but within the pending-input bound

- **WHEN** the user pastes about 55 KB of text into a terminal
- **THEN** every terminal write is at most one bounded chunk and the whole text reaches the PTY once, in order
- **AND** the terminal stays attached and reports no error

#### Scenario: Native browser paste

- **WHEN** a browser client receives a native paste event carrying 70 KB of clipboard text for a terminal
- **THEN** the terminal claims the event and sends the text once through its paste path, in ordered bounded chunks with visible progress
- **AND** no input is discarded and no overflow notice is shown

#### Scenario: Native browser paste of an image

- **WHEN** a browser client's native paste event carries an image and no text
- **THEN** the terminal keeps its image paste behaviour and sends no text

#### Scenario: Stopping a paste

- **WHEN** the user activates the paste indicator's Stop control
- **THEN** unsent clipboard chunks do not reach the PTY
- **AND** bytes already accepted by the transport are left untouched
- **AND** a bracketed paste that had started is closed before any later input, so later keys are not read as pasted text

### Requirement: Bounded and visible pending input

Pending keyboard and clipboard input SHALL have aggregate bounds. Overflow SHALL be visible and SHALL pause input until acknowledged with control available. Unsent successors SHALL be discarded rather than silently truncating a command. No terminal write SHALL exceed one bounded chunk, sized so its encoded `terminal.input` command fits the default protocol header limit. Large pastes, and any single admitted text input larger than one bounded chunk, SHALL deliver Unicode-safe ordered chunks ahead of later input and release retained capacity on completion, cancellation, or discard.

#### Scenario: Keyboard queue fills

- **WHEN** delayed delivery exhausts the terminal's pending keyboard-input bound
- **THEN** the terminal reports the refusal visibly, discards pending unsent input, and requires acknowledgement of the interruption before more input

#### Scenario: Paste capacity fills

- **WHEN** a paste exceeds the aggregate retained clipboard capacity
- **THEN** it is refused visibly rather than retained without a bound or silently truncated

#### Scenario: One oversized text input

- **WHEN** one text input larger than a bounded chunk is admitted for a terminal outside the paste path
- **THEN** it reaches the PTY in ordered, Unicode-safe bounded chunks, before input admitted after it
- **AND** the terminal stays attached, and a paste's Stop control does not cancel it

#### Scenario: One oversized binary input

- **WHEN** one binary input larger than a bounded chunk is admitted
- **THEN** it reaches the PTY in ordered bounded chunks if it fits the pending keyboard-input bound
- **AND** otherwise it is refused visibly as a whole, with no part of it sent

#### Scenario: Competing production sources

- **WHEN** interactive input, a macro, dictation, an automation, or an app-window message is admitted for one terminal
- **THEN** all sources use the same bounded per-session queue with their existing authorization
