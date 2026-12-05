## Context

Bots are owned by the Terminay Server and stored in `bots.json` by `BotStore`
(`packages/server-core/src/botService/store.ts`). The store's `bots` array has
an incidental order: `save()` removes a bot and appends it again, so every edit
moves that bot to the end. Nothing shows that order, because every renderer
list sorts by name (`BotsSidebarList`, `visibleBots()`, `buildBotItems()`,
`mentionMatches()`), and the renderer's own copy (`useServerBots.loadBot`) also
appends a refreshed bot.

`BotService` listens to the store's `changed` and re-emits it;
`packages/server-core/src/composition.ts` publishes that as the transient
`bots.changed {botId, revision}` event. The client parser rejects any extra
key, so that event cannot grow a field without breaking released clients.
Connections already hide every `bots.*` event and refuse every `bots.*` command
from a client without bot authority (`canReadBotEvents`, write scope).

The workspace already has a pointer-and-keyboard reorder hook,
`src/workspace/useGripReorder.ts`, used for projects in the compact switcher.

## Goals / Non-Goals

**Goals:**

- One stored, durable order per server, shared by every client and device.
- Drag and keyboard reordering in Home's sidebar.
- Every bot list follows the stored order or breaks ties with it.
- Upgraded servers show existing bots in the name order users see today.
- A new client on an older server keeps working.

**Non-Goals:**

- Reordering from the Bots section, the phone Bots page, or by touch in the
  sidebar. Rows stay scrollable on touch; a touch drag scrolls the sidebar.
- An MCP tool or bot tool for reordering bots.
- Ordering bots across servers. Servers keep the order they are attached in.
- Clamping the dragged row's movement to its server's group; only where it
  lands is clamped.

## Decisions

### The order is the store's `bots` array

The array already exists and is written durably (ADR-0088). `save()` replaces a
bot in place and appends only a new one; `remove()` already filters. Every
other store write path goes through `save()` or `commit()` with the current
array, so all of them keep places. A separate order list, as shell profiles
keep, would need consistency checks against the array for no gain.

*Boundary:* bot state is server-owned; the renderer asks for a change through
the protocol and never writes the order.

### `bots.reorder` takes the full set and checks no revision

`BotsClient.reorder(botIds)` sends a `transport.command('bots.reorder',
{ botIds })` header payload (ids are 12 hex characters, so even hundreds of bots
fit the header limit) and receives `{ revision }`. `botProtocol.ts` refuses a
payload whose `botIds` is not an array of bot-id strings with `validation`.
`BotStore.reorder()` refuses with `conflict` unless the ids are a permutation
of its current bots; an unchanged order is accepted without a write or event.

It does not take the store revision: that revision advances with trigger
firings and scheduler bookkeeping (ADR-0153), so a check on it would refuse
reorders that conflict with nothing. The permutation check catches the one real
conflict, a bot created or deleted since the client read the list. ADR-0153's
rule that user commands keep the server-wide expected revision is superseded in
part for this command by ADR-0181.

A successful reorder still advances the store revision, as every durable write
does, so a client that holds an older revision for a later `bots.save` learns
the new one from the event.

*Boundary:* the command is registered beside the other bot commands, so it gets
the same `write` scope and connection checks: a project-bound, read-only or
bot-less client is refused as for `bots.save`. No new authority is introduced.

### A new `bots.reordered` event and `bots.order.v1` capability

`BotStore` emits `reordered {revision}`; `BotService` re-emits it (detached on
shutdown like its other listeners); `composition.ts` publishes the transient
event `bots.reordered {revision}` and detaches it on shutdown. Released clients
do not subscribe to it, whereas a new field or sentinel on `bots.changed` would
make their strict parser throw. `BotsClient.watchOrder()` validates the payload
as strictly as `watch()` does.

`capabilityOf('bots.reorder')` maps to `bots.order.v1`, advertised whenever
bots are, and declared optional by the workspace bundle. The renderer offers
dragging and follows the stored order only for a server that advertises it;
for any other server it keeps name order and plain rows.

*Boundary:* the event lives under `bots.`, so `canReadBotEvents` hides it from
unauthorised connections exactly as it hides `bots.changed`.

### Upgrade keeps name order once

`bots.json` gains `ordered: true`. On load, a file whose `ordered` is not
`true` (every file written before this change, v1 files, and empty new stores
alike) is sorted by name with a fixed `'en'` collation, so the result does not
depend on the server's locale; every write stores `ordered: true`, and from
then on the array is authoritative. A file is not rewritten just to add the
marker: loading the same unmarked file again sorts it the same way.

*Boundary:* persistence only; recovery by kind (ADR-0088, ADR-0173) is
unchanged because validation still accepts the same files.

### The renderer applies the order optimistically and serialises writes

`useServerBots` exposes `reorder(botIds)` per server. It applies the order to
its copy at once and chains the server call behind any reorder still in flight,
always sending the latest order. While reorders are in flight it ignores
`bots.reordered`; when the last one settles it re-reads `bots.list` once. On a
refusal it re-reads `bots.list`, which restores the server's order, and rejects
the returned promise so the caller can say so. On `bots.reordered` from another
client it re-reads `bots.list`, keeps the bots it holds in the new order, loads
any bot it does not hold, and drops any bot no longer listed. `loadBot` replaces
a bot in place and appends only a bot it did not hold.

*Boundary:* none crossed; the renderer remains an untrusted client of the
server's order.

### Sidebar reordering reuses `useGripReorder`, with fixes

The sidebar renders one group per server, each with its own `useGripReorder`
and the sidebar's scroller as `scrollRef`, so a bot cannot land outside its
server's group. The whole row is the grip for mouse and pen; a press past the
drag threshold starts a drag, a shorter press is a click. For touch the row
does not start a drag, so the sidebar keeps scrolling.

The row's pointer-down handler focuses the row before handing on to the hook,
since the hook prevents the default focus. Keyboard moves are Alt+Arrow
Up/Down without other modifiers, forwarded to the hook; after a move the
sidebar restores focus to the moved bot's row once it re-renders. Moves are
announced through a polite live region.

Two fixes in the shared hook: the click swallow set by a released drag is
cleared on the next task, so a drag cancelled by Escape or released off the row
no longer eats the user's next click; and unmounting mid-drag resets
`gripDragState.active`. The compact switcher benefits from both.

A refused reorder shows a one-line message under the sidebar's Bots heading,
in the error text colour, cleared by the next successful reorder (UI rules 33,
43). Reorders settle in the order they were made, so the message always
reflects the latest one. When the list cannot be re-read after a refusal, the
sidebar shows the last order the server confirmed.

*Boundary:* renderer only.

## Risks / Trade-offs

- [An older server version reads a file with `ordered: true`] → It ignores the
  field and its next save appends the edited bot; the newer server then finds
  no marker and sorts by name again. Downgrades are rare and the result is a
  known order, not corruption.
- [An older client on an upgraded server] → It ignores `bots.reordered` and
  keeps sorting by name until it is updated; nothing breaks.
- [A reorder bumps the store revision] → A user's open edit form with an older
  revision could conflict once and must be re-read, as with any other bot
  change. Settings panels that key on the revision refetch once.
- [A row that is both a button and a drag handle] → Covered by the drag
  threshold, the click-swallow fix and E2E tests that a short press still opens
  the bot and that a click after Escape still works.

## Migration Plan

No manual step. An upgraded server sorts unmarked bot files by name on load
and marks the file on its next write. Rolling back leaves a readable file.

## Open Questions

None. ADR-0153's rule 4 is superseded in part by ADR-0181 for `bots.reorder`.
