# shell-profiles-and-terminal-launch Specification

## Purpose

Launch every terminal from a server-owned shell profile through one canonical
launch policy that resolves the program, arguments, environment, and working
directory on the server that owns the project, so startup, new-project,
new-tab, split, Desktop, browser, local, and remote creation all pass the same
boundary.

## Requirements

### Requirement: Single launch boundary for every creation route

Every terminal SHALL be launched from a server-owned shell profile and one
canonical launch policy. A profile SHALL describe the program, arguments,
environment, and presentation of a shell; the launch policy SHALL select the
profile and working directory from explicit, project, and server defaults.
Startup, new-project, new-tab, split, Desktop, browser, local, and remote
creation SHALL all resolve through this same boundary.

#### Scenario: All creation routes agree

- **WHEN** a terminal is created at app startup, for a new project, as a new
  tab, as a split, or through a one-off profile launch, on Desktop or in a
  browser
- **THEN** the same profile and working-directory resolver produces its launch

#### Scenario: Changes apply only to new terminals

- **WHEN** a profile or working-directory default changes
- **THEN** only terminals created after the change are affected, and no existing
  session's shell or working directory changes

### Requirement: Profile catalogue composition

The profile catalogue SHALL contain one reserved, undeletable **System default**
profile, read-only profiles discovered from the server operating system, and
durable custom profiles created or copied by the user. System default SHALL
require no configuration. Named custom profiles SHALL be supported.

#### Scenario: System default cannot be deleted

- **WHEN** the user attempts to delete the reserved System default profile
- **THEN** the deletion is rejected

#### Scenario: Zero-configuration launch

- **WHEN** no profile has been configured
- **THEN** terminals launch from System default without further configuration

### Requirement: Profile identity and fields

Every profile SHALL have a stable opaque id, a unique display name, a launch
target, an ordered argument array, a startup mode, an environment overlay, and
optional terminal icon and colour metadata. Renaming or restyling a profile MUST
NOT change its identity. User-facing order SHALL be durable. The server SHALL assign a distinct opaque
ID for each accepted create. A retained retry on the same connection SHALL
return the original ID.

#### Scenario: Rename preserves identity

- **WHEN** a custom profile is renamed or its icon or colour changes
- **THEN** its opaque id is unchanged and existing references still resolve

#### Scenario: Duplicate display name

- **WHEN** a profile is saved with a display name already in use
- **THEN** validation reports the duplicate name inline and the record is not
  persisted

#### Scenario: A connection retries a profile create

- **WHEN** a connection retries its retained profile create with the same command ID and contents
- **THEN** the response returns the original profile ID and the catalogue contains one new profile

### Requirement: Startup modes and argument handling

The startup mode SHALL be **Shell default**, **Login**, or **Non-login**. Shell
default SHALL use the selected shell's normal interactive PTY behaviour. Login
and non-login SHALL be translated only for shells whose semantics Terminay
knows; an unsupported combination SHALL be rejected rather than receiving a
guessed flag. Additional arguments SHALL remain an array and SHALL be passed
directly to the program without shell parsing, interpolation, or command-string
execution.

#### Scenario: Unsupported startup mode

- **WHEN** a login or non-login mode is selected for a shell whose semantics
  Terminay does not know
- **THEN** the combination is rejected and no guessed flag is passed

#### Scenario: Arguments are not shell-parsed

- **WHEN** an argument contains spaces, quotes, or shell metacharacters
- **THEN** it is passed to the program as one array element without parsing,
  interpolation, or command-string execution

### Requirement: WSL profile constraints

A WSL profile SHALL name an explicit Linux shell before it can use startup mode,
arguments, or an environment overlay. Terminay SHALL translate the structured
WSL target without treating arguments as an implicit Linux command. Windows
environment keys SHALL be compared case-insensitively, and `WSLENV` SHALL remain
server-managed.

#### Scenario: WSL profile without an explicit shell

- **WHEN** a WSL profile names no Linux shell and sets a startup mode, arguments,
  or an environment overlay
- **THEN** the profile is rejected

#### Scenario: Windows environment key comparison

- **WHEN** an overlay key differs only by case from an existing Windows
  environment key
- **THEN** the keys are treated as the same variable

### Requirement: Server-supplied terminal capability variables

Every PTY SHALL receive `TERM=xterm-256color` and `COLORTERM=truecolor` from the
server launch resolver rather than inheriting the environment of the process
which started Terminay. WSL launches SHALL propagate both values explicitly
through `WSLENV`. Every xterm-backed host SHALL advertise `COLORTERM=truecolor`
in the canonical launch environment.

#### Scenario: Consistent colour capability across routes

- **WHEN** the initial terminal and a later terminal created through
  `terminal.create` both start
- **THEN** each exposes the same `TERM` and `COLORTERM` capability to child
  programs, and creation route and attachment timing do not change ANSI
  background or true-colour rendering

#### Scenario: WSL propagation

- **WHEN** a WSL profile launches
- **THEN** `TERM` and `COLORTERM` are propagated explicitly through `WSLENV`

### Requirement: Environment overlay semantics and protected variables

