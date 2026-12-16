# daemon-cli Specification

## Purpose
Define the Terminay daemon command line: its flags, status output, packaging, version resolution and archive verification.

## Requirements

### Requirement: Advertised ICE address flag

`daemon install` and `daemon upgrade` SHALL accept `--advertise-address <host>:<port>`, validate it as a literal IPv4 or IPv6 address with a port before writing anything, record it in the install record, and write it into the service environment so the server offers it as an additional ICE candidate. `upgrade` with no `--advertise-address` SHALL keep the recorded value, because an upgrade is not the moment to change how a server is reached. `--advertise-address ''` SHALL remove it.

The CLI SHALL refuse a value whose host is not an IPv4 or IPv6 address, and SHALL refuse the unspecified address: `0.0.0.0` and the all-zero IPv6 address in every spelling, including `::` and the IPv4-mapped `::ffff:0.0.0.0`. An unspecified address names no peer, so it can never be a working candidate; refusing it while the operator can still see the value is the only place the mistake and its cause are close enough together. Every IPv4 literal the CLI accepts today stays accepted, and the IPv4 refusal keeps its message.

The CLI SHALL refuse a loopback host, naming the machine's routable address as the value to use instead. A browser is not obliged to send connectivity checks to a remote loopback candidate and Firefox does not, so a loopback address produces a server that pairs from one browser family and hangs with no diagnosis from the other. The routable address is reachable by every browser and is the address a published container port already answers on.

The CLI SHALL print, after an install that supplied one, the UDP port that must be reachable for the advertised candidate to work, because forwarding that port is a step the CLI cannot take on the operator's behalf.

#### Scenario: Install with an advertised address

- **WHEN** `daemon install --advertise-address 192.168.2.218:51000` runs
- **THEN** the service environment carries that address and port
- **AND** the install record carries it
- **AND** the output names UDP port 51000 as the port that must be reachable

#### Scenario: A valid IPv6 advertised address is accepted

- **WHEN** `daemon install --advertise-address [2001:db8::20]:51000` or `daemon install --advertise-address [::ffff:192.168.1.20]:51000` runs
- **THEN** the service environment carries that address and port
- **AND** the install record carries it

#### Scenario: Malformed address is refused before anything is written

- **WHEN** `--advertise-address` is not a literal address and port, such as `box.example.com:51000` or a bracketed string that is not an IPv6 address such as `[1:2:3:4:5:6:7:8:9]:51000`
- **THEN** the command fails naming the value, and no unit, environment file, or version is written

#### Scenario: An unspecified advertised address is refused

- **WHEN** `--advertise-address 0.0.0.0:51000`, `--advertise-address [::]:51000`, or `--advertise-address [::ffff:0.0.0.0]:51000` runs
- **THEN** the command fails, the message says the address is unspecified, and no unit, environment file, or version is written

#### Scenario: A hostname is refused

- **WHEN** `--advertise-address box.example.com:51000` runs
- **THEN** the command fails and says an ICE candidate must be a literal address

#### Scenario: A loopback address is refused

- **WHEN** `--advertise-address 127.0.0.1:51000` or `--advertise-address [::1]:51000` runs
- **THEN** the command fails, says a browser need not send connectivity checks to a loopback candidate, and tells the operator to use the machine's routable address
- **AND** no unit, environment file, or version is written

#### Scenario: Upgrade keeps the advertised address

- **WHEN** `daemon upgrade` runs with no `--advertise-address` on a server installed with one
- **THEN** the upgraded service keeps the recorded advertised address

#### Scenario: Clearing the advertised address

- **WHEN** `daemon upgrade --advertise-address ''` runs
- **THEN** the recorded advertised address is removed and the server returns to gathered candidates only

### Requirement: Status reports the advertised address

`daemon status` SHALL report the advertised ICE address when one is configured. It is service configuration an operator needs when a connection fails, and it names no workspace, path, account, or device.

#### Scenario: Status shows the advertised address

- **WHEN** `daemon status` runs on a server configured with an advertised ICE address
- **THEN** the report includes that address and port

#### Scenario: Status omits it when unset

