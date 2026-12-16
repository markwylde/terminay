## ADDED Requirements

### Requirement: A recorded event is written without a disk flush

Recording an event SHALL append it to the already open cast without flushing it to stable storage, reopening it, or rewriting the metadata sidecar. An active recording's cast flush and sidecar rewrite SHALL run behind the shared ramp. Finalizing SHALL flush the cast, write the final sidecar and stop the ramp. Reads of an active recording SHALL report its live metadata.

#### Scenario: A burst of output while recording
- **WHEN** a recorded terminal produces many output chunks in quick succession
- **THEN** the cast is not reopened, and the burst causes at most one cast flush and one sidecar rewrite
- **AND** every chunk is in the cast as one complete event, in order

#### Scenario: Input, resize and marker events
- **WHEN** input, resize and marker events are recorded in quick succession
- **THEN** none of them flushes the cast or rewrites the sidecar

#### Scenario: The sidecar catches up while recording
- **WHEN** a burst of events ends and the recording keeps running
- **THEN** the sidecar records the burst's final counts at the end of the ramp interval

#### Scenario: Live counts while the sidecar trails
- **WHEN** the recordings list or one recording is read during a burst
- **THEN** it reports the recording's live event count and state

#### Scenario: The recording ends after a burst
- **WHEN** a recording is stopped after a burst of output
- **THEN** the cast is flushed to stable storage, it holds every event, and the sidecar records the final event count, cast size and state
- **AND** nothing rewrites the sidecar after that

#### Scenario: A cast write fails
- **WHEN** appending an event to the cast fails
- **THEN** the cast's writer is closed, the recording is marked failed, and later events for that terminal write nothing
