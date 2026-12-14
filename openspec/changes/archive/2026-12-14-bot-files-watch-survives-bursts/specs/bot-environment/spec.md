## ADDED Requirements

### Requirement: A Files watch survives bursts of changes

A folder watch in Files, and the watch behind the Memories tab, SHALL keep delivering changes however many changes happen at once in the watched folder. While a change is waiting to be delivered, further changes SHALL join it rather than queue behind it, so a burst never ends the watch.

#### Scenario: A burst of changes in Files

- **WHEN** a `git checkout` in a folder open in Files changes hundreds of files at once
- **THEN** the folder's listing updates, and a file the bot writes there afterwards appears without the user reloading

#### Scenario: A burst of memories

- **WHEN** the bot writes many memories at once while the Memories tab is open
- **THEN** the tab updates, and a memory the bot writes afterwards appears without the user reloading

### Requirement: An ended Files watch is watched again

When the helper ends a folder watch in Files while the helper keeps running, the server SHALL end that watch's stream rather than leave it open and silent. The Files view SHALL then watch the folder again and read it again. The Memories watch SHALL likewise be watched again on the server, which then tells the Memories tab that memories changed.

#### Scenario: The helper ends a Files watch

- **WHEN** the helper ends the watch of a folder open in Files
- **THEN** the folder is watched and read again, and a later change in it appears without the user reloading

#### Scenario: The helper ends the Memories watch

- **WHEN** the helper ends the watch behind an open Memories tab
- **THEN** memories are watched again, the tab reads them again, and a memory the bot writes afterwards appears without the user reloading

### Requirement: A Files watch stops being watched again when it cannot stay up

Watching an ended Files or Memories watch again SHALL stop when it fails, or after five ends in a row with no change between them. A delivered change SHALL restart that count. The last listing SHALL stay shown. A watch its viewer stopped, or whose view closed, SHALL NOT be watched again.

#### Scenario: Watching again fails

- **WHEN** a folder open in Files is deleted, so its watch ends and watching it again fails
- **THEN** no further watch is attempted and the last listing stays shown

#### Scenario: A watch that keeps ending

- **WHEN** a folder's watch ends five times in a row with no change delivered in between
- **THEN** it is not watched again

#### Scenario: Stopping a watch

- **WHEN** the user leaves a folder in Files
- **THEN** its watch stops and is not watched again