An environment overlay SHALL map variable names to string values or `null`,
where `null` removes a non-protected inherited variable. It MUST NOT contain
secret references or expansion syntax. Terminay SHALL apply the host baseline
first, then the profile overlay, then server-managed terminal identity,
authorization, control, locale, and compatibility values. Profiles MUST NOT
replace or remove protected server-managed variables, including the `TERMINAY_`
namespace.

#### Scenario: Overlay attempts to override a protected variable

- **WHEN** an overlay sets or nulls a variable in the `TERMINAY_` namespace or
  another protected server-managed variable
- **THEN** the protected value is preserved and the overlay entry does not take
  effect

#### Scenario: Null removes an inherited variable

- **WHEN** an overlay maps a non-protected inherited variable to `null`
- **THEN** that variable is absent from the launched process environment

### Requirement: Profile bounds

Profiles and their fields SHALL be bounded. The server SHALL accept at most 64
durable profiles, 64 arguments per profile, and 128 environment entries per
profile, with bounded names, paths, keys, and values. One encoded profile SHALL
be at most 16 KiB and the complete durable profile configuration at most 32 KiB.
Invalid or over-budget records SHALL be reported without being persisted or
executed.

#### Scenario: Over-budget profile

- **WHEN** a profile exceeds an argument, environment-entry, or encoded-size
  bound
- **THEN** the server reports the violation and neither persists nor executes the
  record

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

### Requirement: Windows discovery and system default order

On Windows, Terminay SHALL discover PowerShell 7, Windows PowerShell, Command
Prompt, Git Bash, and installed WSL distributions when available. System default
SHALL try a validated `SHELL`, the OpenSSH `DefaultShell`, Windows PowerShell,
and `ComSpec`, in that order, and SHALL fail if none is usable. PowerShell 7
SHALL be offered when discovered but MUST NOT be silently substituted for the
operating-system default. WSL distribution identity SHALL remain structured.

#### Scenario: PowerShell 7 is offered, not substituted

- **WHEN** PowerShell 7 is discovered on Windows
- **THEN** it appears as a candidate but System default still resolves through
  the validated `SHELL`, `DefaultShell`, Windows PowerShell, `ComSpec` order

#### Scenario: No usable Windows system default

- **WHEN** none of the Windows system-default candidates is usable
- **THEN** resolution fails visibly

### Requirement: Discovered profile metadata, copying, and availability

Discovered profiles SHALL include availability and source metadata. Copying one
SHALL create an independent custom profile; otherwise it SHALL remain read-only
and MAY change with the host installation. A custom profile whose target
disappears SHALL be retained and shown as unavailable.

#### Scenario: Copying a discovered profile

- **WHEN** the user copies a discovered profile
- **THEN** an independent custom profile is created from its structured launch
  configuration

#### Scenario: Custom target disappears

- **WHEN** a custom profile's executable is removed from the host
- **THEN** the profile is retained and shown as unavailable

### Requirement: Durable defaults reference durable profiles

Runtime-only discovered profiles MAY be used for a one-off launch, but a server
or project default SHALL reference System default or a durable custom profile.
Choosing a discovered profile as a default SHALL first copy its structured
launch configuration into a custom profile.

#### Scenario: Discovered profile chosen as a default

- **WHEN** the user selects a discovered profile as the server or project
  default
- **THEN** its structured launch configuration is first copied into a custom
  profile, and the default references that custom profile

#### Scenario: One-off use of a discovered profile

- **WHEN** the user launches once from a discovered profile
- **THEN** the terminal starts and no default changes

### Requirement: Catalogue responses redact environment values

Catalogue responses SHALL contain profile summaries and environment-entry
counts, not environment values. A write-authorized detail query SHALL return one
bounded custom profile for editing. Generic settings reads and change events
SHALL also redact profile environment values, and generic settings mutation MUST
NOT modify the reserved profile subtree.

#### Scenario: Catalogue listing

- **WHEN** a client lists the profile catalogue
- **THEN** it receives summaries and environment-entry counts and no environment
  values

#### Scenario: Generic settings mutation targets the reserved subtree

- **WHEN** a generic settings mutation targets the reserved profile subtree
- **THEN** it is rejected

### Requirement: Profile resolution order for terminal creation

The server SHALL have one default shell-profile selector, initially System
default. A project MAY select its own default profile. Creating a terminal SHALL
resolve the profile in this order: an explicit existing custom or currently
discovered profile id from a user-initiated create action; the project's default
profile id; the server's default profile id; then the reserved System default
profile.

#### Scenario: Project default overrides server default

- **WHEN** a project has its own default profile and no explicit profile is
  supplied
- **THEN** the project's default is used in preference to the server default

#### Scenario: No defaults configured

- **WHEN** neither a project nor a server default is set and no explicit profile
  is supplied
- **THEN** the reserved System default profile is used

### Requirement: Create protocol accepts only a profile id

The create protocol SHALL accept only a profile id, a launcher id, and, with a launcher id, an initial prompt as launch configuration, and MUST NOT accept an executable, argument string, command, environment map, or WSL distribution supplied ad hoc by a client. The server SHALL resolve the profile id against its current authorized profile catalogue and the launcher id against its current list of available launchers. An initial prompt SHALL be treated as text for one quoted argument, never as an argument string or command.

