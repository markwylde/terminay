## Context

`ServerSettingsRepository.loadNow()` (`packages/server-core/src/settings/repository.ts`)
calls `backend.backup(raw)` and then `backend.commit(migrated)` whenever the
stored settings differ from their migrated form. Two backends implement
`backup`:

- standalone server, `createStandaloneSettingsRepository` in
  `apps/terminay-server/src/cli.ts`, for `settings.v1.json`;
- Desktop, `embeddedServerSettings` in `electron/main.ts`, for
  `server-settings.v1.json`.

Both write `<file>.pre-migration.json` with `flag: 'wx'` and ignore `EEXIST`.
The `wx` + ignore was meant to keep a crash-then-retry from overwriting the
first backup, but it equally makes every later migration (schema 2 → 3 today)
"succeed" with no backup of its own source. Reproduced by
`apps/terminay-server/test/standalone-settings-migration-backup-per-revision.test.mjs`.

## Goals / Non-Goals

**Goals:**

- Every migrated source stays recoverable, on both hosts.
- A crash-then-retry neither overwrites nor duplicates a backup.
- One implementation shared by both hosts.

**Non-Goals:**

- Pruning old backups, a restore command, or changing what is migrated.
- Renaming or moving backups already written as `.pre-migration.json`.
- Backups for other state stores (workspace, macros), which have their own
  rollback paths.

## Decisions

1. **Name by source schema and revision.** The backup path is
   `<settings file>.pre-migration.schema-<S>.revision-<R>.json`, where `S` is the
   source's `schemaVersion` and `R` its `revision`, each only when it is a
   non-negative safe integer, and `none` otherwise (unversioned Desktop device
   settings, the first standalone shape, a non-object or malformed source). Only
   digits or `none` ever reach the file name, so a source cannot steer the path.
   This is what the issue asks for and makes the file self-describing for an
   operator rolling back.
   *Alternative:* a timestamp per write. Rejected: a retry would add a copy each
   time, and the name would say nothing about what it holds.

2. **Durable, exclusive, never overwritten (ADR-0088 durability boundary).** The
   bytes are `JSON.stringify(source)` as UTF-8, as the hosts wrote before. They
   are written to a temporary file in the same directory (mode `0600`), flushed
   with `fsync`, then published with an exclusive `link(temporary, target)`, the
   directory flushed and the temporary removed. A crash therefore leaves either no
   backup or a complete one, never a torn file under the backup's name. When
   `link` fails for any reason other than `EEXIST` (filesystems without hard
   links report that with many codes, e.g. `EPERM`, `ENOTSUP`, or `EISDIR` on
   Windows FAT/exFAT), the writer falls back to an exclusive `wx` open, write and
   `fsync` of the target, and only that write's failure stops the migration. A
   write that fails after creating its file removes that file again, so a
   failed attempt never leaves a partial backup that blocks the next one, and
   cleanup of the temporary file is best-effort so it never changes the
   outcome of a backup that was published.
   The parent directory is created with mode `0700`.

3. **Same name, same bytes = the same backup; otherwise keep both.** On `EEXIST`
   the writer reads the existing backup. Identical bytes mean this migration was
   already backed up (a retry), and nothing is written. Different bytes (a
   hand-edited file, a downgrade that rewrote the same revision, or a torn file
   from an older build) go to
   `<…>.revision-<R>.<first 16 hex of SHA-256 of the bytes>.json` the same way.
   There, `EEXIST` with identical bytes is the same backup; any other content
   under a name derived from the content is a damaged backup and the write fails.

4. **Fail closed (ADR-0173 read-error boundary).** Any error other than
   `EEXIST` while writing, and any error reading an existing backup (including a
   racing `ENOENT`, `EACCES`, `EIO` or `EISDIR`), is thrown. The repository then
   records a failed migration and does not commit, so the stored settings are not
   replaced without a rollback point; the next load tries again.

5. **One shared writer in `@terminay/server-core` settings.**
   `settingsMigrationBackupPath(settingsPath, source)` and
   `writeSettingsMigrationBackup(settingsPath, source)` live in
   `packages/server-core/src/settings/migrationBackup.ts` and are exported from
   the settings index. The standalone backend calls it directly. Desktop calls it
   through `backupDesktopServerSettings` in `electron/desktopStateFiles.ts`,
   beside the other server-settings file helpers, so it can be tested without
   Electron. It runs only in the server process and the privileged Electron main
   process; renderer code never sees it (Electron privilege boundary unchanged).

6. **Write-once backups stay outside the state registry (ADR-0088 registry).**
   The corrupted-data-root E2E suite and `stateFileRegistry.ts` exempt both the
   older `<file>.pre-migration.json` and the new `<file>.pre-migration.<…>.json`
   names.

## Risks / Trade-offs

- [Backups accumulate, one per migration] → Settings files are small and
  migrations are rare (once per schema bump); pruning is out of scope.
- [A fresh Desktop install writes a backup of the device settings it migrates
  from on first launch] → Same as before this change, under the new
  `schema-none.revision-none` name; the corrupt-state suite exempts it.
- [Backups hold the unredacted source, which for the oldest shapes can include
  secret fields before they move to the vault (ADR-0011 says backups carry
  redacted metadata)] → Pre-existing and needed for an exact rollback; kept
  owner-only (`0600` file, `0700` directory) inside the data root that already
  holds those settings. Not widened by this change.
- [A damaged digest-named backup blocks migration] → Only reachable by editing or
  corrupting a content-addressed file; failing closed is the safe outcome and the
  error names the file.
- [Old `.pre-migration.json` files keep their old name] → They remain valid
  rollback points; the new names never collide with them.

## Migration Plan

Ships with the server and Desktop. Nothing to migrate: the next settings
migration writes its per-source backup; existing backups stay. Rollback of this
change is a plain revert; files it wrote are inert.

## Open Questions

None.
