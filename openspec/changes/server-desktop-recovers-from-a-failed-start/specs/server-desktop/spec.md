## ADDED Requirements

### Requirement: A failed start is started again only when a client asks

When the desktop's start has failed, the client's retry SHALL turn the desktop on. Turning on a desktop whose supervisor has given up SHALL stop that supervisor and start a fresh one. Asking for the desktop's status SHALL NOT start the desktop again, so a start that keeps failing does not repeat without a client asking.

#### Scenario: Try again after a failed start

- **WHEN** the desktop is `failed` because its display server did not start, and a user presses **Try again**
- **THEN** the server stops the supervisor that gave up, starts a new one, and reports `setting-up` and then `ready`, or `failed` with the new attempt's reason

#### Scenario: Status does not restart a failed desktop

- **WHEN** a client asks for the status of a `failed` desktop
- **THEN** the status is `failed` with its reason, and no new supervisor or display server is started

#### Scenario: Turning on a running desktop changes nothing

- **WHEN** a client turns on a desktop that is `ready`
- **THEN** the same supervisor and display keep running

### Requirement: A failed start names its cause

When the display server does not start, the `failed` reason SHALL say why: the display server's last output, or how it exited, when it exited; the time it was given, when it did not answer; or the error that stopped the server from waiting for it. The desktop SHALL start on a host that cannot give the server a file-system watch.

#### Scenario: No file-system watch is left

- **WHEN** the server account has used every inotify instance and the desktop starts
- **THEN** the desktop reaches `ready` as it does on any other host

#### Scenario: The display server exits at once

- **WHEN** the display server exits before its sockets appear
- **THEN** the reason quotes the display server's last output, or its exit status when it printed nothing

### Requirement: The authority cookie follows the display number

Before it starts the display server, the server SHALL make sure the cookie file holds the desktop's cookie for the display number in use. When the display number differs from the one the cookie was written for, the server SHALL write the same cookie for the new number. The file SHALL stay readable only by the server account.

#### Scenario: The remembered display number is taken

- **WHEN** the desktop last ran on `:765`, that number now belongs to another display, and the desktop starts on `:786`
- **THEN** the cookie file holds the same cookie for `:786`, and the session's programs open on `:786`

### Requirement: A removed data directory is never recreated by the desktop

The desktop's supervisor SHALL create only its own directory and SHALL NOT create that directory's parents. A supervisor that starts after the server's data directory was removed SHALL fail to start rather than recreate it.

#### Scenario: Data directory removed before the supervisor starts

- **WHEN** the server's data directory is removed after the supervisor is spawned and before it starts
- **THEN** the supervisor exits with an error and the data directory does not exist again
