## Why

A file-watch trigger stops firing once its watched folder is swapped for a new
one (`mv site site.old && mv site.new site`, a common deploy step). The swap
fires once, then edits in `site` are never seen again until the worker
restarts, while the trigger still reports that it is watching (#1473).

The worker records its kernel watches by path and skips a path it already has.
A renamed folder keeps its kernel watch under the old path, so the folder that
takes the path is never watched.

## What Changes

- The file source removes a watch by its watch descriptor when its path or
  inode no longer matches, instead of skipping any path it has seen.
- A watched folder that is moved or deleted has its watch, and the watches
  below it, dropped. Whatever takes the path is watched.
- A folder replaced at or above the watched path is compared and reported even
  when include or exclude patterns do not match the folder's own name.
- A configured path with a trailing slash is watched like any other.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-triggers`: adds the requirement that a file watch follows its path.

## Impact

- `docker/terminay-bot/bin/terminay-source` (file source only).
- New test `packages/server-core/test/bot-files-source-swap.test.mjs`.
- Ships with the bot image; no protocol, setting or UI change.
