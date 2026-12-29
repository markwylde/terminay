## MODIFIED Requirements

### Requirement: POSIX discovery and fallback order

Terminay SHALL try the account's configured login shell, an absolute `SHELL`,
then entries from `/etc/shells`. Each candidate MUST exist and be executable.
The inherited environment alone does not identify the account default. The
macOS fallbacks are zsh, bash, then sh. The Linux fallbacks are bash, zsh, then
sh. Terminay SHALL deduplicate candidates by canonical path and retain the
first usable spelling for launch.

#### Scenario: No configured login shell is usable

- **WHEN** neither the account login shell, an absolute `SHELL` value, nor an
  `/etc/shells` entry is usable on macOS
- **THEN** zsh, bash, and sh are tried in that order and each candidate must
  exist and be executable

#### Scenario: Duplicate paths collapse

- **WHEN** discovery finds the same executable through different path spellings
- **THEN** discovery returns one candidate with the first usable path in
  discovery order

#### Scenario: Configured login shell selects a mode by name

- **WHEN** the server account's configured login shell is an `rbash` symlink
  to Bash and a terminal uses System default
- **THEN** the shell launches using the configured `rbash` path and runs in
  restricted mode, and the discovered profile is named `rbash`

### Requirement: Launch targets

A launch target SHALL be one of `system`, resolved from the server account at
launch time, `executable`, containing a native executable path or a
platform-valid executable name, or `wsl`, containing a Windows Subsystem for
Linux distribution and optional shell path. The WSL target's fields MUST NOT be
encoded into one command string. On POSIX, an executable target configured with
an absolute path SHALL launch with that path after validation.

#### Scenario: Executable target

- **WHEN** a profile uses an `executable` target
- **THEN** the server validates that native executable path or platform-valid
  name before spawn

#### Scenario: POSIX executable symlink

- **WHEN** a selected profile has an absolute POSIX executable path that is a
  symlink
- **THEN** the server spawns the shell using that path so the alias determines
  the invocation name

#### Scenario: WSL target stays structured

- **WHEN** a profile uses a `wsl` target
- **THEN** the distribution and optional shell path remain separate structured
  fields, so spaces and command arguments cannot alter the selected distribution

### Requirement: System default platform policy

The reserved System default profile SHALL follow the server host's platform
policy. On macOS it SHALL launch a supported POSIX account shell as a login
shell, matching a normal terminal login and allowing the user's login startup
files to establish `PATH` and related command-discovery environment. This policy
MUST NOT inspect or hard-code installed tool paths. An explicit custom profile's
Shell default mode SHALL remain the selected shell's unmodified default
behaviour.

#### Scenario: macOS default gives a login shell

- **WHEN** a macOS user whose account shell is zsh creates a terminal with
  default settings
- **THEN** an interactive login zsh starts in the project or inherited working
  directory, with the login-file environment available for discovering
  user-installed commands

#### Scenario: macOS default uses a login shell through a symlink

- **WHEN** System default selects a configured macOS shell path that is a
  symlink to a supported shell
- **THEN** the server launches the symlink path using the supported shell
  family's login argument

#### Scenario: Custom profile is not silently upgraded to login

- **WHEN** a custom profile uses Shell default mode
- **THEN** the selected shell runs with its unmodified default behaviour