- **WHEN** `daemon status` runs on a server with no advertised ICE address
- **THEN** the report does not mention one

### Requirement: Documented local-container flow

The operations runbook SHALL document connecting Terminay Desktop to a server running in a container on the same machine. It SHALL explain that WebRTC media uses UDP in addition to HTTPS signaling, that the required UDP port must be published and reachable, and that containers on macOS and Windows run inside a VM whose private address the Desktop host cannot route to; `--network host` does not change that. It SHALL show how to configure `--advertise-address` with the host's routable address and pair through hosted signaling. It SHALL also document the distinct same-host loopback direct-signaling option and state that a loopback direct origin does not make the container's UDP media path reachable. The guide SHALL cover connect-then-disconnect symptoms as well as ICE remaining in `checking` and explain how to collect candidate diagnostics. Every documented example SHALL use a routable address for container media reachability; loopback examples SHALL be clearly identified as signaling-only.

#### Scenario: An operator follows the container flow

- **WHEN** an operator wants to connect Desktop to a server in a local container
- **THEN** the runbook gives a container command publishing the advertised UDP port, an install command naming the host's routable address, and a hosted pairing step

#### Scenario: An operator diagnoses a transient container connection

- **WHEN** signaling and data channels open but the media peer disconnects shortly afterward
- **THEN** the runbook identifies unpublished or unreachable UDP candidates as a likely cause and directs the operator to the candidate-pair diagnostics

#### Scenario: Loopback direct origin is used in a container

- **WHEN** an operator advertises `https://localhost:<port>` for a server inside a container
- **THEN** the runbook explains that this reaches only the host-published signaling listener and does not configure WebRTC's UDP route

### Requirement: CLI package and platform scope

The `terminay` npm package SHALL expose one binary, `terminay`, whose `daemon` command group installs and controls a headless Terminay Server. The CLI SHALL support 64-bit GNU/Linux on x64 and arm64 with systemd as the service manager and SHALL refuse, with a message naming the requirement, to run `daemon` commands on any other operating system or on a Linux host without systemd. The CLI SHALL NOT bundle the server; it SHALL fetch a server distribution at install time.

#### Scenario: Unsupported host

- **WHEN** a `daemon` command runs on macOS, Windows, or a Linux host without `/run/systemd/system`
- **THEN** it exits non-zero and names the supported platforms and service manager

#### Scenario: Supported host

- **WHEN** a `daemon` command runs on a systemd Linux host on x64 or arm64
- **THEN** it proceeds

### Requirement: Version reference resolution

`daemon install` and `daemon upgrade` SHALL accept an optional reference. With no reference, `install` SHALL resolve the latest tagged release. A reference of the form `vX.Y.Z` SHALL resolve that tag; `main` SHALL resolve the rolling `main` prerelease; any other branch name or commit SHALL resolve to a source build of that ref. Resolution SHALL select the archive matching the host architecture and SHALL fail with a clear message when the release exists but lacks an archive for that architecture.

#### Scenario: Latest tag

- **WHEN** `daemon install` runs with no reference
- **THEN** the newest tagged release's archive for the host architecture is selected

#### Scenario: Explicit tag

- **WHEN** `daemon install v4.0.0` runs
- **THEN** the archive attached to release `v4.0.0` for the host architecture is selected

#### Scenario: Main channel

- **WHEN** `daemon install main` runs
- **THEN** the archive attached to the `main` prerelease for the host architecture is selected

#### Scenario: Branch or commit

- **WHEN** `daemon install <branch-or-commit>` runs
- **THEN** the CLI resolves it to a source build of that ref

#### Scenario: Missing architecture

- **WHEN** the resolved release has no archive for the host architecture
- **THEN** the command fails and names the architecture and release

### Requirement: Archive verification

Before unpacking a downloaded archive the CLI SHALL verify its SHA-256 against the release sidecar and its Ed25519 signature against a public key embedded in the CLI. Verification failure SHALL abort the command, delete the download, and leave the installation unchanged. There SHALL be no option to skip verification.

#### Scenario: Valid archive

