## Why

Opening and closing Settings leaves the main workspace window granting camera, microphone, geolocation and clipboard reads to any page that asks, with no prompt. `navigator.clipboard.readText()` then bypasses the paste gate. And while a window is bound to its server UI, dictation cannot use the microphone at all (issue #1012).

Cause: `bindServerUiWindow` installs deny-all permission handlers on the window's session, and its release sets both handlers to `null`. Electron grants every request when no handler is set. Local windows, Settings included, share one session, and `secureSession` will not reinstall its policy because it has already recorded that session. The deny-all also replaces the policy that allows dictation's audio.

## What Changes

- A session's permission policy is installed once, by its first owner, and is never reset to `null` or replaced. `bindServerUiWindow` no longer sets or clears permission handlers. It makes sure its session has a policy, installing deny-all only when nothing owns the session yet.
- The policy decides each check and request by the requesting window and frame. The primary-window policy allows only audio-only media capture from the **main frame** of a trusted application window (dictation). Requiring the main frame, and a requesting origin equal to the main frame's, is new: with binding's deny-all gone, an app-view iframe inside the main window that declares `microphone` would otherwise inherit the window's audio allowance.
- The primary-window policy moves into `electron/sessionSecurity.ts` as `trustedAudioCapturePolicy`, so it is tested directly with Electron's check (`mediaType`) and request (`mediaTypes`) shapes.
- `secureSessionPermissions` is split out of `secureSession`. Binding calls it so it never attaches a session-wide `will-download` listener to a session that `secureSession` did not secure; binding keeps its own per-window download denial.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `connections-and-client-hosts`: adds a requirement that an Electron session's permission policy outlives the windows that use it and decides per requesting window and frame.

## Impact

- `electron/sessionSecurity.ts`: `secureSessionPermissions` (once per session) and `trustedAudioCapturePolicy` (main-frame, audio-only, trusted window); `secureSession` uses the former.
- `electron/serverUiHost.ts`: `bindServerUiWindow` calls `secureSessionPermissions(targetSession)` and drops the `permission-handlers` lifecycle resource that cleared it.
- `electron/main.ts`: `allowPrimaryWindowPermission` is built from `trustedAudioCapturePolicy`.
- Tests: new `apps/terminay-desktop/test/window-permission-policy.test.mjs` with its fake Electron fixture `apps/terminay-desktop/test/fixtures/fake-electron/index.mjs`; updated source assertions in `apps/terminay-desktop/test/document-lifecycle.test.mjs`, `scripts/security-privilege-boundary.test.mjs` and `scripts/task20-desktop-security-audit.test.mjs`; `scripts/session-security.test.mjs` extended and added to `npm run test:security-boundaries`.
- `openspec/adr/0196-a-session-owns-its-permission-policy.md`: new ADR; refines ADR-0005's microphone denial for the dictation main frame.
- Unchanged: Settings' microphone picker stays denied, as it already is today while Settings is bound. No protocol, UI or persisted-data changes.
