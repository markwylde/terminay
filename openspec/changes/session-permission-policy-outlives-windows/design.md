## Context

Electron sessions hold one permission check handler and one permission request handler. With no handler set, Electron grants the request. Local Desktop windows (the workspace window, Settings and other auxiliary windows) open on the same persistent partition, so they share one `Session`.

Two places set handlers today:

1. `securePrimaryWindow` (`electron/main.ts`) calls `secureSession(session, allowPrimaryWindowPermission)`. That policy allows only audio-only `media` from a window in `appWindows` (dictation) and denies everything else. `secureSession` records the session in a `WeakSet` and installs nothing the second time.
2. `bindServerUiWindow` (`electron/serverUiHost.ts`) sets deny-all handlers on every bind and registers a lifecycle resource that sets both handlers to `null` on release (window close, server switch, failed launch, quit).

Effect: binding the main window replaces the dictation policy with deny-all, so dictation cannot capture audio. Releasing any binding, for example closing Settings, clears the handlers for the whole session, and because the session is already in the `WeakSet` nothing restores them. Every window on that session then auto-grants every permission.

Boundary: remote code containment in Electron (server-provided code gets no permission prompts by default) and the paste gate on clipboard reads.

## Goals / Non-Goals

**Goals:**
- A session never returns to Electron's grant-everything default once a window on it has been secured.
- Dictation's audio allowance holds while windows are bound, and only for the window that asks.
- The change stays as small as the security fix needs.

**Non-Goals:**
- Changing which permissions are allowed. The allowance stays audio-only capture by a trusted application window.
- Changing download, navigation or webview policy.
- Moving server UI windows to their own partitions.

## Decisions

- **The session owns its permission policy, not the window.** Policy is installed once per session by `secureSessionPermissions` and never cleared. A window's lifecycle no longer touches permission handlers. Alternative rejected: reference-count bindings and restore the previous handler on the last release. Electron has no getter for the current handler, and any count error reopens the same hole.
- **Decide per requesting `webContents`.** The installed policy already receives the requesting `webContents`, so one policy serves every window on a session: the main window's dictation request is allowed and Settings' identical request is denied. This is the existing `allowPrimaryWindowPermission`.
- **Binding installs deny-all only when nothing owns the session.** `bindServerUiWindow` calls `secureSessionPermissions(targetSession)` with the deny-all default. On Desktop, `securePrimaryWindow` runs when the window is created, before it is bound, so the primary policy is already in place and the call is a no-op. A server UI window on a partition nobody secured (`createServerUiWindow`) gets deny-all, as before, and keeps it after close.
- **Split permissions from the download guard.** `secureSession` also adds a session-wide `will-download` cancel listener. Binding has its own per-window download denial, so it calls only the permission part. That keeps binding's download behaviour unchanged.

## Risks / Trade-offs

- [The first owner of a session wins] → If a server UI window were ever bound on a session before any primary window secured it, the session would keep deny-all, and a later primary window would lose dictation (fail closed). Desktop secures every primary window at creation, before binding; the design records this ordering.
- [Tests run with a fake Electron session] → The fake models Electron's documented rule that a missing handler grants. The real binding code runs, bundled with esbuild and an aliased `electron` module.
