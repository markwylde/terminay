## Why

A user who edits an enabled SSE or file-watch trigger's prompt, name or gate, and leaves its source unchanged, sees the edit ignored: the next event still starts a session with the old prompt and old name, an added gate never runs, and a removed gate still runs. The edit only takes effect after something unrelated restarts the source's worker. This breaks the existing contract that edits apply to firings that occur after the edit (issue #1055).

The cause is that a running source worker records each event from the trigger definition it was launched with, while saving a trigger restarts the worker only when its condition changes.

## What Changes

- An event a running source reports is recorded with the trigger's saved name, prompt and gate at the moment the event is accepted, not the definition the worker started with.
- A condition failure follow-up raised by a running source names the trigger by its saved name.
- An edit that leaves an enabled SSE or file-watch trigger's source unchanged still does not restart its worker, so an SSE stream keeps its connection and cursor and a file watch keeps its baseline.
- A firing recorded before the edit keeps the name, prompt and gate it was recorded with (unchanged).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-triggers`: adds a requirement that edits reach a running SSE or file-watch source's next event without restarting it.

## Impact

- `packages/server-core/src/botService/triggers.ts`: event admission and health reporting resolve the saved trigger of the same bot before recording a firing or naming the trigger.
- `packages/server-core/test/bot-trigger-gate.test.mjs`: reproduction tests for SSE and file-watch sources.
- `openspec/specs/bot-triggers/spec.md`: the new requirement is synced in this pull request so its `@covers` tags resolve.
- No protocol, storage format or UI change.