#### Scenario: Ad-hoc launch configuration is rejected

- **WHEN** a client sends an executable, argument string, command, environment map, or
  WSL distribution in a terminal create command
- **THEN** the command is rejected

#### Scenario: A launcher id is resolved by the server

- **WHEN** a client sends a launcher id in a terminal create command
- **THEN** the server decides which executable is started, from the launcher's own resolution

#### Scenario: Initial prompt without a launcher

- **WHEN** a client sends an initial prompt without a launcher id
- **THEN** the command is rejected

### Requirement: New Terminal actions and splits

The normal **New Terminal** action SHALL use the resolved default. **New
Terminal with Profile…** SHALL provide a one-time choice without changing any
default. Split creation SHALL follow the same selection rules and MUST NOT
silently clone the running process configuration of the active terminal.

#### Scenario: One-time profile choice

- **WHEN** the user launches through **New terminal with profile…**
- **THEN** the chosen profile is used for that terminal only and no default
  changes

#### Scenario: Splitting a terminal

- **WHEN** the user splits a terminal that is running a non-default profile
- **THEN** the new terminal resolves through the normal selection order rather
  than cloning the active terminal's running process configuration

### Requirement: Referenced profile deletion and unavailable selections

Deleting a referenced custom profile SHALL be rejected with the server and
project references that must first be reassigned or cleared. Deletion SHALL
recheck those references under the server's profile-mutation lock, so a
disconnected or stale client cannot leave a dangling profile id. If a profile
becomes unavailable after selection, launch SHALL fail visibly and SHALL retain
that selection; Terminay MUST NOT silently run a different custom profile. The
System default profile MAY use its documented fallback chain.

#### Scenario: Deleting a referenced profile

- **WHEN** the user deletes a custom profile referenced by a server or project
  default
- **THEN** the deletion is rejected and the blocking references are listed for
  reassignment or clearing

#### Scenario: Selected profile becomes unavailable

- **WHEN** a selected custom profile's target is no longer available at launch
- **THEN** launch fails visibly, the selection is retained, and no other custom
  profile runs

### Requirement: New terminals start in policy

The server setting **New terminals start in** SHALL support **Current terminal
or panel** (the default), which inherits the active terminal's live working
directory, the active folder, or the containing directory of the active file in
the target project; **Project folder**, which uses the canonical root of the
target project; and **Home folder**, which uses the verified account home
reported by the server. Working-directory selection SHALL be part of the
canonical launch resolver but SHALL be configured separately from shell profiles.

#### Scenario: Current terminal or panel

- **WHEN** the policy is Current terminal or panel and a file panel is active
- **THEN** the new terminal starts in the containing directory of that file in
  the target project

#### Scenario: Home folder

- **WHEN** the policy is Home folder
- **THEN** the new terminal starts in the account home verified by the server

### Requirement: Working-directory resolution order

For the default policy, the resolver SHALL consider inputs in this order: an
explicit working directory from an authorized user action; a verified live
working directory from the active terminal, folder, or file panel; the target
project's canonical root; then the server's verified account home, only when the
project has no usable root by design. An explicitly requested missing or
non-directory path SHALL fail and MUST NOT be retargeted. A stale observed panel
working directory MAY fall through to the canonical project root. A configured
project root that has become missing or inaccessible SHALL remain a recoverable
project error and MUST NOT be silently replaced with home.

#### Scenario: Explicit path is missing

- **WHEN** an authorized action requests a working directory that does not exist
  or is not a directory
- **THEN** creation fails and the request is not retargeted to another directory

#### Scenario: Missing project root

- **WHEN** the configured project root is missing or inaccessible
- **THEN** a recoverable project error is presented and home is not substituted

#### Scenario: Stale panel cwd

- **WHEN** the observed panel working directory is stale
- **THEN** resolution falls through to the canonical project root

#### Scenario: Project opened at home

- **WHEN** a project rooted at the user's home directory creates its first and
  subsequent terminals
- **THEN** each starts in that home directory

### Requirement: Safe implicit working directories

Implicit values MUST NOT use `"."`, `process.cwd()`, an Electron application
directory, a drive root, or the filesystem root. A root directory SHALL remain
valid when the user explicitly chose it as the project root or explicit working
directory. If no safe implicit directory exists, creation SHALL fail with a
bounded actionable error.

#### Scenario: No safe implicit directory

- **WHEN** no safe implicit working directory can be resolved
- **THEN** terminal creation fails with a bounded actionable error and no
  implicit route starts at `/` or the application process directory

#### Scenario: Explicitly chosen root directory

- **WHEN** the user explicitly chose a root directory as the project root or
  explicit working directory
- **THEN** that directory remains a valid launch target

### Requirement: Project root provenance

Canonical projects SHALL retain root provenance as **explicit**, **server
default**, or **legacy unverified**. A root-like value with legacy unverified
provenance SHALL produce an `unsafe_legacy_root` error until the user confirms or
changes it. Newly selected roots SHALL be explicit, Desktop home seeds SHALL be
server defaults, and operator-supplied standalone roots SHALL be explicit.

#### Scenario: Root-like unverified value

