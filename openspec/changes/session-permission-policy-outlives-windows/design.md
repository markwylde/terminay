## Context

Electron sessions hold one permission check handler and one permission request handler. With no handler set, Electron grants the request. Local Desktop windows (the workspace window, Settings and other auxiliary windows) open on the same persistent partition, so they share one `Session`.

Two places set handlers today:

1. `securePrimaryWindow` (`electron/main.ts`) calls `secureSession(session, allowPrimaryWindowPermission)`. That policy allows audio-only `media` from a window in `appWindows` (dictation) and denies everything else. `secureSession` records the session in a `WeakSet` and installs nothing the second time.
2. `bindServerUiWindow` (`electron/serverUiHost.ts`) sets deny-all handlers on every bind and registers a lifecycle resource that sets both handlers to `null` on release (window close, server switch, failed launch, reload, quit).

Effect: binding the main window replaces the dictation policy with deny-all, so dictation cannot capture audio. Releasing any binding, for example closing Settings, clears the handlers for the whole session, and because the session is already in the `WeakSet` nothing restores them. Every window on that session then auto-grants every permission.

`allowPrimaryWindowPermission` never looks at `details.isMainFrame`. Electron reports a subframe's request with the host window's `webContents`, so once binding stops masking it with deny-all, an MCP app view iframe that declares `allow="microphone"` would be granted audio.

Boundary: remote code containment in Electron (ADR-0005: server-provided code gets no permission prompts by default), the paste gate on clipboard reads (ADR-0162), and sandboxed app views inside workspace windows (ADR-0038).

## Goals / Non-Goals

**Goals:**
- A session never returns to Electron's grant-everything default once a window on it has been secured.
- Dictation's audio allowance holds while windows are bound, and only for the main frame of the window that asks.
- The change stays as small as the security fix needs.

**Non-Goals:**
- Widening what is allowed. Settings' "Allow access" microphone picker stays denied, as it already is while Settings is bound today.
- Changing download, navigation or webview policy.
- Securing the default session used by the tab-drag ghost window, which loads only generated preview markup and runs no server-provided code.
- Moving server UI windows to their own partitions.

## Decisions

- **The session owns its permission policy, not the window.** Policy is installed once per session by `secureSessionPermissions` and never cleared. A window's lifecycle no longer touches permission handlers. Alternative rejected: count bindings and restore the previous handler on the last release. Electron has no getter for the current handler, and any count error reopens the same hole.
- **Decide per requesting window and frame.** `trustedAudioCapturePolicy(isTrustedWindow)` allows only `media` whose `details.isMainFrame === true`, whose requesting `webContents` belongs to a trusted application window, and whose `mediaType` (checks) is `audio` or whose `mediaTypes` (requests) is a non-empty all-`audio` list. The requesting origin (`securityOrigin`, else `requestingUrl`) must also match the main frame's URL by scheme, host and port: Electron answers a subframe's media *check* as if the main frame asked (`isMainFrame: true`), so `isMainFrame` alone would let an app-view iframe read device labels. An opaque origin (`null`) never matches. Any missing or malformed field denies. It lives in `sessionSecurity.ts` so it is tested directly; `main.ts` supplies the `appWindows` lookup and `webContents.getURL()`.
- **Binding installs deny-all only when nothing owns the session.** `bindServerUiWindow` calls `secureSessionPermissions(targetSession)` with the deny-all default. On Desktop, `createWindow` calls `securePrimaryWindow` before it binds, so the primary policy is already in place and the call is a no-op. A server UI window on a partition nobody secured (`createServerUiWindow`) gets deny-all, as before, and keeps it after close.
- **Split permissions from the download guard.** `secureSession` also attaches a session-wide `will-download` cancel listener. Binding has its own per-window download denial, so it calls only the permission part and never attaches the session-wide listener to a session `secureSession` did not secure.

## Risks / Trade-offs

- [The first owner of a session wins] → If a server UI window were ever bound on a session before a primary window secured it, the session would keep deny-all and a later primary window would lose dictation. This fails closed. Desktop secures every primary window at creation, before binding.
- [Tests run with a fake Electron session] → The fake models Electron's documented rule that a missing handler grants. The real binding and policy code runs, bundled with esbuild and an aliased `electron` module. The existing Docker E2E `server-ui-sandbox.spec.ts` still covers a real server UI window denying microphone, notification and geolocation.
