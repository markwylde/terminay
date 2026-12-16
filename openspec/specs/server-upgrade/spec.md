# server-upgrade Specification

## Purpose
Define how a paired device asks a server to check for a newer release and how upgrade status names the builds involved.

## Requirements

### Requirement: A paired device may ask for a release check now

A standalone server SHALL accept `server.upgrade.check` from an administrative connection. The request SHALL carry nothing; any field SHALL be rejected as a validation error and SHALL NOT start a check. The server SHALL read its own channel through its upgrader, publish the resulting status to every attached client, and reply with that status. A check already running SHALL be shared. A request within ten seconds of a check that read the channel SHALL be answered from it without reading again. A check that could not read the channel SHALL be refused with reason `check-failed` and SHALL leave the last known result in place. A server without an upgrader SHALL refuse with reason `cannot-check`. While an upgrade is in progress the server SHALL reply with its status without checking.

#### Scenario: A release published since the last check

- **WHEN** a paired device asks a Canary server to check and a newer Canary build was published since its last check
- **THEN** the reply and every attached client's status name that build as available

#### Scenario: Asked again at once

- **WHEN** a device asks again within ten seconds of a check that read the channel
- **THEN** the server replies with that check's status and does not read the channel again

#### Scenario: The channel cannot be read

- **WHEN** a requested check cannot read the release metadata
- **THEN** the request is refused with `check-failed` and the last known status stands

#### Scenario: A read-only connection asks

- **WHEN** a connection without administrative scope sends `server.upgrade.check`
- **THEN** it is refused as forbidden and no check runs

### Requirement: Upgrade status names real build versions

The version a server's upgrade status names as running SHALL be the version of the release its own process runs, and SHALL NOT lag behind an install record the upgrader has yet to rewrite. On a rolling channel, the available and latest versions SHALL be the published build's own version read from its manifest, never the channel's asset name.

#### Scenario: Canary build on offer

- **WHEN** a Canary server checks and a newer Canary build `6.10.0-main.3428.canary` is published
- **THEN** its status names `6.10.0-main.3428.canary` as available, not `canary`

#### Scenario: Status just after an upgrade

- **WHEN** a server restarts on `6.10.0-main.3428.canary` before the upgrader has rewritten its install record
- **THEN** its status names `6.10.0-main.3428.canary` as the running version, and a window that followed the upgrade reports it succeeded

### Requirement: Any paired device may start an upgrade, and names nothing but the mode

The server SHALL accept an upgrade request from any authenticated paired device. The request SHALL carry the upgrade mode, which SHALL be one the server's status offers, and MAY carry `allowOlder: true`. It SHALL NOT carry a version, reference, URL, path, or any other flag, and the server SHALL reject a request that does. Without `allowOlder`, the server SHALL upgrade only to a release its own check resolved as newer on its own channel and SHALL never move to an older release. With `allowOlder`, the server SHALL install the latest release its own check resolved on its own channel even when that release is older than the running one. It SHALL reject the request when that release is the running one or the check resolved none. The server SHALL install a release in place only after its SHA-256 digest and Ed25519 signature verify. A request made while an upgrade is in progress, or when the release it asks for is unavailable, SHALL be rejected with a structured error and SHALL change nothing.

#### Scenario: Paired device starts an upgrade

- **WHEN** a paired device requests an upgrade in an offered mode while one is available
- **THEN** the server begins the upgrade and publishes that it is in progress

#### Scenario: Request names a version

- **WHEN** an upgrade request carries a version, URL, or path
- **THEN** the server rejects it and no upgrade begins

#### Scenario: Install the channel's latest release when it is older

- **WHEN** a `main` server is ahead of the newest `main` build and a paired device requests an in-place upgrade with `allowOlder`
- **THEN** the server installs the newest `main` build after verifying it, and publishes that it is in progress

#### Scenario: Older release without consent

- **WHEN** the channel's latest release is older than the running one and a request omits `allowOlder`
- **THEN** the server rejects it and no upgrade begins

#### Scenario: Already the latest

- **WHEN** a request carries `allowOlder` and the running release is the channel's latest
- **THEN** the server rejects it and no upgrade begins

#### Scenario: Unoffered mode

- **WHEN** a request names the recreate mode on a server whose status does not offer it
- **THEN** the server rejects it

#### Scenario: Upgrade already running