- **WHEN** the sidecar hash and signature match
- **THEN** the archive is unpacked into a new versioned directory

#### Scenario: Tampered archive

- **WHEN** the hash or signature does not match
- **THEN** the command aborts, removes the download, and the active installation is untouched

### Requirement: Download cleanup

When `daemon install` or `daemon upgrade` completes, or ends with an error after its download began, the CLI SHALL leave no downloaded archive, partial download or download validator in the install prefix.

#### Scenario: Install fails after downloading

- **WHEN** `daemon install` fails fetching the sidecar or signature, verifying, or unpacking after the archive was downloaded
- **THEN** the install prefix holds no downloaded archive, partial download or download validator afterwards

#### Scenario: Install succeeds

- **WHEN** `daemon install` unpacks a verified archive
- **THEN** the install prefix holds no downloaded archive, partial download or download validator afterwards

### Requirement: Download resume

The CLI SHALL resume a partial download only with the strong entity tag it recorded when that download began, sent in `If-Range`, and SHALL otherwise download the asset from the start. A whole-asset answer SHALL replace the partial file. A `416` answer to a resumed request SHALL restart the download once from the start. A `206` answer SHALL be accepted only when it continues the partial file to the asset's end under the recorded entity tag.

#### Scenario: Same build resumes

- **WHEN** a download interrupted part-way is retried and the asset's entity tag is unchanged
- **THEN** the CLI requests only the remaining bytes with the recorded tag in `If-Range`, and the result matches the published asset

#### Scenario: Rolling asset republished between attempts

- **WHEN** a download of a rolling channel's asset is interrupted and the channel publishes a new build under the same asset name before the retry
- **THEN** the retry yields the new build whole, never the old build's prefix joined to the new build's bytes

#### Scenario: Partial file without a strong entity tag

- **WHEN** a partial file exists but the download that wrote it recorded no entity tag, or only a weak one
- **THEN** the CLI discards it and downloads the asset from the start

#### Scenario: Partial file already complete

- **WHEN** the server answers a resumed request with `416`
- **THEN** the CLI discards the partial file and downloads the whole asset again, and the command does not fail for that reason

#### Scenario: Repeated range failure

- **WHEN** the server answers `416` to a request that asked for no range, or again after the one restart
- **THEN** the download fails and leaves no partial file or validator

#### Scenario: Range answer that does not continue the partial file

- **WHEN** the server answers with `206` to a request that asked for no range, or with a missing or malformed `Content-Range`, a range that does not start at the partial file's end or stops short of the asset's end, or an entity tag other than the recorded one
- **THEN** the download fails and the partial file and validator are discarded

#### Scenario: Resume follows a redirect

- **WHEN** a resumed request to the release host is redirected to the asset host
- **THEN** the redirected request carries the same `Range` and `If-Range` and no `authorization` header

### Requirement: Source build fallback

When a reference resolves to a source build, the CLI SHALL first check for git, python3, make, and a C++ compiler and SHALL fail with the missing tools named before downloading anything. It SHALL clone the repository at that ref, fetch the pinned Node runtime named by the repository, build the standalone archive with the repository's own builder, and install the result through the same versioned layout. The resulting manifest SHALL record the built commit and a `source` channel.

#### Scenario: Toolchain missing

- **WHEN** a required build tool is absent
- **THEN** the command fails before any download and names the missing tools

#### Scenario: Source build installs

- **WHEN** the toolchain is present and the build succeeds
- **THEN** the built archive is installed exactly as a downloaded archive would be, with its manifest recording the commit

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

### Requirement: Installing a version already present never deletes it in place

When `versions/<version-or-revision>/` already exists, installing a verified archive SHALL keep that directory untouched if it is a real directory whose manifest is byte-for-byte the archive's and whose files still match it. Otherwise the CLI SHALL move the existing entry out of `versions/<version-or-revision>/` before moving the verified copy in, and SHALL delete the displaced copy only afterwards. Installing SHALL never recursively delete the directory at `versions/<version-or-revision>/`.

#### Scenario: Same version reinstalled over the running server

