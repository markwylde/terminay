## Why

Closing any window can leave every other window on its Electron session auto-granting camera, microphone, geolocation and clipboard reads (issue #1012). `bindServerUiWindow` installs deny-all permission handlers on the window's session, and its release sets both handlers to `null`. Electron grants every request when no handler is set. Local windows, Settings included, share one session, and `secureSession` will not reinstall its policy because it has already recorded that session. So opening and closing Settings leaves the main workspace window granting everything, including `navigator.clipboard.readText()`, which bypasses the paste gate. While a window is bound, the deny-all also replaces the policy that lets dictation capture audio, so dictation's microphone request is refused.

## What Changes

- A session's permission policy is installed once, by its first owner, and is never reset to `null` or replaced. `bindServerUiWindow` no longer sets or clears permission handlers. It makes sure its session has a policy, installing deny-all only when nothing owns the session yet.
- The policy decides each check and request by the requesting `webContents`, as the primary-window policy already does: only a trusted application window's audio-only media capture (dictation) is allowed, and everything else is denied.
- `secureSession` keeps its once-per-session download guard. The permission part is exposed separately so binding can secure permissions without adding a second session-wide download listener.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts`: adds a requirement that an Electron session's permission policy outlives the windows that use it and decides per requesting window.

## Impact

- `electron/sessionSecurity.ts`: `secureSessionPermissions` installs the permission policy once per session; `secureSession` uses it.
- `electron/serverUiHost.ts`: `bindServerUiWindow` calls `secureSessionPermissions(targetSession)` and drops the `permission-handlers` lifecycle resource that cleared it.
- `apps/terminay-desktop/test/window-permission-policy.test.mjs` (new): binds and releases server UI windows on a shared session through the real `serverUiHost.ts` with a fake Electron session.
- `apps/terminay-desktop/test/document-lifecycle.test.mjs`: the source assertion for the `null` reset is inverted.
- No protocol, UI or persisted-data changes.
