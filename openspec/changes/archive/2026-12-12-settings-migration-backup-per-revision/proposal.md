## Why

An install that has been migrated once loses its rollback point on every later
settings migration. Both the standalone server and Desktop write the backup to a
single fixed name, `<settings file>.pre-migration.json`, with an exclusive create,
and treat "already exists" as success. So the second migration (for example the
schema 2 → 3 `convertEol` reset) replaces the user's settings while reporting a
backup that is really the first migration's source (issue #1044).

## What Changes

- Each settings migration backup is named by the source's schema version and
  revision, so every migration writes its own file beside earlier ones.
- A retry of the same migration finds its own backup and keeps it; a different
  source that happens to carry the same schema and revision is still kept, in a
  file distinguished by a digest of its content. An existing backup is never
  overwritten and never stands in for a different source.
- A backup is written durably and atomically before the settings are replaced,
  and a backup that cannot be written or checked stops the migration instead of
  letting it proceed with no rollback point.
- The standalone server and Desktop share one backup writer, so the two hosts
  cannot drift apart again.
- Backups already on disk under the old `.pre-migration.json` name are left
  alone.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-owned-workspace-state`: server settings migration keeps a distinct,
  never-overwritten backup of each source it migrates, not only the first.

## Impact

- `packages/server-core/src/settings/` — new shared migration-backup writer.
- `apps/terminay-server/src/cli.ts` and `electron/main.ts` — settings backends
  call the shared writer instead of each writing a fixed name.
- `e2e/corrupt-state.spec.ts` and `electron/stateFileRegistry.ts` — recognise
  the per-source backup names as write-once backups, not unregistered state.