- **WHEN** an archive is installed whose version directory already exists, is the one `current` names, and matches the archive's manifest
- **THEN** that directory and every file in it are the same files as before, never removed and recreated
- **AND** `current` still names it and no other entry appears under `versions/`

#### Scenario: An inactive version is kept the same way

- **WHEN** an archive is installed whose version directory already exists and matches, but `current` names a different version
- **THEN** that directory is kept as it was and `current` is unchanged

#### Scenario: Damaged copy is replaced

- **WHEN** an archive is installed whose version directory already exists but a file in it no longer matches its manifest
- **THEN** the verified copy takes that directory's place and validates against its manifest
- **AND** the displaced copy is removed and no other entry remains under `versions/`

#### Scenario: Intact copy of a different build is replaced

- **WHEN** an archive is installed whose version directory already exists and is intact, but its manifest differs from the archive's
- **THEN** the archive's verified copy takes that directory's place

#### Scenario: Extra, linked or unsafe entries are not intact

- **WHEN** an archive is installed whose version directory already exists with the same manifest, but it holds an entry the archive does not, a symbolic link, a file that lost read or execute bits a fresh unpack has, or a group- or world-writable or setuid entry
- **THEN** the archive's verified copy takes that directory's place

#### Scenario: Swap fails part way

- **WHEN** the existing copy has been moved aside and the verified copy cannot be moved into its place
- **THEN** the displaced copy is moved back to `versions/<version-or-revision>/` and the install fails

### Requirement: Install scope selection

`daemon install` SHALL support a system scope, which installs a system systemd unit and requires root, and a user scope, which installs a user unit for the invoking account and enables login lingering. When standard input is a terminal and no scope flag is given, the CLI SHALL prompt for the scope with system scope preselected. When standard input is not a terminal, the CLI SHALL require `--system` or `--user` and SHALL fail without one.

#### Scenario: Interactive scope prompt

- **WHEN** `daemon install` runs on a terminal without a scope flag
- **THEN** the operator is asked to choose system or user scope with system preselected

#### Scenario: Non-interactive scope

- **WHEN** `daemon install` runs without a terminal and without `--system` or `--user`
- **THEN** it fails and names the missing flag

#### Scenario: System scope without root

- **WHEN** system scope is selected by a non-root user
- **THEN** the command fails and asks to re-run with elevated privileges

### Requirement: Run-as account for system scope

In system scope the CLI SHALL let the operator choose the account the server and its terminals run as: a dedicated `terminay` system account, created if absent, or an existing login user named with `--run-as <user>`. On a terminal without the flag the CLI SHALL prompt with the dedicated account preselected. The data root SHALL be owned by the chosen account with mode 0700, and the project root SHALL default to that account's home directory.

#### Scenario: Dedicated account

- **WHEN** the dedicated account is chosen
- **THEN** a `terminay` system user and group exist and own the data root

#### Scenario: Named login user

- **WHEN** `--run-as` names an existing login user
- **THEN** the unit runs as that user, the data root is owned by that user, and the project root defaults to that user's home

#### Scenario: Unknown user

- **WHEN** `--run-as` names an account that does not exist
- **THEN** the command fails before writing anything

### Requirement: Service unit and configuration

The CLI SHALL write an environment file readable only by the run-as account and a systemd unit whose `ExecStart` runs `<prefix>/current/bin/terminay-server`, restarts on failure, stops with `SIGTERM` within a bounded timeout, and carries `NoNewPrivileges=true` and `PrivateTmp=true`. The environment file SHALL set a stable server id defaulting to the machine hostname, the data root, the project root, `TERMINAY_EXPOSE` defaulting to `hosted,direct`, the App Server and Session Server defaulting to the production values, a direct origin derived from the machine's primary address and the chosen port, agent integration enabled, AI providers disabled, and a loopback-only health endpoint. The CLI SHALL never write a vault passphrase, device key, or pairing material into the environment file or unit.

Install SHALL leave the running service on the configuration it just wrote. A service that is already running SHALL be restarted, because enabling a unit that is already active changes nothing and would leave the operator testing the previous configuration against the new output.

#### Scenario: Unit installed and enabled

