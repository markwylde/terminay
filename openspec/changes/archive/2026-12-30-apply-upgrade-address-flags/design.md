## Context

The CLI can recognize a current release from channel metadata or by staging the same build. Both paths share the install lock and already-current release outcome. The systemd unit reads the install's environment on restart, which is also how a changed address takes effect.

## Goals

Apply the same address derivation, override, and clear rules on both already-current paths and restart once even when the unit also needs repair.

## Decisions

- Handle both already-current paths at a shared completion point under the existing upgrade lock. Share address derivation, file editing, and reporting with the version-changing path so flag precedence stays consistent.
- Persist the environment and install record before the restart, preserving the installed timestamp and any publication timestamp learned by staging the same build. Leave the upgrade outcome as unchanged on success because it describes the release.
- The command parser validates both flags before the upgrade acquires the lock. After saving the address settings, perform any unit repair before the same restart. Use the current service readiness check. Keep the existing no-flag message when no address settings are requested.

## Risks / Trade-offs

- A settings write can fail partway through. Replace the environment atomically while preserving its ownership, permissions, and any environment-file symlink. Restore the original contents if saving the record fails. A missing environment file must be restored by the operator so the upgrade preserves the server's identity and data paths. If restart fails, report the failure and retain the matching configuration files. An explicit retry restarts the service even when the settings on disk already match. If a unit repair cannot reload systemd, restore the prior unit so the repair is retried on the next run.
- The operation stays in the CLI and systemd boundary. It does not access workspace state.
