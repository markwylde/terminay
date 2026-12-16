## 1. Reproduce

- [x] 1.1 Add `scripts/host-terminal-recording-policy.test.mjs` asserting `createServerOwnedTerminalSession` takes the policy from the server settings and starts through the server `RecordingService`, with no older writer in `main.ts`; run it on unchanged code. Verified by: the run fails on both assertions (recorded in the PR).

## 2. Server-core policy

- [x] 2.1 Add `recordNewTerminalsFrom(settings)` in `packages/server-core/src/recordingService/` and export it. Verified by: 4.1.

## 3. Host paths

- [x] 3.1 `ServerTerminalAuthority.create` accepts `beforeSpawn(launch)`, called after the launch resolves and before `createResolvedSession`. Verified by: 4.3 and typecheck.
- [x] 3.2 Desktop: build the embedded `RecordingService` with `defaultRecordNewTerminals` from `embeddedServerSettings`; `createServerOwnedTerminalSession` calls `startIfEnabled` from `beforeSpawn` with project/server/launch metadata, swallows errors, and finalizes `failed` if create throws. Verified by: 1.1 passes.
- [x] 3.3 Desktop: remove the older `TerminalRecordingService` construction, feeds, imports and stale comment from `main.ts`; pass `recordings: null` to the desktop shutdown; update source tests that slice around `onAcceptedWrite`/`onAcceptedResize`. Verified by: `npx tsc --noEmit -p .`, lint, and 4.4 pass.
- [x] 3.4 Standalone: `createCompositionTerminalOpener` takes optional `recordings` and starts by `startIfEnabled` before `createResolvedSession`, finalizing `failed` on spawn failure; `cli.ts` wires it and `defaultRecordNewTerminals`. Verified by: 4.2.

## 4. Tests and checks

- [x] 4.1 Server-core test: `recordNewTerminalsFrom` narrows bad shapes to false; a `RecordingService` with the policy records on `startIfEnabled` only when on, reads the live value, and the adapter lists the recording for its project. Tag `// @covers recording: Host-created terminals follow the server recording setting`. Verified by: `npm run test:ci -w @terminay/server-core` (bounded).
- [x] 4.2 Standalone opener test: setting on → recording started before spawn with project metadata; off → none; recording throws → terminal still opens; spawn fails → recording finalized `failed`. Same tag. Verified by: bounded `node --test`.
- [x] 4.3 Register any new `scripts/*.test.mjs` in a CI-run `package.json` script. Verified by: `scripts/script-test-reachability.test.mjs` passes.
- [x] 4.4 Sync the delta into `openspec/specs/recording/spec.md`; run `node scripts/spec-coverage.mjs`, `openspec validate --all`, lint, root typecheck, and the affected tests (`desktop-shutdown`, `task9-graceful-shutdown`, `orphaned-electron-feature-ipc`, `local-desktop-diagnostics-boundaries`, `task9-server-owned-recording`, `server-terminal-authority-folders`, `recording-service`). Verified by: all pass.
