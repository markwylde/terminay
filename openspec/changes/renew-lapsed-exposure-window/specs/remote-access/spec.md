## MODIFIED Requirements

### Requirement: Pairing room lifecycle and QR rotation

A pairing room SHALL be one-time and short-lived. Exposure and the signed reconnect host (`device-host-ready`) SHALL stay up until the administrator stops exposure. Pairing-room expiry, pairing-socket close, or minting a replacement QR SHALL NOT close live WebRTC peers or unregister the reconnect host. The exposing host SHALL refresh `device-host-ready` before that registration expires. When a pairing room is within seconds of expiry, or after a pairing client has connected, Desktop SHALL mint a replacement room and visibly refresh the QR card without disconnecting live clients or dropping reconnect availability. A standalone server SHALL mint a pairing room on request however long ago the previous one expired, without a restart. A server whose exposure has been stopped or shut down SHALL NOT be re-exposed by a room replacement.

#### Scenario: QR left on screen stays live

- **WHEN** a pairing room approaches expiry while its QR is displayed
- **THEN** a replacement room is minted and the QR card visibly refreshes
- **AND** live clients stay connected and reconnect availability is retained

#### Scenario: New pairing URL preserves existing state

- **WHEN** the administrator generates another pairing URL
- **THEN** the stable session origin, registered devices, live connections, and server-owned PTYs are unchanged

#### Scenario: Pairing success animation keeps the QR visible

- **WHEN** a browser completes pairing
- **THEN** the QR stays visible while a checkmark draws over it and the modal then closes
- **AND** the QR does not vanish or become a preparing message while that overlay runs

#### Scenario: Exposing long after startup

- **WHEN** a standalone server started without `--expose` has been running longer than a pairing room lives and the administrator selects **Expose this server…**
- **THEN** the server is exposed and advertises a fresh pairing URL without a restart

#### Scenario: New pairing link after a standalone host slept

- **WHEN** an exposed standalone server's machine sleeps for longer than its pairing room and reconnect availability last and the administrator then creates a pairing link
- **THEN** a fresh pairing URL is advertised without a restart

#### Scenario: Exposure toggled after a standalone host slept

- **WHEN** an exposed standalone server's machine sleeps that long and the administrator then turns exposure off and on
- **THEN** the server is exposed with a fresh pairing URL without a restart

#### Scenario: Stopped exposure stays stopped

- **WHEN** a server's exposure has been stopped or shut down and a replacement room is requested
- **THEN** no room is minted and the server is not exposed
