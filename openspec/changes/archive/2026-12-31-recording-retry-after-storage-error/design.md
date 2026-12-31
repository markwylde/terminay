## Context

The server's recording service caches a failed capture state per session so views can show its error. An explicit start currently returns that state before attempting storage. The shared terminal tab also disables the action when it presents a failure.

## Goals / Non-Goals

**Goals**

- Allow the same running terminal to start a new recording after a transient failure.
- Show the last failure while the recording service is waiting for another attempt.

**Non-goals**

- Automatic retries, polling, or backfilling output.
- New persistence or protocol fields for a failed attempt that never created a cast.

## Decisions

- A failure is reporting state. Let an explicit start go through the existing ownership, running-session, and storage checks. A failed attempt replaces the cached failure and publishes the latest error. A successful attempt clears the cached failure when it installs the new writer. Repeated starts while a writer is active use that writer. Stopping an inactive session preserves its failure.
- Keep automatic policy limited to PTY creation and retain its guard for a session that already failed. Output on an inactive session follows the existing no-writer path.
- Enable the existing tab menu action on a running terminal while leaving the failure indicator visible. The tab sends its existing recording command, and server lifecycle events switch each view of that tab to active capture.

## Risks / Trade-offs

- A stale cached failure could reappear after stopping a successful retry. Assert the post-stop workspace state references the new recording and is idle.
- A writer failure can leave an existing failed cast. A new attempt opens its own cast through the existing storage boundary and preserves any earlier stored cast and sidecar.
