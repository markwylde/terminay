## Why

While the server Settings shows is reconnecting, Settings stays on it, but its header still offers **Reset to defaults…**. Confirming the prompt, which names that server, resets the settings of another connected server (issue #1536). Settings also reads that other server's settings in the meantime.

## What Changes

- While the server Settings shows is out of reach, no settings read or change meant for it goes to any other server.
- Its unavailable page offers no reset.
- This device's settings stay editable meanwhile.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: a dropped server takes no settings request to another one.

## Impact

- `src/web/ConnectedWebRendererWorkspace.tsx`, `src/components/SettingsWindow.tsx`, `src/hooks/useTerminalSettings.ts`, `src/services/serverApplicationFeatureClients.ts`, `package.json`.
- New Chromium test `scripts/settings-dropped-server-writes.test.mjs` and harness, in `test:scripts:browser`.
- No protocol, server or privilege change.
