## Why

After installing a new daemon release, the server can keep offering its old ICE candidate even though `daemon status` reports the new address or no address. An operator who sets or clears `--advertise-address` needs the running server to use that setting when the command finishes.

## What Changes

- Restart the upgraded systemd service after saving the requested address settings, including an explicit clear.
- Report the address applied or cleared using the same output as the already-current path.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `daemon-cli` covers applying advertised ICE settings to the running service during a version-changing upgrade.

## Impact

The change is in the daemon CLI's systemd release upgrade and its CLI tests.
