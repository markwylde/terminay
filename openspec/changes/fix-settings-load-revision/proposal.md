## Why

When a settings window opens it starts a read of the selected server's state
and subscribes to change events. If a change event arrives before that read
resolves, the read's result is applied afterwards even though it carries an
older revision. The window then shows state the server has already replaced, and
the next save fails or drops the change. The same race exists for the macro
library, where the editor can be left showing the old library.

## What Changes

- The macro library hook keeps the newest revision it has seen and ignores a
  load result whose revision is older, so a change event that arrives before the
  initial read is never rolled back.
- The shared terminal-settings client records the newest server revision it has
  observed and ignores a read, update, reset, or change event whose revision is
  older, so a slow read cannot replace a newer change.
- A state that carries no revision is still applied, so a server or transport
  that does not report one behaves exactly as before.
- A reproduction test exercises both races against the unchanged code and
  asserts the newer revision survives.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `macros`: the macro library keeps the newest revision when a change arrives
  before the initial read resolves.
- `settings-shortcuts-and-desktop-integration`: a settings read never rolls back
  a newer change event.

## Impact

- `src/hooks/useMacroSettings.ts` (macro library hook) and
  `src/hooks/useTerminalSettings.ts` (server terminal-settings client).
- `scripts/settings-load-revision.test.mjs`, added to the fast gate in
  `package.json`.
- No protocol, server, Electron, storage, or dependency changes.
