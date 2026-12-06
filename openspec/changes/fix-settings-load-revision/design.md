## Context

The settings windows read server-owned revisioned state and also subscribe to
change events for the same state. `useMacroSettings` calls
`client.getMacroLibrary()` and then subscribes with `client.onMacrosChanged`.
`createServerTerminalSettingsClient` (used by `useTerminalSettings`) calls
`client.get()` and exposes `client.onChanged`. In both, the read is
asynchronous and the subscription is registered in the same turn, so a change
event can be delivered after the subscription but before the read resolves.

Both then apply whatever the read returned. A read that resolves after a newer
change therefore overwrites that change: the editor shows the old library or the
old settings, and the next revisioned save fails as stale or silently drops the
edit. The server state carries a monotonic `revision`, so the two results can be
ordered.

## Goals / Non-Goals

**Goals:**

- A change event that arrives before the initial read resolves is never
  overwritten by the read.
- The newest revision always wins for both macro state and terminal settings.
- A state without a revision is applied unchanged, so the fix cannot regress a
  transport that does not report one.

**Non-Goals:**

- Changing the protocol, the server, the storage format, or the settings
  authority split.
- Adding a new dependency or a shared revision-comparison abstraction.

## Decisions

- **Compare revisions where each state is available.** The macro hook holds
  `MacroLibrary.revision` directly, so it keeps the newest revision in a `useRef`
  and ignores a result older than it. The terminal-settings client is the only
  layer that sees the raw `{ revision, settings }` server state, so it records
  the newest revision it has observed and ignores an older state from any of its
  read, write, reset, and change paths.
- **Reset the series when the client changes.** A different client is a
  different server with its own revision sequence. The macro hook resets its ref
  when its effect re-runs for a new client; the terminal-settings client is a
  fresh instance per connection.
- **Treat a missing revision as current.** When a state carries no revision the
  comparison is skipped, so nothing changes for a server or transport that does
  not report one.

## Risks / Trade-offs

- A server that reuses or decreases its revision would have newer state ignored.
  Revisions are documented as monotonic, and a state without one is always
  applied, so this is acceptable.
- The macro hook holds the newest revision in a ref rather than state, so
  changing it does not itself trigger a render. It only gates whether a state
  update is applied, which is the intended effect.
