## Context

Recording is server-owned ("Terminay Server recording ownership"). Each server composes a `RecordingService` behind `ServerRecordingAdapter`; the composition feeds it output, authorized input (gated live by the server's `recording.captureInput`), resize and exit, and shuts it down. Client-created terminals start recording through `recordings.start`, gated in the renderer by the server's `recording.recordNewTerminals`. Automation runs start their own recordings before spawn (`AutomationExecutor.startRecording`), by the automation's `recordSession`.

Host-opened terminals take two paths:

- **Desktop**: `createServerOwnedTerminalSession` (`electron/main.ts`) — MCP `open_terminal`/`split_terminal`/`create_project` and native folder launch. It reads `readTerminalSettings().recording` from `terminal-settings.json`, the device file the server-settings first run migrates from and leaves behind, and calls the older desktop `TerminalRecordingService` (`electron/recording/service.ts`), which writes a library (`recording-roots.json`) no screen lists. It starts only after `create` resolves, so early output is missed.
- **Standalone**: `createCompositionTerminalOpener` (`apps/terminay-server/src/mcp/openTerminal.ts`) never records.

`RecordingService` already has an unused seam for this: a `defaultRecordNewTerminals` option and `startIfEnabled(sessionId, metadata)`, "evaluated only at PTY creation".

## Goals / Non-Goals

**Goals:**
- Host-opened terminals take the recording decision from the server's settings, on Desktop and standalone.
- The recording starts before spawn, carries project and server provenance, and lives in the server's store.
- Nothing in Desktop's main process writes recordings outside the server's store.

**Non-Goals:**
- Recording-state push to open clients: a recording the host starts shows no tab indicator until a client asks for state. That is true today for any recording a client did not start itself and is a separate change.
- Terminals restored or re-created at startup: they are not new terminals and keep their behaviour.
- Deleting `electron/recording/service.ts` (still used by its own tests and e2e fixtures), its `recording-roots.json` state-file entry, or importing casts already in that library.

## Decisions

1. **One policy reader in server-core.** `recordNewTerminalsFrom(settings: SettingsObject | undefined): boolean` narrows `settings.recording.recordNewTerminals === true` defensively, as `recordingInputSettings` does for input (settings are `SettingsObject`, untyped JSON). Each server builds its `RecordingService` with `defaultRecordNewTerminals: () => recordNewTerminalsFrom(repository.settings)`, read live at creation time. Alternative — keep reading the device file and keep it in sync — rejected: the file is a migration source, and two sources of truth is the bug.
2. **Start through `RecordingService.startIfEnabled`, before spawn.** Following the automation executor, the host starts the recording after the launch resolves and before `createResolvedSession`, with `{ serverId, projectId, projectName, projectRoot, cwd, shell, cols, rows }` from the resolved launch and the workspace project. A spawn or panel registration that fails finalizes it as `failed` (before any kill could close it as completed); a shell that exits early finalizes it through the normal exit event. The host calls the service directly, not the adapter: the host is already inside the server trust boundary, and the adapter exists to authorize client requests.
3. **Desktop: a `beforeSpawn` hook on `ServerTerminalAuthority.create`.** The authority resolves the launch internally; a hook `(launch) => void` called between `resolve` and `createResolvedSession` is the narrowest way to reach that point. `createServerOwnedTerminalSession` passes a hook that calls `startIfEnabled`. Errors from the hook are swallowed by the caller: recording never blocks the PTY. Input capture is not passed, so it follows the server's live `recording.captureInput` setting, as for client starts.
4. **Standalone: the opener takes an optional `recordings` handle** (`startIfEnabled`, `finalize`) and does the same around `createResolvedSession`. `cli.ts` passes its `RecordingService` and wires `defaultRecordNewTerminals` from its settings repository.
5. **Remove the older writer from `main.ts`.** With its only start path gone it records nothing; its construction, output/exit feeds, `onAcceptedWrite`/`onAcceptedResize` feeds, imports and the stale comment about it go, and the desktop shutdown's nullable `recordings` member is passed `null`. The server composition already finalizes server recordings on exit and shutdown. Source tests that slice `main.ts` around those callbacks are updated.

Boundaries crossed: Electron main (privileged host) and the standalone MCP host calling their own server's `RecordingService` — both inside the server trust boundary; no renderer or remote client gains reach.

## Risks / Trade-offs

- [A cast already written by the older writer stays unlisted] → Out of scope; nothing new is written there.
- [`startIfEnabled` returns `status: 'failed'` on storage errors instead of throwing] → Callers ignore the state; tests cover both a `failed` return and a throw.
- [Source-level contract on `main.ts` is brittle] → Paired with behavioural tests of the policy reader, `startIfEnabled`, the adapter listing, and the standalone opener.

## Migration Plan

None: no stored data or schema change. Rollback is a revert.

## Open Questions

None.
