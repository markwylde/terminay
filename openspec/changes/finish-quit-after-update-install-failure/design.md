## Context

`finishQuit` hands off to the installer after Desktop stops its local services. On Linux and Windows, `BaseUpdater` can emit an error and return. On macOS, `MacUpdater` emits its first download notification before Squirrel has fetched and verified the bundle.

## Goals / Non-Goals

Complete a quit after a failed handoff and delay macOS readiness until native preparation succeeds. Release sources, signature requirements, terminal retention, and renderer presentation are outside the change.

## Decisions

- Keep the final handoff's five-second deadline separate from graceful shutdown. Arm an unreferenced timer before invoking the installer. An emitted error, an exception, or silence triggers one ordinary quit. The Electron `will-quit` event clears the timer. An exception-only fallback misses emitted errors and silent returns.
- Disable automatic retry before starting an explicit handoff on Linux and Windows. This covers a second user-initiated quit even while the deadline is pending. Keep the ordinary quit path for updates that have never been attempted. macOS keeps its automatic preparation enabled while running.
- Inject Electron's native updater into the privileged macOS update coordinator. The wrapper's download event identifies the candidate. The native download event makes it ready and releases an explicit Install latest restart. The wrapper forwards native errors through its existing error event. An ordinary feed or download error before native preparation can preserve an earlier ready payload. A rejected native candidate leaves an error and can be checked again, including a cached ZIP, with readiness still requiring native approval. Waiting for native approval avoids starting shutdown while an otherwise healthy bundle is still being prepared.
- Keep one macOS candidate in native preparation at a time because native completion signals do not reliably identify the release. Use the known version and source from the wrapper. Report a native no-update result as a preparation failure. The main process owns all these signals and publishes state through the existing updater IPC.
- Rechecking the same prepared release keeps it ready while Squirrel revalidates it. A channel change during preparation schedules the new channel's check as soon as the native result arrives. During the final handoff, use synchronous wrapper errors and macOS native errors for immediate fallback. An unrelated asynchronous wrapper error leaves the deadline in effect.

## Risks / Trade-offs

- Late or repeated installer signals → Settling a final handoff clears its timer and disables further fallback calls.
- A cached ZIP still rejected by Squirrel → Each retry waits for the native result before advertising restart readiness.
- Silent native preparation → A user can continue using the workspace or quit normally while the update is pending.