- **WHEN** a second device requests an upgrade while one is in progress
- **THEN** the request is rejected and the running upgrade is unaffected

### Requirement: Status names the channel's latest release

The server's upgrade status SHALL name the latest release its check resolved on its own channel, and SHALL state whether that release is newer than, the same as, or older than the running one. It SHALL state whether a request can install it in place. A status SHALL offer an older latest release only through a request with `allowOlder`. A system-scope server SHALL offer the older release in place only when its install-latest helper is installed. Otherwise, the status SHALL give that as the reason, with the host command, which runs `daemon upgrade` with `--allow-downgrade --system`.

#### Scenario: Ahead of the channel

- **WHEN** a server's check finds the channel's latest release older than the running one
- **THEN** its status names that release as older and reports no upgrade available

#### Scenario: System-scope server without the install-latest helper

- **WHEN** a system-scope server installed before the install-latest helper existed is ahead of its channel
- **THEN** its status reports that the older release cannot be installed in place and gives the host command

### Requirement: A container installs an older release in place only down to its image

A container server SHALL install an older channel release in place only when that release is no older than the release built into its image. The container runs the newest verified release among the one in its image and the one staged on its data volume. A staged release older than the image would therefore never run. When the channel's latest release is older than the image's release, the status SHALL offer no install-latest action, in either mode. It SHALL report that the release cannot be installed in this container and that the image's tag decides its version.

#### Scenario: Older release above the image floor

- **WHEN** a container whose image carries `5.1.0` runs a staged `5.3.0-main.40.canary` and the channel's latest release is `5.2.0`
- **THEN** the status offers `5.2.0` in place with `allowOlder`

#### Scenario: Older release below the image floor

- **WHEN** the channel's latest release is older than the release built into the image
- **THEN** the status reports that the release cannot be installed in this container and no install-latest action is offered, even when recreate is

### Requirement: An upgrade attempt has an identity the server owns

Every accepted upgrade or install-latest request SHALL create one attempt. The attempt SHALL have a server-chosen id, the request id the device sent (if any), the mode, the start time, an expiry thirty minutes after the start, and the version and revision of the release it starts from. The server SHALL persist the attempt in its data root before handing it over, and SHALL keep it after it ends as the last attempt until the next one replaces it. A server that starts and finds a persisted attempt SHALL take it up and report it. Only one attempt SHALL be pending per install.

#### Scenario: Start publishes the attempt before replying

- **WHEN** a device sends a start with request id `r1` and the server accepts it
- **THEN** before the reply, the server publishes an attempt carrying a new attempt id, request id `r1`, and stage `requested`, and the reply keeps the upgrade status's shape

#### Scenario: Attempt survives the restart

- **WHEN** the upgrader restarts the server on the new release before recording its ending
- **THEN** the new server publishes the same attempt, pending, and offers no upgrade

#### Scenario: Outcome survives a second restart

- **WHEN** an attempt ended in success and the server restarts again before a phone reconnects
- **THEN** the phone reads the same attempt id with its success

### Requirement: The attempt reports its stage

While an attempt is pending, the server SHALL report its stage:

- `requested`: no upgrader run is bound to it yet;
- `installing`: a run is bound, and this is the server that handed the attempt over;
- `finishing`: a run is bound, and this server was started while the attempt was pending.

#### Scenario: Helper picks the request up

- **WHEN** the helper's run records its start after the attempt began
- **THEN** the attempt moves from `requested` to `installing`

#### Scenario: Restarted before the helper started

- **WHEN** the server restarts for an unrelated reason while its attempt is `requested`
- **THEN** the new server reports the attempt as `requested`, not `finishing`

### Requirement: An attempt ends on its own run's record

While an attempt is pending, the server SHALL watch the install's upgrade record and SHALL NOT poll it. The first run whose start record is stamped at or after the attempt's start SHALL be bound to the attempt. Only an ending from the bound run SHALL end the attempt, whichever server reads it. The attempt SHALL take the ending's kind: succeeded, rolled back, unchanged, or failed with nothing changed. The server SHALL refuse a new attempt while the record shows a run that started within the last thirty minutes and has not ended.

An upgrader whose check names no record path cannot be bound. The server SHALL report such an attempt as `installing` once handed over, or `finishing` on a server that took it up. It SHALL end the attempt with that upgrader's last outcome stamped at or after the attempt's start, read when the upgrader exits or when the server checks after starting.