- **WHEN** a project's root is a root-like value with legacy unverified
  provenance
- **THEN** launch produces an `unsafe_legacy_root` error until the user confirms
  or changes the root

#### Scenario: Newly selected root

- **WHEN** the user selects a project root, including a root directory
- **THEN** its provenance is explicit and launch proceeds

### Requirement: Final working-directory validation before spawn

The server SHALL validate and canonicalize the final working directory
immediately before spawn. The resolved working directory returned by terminal
creation and stored in session metadata SHALL be the exact working directory
passed to the PTY.

#### Scenario: Reported cwd matches the PTY

- **WHEN** terminal creation succeeds
- **THEN** the working directory reported in the creation result and session
  metadata is the exact one passed to the PTY

### Requirement: Canonical launch resolution snapshot

One privileged server component SHALL resolve a terminal launch into an
immutable snapshot containing the selected profile id and revision, executable
launch descriptor, argument array, working directory, environment, dimensions,
and safe presentation metadata. Every production creation route SHALL invoke
this component; renderer, Electron bootstrap, protocol adapter, and PTY service
code MUST NOT hold an independent shell or working-directory fallback list.
Resolution and spawn SHALL use one settings and workspace snapshot. A concurrent
profile, project, or settings mutation SHALL either precede that snapshot or
affect the next terminal, and MUST NOT produce a mixed launch.

#### Scenario: Concurrent mutation during launch

- **WHEN** a profile, project, or settings mutation commits while a terminal is
  being resolved and spawned
- **THEN** the launch uses one consistent snapshot and the mutation affects only
  the next terminal

#### Scenario: No independent fallback lists

- **WHEN** any production creation route runs
- **THEN** it resolves through the privileged component rather than a
  renderer, bootstrap, adapter, or PTY-service fallback list

### Requirement: Session metadata retention and environment redaction

The resolved profile identity, target summary, path quoting, working directory, and creation
time SHALL be retained as terminal-session metadata. Environment values MUST NOT
be retained in workspace snapshots, events, recordings, diagnostics, or error
reports.

#### Scenario: Session records what was resolved

- **WHEN** a profile or default changes after a session was created
- **THEN** that session's metadata still records the profile identity, target
  summary, path quoting, working directory, and creation time resolved at its creation

#### Scenario: Environment values are absent from diagnostics

- **WHEN** a diagnostic, recording, event, or error report is produced
- **THEN** it contains no launch environment values

### Requirement: Server-side authority over client-supplied launch inputs

The renderer MAY contribute active panel identity and an explicit user choice,
but the server SHALL read the authoritative project, profile, and panel records
and SHALL perform final path and executable validation. Local and remote
transports SHALL use the same command and result shape.

#### Scenario: Client asserts a panel identity

- **WHEN** the renderer supplies an active panel identity and profile choice
- **THEN** the server resolves the authoritative project, profile, and panel
  records itself and validates path and executable before spawn

### Requirement: Shell settings page

The Shell settings page SHALL begin with the server default profile and **New
terminals start in** controls. Shell profile controls SHALL use the same section
headers, grouped setting rows, inputs, buttons, spacing, colours, and responsive
behaviour as every other Settings category. The page MUST NOT repeat the
currently connected server, because all Settings are scoped to that server.
Server locality SHALL be explained only where it affects an operation, such as
executable discovery or profile validation. Profile catalogues SHALL use
contiguous grouped rows rather than visually independent dashboard cards.

#### Scenario: Default configuration needs no editing

- **WHEN** a user opens the Shell settings page without customizing anything
- **THEN** the server default profile reads System default and **New terminals
  start in** reads Current terminal or panel

#### Scenario: Catalogue presentation

- **WHEN** the profile catalogue is rendered
- **THEN** it uses contiguous grouped Settings rows, not independent dashboard
  cards

### Requirement: Profile manager and editor

The profile manager SHALL list System default, discovered profiles, and custom
profiles with availability, where a discovered profile came from in plain words,
and default or project-use status. Users
SHALL be able to create, copy, rename, reorder, edit, validate, and delete
custom profiles. The editor SHALL expose target, startup mode, ordered
arguments, environment variables, icon, and colour without requiring JSON or a
quoted command line. Advanced fields SHALL be visually separated and SHALL
explain that profiles can execute programs on the connected server.

#### Scenario: Editing without JSON

- **WHEN** the user edits a custom profile
- **THEN** target, startup mode, ordered arguments, environment variables, icon,
  and colour are editable through fields, with no JSON or quoted command line
  required

#### Scenario: Advanced fields carry a warning

- **WHEN** advanced profile fields are shown
- **THEN** they are visually separated and explain that profiles can execute
  programs on the connected server

### Requirement: Default selectors and discovered-profile actions

Default selectors SHALL contain only System default and durable custom profiles.
A discovered profile MUST NOT be stored directly as a server or project default.
In Shell settings a discovered profile SHALL offer **Use once** and **Copy to
custom profile**. The server default selector SHALL explain that a discovery
must be copied to a custom profile before it can become the default.

#### Scenario: Launch a discovered shell from Shell settings