- **WHEN** install completes
- **THEN** the unit is enabled and started and `daemon status` reports the server ready

#### Scenario: Re-installing with changed options takes effect

- **WHEN** `daemon install` runs on a machine whose service is already running and writes a different advertised address
- **THEN** the service is restarted and the running server carries the new address

#### Scenario: Hosted endpoints are written

- **WHEN** `daemon install` runs with `--app-server` and `--session-server`
- **THEN** the environment file sets `TERMINAY_APP_SERVER` and `TERMINAY_SESSION_SERVER` to those values

#### Scenario: Secrets stay out of configuration

- **WHEN** the environment file and unit are written
- **THEN** they contain no passphrase, key, or pairing token

#### Scenario: Server id is stable

- **WHEN** the server is upgraded or reinstalled over the same data root
- **THEN** the server id in the environment file is unchanged

### Requirement: The service environment names the renderer directory the server reads

`daemon install` SHALL write the workspace UI location under the variable the server reads to build its hosted UI archive, in addition to the variable the server reads to serve its local HTTP UI. They are two settings that happen to share a value; writing only one leaves a server that pairs successfully and then serves no workspace.

An installed server SHALL therefore hand a paired device the workspace UI shipped in its own archive, without an operator editing the environment file.

#### Scenario: Install writes both UI variables

- **WHEN** `daemon install` completes
- **THEN** the service environment names the archive's UI directory as the renderer directory
- **AND** it also names it as the local UI bundle

#### Scenario: A paired device receives a workspace

- **WHEN** a device pairs with a server installed by the CLI
- **THEN** it receives the workspace UI from that server's archive, not a placeholder

#### Scenario: Upgrade adds a missing renderer directory

- **WHEN** `daemon upgrade` runs against a server whose environment names only the local UI bundle
- **THEN** the renderer directory is added, so the upgraded server serves a workspace

### Requirement: Lifecycle commands

`daemon start` and `daemon stop` SHALL start and stop the installed unit and SHALL wait for readiness or exit respectively. `daemon status` SHALL report unit state, active version and channel, the server's redacted status, readiness, and enabled exposure modes, and SHALL contain no workspace names, device records, or secrets.

#### Scenario: Start waits for readiness

- **WHEN** `daemon start` runs
- **THEN** it returns after the server reports ready or fails with the unit's last log lines

#### Scenario: Status is redacted

- **WHEN** `daemon status` runs
- **THEN** its output contains only unit state, version, channel, redacted server status, readiness, and exposure modes

### Requirement: Upgrade and rollback

`daemon upgrade [ref]` with no reference SHALL follow the installed channel: a `main` install upgrades to the newest `main` revision, a tagged install to the newest tag, and a source install requires an explicit reference. The CLI SHALL refuse an upgrade that would move to an older version unless `--allow-downgrade` is given. Upgrade SHALL verify and stage the new version beside the current one, stop the unit, switch `current`, start the unit, and wait for readiness; on failure it SHALL switch `current` back to the previous version, start it, and exit non-zero. The data root SHALL NOT be modified by the CLI during upgrade. After a successful upgrade exactly one previous version SHALL be retained and older versions removed.

#### Scenario: Follow the main channel

- **WHEN** a `main` install runs `daemon upgrade` and the `main` prerelease has a newer revision
- **THEN** that revision is installed and activated

#### Scenario: Refused downgrade

- **WHEN** the resolved version is older than the active one and `--allow-downgrade` is absent
- **THEN** the command fails and names both versions

#### Scenario: Readiness failure rolls back

- **WHEN** the upgraded server does not report ready within the timeout
- **THEN** `current` points back at the previous version, that version is started, and the command exits non-zero

#### Scenario: Retention

- **WHEN** an upgrade succeeds
- **THEN** the previous version remains under `versions/` and any older versions are removed

### Requirement: Rollback after the unit is stopped

Once `daemon upgrade` has stopped the unit, a failure before the upgraded unit is started, such as switching `current`, rewriting the unit, or reloading the service manager, SHALL roll back as a readiness failure does: the CLI SHALL put back the unit as it stood before the switch, switch `current` back to the previous version, start it, record the run as rolled back with a reason naming the failed step and carrying no raw error text, and exit non-zero.