#### Scenario: An upgrader without run records

- **WHEN** a server's upgrader reports no record path, and after a handed-over attempt began it records a rolled-back outcome and restarts the server
- **THEN** the restarted server ends the attempt as rolled back with that outcome's reason

#### Scenario: Nothing to install

- **WHEN** a system-scope server hands an attempt to the helper and the helper finds the build is already installed
- **THEN** within seconds of the helper exiting, the attempt ends as unchanged, naming the running release

#### Scenario: A second run's record

- **WHEN** an attempt is bound to run `a`, and a different run `b` records an ending
- **THEN** the attempt does not end

#### Scenario: A manual upgrade is running

- **WHEN** a device asks for an upgrade while an operator's `daemon upgrade` has recorded a start and no ending
- **THEN** the server refuses, saying an upgrade is already running on the host

### Requirement: Every attempt reaches an ending by its deadlines

Each attempt SHALL be bounded by deadlines measured from its start, and a server restart SHALL NOT extend them:

- an attempt with no bound run two minutes after its start SHALL end as failed, saying the upgrader did not start and naming the command to run on the host;
- an attempt still pending at its expiry SHALL end as failed, saying the upgrader did not report how it ended and naming the release the server now runs.

The server SHALL NOT end an attempt as succeeded without the bound run's success. After every ending, the server SHALL check its channel again. Where the host sees a spawned upgrader exit while the server still runs, the server SHALL read the record once more, and SHALL end the attempt as failed if the bound run has not recorded an ending.

#### Scenario: Helper never starts

- **WHEN** the helper's path unit is inactive and no run records a start within two minutes of the attempt's start
- **THEN** the attempt ends as failed, saying the upgrader did not start and naming the command to run

#### Scenario: Repeated restarts

- **WHEN** the server restarts several times while an attempt is pending and no ending is recorded
- **THEN** the attempt still ends at the expiry set when it started

#### Scenario: New release running but no record

- **WHEN** an attempt's expiry passes while the server runs a revision other than the one the attempt started from, and the bound run recorded no ending
- **THEN** the attempt ends as failed, saying how it ended is unknown and naming the release now running

### Requirement: Attempts are published on their own surface

A server SHALL advertise `server.upgrade.attempts` in its hello and SHALL publish the last attempt (or none) through the `server.upgrade.attempt` query, and an event on every change. A start request MAY carry a request id only to a server advertising `server.upgrade.attempts`. The upgrade status SHALL keep its shape. While an attempt is pending, the status SHALL report it as in progress. An ended attempt SHALL be reported as the status's outcome, named by its versions: unchanged as succeeded from and to the same release, and failed with nothing changed as failed with the release running again.

#### Scenario: A released client reads the status

- **WHEN** a client that predates attempts reads the status of a server with a pending attempt
- **THEN** the status parses and reports the upgrade in progress

#### Scenario: An attempt-aware client

- **WHEN** a client that knows attempts attaches to a server advertising `server.upgrade.attempts`
- **THEN** it reads the attempt with its id, request id, stage, and ending

### Requirement: Builds are compared by revision

The server SHALL compare releases by source revision wherever the build matters, and SHALL NOT treat equal version strings as the same build. It SHALL NOT offer the revision its own process runs. While its install record names a revision other than its own, it SHALL offer nothing from that record, SHALL watch for the record to be rewritten, and SHALL check again when it is. That includes on attach, regardless of how recent the last check was. The release check SHALL report the revision of an available or latest rolling build with its version.

#### Scenario: Restarted before the record is rewritten

- **WHEN** a server restarts on Canary revision `b2fd47fb` with no attempt pending, and its install record still names `b2a60196`
- **THEN** its status offers no upgrade, and within seconds of the record naming `b2fd47fb` it reports what the channel holds against that

#### Scenario: Same version string, different build

- **WHEN** a Canary server on `6.10.0-main.3493.canary` at revision `b2a60196` checks, and the channel's build is `6.10.0-main.3493.canary` at revision `b2fd47fb`
- **THEN** the status offers that build as available

#### Scenario: Channel holds the running build

- **WHEN** the channel's newest build is the revision the server runs
- **THEN** no upgrade is available, whatever the install record's publish time says