- **WHEN** the user chooses **Use once** with the workspace's active, started project on the server shown in Settings
- **THEN** one terminal launches on the shown server with the chosen shell in that project using the normal working-directory policy, and the profile catalogue and server and project defaults remain unchanged

#### Scenario: No active project on the Settings server

- **WHEN** the workspace's active project is absent, belongs to another server, or awaits its start choice
- **THEN** **Use once** is unavailable and the page explains how to open or finish starting a project on the shown server

#### Scenario: A one-time launch is refused

- **WHEN** the shown server refuses the one-time launch
- **THEN** Shell settings shows an inline launch error and leaves the profile catalogue and defaults unchanged

#### Scenario: Discovered profile in a default selector

- **WHEN** the user views a default selector before saving a discovered shell as a custom profile
- **THEN** the discovery is absent from the selector, and a saved copy appears as an independent, selectable custom profile

### Requirement: Settings clarity, accessibility, and validation

The UI SHALL clearly identify the server whose profiles are being edited and
MUST NOT imply that a profile is shared across Local and remote connections.
Changes SHALL be revisioned, conflict-aware, keyboard accessible, searchable,
and announced to assistive technology. Validation SHALL report unavailable
targets, duplicate names, unsupported modes, invalid environment keys, and
referenced-profile deletion conflicts inline.

#### Scenario: Invalid environment key

- **WHEN** the user enters an invalid environment key
- **THEN** an inline validation message identifies the field

#### Scenario: Concurrent edit conflict

- **WHEN** a profile change is submitted against a stale revision
- **THEN** the conflict is reported rather than silently overwriting

### Requirement: Ownership of profile and launch persistence

Profiles, server default selection, profile order, and working-directory policy
SHALL be server-owned revisioned settings. Project default profile ids SHALL be
server-owned project state because they affect every client opening a terminal
in that project. Discovered candidates and availability SHALL be runtime
capabilities and MUST NOT be durable configuration.

#### Scenario: Project default visible to every client

- **WHEN** a project's default profile id is set from one client
- **THEN** every client opening a terminal in that project resolves the same
  default

#### Scenario: Discovery results are not persisted

- **WHEN** discovery runs
- **THEN** its candidates and availability are returned as runtime capability
  data and not written to durable configuration

### Requirement: Legacy shell settings migration

Migration from legacy `shell.program`, `shell.startupMode`, and
`shell.extraArgs` SHALL be idempotent. An empty program, automatic mode, and
empty arguments SHALL become System default with no custom profile. Any legacy
override SHALL become one deterministic **Migrated shell** profile, targeting
System default when the program was empty or the configured executable
otherwise. The existing argument parser SHALL convert the legacy string once
into an ordered argument array, and the migrated profile SHALL become the server
default. A value that cannot be represented safely SHALL be retained as an
unavailable migrated profile requiring review, and MUST NOT be discarded or
executed differently. Migration SHALL advance the settings schema, create the
repository's recoverable backup, preserve unrelated settings and revisions, and
produce the same result when retried.

#### Scenario: No legacy override present

- **WHEN** the legacy program is empty, the mode is automatic, and arguments are
  empty
- **THEN** the result is System default with no custom profile

#### Scenario: Legacy override becomes a Migrated shell profile

- **WHEN** a legacy shell override exists
- **THEN** one deterministic **Migrated shell** profile is created from it, its
  legacy argument string is parsed once into an ordered array, and it becomes
  the server default

#### Scenario: Unsafe legacy value

- **WHEN** a legacy value cannot be represented safely
- **THEN** it is retained as an unavailable migrated profile requiring review

#### Scenario: Retried migration

- **WHEN** migration runs again
- **THEN** it produces the same result, preserves unrelated settings and
  revisions, and leaves the recoverable backup intact

### Requirement: Resetting shell profiles

Resetting shell profiles SHALL restore only System default and the default
working-directory policy. It MUST NOT terminate or recreate existing terminals.

#### Scenario: Reset with live terminals

- **WHEN** the user resets shell profiles while terminals are running
- **THEN** System default and the default working-directory policy are restored
  and no running terminal is terminated or recreated

### Requirement: Privileged profile configuration authority

Creating or editing a profile SHALL be privileged server configuration with the
same write authorization as other server settings. Selecting a profile for one
terminal MUST NOT grant permission to create or edit profiles. Executable,
distribution, working-directory, argument, and environment validation SHALL
occur on the server machine.

#### Scenario: Launch-only authority

- **WHEN** a client authorized only to create terminals attempts to create or
  edit a profile
- **THEN** the mutation is rejected

#### Scenario: Forged identity cannot widen scope

- **WHEN** a client asserts an identity or scope it does not hold
- **THEN** validation on the server machine rejects the profile mutation

### Requirement: Profiles contain no secrets or executable script

Profiles MUST NOT contain vault values, secret interpolation, shell command
strings, startup scripts, or arbitrary pre-launch commands. Errors and audit
records MAY identify the profile and invalid field but MUST NOT include
environment values, control tokens, or raw provider or process output.

#### Scenario: Secret reference in a profile

- **WHEN** a profile field contains a secret reference or expansion syntax
- **THEN** it is rejected

#### Scenario: Audit record contents

