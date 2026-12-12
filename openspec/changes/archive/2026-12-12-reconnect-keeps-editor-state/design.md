## Context

`useServerAutomations` and `useServerBots` keep one read-through projection per attached server. Each runs a controller bound to the connection's `applicationClient`. When the workspace hands over a new `applicationClient` (a reconnect), the hook disposes the old controller and starts a new one whose first published state is empty with `status: 'loading'`. When the entry is attached but has no `applicationClient` (between drop and reconnect), the hook disposes the controller and publishes `undefined`.

Consumers read those states as "never loaded":

- `useBinding` (automation tabs) returns `loading` when `loadedAt` is unset, so the editor panel renders `BindingPlaceholder` and the `AutomationEditor` with its `useState` form unmounts.
- `BotTab` renders "Loading bot" when the bot is not in `bots`, unmounting the composer, memory editor and trigger editor.
- The Run tab's `useCloseWhenGone` has already seen its run. When the new controller answers definitions first, `ready` is true with `runs: []`, the run is "missing", and because it was seen before it is "gone": the tab closes.

Boundary: everything here is renderer-side presentation of server-owned state. The projections stay read-through: nothing new is cached beyond the life of the hook, nothing is persisted, and every read and command still goes through the connection's client, which the server revalidates. No preload, privilege or protocol boundary is crossed.

## Goals / Non-Goals

**Goals:**
- A reconnect keeps what automation and bot tabs show, and every unsaved state in them.
- A Run tab never closes because runs simply have not been read yet.

**Non-Goals:**
- Persisting drafts across an app restart or a tab close.
- Other per-server projections with the same controller loop (workflows, app windows), automation terminal views, and the bot bookmarks list, which re-read on a new connection; they hold no unsaved input.
- Changing what happens when a server is detached (its entry leaves the list): its projection is still dropped and its tabs close as specified.
- Changing how a server that was never read reports loading or error.

## Decisions

1. **Carry the previous projection into the restarted controller.** `startController` takes an optional `previous` state and seeds `current` from its data fields (automations, revision, time zone, runs, missed, `loadedAt`, `runsLoaded` for automations; bots, revision, sessions, environments, upcoming, agents, `loadedAt` for bots), with `status: 'loading'` and the new connection's clients and callbacks. Fresh reads replace the data as they answer. *Alternative:* keep panels mounted while `status` is `loading` regardless of data. Rejected: it spreads reconnect knowledge into every consumer, and the Run tab would still see an empty run list.
2. **Keep the projection while attached but disconnected.** The hook remembers the last state it published for each server. An entry that is listed but has no `applicationClient` disposes its controller and republishes the remembered state marked `loading`. It is dropped only when the entry leaves the list or its connection says it no longer serves the capability. *Alternative:* publish `undefined` as today. Rejected: that is the blip that unmounts the tabs. Commands made in that moment fail through the old client and show their usual refusal, which is honest.
3. **Runs are unknown until read.** `ServerAutomations` gains `runsLoaded: boolean`, false in a fresh projection, true after a runs read answers, and carried across restarts. The Run tab treats itself as bound only once `runsLoaded` is true, so `useCloseWhenGone` takes its first version from a real runs answer. This mirrors ADR-0155's rule that missing observation is unknown, not a negative fact.
4. **One shared reconcile loop.** Both hooks had the same controller-keeping effect. It moves into `src/workspace/useServerProjections.ts`, parameterised by the capability check and the controller factory, so the carry-over and the disconnected rule are written once. Both must be stable module-level functions; the hook documents that.
5. **App keeps an attached server in the projection entries while it has no connection.** `connectionRegistry` clears a connection's context on a failed attempt, and `automationEntries` drops connections without context, so the hooks would see the server leave. The two projection hooks get their own entry list built from every connection whose `serverId` is known, with the client and capabilities only while connected. `automationEntries` and its other consumers are unchanged. The registry keeps `serverId` after `clearContext`, so the entry's identity is stable.
6. **Bot tab parts follow the server and bot, not the connection object.** A new connection gives the bot clients new identities, and several parts reset on that: `BotChat` clears its messages and thread, `useBotOutbox` hides entries whose recorded client differs, and the new-memory editor clears its text. `BotChat` clears only when the bot changes; for the same bot it keeps every loaded page and catches up from the events cursor it holds (a cursor the server no longer has answers with a gap, which reads the newest page), and clears an error left by a read the drop cut off. The memory editor likewise clears its error once a read works; the outbox records the server id with each message and sends or retries through the live client for that server; the memory editor resets a new memory only when the bot or path changes. Subscriptions still move to the new connection, because the effects still depend on the client.
7. **Carried order and per-bot maps stay honest.** A restarted bot controller takes its confirmed order from the previous bots only when no reorder was in flight. A full list read drops sessions, environments and upcoming firings of bots it no longer lists, so carried maps cannot keep deleted bots.
8. **What reads a projection treats a carried one as on show.** A carried projection is `status: 'loading'` with a `loadedAt`. The missed-runs notice and Home's overview test `automationsOnShow` (ready, or loading with data) instead of `ready` alone. The Automations list keeps a server between connections as a choice while its projection is held, without changing the shared `usable` flag that Recordings also reads. The thread panel, like the chat, keeps its replies and catches up from its events cursor on a new client, and both key what they keep by server and bot, so another server's bot with the same id starts over.

## Risks / Trade-offs

- [Stale data shown during a reconnect] → It was already on show; `status: 'loading'` says a read is under way, and the first answer replaces it. Rule 44's stale notice still appears if the new read fails.
- [A bot or automation deleted during the blip lingers until the new list answers] → It goes as soon as the new list answers, and the tab closes then, as specified.
- [A runs read that fails leaves runs unknown] → The projection records `runsError`; a Run tab whose runs were never read says they could not be read, with the reason and Try again, instead of closing or waiting forever.
- [Actions taken while disconnected use a dead client] → They fail with the transport's refusal through the existing error banners; no state is changed.

## Migration Plan

Client-only. Ships with the server-bundled UI; no data or protocol migration. Rollback is a revert.

## Open Questions

None.
