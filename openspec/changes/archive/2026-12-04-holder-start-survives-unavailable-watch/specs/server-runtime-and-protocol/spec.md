## ADDED Requirements

### Requirement: A session holder launch does not depend on watching the holder directory

A session holder launch SHALL settle on what the holder does: ready once its record is in place, failed when its process exits or cannot be started first, or abandoned when the caller or server leaves. Being unable to watch the holder directory, whether the watch cannot be opened or fails after opening, SHALL NOT fail the launch, add a time limit to it, or keep it from settling once the record is in place.

#### Scenario: File watches are exhausted when a terminal starts

- **WHEN** the server launches a session holder and opening a watch on the holder directory fails with EMFILE or ENOSPC
- **THEN** the launch succeeds once the holder's record is in place
- **AND** the terminal starts

#### Scenario: The watch fails after it opened

- **WHEN** the watch on the holder directory reports an error while a holder is starting
- **THEN** the launch is not failed and succeeds once the holder's record is in place

#### Scenario: A holder exits while the directory cannot be watched

- **WHEN** the holder directory cannot be watched and the launched holder exits before it is ready
- **THEN** the launch fails with the holder's exit status, as it does when the directory is watched

#### Scenario: A launch is abandoned while the directory cannot be watched

- **WHEN** the holder directory cannot be watched and the caller abandons the launch before the holder is ready
- **THEN** the launch fails with the caller's reason and the holder it started is ended