- **WHEN** a profile error or audit record is written
- **THEN** it names the profile and invalid field and contains no environment
  values, control tokens, or raw provider or process output

### Requirement: Launch failure behaviour

An unavailable target, invalid working directory, unsupported startup mode,
invalid WSL distribution, or PTY spawn failure SHALL leave no live session and
no durable terminal panel. The client SHALL receive a bounded error code and
actionable message. Profile validation SHALL be advisory; launch SHALL always
validate again to cover host changes and races.

#### Scenario: PTY spawn fails

- **WHEN** the PTY fails to spawn
- **THEN** no live session and no durable terminal panel remain, and the client
  receives a bounded error code with an actionable message

#### Scenario: Host changes after validation

- **WHEN** a profile validated successfully but its target changed before launch
- **THEN** launch validates again and fails visibly

### Requirement: Shell profile non-goals

Terminay MUST NOT synchronize profiles between different Terminay Servers,
import shell profiles from another terminal application's private format,
persist environment values in terminal or recording metadata, run arbitrary
pre-launch or post-launch hooks from a profile, or change the shell or working
directory of an already running terminal.

#### Scenario: Profiles are not shared across servers

- **WHEN** the user connects to a second Terminay Server
- **THEN** that server's own profile catalogue is presented and no profile is
  synchronized between servers

#### Scenario: Running terminal is unchanged

- **WHEN** a profile or working-directory setting changes while a terminal runs
- **THEN** that terminal's shell and working directory are unchanged

### Requirement: Server-scoped catalogues and defaults

Shell catalogue, System default, account home, executable validation, startup
mode, working directory, and launch environment SHALL resolve against the server
that owns the project. Shell-profile catalogues SHALL belong to one Terminay
Server. A client connected to another server SHALL see that server's catalogues
and MUST NOT send a local executable path as another server's default.

#### Scenario: Server profiles resolve normally

- **WHEN** a terminal is created in a project
- **THEN** the owning server's profiles resolve normally

#### Scenario: Cross-host boundary cannot be widened

- **WHEN** a remote client attempts to select a local-only profile
- **THEN** the request is rejected and its server, project, and session scope is
  unchanged, including across reconnect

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

### Requirement: Shell discovery

Discovery SHALL execute on the server and SHALL return capability data rather
than persisted settings. Refreshing discovery MAY add, remove, or mark candidates
unavailable without rewriting a custom profile or changing the selected default.

#### Scenario: Refresh does not rewrite configuration

- **WHEN** discovery is refreshed and a candidate disappears
- **THEN** custom profiles and the selected default are unchanged and the
  candidate is marked unavailable

#### Scenario: Discovery lists only the PTY host's profiles

- **WHEN** discovery runs for a Linux, macOS, Windows native, or Windows WSL
  server
- **THEN** only profiles available on the machine that will run the PTY are
  exposed

### Requirement: Shell profiles surface selects a server

The shell-profiles surface SHALL carry a server selector listing every attached
connection, defaulting to the server that owns the active project tab. It SHALL
present the catalogue, System default, and discovered shells of exactly the
selected server, and SHALL NEVER combine two servers' catalogues into one list.
An executable path validated for one server SHALL NEVER be offered as another
server's profile.

#### Scenario: Default selection

- **WHEN** the user opens shell profiles while a project of an attached server is
  active
- **THEN** the selector starts on that server and shows that server's catalogue

#### Scenario: Catalogues are not merged

- **WHEN** two attached servers each expose discovered shells
- **THEN** only the selected server's shells are listed

#### Scenario: A path is not carried across servers

- **WHEN** the user selects another attached connection after validating an
  executable path
- **THEN** that path is not offered as the newly selected server's profile and is
  revalidated on that server before use

### Requirement: Listing terminal launchers

The server SHALL offer a read operation that lists the terminal launchers available on it, each with its launcher id, display name, icon id, and whether it accepts an initial prompt, in a stable order: launchers of the built-in agents extension first, in the order it declares them, then other extensions' launchers by extension id and declaration order. The list SHALL contain no executable path. The server SHALL publish a change whenever the list changes, including when an extension is enabled, disabled, updated, or restarted, or a harness switch changes.

#### Scenario: Listing

- **WHEN** Claude Code and Codex are installed and their harnesses are switched on
- **THEN** the list holds Claude Code then Codex, each with an id, a name, an icon id, and that it accepts an initial prompt, and no path

#### Scenario: A change is published

- **WHEN** a client holds the list and the user switches off the Codex harness
- **THEN** the client receives a change and the list no longer holds Codex

### Requirement: Launching an agent in a new terminal

Terminal creation SHALL accept an optional launcher id and, with it, an optional initial prompt. The server SHALL resolve the launcher against its current list of available launchers and SHALL reject the create when the launcher is unknown or unavailable. A launched terminal SHALL be created exactly as a terminal without a launcher id would be, in the same folder, profile, and working directory, under the normal profile resolution order. Once the terminal's shell is started, the server SHALL write one line into it: the command environment of any command default that applies, limited to that one command, then the launcher's executable path, then the flags of any command default that applies, then the initial prompt as one argument when one was given, each quoted for the profile's shell, and nothing else. It SHALL name the terminal by the launcher's display name until a program sets a title.

