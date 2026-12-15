## Why

On a remote server, expanding a folder and then another before the first
folder's watch has subscribed leaves a watch running on the server — sometimes
two for the same folder — that keeps publishing events nobody reads, until the
client disconnects (issue #1067). The server pays for the watch and the stray
events for the rest of the session. The same happens when a watch's subscription
fails: the watch was already started and is never stopped.

The Explorer's watch effect starts one server-owned watch per expanded folder
and keeps a cleanup for each. A watch whose subscription is still in flight when
the effect re-runs is appended to an already-run cleanup list and never stopped;
a watch whose subscription fails is never stopped either.

## What Changes

- When the effect run that started a folder's watch is superseded before the
  watch's subscription returns, the Explorer stops that watch and releases its
  subscription, so each expanded folder has exactly one watch.
- When subscribing to a watch that was started fails, the Explorer stops that
  watch before falling back.
- A browser-harness test drives the real explorer hook through both races and
  asserts the server has no watch it should not: one per expanded folder, none
  for a collapsed or failed folder, none after the explorer unmounts.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-explorer-and-folder-tabs`: adds a requirement that a superseded or
  failed watch attempt leaves no watch running.

## Impact

- `src/workspace/useFileExplorerController.ts`: the expanded-folder watch
  effect.
- New `scripts/file-explorer-watch-cleanup.test.mjs`, run by
  `npm run test:scripts:browser`.
- No protocol, server, client, or UI change.
