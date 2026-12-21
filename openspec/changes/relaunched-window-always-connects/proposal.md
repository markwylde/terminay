## Why

A Terminay window can open and stay on the loading mark: no project tabs, no terminal, no message and no Retry (#1413). It was seen when Terminay was relaunched onto a terminal that kept running, and nothing in the diagnostics said where it stopped.

The cause is in how Desktop gives a Local document its byte endpoint. The document gets a port as soon as its preload runs. `did-finish-load` is meant to be a fallback that does nothing when a port was already handed over, but Electron calls the listener with its event object, which lands in the handler's `replace` parameter. So every load replaces the live port. A client hello already sent on the first port is lost: the server sees two connections and no frames. The window shows only the loading mark until its 20 second deadline. A second fault then delays recovery: an automatic retry reuses the endpoint of the attempt that failed, and if the server had already read a hello on it, or closed it, no automatic retry can succeed.

## What Changes

- A Local document keeps the byte endpoint it was handed for the whole load. The end of the load hands out an endpoint only when none was handed over.
- An in-page navigation no longer retires a document's Local endpoint, and a handoff that failed no longer counts as done.
- When a document's Local endpoint is replaced under a live client, the preload tells that client its endpoint ended, so it recovers at once instead of waiting.
- An automatic retry after a failed connection attempt asks for a fresh endpoint. A frame the failed attempt was still waiting to send is dropped, not sent on the new endpoint.
- Desktop diagnostics record connection milestones: the server side (connection accepted, hello received, handshake answered, closed) and the window side (transport opened, handshake done, workspace ready, attempt failed). E2E `[failure diagnostics]` prints them.
- The window names its milestones from a closed set that Desktop main validates. It gains no free-form logging.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds a requirement that a document keeps its Desktop byte endpoint for its whole load, and hears when it is replaced.
- `connections-and-client-hosts`: adds a requirement that a failed connection attempt is retried on a fresh endpoint, and adds the milestone report to the bounded host bridge surface.
- `local-desktop-diagnostics`: adds connection milestones, and states the closed milestone report in the renderer's diagnostic boundary.

## Impact

- `electron/serverUiDocumentEndpoint.ts`: the `did-finish-load` fallback.
- `electron/serverUiPreload.ts`, `electron/serverUiHost.ts`, `electron/serverUiHostContract.ts`: endpoint replacement notice and the milestone report.
- `src/web/sessionConnectAttempt.ts`, `src/shared/connections/connectionRegistry.ts`, `src/web/main.tsx`: retries and milestones.
- `packages/server-core/src/connection.ts`, `packages/server-core/src/types.ts`: a metadata-only handshake observer.
- `src/web/desktopByteTransport.ts`: bridge types.
- `e2e/terminals-survive-restart.spec.ts`: the relaunch records its milestones.
- `electron/serverTerminalAuthority.ts`, `electron/main.ts`, `electron/diagnostics/core.ts`: recording.
- ADR-0227 records the closed milestone report.
- `openspec/changes/one-window-one-server/`: its delta rewrites the same bridge-surface requirement, so it carries the milestone wording and scenario too.
