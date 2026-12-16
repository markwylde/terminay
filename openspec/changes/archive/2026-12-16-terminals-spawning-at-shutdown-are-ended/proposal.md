## Why

If Terminay quits or a server stops while a terminal is still starting, that terminal's shell keeps running after everything else has ended, and nothing will ever end it. The terminal service checks for shutdown and the session limit before it awaits the PTY spawn, but registers the session only after the spawn resolves; `shutdown()` ends only the sessions it can see, so a spawn in flight is missed. For the same reason, terminals opened at the same moment can all pass the session-limit and duplicate-id checks together (#735).

## What Changes

- A terminal that is still starting holds its place: it counts toward the session limit and claims its session id from the moment it is requested, not from the moment its process starts.
- A terminal whose process starts after the terminal service began shutting down is ended at once: its process is killed and released, and opening it fails with `service_shutdown`. This holds whether the shutdown ends terminals or lets them go for the next server.
- A shutdown that ends terminals waits up to one second, alongside ending the running terminals, for processes still starting.
- Opening a terminal whose process fails to start gives its place back, as it does today.
- Both creation paths in the terminal service (`createResolvedSession` and the internal `createSession`), `adoptSession`, `restoreEndedSession` and generated session ids respect a terminal that is still starting.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds requirements that a terminal still starting is ended by shutdown, and that a terminal still starting counts toward the session limit and its session id.

## Impact

- `packages/server-core/src/terminalService/service.ts`: `createResolvedSession`, `createSession`, `shutdown`, and the running-session count.
- New `node --test` suite `packages/server-core/test/terminal-spawn-in-flight.test.mjs`.
- No protocol, API, or UI change. Clients that open terminals concurrently past the limit now see `session_limit` or `session_exists` for the extra ones, which the protocol already defines.
