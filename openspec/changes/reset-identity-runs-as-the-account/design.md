## Context

A system install runs `terminay-server.service` as a run-as account, with `User=<account>` and `Group=<account>`. That is the dedicated `terminay` account by default, or a login user named with `--run-as <user>`. Its data root is owned by `<account>:<account>` with mode 0700. Operators run the CLI with `sudo`. The commands that talk to the running server over the owner-only approval socket already reach it as the run-as account (`sendAsUser`). `daemon reset-identity` instead spawns `terminay-server reset-identity` directly, as root, while the service is stopped. The server's own code rewrites the device record, the host key and, when revoked devices had push enrolments, the push enrolments. It writes each through a temp file and a rename with mode 0600, so the new files belong to root. When the CLI starts the unit again, device persistence throws `EACCES` and the server exits before it is ready. The server also loads the device record and push enrolments at startup, before it dispatches `reset-identity`, so re-running the rotation as the account alone cannot recover such a data root.

This change crosses the privilege boundary between the root-run CLI and the unprivileged service account. Anything the CLI runs as root inside the run-as account's data root must leave state that account can read and write. Root should not run the server's code on the account's data when it does not need to.

## Goals / Non-Goals

**Goals:**
- After `sudo terminay daemon reset-identity --yes` on a system install, every file the rotation writes belongs to the run-as account and its group, and the service starts and stays up.
- A data root an earlier root-run reset left root-owned recovers through the same command.
- A failure to resolve the account, or any failure after the stop, never leaves the service stopped.

**Non-Goals:**
- Making `reset-identity` wait for readiness the way `daemon start` does. It keeps issuing `systemctl start` and reporting the rotation. The spec scenario's "becomes ready and stays running" is the service's outcome, which the systemd smoke checks.
- `end-sessions` during `daemon uninstall`. It only drains running session holders and the server desktop through their handshake, removing their records, before the unit is removed. It is a separate root-run step on the same boundary. A follow-up can move it onto the same runner; this change keeps to the command that breaks the service.
- Moving `sendAsUser` off `sudo -u`. It runs a short client against a socket and needs no data-root environment, and the spec already describes its sudo diagnostics. The two mechanisms answer different needs (decision 1).

## Decisions

1. **Drop with the spawn's uid and gid, not `sudo -u`.** The CLI passes `uid` and `gid` to `execFile`, so libuv calls `setgroups`, `setgid` and `setuid` in the child before exec. Alternative: `sudo -n -u <account>`, as `sendAsUser` does. Rejected: sudo resets the environment by default and would drop `TERMINAY_DATA_ROOT`, and it adds a dependency on sudo being installed and permitting root. The bundled server binary is already executable by the account, because the unit runs it.
2. **The group is the one named after the account.** The uid and home come from `getent passwd -- <account>`, and the gid from `getent group -- <account>`, matching the unit's `Group=<account>` and install's `chown <account>:<account>`. Alternative: the passwd primary gid. Rejected: for a `--run-as` login user whose primary group differs, files would carry a group the unit does not run as. `--` keeps a name from being read as an option. Each numeric field must be a plain decimal, and the home must be absolute. A non-root name that maps to uid 0 is refused, because the drop would then be a no-op.
3. **The child gets the account's environment and a directory it can enter.** Only `PATH`, `LANG`, `LANGUAGE`, `TZ` and `LC_*` are inherited. `TERMINAY_DATA_ROOT` is the record's data root, and `HOME`, `USER` and `LOGNAME` are the account's. The working directory is the data root. Alternative: inherit root's whole environment, as before. Rejected: it carries values such as `XDG_RUNTIME_DIR=/run/user/0` and stray `TERMINAY_*` settings that the server would validate or use. The server also reads `process.cwd()`, and root's working directory (`/root`, or a private home) is one the account cannot enter.
4. **Drop only when it changes something.** The drop applies when the CLI is root by real or effective uid, matching how the CLI already decides it is root (ADR-0184), and the run-as account is not `root`. Otherwise the sub-command runs as the caller, with the caller's environment, as before.
5. **Resolve before stopping; repair only the state files, without following links.** The account is looked up before `systemctl stop`, so a missing account or an unreadable entry fails the command with the service still running. Once the unit is stopped and before the rotation runs, root gives `remote-devices.v1.json`, `remote-host-key.v1.json` and `push-enrolments.v1.json` back to the account and its group when root owns them, so the server's startup load can read the device record again. Each file is opened with `O_NOFOLLOW`, checked through `fstat`, and changed through `fchown` on that same descriptor, so the inode checked is the inode changed; a link, a non-regular file or a file with more than one link is refused. Alternative: `chown -R <account>:<account>` over the data root, as install runs on a fresh one. Rejected: the data root is the dedicated account's home and the account writes there, and its terminals outlive a stop of the unit. A recursive root chown would follow a planted hard link to a system file (where `fs.protected_hardlinks` is off) and would flatten ownership and strip setuid bits under the home, such as rootless container storage. It is also unbounded in time.
6. **A failure after the stop starts the unit again.** If the repair or the rotation fails, the CLI starts the unit again and reports the error, saying whether the service came back. A running service with its old identity, or a half-rotated one the operator can retry, is better than a stopped one.
7. **Prove it under real systemd.** The standalone systemd smoke already installs a system-scope service with a dedicated `terminay` account in a privileged systemd container. Scenario D first leaves the device record and host key as `root:root 0600`, as the broken reset did. It then runs `runResetIdentity` as root and asserts that both files belong to the account's uid and group and that the server becomes ready. After 5 seconds it must still be the same main process with an unchanged `NRestarts`. D runs in its own container in parallel with A–C, so it adds no serial time. Every wait in it is bounded: 120 s for ready, 5 s to settle, and the driver's overall 1200 s `docker exec` limit.

## Risks / Trade-offs

- [`getent` missing] → The CLI is Linux-only and already uses `getent` at install time. A lookup failure fails the command before the service is stopped.
- [The account's supplementary groups are not applied] → The child gets only the account's own group. The data root is owned by the account and mode 0700, so the rotation needs no other group.
- [A state file the server adds later is not repaired] → The repair list is the files the server loads at startup or rewrites on reset. A new one must be added there; the unit test names the list.
- [The CLI's package is unreadable to the account] → Only the installed server binary under `<prefix>/current` runs as the account. The CLI's own files are never executed by it.

## Migration Plan

None. Behaviour changes only for `reset-identity` run as root against a non-root run-as account. Rollback is reverting the commit.

## Open Questions

None.
