## Context

The settings windows read server-owned revisioned state and also subscribe to
change events for the same state. `useMacroSettings` calls
`client.getMacroLibrary()` and then subscribes with `client.onMacrosChanged`.
`createServerTerminalSettingsClient` (used by `useTerminalSettings`) calls
`client.get()` and exposes `client.onChanged`. In both, the read is
asynchronous and the subscription is registered in the same turn, so a change
event can be delivered after the subscription but before the read resolves.

Both then apply whatever the read returned. A read that resolves after a newer
change therefore overwrites that change: the client shows the old library or the
old settings, and the next revisioned save fails as stale or silently drops the
edit. The server state carries a monotonic `revision`, so the two results can be
ordered.

The macros editor (`src/components/macros/useMacroEditor.ts`) already keeps the
newest revision when it adopts a library. The reader that did not is
`useMacroSettings`, which the Command Bar's macro list consumes in `App.tsx`.
The fix belongs in `useMacroSettings` so every reader gets it.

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
  when its effect re-runs for a new client. The terminal-settings client is
  rebuilt when the connection's `applicationClient` changes (`App.tsx`,
  `ConnectedWebRendererWorkspace.tsx`), so it starts with no revision seen.
- **A missing revision is applied and does not lower the guard.** When a state
  carries no revision the comparison is skipped and the state is applied, but
  the newest revision already seen is kept, so a later older revisioned state is
  still ignored. Clearing it would let the next older state through.
- **A failed read does not replace a newer change.** If a change event has
  already been applied, a read that then fails leaves the current state and
  reports no error over it: the macro hook skips its load-error branch, and the
  settings client resolves with the current state instead of rejecting.

## Boundary

This change stays entirely in renderer code. It does not cross the preload or
Electron privilege boundary, does not touch the project/window or
terminal-session boundaries, and changes neither the application protocol nor
the server. The revision each state carries is already part of the existing
contract.

## Risks / Trade-offs

- A server whose revisions go backwards while the same client stays mounted
  (its stored state lost and restored from older bytes) would have newer state
  ignored until the revision climbs back. Revisions are stored durably and a
  reset increments them, and the client is rebuilt when the connection changes,
  so this only bites if one connection's stored state is lost underneath a live
  client. A state without a revision is always applied, which is the recovery
  path for a transport that stops reporting one.
- The macro hook holds the newest revision in a ref rather than state, so
  changing it does not itself trigger a render. It only gates whether a state
  update is applied, which is the intended effect.

## Requirement placement

Both deltas are ADDED rather than MODIFIED. The existing `macros` requirement
covers server ownership of revisioned macro state, and the existing settings
requirement covers that a change reaches every renderer. Neither states how a
client orders a read against a concurrent change; these requirements state that
ordering contract, which is a distinct and separately testable behaviour.