The server SHALL reject an initial prompt for a launcher that does not declare `initialPrompt`; a prompt that is empty or only whitespace, longer than 4,000 characters, contains a control character other than a newline, or begins with `-` once leading whitespace is removed; and any prompt when the profile's shell is not a POSIX shell, fish, or PowerShell. Newlines SHALL be replaced with spaces before quoting. The prompt SHALL be passed only as a quoted argument and SHALL never be written as shell code. The launcher id and prompt SHALL NOT be stored with the terminal's metadata or restore state, and restoring the terminal SHALL NOT start the agent again.

#### Scenario: Launching Claude Code in a worktree folder

- **WHEN** a client creates a terminal in a linked folder with the Claude Code launcher id
- **THEN** a terminal starts with the default profile in that folder's worktree, `claude` runs in it with no arguments, and its tab reads `Claude Code` until Claude Code sets a title

#### Scenario: Unavailable launcher

- **WHEN** a client creates a terminal with the id of a launcher whose harness is switched off
- **THEN** the create is rejected and no terminal is created

#### Scenario: Quitting the agent

- **WHEN** a user quits the agent in a launched terminal
- **THEN** the terminal stays open at the shell prompt

#### Scenario: Launching with an initial prompt

- **WHEN** a client creates a terminal with the Claude Code launcher id and the
  prompt `Fix issue #541; see $(whoami)`
- **THEN** `claude` runs with that prompt as its one argument, and the shell
  expands nothing in it

#### Scenario: Command-default flags and a prompt

- **WHEN** a client creates a terminal in a zsh profile with the Codex launcher id, the `--no-daemon` command default applies, and the prompt is `Review #88`
- **THEN** the line typed ends with the quoted Codex path, then `'--no-daemon'`, then `'Review #88'`

#### Scenario: Prompt that looks like a flag

- **WHEN** a client sends the prompt `--dangerously-skip-permissions`
- **THEN** the create is rejected and no terminal is created

#### Scenario: Prompt in a cmd profile

- **WHEN** a client sends an initial prompt for a terminal whose profile runs `cmd.exe`
- **THEN** the create is rejected with a reason saying the shell cannot take a prompt

#### Scenario: Prompt for a launcher without support

- **WHEN** a client creates a terminal with an initial prompt and a launcher
  that does not declare `initialPrompt`
- **THEN** the create is rejected and no terminal is created

#### Scenario: Launching Codex with a command environment

- **WHEN** a client creates a terminal in a bash profile with the Codex launcher id while the Codex command default applies
- **THEN** the line written gives `HC_TERMINAL_ID` to Codex alone, and the shell does not have it after Codex exits

#### Scenario: The terminal already has the variable

- **WHEN** the terminal's launch environment already holds a variable the default names
- **THEN** the line written does not set it

#### Scenario: cmd.exe profile

- **WHEN** the profile's shell is `cmd.exe`
- **THEN** the line written sets no command environment

### Requirement: Deleting a custom profile offers Undo
Deleting a custom profile that nothing refers to SHALL ask nothing: the profile leaves the list and a toast offers Undo for 10 seconds. The server SHALL be told only when the toast goes. Undo SHALL put the profile back unchanged, in its place. A refused deletion SHALL put it back and say why. Reset shell profiles SHALL still ask first.

#### Scenario: Deleting a profile
- **WHEN** a user chooses Delete from the More menu of the custom profile "Deploy shell"
- **THEN** nothing is asked, the list no longer shows it and a toast reads "Deploy shell deleted." with Undo

#### Scenario: Undo
- **WHEN** the user presses Undo
- **THEN** "Deploy shell" is listed again with the same target, arguments and environment

#### Scenario: The toast goes
- **WHEN** the toast is closed or its time runs out
- **THEN** the profile is deleted from the server and is not listed when Settings is opened again

### Requirement: Integrated shells honour command default exceptions

When Terminay defines a command default's shell function in an integrated bash, zsh, fish or PowerShell, it SHALL pass the default's first-argument exceptions to the shell as data alongside its flags, in the same environment value, and the function SHALL run the command found on PATH without the default's flags when the user's first argument matches an exception as the extension platform defines. No exception SHALL be written into shell code. A shell that receives an exception it cannot read SHALL define no function for that command.

#### Scenario: Subcommand run in an integrated bash

- **WHEN** the `opencode` default applies with `--standalone` and the exception `serve`, and the user runs `opencode serve --port 4096` in an integrated bash
- **THEN** the command run is `opencode serve --port 4096`

#### Scenario: The TUI in an integrated zsh

- **WHEN** the same default applies and the user runs `opencode -c` in an integrated zsh
- **THEN** the command run is `opencode --standalone -c`

### Requirement: Integrated shells pass input to a defaulted command

A command default's shell function SHALL give the command the input the user's command line gives it, whether or not the default's flags apply. In PowerShell, text piped to the function SHALL reach the command, and a call that receives no pipeline input, including one that starts a pipeline, SHALL leave the command reading the terminal's input.

#### Scenario: Piped prompt in an integrated PowerShell

