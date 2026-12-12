## 1. Reproduce

- [x] 1.1 Add `apps/terminay-server/test/standalone-settings-migration-backup-per-revision.test.mjs` (an earlier `.pre-migration.json` plus a schema 2 source) and run it on unchanged code. Verified: it fails because only the earlier backup exists after the schema 3 migration.

## 2. Shared backup writer

- [x] 2.1 Add `packages/server-core/src/settings/migrationBackup.ts` with `settingsMigrationBackupPath()` and `writeSettingsMigrationBackup()` as design.md decisions 1–4 describe (per-schema/revision name, `0700` directory, temp + `fsync` + exclusive link with `wx` fallback, `0600`, keep on identical bytes, digest-suffixed sibling on different bytes, fail closed on read errors and on a damaged digest file) and export it from the settings index. Verified by 2.2.
- [x] 2.2 Add `packages/server-core/test/settings-migration-backup.test.mjs` covering: versioned, unversioned, malformed (negative, float, string, `../x`) and non-object sources; directory `0700` and file `0600` on POSIX; retry with identical source; a different source under the same name and its retry; a third distinct source; earlier files never changed; a damaged digest file and an unreadable existing backup both throw; no temporary files left behind. Verified: after `npx turbo run build --filter=@terminay/server-core...`, `node --test --test-force-exit --test-timeout=120000 test/settings-migration-backup.test.mjs` passes.

## 3. Hosts

- [x] 3.1 Standalone `createStandaloneSettingsRepository` (`apps/terminay-server/src/cli.ts`) uses the shared writer. Tighten the reproduction test to assert the exact name `settings.v1.json.pre-migration.schema-2.revision-7.json`, and update `standalone-settings-migration.test.mjs` so its crash-then-retry seeds the new `schema-none.revision-none` name and asserts the backup holds the legacy source. Verified: both tests pass after `npm run build` and `npm run build:postcompile` in `apps/terminay-server`.
- [x] 3.2 Add `backupDesktopServerSettings(file, source)` to `electron/desktopStateFiles.ts` and use it from `embeddedServerSettings` in `electron/main.ts`. Add `scripts/desktop-settings-migration-backup.test.mjs` (esbuild bundle, like `durable-desktop-state.test.mjs`) proving Desktop writes the same name and bytes as the shared writer for an unversioned and a schema 2 source, and keeps an earlier backup; add it to the `smoke` test list beside `durable-desktop-state.test.mjs`. Verified: the test passes, and `grep -rn "pre-migration.json\`" electron apps/terminay-server/src` finds no fixed-name writer.
- [x] 3.3 `e2e/corrupt-state.spec.ts` exempts both `<file>.pre-migration.json` and `<file>.pre-migration.<…>.json` (`/\.pre-migration(?:\.[^/]+)?\.json$/u`), and the `stateFileRegistry.ts` comment describes both. Verified by reading the filter, `node scripts/durable-desktop-state.test.mjs` still passing, and the E2E corrupt-state shard in CI (Docker-isolated, per AGENTS.md).

## 4. Check

- [x] 4.1 `npm run lint`, root `npx tsc --noEmit`, `npm run typecheck:workspaces`, `npm run check:boundaries`, and the server-core and terminay-server Node suites pass (workspace dependencies built first). Verified by their exit status.
- [x] 4.2 `openspec validate --specs --no-interactive` and `openspec validate settings-migration-backup-per-revision --type change --no-interactive` pass, as in CI. Verified by their output.
