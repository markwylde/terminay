## 1. Reproduce

- [x] 1.1 Move the settings, macro and paired-device factories from `cli.ts` into `apps/terminay-server/src/standaloneStateFiles.ts` unchanged, and export them from `index.ts`. Verified: `npx turbo run build --filter=@terminay/server...` builds.
- [x] 1.2 Add `apps/terminay-server/test/standalone-state-files.test.mjs`, tagged `// @covers server-runtime-and-protocol: Standalone settings, macros and paired devices survive power loss`, covering each scenario, including CLI runs (no good copy → clean exit; empty settings, macros and devices with good `.previous` → server reaches ready). Verified: it fails on the unchanged factories (bounded `node --test --test-force-exit --test-timeout=120000`).

## 2. Durable stores

- [x] 2.1 Settings: load with `loadCanonicalState(path, 'server-settings', { validate: plain object, mode: 0o600 })`; commit with `mkdir(0o700)` then `writeFileDurably(..., { mode: 0o600, keepPrevious: true })`. Verified: settings tests pass.
- [x] 2.2 Macros: load with `loadCanonicalState(path, 'macros', { validate: object or array, mode: 0o600 })`; commit as settings. Verified: macro tests pass.
- [x] 2.3 Paired devices: load with `loadSecretStateSync(file, 'remote-devices', ...)` validating with `RemoteDeviceAuthentication.restore` on a throwaway registry, returning `[]` for none; save with `mkdirSync(0o700)` then `writeFileDurablySync(file, ..., { mode: 0o600 })`. Verified: device tests pass, including a refused record and a read error, and no `.previous` is written.
- [x] 2.4 `cli.ts` awaits `macros.load()` at startup. Verified: CLI test with a corrupt macros file and no copy exits 1 naming `macros`.
- [x] 2.5 After composition, the server writes each `takeStateRecoveryNotices()` notice to stderr, naming the store only. Verified: CLI test asserts the restored and reset lines.
- [x] 2.7 Prune push enrolments to the trusted devices after the list loads, and report recoveries on every command, before readiness and before an unreadable-state exit; macros the repository refuses count as corrupt. Verified: `--status` test with a corrupt list and an enrolment; macro duplicate-id test.
- [x] 2.6 A corrupt settings file with no copy exits through `exitOnUnreadableState`. Verified: CLI test asserts status 1, the store message, no stack trace, files unchanged.

## 3. Docs, spec and checks

- [x] 3.1 Runbook "Starting a corrupt store fresh" lists settings and macros among canonical files with a `.previous`, and paired devices among the fail-closed ones. Verified: read the section.
- [x] 3.2 Sync the delta into `openspec/specs/server-runtime-and-protocol/spec.md`. Verified: `node scripts/spec-coverage.mjs` passes.
- [x] 3.3 `npm run lint`, server `tsc`, `npm run test --workspace @terminay/server` (bounded), `openspec validate --specs` and `openspec validate standalone-state-files-durable --type change --strict` pass. Verified: command output.
