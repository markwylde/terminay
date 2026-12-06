## Why

When a client opens a settings or macros surface it starts a read of the
selected server's state and subscribes to change events. If a change event
arrives before that read resolves, the read's result is applied afterwards even
though it carries an older revision. The client then shows state the server has
already replaced, and the next save fails or drops the change. For terminal
settings this is any settings window; for macros it is the Command Bar's macro
list, which reads through `useMacroSettings`. (The Macros editor already keeps
the newest revision when it adopts a library.)

## What Changes

- The macro library hook keeps the newest revision it has seen and ignores a
  load result whose revision is older, so a change event that arrives before the
  initial read is never rolled back. It starts a fresh revision series when the
  selected server's client changes.
- The shared terminal-settings client records the newest server revision it has
  observed and ignores a read, update, reset, or change event whose revision is
  older, so a slow operation cannot replace a newer change.
- A state that carries no revision is applied unchanged and does not lower the
  newest revision seen.
- A read that fails after a newer change has been applied leaves that change in
  place instead of reporting a load error over it.
- A reproduction test exercises both races against the unchanged code and
  asserts the newer revision survives.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `macros`: the selected server's macro library keeps the newest revision when a
  change arrives before the initial read resolves.
- `settings-shortcuts-and-desktop-integration`: a settings state older than the
  newest seen is ignored, and a failed read does not replace a newer change.

## Impact

- `src/hooks/useMacroSettings.ts` (macro library hook, read by the Command Bar)
  and `src/hooks/useTerminalSettings.ts` (server terminal-settings client).
- `scripts/settings-load-revision.test.mjs`, added to the fast gate in
  `package.json`.
- No protocol, server, Electron, storage, or dependency changes.
