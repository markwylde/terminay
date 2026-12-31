## MODIFIED Requirements

### Requirement: Writer integrity

The writer SHALL emit complete newline-delimited JSON records, SHALL serialize concurrent writes, and SHALL NEVER leave a partially interleaved event. Timestamps SHALL be monotonic within one recording. Each serialized event, including its terminating newline, SHALL fit within the server's maximum replay chunk size. Splitting event data across records SHALL preserve every character in order. The records for one event SHALL be consecutive and share its timestamp.

#### Scenario: Concurrent events
- **WHEN** output, input, and resize events arrive concurrently
- **THEN** writes are serialized into complete newline-delimited records with monotonic timestamps and no interleaving

#### Scenario: PTY output expands during JSON encoding
- **WHEN** a terminal emits a 48 KiB block of zero bytes followed by `done` before recording stops
- **THEN** replay at the maximum chunk size reaches the end of the cast and concatenated output matches the original bytes through `done`

### Requirement: A recorded event is written without a disk flush

Recording an event SHALL append it to the already open cast without flushing it, reopening it, or rewriting the metadata sidecar. An active recording's cast flush and sidecar rewrite SHALL run behind the shared ramp, except that the first captured input SHALL be written at once. Finalizing SHALL flush the cast, write the final sidecar and stop the ramp. Reads of an active recording SHALL report its live metadata, and restart recovery SHALL take its counts from the cast.

#### Scenario: A burst of output while recording
- **WHEN** a recorded terminal produces many output chunks in quick succession
- **THEN** the cast is not reopened, and the burst causes at most one cast flush and one sidecar rewrite
- **AND** every chunk is in the cast in order, as one complete event when it fits and as consecutive complete events when it requires splitting

#### Scenario: Input, resize and marker events
- **WHEN** input, resize and marker events are recorded in quick succession after the first captured input
- **THEN** the burst causes at most one cast flush and one sidecar rewrite

#### Scenario: The first captured input
- **WHEN** a recording captures its first input while the ramp is holding sidecar writes
- **THEN** the sidecar records that input was captured at once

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

#### Scenario: The cast cannot be flushed or was removed
- **WHEN** the cast fails to flush, or the file at its path is no longer the one being written
- **THEN** the recording ends failed, not completed

#### Scenario: Restart after a crash
- **WHEN** the server restarts and finds a recording still marked recording whose sidecar trails its cast
- **THEN** the recording is marked interrupted with the cast's event count, size, final dimensions and whether input was captured
