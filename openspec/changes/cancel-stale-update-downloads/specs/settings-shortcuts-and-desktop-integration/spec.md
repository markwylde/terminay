## ADDED Requirements

### Requirement: Desktop update downloads follow the selected channel

Changing the Desktop update channel SHALL cancel any payload transfer started
for the previous channel before native preparation, and check the latest
selected channel once the updater releases the transfer. Desktop SHALL
withhold cancelled payloads from installation and offers, and SHALL suppress
cancellation errors.
Install latest progress SHALL clear when the channel changes or a different
version completes. Only successful verification and readiness of the confirmed
version on the channel where it was requested SHALL trigger its restart.

#### Scenario: Switch channels during a background download

- **WHEN** Desktop is downloading a Nightly build and the user selects Stable
- **THEN** the Nightly transfer is cancelled and cannot become an installable
  update
- **AND** the user can confirm Install latest on Stable and download the
  confirmed Stable build, with its Stable release link
- **AND** that version becoming ready clears its progress and requests a restart

#### Scenario: The confirmed build differs from the download

- **WHEN** a download completes for a version other than the one confirmed in
  Install latest
- **THEN** Install latest clears its download progress and does not request a
  restart into that build
- **AND** a newer build can become ready as an ordinary update

#### Scenario: The channel changes while macOS is preparing the update

- **WHEN** the ZIP is already with the macOS native updater and the user switches channels
- **THEN** Desktop waits for native preparation to settle before checking the new channel
- **AND** the previous Install latest request does not trigger a restart
- **AND** a preparation failure does not appear as an error on the new channel
