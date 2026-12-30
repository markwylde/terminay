## ADDED Requirements

### Requirement: Interrupted bracketed paste closes before later input

When the PTY accepts the opening of a chunked bracketed paste, the server SHALL close the paste before delivering subsequent unrelated input if the original close has not reached the PTY. Input authorization and the order of accepted PTY writes SHALL apply to recovery. A continued paste SHALL keep its accepted chunk order across an attachment replacement. Dropped paste chunks SHALL NOT be replayed after an uncertain write outcome.

#### Scenario: Overflow after a paste opens

- **WHEN** pending input overflows during a bracketed paste and the user continues typing after acknowledging the interruption
- **THEN** the PTY receives the closing marker before the new keystrokes and receives none of the dropped chunks

#### Scenario: Reconnect after the write result is lost

- **WHEN** the result for a paste write is lost during an attachment replacement and the user resumes input
- **THEN** the PTY receives the closing marker before new input if the paste is open
- **AND** if the PTY already accepted the closing marker it receives no duplicate marker

#### Scenario: Control moves to another device

- **WHEN** a different device takes control and sends input after the PTY accepted the opening of a paste from the prior controller
- **THEN** the server delivers the closing marker before the new controller's input

#### Scenario: A paste continues normally

- **WHEN** confirmed chunks from a bracketed paste continue to arrive in order from the same panel after an attachment replacement
- **THEN** the PTY receives the remaining chunks and the original closing marker once

#### Scenario: No bracketed paste is open

- **WHEN** the user resumes input after a plain paste was interrupted, a bracketed paste was dropped before delivery, or a bracketed paste finished
- **THEN** the PTY receives the new input without a synthesized marker