#### Scenario: Service manager reload fails after the stop

- **WHEN** the service manager refuses to reload the unit rewritten for the new release
- **THEN** the unit as it stood before the switch is back, `current` points at the previous version, that version is started, the run is recorded as rolled back naming the reload, and the command exits non-zero

#### Scenario: Switching current fails after the stop

- **WHEN** `current` cannot be switched to the new release and still names the previous version
- **THEN** the previous version is started, the run is recorded as rolled back naming the switch, and the command exits non-zero

### Requirement: Rollback never starts the previous version under the new unit

A rollback SHALL NOT start the previous version while the service manager may still hold the unit written for the new release. When the unit cannot be put back, the CLI SHALL leave the service stopped, record the run as failed, and exit non-zero.

#### Scenario: The previous unit cannot be put back

- **WHEN** a failure after the stop requires the unit to be restored and writing it back fails
- **THEN** the service is not started, the run is recorded as failed, and the command exits non-zero

### Requirement: Uninstall

`daemon uninstall` SHALL stop and disable the unit, remove the unit, the environment file, and every installed version, and SHALL keep the data root unless `--purge` is given, in which case it SHALL remove the data root after an explicit confirmation on a terminal or the `--yes` flag otherwise.

#### Scenario: Uninstall keeps data

- **WHEN** `daemon uninstall` runs without `--purge`
- **THEN** the unit and versions are removed and the data root remains

#### Scenario: Purge

- **WHEN** `daemon uninstall --purge` is confirmed
- **THEN** the data root is removed as well

### Requirement: Pairing from the terminal

`daemon qr-code`, with alias `daemon pairing-url`, SHALL obtain the running server's live pairing handoffs through the data-root socket, render a terminal QR code for the hosted URL when hosted exposure is enabled and for the direct URL only when hosted exposure is unavailable or `--mode direct` is selected, print every URL with its expiry and mode, and then wait for a device to request enrollment. When a request arrives the CLI SHALL show the device name and match code and prompt to approve or deny; when the room is about to expire it SHALL request a fresh room and redraw. `--no-wait` SHALL print and exit; `--mode hosted|direct` SHALL select the rendered URL. `daemon approvals`, `daemon approve <id>`, and `daemon deny <id>` SHALL forward to the server's approval operations for non-interactive use. The CLI SHALL never print a host key or device key.

#### Scenario: QR and approval in one session

- **WHEN** `daemon qr-code` runs and a device scans the code
- **THEN** the device name and match code are shown and the operator's approval or denial is sent to the server

#### Scenario: Both modes are enabled

- **WHEN** `daemon qr-code` runs with both hosted and direct exposure and no mode override
- **THEN** the QR encodes the hosted browser-compatible URL and the output clearly labels both URLs

#### Scenario: Direct QR is explicitly selected

- **WHEN** `daemon qr-code --mode direct` runs
- **THEN** the QR encodes the direct URL and the output says to open the direct URL in Terminay Desktop

#### Scenario: Room refresh

- **WHEN** the displayed room is within seconds of expiry with no device pending
- **THEN** a fresh room is requested and the QR is redrawn

#### Scenario: Print only

- **WHEN** `daemon qr-code --no-wait` runs
- **THEN** the URLs are printed and the command exits without waiting

#### Scenario: Server not running

- **WHEN** the server is not running
- **THEN** the command fails and suggests `daemon start`

### Requirement: Identity reset

`daemon reset-identity` SHALL stop the unit, run the server's identity rotation, and start the unit again, and SHALL require confirmation on a terminal or `--yes` otherwise, because every paired device must pair again.

#### Scenario: Reset with confirmation

- **WHEN** `daemon reset-identity` is confirmed
- **THEN** the server is stopped, its host key rotated and devices revoked, and it is started again

### Requirement: Release publication

Every tagged release SHALL publish the `terminay` package to npm with the same version as the application, and the release SHALL fail if the public key embedded in the CLI does not match the release signing key.

#### Scenario: Lockstep publish

