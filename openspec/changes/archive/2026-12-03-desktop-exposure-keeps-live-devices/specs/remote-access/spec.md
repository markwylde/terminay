## ADDED Requirements

### Requirement: Device trust carries across a replaced exposure

When the exposing host replaces its exposure — rotating it, exposing again at another session origin, or resetting identity — the replacement SHALL start with the device records of the exposure it replaces as they stand at the moment of replacement. A revoked device SHALL stay revoked and a paired device SHALL stay paired, including changes made while the replacement was being prepared. The host SHALL save that same device list on its next device write.

#### Scenario: Revocation survives rotation

- **WHEN** a device is revoked and the exposing host then rotates its exposure
- **THEN** the device is still revoked and cannot sign in
- **AND** every other paired device is still paired

#### Scenario: Paired devices survive a new session origin

- **WHEN** a device is revoked, another is paired, and the host is exposed again at another session origin
- **THEN** the revoked device is still revoked and the paired device is still paired

#### Scenario: A change made during rotation is kept

- **WHEN** a device is revoked or paired on the current exposure while a rotation is still connecting its replacement
- **THEN** that revocation or pairing is in effect on the replacement

#### Scenario: The next save keeps the carried trust

- **WHEN** the host saves its device list after replacing its exposure
- **THEN** the saved list shows revoked devices revoked and paired devices paired

## MODIFIED Requirements

### Requirement: Server identity reset

The exposing host SHALL offer **Reset server identity** on Desktop and as the standalone `reset-identity` command. It SHALL generate a new server host key, revoke every registered device, close every live remote connection, and require a new pairing ceremony on each device. It SHALL require an explicit confirmation naming the number of devices that will lose trust.

#### Scenario: Reset invalidates prior trust

- **WHEN** the administrator confirms **Reset server identity**
- **THEN** a new host key is in use, all devices are revoked, and every reconnect shows a server identity change requiring re-pairing

#### Scenario: Reset stays in effect after the exposure is replaced

- **WHEN** the administrator resets server identity while the server is exposed
- **THEN** every device is still revoked after the host replaces its exposure under the new host key, and none can sign in

#### Scenario: Reset before the server is exposed

- **WHEN** the administrator resets server identity on a host that has paired devices but has not exposed the server since it started
- **THEN** every saved device is revoked and saved as revoked, and none can sign in once the server is exposed
