## MODIFIED Requirements

### Requirement: Update availability checks

The desktop host SHALL check for a newer release of its selected update
channel when it starts and at least once an hour afterwards. When a build can
install updates in place, it SHALL download a newer release in the background
and surface it only once the download is complete and verified. On macOS,
readiness also requires successful preparation by the native updater. When it cannot,
it SHALL surface that a newer release exists and link to its release page, and
download nothing. A failed check or download SHALL be reported without
disrupting the workspace, and SHALL be retried at the next check.

#### Scenario: Update available

- **WHEN** a packaged macOS build, or a Linux build running from a writable
  AppImage, finds a newer release on its channel
- **THEN** the release is downloaded in the background without prompting
- **AND** the title-bar update action appears only after the download has been
  verified

#### Scenario: Update available on a build that cannot install in place

- **WHEN** an unpackaged build, or a Linux build that is not a writable
  AppImage, finds a newer release
- **THEN** the title-bar update action names the new version and opens its
  release page
- **AND** nothing is downloaded

#### Scenario: Check fails

- **WHEN** the release feed or a download is unreachable or malformed
- **THEN** no update action is shown for that attempt and the workspace is
  unaffected
- **AND** the next scheduled check tries again

### Requirement: Verified in-place update installation

A downloaded update SHALL be installed only after its SHA-512 digest matches
the digest in the channel's published update metadata. On macOS, the update
SHALL be installed only if its code signature satisfies the designated
requirement of the running application. Update metadata and payloads SHALL be
fetched over HTTPS from the project's GitHub releases only.

The title-bar action for a downloaded update SHALL read **Restart to update**
and name the version. Choosing it SHALL quit Terminay without the application close confirmation,
keep retained terminal sessions running, install the update, and relaunch on successful installation. A ready update
SHALL be installed when the user next quits Terminay.

#### Scenario: Restart to update

- **WHEN** the user chooses Restart to update
- **THEN** Terminay quits without the application close confirmation, keeping
  retained terminal sessions running
- **AND** relaunches as the downloaded version

#### Scenario: Update installed on quit

- **WHEN** an update has been downloaded and the user quits Terminay without
  choosing Restart to update
- **THEN** the update is installed and the next launch runs the new version

#### Scenario: Digest mismatch

- **WHEN** a downloaded payload does not match the published SHA-512 digest
- **THEN** it is discarded, no update action is shown, and it is never
  installed

## ADDED Requirements

### Requirement: macOS update readiness

Desktop SHALL wait for successful native preparation before offering Restart to
update for a macOS payload or restarting for an Install latest request. A native
preparation failure SHALL be reported while the workspace continues running.

#### Scenario: macOS prepares a downloaded update

- **WHEN** the macOS update ZIP has downloaded and the native updater is still
  preparing the application
- **THEN** Desktop continues running and does not offer Restart to update for
  that payload
- **AND** successful native preparation makes the update ready

#### Scenario: macOS rejects a downloaded update

- **WHEN** the macOS native updater rejects a downloaded update
- **THEN** Desktop reports the error, the restart request is unavailable for
  that payload, and the workspace continues running
- **AND** an Install latest request for that payload does not restart Desktop
- **AND** the next successful native preparation can make an update ready

#### Scenario: Rechecking a prepared macOS update

- **WHEN** a check reuses the downloaded ZIP for an update the native updater
  already prepared successfully
- **THEN** the update stays ready while the native updater rechecks it

#### Scenario: Changing channels during native preparation

- **WHEN** the user changes the update channel while macOS is preparing an
  update
- **THEN** Desktop checks the newly selected channel after that preparation
  completes or fails

### Requirement: Desktop finishes quitting when an update cannot install

If the installer fails or does not initiate the final quit within five seconds
of the handoff, Desktop SHALL finish quitting normally. Desktop SHALL NOT retry
an attempted installation during the same quit.

#### Scenario: Installer fails after graceful shutdown

- **WHEN** the installer reports an error or throws during the final update
  handoff
- **THEN** Desktop finishes quitting normally without another user action or
  install attempt

#### Scenario: Installer does not quit

- **WHEN** the installer neither reports an error nor causes Electron to quit
  within five seconds of the handoff
- **THEN** Desktop attempts an ordinary quit
- **AND** a repeated quit during the wait also exits without another install
  attempt

#### Scenario: Installer initiates the final quit

- **WHEN** the installer causes Electron to quit within the deadline
- **THEN** Desktop completes that quit without an additional fallback quit
