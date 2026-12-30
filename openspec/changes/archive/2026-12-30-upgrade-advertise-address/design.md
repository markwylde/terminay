## Context

Systemd reads the daemon's environment file when it starts the process. A version-changing upgrade starts and checks the new release before it persists address flags. The existing restart condition checks only for a public host. The already-current upgrade path already uses the shared address resolution, persistence, reporting and restart helpers.

## Decisions

- Use the presence of the shared address update to decide whether to restart and report. An explicit empty value is an update. Changes that include a public host still share one restart, and a release upgrade without address flags needs only its ordinary start.
- Save both configuration files before restarting. Reuse the existing atomic environment replacement and restoration on record-write failure. Keep the release switch, health check, rollback and release outcome in their existing order. This keeps address configuration at the operator CLI and systemd boundary, within the install-wide lock.
- Reuse the service restart helper so the CLI waits for readiness and warns on timeout. Report the address settings after systemd accepts the restart and the readiness wait ends. If systemd rejects the restart, surface the error and retain the saved settings. Repeating the command with the flags uses the already-current path to retry applying them.

## Risks / Trade-offs

Address updates cost a second service startup during a release upgrade. Applying settings on the first startup would instead require extending the release rollback to restore operator-managed configuration. Reusing the existing post-switch restart keeps that rollback independent of address edits.
