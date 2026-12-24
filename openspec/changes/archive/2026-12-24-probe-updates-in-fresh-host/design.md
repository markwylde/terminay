## Context

`ExtensionHost.start` is a no-op while it has a child. The composition's probe called `ExtensionHostManager.start` then `stop` on the extension's one shared host.

## Goals / Non-Goals

**Goals:** a probe really starts the candidate slot, and has no effect on the running version.

**Non-Goals:** changing what a failed built-in reconciliation records; automatic rollback when a version passes its probe and fails later; draining active uses; giving the probe separate data.

## Decisions

`ExtensionHostManager.probe(descriptor)` builds a new `ExtensionHost`, starts it, checks contribution ownership against other extensions, and stops it. The host is never added to the manager, so it publishes nothing, is not supervised, and has no earlier crash, backoff or quarantine state.

- The temporary host takes no state-change observer, so a probe can neither schedule nor cancel a restart of the running version. It is stopped on every path, including server shutdown while it is in flight.
- It takes the same brokers as the old probe, because an extension may need them to activate. The boundary crossed is unchanged: the candidate is confirmed, trusted extension code in its own child process, under its own identity and declared permissions.
- A failed update is reported as a failed install is (`unavailable` with a bounded message), since the dispatcher reduces any other error to `command failed`.
- The manager clears quarantine and the crash window when a host is next started on a different slot. Quarantine is evidence about the replaced code, and every path that changes the slot (update, install, rollback, override removal, built-in replacement) is covered in one place. Without this the pointer would move to a version the server then refuses to start.
- Keeping it in the manager preserves the ownership check the old probe made through `start`, before the pointer moves.
- The temporary host's `restart-scheduled` record is dropped: nothing restarts it. Its other lifecycle records are kept so a failed probe can be diagnosed.
- Rejected: stopping the shared host before probing. A failed update would still interrupt the working version.

## Risks / Trade-offs

- [The old and new versions run at once for the length of the probe and share the extension's config, data and cache directories] → The probe only activates and deactivates; no source, session or method is invoked. A scratch directory would make the probe pass or fail on data the real start never sees.
- [The data snapshot taken for an update is now copied while the old version runs] → No data migration is registered in production, so the snapshot is never restored from.