- **WHEN** release `vX.Y.Z` is published
- **THEN** `terminay@X.Y.Z` is published to npm

#### Scenario: Key mismatch

- **WHEN** the embedded public key differs from the signing key
- **THEN** the release fails before publishing

### Requirement: Container foreground operation is documented

The standalone operations runbook SHALL provide a supported non-systemd container path that runs the server in the foreground as PID 1 or under a container supervisor, documents durable data-root and network-port configuration, and gives the commands to create and approve pairing without relying on `sudo` or a systemd service user. Systemd installation SHALL clearly identify its platform requirement. A root-run CLI that drops to the service account SHALL NOT require that account to read the CLI's own installation, so a CLI run through `sudo npx` works against a dedicated service account. Root-run CLI errors SHALL explain when `sudo` is missing or the Node.js binary cannot be executed by the service account, give a supported recovery path, and keep the underlying detail; an unrelated permission error SHALL NOT be attributed to either.

#### Scenario: Operator runs a foreground container

- **WHEN** an operator uses a stock Node container without systemd
- **THEN** the runbook shows how to start the standalone server in the foreground and request or approve pairing without invoking the systemd installer

#### Scenario: Root CLI cannot find sudo

- **WHEN** a root-run CLI needs to drop privileges but `sudo` is unavailable
- **THEN** it reports that the pairing operation needs `sudo` and recommends invoking the installed CLI as the service account or using the documented foreground server commands

#### Scenario: CLI installed where the service account cannot read

- **WHEN** root runs a pairing or approval command from a CLI unpacked under root's home, against a service owned by a dedicated account
- **THEN** the command reaches the server's socket as that account without that account reading any file of the CLI installation

#### Scenario: Service account cannot run Node.js

- **WHEN** the Node.js binary running the CLI is not executable by the service account
- **THEN** the CLI reports that path and recommends a system-wide Node.js installation

### Requirement: Service unit isolates the server from its terminals

The systemd unit that `daemon install` writes SHALL carry `OOMPolicy=continue`, `Delegate=cpu memory pids`, `DelegateSubgroup=server` and `CPUWeight=1000`. A system-scope unit SHALL also carry `OOMScoreAdjust=-500`. A user-scope unit SHALL NOT carry `OOMScoreAdjust`, because a user's service manager cannot lower it.

#### Scenario: Fresh system install

- **WHEN** `daemon install` writes a system-scope unit
- **THEN** the unit contains `OOMPolicy=continue`, `OOMScoreAdjust=-500`, `Delegate=cpu memory pids`, `DelegateSubgroup=server` and `CPUWeight=1000`

#### Scenario: Fresh user install

- **WHEN** `daemon install` writes a user-scope unit
- **THEN** the unit contains `OOMPolicy=continue`, `Delegate=cpu memory pids`, `DelegateSubgroup=server` and `CPUWeight=1000`, and no `OOMScoreAdjust`

### Requirement: Upgrade adds missing isolation directives and keeps an operator's own

`daemon upgrade` SHALL add each isolation directive the existing unit lacks, after its kill mode, and SHALL reload systemd before the service next starts. If the unit has no kill mode, upgrade SHALL add that first. A directive the unit already names SHALL keep its value. Upgrade SHALL make this repair, and restart the service, even when no new release is installed. A rollback SHALL keep the repaired unit.

#### Scenario: A unit missing the directives, with a new release

- **WHEN** `daemon upgrade` installs a new release over a unit that has none of the directives
- **THEN** the unit gains every one of them, and systemd is reloaded before the service starts

#### Scenario: A unit missing the directives, already current

- **WHEN** `daemon upgrade` runs with no newer release, against a unit that has none of the directives
- **THEN** the unit gains every one of them, systemd is reloaded, and the service is restarted

#### Scenario: A unit missing the kill mode too

- **WHEN** `daemon upgrade` runs against a unit with neither `KillMode=process` nor the directives
- **THEN** the unit gains `KillMode=process` followed by every directive

#### Scenario: An operator's own value is kept

