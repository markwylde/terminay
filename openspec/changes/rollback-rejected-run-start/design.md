## Context

The server owns run history and serializes its writes. The run log exposes the initial entry in memory while the backend commit is pending. The executor reserves capacity during that wait and registers the active run once the commit succeeds.

## Goals

Remove a rejected initial entry before the write queue advances. Preserve the existing history and the executor's schedule and concurrency reservations.

## Decisions

- Capture the automation's previous history when inserting a new running entry. Restore that history if the backend commit rejects, including any finished entry displaced by the failed insert. Handle the restore inside the queued mutation so that the next write sees the restored state.
- Keep the pending entry visible during the commit and preserve the existing error and notification behavior. Successful writes continue to notify listeners after commit. Updates to an existing run retain their in-memory state on failure so a run that ended still appears finished.

## Risks / Trade-offs

A blanket rollback would make a finished run appear active if its completion write fails. Limiting rollback to new running entries follows the executor's admission boundary and preserves completion handling.
