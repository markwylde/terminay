## MODIFIED Requirements

### Requirement: Finalization and interruption

Explicit terminal close, server shutdown, host quit, recording stop, and fatal writer error SHALL all finalize with an accurate state. A fatal writer error SHALL close and remove the active writer while retaining its visible failed state. Client disconnect, reload, window close, or view movement SHALL NOT finalize an active recording. A server restart SHALL mark an unfinalized recording interrupted and SHALL preserve its valid events. A graceful host quit SHALL finalize every recording that is still being written as interrupted and SHALL flush its buffered events to the cast before the host exits. A terminal the quit ends, or one that cannot be reattached, SHALL finalize its recording as interrupted; a terminal that exits on its own SHALL keep its completed state. A failure to finalize one recording SHALL be reported and SHALL NOT prevent the remaining recordings or the rest of shutdown from being finalized.

#### Scenario: Server shutdown
- **WHEN** the server shuts down with active recordings
- **THEN** each finalizes with an accurate state rather than corrupting the cast

#### Scenario: Graceful host quit with an active recording
- **WHEN** the host quits gracefully while a recording is still being written
- **THEN** the recording is finalized as interrupted and its last buffered events are flushed to the cast

#### Scenario: Quit and End Terminals
- **WHEN** the host quits, ending its terminals, and the quit kills a terminal's shell
- **THEN** that terminal's recording is finalized as interrupted

#### Scenario: Terminal exits on its own
- **WHEN** a terminal exits on its own while recording
- **THEN** its recording is finalized as completed rather than interrupted

#### Scenario: One recording fails to finalize
- **WHEN** finalizing one recording fails during shutdown
- **THEN** the failure is reported and the remaining recordings and shutdown steps are still finalized

#### Scenario: Server restart with an unfinalized recording
- **WHEN** the server restarts after an unclean stop
- **THEN** the unfinalized recording is marked interrupted and its valid events are preserved

#### Scenario: Client-side lifecycle events
- **WHEN** a client disconnects, reloads, closes a window, or moves a view
- **THEN** the active recording is not finalized
