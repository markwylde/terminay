## Why

On a default system install, `sudo terminay daemon reset-identity` prints success and then the server never comes back: the unit exits on `EACCES` and loops under `Restart=on-failure`, so every paired device is locked out until an operator finds and fixes file ownership by hand (issue #1071). The CLI runs `terminay-server reset-identity` with plain `execFile` as root, with no drop to the run-as account, unlike the pairing commands. The server then rewrites its state in the run-as account's data root (`remote-devices.v1.json`, `remote-host-key.v1.json`, and `push-enrolments.v1.json` when revoked devices had push enrolments) as `root:root 0600`. The service runs as that account and cannot read them, because device persistence rethrows anything but `ENOENT`. Running the same command again does not help either: the server reads the device record before it rotates, so it fails on the same `EACCES`.

## What Changes

- `daemon reset-identity` runs the server's identity rotation as the installation's run-as account. When the CLI is root (by real or effective uid) and the run-as account is not root, it spawns the sub-command with the account's uid and the gid of the group named after it, as the unit's `User=` and `Group=` do. The working directory is the data root, and the environment is the account's own: `HOME`, `USER` and `LOGNAME` are the account's, and only `PATH`, locale and time-zone variables come from root.
- With the unit stopped and before the rotation, root gives the server's state files (`remote-devices.v1.json`, its fixed temporary `remote-devices.v1.json.tmp`, `remote-host-key.v1.json`, `push-enrolments.v1.json`) back to the account when root owns them, so a data root an earlier root-run reset broke recovers. Each file is opened without following links and changed through its own descriptor, and only a regular file with a single link is changed; anything else is refused. Root never walks the data root.
- If that repair fails, nothing has been rotated, so the unit is started again and the error says whether it came back. If the rotation itself fails, the unit is left stopped and the error says so: the reset may be revoking a compromised device, and starting would let it reconnect.
- The account is resolved before the unit is stopped, so an account that cannot be resolved fails the command and leaves the service running. A passwd or group entry that is malformed or out of range, or a non-root name that maps to uid or gid 0, counts as unresolved.
- When the CLI already runs as the account (user scope), or the install's run-as account is root, the sub-command is spawned as before, with no drop.
- The standalone systemd smoke gains scenario D. It installs a system-scope service with a dedicated run-as account and leaves the data root as an earlier broken reset would. It then runs `reset-identity` as root. The rotated files must be owned by the run-as account and its group, and the unit must become ready and stay up with no restarts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `daemon-cli`: adds "Identity reset runs as the run-as account" (the rotation runs as the account, which is resolved before the unit stops) and "Identity reset repairs root-owned server state" (root-owned state files are given back without following links, and a failed repair starts the unit again while a failed rotation leaves it stopped).

## Impact

- `apps/terminay-cli/src/commands/uninstall.ts` (`runResetIdentity`), and a new `apps/terminay-cli/src/asAccount.ts` for the account lookup and the privilege drop.
- `apps/terminay-cli/test/reset-identity.test.mjs` (new).
- `scripts/standalone-systemd-restart.mjs`, `scripts/standalone-systemd-restart/driver.mjs` and `scripts/standalone-systemd-restart.test.mjs` (scenario D), and `.gitea/workflows/ci.yml`, where only the step name changes to list D. The job, its needs and its bounds are unchanged.
- No server, protocol, UI or dependency change.
