## Why

Operators can lose access when the daemon keeps advertising an old address after an address change. Issue #1524 shows that both ways of finding an already-current release discard the address flags.

## What Changes

- Apply `--public-host` and `--advertise-address` on a systemd install even when the active release is current. An empty advertised address clears the stored candidate.
- Update the service environment and install record, restart the service, and report the applied settings.

## Capabilities

### New Capabilities

### Modified Capabilities

- `daemon-cli` specifies address changes on an already-current release.

## Impact

The daemon upgrade command and local release and systemd fixture tests.