- **WHEN** the `codex` default applies and the user runs `Get-Content prompt.txt | codex exec -` in an integrated PowerShell
- **THEN** codex receives the lines of `prompt.txt` as its input

#### Scenario: Call outside a pipeline

- **WHEN** the `codex` default applies and the user runs `codex` with nothing piped to it in an integrated PowerShell
- **THEN** codex reads the terminal's input

#### Scenario: Piped input before an exception

- **WHEN** the `opencode` default has the exception `serve` and the user pipes text to `opencode serve` in an integrated PowerShell
- **THEN** opencode receives the text and none of the default's flags

#### Scenario: Empty pipeline

- **WHEN** the user pipes an empty collection to a defaulted command in an integrated PowerShell
- **THEN** the command receives end of input rather than the terminal's input

#### Scenario: Piped prompt in an integrated bash

- **WHEN** the `codex` default applies and the user runs `cat prompt.txt | codex exec -` in an integrated bash
- **THEN** codex receives the contents of `prompt.txt` as its input

### Requirement: The profile menu grows out of its chevron

The chevron beside **New terminal tab** in a project's panel tab strip SHALL open a menu of the available shell profiles, drawn by the design system's popup and anchored to that chevron. **New terminal with profile…** from a tab's context menu, a right-click on **New terminal tab**, or the Command Bar SHALL open the same menu from the chevron of that tab's group or of the active group. Choosing a profile SHALL open one terminal with it in that group and change no default. The menu SHALL stay dark with the workspace.

#### Scenario: Pressing the chevron

- **WHEN** the user presses the chevron in a window at least 600px wide
- **THEN** a menu of profiles opens joined to the chevron, with no dialog or dimmed backdrop over the workspace
- **AND** the menu follows the chevron if the chevron moves while the menu is open

#### Scenario: Choosing a profile from the menu

- **WHEN** the user chooses a profile from the menu
- **THEN** the menu closes and one terminal opens with that profile in the chevron's group, and no default changes

#### Scenario: Opening from the Command Bar

- **WHEN** the user runs **New terminal with profile…** from the Command Bar or a tab's context menu
- **THEN** the same menu opens joined to the chevron of the active group or of that tab's group

#### Scenario: Dismissing the menu

- **WHEN** the user presses Escape in the menu
- **THEN** it closes and focus returns to the chevron, or to the active terminal when it was opened from the Command Bar

#### Scenario: A narrow window

- **WHEN** the user runs **New terminal with profile…** in a window under 600px wide, which shows no tab strip
- **THEN** the menu opens as a titled sheet at the bottom with Close

#### Scenario: No chevron to grow from

- **WHEN** the user runs **New terminal with profile…** in a window 600px or wider whose tab strip is hidden by compact chrome, or in a project with no panel group
- **THEN** the menu opens at the top of the workspace, joined to nothing

#### Scenario: Many profiles

- **WHEN** more than seven profiles are available
- **THEN** the menu starts with a search field and its profiles are under the headings System default, Discovered on this server and Custom profiles

### Requirement: Profile sources are worded for people

The profile menu and the Shell settings page SHALL say where a profile came from in plain words, and never show an internal source id such as `system`, `account` or `etc-shells`. A source the words do not cover, and a source the section already names, SHALL be left out. No row's detail SHALL repeat its title.

#### Scenario: The menu's rows

- **WHEN** the profile menu lists System default, the account's shell and a shell listed in `/etc/shells`
- **THEN** System default has no detail line, the account's shell reads "Your account's shell", the other reads "Found in /etc/shells", and no row shows `system`, `account` or `etc-shells`

#### Scenario: Other sources

- **WHEN** a profile was found through the SHELL variable, a standard install location, Windows Subsystem for Linux, or earlier shell settings
- **THEN** it reads "From your SHELL setting", "Found in a standard location", "Windows Subsystem for Linux" or "From your earlier shell settings"

#### Scenario: The Shell settings rows

- **WHEN** the user opens Settings › Shell for a server
- **THEN** each profile row's facts word its source as the menu does, with availability and default status, and no row shows `system`, `account` or `etc-shells`

### Requirement: Integrated shells give a command default's command environment to its command

An integrated bash, zsh, fish or PowerShell SHALL give a default's command environment to each run of the command and SHALL leave the shell's own environment as it was afterwards. The variables SHALL reach the shell as data in the same value as the default's flags and SHALL never be run as shell code.

A variable that is already set in the shell, even to an empty value, SHALL keep that value. A first-argument exception SHALL leave out the flags only. A shell that receives a variable it cannot read SHALL define no function for that command.

#### Scenario: After the command exits

- **WHEN** a command with a command environment has run in an integrated shell
- **THEN** the shell does not have the variable

#### Scenario: The user's own value

- **WHEN** the shell already has the variable and the user runs the command
- **THEN** the command receives the user's value

#### Scenario: Exception argument

- **WHEN** the user's first argument matches an exception
- **THEN** the command runs without the flags and with the command environment

#### Scenario: Command environment without flags

- **WHEN** a default adds a command environment and no flags
- **THEN** the shell defines its function and the command receives the variables

#### Scenario: Hostile value

- **WHEN** a value holds `$(touch x)`
- **THEN** the command receives those characters and nothing is executed