- **WHEN** `daemon upgrade` runs against a unit that already contains `OOMPolicy=stop`
- **THEN** the unit still contains `OOMPolicy=stop`, and the directives it lacked are added

### Requirement: Identity reset runs as the run-as account

`daemon reset-identity` SHALL run the server's identity rotation as the installation's run-as account, so every file it writes in the data root belongs to that account and its group. When the CLI runs as root and that account is not root, the CLI SHALL resolve the account before it stops the unit, and SHALL fail without stopping the unit when the account cannot be resolved.

#### Scenario: Reset of a system install run as root

- **WHEN** `sudo terminay daemon reset-identity --yes` runs on a system install whose run-as account is `terminay`
- **THEN** the device record and the host key in the data root belong to user and group `terminay`, and the service becomes ready and stays running without restarting

#### Scenario: Reset run as the run-as account

- **WHEN** `daemon reset-identity --yes` runs as the run-as account itself, or on an install whose run-as account is root
- **THEN** the rotation runs as the user the command runs as, with no change of user

#### Scenario: Run-as account cannot be resolved

- **WHEN** `daemon reset-identity --yes` runs as root and the install record's run-as account cannot be looked up
- **THEN** the command fails and the unit is not stopped

### Requirement: Identity reset repairs root-owned server state

With the unit stopped and before the rotation, `daemon reset-identity` run as root SHALL give each server state file in the data root that root owns back to the run-as account and its group, without following links and without changing any other file. When that repair fails, the CLI SHALL start the unit again and report the failure. When the rotation itself fails, the CLI SHALL leave the unit stopped and say so, so no revoked device reconnects.

#### Scenario: Data root an earlier reset left root-owned

- **WHEN** the device record and host key in a system install's data root are owned by root with mode 0600, and `sudo terminay daemon reset-identity --yes` runs
- **THEN** the identity is rotated, the files belong to the run-as account, and the service becomes ready

#### Scenario: Planted link in the data root

- **WHEN** the run-as account has replaced a state file in the data root with a link to a file elsewhere, and `sudo terminay daemon reset-identity --yes` runs
- **THEN** the linked file's ownership is unchanged, the command fails naming the file, and the unit is started again

#### Scenario: Rotation fails

- **WHEN** `sudo terminay daemon reset-identity --yes` runs and the server's rotation exits with an error
- **THEN** the command fails saying the service is left stopped, and the unit is not started

### Requirement: The GitHub token goes only to GitHub

When `GITHUB_TOKEN` is set to a non-empty value, the CLI SHALL send it as a bearer `authorization` header only on a first, unredirected HTTPS request whose URL host name is exactly `api.github.com` or `github.com`. A request the CLI makes by following a redirect SHALL carry no `authorization` header, whatever its host. Every other request, including the source build's Node runtime download, SHALL carry no `authorization` header.

#### Scenario: First request to a GitHub host

- **WHEN** `GITHUB_TOKEN` is set and the CLI's first request for a URL goes to `api.github.com` or `github.com`
- **THEN** that request carries `authorization: Bearer` with the token

#### Scenario: Redirect to an asset host

- **WHEN** `GITHUB_TOKEN` is set and a request is redirected to another host, such as the release-asset CDN
- **THEN** the redirected request carries no `authorization` header

#### Scenario: Redirect back to GitHub

- **WHEN** `GITHUB_TOKEN` is set and a request is redirected, in one hop or several, to `github.com` or `api.github.com`
- **THEN** every redirected request carries no `authorization` header

#### Scenario: Non-GitHub download

- **WHEN** `GITHUB_TOKEN` is set and a source build downloads the pinned Node runtime from `nodejs.org`
- **THEN** that request carries no `authorization` header

#### Scenario: Look-alike host

- **WHEN** `GITHUB_TOKEN` is set and the CLI requests a host that only resembles GitHub, such as `evil.github.com`, `github.com.evil.example` or `objects.githubusercontent.com`
- **THEN** that request carries no `authorization` header

#### Scenario: Token unset or empty

- **WHEN** `GITHUB_TOKEN` is unset or empty
- **THEN** no request carries an `authorization` header, including requests to `api.github.com`
