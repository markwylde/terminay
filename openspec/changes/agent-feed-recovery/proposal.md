## Why

After a server restart, idle agents showed as active indefinitely and Extensions still said **On**. Nothing recovered without the user noticing. Behind it, one slow harness (Antigravity, measured at 231 s to become ready) held up every other harness past the host's 30 s start deadline. The host then retired the source and never tried again, and terminal fallback read "`claude` is in the foreground" as working.

## What Changes

- A session source that fails or times out while starting is stopped and started again, with growing delays. The retry budget is bounded (ADR-0028) and starts again on any setting change or extension restart.
- Each harness becomes live on its own. A slow or failed harness delays only its own sessions, and a failed one is retried by the host.
- A source reports which of its harnesses are still pending. Extension API gains one optional publisher method (additive, 3.8.0).
- While any enabled harness is not live, fallback activity that rests only on a running foreground command with no recent output is **unknown** instead of working, and settling never raises a finished notification.
- Extensions shows **Reconnecting** (or **Starting**) for a source that is not live, and names the harnesses still pending.
- The Antigravity start-up rescan is fixed upstream in `@markwylde/all-your-agents`; Terminay does not depend on that fix to recover.
- Every failure above gets a deterministic test that fails on the code before this change.

## Capabilities

### New Capabilities

### Modified Capabilities
- `extension-platform`: session source start, retry, readiness, and Extensions presentation.
- `builtin-agents-extension`: harnesses run and become live independently.
- `terminal-activity-signals`: unknown activity while agent observation is unsettled.

## Impact

- `packages/extension-api` (additive publisher method), `packages/server-core` (extension child and host, session-source supervisor, activity reducer), `packages/client-core`, `extensions/builtin-agents`, `apps/terminay-server`, `electron` composition if it builds its own supervisor, and the Extensions and activity UI in `src/`.
- Upstream: `@markwylde/all-your-agents`, released and pinned separately.
