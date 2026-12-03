## Why

On a server that stays up, a person who opens and closes terminals 256 times can no longer open any terminal: every new one is refused with `session_limit` (issue #730). The server also keeps the scrollback of each ended terminal, up to 1 MiB each, so the dead terminals hold up to about 256 MiB until the server stops. The same thing happens one layer down. The activity service never forgets a terminal either, so with the first limit lifted, terminals would stop opening after 4096 instead.

Underneath: `TerminalService` keeps a session in `sessionsById` after its process ends, so the exit can be replayed to a panel that is still open. It drops a session only when spawning fails or the service stops, and its 256-session cap counts the ended ones. `TerminalActivityService` keeps every registered terminal and refuses new ones at 4096. Closing the panel lets none of them go. Neither do the protocol layer's per-session attachment state or the Desktop `ServerTerminalAuthority`'s per-session metadata and recent-output buffer.

## What Changes

- Only running terminals count toward the terminal service's session limit, and only live terminals count toward the activity service's. An ended terminal never stops a new one from opening.
- `TerminalService.releaseSession(sessionId)` lets an ended session go, and `TerminalService.onRelease(listener)` reports each release.
- The server lets a terminal go when its record leaves the workspace, which happens when its panel or project closes. If the terminal is still running then, it is let go once it ends, unless it has a panel again by that time.
- Each release also retires the terminal's protocol attachments and forgets it in the activity service. Desktop's terminal authority drops its metadata and recent output for it.
- The terminal service keeps at most `maxSessions` ended terminals. When another one ends, the one that ended longest ago is let go. This bounds memory for terminals that never had a panel, and for servers without a workspace.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-runtime-and-protocol`: adds a requirement that ended terminals do not count toward the session limit and are let go when their panel closes.

## Impact

- `packages/server-core/src/terminalService/service.ts`: running-only limit, `releaseSession`, `onRelease`, and the bound on ended sessions.
- `packages/server-core/src/activity/service.ts`: live-only limit and `releaseSession`.
- `packages/server-core/src/composition.ts`: decides when a terminal is let go, and releases it in the protocol layer and the activity service.
- `electron/serverTerminalAuthority.ts`: drops its per-session maps on release, and drops the buffer it pre-creates when creating a terminal fails.
- Tests: `packages/server-core/test/terminal-ended-sessions-released.test.mjs` (new) and a Desktop authority test under `scripts/`.
- No protocol, renderer, or persisted-state change. An open panel on an ended terminal still shows its output and exit.
