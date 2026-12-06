## MODIFIED Requirements

### Requirement: Install layout

The CLI SHALL install each server version under `<prefix>/versions/<version-or-revision>/` and SHALL point `<prefix>/current` at the active version through an atomically replaced symbolic link. `<prefix>` SHALL be `/opt/terminay` for system scope and `~/.local/share/terminay` for user scope. When locating an installed server, the CLI SHALL resolve the system-scope layout — the prefix, its versions directory and current link, its units, its environment file, its install record, and its default data root — under the root named by `TERMINAY_SYSTEM_ROOT` when that value is an absolute path and the user the command runs as is not root, and under `/` otherwise. A system root supplied by the caller SHALL take precedence over the environment. An empty or relative `TERMINAY_SYSTEM_ROOT` SHALL be treated as unset. A command that changes a service's state SHALL refuse a root relocated by the environment and SHALL name the variable, because it would read one installation and drive the machine's real unit. Installed versions SHALL be immutable after verification; the CLI SHALL never edit files inside a versioned directory.

#### Scenario: Fresh install

- **WHEN** a version is installed for the first time
- **THEN** its files sit under `versions/<version>` and `current` points at that directory

#### Scenario: Versioned directory is immutable

- **WHEN** configuration changes after install
- **THEN** only files outside `versions/` change

#### Scenario: Default system root

- **WHEN** `TERMINAY_SYSTEM_ROOT` is unset
- **THEN** the system-scope layout is rooted at `/`

#### Scenario: Relocated system root

- **WHEN** `TERMINAY_SYSTEM_ROOT` is an absolute path, the user the command runs as is not root, and a system-scope install is recorded under that root
- **THEN** a command that locates an installation finds and uses that installation
- **AND** an installation rooted at `/` is not consulted

#### Scenario: A caller-supplied root wins

- **WHEN** a root is supplied to the resolver and `TERMINAY_SYSTEM_ROOT` names a different root
- **THEN** the caller-supplied root is the one resolved

#### Scenario: Empty or relative value is unset

- **WHEN** `TERMINAY_SYSTEM_ROOT` is empty or does not name an absolute path
- **THEN** the value is treated as unset and the system-scope layout is rooted at `/`

#### Scenario: Root ignores the override

- **WHEN** `TERMINAY_SYSTEM_ROOT` names a directory and the user the command runs as is root
- **THEN** the CLI resolves the system-scope layout under `/`
- **AND** the named directory is not consulted

#### Scenario: A state-changing command refuses a relocated root

- **WHEN** `start`, `stop`, `upgrade`, `uninstall`, or `reset-identity` runs with `TERMINAY_SYSTEM_ROOT` set to an absolute directory and the user the command runs as is not root
- **THEN** the command refuses, names the variable, and exits non-zero
- **AND** reads no installation and drives no unit

#### Scenario: A check may inspect a relocated root

- **WHEN** `upgrade --check` runs with `TERMINAY_SYSTEM_ROOT` set to an absolute directory and the user the command runs as is not root
- **THEN** it describes the installation under that root
- **AND** it is not refused
